'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let META = {items:{}, config:{}};
let currentTrip = null;
let reportAttachments = [];
let fareShot = "";

async function rpc(path, body){
  return window.api.call(path, body === undefined ? {} : body);
}
const won = n => (Number(n)||0).toLocaleString('ko-KR') + '원';
// 금액 칸: 전각 숫자(１２０００)·쉼표·원·₩ 정리, 소수점은 반올림 (12,000.00 → 12000). 그래도 숫자 꼴이 아니면 숫자만 모음
const num = s => { const t = String(s ?? '').normalize('NFKC').replace(/[,\s원₩]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? Math.round(Math.abs(+t)) : Number(t.replace(/[^\d]/g, '')) || 0; };
const snum = s => { const t = String(s ?? '').normalize('NFKC').replace(/[,\s원₩$€£¥]/g, ''); return t === '' ? 0 : Number.isFinite(+t) ? +t : (/^-/.test(t) ? -1 : 1) * num(t); };   // 구매 금액: 부호(할인 -5,000)·소수점(12,000.00) 그대로. num() 은 둘 다 버려 100배가 됐음
const qtyNum = s => String(s ?? '').trim() === '' ? 1 : Number(String(s).replace(/[^\d.]/g,'').replace(/(\..*)\./g, '$1')) || 0;   // 빈 수량 = 1 (엔진 parsePurchase 와 같게 — 0 으로 보내 0원 줄이 됐음)   // 수량은 소수 가능 (1.5m). num() 은 점을 버려 1.5 → 15 가 됐음
const radio = name => (document.querySelector(`input[name=${name}]:checked`)||{}).value;
const setRadio = (name, v) => { const el = document.querySelector(`input[name=${name}][value="${v}"]`); if(el) el.checked = true; };
const list = s => String(s||'').split(',').map(x=>x.trim()).filter(Boolean);

/* ---------- 시각 입력: 브라우저 기본 시계 팝업은 [확인]이 없어 불편 → 시·분 선택 상자로 (값은 그대로 'HH:MM') ---------- */
function timeSelect(inp){
  const wrap = document.createElement('span'); wrap.className = 'tsel';
  const h = document.createElement('select'), m = document.createElement('select');
  h.innerHTML = '<option value="">시</option>' + [...Array(24)].map((_, i) => `<option>${String(i).padStart(2, '0')}</option>`).join('');
  m.innerHTML = '<option value="">분</option>' + [...Array(12)].map((_, i) => `<option>${String(i * 5).padStart(2, '0')}</option>`).join('');   // 5분 단위
  h.title = m.title = inp.title || '';
  inp.type = 'hidden'; inp.after(wrap); wrap.append(h, document.createTextNode(':'), m);
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const sync = v => { const [hh, mm] = String(v || '').split(':'); h.value = hh || ''; if(mm && ![...m.options].some(o => o.value === mm)) m.add(new Option(mm, mm)); m.value = mm || ''; };
  Object.defineProperty(inp, 'value', { get(){ return desc.get.call(inp); }, set(v){ desc.set.call(inp, v); sync(v); } });   // 코드에서 값을 넣어도 선택 상자에 보이게
  const push = () => { if(h.value && !m.value) m.value = '00'; desc.set.call(inp, h.value ? `${h.value}:${m.value}` : ''); ['input', 'change'].forEach(ev => inp.dispatchEvent(new Event(ev, {bubbles: true}))); };
  h.onchange = m.onchange = push;
  sync(desc.get.call(inp));
}
$$('input[type=time]').forEach(timeSelect);

/* 개발 중: 엔진 코드가 바뀌면 화면 위에 띠만 띄움 (앱은 스스로 다시 켜지지 않음) */
if(window.api.onDevStale) window.api.onDevStale(() => { if($('#devStale')) return; const b = document.createElement('div'); b.id = 'devStale';
  b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#f59e0b;color:#111;font-size:13px;padding:6px 12px;text-align:center';
  b.textContent = '엔진 코드가 바뀌었어요. 적용하려면 앱을 다시 켜 주세요 (yarn dev).'; document.body.appendChild(b); });

/** m달 전 같은 날 (없는 날이면 그달 말일 — setMonth 는 5/31 의 3달 전을 3/3 으로 넘김) */
const monthsAgo = (t, m) => { const d = new Date(t.getFullYear(), t.getMonth() - m, 1); d.setDate(Math.min(t.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d; };

/* ---------- 탭 ---------- */
$$('nav button').forEach(b => b.onclick = () => {
  keepReport();
  $$('nav button').forEach(x => x.classList.toggle('on', x===b || (b.dataset.tab==='trips' && x.dataset.tab==='apply')));   // '출장' 메뉴 = 출장 신청 + 출장 보고
  ['apply','trips','purchase','visitor','settle','settings'].forEach(t => $('#tab-'+t).classList.toggle('hidden', t!==b.dataset.tab));
  if(b.dataset.tab==='purchase') initPurchase();
  if(b.dataset.tab==='visitor') initVisitor();
  if(b.dataset.tab==='settle') initSettle();
  if(b.dataset.tab==='trips'){ $('#tripList').classList.remove('hidden'); $('#reportView').classList.add('hidden'); loadTrips(); autoGwCheck(true); }   // 탭에 들어올 때마다 그룹웨어에서 다시 읽기 (저장된 목록은 먼저 보여줌)
  if(b.dataset.tab==='settings'){ ['#s_msg', '#s_ai_msg', '#s_rate_msg'].forEach(id => $(id).textContent = ''); rpc('/api/meta').then(m => { META = m; renderSettings(); }); }   // 저장된 값으로 다시 그림, '저장됨' 같은 알림은 지움
  if(b.dataset.tab==='apply') rpc('/api/meta').then(m => { META = m; syncApplyDefaults(); applyCarRule(); });          // 쓰던 신청서는 그대로, 설정에서 온 값만 맞춤
  window.scrollTo(0, 0);   // 메뉴를 바꾸면 맨 위부터
});

// 출장 안의 두 탭 (출장 신청 / 출장 보고) = 숨은 메뉴 버튼을 누름
$$('.trip-view label').forEach(l => l.onclick = () => { const b = $(`nav button[data-tab="${l.dataset.go}"]`); if(b) b.click(); });

/* ---------- 경비 표 ---------- */
function expRow(tbody, e={}, onchange){
  const tr = document.createElement('tr');
  const tid = tbody.closest('table').id;   // a_exp(신청) / r_exp(보고)
  const opts = Object.entries(META.items).filter(([k]) => tid!=='a_exp' || k!=='domestic_transport')
    .map(([k,v]) => `<option value="${k}">${v.split('_').pop()}</option>`).join('');
  const proofCell = tid === 'r_exp' ? '<td class="proof"><button class="btn small add">+ 증빙 첨부</button><div class="files"></div></td>' : '';
  const payCell = tid === 'r_exp' ? '<td><select class="pay"><option value="personal">개인</option><option value="card">법인카드</option></select><label class="novat hidden" title="항공권·주유비 등 부가세 공제가 안 되는 건: 부가세 0, 공급가액 = 결제 금액"><input type="checkbox" class="nv"> 면세</label></td>' : '';   // 결제: 법인카드면 공급가액 = 합계 − 부가세, 법인카드는 자금계획일이 익월 23일
  tr.innerHTML = `<td><select class="item">${opts}</select></td><td><input class="amt" inputmode="numeric"></td>${payCell}<td>${tid === 'r_exp' ? '<div class="memo-wrap"><span class="ppl-box"><input class="ppl" inputmode="numeric" title="몇 명이 먹었는지 (설정의 식대 기준과 가격으로 짐작해 넣어요)">명</span><input class="memo" placeholder="날짜·내용 (예: 9/28 1인 석식)"></div>' : '<input class="memo" placeholder="비우면 자동">'}</td>${proofCell}<td><button class="btn small del">✕</button></td>`;
  const sel = tr.querySelector('.item'), amt = tr.querySelector('.amt'), memo = tr.querySelector('.memo'), pay = tr.querySelector('.pay');
  // 값부터 넣는다: 아래 식대 인원 칸·면세 자동 판정이 과목·적요를 보고 정함 (전엔 값 넣기 전에 판정해 AI 식대 줄은 인원 칸이 숨고, 법인카드 주유·항공권은 면세가 안 켜졌음)
  sel.value = e.item || (tid==='a_exp' ? 'domestic_lodging' : 'domestic_transport');
  amt.value = (e.amount === 0 || e.amount) && e.amount !== '' ? Number(e.amount).toLocaleString('ko-KR') : '';   // 0원도 그대로 보임
  memo.value = e.memo || '';
  if(e.touched) tr.dataset.touched = '1';   // 다시 그려도(자동 작성·다시 열기) 손댄 줄 표시 유지
  tr.addEventListener('input', () => { tr.dataset.touched = '1'; });   // 사람이 손댄 줄 — 영수증을 읽어 예상 금액 줄을 바꿀 때 이 줄은 안 지움 (직접 쓴 식대 줄이 사라졌음 — 2026-11-10)
  if(e.kind) tr.dataset.kind = e.kind;   // AI 가 읽은 영수증 종류 (주유·통행료·택시…) — 면세·법인차량 차량유지비 판단
  if(pay){ pay.value = e.pay || 'personal';
    // 법인카드면 '면세(부가세 불공제)' 체크: 항공권·주유비 등은 기본으로 켬. 개인카드는 공급가액만이라 해당 없음
    const nvBox = tr.querySelector('.novat'), nv = tr.querySelector('.nv');
    const guess = () => sel.value === 'airfare' || sel.value === 'entertainment' || (tr.dataset.kind ? (META.noVatKinds || []).includes(tr.dataset.kind) : new RegExp(META.noVat || '$^', 'i').test(memo.value));   // 종류를 알면 종류로, 모르면(직접 쓴 줄) 적요로 짐작
    nv.checked = e.noVat === true || e.noVat === false ? e.noVat : guess(); nv.dataset.auto = e.noVat === undefined ? '1' : '';
    const showNv = () => nvBox.classList.toggle('hidden', pay.value !== 'card');
    nv.onchange = () => { nv.dataset.auto = ''; onchange(); };
    memo.addEventListener('input', () => { if(nv.dataset.auto) nv.checked = guess(); });
    tr._reguess = () => { if(nv.dataset.auto) nv.checked = guess(); };   // AI 가 적요를 채운 뒤에도 (코드로 넣은 값엔 input 이 안 남)
    sel.addEventListener('change', () => { if(nv.dataset.auto) nv.checked = guess(); });
    pay.onchange = () => { showNv(); onchange(); }; showNv(); }
  const ppl = tr.querySelector('.ppl');
  if(ppl){   // 식대 인원: 적요의 "N인"과 같이 움직인다. 비어 있으면 금액으로 짐작
    const box = tr.querySelector('.ppl-box');
    const show = () => box.classList.toggle('hidden', sel.value !== 'meal');
    ppl.value = e.people || '';
    ppl.oninput = () => { ppl.value = ppl.value.replace(/[^\d]/g, '').slice(0, 2); if(ppl.value) memo.value = withPeople(memo.value, Number(ppl.value));
      if(tr.dataset.paid){ amt.value = Number(tr.dataset.paid).toLocaleString('ko-KR'); delete tr.dataset.paid; delete tr.dataset.mealOk; onchange(); } };   // 한도로 깎은 뒤 인원을 늘리면 영수증 금액에서 다시 (깎인 금액이 그대로 나갔음)
    sel.addEventListener('change', show); show();
  }
  if(proofCell){   // 정산 경비 증빙: 줄마다 여러 개 가능(하루 식대 묶음), 전부 그 채주 줄 첨부로 올라감
    let proofs = (e.proofs || []).slice();
    const draw = () => {
      const box = tr.querySelector('.files'); box.innerHTML = '';
      if(!proofs.length){ const s = document.createElement('div'); s.className = 'empty'; s.textContent = '영수증 사진이나 PDF (없으면 정산에서 빠져요)'; box.appendChild(s); }
      proofs.forEach((p, i) => {
        const chip = document.createElement('div'); chip.className = 'chip';
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = (/\.pdf$/i.test(p) ? '📄 ' : '🖼️ ') + p.split(/[\\/]/).pop(); nm.title = p + ' (눌러서 열기)'; nm.onclick = () => rpc('/api/open', {path: p});
        const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '✕'; x.title = '빼기'; x.onclick = () => { proofs.splice(i, 1); draw(); onchange(); };
        chip.append(nm, x); box.appendChild(chip);
      });
      tr.dataset.proofs = JSON.stringify(proofs);
      const add = tr.querySelector('.add'); add.textContent = proofs.length ? '+ 더 첨부' : '+ 증빙 첨부'; add.classList.remove('need');
    };
    tr.querySelector('.add').onclick = async () => { const {paths} = await rpc('/api/pick-proofs', {many: true}); const add = (paths || []).filter(p => !proofs.includes(p)); if(add.length){ proofs.push(...add); draw(); onchange(); fillMemo(tr); } };
    draw();
  }
  if(e.date) tr.dataset.date = e.date; if(e.meal) tr.dataset.meal = e.meal;   // AI 가 영수증에서 읽은 날짜·끼니 (적요 글자 말고 이걸로 묶음)
  memo.addEventListener('input', () => { const md = /^\s*(\d{1,2})\/(\d{1,2})/.exec(memo.value), d = tr.dataset.date; if(md && d && (+md[1] !== +d.slice(5, 7) || +md[2] !== +d.slice(8, 10))) delete tr.dataset.date;
    const mk = (MEAL_KINDS.find(([, re]) => re.test(memo.value)) || [])[0]; if(mk && tr.dataset.meal && mk !== tr.dataset.meal) delete tr.dataset.meal; });   /* 적요의 날짜·끼니가 AI 값과 '다를 때만' 사람 것 (같은 날 식대 묶기는 AI 날짜로) */   // 사람이 적요의 날짜·끼니를 고치면 그게 기준 (숨은 AI 값이 이겼음)
  amt.oninput = () => { delete tr.dataset.paid; delete tr.dataset.mealOk; amt.value = amt.value ? num(amt.value).toLocaleString('ko-KR') : ''; if(tid==='a_exp' && (!tr.dataset.user || tr.dataset.user === 'kept')) tr.dataset.user = 'edited'; onchange(); };   // 사람이 금액을 고친 줄은 규정 재계산이 덮지 않음
  sel.onchange = memo.oninput = onchange;
  tr.querySelector('.del').onclick = () => { tr.remove(); onchange(); };
  tbody.appendChild(tr); onchange();
}
/** 증빙 없이 진행할 때 두 번 확인 (정산할 게 없거나 영수증이 없는 경우) */
function confirmNoProof(what = '영수증·증빙'){
  if(!confirm(`${what} 없이 진행할까요?`)) return false;
  return confirm(`정말 ${what}을(를) 안 넣을 건가요?\n증빙이 없으면 결재 승인이 안 날 수 있어요.`);
}
/* 식대 규정 한도 (1인 한 끼, 설정 rates). 한도를 넘는 식대 줄은 모달에 한꺼번에 보여 주고 끼니·인원을 확인받아 인원 × 한도까지로 맞춘다 (사용자 요청 2026-10-22).
   영수증 원래 금액은 tr.dataset.paid, 확인한 값은 dataset.mealOk("끼니:인원:금액") — 같은 값이면 다시 안 물음. 금액을 사람이 고치면 둘 다 지움 */
const MEAL_KINDS = [['조식', /조식|아침/], ['중식', /중식|점심/], ['석식', /석식|저녁/]];
const mealKindOf = tr => tr.dataset.meal || (MEAL_KINDS.find(([, re]) => re.test(tr.querySelector('.memo').value)) || [])[0] || '';
const mealPer = kind => { const r = (META.config && META.config.rates) || {}, v = { 조식: r.breakfast, 중식: r.lunch, 석식: r.dinner }[kind]; return v === '' || v == null ? null : Number(v); };   // 0원 한도도 한도 (엔진 capMealRows 와 같게)
/** 적요 끼니 한도 합 (1인, "아침 2회" 는 2번). 엔진 capMealRows 와 같은 셈 */
const mealLimit = memo => { const ks = MEAL_KINDS.filter(([, re]) => re.test(memo)); if(!ks.length) return null;
  return ks.reduce((s, [k, re]) => s + (mealPer(k) || 0) * (Number((new RegExp(`(?:${re.source})\\s*(\\d+)\\s*(?:회|끼|번)`).exec(memo) || [])[1]) || 1), 0); };
const mealPaid = tr => Number(tr.dataset.paid) || num(tr.querySelector('.amt').value);
function overMealRows(){
  return [...$$('#r_exp tbody tr')].filter(tr => {
    if(tr.querySelector('.item').value !== 'meal' || !claimableTr(tr)) return false;
    if(!tr.dataset.meal && (MEAL_KINDS.filter(([, re]) => re.test(tr.querySelector('.memo').value)).length > 1 || /(?:조식|중식|석식|아침|점심|저녁)\s*\d+\s*(?:회|끼|번)/.test(tr.querySelector('.memo').value))) return false;   // 여러 끼 줄은 끼니 한도의 합으로 엔진이 깎음 (첫 끼 한도로 깎던 것)
    const kind = mealKindOf(tr), per = mealPer(kind), ppl = Number((tr.querySelector('.ppl') || {}).value) || 1, paid = mealPaid(tr);
    return per !== null && paid > per * ppl && tr.dataset.mealOk !== `${kind}:${ppl}:${paid}`;
  });
}
/** 한도 넘은 식대 줄이 있으면 모달 → [이대로 맞춰 넣기] 면 true (금액·인원·적요 반영), ✕ 면 false. 없으면 바로 true */
function confirmMealCaps(){
  const trs = overMealRows();
  if(!trs.length) return Promise.resolve(true);
  const r = (META.config && META.config.rates) || {}, won = n => `${Number(n).toLocaleString('ko-KR')}원`;
  $('#mealRule').textContent = `회사 규정은 1인 한 끼 조식 ${won(r.breakfast)} · 중식 ${won(r.lunch)} · 석식 ${won(r.dinner)}이에요. 끼니가 맞는지 보고, 여러 명이 같이 먹었으면 인원을 고쳐 주세요.`;
  const box = $('#mealRows'); box.innerHTML = '<div class="mr hd"><span>영수증</span><span>끼니</span><span>인원(명)</span><span class="res">정산 금액</span></div>';
  const items = trs.map(tr => {
    const el = document.createElement('div'); el.className = 'mr';
    const memo = tr.querySelector('.memo').value, paid = mealPaid(tr);
    el.innerHTML = `<div class="what"><b></b><span>영수증 ${won(paid)}</span></div>
      <select class="k">${MEAL_KINDS.map(([k]) => `<option>${k}</option>`).join('')}</select>
      <input class="p" inputmode="numeric" title="같이 먹은 인원 (본인 포함)">
      <div class="res"></div>`;
    el.querySelector('b').textContent = memo || '식대';
    const k = el.querySelector('.k'), p = el.querySelector('.p'), res = el.querySelector('.res');
    k.value = mealKindOf(tr) || '중식'; p.value = Number((tr.querySelector('.ppl') || {}).value) || 1;
    const draw = () => { p.value = p.value.replace(/[^\d]/g, '').slice(0, 2); const cap = mealPer(k.value) * (Number(p.value) || 1), pay = Math.min(paid, cap);
      res.innerHTML = `한도 ${won(cap)}<br>${pay < paid ? `<s>${won(paid)}</s> → ` : ''}<b class="${pay < paid ? '' : 'ok'}">${won(pay)}</b>`; };
    k.onchange = draw; p.oninput = draw; draw(); box.appendChild(el);
    return { tr, k, p, paid };
  });
  $('#mealModal').classList.add('on'); items[0].p.focus(); items[0].p.select();
  return new Promise(resolve => {
    const close = ok => { $('#mealModal').classList.remove('on'); $('#mealOk').onclick = $('#mealX').onclick = null; resolve(ok); };
    $('#mealX').onclick = () => close(false);
    $('#mealOk').onclick = () => {
      items.forEach(({ tr, k, p, paid }) => {
        const kind = k.value, ppl = Math.max(1, Number(p.value) || 1), pay = Math.min(paid, mealPer(kind) * ppl);
        const memo = tr.querySelector('.memo'), pplIn = tr.querySelector('.ppl');
        tr.dataset.meal = kind; tr.dataset.paid = paid; tr.dataset.mealOk = `${kind}:${ppl}:${paid}`;
        tr.querySelector('.amt').value = pay.toLocaleString('ko-KR');
        if(pplIn) pplIn.value = ppl;
        memo.value = withPeople(/조식|중식|석식|아침|점심|저녁/.test(memo.value) ? memo.value.replace(/조식|중식|석식|아침|점심|저녁/, kind) : `${memo.value} ${kind}`.trim(), ppl);
        [memo, pplIn, tr.querySelector('.amt')].forEach(x => x && x.classList.remove('need'));
      });
      refreshReport(); close(true);
    };
  });
}
/** 적요에 인원 넣기: "9/28 1인 석식" → "9/28 2인 석식" (없으면 날짜 뒤에) */
const withPeople = (m, n) => /\d+\s*인/.test(m) ? m.replace(/\d+\s*인/, `${n}인`) : m.replace(/^(\d{1,2}\/\d{1,2})?\s*/, (_, d) => `${d ? d + ' ' : ''}${n}인 `).trim();
/** 가격으로 식대 인원 짐작 (AI 가 없을 때): 설정의 회사 식대 기준(1인 한 끼). 적요에 조식·중식·석식이 있으면 그 기준, 없으면 세 끼 평균 */
const guessPeople = (amount, memo = '') => { const r = (META.config && META.config.rates) || {};
  const per = mealLimit(memo) ?? ((r.breakfast || 0) + (r.lunch || 0) + (r.dinner || 0)) / 3;   // 여러 끼 줄(신청 식대 "아침 2회…")은 그 합으로 (전엔 첫 끼로 나눠 13인이 됐음)
  return Math.max(1, Math.round((Number(amount) || 0) / (per || 12000))); };
/** 적요가 비었고 증빙이 있으면 AI 가 영수증에서 날짜·내용을 읽어 적요에 ("9/28 1인 석식"). 적요는 그대로 채주 거래처비고가 된다 */
async function fillMemo(tr){
  const memo = tr.querySelector('.memo'), proof = JSON.parse(tr.dataset.proofs || '[]')[0];
  if(!memo || memo.value.trim() || !proof) return;
  memo.placeholder = 'AI 가 영수증 읽는 중…';
  const ppl = tr.querySelector('.ppl'), meal = tr.querySelector('.item').value === 'meal';
  try {
    const r = await rpc('/api/receipt-memo', {path: proof, item: tr.querySelector('.item').value, period: $('#r_period').value});
    if(ppl && meal && !ppl.value) ppl.value = r.people || guessPeople(num(tr.querySelector('.amt').value), r.memo || '');
    if(r.memo && !memo.value.trim()) memo.value = meal && ppl.value ? withPeople(r.memo, Number(ppl.value)) : r.memo;
    if(!memo.value.trim() || memo.value.trim() === String(meal && ppl.value ? withPeople(r.memo, Number(ppl.value)) : r.memo).trim()){ if(r.date) tr.dataset.date = r.date; if(r.meal) tr.dataset.meal = r.meal; }   // 읽는 동안 사람이 적요를 썼으면 AI 날짜·끼니로 덮지 않음
    if(tr._reguess) tr._reguess();
  } catch(e){ if(ppl && meal && !ppl.value) ppl.value = guessPeople(num(tr.querySelector('.amt').value), memo.value); }   // AI 없음·실패 → 인원만 금액으로, 적요는 직접
  finally { memo.placeholder = '날짜·내용 (예: 9/28 1인 석식)'; }
}
// keepEmpty: 화면을 다시 채울 때(자동 작성 다시 누름 등)는 금액 빈 줄도 그대로 — AI 가 금액을 못 읽은 영수증 줄과 그 증빙이 사라졌음
const readExp = (tbody, keepEmpty = false) => [...tbody.querySelectorAll('tr')].map(tr => {
  const sel = tr.querySelector('.item'), amt = tr.querySelector('.amt'), memo = tr.querySelector('.memo'), pay = tr.querySelector('.pay');
  const e = {item: sel.value, amount: num(amt.value), memo: memo.value.trim()};
  if(pay){ e.pay = pay.value; if(pay.value === 'card') e.noVat = tr.querySelector('.nv').checked; }
  const ppl = tr.querySelector('.ppl'); if(ppl && sel.value === 'meal' && ppl.value) e.people = Number(ppl.value);
  if(tr.dataset.proofs) e.proofs = JSON.parse(tr.dataset.proofs);
  if(tr.dataset.date) e.date = tr.dataset.date; if(tr.dataset.meal) e.meal = tr.dataset.meal;
  if(tr.dataset.kind) e.kind = tr.dataset.kind;
  if(tr.dataset.touched) e.touched = true;
  if(amt.value.trim() === '') { e.empty = true; if(keepEmpty) e.amount = ''; }
  return e;
}).filter(e => keepEmpty || !e.empty);   // 금액을 비운 줄만 뺀다. 0원은 사용자가 넣은 값이라 그대로 올림

/* ---------- 신청서 ---------- */
let placeGeo = null;   // 지역 검색으로 고른 출장지 {name, address, lng, lat} — 좌표로 길찾기를 바로 연다
function applyData(){
  const ovs = isOverseas();
  const mode = ovs ? 'overseas' : radio('a_mode');
  const t = {mode};
  if(mode==='corporate'){ if($('#a_corporate_car').value) t.corporate_car = $('#a_corporate_car').value; }
  else if(mode !== 'overseas'){ t.to = $('#a_to').value.trim() || $('#a_destination').value.trim(); t.from = $('#a_from').value.trim(); if(placeGeoValid()) t.place = placeGeo; }
  if(mode === 'car' || mode === 'transit'){ if($('#a_fare').value) t.total = num($('#a_fare').value); if(fareShot) t.screenshot = fareShot; }   // 교통비는 자차·대중교통만
  return {
    reason: $('#a_reason').value.trim(), destination: $('#a_destination').value.trim(),
    dates: {start: $('#a_start').value, end: $('#a_end').value || $('#a_start').value, start_time: $('#a_start_time').value, end_time: $('#a_end_time').value},
    scope: ovs ? '해외' : '국내', grade: ovs ? (radio('a_grade') || '') : '', rate: ovs ? Number(String($('#a_rate').value).replace(/,/g, '')) || 0 : 0, rate_date: ovs ? rateInfo.date : '', rate_shot: ovs ? rateInfo.screenshot : '',
    category: radio('a_category'), project: $('#a_project').value.trim(),
    transport: t, companions: list($('#a_companions').value),
    companion_purpose: $('#a_companion_purpose').value.trim(),
    purpose: $('#a_purpose').value.trim(), expenses: readExp($('#a_exp tbody')),
  };
}
function fillApply(d){
  $('#a_reason').value = d.reason||''; $('#a_destination').value = d.destination||'';
  const dt = d.dates || {start: d.start, end: d.end, start_time: d.start_time, end_time: d.end_time};
  $('#a_start').value = dt.start||''; $('#a_end').value = dt.end||''; $('#a_start_time').value = dt.start_time||''; $('#a_end_time').value = dt.end_time||''; defaultTimes();
  $$('input[name=a_category]').forEach(x => x.checked = x.value === d.category); $('#a_project').value = d.project||'';   // 출장구분 기본값 없음 — 보낼 때 물어봄 (일반이 기본으로 남아 과제 출장도 여비교통비로 올라갔음)
  const t = d.transport||{}; $$('input[name=a_mode]').forEach(x => x.checked = false); if(t.mode) setRadio('a_mode', t.mode);   // 교통편은 정해졌을 때만 (안 정했으면 비워 둠)
  $('#a_to').value = t.to||''; $('#a_from').value = t.from || (META && META.config && META.config.defaultOrigin) || '';   // 출발지도 이 신청 것만 ([다시 신청]한 출장의 출발지가 다음 신청에 남았음)
  placeGeo = t.place && t.place.lng ? t.place : null;
  $('#a_fare').value = t.total === 0 || t.total ? Number(t.total).toLocaleString('ko-KR') : ''; fareShot = t.screenshot || ''; $('#a_fare_desc').textContent = '';   // 0원도 넣은 값
  $('#a_corporate_car').value = t.corporate_car || '';   // 없으면 비움 — 전 출장의 차가 남지 않게
  $('#a_companions').value = (d.companions||[]).join(', ');
  $('#a_companion_purpose').value = d.companion_purpose||''; $('#a_purpose').value = d.purpose||'';
  $('#a_exp tbody').innerHTML = '';
  (d.expenses||[]).filter(e=>e.item!=='domestic_transport').forEach(e => expRow($('#a_exp tbody'), e, refreshApply));
  // 해외출장: 국가 등급·환율 → 규정대로 경비 줄
  const ov = d.scope === '해외' || t.mode === 'overseas';
  setRadio('a_scope', ov ? '해외' : '국내');
  const grade = d.grade || (d.overseas && d.overseas.grade);   // 저장된 신청([다시 신청])은 overseas.grade 에 있음 — 환율은 새로 조회 (예전 환율을 쓰지 않음)
  $$('input[name=a_grade]').forEach(x => x.checked = false); if(grade) setRadio('a_grade', grade);
  // 해외 입력은 이 신청 것만: 전 출장의 항공·숙박·로밍·보험·우버·환율이 남지 않게 (환율은 '신청일 환율'이라 없으면 새로 조회)
  ['#a_air', '#a_hotel', '#a_roam', '#a_ins', '#a_uber'].forEach(id => $(id).value = '');
  if(d.rate) setRate({ rate: d.rate, date: d.rate_date, screenshot: d.rate_shot }); else { $('#a_rate').value = ''; setRate({}); }
  refreshApply();
  if(ov){ if(!$('#a_uber').value) $('#a_uber').value = (META.config.rates && META.config.rates.uberUsdPerDay) || ''; recalcOverseas(); if(!d.rate && META.config.fxKeySet) lookupRate(); }
  applyCarRule();
  if(d.reason || d.destination || dt.start) revealApply();   // 채워졌으면 아래(티켓·제출 준비) 펼침 — ux.js 에서 window.fillApply 를 감싸던 방식은 배포본(IIFE 번들)에서 안 걸려 [직접 입력]을 눌러야 보였음 (2026-11-30)
}
/** 신청서 전체 비우기 ([새로 작성], 그룹웨어 입력이 끝났을 때) */
function resetApply(scope = '국내'){
  quickSeq++;   // 진행 중인 [자동 작성] 답은 버림
  setFold('#aFold', false);
  fillApply({}); fareShot = '';
  $('#q_memo').value = ''; $('#q_status').textContent = ''; $('#a_err').textContent = '';
  setRadio('a_scope', scope); refreshApply();   // 해외 입력칸은 fillApply 가 비움
  markNeed([]); showMealPlan(null);
  $('#tab-apply').classList.add('pre');   // 새로 작성 = 다시 한 줄 칸만
}
$('#btnNewApply').onclick = () => { resetApply(); $('#q_memo').focus(); };
let titleTimer;
/** 신청 교통비 = 지도 왕복(자차·대중교통만) + 여유분(교통비가 있을 때만 — 엔진 runApply 와 같은 규칙). 합계·티켓이 같이 씀 */
function fareParts(){
  const mode = isOverseas() ? 'overseas' : radio('a_mode'), fare = mode === 'car' || mode === 'transit' ? num($('#a_fare').value) : 0;
  return { fare, margin: fare ? (META.config.rates.fareMargin || 0) : 0 };
}
function refreshApply(){
  const ovs = isOverseas();
  $('#a_ovCard').classList.toggle('hidden', !ovs);
  [$('#a_mode_seg').closest('.row'), $('#btnRecalc')].forEach(el => el && el.classList.toggle('hidden', ovs));
  if(ovs){ $('#a_route').classList.add('hidden'); $('#a_car_row').classList.add('hidden'); }
  const mode = ovs ? 'overseas' : radio('a_mode');
  $('#a_project').classList.toggle('hidden', radio('a_category')!=='연구과제');
  $('#a_cp_row').classList.toggle('hidden', !list($('#a_companions').value).length);
  if(!ovs){ $('#a_route').classList.toggle('hidden', !mode || mode==='corporate');   // 교통편을 고르기 전엔 교통비 칸 숨김
    $('#a_car_row').classList.toggle('hidden', mode!=='corporate'); }
  const { fare, margin } = fareParts();
  const sum = readExp($('#a_exp tbody')).reduce((s,e)=>s+e.amount,0) + fare + margin;
  $('#a_total').textContent = won(sum) + (!ovs && mode!=='corporate' && !$('#a_fare').value ? ' + 교통비' : margin ? ` (교통비 여유 ${won(margin)} 포함)` : '');
  clearTimeout(titleTimer);
  titleTimer = setTimeout(async () => {
    const r = await rpc('/api/title', {reason: $('#a_reason').value});
    $('#a_title').textContent = r.apply || '사유를 입력하면 표시됩니다';
  }, 250);
}
$$('#tab-apply input, #tab-apply textarea, #tab-apply select').forEach(el => el.addEventListener('input', refreshApply));
$$('#tab-apply input[type=radio]').forEach(el => el.addEventListener('change', refreshApply));
$('#btnAddExp').onclick = () => { expRow($('#a_exp tbody'), {}, refreshApply); $('#a_exp tbody').lastElementChild.dataset.user = 'added'; };
$('#a_fare').addEventListener('input', () => { const v=$('#a_fare'); v.value = v.value ? num(v.value).toLocaleString('ko-KR') : ''; fareShot=''; $('#a_fare_desc').textContent='직접 입력'; });

$('#btnPrompt').onclick = async () => {
  const memo = $('#q_memo').value.trim();
  if(!memo){ $('#copied').textContent = '위 "한 줄로 신청" 칸에 출장 메모를 먼저 써 주세요.'; $('#q_memo').classList.add('need'); $('#q_memo').focus(); return; }
  const r = await rpc('/api/prompt', {memo}); await rpc('/api/copy', {text: r.text});
  $('#copied').textContent = '메모까지 포함해 복사됨. AI 채팅에 붙여 넣고 보내세요.';
};
$('#q_memo').addEventListener('input', () => $('#q_memo').classList.remove('need'));
$('#btnFill').onclick = async () => {
  $('#aiErr').textContent = '';
  try { const d = (await rpc('/api/parse', {text: $('#aiPaste').value})).data; quickSeq++; fillApply(d); }
  catch(e){ $('#aiErr').textContent = e.message; }
};
/* ---------- 자차 없음: 자차는 못 고르고 대중교통이 기본 ---------- */
function applyCarRule(){
  const noCar = !!(META && META.config && META.config.hasCar === false);
  const car = $('input[name=a_mode][value=car]'), tk = $('#tkModes button[data-m=car]');
  if(car){ car.disabled = noCar; const l = car.closest('label'); if(l){ l.classList.toggle('disabled', noCar); l.title = noCar ? '설정에서 자차 없음으로 되어 있어요' : ''; } }
  if(tk){ tk.disabled = noCar; tk.title = noCar ? '설정에서 자차 없음으로 되어 있어요 (설정 › 내 차에서 바꿀 수 있어요)' : ''; }
  if(noCar && !isOverseas() && (!radio('a_mode') || radio('a_mode') === 'car')){
    const t = $('input[name=a_mode][value=transit]'); if(t){ t.checked = true; t.dispatchEvent(new Event('change', {bubbles: true})); }
  }
}

/* ---------- 출장지 자동완성 (네이버 지역 검색) ---------- */
const placeGeoValid = () => !!(placeGeo && placeGeo.lng && $('#a_destination').value.includes(placeGeo.name));   // 출장지 글자를 지우거나 바꾸면 무효
/** 입력칸 아래 네이버 지역 검색 후보 목록. skip() 이 true 면 안 띄움, onPick(place) 로 고른 곳 전달 */
function attachAc(input, box, { onPick, skip = () => false }){
  let timer = null, seq = 0;
  const hide = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  async function search(){
    const q = input.value.trim();
    if(q.length < 2 || !(META.config && META.config.placesOn) || skip()) return hide();
    const my = ++seq;
    let items = null; try { items = (await rpc('/api/places', {q})).items; } catch(e){ return hide(); }
    if(my !== seq || document.activeElement !== input) return;   // 그새 더 쳤거나 칸을 떠남
    box.innerHTML = '';
    if(!items || !items.length){ const d = document.createElement('div'); d.className = 'none'; d.textContent = items ? '지도에서 못 찾았어요 — 주소를 적으면 교통비 조회 때 그 주소로 찾아요' : ''; box.appendChild(d); box.classList.toggle('hidden', !items); return; }
    items.forEach(pl => { const b = document.createElement('button'); b.type = 'button'; b.textContent = pl.name; const sm = document.createElement('small'); sm.textContent = pl.address || pl.category || ''; b.appendChild(sm); b.onmousedown = e => { e.preventDefault(); hide(); onPick(pl); }; box.appendChild(b); });
    box.classList.remove('hidden');
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(search, 350); };
  input.addEventListener('input', later);
  input.addEventListener('focus', () => { if(!skip()) later(); });
  input.addEventListener('blur', () => setTimeout(hide, 150));
  input.addEventListener('keydown', e => {
    if(box.classList.contains('hidden')) return;
    const bs = [...box.querySelectorAll('button')]; if(!bs.length) return;
    let i = bs.findIndex(b => b.classList.contains('on'));
    if(e.key === 'ArrowDown'){ e.preventDefault(); i = (i + 1) % bs.length; bs.forEach((b, j) => b.classList.toggle('on', j === i)); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); i = (i - 1 + bs.length) % bs.length; bs.forEach((b, j) => b.classList.toggle('on', j === i)); }
    else if(e.key === 'Enter' && i >= 0 && !e.isComposing){ e.preventDefault(); e.stopPropagation(); bs[i].dispatchEvent(new MouseEvent('mousedown')); }
    else if(e.key === 'Escape') hide();
  });
  return { hide };
}
function pickPlace(pl){
  placeGeo = pl; $('#a_destination').value = pl.address ? `${pl.name} (${pl.address})` : pl.name; $('#a_to').value = pl.name;
  $('#a_destination').classList.remove('need'); refreshApply();
  const m = radio('a_mode'); if(!isOverseas() && (m === 'car' || m === 'transit')) lookupFare(true);   // 고른 곳으로 교통비 새로
}
attachAc($('#a_destination'), $('#a_dest_ac'), { onPick: pickPlace, skip: placeGeoValid });
// 출장지를 직접 고치면 거기서 나온 값(지도 검색어·교통비·캡처)은 옛 장소 것 → 비우고, 다 고친 뒤(change) 다시 조회
$('#a_destination').addEventListener('input', () => { placeGeo = null; $('#a_to').value = ''; $('#a_fare').value = ''; fareShot = ''; $('#a_fare_desc').textContent = ''; refreshApply(); });
$('#a_destination').addEventListener('change', () => { const m = radio('a_mode'); if(!isOverseas() && (m === 'car' || m === 'transit')) lookupFare(false); });
for (const id of ['#a_to', '#a_from']) {   // 지도 검색어·출발지를 고치면 옛 경로의 교통비·캡처를 그대로 올렸음
  $(id).addEventListener('input', () => { if(id === '#a_to') placeGeo = null; $('#a_fare').value = ''; fareShot = ''; $('#a_fare_desc').textContent = ''; refreshApply(); });
  $(id).addEventListener('change', () => { const m = radio('a_mode'); if(!isOverseas() && (m === 'car' || m === 'transit')) lookupFare(false); });
}
/** 네이버 지도에서 찾은 도착지로 출장지 칸 채우기: 검색어(예: KAI) 그대로면 '정식 이름 (주소)', 주소가 없으면 뒤에 (주소) */
function setDestinationFromPlace(place){
  if(!place || !place.address) return;
  const dest = $('#a_destination'), cur = dest.value.trim(), term = ($('#a_to').value.trim() || cur);
  if(/\d/.test(cur) && /(시|군|구|로|길)\s/.test(cur)) return;   // 이미 주소가 들어 있음
  if(!$('#a_to').value.trim() && term) $('#a_to').value = term;   // 찾힌 검색어를 지도 검색어로 남김 — 다음 조회가 '이름 (주소)' 로 찾다 못 찾았음
  dest.value = !cur || cur === term ? `${place.name} (${place.address})` : `${cur} (${place.address})`;
  dest.classList.remove('need'); refreshApply();
}
function setFare(r, label = ''){
  if(!r || r.total == null || r.total === '') return;   // 0원도 값 (직접 넣은 0)
  if(r.mode && r.mode !== radio('a_mode')) return;   // 조회하는 동안 교통편을 바꿨으면(법인차량 등) 옛 결과는 버림
  if(r.query && r.query !== ($('#a_to').value.trim() || $('#a_destination').value.trim())){   // 조회 중에 출장지를 고쳐 줬으면 그걸로
    $('#a_to').value = r.query; $('#a_destination').value = r.query;
  }
  setDestinationFromPlace(r.place);
  if(r.place && r.place.lng) placeGeo = r.place;   // 좌표까지 알았으면 다음 조회(보고서 유류대)는 바로 좌표로
  $('#a_fare').value = r.total.toLocaleString('ko-KR'); fareShot = r.screenshot||'';
  $('#a_fare_desc').innerHTML = '<b></b> <span></span> <a href="#">캡처 보기</a>';
  $('#a_fare_desc b').textContent = r.describe; $('#a_fare_desc span').textContent = label;
  $('#a_fare_desc a').onclick = e => { e.preventDefault(); rpc('/api/open', {path: fareShot}); };
  refreshApply();
}
function lookupFare(force){
  const d = applyData();
  if(d.transport.mode==='corporate' || !d.transport.to) return;
  runJob('교통비 조회 (네이버 지도)', '/api/job/fare', {mode: d.transport.mode, to: d.transport.to, from: d.transport.from, place: d.transport.place || null, force}, r => setFare(r, r && r.source==='cache' ? '(최근 30일 내 조회값)' : ''));
}
$('#btnFare').onclick = () => lookupFare(true);
// 교통편을 바꾸면 이전 교통비는 무효 → 비우고 자동 재조회 (법인차량은 교통비 없음)
$$('input[name=a_mode]').forEach(r => r.addEventListener('change', () => {
  $('#a_fare').value = ''; fareShot = ''; $('#a_fare_desc').textContent = ''; refreshApply();
  lookupFare(false);
}));

/* ---------- 한 줄 자동 작성 ---------- */
/** 규정으로 계산한 줄만 새 값으로: 사람이 직접 추가한 줄(added)·금액을 고친 줄(edited)은 그대로 두고, 고친 과목은 규정 줄을 다시 넣지 않음 */
function replaceRuleRows(tb, isRuled, expenses){
  const kindOf = (item, memo) => item === 'travel_etc' ? `${item}:${/보험/.test(memo || '') ? 'ins' : 'roam'}` : item;   // 로밍·보험은 같은 과목 — 하나를 고치면 다른 하나가 사라졌음
  const rows = [...tb.querySelectorAll('tr')], edited = new Set(rows.filter(tr => tr.dataset.user === 'edited' || tr.dataset.user === 'kept').map(tr => kindOf(tr.querySelector('.item').value, tr.querySelector('.memo').value)));
  rows.filter(tr => !tr.dataset.user && isRuled(tr)).forEach(tr => tr.remove());
  const keep = [...tb.querySelectorAll('tr')]; tb.innerHTML = '';
  expenses.filter(e => !edited.has(kindOf(e.item, e.memo))).forEach(e => expRow(tb, e, refreshApply)); keep.forEach(tr => tb.appendChild(tr));
}
async function recalcExpenses(){
  if(isOverseas()) return recalcOverseas();   // 해외는 규정이 달라서 따로
  const start = $('#a_start').value, end = $('#a_end').value || start;
  if(!start) return;
  const r = await rpc('/api/expenses', {start, end, start_time: $('#a_start_time').value, end_time: $('#a_end_time').value, reason: $('#a_reason').value.trim()});
  // 규정으로 계산하는 숙박비·식대 줄만 새로 바꾸고, 직접 추가한 다른 경비 줄은 그대로 둔다
  const tb = $('#a_exp tbody'), ruled = new Set(r.expenses.map(e => e.item).concat(['domestic_lodging', 'meal']));
  replaceRuleRows(tb, tr => ruled.has(tr.querySelector('.item').value), r.expenses);
  showMealPlan(r); refreshApply();
}
/* ---------- 해외출장 ---------- */
const isOverseas = () => radio('a_scope') === '해외';
const OV_ITEMS = new Set(['airfare', 'overseas_per_diem', 'overseas_lodging', 'overseas_transport', 'travel_etc']);
let rateInfo = { date: '', screenshot: '' };
function setRate(r){
  if(r.rate) $('#a_rate').value = Number(r.rate).toLocaleString('en-US', { maximumFractionDigits: 2 });
  rateInfo = { date: r.date || '', screenshot: r.screenshot || '' };
  const d = $('#a_rate_desc'); d.innerHTML = '';
  if(r.rate){ d.append(`한국수출입은행 매매기준율${r.date ? ` (${r.date} 고시)` : ''} · 계산은 ${Math.round(r.rate).toLocaleString('en-US')}원`); if(r.screenshot){ const a = document.createElement('a'); a.href = '#'; a.textContent = ' · 조회 결과 보기 (결재 문서에 첨부)'; a.onclick = e => { e.preventDefault(); rpc('/api/open', {path: r.screenshot}); }; d.append(a); } }
}
// 환율: 한국수출입은행 Open API (설정의 인증키) → 값 + 결재 첨부용 조회 결과 이미지
async function lookupRate(){
  if(!META.config.fxKeySet){ alertErr('환율 API 키가 들어 있지 않은 버전이에요. 관리자에게 알려 주세요.'); return; }
  $('#a_rate_desc').textContent = '환율 불러오는 중…';
  try { setRate(await rpc('/api/fx/rate')); recalcOverseas(); }
  catch(e){ $('#a_rate_desc').textContent = ''; alertErr(e.message); }
}
let ovTimer;
async function recalcOverseas(){
  if(!isOverseas()) return;
  const start = $('#a_start').value, end = $('#a_end').value || start, grade = radio('a_grade'), rate = Number(String($('#a_rate').value).replace(/,/g, ''));
  if(!start || !grade || !(rate > 0)) { refreshApply(); return; }
  const v = id => $(id).value.trim() === '' ? '' : $(id).value;
  const r = await rpc('/api/overseas-expenses', { start, end, grade, rate, airfare: v('#a_air'), lodging: v('#a_hotel'), uber: v('#a_uber'), roaming: v('#a_roam'), insurance: v('#a_ins') });
  const tb = $('#a_exp tbody');
  replaceRuleRows(tb, tr => OV_ITEMS.has(tr.querySelector('.item').value) || ['domestic_lodging', 'meal'].includes(tr.querySelector('.item').value), r.expenses);   // 규정으로 계산하는 줄만 새로
  $('#a_meal_plan').textContent = `해외 ${r.nights}박 ${r.days}일 · ${grade} 등급 ${r.perDiem ? `일비 $${r.perDiem}/일` : '일비 없음(식대 실비)'}${$('#a_hotel').value.trim() ? '' : ` · 숙박은 한도 $${r.lodgingCap}/박으로 계산 (견적이 있으면 숙박 칸에 넣으세요)`}`;
  refreshApply();
}
['#a_air', '#a_hotel', '#a_uber', '#a_roam', '#a_ins'].forEach(id => $(id).addEventListener('input', () => { unkeep(); if(['#a_air', '#a_hotel', '#a_roam', '#a_ins'].includes(id)){ const x = $(id); x.value = x.value ? num(x.value).toLocaleString('ko-KR') : ''; } clearTimeout(ovTimer); ovTimer = setTimeout(() => { ovTimer = null; recalcOverseas(); }, 300); }));
$$('input[name=a_grade]').forEach(r => r.addEventListener('change', () => { $('#a_grade_seg').classList.remove('need'); recalcOverseas(); }));
// 국내 ↔ 해외 = 다른 신청서 → 새로 작성. 쓰던 게 있으면 묻고, [고칠게요]면 원래 쪽으로 되돌림
const applyDirty = () => ['#q_memo', '#a_reason', '#a_destination', '#a_start', '#a_purpose', '#a_companions'].some(id => $(id).value.trim()) || !!$('#a_exp tbody tr');
$$('input[name=a_scope]').forEach(r => r.addEventListener('change', async () => {
  const now = radio('a_scope');
  if(applyDirty()){
    if(!(await confirmSubmit({ title: `${now} 출장으로 새로 작성할까요?`, html: `<p class="sub">국내 출장과 해외 출장은 신청서가 달라요. 바꾸면 지금까지 입력한 내용이 모두 지워지고 ${now} 출장으로 새로 작성해요.</p>`, yes: '새로 작성' }))){ setRadio('a_scope', now === '해외' ? '국내' : '해외'); refreshApply(); return; }
    resetApply(now);
  }
  $('#a_exp tbody').innerHTML = ''; $('#a_meal_plan').textContent = '';
  if(isOverseas()){ if(!$('#a_uber').value) $('#a_uber').value = (META.config.rates && META.config.rates.uberUsdPerDay) || ''; recalcOverseas(); if(!$('#a_rate').value && META.config.fxKeySet) lookupRate(); }
  else recalcExpenses();
  refreshApply();
}));
$('#btnRate').onclick = lookupRate;
function showMealPlan(m){
  $('#a_meal_plan').textContent = m && m.summary ? `식대 내역: ${m.summary}${m.timed ? '' : '  (출발·복귀 시각을 넣으면 첫날·마지막 날 끼니를 정확히 계산해요)'}` : '';
}
// 날짜·시각이 바뀌면 숙박비·식대를 규정대로 바로 다시 계산 (입력 중엔 잠깐 기다렸다가)
let recalcTimer = null;
/** 날짜만 넣고 시각을 비우면 9시 출발·18시 복귀 (엔진 rules.DEFAULT_TIMES 와 같게). 사람이 고치면 그대로 */
function defaultTimes(){ if($('#a_start').value && !$('#a_start_time').value) $('#a_start_time').value = '09:00'; if(($('#a_end').value || $('#a_start').value) && !$('#a_end_time').value) $('#a_end_time').value = '18:00'; }
['#a_start','#a_end'].forEach(id => $(id).addEventListener('change', defaultTimes));
const unkeep = () => $$('#a_exp tbody tr').forEach(tr => { if(tr.dataset.user === 'kept' && (['domestic_lodging', 'meal'].includes(tr.querySelector('.item').value) || OV_ITEMS.has(tr.querySelector('.item').value))) delete tr.dataset.user; });   /* 날짜를 바꾸면 불러온 숙박·식대는 규정대로 다시 (해외 견적 줄은 그대로) */
['#a_start','#a_end','#a_start_time','#a_end_time'].forEach(id => ['input', 'change'].forEach(ev => $(id).addEventListener(ev, () => { unkeep(); clearTimeout(recalcTimer); recalcTimer = setTimeout(() => { recalcTimer = null; recalcExpenses(); }, 300); })));
$('#btnRecalc').onclick = recalcExpenses;
function markNeed(missing){
  const map = {'교통편': ['#a_mode_seg'], '국가 등급': ['#a_grade_seg'], '환율': ['#btnRate'], '항공권': ['#a_air'], '날짜': ['#a_start','#a_end'], '출발 시각': ['#a_start_time'], '복귀 시각': ['#a_end_time'], '출장지': ['#a_destination'], '사유': ['#a_reason'], '교통비': ['#a_fare'], '과제명': ['#a_project'], '동행목적': ['#a_companion_purpose'], '출장목적': ['#a_purpose']};
  $$('.need').forEach(el => el.classList.remove('need'));
  missing.forEach(m => (map[m]||[]).forEach(id => $(id).classList.add('need')));
}
$$('#a_start,#a_end,#a_start_time,#a_end_time,#a_destination,#a_reason,#a_fare,#a_project,#a_companion_purpose,#a_purpose').forEach(el => ['input','change'].forEach(ev => el.addEventListener(ev, () => el.classList.remove('need'))));
/* 이전에 입력한 한 줄 문장: localStorage 에 최근 30개 (출장 신청 q_hist, 방문 신청 vs_hist — select id 가 곧 저장 키) */
const HIST_MAX = 30;
const histLoad = key => { try { return JSON.parse(localStorage[key] || '[]'); } catch(e){ return []; } };
function histRender(key = 'q_hist'){
  const sel = $('#' + key); sel.length = 1;
  histLoad(key).forEach(m => { const o = document.createElement('option'); o.value = m; o.textContent = m.length > 60 ? m.slice(0, 60) + '…' : m; sel.appendChild(o); });
  sel.style.display = sel.length > 1 ? '' : 'none';
}
function histSave(memo, key = 'q_hist'){
  try { localStorage[key] = JSON.stringify([memo, ...histLoad(key).filter(m => m !== memo)].slice(0, HIST_MAX)); } catch(e){ /* 저장 공간 없음 */ }
  histRender(key);
}
for (const [key, memo] of [['q_hist', '#q_memo'], ['vs_hist', '#vs_memo'], ['pq_hist', '#pq_cmd']]){
  $('#' + key).onchange = () => { if($('#' + key).value){ $(memo).value = $('#' + key).value; $(memo).focus(); } $('#' + key).value = ''; };
  histRender(key);
}

let quickSeq = 0;   // [자동 작성] 요청 번호: AI 가 늦게 답하는 사이 [새로 작성]·국내/해외 전환을 하면 늦은 답이 새 화면을 덮지 않게
$('#btnQuick').onclick = async () => {
  const memo = $('#q_memo').value.trim();
  const seq = ++quickSeq;
  if(!memo){ $('#q_memo').focus(); return; }
  histSave(memo);
  $('#btnQuick').disabled = true; $('#q_status').textContent = '작성 중…';
  try {
    const r = await rpc('/api/quick', {memo});
    if(seq !== quickSeq) return;   // 그 사이 새로 작성함
    fillApply(r.data); markNeed(r.missing); showMealPlan(r.meals);
    const by = r.source === 'template' ? '템플릿으로 작성' : `${r.source}로 작성`;
    $('#q_status').innerHTML = '';
    const b = document.createElement('b'); b.textContent = by; $('#q_status').append(b,
      r.missing.length ? ` · 확인 필요: ${r.missing.join(', ')} (주황색 칸)` : ' · 내용 확인 후 [그룹웨어에 입력하기]를 누르세요',
      r.note ? ` · ${r.note}` : '', r.source === 'template' && !META.config.aiKeySet ? ' · 설정에서 AI 키를 넣으면 문장이 더 자연스러워져요' : '');
    if(r.fare) setFare(r.fare, '(최근 30일 내 조회값)');
    else if(r.data.transport.mode && !['corporate', 'overseas'].includes(r.data.transport.mode) && r.data.transport.to && !r.missing.includes('출장지')) lookupFare(false);   // 교통편을 안 정했으면 고를 때 계산
  } catch(e){ $('#q_status').textContent = e.message; }
  finally { $('#btnQuick').disabled = false; }
};
$('#q_memo').addEventListener('keydown', e => { if(e.key==='Enter' && (e.metaKey||e.ctrlKey)) $('#btnQuick').click(); });
/* ---------- 보내기 전 확인 모달 ---------- */
const escH = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function confirmSubmit({ title, html, note, yes = '보내기 ✦' }){
  return new Promise(res => {
    $('#cfTitle').textContent = title; $('#cfBody').innerHTML = html; $('#cfNote').innerHTML = note || ''; $('#cfYes').textContent = yes;
    $('#cfYes').disabled = false; $('#cfmModal').classList.add('on'); setTimeout(() => $('#cfYes').focus(), 50);
    const done = v => { $('#cfmModal').classList.remove('on'); ['#cfYes', '#cfNo', '#cfX'].forEach(id => $(id).onclick = null); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if(e.key === 'Escape') done(false); };
    $('#cfYes').onclick = () => done(true); $('#cfNo').onclick = $('#cfX').onclick = () => done(false);
    $('#cfmModal').onclick = e => { if(e.target.id === 'cfmModal') done(false); };
    document.addEventListener('keydown', key);
  });
}
const itemName = k => (META.items[k] || k).split('_').pop();   // '여비교통비(판)_식대' → '식대', '접대비(판)_접대비(카드)' → '접대비(카드)'
const MODE_KO = { car: '🚗 자차', transit: '🚆 대중교통', corporate: '🚐 법인차량', overseas: '✈️ 해외' };

/** 보내기 전에 묻는 창 (출장 신청·보고서 같이 씀): ① 출장 구분 — projCat 이면 과제를 목록에서, etcCat 이면 내용을 적음 ② fund 면 자금과목, 아니면 동행자 ③ ent 면 접대비.
 *  고른 값 {category, project, fund | companions, companion_purpose, entertainment(원, 안 하면 null)}. 취소 = null */
function askMeta(d, { cats, projCat, etcCat = '', fund = false, ent = false }){
  return new Promise(res => {
    const m = $('#preModal'); let cat = d.category || '', step = 1, comp = (d.companions || []).length ? 'with' : '', fd = d.fund || '';
    $('#pm_ent_max').textContent = won(META.entMax);
    const ents = (d.expenses || []).filter(e => e.item === 'entertainment'), last = ent ? 3 : 2;   // 이미 접대비 줄이 있으면(다시 누름) 그 금액으로
    let en = ents.length ? 'yes' : ''; $('#pm_ent_amt').value = (ents.length ? ents.reduce((a, e) => a + e.amount, 0) : META.entMax).toLocaleString('ko-KR');
    $('#pm_cats').innerHTML = cats.map(c => `<button class="btn" type="button" data-cat="${escH(c)}">${escH(c)}</button>`).join('');
    $('#pm_etc').value = etcCat && d.category === etcCat ? d.project || '' : '';
    $('#pm_project_q').value = ''; fillProjects(META.config, d.category === projCat ? d.project || '' : ''); $('#pm_companions').value = (d.companions || []).join(', '); $('#pm_companion_purpose').value = d.companion_purpose || '';
    const draw = () => {
      $('#pm_title').textContent = step === 1 ? '출장 구분을 골라 주세요' : step === 3 ? '접대비를 추가해드릴까요?' : fund ? '자금과목을 골라 주세요' : '동행자가 있나요?';
      $('#pm_cat').classList.toggle('hidden', step !== 1); $('#pm_comp').classList.toggle('hidden', step !== 2 || fund); $('#pm_fund').classList.toggle('hidden', step !== 2 || !fund);
      $('#pm_ent').classList.toggle('hidden', step !== 3); $('#pmEntNo').classList.toggle('sel', en === 'no'); $('#pmEntYes').classList.toggle('sel', en === 'yes'); $('#pm_ent_rows').classList.toggle('hidden', en !== 'yes');
      $$('#pm_cats [data-cat]').forEach(b => b.classList.toggle('sel', b.dataset.cat === cat));
      $('#pm_proj_row').classList.toggle('hidden', cat !== projCat); $('#pm_etc_row').classList.toggle('hidden', !etcCat || cat !== etcCat);
      $('#pmAlone').classList.toggle('sel', comp === 'alone'); $('#pmWith').classList.toggle('sel', comp === 'with');
      $('#pm_comp_rows').classList.toggle('hidden', comp !== 'with');
      $$('#pm_fund [data-fund]').forEach(b => b.classList.toggle('sel', b.dataset.fund === fd));
      $('#pmOk').textContent = step < last ? '다음' : '확인'; $('#pm_err').textContent = '';
    };
    $$('#pm_cats [data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; draw(); if(cat === etcCat) $('#pm_etc').focus(); if(cat !== projCat) return; $('#pm_project_q').focus();
      ensureProjects(() => fillProjects(META.config)); });
    $('#pmAlone').onclick = () => { comp = 'alone'; draw(); };
    $('#pmWith').onclick = () => { comp = 'with'; draw(); $('#pm_companions').focus(); };
    $$('#pm_fund [data-fund]').forEach(b => b.onclick = () => { fd = b.dataset.fund; draw(); });
    $('#pmEntNo').onclick = () => { en = 'no'; draw(); };
    $('#pmEntYes').onclick = () => { en = 'yes'; draw(); $('#pm_ent_amt').focus(); $('#pm_ent_amt').select(); };
    $('#pm_ent_amt').oninput = e => { e.target.value = e.target.value ? num(e.target.value).toLocaleString('ko-KR') : ''; };   // 경비 표 금액 칸과 같게
    const close = v => { m.classList.toggle('on', false); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if(e.key === 'Escape') close(null); else if(e.key === 'Enter' && !e.isComposing) $('#pmOk').click(); };
    $('#pmOk').onclick = () => {
      if(step === 1){
        if(!cat) return ($('#pm_err').textContent = `${cats.join('·')} 중 하나를 골라 주세요.`);
        if(cat === projCat && !$('#pm_project').value && projHits().length === 1) $('#pm_project').value = projHits()[0];   // 검색해서 하나만 남으면 Enter 로 바로
        if(cat === projCat && !$('#pm_project').value.trim()) return ($('#pm_err').textContent = '목록에서 과제를 골라 주세요.');
        if(cat === etcCat && !$('#pm_etc').value.trim()) return ($('#pm_err').textContent = `${etcCat} 내용을 적어 주세요.`);
        step = 2; return draw();
      }
      const base = { category: cat, project: cat === projCat ? $('#pm_project').value.trim() : cat === etcCat ? $('#pm_etc').value.trim() : '' };
      if(fund){ if(!fd) return ($('#pm_err').textContent = '일반경비·제조경비 중 하나를 골라 주세요.'); return close({ ...base, fund: fd }); }
      if(!comp) return ($('#pm_err').textContent = '없음·있음 중 하나를 골라 주세요.');
      const names = comp === 'with' ? list($('#pm_companions').value) : [];
      if(comp === 'with' && !names.length) return ($('#pm_err').textContent = '동행자 이름을 넣어 주세요.');
      if(names.length && !$('#pm_companion_purpose').value.trim()) return ($('#pm_err').textContent = '동행목적을 넣어 주세요.');
      if(step < last){ step = 3; return draw(); }
      if(ent && !en) return ($('#pm_err').textContent = '안 해요·추가할게요 중 하나를 골라 주세요.');
      if(en === 'yes' && !$('#pm_ent_amt').value.trim()) return ($('#pm_err').textContent = '접대비 금액을 넣어 주세요 (0원이면 0).');   // 빈 칸 ≠ 0원
      if(en === 'yes' && num($('#pm_ent_amt').value) > META.entMax) return ($('#pm_err').textContent = `접대비는 최대 ${won(META.entMax)}까지예요.`);
      close({ ...base, companions: names, companion_purpose: names.length ? $('#pm_companion_purpose').value.trim() : '', ...(ent ? { entertainment: en === 'yes' ? num($('#pm_ent_amt').value) : null } : {}) });
    };
    $('#pmCancel').onclick = $('#pmX').onclick = () => close(null);
    document.addEventListener('keydown', key);
    draw(); m.classList.toggle('on', true);
  });
}

$('#btnApply').onclick = async () => {
  $('#a_err').textContent = '';
  if(recalcTimer){ clearTimeout(recalcTimer); recalcTimer = null; await recalcExpenses(); }   // 방금 바꾼 날짜·시각·견적의 재계산이 끝난 뒤 읽음 (300ms 안에 누르면 옛 금액이 올라갔음)
  if(ovTimer){ clearTimeout(ovTimer); ovTimer = null; await recalcOverseas(); }
  let data = applyData();
  const need = [];
  if(!data.reason) need.push('사유');
  if(!data.destination) need.push('출장지');   // 빈 채로 보내면 엔진이 "'destination' 값이 필요합니다" 라고만 해서 어디를 고칠지 몰랐음
  if(!data.purpose) need.push('출장목적');
  if(!data.dates.start || !$('#a_end').value || $('#a_end').value < data.dates.start) need.push('날짜');   // 끝이 시작보다 빠르면 (해외 일비가 음수가 됐음)
  if(data.scope === '해외'){ if(!data.grade) need.push('국가 등급'); if(!(data.rate > 0) || !data.rate_shot) need.push('환율'); if(!data.expenses.some(e => e.item === 'airfare')) need.push('항공권'); }   // 조회 결과 이미지 첨부 필수 (사전품의 작성 기준)
  else if(!data.transport.mode) need.push('교통편');
  else if(data.transport.mode !== 'corporate' && data.transport.total === undefined) need.push('교통비');   // 0원은 허용 (비운 것만 막음)
  if(need.length){ markNeed(need); $('#a_err').textContent = `${need.join(', ')}을(를) 넣어 주세요.`; return; }
  const noAmt = [...$$('#a_exp tbody tr')].filter(tr => !tr.querySelector('.amt').value.trim());   // 빈 칸 ≠ 0원
  if(noAmt.length){ noAmt.forEach(tr => tr.querySelector('.amt').classList.add('need')); $('#a_err').textContent = `금액이 빈 경비 ${noAmt.length}줄이 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`; return; }
  // 출장 구분(기본값 없음)·동행자는 보낼 때 묻는다 — 다른 빈 칸을 먼저 막은 뒤라 다시 누를 때 또 묻지 않게
  const { entertainment, ...meta } = (await askMeta(data, { cats: ['일반', '연구과제'], projCat: '연구과제', ent: true })) || {}; if(!meta.category) return;
  setRadio('a_category', meta.category); $('#a_project').value = meta.project; $('#a_companions').value = meta.companions.join(', '); $('#a_companion_purpose').value = meta.companion_purpose;
  // 접대비: 창에서 고른 대로 경비 표의 접대비 줄을 한 줄로 맞춤 (다시 누르면 그 금액으로 물음, 안 해요면 지움)
  { const tb = $('#a_exp tbody'), olds = [...tb.querySelectorAll('tr')].filter(tr => tr.querySelector('.item').value === 'entertainment'), memo = olds.length ? olds[0].querySelector('.memo').value : '';
    olds.forEach(tr => tr.remove());
    if(entertainment !== null){ expRow(tb, { item: 'entertainment', amount: entertainment, memo }, refreshApply); tb.lastElementChild.dataset.user = 'added'; } }
  refreshApply();
  data = { ...applyData(), ...meta };
  // 연구과제: 사업=그 과제로 품의 → 그 과제 참여연구원이어야 사업코드도움에 나오고 결재가 남 (경영지원부 2026-11-20)
  if(data.category === '연구과제' && !(await confirmSubmit({ title: '잠깐! 과제의 참여연구원이 맞으시죠?', yes: '네, 맞아요',
    html: `<div class="cf-title">${escH(data.project)}</div>
      <p>연구과제 출장은 품의의 <b>사업을 이 과제</b>로, 예산과목을 <b>선급과제비(연구활동비)</b>로 올려요.</p>
      <p>이 과제에 <b>참여연구원으로 등록</b>돼 있어야 해요. 아니면 경영지원부에 먼저 확인해 주세요.</p>`,
    note: '참여연구원이 아니면 [취소] 후 출장구분을 \'일반\'으로 바꿔 주세요.' }))) return;
  let plan; try { plan = await rpc('/api/plan', data); } catch(e){ $('#a_err').textContent = e.message; return; }
  // 보낼 내용 확인
  const t = data.transport, fare = t.mode === 'corporate' ? 0 : Number(t.total || 0), margin = t.mode !== 'corporate' && fare ? (META.config.rates.fareMargin || 0) : 0;
  const rows = [...(t.mode !== 'corporate' && t.total !== undefined && t.total !== null ? [{ item: '교통비', amount: fare + margin, memo: margin ? `왕복 ${won(fare)} + 여유 ${won(margin)}` : '왕복' }] : []), ...plan.expenses.map(e => ({ item: itemName(e.item), amount: e.amount, memo: e.memo }))];
  if(data.category === '연구과제') rows.forEach(r => { r.memo = `${r.item}${r.memo ? ' · ' + r.memo : ''}`; r.item = '선급과제비(연구활동비)'; });   // 엔진과 같게: 과제 출장은 예산과목이 하나
  const sum = rows.reduce((a, r) => a + r.amount, 0);
  const ok = await confirmSubmit({ title: '출장신청, 이대로 올릴까요?', html: `
    <div class="cf-title">${escH(plan.title)}</div>
    <dl class="cf-grid"><dt>출장지</dt><dd>${escH(data.destination)}</dd><dt>기간</dt><dd>${escH(data.dates.start)} ${escH(data.dates.start_time)} ~ ${escH(data.dates.end)} ${escH(data.dates.end_time)}</dd>
      <dt>교통편</dt><dd>${MODE_KO[t.mode] || '-'}${t.mode === 'corporate' && t.corporate_car ? ' · ' + escH(t.corporate_car) : ''}${data.scope === '해외' ? ` · ${escH(data.grade)} 등급 · USD ${Math.round(data.rate).toLocaleString('en-US')}원 (한국수출입은행, ${escH(data.rate_date)} 캡처 첨부)` : ''}</dd>
      <dt>구분</dt><dd>${escH(data.category)}${data.project ? ' · ' + escH(data.project) : ''}</dd>
      ${data.companions.length ? `<dt>동행자</dt><dd>${escH(data.companions.join(', '))} · ${escH(data.companion_purpose)}</dd>` : ''}
      <dt>출장목적</dt><dd>${escH(data.purpose)}</dd></dl>
    <div class="cf-sec">경비 (품의)</div>
    <table class="cf-tbl"><thead><tr><th>예산과목</th><th>적요</th><th style="text-align:right">금액</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${escH(r.item)}</td><td>${escH(r.memo || '')}</td><td class="n">${won(r.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="2">합계</td><td class="n">${won(sum)}</td></tr></tfoot></table>`,
    note: '보내면 품의서입력 → 결재상신 → 본문까지 채우고 작성 창을 띄워요. <b>보관·상신은 직접</b> 눌러요.' });
  if(!ok) return;
  runJob('출장신청서 입력', '/api/job/apply', {data}, () => { loadTrips(); resetApply(); gwMap = null; });   // 끝나면 폼 비움, 상태는 다음에 탭 열 때 그룹웨어에서 다시
};

/* ---------- 내 출장 / 보고서 ---------- */
let gwMap = null;            // 그룹웨어 품의 상태 (key → 행). [그룹웨어 상태 확인] 후 채워짐
let gwAll = [];
/* 상태는 그룹웨어 기준: 품의가 그룹웨어에 있으면 그 결재상태, 없으면 '그룹웨어에 없음', 연결 자체가 없으면 '미입력' */
const DONE = /완료|종결/;   // 결재 끝남 (출장보고서 결재 문서는 '종결'로 옴)
const REJECTED = /반려|문서삭제/;   // 결재반려·반려취소, 또는 결재 문서가 지워져 품의만 남은 상태
const stWord = st => DONE.test(st) ? '승인' : REJECTED.test(st) ? '반려' : /상신대기|미상신|보관|임시|^$/.test(st || '') ? '상신 전' : '결재 중';   // 그룹웨어 결재상태 → 쉬운 말
const pill = (label, st, tip) => `<span class="pill ${DONE.test(st) ? 'ok' : REJECTED.test(st) ? 'bad' : ''}" title="${escH(tip || st || '')}">${label} ${stWord(st)}</span>`;
const gwPill = (label, link) => {
  if(!link) return '';
  const r = gwMap && gwMap[link.key];
  return pill(label, r ? r.status || '' : '', `순번 ${link.seq}${r && r.status ? ' · ' + r.status : ''}${r && r.docNo ? ' · ' + r.docNo : ''}`);
};
async function loadTrips(){
  let {trips} = await rpc('/api/trips');
  trips.filter(t => !t.gwApply).forEach(t => rpc('/api/trip/forget', {id: t.id}));   // 순번 없는 기록(중간에 멈춘 입력)은 정리
  if(!gwMap){ $('#trips').innerHTML = '<p class="sub">그룹웨어 상태를 확인하는 중이에요…</p>'; renderOrphans([]); return; }
  // 목록은 그룹웨어 품의가 기준: 적요에 '출장'이 든 품의. 앱 기록(출장 기간·보고서 초안)은 순번으로 붙인다
  const byApply = {}, byReport = {};
  trips.forEach(t => { if(t.gwApply && !byApply[t.gwApply.key]) byApply[t.gwApply.key] = t; if(t.gwReport) byReport[t.gwReport.key] = t; });
  // 연결이 끊긴 보고 품의(적요 = "…로 인한 출장 보고")를 같은 출장에 다시 붙인다 (예: 보고서 올리다 앱을 끈 경우)
  for(const r of gwAll){
    if(byReport[r.key] || !(r.trip === 'report' || /출장\s*보고/.test(r.memo || ''))) continue;
    const ad = x => x.ym.replace('-', '') + String(x.day).padStart(2, '0');   // 같은 사유로 여러 번 간 출장: 보고 품의일 이전 신청 중 가장 늦은 것 (전엔 가장 최근 출장에 붙였음)
    const t = trips.filter(x => x.gwApply && !x.gwReport && gwMap[x.gwApply.key] && x.reportMemo === (r.memo || '').trim() && ad(x.gwApply) <= ad(r)).sort((a, b) => ad(b.gwApply).localeCompare(ad(a.gwApply)))[0];
    if(t){ t.gwReport = { key: r.key, ym: r.ym, day: r.day, seq: r.seq }; byReport[r.key] = t; rpc('/api/trip/link-report', {id: t.id, row: r}); }
  }
  const stOf = k => ((gwMap[k] || {}).status || '');
  const rows0 = () => gwAll.filter(r => (r.trip !== undefined ? r.trip === 'apply' : /출장/.test(r.memo || '')) && !byReport[r.key]);   // trip '' = 다른 양식 문서 (적요에 '출장'이 있어도 출장 아님)   // 결재양식이 '출장신청…'인 품의 (상신 전엔 적요로)
  const applyDay = r => r.ym.replace('-', '') + String(r.day).padStart(2, '0');
  const isRejected = r => { const t = byApply[r.key]; const d = reportDoc(r); return REJECTED.test(stOf(r.key)) || !!(t && t.gwReport && REJECTED.test(stOf(t.gwReport.key))) || !!(d && REJECTED.test(d.status)); };   // 보고 결재 문서가 반려된 것도 (맨 위로)
  // 정산(결의서전송)됨 = 그룹웨어 품의의 결의금액 > 0 또는 이 PC 기록의 결의번호. 예전 방식의 '보고 품의'는 이때 무시한다
  const settled = r => ((gwMap[r.key] || {}).sent || 0) > 0;   // 그룹웨어 API 값만 (이 PC 기록으로 판단하지 않음 — 2026-10-22)
  const nz = x => String(x || '').replace(/\s/g, '');
  // 올라간 출장보고서 결재 문서: 이 PC에서 올린 건 제목으로. 그룹웨어에서 직접 올린 건(이 PC 기록 없음)은 출장 이름이 같고 신청 뒤에 올라간 보고서를 짝지음
  // (목록 API가 결의 전송 금액을 주지 않아 정산 여부로는 알 수 없음). 같은 이름 출장이 여러 번이면 최근 신청부터 그 뒤 가장 이른 보고서를 하나씩
  // ponytail: 같은 이름 출장 중 앞의 것만 보고서를 늦게 올리면 짝이 바뀔 수 있음 — 결의서입력 API로 품의↔결의를 직접 잇게 되면 그걸로
  const core = x => nz(x).replace(/^(\([^)]*\)|\[[^\]]*\])+/, '').replace(/(으?로인한)?출장(보고)?(의건)?$/, '');   // '(결재라인수정)[양식] KAI 기술 지원 출장의 건' → 'KAI기술지원'
  const dnum = x => String(x || '').replace(/\D/g, '').slice(0, 8);
  const mine = new Set(), paired = {};
  const firstDoc = list => { const c = list.sort((a, b) => dnum(a.date).localeCompare(dnum(b.date))); const i = c.findIndex((d, k) => !REJECTED.test(d.status) || k === c.length - 1); return c[i]; };   // 건너뛴 반려 문서는 다른 같은 이름 출장 것일 수 있어 남겨 둠   // 반려된 뒤 다시 올린 보고서가 있으면 그것 (전엔 옛 반려 문서에 붙어 계속 '반려'로 보였음)
  // 이름이 같은 출장이 여럿이면 보고 문서 하나를 두 출장에 붙이지 않는다 (최근 신청부터, 신청일 이후 가장 이른 문서)
  rows0().sort((a, b) => applyDay(b).localeCompare(applyDay(a))).forEach(r => { const t = byApply[r.key]; const d = t && firstDoc(gwReportDocs.filter(d => !mine.has(d) && nz(d.title) === nz(t.reportDocTitle) && dnum(d.date) >= applyDay(r))); if(d){ paired[r.key] = d; mine.add(d); } });
  rows0().filter(r => !paired[r.key] && DONE.test(stOf(r.key))).sort((a, b) => applyDay(b).localeCompare(applyDay(a))).forEach(r => {
    const c = core(r.docTitle || r.memo);
    const d = c && firstDoc(gwReportDocs.filter(d => !mine.has(d) && core(d.title) === c && dnum(d.date) >= applyDay(r)));
    if(d){ paired[r.key] = d; mine.add(d); }
  });
  const reportDoc = r => paired[r.key] || null;
  const allDone = r => { const t = byApply[r.key]; const d = reportDoc(r); if(d) return DONE.test(d.status) && DONE.test(stOf(r.key)); return !!(t && t.gwReport && DONE.test(stOf(r.key)) && DONE.test(stOf(t.gwReport.key))); };   // 신청·보고 결재 둘 다 끝남
  let rows = rows0()
    .sort((a, b) => (b.ym + b.day.padStart(2, '0') + b.seq.padStart(5, '0')).localeCompare(a.ym + a.day.padStart(2, '0') + a.seq.padStart(5, '0')))
    .sort((a, b) => Number(isRejected(b)) - Number(isRejected(a)));   // 반려된 출장이 맨 위
  const done = rows.filter(allDone);
  if(!showDone) rows = rows.filter(r => !allDone(r));
  $('#trips').innerHTML = rows.length ? '' : '<p class="sub">진행 중인 출장 품의가 없어요.</p>';
  rows.forEach(r => {
    const t = byApply[r.key];
    const el = document.createElement('div'); el.className = 'item';
    const links = t ? [t.gwApply, t.gwReport].filter(Boolean) : [{ key: r.key, seq: r.seq }];
    const locked = links.some(l => gwMap[l.key] && gwMap[l.key].locked);
    const approved = DONE.test(stOf(r.key));   // 신청 결재가 종결(결재완료)돼야 보고서를 쓸 수 있다
    const applyRejected = REJECTED.test(stOf(r.key));
    const reportSt = t && t.gwReport ? stOf(t.gwReport.key) : '';
    const reportRejected = REJECTED.test(reportSt), reportDone = DONE.test(reportSt);
    // 신청 반려 → 고쳐서 [다시 신청]. 보고 반려 → [보고서 다시 올리기](전에 쓴 내용 그대로 열림, 이전 보고 품의는 지우고 새로)
    const rdoc = reportDoc(r);   // 출장보고서 결재가 올라갔으면 그 상태를 보여 주고, 반려가 아니면 버튼은 안 보임
    const rdocRejected = !!rdoc && REJECTED.test(rdoc.status);
    const isSettled = settled(r) || !!rdoc;
    // 정산 결의를 이미 전송했으면 경비를 다시 쓰지 않는다 → 다음 할 일은 출장보고서 결재 창 올리기(결의서입력 → 결재상신)
    const repLabel = '보고서 작성';   // 상태와 상관없이 같은 버튼. 눌렀을 때 결의 전송·보고 상신 여부는 그룹웨어에서 보고 이어서 함
    if(applyRejected || reportRejected || rdocRejected) el.classList.add('rejected');
    el.innerHTML = `<div><b></b>${gwPill('신청', links[0])}${rdoc ? pill('보고', rdoc.status || '', `${rdoc.status || ''} · ${rdoc.docNo}`) : isSettled ? '<span class="pill ok">정산 전송됨</span>' : t && t.gwReport ? gwPill('보고', t.gwReport) : ''}
      <div class="sub" style="margin:2px 0 0"></div>${applyRejected ? '<div class="err" style="margin-top:4px">신청이 반려됐어요. 반려 사유를 그룹웨어에서 확인하고 [다시 신청]으로 고쳐 올리세요. 반려된 품의는 [삭제]로 지울 수 있어요.</div>' : (reportRejected || rdocRejected) ? '<div class="err" style="margin-top:4px">보고서가 반려됐어요. 반려 사유를 확인하고 고쳐서 다시 올리세요.</div>' : ''}</div>
      <div class="inline"><button class="btn small danger del">삭제</button>${t && applyRejected ? '<button class="btn again primary">다시 신청</button>' : ''}${approved && !reportDone && (!rdoc || rdocRejected) ? `<button class="btn primary rep">${repLabel}</button>` : ''}</div>`;
    el.querySelector('b').textContent = (r.docTitle || r.memo || '').replace(/^\[[^\]]*\]\s*/, '');
    const md = d => d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '';
    // 결의로 나간 금액(sendUnitAm). 신청 금액 = 결의 + 환원
    const amt = r.sent > 0 ? `신청 ${r.total}원 · 정산 ${r.sent.toLocaleString('ko-KR')}원` : `${r.total}원`;
    el.querySelector('.sub').textContent = t ? `${md(t.start)}${t.end && t.end !== t.start ? ' ~ ' + md(t.end) : ' 당일'} 출장 · ${amt}` : `${Number(r.ym.slice(5, 7))}월 ${r.day}일 신청 · ${amt}`;
    if(el.querySelector('.again')) el.querySelector('.again').onclick = () => repeatTrip(t.id, true);   // 반려된 신청만: 그대로 불러와 고쳐 올림 (승인된 출장엔 버튼 없음 — 다시 올리는 걸로 보였음, 사용자 요청 2026-11-10)
    if(el.querySelector('.rep')) el.querySelector('.rep').onclick = async () => {   // 이 PC 기록이 없거나 그룹웨어에서 들여온 기록이면 결재 문서 본문을 (다시) 읽어 채운다
      if(t && t.status !== '그룹웨어') return openReport(t.id);
      const {id, filled, note} = await rpc('/api/trip/adopt', {row: r});
      if(!filled) alertErr(`결재 문서 본문을 읽지 못했어요${note ? ' (' + note + ')' : ''}. 기간·출장지는 직접 채워 주세요.`);
      else if(note) alertErr(note);   // 본문은 읽었지만 출장일을 못 읽음 → 품의일로 채운 기간이니 고쳐야 함
      openReport(id);
    };
    const del = el.querySelector('.del');
    if(locked) del.remove();   // 결재가 진행 중이거나 끝난 품의는 지울 수 없으니 버튼도 안 보임
    else del.onclick = () => t ? deleteTrip(t, links) : deleteGwRows([r]);
    $('#trips').appendChild(el);
  });
  if(done.length){
    const p = document.createElement('p'); p.className = 'sub'; p.style.marginTop = '10px';
    const a = document.createElement('a'); a.href = '#'; a.textContent = showDone ? `결재가 모두 끝난 출장 ${done.length}건 숨기기` : `결재가 모두 끝난 출장 ${done.length}건 보기`;
    a.onclick = e => { e.preventDefault(); showDone = !showDone; loadTrips(); };
    p.appendChild(a); $('#trips').appendChild(p);
  }
  renderOrphans(trips, new Set(rows0().map(r => r.key)));
}
let showDone = false;   // 신청·보고 결재가 모두 끝난 출장은 기본으로 숨김
function deleteTrip(t, links){
  const msg = links.length
    ? `'${t.reason}' 출장을 삭제할까요?\n\n그룹웨어 품의(${links.map(l => '순번 ' + l.seq).join(', ')})도 함께 삭제돼요. 결재가 진행 중이면 삭제하지 않아요. 되돌릴 수 없어요.`
    : `'${t.reason}' 출장 기록을 이 PC에서 지울까요? (그룹웨어와 연결된 품의 기록은 없어요)`;
  if(!confirm(msg)) return;
  if(!links.length) return rpc('/api/trip/forget', {id: t.id}).then(loadTrips);
  runJob('출장 삭제', '/api/job/trip-delete', {id: t.id}, () => { loadTrips(); autoGwCheck(true); });
}
/** 개발 중에만: 목록을 API 로 읽었는지 화면에서 읽었는지 표시 */
function showVia(r){ const el = $('#gwVia'); if(!el || !(META.config && META.dev)) return; el.classList.remove('hidden');
  el.textContent = r.via === 'api' ? `API · ${(r.ms / 1000).toFixed(1)}초` : `화면 읽기 · ${(r.ms / 1000).toFixed(1)}초${r.apiError ? ' · API 실패: ' + r.apiError.slice(0, 60) : ''}`;
  el.className = 'pill ' + (r.via === 'api' ? 'ok' : 'bad'); }
let refundChecked = false;   // 환원 점검은 앱 켜고 한 번만, 목록을 보여 준 뒤 뒤에서
function refundCheckOnce(){ if(refundChecked) return; refundChecked = true; setTimeout(() => runJob('정산 환원 점검', '/api/job/refund-check', {}, null, {quiet: true, onSkip: () => { refundChecked = false; }}), 500); }   // 다른 작업 때문에 건너뛰면 다음 목록 갱신 때 다시
let gwReportDocs = [];   // 출장보고서 결재 문서 (결의서입력 → 결재상신으로 올린 것)
function setGw(rows, docs){ gwAll = rows || []; gwMap = Object.fromEntries(gwAll.map(r => [r.key, r])); if(docs) gwReportDocs = docs; try { localStorage.gw_rows = JSON.stringify(gwAll); localStorage.gw_rdocs = JSON.stringify(gwReportDocs); } catch(e){ /* 저장 공간 없음 */ } }
try { if(localStorage.gw_rows) setGw(JSON.parse(localStorage.gw_rows), JSON.parse(localStorage.gw_rdocs || '[]')); } catch(e){ /* 캐시 없음 */ }   // 지난 결과를 먼저 보여주고 뒤에서 갱신
function renderOrphans(trips, shown = new Set()){
  if(!gwMap){ $('#gwOrphans').classList.add('hidden'); return; }
  const linked = new Set(trips.flatMap(t => [t.gwApply, t.gwReport].filter(Boolean).map(l => l.key)));
  const rows = gwAll.filter(r => !r.locked && !linked.has(r.key) && !shown.has(r.key) && (r.trip !== undefined ? !!r.trip : /출장/.test(r.memo || '')));   // 결재가 걸린 품의는 못 지우니 안 보여 줌   // 출장 관련(결재양식·적요)인데 위 목록에 안 붙은 품의만. 적요 없는 다른 품의는 건드리지 않음
  $('#gwOrphans').classList.toggle('hidden', !rows.length);
  const box = $('#gwRows'); gwRows = rows;
  box.innerHTML = '<table class="gw"><thead><tr><th style="width:28px"><input type="checkbox" id="gwAllCb" style="width:auto"></th><th>품의일</th><th>순번</th><th>적요</th><th class="num">총금액</th><th>결재상태</th></tr></thead><tbody></tbody></table>';
  const tb = box.querySelector('tbody');
  rows.forEach(r => {
    const tr = document.createElement('tr'); if(r.locked) tr.className = 'locked';
    tr.innerHTML = '<td><input type="checkbox" style="width:auto"></td><td></td><td></td><td></td><td class="num"></td><td></td>';
    const cb = tr.querySelector('input'); cb.dataset.key = r.key; cb.disabled = r.locked; cb.title = r.locked ? '결재가 진행 중이거나 끝나서 삭제할 수 없어요' : '';
    const td = tr.querySelectorAll('td');
    td[1].textContent = `${r.ym} ${r.day}일`; td[2].textContent = r.seq; td[3].textContent = r.memo || '(적요 없음)'; td[4].textContent = r.total; td[5].textContent = (r.status || '-') + (r.locked ? ' (삭제 불가)' : '');
    tb.appendChild(tr);
  });
  const sync = () => { $('#btnGwDel').disabled = !$$('#gwRows tbody input:checked').length; };
  $('#btnGwDel').onclick = () => { const keys = new Set($$('#gwRows tbody input:checked').map(c => c.dataset.key)); deleteGwRows(rows.filter(r => keys.has(r.key))); };   // [선택 삭제] (핸들러가 빠져 눌러도 아무 일 없었음 — 2026-11-10)
  tb.querySelectorAll('input').forEach(c => c.onchange = sync);
  $('#gwAllCb').onchange = e => { tb.querySelectorAll('input:not(:disabled)').forEach(c => c.checked = e.target.checked); sync(); };
  sync();
}
let gwRows = [];
let gwAutoAt = 0;
async function autoGwCheck(force){   // 탭을 열 때 그룹웨어 상태를 조용히 확인 (1분에 한 번, 다른 작업 중이면 건너뜀)
  if((!force && Date.now() - gwAutoAt < 60 * 1000) || !$('#gwPill').classList.contains('ok')) return;
  const cur = await rpc('/api/job').catch(() => null);
  if(cur && (cur.state === 'running' || cur.state === 'waiting')) return;
  gwAutoAt = Date.now();
  runJob('그룹웨어 상태 확인', '/api/job/gw-list', gwRange(), r => { setGw(r.rows, r.reportDocs); showVia(r); loadTrips(); refundCheckOnce(); }, {quiet: true, onEnd: () => { if(gwAgain){ gwAgain = false; setTimeout(gwRefresh, 300); } }});
}
$('#btnGwList').onclick = () => runJob('그룹웨어 상태 확인', '/api/job/gw-list', gwRange(), r => { setGw(r.rows, r.reportDocs); showVia(r); loadTrips(); refundCheckOnce(); }, {quiet: true, onEnd: () => { if(gwAgain){ gwAgain = false; setTimeout(gwRefresh, 300); } }});
/* 조회 기간(날짜): 기본 오늘부터 3개월 전까지, 최대 1년. 바꾸면 바로 다시 읽고, 선택은 이 PC에 기억.
   끝 날짜는 기본으로 '오늘'을 따라온다 (gw_follow). 끝을 직접 지난 날로 고른 기간만 그 날에 고정.
   예전엔 '저장한 날 = 끝 날짜'인지로 따라올지 정했는데, 조회할 때마다 저장한 날을 오늘로 덮어써서 앱을 켜 둔 채 날이 바뀌면
   끝이 그대로 멈췄음 → 오늘 올린 출장보고서가 조회에서 빠져 [보고서 작성]이 다시 보였음 (사용자 제보 2026-11-10: 끝 11/08, 보고서 11/10) */
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const gwFollow = () => { try { return localStorage.gw_follow !== '0'; } catch(e){ return true; } };   // 표시가 없으면(예전 버전에서 넘어옴) 따라옴
const setGwFollow = on => { try { localStorage.gw_follow = on ? '1' : '0'; } catch(e){ /* */ } };
function gwRange(){
  const today = new Date(), def = monthsAgo(today, 3);
  let from = $('#gwFrom').value || ymd(def), to = $('#gwTo').value || ymd(today);
  if(gwFollow() && to !== ymd(today)){   // 날짜가 바뀌었으면 같은 길이로 오늘까지 밈
    const nf = new Date(`${from}T00:00:00`); nf.setDate(nf.getDate() + Math.round((new Date(`${ymd(today)}T00:00:00`) - new Date(`${to}T00:00:00`)) / 864e5)); from = ymd(nf); to = ymd(today);
  }
  if(from > to) [from, to] = [to, from];
  const lim = new Date(`${to}T00:00:00`); lim.setFullYear(lim.getFullYear() - 1);
  if(from < ymd(lim)) from = ymd(lim);   // 최대 1년
  $('#gwFrom').value = from; $('#gwTo').value = to;
  try { localStorage.gw_from = from; localStorage.gw_to = to; } catch(e){ /* */ }
  // 빠른 버튼 표시: 끝이 오늘이고 시작이 정확히 n개월 전이면 그 버튼을 켬
  $$('#gwRange .quickr .btn').forEach(b => { const d = monthsAgo(today, Number(b.dataset.m)); b.classList.toggle('on', to === ymd(today) && from === ymd(d)); });
  return {from, to};
}
let gwAgain = false;   // 목록을 읽는 중에 기간을 바꾸면 끝난 뒤 새 기간으로 한 번 더 (버튼이 꺼져 있어 click() 이 무시됐음)
let gwRetry = 0;
const gwRefresh = () => { clearTimeout(gwRetry); if($('#btnGwList').disabled) gwRetry = setTimeout(gwRefresh, 1000); else $('#btnGwList').click(); };   // 다른 숨은 작업(환원 점검 등) 중이어도 끝나면 새 기간으로
$$('#gwRange .quickr .btn').forEach(b => b.onclick = () => { const today = new Date(), d = monthsAgo(today, Number(b.dataset.m)); $('#gwFrom').value = ymd(d); $('#gwTo').value = ymd(today); setGwFollow(true); gwRange(); gwRefresh(); });
try { const f = localStorage.gw_from, t = localStorage.gw_to; if(f && t){ $('#gwFrom').value = f; $('#gwTo').value = t; } } catch(e){ /* */ }   // 저장한 기간 되살리기 (끝이 오늘을 따라오면 gwRange 가 밀어 줌)
gwRange();
$('#gwTo').onchange = () => { setGwFollow($('#gwTo').value >= ymd(new Date())); gwRange(); gwRefresh(); };   // 끝을 지난 날로 고르면 고정, 오늘로 돌리면 다시 따라옴
$('#gwFrom').onchange = () => { if(gwFollow()) $('#gwTo').value = ymd(new Date()); gwRange(); gwRefresh(); };   // 시작만 바꿈: 방금 고른 시작 날짜는 밀지 않게 끝부터 오늘로
function deleteGwRows(pick){
  if(!pick.length) return;
  const keys = pick.map(r => r.key);
  const lines = pick.map(r => `· ${r.ym} ${r.day}일 순번 ${r.seq}  ${r.memo || ''}  ${r.total}`).join('\n');
  if(!confirm(`그룹웨어에서 품의 ${pick.length}건을 삭제할까요? 되돌릴 수 없어요.\n\n${lines}`)) return;
  runJob(`품의 ${pick.length}건 삭제`, '/api/job/gw-delete', { keys }, () => autoGwCheck(true));
};

async function repeatTrip(id, keep = false){
  const {data} = await rpc('/api/repeat', {id, keep});
  $$('nav button')[0].click();
  quickSeq++; fillApply(data); markNeed(keep ? [] : ['날짜']); showMealPlan(null);   // quickSeq: 늦게 온 [자동 작성] 답이 불러온 신청을 덮지 않게
  if(keep && isOverseas()) for (const tr of $$('#a_exp tbody tr')) {   /* 해외: 저장된 견적 줄 금액을 입력칸으로 되살림 (비어 있으면 다시 계산 때 항공·보험이 빠졌음) */
    const it = tr.querySelector('.item').value, m = tr.querySelector('.memo').value, v = tr.querySelector('.amt').value;
    if(it === 'airfare') $('#a_air').value = v; else if(it === 'overseas_lodging' && !/한도/.test(m)) $('#a_hotel').value = v;
    else if(it === 'travel_etc') $(/보험/.test(m) ? '#a_ins' : '#a_roam').value = v; else if(it === 'overseas_transport'){ const u = /\$([\d.]+)\s*x/.exec(m); if(u) $('#a_uber').value = u[1]; } }
  if(keep){ $$('#a_exp tbody tr').forEach(tr => { tr.dataset.user = 'kept'; }); recalcExpenses(); }   /* 'kept' = 날짜·견적을 바꾸면 다시 규정대로 */   // 반려 신청의 경비 줄은 그대로 (규정 줄로 보고 다시 계산해 고친 금액·해외 견적이 사라졌음)
  $('#q_status').textContent = keep ? '반려된 신청을 그대로 불러왔어요. 반려 사유대로 고친 뒤 [그룹웨어에 입력하기]를 누르세요. 반려된 품의는 목록에서 [삭제]로 지울 수 있어요.' : '지난 출장 내용을 불러왔어요. 날짜만 고르면 경비는 규정대로 다시 계산돼요.';
  $('#a_start').focus();
  lookupFare(false);   // 교통비는 다시 조회 (최근 30일 조회값 있으면 바로, 없으면 네이버 지도)
}
function schedRow(r={}){
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><input></td><td><input></td><td><textarea style="min-height:38px"></textarea></td><td><button class="btn small">✕</button></td>`;
  const [d,p,x] = tr.querySelectorAll('input,textarea'); d.value=r.date||''; p.value=r.place||''; x.value=r.detail||'';
  tr.querySelector('button').onclick = () => tr.remove();
  $('#r_sched tbody').appendChild(tr);
}
// 정산에 들어가는 줄 = 영수증이 붙은 줄 (자차의 '출장 유류비' 줄만 예외). 엔진 rules.claimable 과 같은 규칙 — 영수증 없는 줄은 흐리게, 합계에서 뺌
const claimableTr = tr => JSON.parse(tr.dataset.proofs || '[]').length > 0 || ((reportTransport && reportTransport.mode) === 'car' && tr.querySelector('.item').value === 'domestic_transport' && /^출장 유류비 \(/.test(tr.querySelector('.memo').value.trim()));
const refreshReport = () => {
  const trs = [...$('#r_exp tbody').querySelectorAll('tr')];
  trs.forEach(tr => { const ok = claimableTr(tr); tr.style.opacity = ok ? '' : '.5'; tr.title = ok ? '' : '영수증이 없어 정산에서 빠져요'; });
  const out = trs.filter(tr => !claimableTr(tr)).length;
  $('#r_total').textContent = won(trs.filter(claimableTr).reduce((s, tr) => s + num(tr.querySelector('.amt').value), 0)) + (out ? ` (영수증 없는 ${out}줄 제외)` : '');
};
let reportPrompt = '';
function fillReport(d){
  $('#r_category').value = d.category || ''; $('#r_project').value = d.project || ''; $('#r_fund').value = d.fund || '';   // 출장구분·자금과목은 기본값 없이 [보내기] 때 창으로 고름 (연구과제 출장만 정부과제 미리)
  for(const k of ['period','destination','visit_org','purpose','report']) $('#r_'+k).value = d[k]||'';
  $('#r_companions').value = (d.companions||[]).join(', ');
  $('#r_sched tbody').innerHTML = ''; (d.schedule||[]).forEach(schedRow);
  $('#r_exp tbody').innerHTML = ''; (d.expenses||[]).forEach(e => expRow($('#r_exp tbody'), e, refreshReport));
  reportAttachments = d.attachments||[];
  reportTransport = d.transport || null;
  const tm = reportTransport && reportTransport.mode;
  $('#btnFuel').classList.toggle('hidden', !(tm === 'car' || !tm));   // 교통편을 모르는 출장(그룹웨어에서 가져옴)도 자차일 수 있으니 보여 줌
  const carWord = (META.config.carFuel === 'electric') ? '내 차 기준 (전기차, 네이버 기본 전비)' : '내 차 연료·연비 8km/L';
  $('#r_fuel_hint').textContent = tm === 'car' ? ` 자차 유류대는 [🚗 유류대 조회]로 네이버 지도(${carWord}) 캡처를 증빙으로 넣어요. 통행료·하이패스는 영수증을 [+ 경비 추가]로 따로 올리세요.` : tm === 'corporate' ? ' 법인차량은 주유소 영수증을 증빙으로 넣어 주세요.' : tm === 'transit' ? ' 대중교통은 승차권·영수증을 증빙으로 넣어 주세요.' : ' 신청서에서 교통편을 못 읽었어요. 자차였으면 [🚗 유류대 조회], 대중교통이면 승차권 영수증을 넣어 주세요.';
  $('#r_attach').textContent = reportAttachments.length ? `첨부: ${reportAttachments.map(p=>p.split(/[\\/]/).pop()).join(', ')}` : '';
  refreshReport();
}
let reportTransport = null;   // 신청 때 교통편 (자차면 유류대 = 네이버 지도 8km/L 캡처가 증빙)
$('#btnFuel').onclick = () => lookupFuel();
/** 자차면 유류대(네이버 지도 8km/L 캡처)를 조회. 이미 증빙 캡처가 붙은 교통비 줄이 있으면 안 함 */
function maybeFuel(){
  const hasFuel = [...$('#r_exp tbody').querySelectorAll('tr')].some(tr => tr.querySelector('.item').value === 'domestic_transport' && (/^출장 유류비 \(/.test(tr.querySelector('.memo').value.trim()) || JSON.parse(tr.dataset.proofs || '[]').some(p => /^교통비_car/.test(String(p).split(/[\\/]/).pop()))));   // 통행료·주차 영수증은 유류비 줄이 아님 (그걸 보고 유류대 조회를 건너뛰었음)
  if(reportTransport && reportTransport.mode === 'car' && !hasFuel) lookupFuel();
}
function revealReport(){ const v = $('#reportView'); if(!v.classList.contains('pre')) return; v.classList.remove('pre'); v.classList.add('reveal'); setTimeout(() => v.classList.remove('reveal'), 600); }
$('#rManual').onclick = e => { e.preventDefault(); revealReport(); maybeFuel(); };
function lookupFuel(){
  // 도착지: 신청 때 지도 검색어 → 없으면(그룹웨어에서 가져온 출장) 보고서의 출장지. '이름 (주소)' 꼴이면 주소로 찾는 게 정확
  const t = reportTransport || {}, dest = $('#r_destination').value.trim(), addr = (/\(([^)]*)\)\s*$/.exec(dest) || [])[1];
  const to = t.to || (addr && /\d/.test(addr) ? addr : dest);
  if(!to) return alertErr('출장지를 먼저 적어 주세요. 그 이름으로 네이버 지도에서 찾아요.');
  const tid = currentTrip && currentTrip.trip_id;
  runJob('유류대 조회 (네이버 지도)', '/api/job/fare', {mode: 'car', to, from: t.from, place: t.place || null, force: true, fuelOnly: true}, r => {   // fuelOnly: 읽은 값을 묻지 않고 유류비만 바로 넣음
    if(!r || r.fuel == null || !currentTrip || currentTrip.trip_id !== tid) return;   // 0원도 값. 묻는 사이 다른 출장을 열었으면 넣지 않음
    const tb = $('#r_exp tbody');
    const proofName = tr => (JSON.parse(tr.dataset.proofs || '[]')[0] || '').split(/[\\/]/).pop();
    // 이전 지도 캡처 줄·신청 때 예상 유류비 줄(증빙 없음, '출장 유류비…')만 새 값으로. 영수증 붙은 줄, 사람이 직접 쓴 통행료·택시 줄(증빙 없어도)은 그대로
    const memoOf = tr => tr.querySelector('.memo').value.trim();
    [...tb.querySelectorAll('tr')].filter(tr => tr.querySelector('.item').value === 'domestic_transport' && (/^교통비_car/.test(proofName(tr)) || (!proofName(tr) && (!memoOf(tr) || /^출장 유류비/.test(memoOf(tr)))))).forEach(tr => tr.remove());
    expRow(tb, { item: 'domestic_transport', amount: (Number(r.fuel) || 0) * 2, memo: `출장 유류비 (왕복, ${r.basis || '연비 8km/L'} 네이버 지도 기준)`, proofs: r.screenshot ? [r.screenshot] : [] }, refreshReport);   // 유류대만. 통행료·하이패스는 영수증으로
    refreshReport();
  });
}
let reportOpenSeq = 0;   // 마지막으로 연 보고서 — 앞서 연 출장의 불러오기가 늦게 끝나 지금 화면을 덮지 않게
async function openReport(id){
  const seq = ++reportOpenSeq;
  const {trips} = await rpc('/api/trips'); const t = trips.find(x => x.id === id);
  if(t && t.gwReport && !t.report){   // 이 PC엔 내용이 없고 그룹웨어에 보고 품의가 있음 → 경비를 그룹웨어에서
    return runJob('보고서 불러오기', '/api/job/report-load', {id}, async res => { if(seq !== reportOpenSeq) return; const pr = await rpc('/api/draft', {id}); showReport(id, {...pr, draft: res.draft}, res.fromGw ? ` · 그룹웨어 보고 품의에서 경비 ${res.fromGw}줄을 불러왔어요. 증빙과 보고사항은 다시 넣어 주세요` : ''); }, {quiet: true, userAction: true});
  }
  const d = await rpc('/api/draft', {id}); if(seq === reportOpenSeq) showReport(id, d);
}
async function showReport(id, r, extra = ''){
  setFold('#rFold', false);
  if(!currentTrip || currentTrip.trip_id !== r.draft.trip_id){ rqFiles = []; $('#rq_memo').value = ''; ['#r_err', '#rq_status', '#rErr'].forEach(id => { const x = $(id); if(x) x.textContent = ''; }); if($('#rPaste')) $('#rPaste').value = ''; }   // 다른 출장으로 바뀌면 영수증·메모·이전 출장의 오류 문구 비움
  currentTrip = r.draft; reportPrompt = r.prompt;
  renderRqFiles();
  $('#r_heading').textContent = r.draft.reason; $('#r_trip').textContent = `신청 ID ${id}` + (r.resumed ? ' · 전에 작성하던 보고서를 불러왔어요' : '') + extra;
  $('#r_title').textContent = (await rpc('/api/title', {reason: r.draft.reason})).report;
  fillReport(r.draft);
  $('#tripList').classList.add('hidden'); $('#reportView').classList.remove('hidden');
  $('#reportView').classList.toggle('pre', !r.resumed);   // 처음 쓰는 보고서: 영수증·한 줄 칸만 → [✦ 자동 작성]하면 아래가 펼쳐짐
  if(r.resumed) maybeFuel();
  maybeGuide();
}
function reportData(keepEmpty = false){
  return {...currentTrip, category: $('#r_category').value, fund: $('#r_fund').value, project: $('#r_project').value,
    period: $('#r_period').value.trim(), destination: $('#r_destination').value.trim(),
    visit_org: $('#r_visit_org').value.trim(), companions: list($('#r_companions').value),
    purpose: $('#r_purpose').value.trim(), report: $('#r_report').value.trim(),
    schedule: [...$('#r_sched tbody').querySelectorAll('tr')].map(tr => { const [d,p,x]=tr.querySelectorAll('input,textarea'); return {date:d.value, place:p.value, detail:x.value}; }),
    expenses: readExp($('#r_exp tbody'), keepEmpty).map(({empty, ...e}) => e), attachments: reportAttachments, transport: reportTransport};
}
/* 보고서 자동 작성: 영수증 파일들 + 한 줄 메모를 다 넣은 뒤 [자동 작성] → 메모로 보고사항·일정, 영수증은 AI 로 경비 줄 */
let rqFiles = [];
/** 쓰던 보고서를 저장: 화면을 떠날 때(메뉴·목록·앱 닫기). 안 하면 다시 열 때 신청 내용으로 새로 채워져 자동 작성으로 읽은 영수증(경비 줄 증빙)과 보고사항이 사라졌음 (사용자 제보 2026-11-10).
 *  자동 작성 전(영수증·한 줄 칸만 보이는 상태)은 저장 안 함 — 저장하면 다시 열 때 빈 보고서가 '작성하던 것'으로 펼쳐짐 */
function keepReport(force = false){   // force: 화면을 떠난 뒤 끝난 영수증 읽기 결과도 저장
  if(!currentTrip || (!force && $('#reportView').classList.contains('hidden')) || $('#reportView').classList.contains('pre')) return;
  rpc('/api/report/keep', {id: currentTrip.trip_id, data: reportData(true)}).catch(() => {});
}
window.addEventListener('beforeunload', keepReport);
const RQ_EXT = /\.(png|jpe?g|jfif|gif|webp|bmp|tiff?|pdf)$/i;   // rules.js PROOF_EXT 와 같게
function renderRqFiles(){
  const box = $('#rq_files'); box.innerHTML = '';
  rqFiles.forEach((f, i) => {
    const c = document.createElement('span'); c.className = 'chip';
    c.innerHTML = '<span class="nm"></span><button title="빼기">×</button>';
    c.querySelector('.nm').textContent = f.split(/[\\/]/).pop(); c.querySelector('.nm').title = f;
    c.querySelector('button').onclick = () => { rqFiles.splice(i, 1); renderRqFiles(); };
    box.appendChild(c);
  });
  syncRQuick();
}
function addRqFiles(paths){
  const bad = paths.filter(p => p && !RQ_EXT.test(p));
  const attached = new Set([...$$('#r_exp tbody tr')].flatMap(tr => JSON.parse(tr.dataset.proofs || '[]')));   /* 이미 경비 줄에 붙은 영수증을 또 읽으면 같은 영수증이 두 번 청구됐음 */
  const again = paths.filter(p => p && attached.has(p));
  rqFiles = [...new Set([...rqFiles, ...paths.filter(p => p && RQ_EXT.test(p) && !attached.has(p))])];
  if(again.length) $('#rq_status').textContent = `이미 경비 줄에 붙은 영수증 ${again.length}개는 다시 읽지 않아요.`;
  renderRqFiles();
  if(bad.length) $('#rq_status').textContent = `${bad.some(b => /\.hei[cf]$/i.test(b)) ? 'HEIC 사진은 받지 않아요. JPG·PNG로 바꿔서 넣어 주세요' : '이미지·PDF만 넣을 수 있어요'} (뺀 파일: ${bad.map(b => b.split(/[\\/]/).pop()).join(', ')})`;
}
/** 이미 읽어서 경비 줄에 붙은 증빙 (읽고 나면 rqFiles 는 비우니까 이걸로 봐야 함) */
const hasProofs = () => [...$('#r_exp tbody').querySelectorAll('tr')].some(tr => JSON.parse(tr.dataset.proofs || '[]').length);
function syncRQuick(keepStatus){
  const memo = !!$('#rq_memo').value.trim(), files = rqFiles.length > 0 || hasProofs();
  $('#btnRQuick').disabled = !memo || !!$('#btnRQuick').dataset.busy;   // 영수증은 없어도 됨 (누를 때 두 번 확인)
  if(keepStatus || $('#btnRQuick').dataset.busy) return;
  $('#rq_status').textContent = memo ? (files ? '' : '영수증 없이도 작성할 수 있어요 (정산할 게 없으면).') : '② 한 줄 메모를 넣으면 [자동 작성]을 누를 수 있어요.';
}
$('#rq_memo').addEventListener('input', syncRQuick);
$('#btnRQuick').onclick = async () => {
  if(!currentTrip || !$('#rq_memo').value.trim()) return syncRQuick();
  if(!rqFiles.length && !hasProofs() && !confirmNoProof()) return;   // 전에 읽어 경비 줄에 붙은 증빙이 있으면 안 물음
  const btn = $('#btnRQuick'); btn.disabled = true; btn.dataset.busy = '1'; $('#rq_status').textContent = '보고사항 작성 중…';
  try {
    const tid0 = currentTrip.trip_id;
    const r = await rpc('/api/report-quick', {id: tid0, memo: $('#rq_memo').value});
    if(!currentTrip || currentTrip.trip_id !== tid0) return;   // 기다리는 사이 다른 출장을 열었으면 버림 (그 출장에 이 출장 내용이 들어갔음)
    const cur = reportData(true), keep = k => (Array.isArray(cur[k]) ? cur[k].length : String(cur[k] || '').trim()) ? cur[k] : r.data[k];   // 화면에서 고친 기간·출장지 등은 그대로
    fillReport({...r.data, ...Object.fromEntries(['period', 'destination', 'visit_org', 'companions', 'project', 'category', 'fund', 'purpose'].map(k => [k, keep(k)])), report: r.data.report || cur.report, schedule: (r.data.schedule || []).length ? r.data.schedule : cur.schedule, expenses: cur.expenses.some(e => e.amount !== '' || (e.proofs || []).length) ? cur.expenses : r.data.expenses, attachments: cur.attachments});   // 화면에서 고친 경비·증빙은 유지
    revealReport();
    const how = (r.source === 'template' ? '템플릿으로 작성' : `${r.source}로 작성`) + (r.note ? ` · ${r.note}` : '');
    $('#rq_status').textContent = how + ' · 영수증 읽는 중…';
    const paths = rqFiles;
    if(!paths.length){ $('#rq_status').textContent = how + ' · 영수증 없이 작성 · 확인 후 [그룹웨어에 정산 입력하기]'; maybeFuel(); return; }   // 자차면 이어서 유류대 조회
    const tid = currentTrip.trip_id;
    runJob(`영수증 ${paths.length}개 읽기`, '/api/job/receipts', {paths, period: receiptPeriod()}, res => {
      if(!currentTrip || currentTrip.trip_id !== tid) return;   // 읽는 동안 다른 출장을 열었으면 그 출장 화면에 넣지 않음
      applyReceipts(res.rows || []);
      rqFiles = []; renderRqFiles(); syncRQuick(true);
      keepReport(true);   // 읽는 동안 다른 메뉴로 갔어도 읽은 영수증이 남게
      $('#rq_status').textContent = how + ` · 영수증 ${paths.length}개 반영 · 확인 후 [그룹웨어에 입력하기]`;
      maybeFuel();   // 영수증 다 읽은 뒤 (작업은 하나씩) 자차면 유류대 조회
    });
  } catch(e){ $('#rq_status').textContent = e.message; }
  finally { delete btn.dataset.busy; syncRQuick(true); }
};
$('#btnAddDay').onclick = () => schedRow();
$('#btnAddRExp').onclick = () => { expRow($('#r_exp tbody'), {}, refreshReport); $('#r_exp tbody').lastElementChild.dataset.touched = '1'; };
$('#btnNewReport').onclick = async () => {   // 신청 내용만 남기고 영수증·메모·경비·보고사항 다 비움 (그룹웨어 기록은 안 건드림)
  if(!currentTrip) return;
  if(!confirm('작성 중인 보고서 내용(영수증·메모·경비·보고사항)을 모두 비우고 새로 시작할까요?')) return;
  rqFiles = []; $('#rq_memo').value = ''; $('#r_err').textContent = '';
  await rpc('/api/report/keep', {id: currentTrip.trip_id, data: null});   // 저장해 둔 것도 지움 (안 그러면 다시 열 때 예전 내용이 돌아옴)
  await showReport(currentTrip.trip_id, await rpc('/api/draft', {id: currentTrip.trip_id, fresh: true}));
};
$('#btnBack').onclick = () => { keepReport(); $('#reportView').classList.add('hidden'); $('#tripList').classList.remove('hidden'); };
$('#btnBackTop').onclick = () => $('#btnBack').click();
$('#btnRPrompt').onclick = async () => {
  const memo = $('#rq_memo').value.trim();
  if(!memo){ $('#rcopied').textContent = '위 "한 줄 메모" 칸에 한 일을 먼저 써 주세요.'; $('#rq_memo').focus(); return; }
  await rpc('/api/copy', {text: reportPrompt + memo + '\n'}); $('#rcopied').textContent = '메모까지 포함해 복사됨';
};
$('#btnRFill').onclick = async () => {
  $('#rErr').textContent = '';
  try { const d = (await rpc('/api/parse', {text: $('#rPaste').value})).data; fillReport({...reportData(true), ...d}); }
  catch(e){ $('#rErr').textContent = e.message; }
};
/* 영수증: 끌어다 놓기·파일 고르기 → 자동 작성 때 AI 분류 → 경비 줄로 */
function receiptPeriod(){ const d = reportData(); return d.period || ''; }
/** 분류 결과를 경비 표에 반영: 같은 예산과목의 '증빙 없는 줄'(신청 때 예상 금액)은 영수증 줄로 바꾸고, 영수증마다 한 줄 + 증빙 1개 */
/* got: main 이 읽어 같은 날 식대는 이미 한 줄로 묶은 줄들 (proofs 는 그 줄에 붙일 파일 전부) */
function applyReceipts(got){
  const tb = $('#r_exp tbody');
  const rowsOf = () => [...tb.querySelectorAll('tr')].map(tr => ({ tr, item: tr.querySelector('.item').value, proofs: JSON.parse(tr.dataset.proofs || '[]') }));
  const items = new Set(got.filter(g => g.item).map(g => g.item));
  rowsOf().filter(r => (items.has(r.item) || !claimableTr(r.tr)) && !r.proofs.length && !r.tr.dataset.touched).forEach(r => r.tr.remove());   // 예상 금액 줄 → 실제 영수증으로 대체. 영수증이 안 온 과목의 예상 줄도 지움 (영수증 없이는 정산 못 함 — 자차 유류비 줄만 남김). 사람이 손댄 줄은 둠
  got.forEach(g => {
    const proofs = g.proofs || [];
    const odd = g.refund ? '(취소·환불)' : g.currency && g.currency !== 'KRW' ? `(${g.currency} ${g.amount} — 원화로)` : '';   // 외화·취소 영수증은 금액을 비워 사람이 넣게 (외화 숫자가 원으로, 취소가 결제로 들어갔음)
    const memo = g.failed ? '' : [g.date && g.date.slice(5).split('-').map(Number).join('/'), g.memo || g.vendor, odd].filter(Boolean).join(' ');   // 거래처비고 형식 "10/2 1인 조식"
    const people = (g.item || 'meal') === 'meal' && !g.failed ? (g.people || guessPeople(g.amount, g.memo || '')) : 0;
    const noAmt = g.failed || !!odd || g.amount === '' || g.amount == null || isNaN(Number(g.amount));   // 0원 영수증도 금액 (빈 것만 못 읽음)
    expRow(tb, { item: g.item || 'meal', amount: noAmt ? '' : g.amount, memo: people ? withPeople(memo, people) : memo, people, proofs, date: g.failed ? '' : g.date, meal: g.failed ? '' : g.meal, kind: g.failed ? '' : (g.kind || '') }, refreshReport);
    const tr = tb.lastElementChild; tr.classList.add('fromai');
    if(g.failed || !g.item || noAmt) tr.querySelectorAll('select,input').forEach(x => x.classList.add('need'));
  });
  refreshReport();
  confirmMealCaps();   // 한도 넘은 식대가 있으면 끼니·인원 확인 모달
  const bad = got.filter(g => g.failed || !g.item || g.amount === '' || g.amount == null || g.refund || (g.currency && g.currency !== 'KRW')).length;
  $('#r_err').textContent = bad ? `영수증 ${bad}개는 제대로 못 읽었어요 (주황색 칸). 과목·금액을 확인해 주세요.` : '';
  $('#r_exp').scrollIntoView({ block: 'center', behavior: 'smooth' });
}
{
  const dz = $('#r_drop');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', e => addRqFiles([...e.dataTransfer.files].map(f => window.api.pathForFile(f))));
  $('#btnPickReceipts').onclick = async () => { const {paths} = await rpc('/api/pick-proofs', {many: true}); addRqFiles(paths || []); };
  // 창 아무 데나 떨어뜨려도 앱이 파일을 열어 버리지 않게
  ['dragover', 'drop'].forEach(ev => window.addEventListener(ev, e => { if(!e.target.closest || !e.target.closest('#r_drop, #po_drop, #pq_drop, #ac_drop')) e.preventDefault(); }));
}
$('#reportView').addEventListener('input', e => { if(e.target.classList) e.target.classList.remove('need'); });   // 입력 시작하면 빈 칸 표시 해제
$('#btnReport').onclick = async () => {
  $('#r_err').textContent = '';
  let d = reportData();
  for(const [k, id, label] of [['destination', '#r_destination', '출장지'], ['period', '#r_period', '출장일시']]) if(!String(d[k] || '').trim()){ $('#r_err').textContent = `${label}을(를) 넣어 주세요.`; $(id).classList.add('need'); if(typeof revealIn === 'function') revealIn($(id)); $(id).scrollIntoView({block: 'center'}); return; }   // 엔진의 '보고서: 출장지을…' 대신 칸을 보여 줌
  if(!d.report){ $('#r_err').textContent = '담당업무 및 보고사항을 입력해 주세요.'; $('#r_report').classList.add('need'); return; }
  $$('#r_sched textarea').forEach(x => x.classList.toggle('need', !x.value.trim()));
  if(!d.schedule.length || d.schedule.some(r => !r.detail)){ $('#r_err').textContent = '출장일정의 세부 활동 내용을 날짜마다 적어 주세요.'; return; }
  // 금액 빈 칸은 0원이 아니다 (영수증을 못 읽은 줄 등) — 0원은 그대로 보낼 수 있음
  const noAmt = [...$$('#r_exp tbody tr')].filter(tr => !tr.querySelector('.amt').value.trim());
  if(noAmt.length){ noAmt.forEach(tr => tr.querySelector('.amt').classList.add('need')); $('#r_err').textContent = `금액이 빈 경비 ${noAmt.length}줄이 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`; return; }
  const noProof = [...$$('#r_exp tbody tr')].filter(tr => !claimableTr(tr)).length;
  if(noProof && !confirm(`영수증이 없는 경비 ${noProof}줄은 정산에서 빠져요 (흐린 줄). 이대로 진행할까요?`)) return;
  if(![...$$('#r_exp tbody tr')].some(claimableTr) && !confirm('정산할 경비가 없어요. 신청한 금액을 전부 환원하고 보고서만 올릴까요?')) return;
  // 식대 인원이 빈 줄: 금액으로 짐작해 넣고 적요의 "N인"도 맞춘 뒤 확인받는다
  const noPpl = [...$$('#r_exp tbody tr')].filter(claimableTr).filter(tr => tr.querySelector('.item').value === 'meal' && tr.querySelector('.ppl') && !tr.querySelector('.ppl').value && tr.querySelector('.memo').value.trim());
  noPpl.forEach(tr => { const said = (/(\d+)\s*인/.exec(tr.querySelector('.memo').value) || [])[1], n = said ? Number(said) : guessPeople(num(tr.querySelector('.amt').value), tr.querySelector('.memo').value);   /* 적요에 'N인'을 썼으면 그대로 */ tr.querySelector('.ppl').value = n; tr.querySelector('.memo').value = withPeople(tr.querySelector('.memo').value, n); tr.querySelector('.ppl').classList.add('need'); });
  const empty = [...$$('#r_exp tbody tr')].filter(claimableTr).filter(tr => !tr.querySelector('.memo').value.trim());   // 빠지는 줄은 적요를 안 채워도 됨
  if(noPpl.length && !empty.length){ $('#r_err').textContent = `식대 ${noPpl.length}줄의 인원을 금액으로 짐작해 넣었어요(주황색). 맞는지 보고 다시 눌러 주세요.`; return; }
  if(empty.length){   // 적요(= 거래처비고) 빈 줄은 AI 가 영수증으로 채우고 확인받는다
    $('#btnReport').disabled = true; $('#r_err').textContent = `적요가 빈 ${empty.length}줄을 영수증으로 채우는 중…`;
    try { await Promise.all(empty.map(fillMemo)); } finally { $('#btnReport').disabled = false; }
    const still = empty.filter(tr => !tr.querySelector('.memo').value.trim());
    $('#r_err').textContent = still.length ? `적요를 못 채운 줄이 있어요. 날짜·내용을 적어 주세요 (예: 9/28 1인 석식).` : '적요를 영수증으로 채웠어요. 확인 후 다시 눌러 주세요.';
    still.forEach(tr => tr.querySelector('.memo').classList.add('need'));
    return;
  }
  if(!(await confirmMealCaps())){ $('#r_err').textContent = '식대 한도 확인을 닫았어요. 금액·인원을 확인하고 다시 눌러 주세요.'; return; }
  // 출장구분(+ 정부과제면 과제)·자금과목은 출장 신청처럼 보낼 때 창으로 묻는다 — 다른 빈 칸을 먼저 막은 뒤
  const meta = await askMeta(d, { cats: ['로봇', '천문', '생산', '기타', '정부과제'], projCat: '정부과제', etcCat: '기타', fund: true }); if(!meta) return;
  $('#r_category').value = meta.category; $('#r_project').value = meta.project; $('#r_fund').value = meta.fund;
  d = { ...d, ...meta };
  d.expenses = reportData().expenses;   // 모달에서 맞춘 금액·인원 반영
  // 보낼 내용 확인: 채주에 실제로 들어갈 줄 (같은 날 식대는 한 줄로 묶인 모양 그대로)
  let pre, bItem = ''; try { const pv = await rpc('/api/report-preview', {data: d}); pre = pv.lines; bItem = pv.budgetItem || ''; } catch(e){ $('#r_err').textContent = e.message; return; }
  const sumR = pre.reduce((a, e) => a + e.amount, 0), PAY = { personal: '개인', card: '법인카드' };
  const okR = await confirmSubmit({ title: '출장보고서·정산, 이대로 보낼까요?', html: `
    <div class="cf-title">${escH($('#r_title').textContent)}</div>
    <dl class="cf-grid"><dt>출장일시</dt><dd>${escH(d.period)}</dd><dt>출장지</dt><dd>${escH(d.destination)}${d.visit_org && d.visit_org !== d.destination ? ' · ' + escH(d.visit_org) : ''}</dd>
      <dt>출장구분</dt><dd>${escH(d.category)}${d.project ? ' · ' + escH(d.project) : ''}</dd><dt>자금과목</dt><dd>${escH(d.fund)}</dd>
      <dt>보고사항</dt><dd>${escH(d.report)}</dd><dt>일정</dt><dd>${d.schedule.map(x => `${escH(x.date)} ${escH(x.place)} — ${escH(x.detail)}`).join('<br>')}</dd></dl>
    <div class="cf-sec">채주로 들어갈 내용${pre.some(e => e.dup) ? ' <span class="sub">(같은 날 식대는 한 줄로)</span>' : ''}</div>
    ${pre.length ? `<table class="cf-tbl"><thead><tr><th>예산과목</th><th>거래처비고</th><th>결제</th><th>증빙</th><th style="text-align:right">금액</th></tr></thead>
      <tbody>${pre.map(e => `<tr><td>${bItem ? escH(bItem) + "<br><span class=sub>" + escH(itemName(e.item)) + "</span>" : escH(itemName(e.item))}</td><td>${escH(e.memo)}</td><td>${PAY[e.pay] || '개인'}${e.pay === 'card' ? (e.noVat ? ' · 면세' : ` · 부가세 ${won(Math.floor(e.amount / 11))}`) : ''}</td><td>${e.proofs ? `<span class="cf-ok">✓${e.proofs > 1 ? ' ' + e.proofs : ''}</span>` : '<span class="cf-no">없음</span>'}</td><td class="n">${won(e.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4">합계</td><td class="n">${won(sumR)}</td></tr></tfoot></table>` : '<p class="sub">정산할 경비가 없어요 — 신청 금액 전액을 환원해요.</p>'}`,
    note: '보내면 결의서전송(채주·첨부·환원) → <b>[전송]까지 앱이 해요</b> → 결재상신 → 본문까지 채우고 작성 창을 띄워요. <b>상신은 직접</b>. 품의 한도를 넘는 금액은 한도까지만 청구돼요.' });
  if(!okR) return;
  runJob('출장보고서 입력', '/api/job/report', {data: d}, () => { gwMap = null; loadTrips(); autoGwCheck(true); });   // 옛 상태는 버리고 바로 다시 읽음 (안 읽으면 목록이 '확인하는 중'에 멈춤)
};

/* ---------- 설정 ---------- */
/** 연구과제 과제명 = 그룹웨어 사업코드도움 목록에서 내 부서를 뺀 것 (참여연구원으로 등록된 과제만 나옴). keep: 목록에 없어도 남길 값 */
let projLoading = false, projNames = [];
const projectNames = (c, keep) => [...new Set([...(c.budgetDepts || []).filter(n => n !== c.budgetDept), keep].filter(Boolean))];
/** 검색 단어가 모두 든 이름만 (띄어쓰기·대소문자 무시) */
const matchNames = (names, q) => { const ws = String(q || '').toLowerCase().split(/\s+/).filter(Boolean); return names.filter(n => { const t = n.replace(/\s/g, '').toLowerCase(); return ws.every(w => t.includes(w)); }); };
const projEmpty = () => projLoading ? '과제 목록을 불러오는 중…' : '고를 수 있는 과제가 없어요 (참여연구원 등록 확인)';
/** 과제 목록이 비었으면 그룹웨어에서 다시 받는다. redraw: 받기 시작할 때·끝났을 때 다시 그리기 */
function ensureProjects(redraw){ if(projectNames(META.config).length || projLoading) return; projLoading = true; redraw(); loadProfile(false, () => { projLoading = false; redraw(); }); }
function fillProjects(c, keep = $('#pm_project').value){
  projNames = projectNames(c, keep);
  $('#pm_project').value = keep || '';
  drawProjects();
}
const projHits = () => matchNames(projNames, $('#pm_project_q').value);
function drawProjects(){   // 고른 건 강조
  const hits = projHits(), cur = $('#pm_project').value;
  $('#pm_proj_info').textContent = cur ? `선택: ${cur}` : projNames.length ? `${hits.length === projNames.length ? '' : hits.length + ' / '}${projNames.length}개` : '';   // 검색으로 가려져도 고른 게 보이게
  $('#pm_project_list').innerHTML = hits.length ? hits.map(n => `<div class="${n === cur ? 'sel' : ''}" data-v="${escH(n)}">${escH(n)}</div>`).join('')
    : `<p>${projNames.length ? '검색 결과가 없어요' : projEmpty()}</p>`;
}
$('#pm_project_q').oninput = drawProjects;
$('#pm_project_list').onclick = e => { const d = e.target.closest('[data-v]'); if(d){ $('#pm_project').value = d.dataset.v; drawProjects(); } };
/** 예산 부서 선택: 그룹웨어 사업코드 목록 (없으면 지금 값만) */
function fillDepts(c){   // 고를 게 두 개 이상이면 선택 상자, 아니면 글자 칸
  const list = [...new Set([c.budgetDept, ...(c.budgetDepts || [])].filter(Boolean))];
  const many = list.length > 1;
  $('#s_dept').classList.toggle('hidden', !many); $('#s_dept_text').classList.toggle('hidden', many);
  $('#s_dept').innerHTML = '';
  list.forEach(n => { const o = document.createElement('option'); o.value = o.textContent = n; $('#s_dept').appendChild(o); });
  fillProjects(c);
  $('#s_dept').value = c.budgetDept || list[0] || '';
  $('#s_dept_text').value = c.budgetDept || '';
}
const deptValue = () => ($('#s_dept').classList.contains('hidden') ? $('#s_dept_text') : $('#s_dept')).value.trim();
async function loadProfile(force, onEnd = null){   // 그룹웨어에서 이름·품의부서·사업코드 목록. onEnd: 성공·실패 상관없이 끝나면
  runJob('내 정보 불러오기', '/api/job/gw-profile', {force}, async () => { META = await rpc('/api/meta'); const c = META.config; $('#s_name').value = c.name; fillDepts(c); $('#s_msg').textContent = '그룹웨어에서 불러왔어요'; }, {quiet: true, onEnd});
}
$('#btnProfile').onclick = () => loadProfile(true);
$('#btnSave').onclick = async () => {
  await rpc('/api/config', {name: $('#s_name').value.trim(), budgetDept: deptValue(), defaultOrigin: $('#s_origin').value.trim()});
  $('#s_msg').textContent = '저장됨'; META = await rpc('/api/meta'); syncApplyDefaults();
};
$('#btnLogin').onclick = () => runJob('로그인 확인', '/api/job/login', {}, () => checkGw(false));
/** 설정 화면을 저장된 값으로 다시 그린다 (탭 들어올 때마다) */
function renderSettings(){
  const c = META.config;
  $('#s_name').value = c.name; fillDepts(c); $('#s_origin').value = c.defaultOrigin;
  loadAiSettings(); showGwSaved();
}
/** 설정에서 온 값만 신청서에 맞춘다: 출발지가 비어 있거나 예전 기본 출발지 그대로면 새 기본 출발지로 (직접 고친 값은 그대로) */
let lastOrigin = '';
function syncApplyDefaults(){
  const now = META.config.defaultOrigin || '', cur = $('#a_from').value.trim();
  if((!cur || cur === lastOrigin) && cur !== now){ $('#a_from').value = now; if(cur){ $('#a_fare').value = ''; fareShot = ''; $('#a_fare_desc').textContent = ''; refreshApply(); } }   // 출발지가 바뀌면 옛 경로 교통비·캡처는 버림
  lastOrigin = now;
}
const aiKeyRow = () => { const cli = ($('#s_ai').value === 'claude_cli'); $('#s_key').closest('.row').classList.toggle('hidden', cli); $('#btnAiClear').classList.toggle('hidden', cli); };   // Claude Code 는 키 없이 그 PC 로그인으로
const aiModelOf = k => { const c = META.config; return c.aiModelFor && c.aiModelFor === k ? c.aiModel || '' : ''; };   // 모델 칸은 그 AI 에 저장한 것만 (다른 AI 로 바꾸면 비움)
function loadAiSettings(clearKey = false){   // clearKey: 저장·삭제 뒤에만 키 칸을 비움 (뒤에서 '내 정보 불러오기'가 끝나며 다시 그릴 때 치던 키가 지워졌음 — 2026-11-10)
  const c = META.config, sel = $('#s_ai');
  sel.innerHTML = '<option value="none">사용 안 함 (템플릿)</option>' + Object.entries(META.providers).map(([k,v]) => `<option value="${k}">${v.label}</option>`).join('');
  sel.value = c.aiProvider || (c.aiBuiltin ? 'gemini' : 'none'); $('#s_model').value = aiModelOf(sel.value);
  $('#s_model').placeholder = META.providers[sel.value] ? `기본: ${META.providers[sel.value].model}` : '비우면 기본 모델';
  if(!c.aiTeamKey) $('#s_ai_note').textContent = '이 실행에는 팀 공용 Gemini 키가 들어 있지 않아요 (설치본에만 내장). Gemini·Claude·OpenAI 모두 개인 키가 있어야 해요.';   // 개발 실행·키 없이 만든 빌드
  const keyHint = () => { const k = $('#s_ai').value; $('#s_key').placeholder = c.aiKeySet && !c.aiBuiltin && c.aiProvider && k !== c.aiProvider && k !== 'none' ? '이 회사의 API 키를 넣어 주세요 (예전 회사 키는 이 회사에 쓰지 않아요)' : c.aiKeySet && !c.aiBuiltin ? '저장됨 (바꾸려면 새 키 입력)' : k === 'gemini' && c.aiBuiltin ? '팀 공용 Gemini 키 사용 중 (개인 키를 넣으면 그게 우선)' : k === 'none' ? '' : 'API 키 붙여넣기 (필수)'; };
  $('#btnAiClear').hidden = !(c.aiKeySet && !c.aiBuiltin);   // 개인 키가 있을 때만. 팀 공용 키는 앱에 들어 있어 지울 수 없음
  if(clearKey) $('#s_key').value = ''; keyHint(); aiKeyRow(); sel.oninput = () => { $('#s_key').value = ''; keyHint(); aiKeyRow(); };   // 설정을 열 때마다 리스너가 쌓이지 않게 (덮어쓰기)

  const r = c.rates; $('#s_lodging').value = r.lodgingPerNight; $('#s_breakfast').value = r.breakfast; $('#s_lunch').value = r.lunch; $('#s_dinner').value = r.dinner; $('#s_fare_margin').value = r.fareMargin ?? 20000;
  $('#s_rank').value = c.rank || 'staff'; $('#s_car_fuel').value = c.carFuel || 'gasoline'; $('#s_car_type').value = c.carType || '1'; $('#s_has_car').value = c.hasCar === false ? 'no' : 'yes';
}
$('#s_ai').onchange = () => { const k = $('#s_ai').value; $('#s_model').value = aiModelOf(k); $('#s_model').placeholder = META.providers[k] ? `기본: ${META.providers[k].model}` : '비우면 기본 모델'; };
$('#btnAiSave').onclick = async () => {
  const body = {aiProvider: $('#s_ai').value, aiModel: $('#s_model').value.trim()};
  if($('#s_key').value.trim()) body.aiKey = $('#s_key').value.trim();
  await rpc('/api/config', body); META = await rpc('/api/meta'); loadAiSettings(true); $('#s_ai_msg').textContent = '저장됨';
};
$('#btnAiClear').onclick = async () => { await rpc('/api/config', {clearAiKey: true}); META = await rpc('/api/meta'); loadAiSettings(true); $('#s_ai_msg').textContent = '키 삭제됨'; };
$('#btnAiTest').onclick = async () => {
  $('#s_ai_msg').textContent = '확인 중…';
  try { const r = await rpc('/api/ai/test'); $('#s_ai_msg').textContent = `연결됨: "${r.reply}"`; } catch(e){ $('#s_ai_msg').textContent = e.message; }
};
$('#s_has_car').addEventListener('change', () => { $('#s_has_car').dataset.touched = '1'; });
$('#btnRateSave').onclick = async () => {
  const old = META.config.rates, rv = (id, k) => $(id).value.trim() === '' ? old[k] : num($(id).value);   // 비운 칸은 그대로 (0 은 넣은 값, 빈 칸은 안 넣은 것)
  const rates = {...old, lodgingPerNight: rv('#s_lodging', 'lodgingPerNight'), breakfast: rv('#s_breakfast', 'breakfast'), lunch: rv('#s_lunch', 'lunch'), dinner: rv('#s_dinner', 'dinner'), fareMargin: rv('#s_fare_margin', 'fareMargin')};
  const carSaid = META.config.hasCar != null || $('#s_has_car').dataset.touched;   // 아직 안 물어본 '자차 있음'을 규정 저장이 '있음'으로 정해 버리지 않게 (첫 로그인 질문이 사라졌음)
  await rpc('/api/config', {rates, rank: $('#s_rank').value, carFuel: $('#s_car_fuel').value, carType: $('#s_car_type').value, ...(carSaid ? {hasCar: $('#s_has_car').value === 'yes'} : {})}); META = await rpc('/api/meta'); applyCarRule(); $('#s_rate_msg').textContent = '저장됨';
};

/* ---------- 구매 의뢰 (구매의뢰서) ---------- */
let puFile = '', puInited = false, puLink = null;   // puLink: 제품 페이지 {url, title, shot}
let puSummary = [];   // 발주서·견적서·제품 페이지에서 뽑은 중요 정보 줄 → 사유 끝 '구매 제품 내용:'
const SUM_HEAD = '구매 제품 내용:';
/** 사유 = 글 + 빈 줄 + '구매 제품 내용:' + 요약 줄. 사유에 이미 요약 블록이 있으면 새 것으로 바꿈 */
function withSummary(reason){
  const body = String(reason || '').split(SUM_HEAD)[0].trim();
  return puSummary.length ? `${body}${body ? '\n\n' : ''}${SUM_HEAD}\n${puSummary.map(l => '- ' + l.replace(/^[-·•]\s*/, '')).join('\n')}` : body;
}
function loadPurchaseList(){
  runJob('구매의뢰 목록', '/api/job/purchase-list', {}, r => {
    const box = $('#puList'); box.innerHTML = r.rows.length ? '' : '<p class="sub">최근 3개월에 올린 구매의뢰서가 없어요.</p>';
    r.rows.forEach(x => {
      const el = document.createElement('div'); el.className = 'item';
      const st = x.docNo ? pill('결재', x.status || '', `${x.status || ''} · ${x.docNo}`) : '<span class="pill">상신 전</span>';
      el.innerHTML = `<div><b></b>${st}<div class="sub" style="margin:2px 0 0"></div></div><div class="inline"></div>`;
      el.querySelector('b').textContent = x.title.replace(/^\[구매의뢰서[^\]]*\]\s*/, '');   // 과제 구매는 [과제명 0차] 를 남김
      el.querySelector('.sub').textContent = `${x.date || ''}${x.docNo ? ' · ' + x.docNo : ''}${x.local ? ` · 이 PC에서 작성` : ''}`;
      const btns = el.querySelector('.inline');
      if(x.local && x.local.data){ const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '다시 불러오기'; b.title = '그때 입력한 내용을 아래 칸에 다시 채워요'; b.onclick = () => { puView('new'); restorePurchase(x.local.data); puRead = (x.local.data.link && x.local.data.link.url) || x.local.data.file || ''; revealPurchase(); $('#pu_status').textContent = '전에 작성한 내용을 불러왔어요.'; }; btns.appendChild(b); }
      if(x.local && !x.docNo){ const d = document.createElement('button'); d.className = 'btn small danger'; d.textContent = '기록 삭제'; d.onclick = async () => { await rpc('/api/purchase/forget', {created: x.local.created}); loadPurchaseList(); }; btns.appendChild(d); }
      box.appendChild(el);
    });
  }, {quiet: true});
}
$('#btnPuList').onclick = loadPurchaseList;
function puView(v){ setRadio('pu_view', v); $('#puNew').classList.toggle('hidden', v !== 'new'); $('#puHistory').classList.toggle('hidden', v !== 'list'); window.scrollTo(0, 0); }
$$('input[name=pu_view]').forEach(r => r.addEventListener('change', () => { puView(radio('pu_view')); if(radio('pu_view') === 'list') loadPurchaseList(); }));
function initPurchase(){
  if(puInited || !META.purchase) return; puInited = true;
  loadPurchaseList();
  const opt = (sel, list) => { sel.innerHTML = '<option value="">고르세요</option>' + list.map(v => `<option>${escH(v)}</option>`).join(''); };
  opt($('#pu_purpose'), META.purchase.purposes); opt($('#pu_project'), META.purchase.projects);
  try { const d = JSON.parse(localStorage.pu_draft || 'null'); if(d){ puDesc = d.desc || ''; $('#pu_title').dataset.manual = d.manual ? '1' : ''; fillPurchase(d); if(d.items && d.items.some(i => i.name)){ puRead = (d.link && d.link.url) || d.file || ''; revealPurchase(); } } } catch(e){ /* 없음 */ }
  puRender();
}
function puItemRow(it = {}){
  const tr = document.createElement('tr');
  tr.innerHTML = '<td><input class="name"></td><td><input class="unit"></td><td><input class="qty" inputmode="numeric"></td><td><input class="price" inputmode="numeric"></td><td><input class="amt" inputmode="numeric"></td><td class="pj-only"><input class="vat" inputmode="numeric"></td><td><input class="due" type="date"></td><td><input class="note" placeholder="예: 옵션 1.0M"></td><td><button class="btn small del" type="button">✕</button></td>';
  const q = c => tr.querySelector('.' + c);
  q('name').value = it.part_no && !(it.name || '').includes(it.part_no) ? `${it.name || ''} (${it.part_no})`.trim() : (it.name || ''); q('unit').value = it.unit || 'EA'; q('qty').value = it.qty ?? 1; q('price').value = it.unit_price != null && it.unit_price !== '' ? puNum(it.unit_price, 5) : '';   // 비운 단가는 비운 채로 (0 아님)
  q('amt').value = it.amount != null && it.amount !== '' ? puNum(it.amount) : ''; q('vat').value = it.vat != null && it.vat !== '' ? puNum(it.vat) : ''; q('due').value = it.due || ''; q('note').value = it.note || '';   // (주석에 묻혀 금액·납기·비고가 안 채워졌음 — 2026-11-10)
  const recalc = () => { if(q('price').value.trim() !== '') q('amt').value = puNum(puFix(qtyNum(q('qty').value) * snum(q('price').value))); puRender(); };   // 단가를 비워 두면 금액은 그대로 (단가 = 금액 ÷ 수량은 보낼 때)
  q('qty').addEventListener('input', recalc); q('price').addEventListener('input', recalc);
  q('amt').addEventListener('input', puRender); q('vat').addEventListener('input', puRender); q('due').addEventListener('change', puRender); q('note').addEventListener('input', puRender);
  q('del').onclick = () => { tr.remove(); puRender(); };
  $('#pu_items tbody').appendChild(tr);
  return tr;
}
function puItems(){ return [...$('#pu_items tbody').querySelectorAll('tr')].map(tr => { const q = c => tr.querySelector('.' + c).value.trim(); return { name: q('name'), part_no: '', unit: q('unit') || 'EA', qty: qtyNum(q('qty')), unit_price: q('price') === '' ? '' : snum(q('price')), amount: q('amt') === '' ? '' : snum(q('amt')), vat: q('vat') === '' ? '' : snum(q('vat')), due: q('due'), note: q('note') }; }); }
const puPj = () => radio('pu_form') === 'project';   // 과제 구매 = 구매의뢰서(과제) 양식
/* 통화: 견적서 통화 그대로 (USD 87.60 × 50 이 4,380원으로 올라갔음 — 2026-12-13). 원·엔은 소수 없음, 달러·유로는 2자리 */
const puCur = () => $('#pu_cur').value || 'KRW';
const puDp = () => { try { return new Intl.NumberFormat('en', { style: 'currency', currency: puCur() }).resolvedOptions().maximumFractionDigits; } catch(e){ return 2; } };
const puFix = x => { const k = 10 ** puDp(); return Math.round(x * k) / k; };
const puNum = (n, max = puDp()) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: Math.max(max, puDp()) });   // 입력 칸 (단가는 5자리까지: 87.6, 0.01235)
const puMoney = (n, unit = false) => puCur() === 'KRW' ? won(n) : `${puCur()} ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: puDp(), maximumFractionDigits: unit ? Math.max(5, puDp()) : puDp() })}`;   // 원화 "4,380원" · 외화 "USD 4,380.00" (unit: 단가는 견적서 자릿수 그대로)
function setPuCur(c){ c = /^[A-Z]{3}$/.test(c || '') ? c : 'KRW'; const sel = $('#pu_cur'); if(![...sel.options].some(o => o.value === c)) sel.add(new Option(c, c)); sel.value = c; }
let puPriceVat = false;   // 견적서 금액이 '부가세 포함' 가격 (부가세 줄이 따로 없음) → 온라인 판매가처럼 공급가액·부가세로 나눔
/** 견적서 요약에 외화가 보이는데 통화가 원이면 그 통화 코드 (예전 기록·통화를 못 읽은 경우 경고) */
function puCurHint(){ if(puCur() !== 'KRW') return ''; const t = puSummary.join(' '), m = /\b(USD|EUR|JPY|CNY|GBP)\b/.exec(t); return m ? m[1] : /US\$|\$\s?\d/.test(t) ? 'USD' : /€/.test(t) ? 'EUR' : /£/.test(t) ? 'GBP' : ''; }
const puPjTag = () => { const n = $('#pu_pj_name').value.trim(), y = $('#pu_pj_year').value.replace(/\D/g, ''); return n && Number(y) ? `[${n} ${Number(y)}차]` : ''; };
/** 과제 구매: 줄마다 공급가액·부가세 (엔진 rules.splitVat 과 같게). 직접 적은 부가세는 그대로, 나머지는 누계로 버림 */
function puSplit(items, online, vatIn){
  let cum = 0; const k = 10 ** puDp(), auto = puCur() === 'KRW' || vatIn;   // 외화: VAT 포함을 골랐을 때만 10% (견적서에 없는 부가세를 지어내지 않음)
  return items.map(i => { const amt = i.amount === '' ? puFix(i.qty * i.unit_price) : i.amount;
    if(online){ const vat = i.vat === '' ? amt - Math.round(amt / 1.1) : i.vat; return { amt: amt - vat, vat }; }
    if(i.vat !== '') return { amt, vat: i.vat };
    if(!auto) return { amt, vat: 0 };
    const before = Math.floor(cum / 10); cum += Math.round(amt * k); return { amt, vat: (Math.floor(cum / 10) - before) / k }; });
}
/** 화면·확인 창에 보이는 합계 {supply, vat, total, rows} */
function puSums(items, vatIn, online){
  if(puPj()){ const rows = puSplit(items, online, vatIn), supply = puFix(rows.reduce((a, r) => a + r.amt, 0)), vat = puFix(rows.reduce((a, r) => a + r.vat, 0)); return { rows, supply, vat, total: puFix(supply + (vatIn ? vat : 0)) }; }
  const supply = puFix(items.reduce((a, i) => a + (i.amount === '' ? puFix(i.qty * i.unit_price) : i.amount), 0)), k = 10 ** puDp();
  return { rows: null, supply, vat: 0, total: vatIn && !online ? puFix(supply + Math.floor(Math.round(supply * k) / 10) / k) : supply };
}
function purchaseData(){
  const pj = puPj(), sel = radio('pu_vat_sel');
  return { form: pj ? 'project' : 'normal', currency: puCur(), project_name: $('#pu_pj_name').value.trim(), project_year: $('#pu_pj_year').value.trim(), lump: pj && $('#pu_lump').checked, file: puLink ? '' : puFile, link: puFile ? null : puLink, summary: puSummary, memo: $('#pu_memo').value.trim(), purpose: $('#pu_purpose').value, purpose_etc: $('#pu_purpose_etc').value.trim(), project: $('#pu_project').value, project_etc: $('#pu_project_etc').value.trim(),
    urgency: radio('pu_urgency') || '일반', substitutable: radio('pu_sub') === 'yes', items: puItems(), vat_included: pj ? (puOnlineVatIn() || (sel ? sel === 'incl' : null)) : $('#pu_vat').checked, price_vat: puOnlineVatIn(), total: '',
    vendor: { name: $('#pu_vendor').value.trim(), contact: $('#pu_contact').value.trim(), phone: $('#pu_phone').value.trim(), email: $('#pu_email').value.trim() },
    title: $('#pu_title').value.trim(), reason: $('#pu_reason').value.trim() };
}
// 저장해 둔 구매를 다시 채울 때: 그때 제목을 그대로 (puDesc 가 없으면 puRender 가 다른 구매의 설명이나 메모로 제목을 다시 만들었음)
function restorePurchase(d){ $('#pu_title').dataset.manual = d.title ? '1' : ''; puDesc = ''; fillPurchase(d); }
function fillPurchase(d){
  // 예전 기록의 '정부과제' 구매는 구매의뢰서(과제) 로 (2026-12 양식 개정). 제목 앞은 연차를 적을 때 [과제명 0차] 로 바뀜
  if(!d.form && d.project === '정부과제') d = { ...d, form: 'project', ...splitPjName(d.project_etc), project: '', project_etc: '', vat_included: d.vat_included || null };   // 예전 '포함 안 함'은 고른 게 아니라 기본값이었을 수 있음
  setPuCur(d.currency); puPriceVat = !!(d.file && d.price_vat);   // 통화 먼저 (줄 금액 표시 자릿수가 통화를 따름)
  const pn = d.form === 'project' ? splitPjName(d.project_name) : { project_name: '', project_year: '' }, rawTag = d.form === 'project' && d.project_name ? `[${String(d.project_name).trim()} ${Number(d.project_year) || ''}차]` : '';
  setRadio('pu_form', d.form === 'project' ? 'project' : 'normal'); puFormToggle(); $('#pu_pj_name').value = pn.project_name; $('#pu_pj_year').value = d.project_year || pn.project_year; $('#pu_lump').checked = !!d.lump;
  $$('input[name=pu_vat_sel]').forEach(r => r.checked = d.form === 'project' && d.vat_included != null && r.value === (d.vat_included ? 'incl' : 'excl'));
  puFile = d.file || ''; renderPoChip(); puLink = d.link && d.link.url ? d.link : null; renderUrlCard(); puSummary = Array.isArray(d.summary) ? d.summary : [];
  setRadio('pu_src', puLink ? 'url' : 'file'); puSrcToggle();
  $('#pu_memo').value = d.memo || ''; $('#pu_purpose').value = d.purpose || ''; $('#pu_purpose_etc').value = d.purpose_etc || ''; $('#pu_project').value = d.project || ''; $('#pu_project_etc').value = d.project_etc || '';
  setRadio('pu_urgency', d.urgency || '일반'); setRadio('pu_sub', d.substitutable ? 'yes' : 'no'); $('#pu_vat').checked = !!d.vat_included;
  $('#pu_items tbody').innerHTML = ''; (d.items || []).forEach(puItemRow);
  const v = d.vendor || {}; $('#pu_vendor').value = v.name || ''; $('#pu_contact').value = v.contact || ''; $('#pu_phone').value = v.phone || ''; $('#pu_email').value = v.email || '';
  $('#pu_title').value = puPj() && puPjTag() ? String(d.title || '').replace(/^\s*\[구매의뢰서[^\]]*\]\s*(.*?)(\s*구매 요청의 건)?\s*$/, (_, t, e) => `${puPjTag()} ${t}${e ? ' 구매의 건' : ''}`).replace(rawTag && rawTag !== puPjTag() ? rawTag : puPjTag(), puPjTag()) : d.title || ''; $('#pu_reason').value = d.reason || '';   // 예전 양식 제목이면 새 꼴로
  puRender();
}
/** '휴머노이드 2차' → 과제명·연차 */
const pjClean = s => String(s || '').trim().replace(/^\[정\]\s*/, '');   // 예산 부서 이름의 [정](정부과제 표시)은 과제명이 아님
function splitPjName(s){ const t = pjClean(s), m = /^(.*[^\s_])[\s_]*(\d{1,2})\s*차(?:년도)?$/.exec(t); return { project_name: m ? m[1] : t, project_year: m ? m[2] : '' }; }
function puFormToggle(){ const pj = puPj(); $('#tab-purchase').classList.toggle('pj', pj);
  $('#pu_title').placeholder = pj ? '자동 작성하면 채워져요 — [과제명 0차] 무엇을 구매의 건' : '자동 작성하면 채워져요 — [구매의뢰서 - 프로젝트] 무엇을 구매 요청의 건';
  if(pj){ const all = projectNames(META.config), gov = all.filter(n => /^\s*\[정\]/.test(n));   // 후보는 예산 부서 중 정부과제([정]…)만, [정] 표시는 떼고 (없으면 전부)
    $('#pu_pj_list').innerHTML = (gov.length ? gov : all).map(n => `<option value="${escH(pjClean(n))}"></option>`).join(''); } }
const DETAIL_REQ = ['기타'];   // 세부 프로젝트명 필수
function puTag(){ return puPj() ? puPjTag().slice(1, -1) || $('#pu_pj_name').value.trim() : $('#pu_project_etc').value.trim() || $('#pu_project').value; }   // 제목: 세부 프로젝트명이 있으면 그것
let puDesc = '';   // AI 가 쓴 제목 설명. 제목을 직접 고치면 그대로 둔다
function puRender(){
  $('#pu_purpose_etc').classList.toggle('hidden', $('#pu_purpose').value !== '기타'); $('#pu_project_etc').classList.toggle('hidden', !$('#pu_project').value);
  $('#pu_project_etc').placeholder = DETAIL_REQ.includes($('#pu_project').value) ? '세부 프로젝트명 (필수 — 제목에 들어가요)' : '세부 프로젝트명 (선택 — 제목에 들어가요)';
  const online = puOnlineVatIn();   // 온라인 판매가가 부가세 포함이면 그대로 (VAT 별도 가격인 쇼핑몰은 발주서처럼 +10%)
  const url = radio('pu_src') === 'url';   // 견적서에서 읽은 '부가세 포함가'는 잘못 읽었을 수 있어 사람이 풀 수 있게 (온라인 판매가만 잠금)
  if(online) $('#pu_vat').checked = true; $('#pu_vat').disabled = online && url;
  const pj = puPj();
  if(pj && online) setRadio('pu_vat_sel', 'incl'); $$('input[name=pu_vat_sel]').forEach(r => r.disabled = pj && online && url);
  const items = puItems(), vatIn = pj ? radio('pu_vat_sel') === 'incl' : $('#pu_vat').checked, { supply, vat, total, rows } = puSums(items, vatIn, online);
  $('#pu_amt_h').textContent = pj && online ? (url ? '판매가' : 'VAT 포함 금액') : '공급가액';   // 판매가에서 부가세를 떼어 결재 문서엔 공급가액·부가세로
  if(rows) [...$('#pu_items tbody').rows].forEach((tr, i) => { tr.querySelector('.vat').placeholder = puNum(rows[i].vat); });   // 비워 두면 이 금액
  if(pj) $('#pu_total').textContent = `합계 ${puMoney(total)} (공급가액 ${puMoney(supply)}${vatIn ? ` + 부가세 ${puMoney(vat)}` : vat ? ` · 부가세 ${puMoney(vat)} 별도` : ' · 부가세 없음'})`;
  else $('#pu_total').textContent = `합계 ${puMoney(total)}${online ? (url ? ' (온라인 판매가 · 부가세 포함)' : ' (견적 금액 · 부가세 포함)') : $('#pu_vat').checked ? ` (공급가액 ${puMoney(supply)} + 부가세)` : ''}`;
  { const hint = puCurHint(); $('#pu_cur_warn').classList.toggle('hidden', !hint); $('#btnPuReread').classList.toggle('hidden', !(puFile || puLink));
    if(hint) $('#pu_cur_warn_t').textContent = `⚠️ 견적서 금액은 ${hint} 로 보이는데 지금은 원(KRW)으로 올라가요. 견적서를 다시 읽거나, 통화를 ${hint} 로 바꾸고 단가·금액을 견적서와 맞춰 주세요.`; }
  // 제목 설명: AI 가 메모로 쓴 짧은 설명 → 없으면 메모 그대로 → 없으면 첫 품명(짧게). 긴 모델명 그대로 쓰지 않음
  if(!$('#pu_title').dataset.manual){ const memo = $('#pu_memo').value.trim().replace(/\s*(구매|요청|구입)(\s*요청)?(의\s*건)?\s*$/, ''), first = items[0] && items[0].name ? items[0].name.replace(/\s*\(.*\)\s*$/, '').slice(0, 30) : '';
    const desc = puDesc || (memo && memo.length <= 40 ? memo : '') || (first ? first + (items.length > 1 ? ` 외 ${items.length - 1}건` : '') : ''); $('#pu_title').value = !desc ? '' : pj ? `${puPjTag() || '[과제명 0차]'} ${desc} 구매의 건` : `[구매의뢰서${puTag() ? ' - ' + puTag() : ''}] ${desc} 구매 요청의 건`; }
  $('#pu_err').textContent = '';
  const d = purchaseData();
  // 구매 정보 카드 아래 한 줄: 거래처 · 합계
  $('#ppVendor').textContent = d.vendor.name ? `${d.vendor.name} · 품목 ${items.length}건${vatIn ? ' · 부가세 포함' : ''}` : '거래처 —';
  if(puCur() === 'KRW' && typeof countTo === 'function') countTo($('#ppTotal'), total); else { const el = $('#ppTotal'); el._anim = (el._anim || 0) + 1; el.dataset.v = 0; el.textContent = puMoney(total); }   // 외화는 세는 효과 없이 (countTo 는 원 단위 정수)
  if(typeof renderReady === 'function') renderReady('#puReadyList', '#puReadyBar', '#puReadyPct', [
    radio('pu_src') === 'url' ? { label: '제품 페이지', ok: !!puLink, focus: '#pu_url' } : { label: '발주서', ok: !!puFile, focus: '#po_drop' },   // 고른 쪽만, 필수
    { label: '구매 요청 내역', ok: d.items.length > 0 && d.items.every(i => i.name), focus: '#pu_items' },
    { label: '납기 요청일자', ok: d.items.length > 0 && d.items.every(i => i.due), optional: true, focus: '#pu_due_all' },
    ...(pj ? [{ label: '과제명·연차', ok: !!puPjTag(), focus: d.project_name ? '#pu_pj_year' : '#pu_pj_name' }, { label: '부가세 여부', ok: d.vat_included !== null, focus: '#pu_vat_seg' }] : [
    { label: '구매목적', ok: !!d.purpose && (d.purpose !== '기타' || !!d.purpose_etc), focus: '#pu_purpose' },
    { label: '프로젝트명', ok: !!d.project && (!DETAIL_REQ.includes(d.project) || !!d.project_etc), focus: DETAIL_REQ.includes(d.project) ? '#pu_project_etc' : '#pu_project' }]),
    { label: '거래처', ok: !!d.vendor.name, focus: '#pu_vendor' },
    { label: '구매 상세 사유', ok: !!d.reason.split(SUM_HEAD)[0].trim(), focus: '#pu_memo' },   // 요약만 있고 사유 글이 없으면 미완
    { label: '제목', ok: !!d.title && (!pj || pjTitleOk(d)), focus: '#pu_title' },
  ], '#btnPurchase', '그룹웨어에 입력하기');
  try { localStorage.pu_draft = JSON.stringify({ ...d, desc: puDesc, manual: !!$('#pu_title').dataset.manual }); } catch(e){ /* 저장 공간 없음 */ }   // 제목 설명·직접 고침 여부도 (다시 켜면 메모로 제목을 다시 만들었음)
}
const PJ_HEAD = /^\s*\[(?:[^\[\]]|\[[^\]]*\])*\]\s*/;   // 제목 앞 [ … ] (안에 [정] 이 들어 있어도 통째로)
const pjTitleOk = d => { const t = puPjTag().replace(/\s/g, ''); return !!t && d.title.replace(/\s/g, '').startsWith(t); };
// 과제명·연차: '휴머노이드 2차' 로 적으면 나눠 담고, 직접 고친 제목이면 앞의 [ ] 만 새 과제명으로
['#pu_pj_name', '#pu_pj_year'].forEach(id => { $(id).addEventListener('input', puRender); $(id).addEventListener('change', () => {
  const s = splitPjName($('#pu_pj_name').value); if(!s.project_year && s.project_name !== $('#pu_pj_name').value.trim()) $('#pu_pj_name').value = s.project_name;
  if(s.project_year){ $('#pu_pj_name').value = s.project_name; if(id === '#pu_pj_name' || !$('#pu_pj_year').value.trim()) $('#pu_pj_year').value = s.project_year; }   // 방금 적은 쪽이 우선
  if($('#pu_title').dataset.manual && puPjTag()){ const t = $('#pu_title').value, old = /^\s*\[구매의뢰서/.test(t);   // 예전 양식 제목([구매의뢰서 - …] … 구매 요청의 건)은 끝도 새 꼴로
    $('#pu_title').value = `${puPjTag()} ${t.replace(PJ_HEAD, '').replace(/\s*구매 요청의 건\s*$/, m => old ? ' 구매의 건' : m)}`; }
  puRender(); }); });
$('#pu_lump').addEventListener('change', puRender); $$('input[name=pu_vat_sel]').forEach(r => r.addEventListener('change', () => { if(radio('pu_vat_sel') !== 'incl') puPriceVat = false; puRender(); }));
$('#pu_vat').addEventListener('change', () => { if(!$('#pu_vat').checked) puPriceVat = false; });   // (다시 그리기는 아래 공통 등록에서)
$('#pu_cur').addEventListener('change', puRender);
$('#btnPuReread').onclick = () => { puRead = ''; (puLink ? readUrl : readPo)(() => {}); };
// 일반 ↔ 과제: 품목·거래처·사유는 그대로 두고 양식만 바꿈. 제목은 양식마다 달라 다시 만듦
$$('input[name=pu_form]').forEach(r => r.addEventListener('change', () => {
  if(puPj()) $$('input[name=pu_vat_sel]').forEach(x => x.checked = x.value === 'incl' && $('#pu_vat').checked);   // '미포함'은 사람이 직접 고르게 (필수 선택)
  else $('#pu_vat').checked = radio('pu_vat_sel') === 'incl';
  delete $('#pu_title').dataset.manual; puFormToggle(); puRender(); }));
['#pu_purpose', '#pu_project', '#pu_purpose_etc', '#pu_project_etc', '#pu_vat', '#pu_vendor', '#pu_contact', '#pu_phone', '#pu_email', '#pu_reason', '#pu_memo'].forEach(id => ['input', 'change'].forEach(ev => $(id).addEventListener(ev, puRender)));
$$('input[name=pu_urgency],input[name=pu_sub]').forEach(r => r.addEventListener('change', puRender));
$('#pu_title').addEventListener('input', () => { $('#pu_title').dataset.manual = $('#pu_title').value.trim() ? '1' : ''; puRender(); });
$('#pu_due_all').addEventListener('change', () => { $$('#pu_items .due').forEach(i => i.value = $('#pu_due_all').value); puRender(); });
$('#btnPuAddItem').onclick = () => { puItemRow({ due: $('#pu_due_all').value }); puRender(); };
function resetPurchase(src = 'file'){ puDesc = ''; puSummary = []; puRead = ''; $('#puNew').classList.add('pre'); delete $('#pu_title').dataset.manual; poInfo = ''; fillPurchase({ items: [], form: radio('pu_form') }); setRadio('pu_src', src); puSrcToggle(); $('#pu_due_all').value = ''; $('#pu_url').value = ''; $('#pu_status').textContent = ''; }
$('#btnNewPurchase').onclick = () => resetPurchase(radio('pu_src') || 'file');
let poInfo = '';   // 발주서 카드 아래 줄 (읽는 중 / 읽은 결과)
function renderPoChip(busy = false){
  const has = !!puFile; $('#po_drop').classList.toggle('has', has); $('#po_card').classList.toggle('hidden', !has);
  if(!has) return;
  const name = puFile.split(/[\\/]/).pop(), ext = name.split('.').pop().toLowerCase();
  $('#po_ico').textContent = ext === 'pdf' ? '📄' : ext === 'docx' ? '📝' : ext === 'xlsx' ? '📊' : '🖼️';
  $('#po_name').textContent = name; $('#po_name').title = puFile;
  $('#po_info').textContent = busy ? '발주서 읽는 중' : (poInfo || '그룹웨어 결재에 첨부돼요'); $('#po_info').classList.toggle('busy', busy);
}
function usePoFile(f){
  if(!f) return;
  if(!/\.(pdf|docx|xlsx|png|jpe?g|jfif|webp)$/i.test(f)) return alertErr('발주서는 PDF·워드(.docx)·엑셀(.xlsx)·이미지 파일이어야 해요.');
  puFile = f; puPriceVat = false; poInfo = '[✦ 자동 작성]을 누르면 읽어요'; puRead = ''; puLink = null; renderUrlCard(); $('#pu_url').value = ''; renderPoChip(); puRender();   // 발주서 파일과 제품 페이지는 둘 중 하나만
}
let puRead = '';   // 마지막으로 읽은 발주서 파일·제품 주소 (같은 걸 다시 읽지 않음)
/** 발주서·견적서 읽기 → 거래처·품목·구매 제품 내용 채우고 next() */
function readPo(next){
  runJob('발주서 읽기', '/api/job/po-read', {path: puFile}, po => {
    puRead = puFile;
    const cur = purchaseData(), st = po.vat_state || (po.vat > 0 ? 'incl' : ''), fx = (po.currency || 'KRW') !== 'KRW';
    setPuCur(po.currency);
    // 부가세 여부는 견적서에 적힌 대로: 부가세 금액 있음 → 포함 · '별도' → 미포함 · '포함가' → 포함(금액에서 떼어 냄) · 표시 없음 → 외화는 미포함(합계에 부가세가 없음), 원화 과제는 사람이 고름
    const vatIn = st === 'incl' || (st === 'incl_price' && !fx) ? true : st === 'excl' || fx ? false : (puPj() ? cur.vat_included : false);
    poInfo = `${po.vendor.name || '거래처 ?'} · 품목 ${po.items.length}건 · 합계 ${po.total === '' && po.supply === '' ? '?' : puMoney(po.total || po.supply)} (${st === 'incl' ? '부가세 포함' : st === 'excl' ? '부가세 별도' : st === 'incl_price' ? '부가세 포함가' : fx ? '부가세 표시 없음 → VAT 미포함' : '부가세 표시 없음'})`;
    fillPurchase({ ...cur, file: puFile, vendor: { ...cur.vendor, ...Object.fromEntries(Object.entries(po.vendor).filter(([k, v]) => v && k !== 'address')) },
      items: po.items.map(i => ({ ...i, due: $('#pu_due_all').value })),   // 문서의 납품·발송 예정일은 업체 날짜 → 납기 요청일자는 사람이 (선택)
      currency: po.currency, price_vat: st === 'incl_price' && !fx, vat_included: vatIn, urgency: cur.urgency });
      // 긴급도는 사람이 고름 (문서로 짐작하지 않음)
    puSummary = po.summary || []; $('#pu_reason').value = withSummary($('#pu_reason').value); renderPoChip(); puRender();
    next();
  });
}
/** 줄 금액이 부가세 포함가인지: 온라인 판매가(VAT 별도 쇼핑몰 제외)·'부가세 포함'이라고 적힌 견적서. 외화는 아님 (해외 가격에서 국내 부가세를 떼지 않음) */
function puOnlineVatIn(){ return puCur() === 'KRW' && (radio('pu_src') === 'url' ? !(puLink && puLink.priceVat === 'excl') : puPriceVat); }
function puSrcToggle(){ const url = radio('pu_src') === 'url'; $('#po_drop').classList.toggle('hidden', url); $('#pu_urlbox').classList.toggle('hidden', !url);
  $('#pu_src_link').textContent = url ? '📄 발주서·견적서 파일로 작성 ›' : '🔗 발주서 없이 제품 페이지 주소로 작성 ›';
  $('#pu_hero_t').textContent = url ? '제품 주소 넣고, 한 줄 쓰면 구매의뢰서 끝' : '발주서 올리고, 한 줄 쓰면 구매의뢰서 끝';
  $('#pu_hero_s').textContent = url ? '제품 페이지 주소를 넣으면 화면을 캡처하고 품목·가격·판매처 정보를 읽어 채워요. 무엇에 쓰려고 사는지 한 줄 쓰면 제목·사유를 써 드려요.' : '발주서·견적서를 올리면 거래처·품목·금액을 읽어 채워요. 무엇에 쓰려고 사는지 한 줄 쓰면 제목·사유를 써 드려요.'; }
$('#pu_src_link').onclick = e => { e.preventDefault(); const r = document.querySelector(`input[name=pu_src][value=${radio('pu_src') === 'url' ? 'file' : 'url'}]`); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); };   // 탭 대신 링크로 바꿈
$$('input[name=pu_src]').forEach(r => r.addEventListener('change', async () => {
  // 발주서 파일 ↔ 제품 페이지: 둘은 다른 구매라 바꾸면 새로 작성 (입력한 게 있으면 묻고)
  const url = radio('pu_src') === 'url', d = purchaseData();
  const dirty = puFile || puLink || d.items.length || d.vendor.name || d.reason || d.memo;
  if(dirty && !(await confirmSubmit({ title: url ? '제품 페이지로 새로 작성할까요?' : '발주서로 새로 작성할까요?', html: '<p class="sub">발주서 파일과 제품 페이지는 둘 중 하나만 쓸 수 있어요. 바꾸면 지금까지 입력한 내용이 모두 지워지고 새로 작성해요.</p>', yes: '새로 작성' }))){ setRadio('pu_src', url ? 'file' : 'url'); return; }
  resetPurchase(url ? 'url' : 'file');
}));
function renderUrlCard(){
  const has = !!puLink; $('#url_card').classList.toggle('hidden', !has); if(!has) return;
  $('#url_name').textContent = puLink.title || puLink.url; $('#url_name').title = puLink.url;
  $('#url_info').textContent = puLink.info || '캡처가 사유 칸과 첨부에 들어가요';
  $('#url_thumb').src = puLink.shot ? 'file:///' + String(puLink.shot).replace(/\\/g, '/').replace(/^\/+/, '') : '';   // 윈도우 'C:\…' 도 올바른 file URL 로
  $('#pu_url').value = puLink.url;
}
function readUrl(next){
  const url = $('#pu_url').value.trim();
  runJob('제품 페이지 읽기', '/api/job/url-read', {url}, r => {
    puRead = url;
    const cur = purchaseData(); setPuCur(r.currency);
    puLink = { url: r.url, title: r.title, shot: r.shot, priceVat: r.price_vat, info: `${r.name || '제품 ?'} · ${r.unit_price === '' ? '가격 ?' : puMoney(r.unit_price, true)}${r.vendor.name ? ' · ' + r.vendor.name : ''}` };
    puFile = ''; poInfo = ''; renderPoChip();   // 둘 중 하나만
    const item = { name: r.name, part_no: r.part_no, unit: r.unit, qty: r.qty, unit_price: r.unit_price, amount: r.unit_price === '' ? '' : puFix(r.qty * r.unit_price), due: $('#pu_due_all').value, note: r.note || '' };
    if(r.price_vat === 'excl' && puCur() === 'KRW') cur.vat_included = true;   // 'VAT 별도' 가격 → 합계는 부가세 더해서 VAT포함
    fillPurchase({ ...cur, currency: r.currency, file: '', link: puLink, items: [...cur.items.filter(i => i.name), item], vendor: { name: cur.vendor.name || r.vendor.name, contact: cur.vendor.contact || r.vendor.name, phone: cur.vendor.phone || r.vendor.phone, email: cur.vendor.email || r.vendor.email },
      memo: cur.memo || r.note, vat_included: cur.vat_included });
    puSummary = r.summary || []; $('#pu_reason').value = withSummary($('#pu_reason').value); puRender();
    next();
  });
}
$('#pu_url').addEventListener('keydown', e => { if(e.key === 'Enter' && !e.isComposing){ e.preventDefault(); $('#pu_memo').focus(); } });
$('#btnUrlClear').onclick = () => { puLink = null; renderUrlCard(); $('#pu_url').value = ''; puRender(); };
$('#btnPoPick').onclick = $('#btnPoChange').onclick = async () => { const {path} = await rpc('/api/pick-po'); usePoFile(path); };
$('#btnPoClear').onclick = () => { puFile = ''; poInfo = ''; renderPoChip(); puRender(); };
{
  const dz = $('#po_drop');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if(f) usePoFile(window.api.pathForFile(f)); });
}
/** 구매 상세 사유 = AI 가 한 줄 메모로 쓴 사유 + 그 밑에 '구매 제품 내용:' (발주서·제품 페이지 요약) */
async function puDraft(){
  const d = purchaseData();
  if(!d.memo) { $('#pu_memo').focus(); return alertErr('무엇에 쓰려고 사는지 한 줄 메모를 적어 주세요. 그걸로 사유를 써요.'); }
  $('#pu_status').textContent = '사유 쓰는 중…'; $('#btnPuDraft').disabled = true;
  try {
    const r = await rpc('/api/purchase/draft', { memo: d.memo, purpose: d.purpose === '기타' ? d.purpose_etc : d.purpose, project: puTag(), form: d.form, vendor: d.vendor.name, items: d.items });
    if(r.desc){ puDesc = r.desc; delete $('#pu_title').dataset.manual; }
    if(r.reason) $('#pu_reason').value = withSummary(r.reason);
    puRender(); $('#pu_status').textContent = `제목과 구매 상세 사유를 썼어요${puSummary.length ? ' (아래에 구매 제품 내용)' : ''}. 읽어 보고 고치세요.${puPj() ? (puPjTag() && d.vat_included !== null ? '' : ' 과제명·연차와 부가세 여부를 확인해 주세요.') : !d.purpose || !d.project ? ' 구매목적·프로젝트명은 직접 골라 주세요.' : ''}`;
    if(typeof setFold === 'function') setFold('#puFold', true);   // 쓴 사유를 바로 보이게
  } catch(e){ $('#pu_status').textContent = ''; alertErr(e.message); }
  finally { $('#btnPuDraft').disabled = false; }
}
/** [✦ 자동 작성]: 발주서·제품 페이지를 (아직 안 읽었으면) 읽고 → 메모로 제목·사유 → 아래 펼침 */
function puAuto(){
  const url = radio('pu_src') === 'url', src = url ? $('#pu_url').value.trim() : puFile;
  if(!src){ (url ? $('#pu_url') : $('#po_drop')).scrollIntoView({block: 'center'}); return alertErr(url ? '제품 페이지 주소를 넣어 주세요.' : '발주서·견적서 파일을 먼저 올려 주세요.'); }
  if(url && !/^https?:\/\//i.test(src)) return alertErr('주소는 http:// 또는 https:// 로 시작해야 해요.');
  if(!$('#pu_memo').value.trim()){ $('#pu_memo').focus(); return alertErr('무엇에 쓰려고 사는지 한 줄 메모를 적어 주세요. 그걸로 사유를 써요.'); }
  const draft = async () => { await puDraft(); revealPurchase(); };
  if(puRead === src) return draft();
  (url ? readUrl : readPo)(draft);
}
$('#btnPuDraft').onclick = puAuto;
function revealPurchase(){ const v = $('#puNew'); if(!v.classList.contains('pre')) return; v.classList.remove('pre'); v.classList.add('reveal'); setTimeout(() => v.classList.remove('reveal'), 600); }
$('#puManual').onclick = e => { e.preventDefault(); revealPurchase(); };
$('#btnPurchase').onclick = async () => {
  const d = purchaseData();
  const need = [];
  if(radio('pu_src') === 'url' ? !puLink : !puFile) need.push(radio('pu_src') === 'url' ? '제품 페이지 (주소를 넣고 [페이지 읽기])' : '발주서');
  if(!d.items.length) need.push('구매 요청 내역'); if(d.items.some(i => !i.name)) need.push('품명');
  if(d.items.some(i => i.unit_price === '' && i.amount === '')) need.push('단가 또는 금액 (0원이면 0)');   // 빈 칸이 0원으로 올라갔음
  const pj = d.form === 'project';
  if(pj){ if(!d.project_name) need.push('과제명'); if(!Number(d.project_year.replace(/\D/g, ''))) need.push('과제 연차'); if(d.vat_included === null) need.push('부가세 여부'); }
  else { if(!d.purpose || (d.purpose === '기타' && !d.purpose_etc)) need.push('구매목적'); if(!d.project) need.push('프로젝트명'); else if(DETAIL_REQ.includes(d.project) && !d.project_etc) need.push(`세부 프로젝트명 (${d.project})`); }
  if(!d.vendor.name) need.push('거래처'); if(!d.reason.split(SUM_HEAD)[0].trim()) need.push('구매 상세 사유 (한 줄 메모 쓰고 [✦ 자동 작성])'); if(!d.title) need.push('제목'); else if(pj && puPjTag() && !pjTitleOk(d)) need.push(`제목 앞 ${puPjTag()}`);
  if(need.length){ $('#pu_err').textContent = '빠진 것: ' + need.join(', '); return; }

  const { rows, supply, vat, total } = puSums(d.items, d.vat_included, d.price_vat);
  const html = `<div class="cf-title">${escH(d.title)}</div>
    <dl class="cf-grid"><dt>거래처</dt><dd>${escH([d.vendor.name, d.vendor.contact].filter((x, i, a) => x && a.indexOf(x) === i).join(' / '))}</dd>${pj ? `<dt>양식</dt><dd>구매의뢰서(과제)</dd><dt>과제</dt><dd>${escH(puTag())}</dd><dt>공급가액·부가세</dt><dd>${puMoney(supply)} · ${puMoney(vat)}</dd>${d.lump && d.items.length > 1 ? '<dt>품목 표기</dt><dd>대표 품목 외 ○건 한 줄</dd>' : ''}<dt>긴급도</dt><dd>${escH(d.urgency)}</dd>` : `<dt>구매목적</dt><dd>${escH(d.purpose === '기타' ? d.purpose_etc : d.purpose)}</dd><dt>프로젝트</dt><dd>${escH(puTag())}</dd><dt>긴급도</dt><dd>${escH(d.urgency)} · ${d.substitutable ? '대체 가능' : '대체 불가'}</dd>`}<dt>첨부</dt><dd>${[d.file && escH(d.file.split(/[\\/]/).pop()), puLink && '제품 페이지 캡처'].filter(Boolean).join(', ') || '없음'}</dd></dl>
    <table class="cf-tbl pu-cf"><colgroup><col><col style="width:64px"><col style="width:110px"><col style="width:92px"></colgroup><thead><tr><th>품명</th><th>수량</th><th class="n">공급가액</th><th>납기</th></tr></thead><tbody>${d.items.map((i, n) => `<tr><td>${escH(i.name)}${i.part_no ? ' <span class="sub">' + escH(i.part_no) + '</span>' : ''}</td><td>${i.qty}${escH(i.unit)}</td><td class="n">${puMoney(rows ? rows[n].amt : i.amount === '' ? i.qty * i.unit_price : i.amount)}</td><td>${escH(i.due || '-')}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="2">합계 (${d.vat_included ? 'VAT 포함' : 'VAT 미포함'})</td><td class="n">${puMoney(total)}</td><td></td></tr></tfoot></table>`;
  const warn = pj ? '<div class="cf-warn">⚠️ 합의·수신및참조·시행자는 양식이 자동으로 지정해요. 작성 창에서 <b>맞는지 확인</b>하고, <b>결재라인은 직접 선택</b>한 뒤 [상신]을 눌러 주세요.</div>' : '<div class="cf-warn">⚠️ <b>시행자와 결재라인은 앱이 넣지 않아요.</b> 작성 창이 뜨면 이 결재 건에 맞게 <b>꼭 직접 선택</b>한 뒤 [상신]을 눌러 주세요.</div>';
  const curWarn = puCurHint() ? `<div class="cf-warn">⚠️ 견적서 금액은 <b>${puCurHint()}</b> 로 보이는데 <b>원(KRW)</b>으로 입력돼요. 맞는지 확인해 주세요.</div>` : puCur() !== 'KRW' ? `<div class="cf-warn">💱 외화(${puCur()}) 견적이라 원으로 바꾸지 않고 <b>${puMoney(total)}</b> 그대로 입력해요.</div>` : '';
  if(!(await confirmSubmit({ title: '이대로 그룹웨어에 입력할까요?', html: html + curWarn + warn, note: pj ? '본문과 첨부를 채워요. 결재라인 선택과 [상신]은 직접.' : '본문·첨부·수신및참조까지 채워요. 시행자·결재라인 선택과 [상신]은 직접.' }))) return;
  runJob('구매의뢰서 입력', '/api/job/purchase', {data: d}, () => { resetPurchase(); try { localStorage.removeItem('pu_draft'); } catch(e){ /* */ } $('#pu_status').textContent = '그룹웨어 작성 창에 채웠어요. 결재선을 확인하고 [상신]을 눌러 주세요.'; loadPurchaseList(); });   // 보낸 내용은 비움 (남아 있으면 다음에 그대로 또 보내짐)
};

/* ---------- 외부 방문객 출입 신청 ---------- */
const VS_TEXT = ['name', 'org', 'position', 'phone', 'car', 'date', 'date_end', 'purpose', 'dept', 'host', 'shoot_etc', 'shoot_purpose'];
let vsInit = false, vsUrgent = false, vsReady = [], vsDrafted = '', vsConfirmed = new Set();   // vsReady: 제출 준비 항목 · vsDrafted: AI 로 채운 메모 (같으면 다시 안 채움) · vsConfirmed: 모달에서 사람이 확인한 항목
async function initVisitor(){
  if(!META.visitor) META = await rpc('/api/meta');   // 앱을 켜자마자 이 탭이 복원되면 설정을 아직 안 받았을 수 있음
  if(!vsInit){
    vsInit = true;
    const v = META.visitor || { areas: [], shoots: [] };
    // 출입 구역: 층마다 체크 + 세부 장소 (1층·7층 대회의실은 양식에 세부 칸이 없음)
    $('#vs_areas').innerHTML = v.areas.map(a => `<div class="inline" style="margin-bottom:4px"><label class="inline" style="gap:4px;min-width:110px"><input type="checkbox" class="vs-area" value="${escH(a)}" style="width:auto">${escH(a)}</label>${a === '1층' || a === '7층 대회의실' ? '<span class="sub">' + (a === '1층' ? '로비/쇼룸/회의실 등 출입 게이트 내' : '') + '</span>' : `<input class="vs-detail" data-area="${escH(a)}" placeholder="세부 장소 (예: 외부회의실)">`}</div>`).join('');
    $('#vs_shoot').innerHTML = v.shoots.map(o => `<label><input type="checkbox" class="vs-shoot" value="${escH(o)}">${escH(o)}</label>`).join('');
    $('#tab-visitor').addEventListener('input', vsRender); $('#tab-visitor').addEventListener('change', vsRender);
    $$('.vs-shoot').forEach(c => c.addEventListener('change', () => {   // 해당없음 ↔ 다른 항목은 같이 못 고름
      if(c.checked) $$('.vs-shoot').forEach(x => { if(x !== c && (c.value === '해당없음' || x.value === '해당없음')) x.checked = false; }); vsRender(); }));
    $('#vs_date').addEventListener('change', vsCheckUrgent);
    try { const d = JSON.parse(localStorage.vs_draft || 'null'); if(d){ fillVisitor(d); vsDrafted = d.drafted || ''; } } catch(e){ /* 저장된 초안 없음 */ }   // 쓰던 값은 되살리되 폼은 접은 채 (보낼 때 모달이 물음)
  }
  const c = META.config || {};
  if(!$('#vs_dept').value) $('#vs_dept').value = c.budgetDept || '';
  if(!$('#vs_host').value) $('#vs_host').value = c.name || '';
  vsCheckUrgent();
}
/* ---------- 지출 결의 (개인카드·개인지출, 가이드 06) ---------- */
let stInited = false;
const stFund = () => radio('st_fund') || '일반경비';
function addStRow(e = {}){
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><input class="amt" inputmode="numeric" placeholder="0"></td>
    <td><input class="memo" placeholder="예: 10/2 사무용품 구매"></td>
    <td><select class="fund"><option>일반경비</option><option>제조경비</option></select></td>
    <td><input class="plan" type="date" title="비우면 다음 정기자금일(10·20·25일)로 넣어요"></td>
    <td><button class="btn small add" type="button">+ 영수증</button><div class="files"></div></td>
    <td><button class="del" type="button" title="줄 삭제">✕</button></td>`;
  const amt = tr.querySelector('.amt');
  amt.oninput = () => { amt.value = amt.value ? num(amt.value).toLocaleString('ko-KR') : ''; };
  tr.querySelector('.fund').value = e.fund || stFund();
  let file = e.file || '';
  const drawFile = () => {
    const box = tr.querySelector('.files'), add = tr.querySelector('.add'); box.innerHTML = '';
    if(file){
      const chip = document.createElement('div'); chip.className = 'chip';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = (/\.pdf$/i.test(file) ? '📄 ' : '🖼️ ') + file.split(/[\\/]/).pop(); nm.title = file + ' (눌러서 열기)'; nm.onclick = () => rpc('/api/open', {path: file});
      const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '✕'; x.title = '빼기'; x.onclick = () => { file = ''; drawFile(); };
      chip.append(nm, x); box.appendChild(chip); add.textContent = '영수증 바꾸기';
    } else add.textContent = '+ 영수증';
    tr.dataset.file = file;
  };
  tr.querySelector('.add').onclick = async () => { const {paths} = await rpc('/api/pick-proofs', {}); if(paths && paths[0]){ file = paths[0]; drawFile(); } };
  tr.querySelector('.del').onclick = () => tr.remove();
  if(e.amount != null && e.amount !== '') amt.value = num(e.amount).toLocaleString('ko-KR');
  if(e.memo) tr.querySelector('.memo').value = e.memo;
  if(e.planDate) tr.querySelector('.plan').value = e.planDate;
  drawFile();
  $('#st_exp tbody').appendChild(tr);
}
// 완전히 빈 줄만 뺀다 — 0원은 사용자가 넣은 값이라 그대로 (금액 있고 세부내역 없으면 아래에서 막아 알림)
const readStExp = () => [...$('#st_exp tbody').querySelectorAll('tr')].map(tr => ({
  amount: num(tr.querySelector('.amt').value), memo: tr.querySelector('.memo').value.trim(),
  fund: tr.querySelector('.fund').value, planDate: tr.querySelector('.plan').value || '', file: tr.dataset.file || '',
})).filter(e => e.amount || e.memo || e.file);
/* 📋 지출 결의: 올린 지출 품의 목록 (출장 보고처럼). 승인된 품의 → [지출 결의서 작성] */
let stListed = false;
function stSetRange(m){ const t = new Date(), f = monthsAgo(t, m); $('#stFrom').value = ymd(f); $('#stTo').value = ymd(t); $$('#stRange .quickr .btn').forEach(b => b.classList.toggle('on', Number(b.dataset.m) === m)); }
function openStForm(x){
  const key = `${x.ym}|${x.day}|${x.seq}`, other = $('#st_pui').value && $('#st_pui').value !== key;
  $('#st_pui').value = key;
  $('#st_pui_name').textContent = (x.docTitle || x.memo || '').replace(/^\[[^\]]*\]\s*/, '');
  if(other || !$('#st_purpose').value.trim()) $('#st_purpose').value = x.memo || '';   // 다른 품의를 고르면 집행용도도 그 품의 것으로 (앞 품의 용도가 남았음)
  $('#st_err').textContent = ''; $('#stForm').classList.remove('hidden'); $('#stForm').scrollIntoView({block: 'start', behavior: 'smooth'});
}
function loadStList(){
  stListed = true;
  runJob('지출 품의 목록', '/api/job/settle-approvals', {all: true, from: $('#stFrom').value, to: $('#stTo').value}, r => {
    const rows = r.rows || [], box = $('#stRows');
    if(r.from) $('#stFrom').value = r.from; if(r.to) $('#stTo').value = r.to;
    box.innerHTML = rows.length ? '' : '<div class="none">📭<b>이 기간에 올린 지출 품의가 없어요</b><span>조회 기간을 넓히거나 [✍️ 지출 품의]에서 올리세요.</span></div>';
    rows.forEach(x => {
      const el = document.createElement('div'); el.className = 'item';
      const ok = DONE.test(x.status), bad = REJECTED.test(x.status);
      if(bad) el.classList.add('rejected');
      el.innerHTML = `<div><b></b>${pill('품의', x.status, x.docNo ? `${x.status} · ${x.docNo}` : x.status)}<div class="sub" style="margin:2px 0 0"></div>${bad ? '<div class="err" style="margin-top:4px">품의가 반려됐어요. 사유를 그룹웨어에서 확인하고 [✍️ 지출 품의]에서 다시 올리세요.</div>' : ''}</div>
        <div class="inline">${x.locked ? '' : '<button class="btn small danger del">삭제</button>'}${ok ? '<button class="btn primary go">지출 결의서 작성</button>' : ''}</div>`;
      el.querySelector('b').textContent = (x.docTitle || x.memo || '').replace(/^\[[^\]]*\]\s*/, '');
      el.querySelector('.sub').textContent = `${Number(x.ym.slice(5, 7))}월 ${x.day}일 품의 · ${x.total}원`;
      if(el.querySelector('.go')) el.querySelector('.go').onclick = () => openStForm(x);
      if(el.querySelector('.del')) el.querySelector('.del').onclick = () => {
        if(!confirm(`그룹웨어에서 이 품의를 삭제할까요? 되돌릴 수 없어요.\n\n${el.querySelector('b').textContent} (${x.total}원)`)) return;
        runJob('품의 삭제', '/api/job/gw-delete', {keys: [x.key]}, loadStList, {userAction: true});
      };
      box.appendChild(el);
    });
  }, {quiet: true, userAction: true, onSkip: () => { stListed = false; }});
}
/* 지출 품의 (지출 결의 앞 단계) */
/** 예산과목 드롭다운: 그룹웨어 API 목록(pqItems)을 분류별로. sel: 고른 코드 (목록에 없으면 그 줄만 따로 보여 줌) */
function pqItemOptions(sel = '', label = ''){
  const groups = new Map();
  pqItems.forEach(x => { const g = (x.path || '').includes('>') ? x.path.split('>')[0].trim() : '기타'; if(!groups.has(g)) groups.set(g, []); groups.get(g).push(x); });
  const extra = sel && !pqItems.some(x => x.code === sel) ? `<option value="${escH(sel)}" selected>${escH(label || sel)} (${escH(sel)})</option>` : '';
  return `<option value="">${pqItems.length ? '예산과목 고르기' : '예산과목 목록 불러오는 중…'}</option>${extra}`
    + [...groups].map(([g, xs]) => `<optgroup label="${escH(g)}">${xs.map(x => `<option value="${escH(x.code)}"${x.code === sel ? ' selected' : ''}>${escH(x.name)} (${escH(x.code)})</option>`).join('')}</optgroup>`).join('');
}
const pqItemName = code => (pqItems.find(x => x.code === code) || {}).name || '';
function addPqRow(l = {}){
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><select class="item"></select></td>
    <td><input class="code" readonly tabindex="-1" placeholder="자동"></td>
    <td><input class="amt" inputmode="numeric" placeholder="원"></td>
    <td><input class="memo" placeholder="예: Claude Pro 구독료 (10/22~11/22)"></td>
    <td><button class="del" type="button" title="줄 삭제">✕</button></td>`;
  const amt = tr.querySelector('.amt'), sel = tr.querySelector('.item');
  tr.dataset.usd = l.usd ?? '';   // 외화 줄: 자동 반복 때 그달 환율로 다시 계산
  tr.dataset.label = l.label || '';
  amt.oninput = () => { amt.value = amt.value ? num(amt.value).toLocaleString('ko-KR') : ''; tr.dataset.usd = ''; };   // 원화를 직접 고치면 그 금액으로 고정
  sel.innerHTML = pqItemOptions(l.code || '', l.label);
  sel.onchange = () => { tr.querySelector('.code').value = sel.value; tr.dataset.label = pqItemName(sel.value); };
  tr.querySelector('.del').onclick = () => tr.remove();
  tr.querySelector('.code').value = l.code || '';
  if(l.amount != null && l.amount !== '') amt.value = num(l.amount).toLocaleString('ko-KR');
  tr.querySelector('.memo').value = l.memo || '';
  $('#pq_lines tbody').appendChild(tr);
}
// 완전히 빈 줄만 뺀다 — 0원은 사용자가 넣은 값
const readPqLines = () => [...$('#pq_lines tbody').querySelectorAll('tr')].map(tr => ({
  code: tr.querySelector('.item').value, label: pqItemName(tr.querySelector('.item').value) || (tr.querySelector('.item').value ? tr.dataset.label : ''),
  amount: tr.querySelector('.amt').value === '' ? '' : num(tr.querySelector('.amt').value), memo: tr.querySelector('.memo').value.trim(), usd: tr.dataset.usd || '',
})).filter(l => l.code || l.label || l.amount !== '' || l.memo);
let pqDrafted = '', pqInfo = '', pqFx = null;   // pqDrafted: AI 로 채운 청구서 및 견적서+메모 (같으면 다시 안 채움) · pqFx: 외화 환산 {rate, date, shot}
let pqItems = [];   // 회사 예산과목 목록 [{code, name}] (그룹웨어 코드도움에서 읽어 설정에 저장한 것)
// AI 도구 이용 지원 동의서: 개인용인지 팀용인지 앱은 모름 → AI 도구 품의로 보이면 모달로 묻고 첨부(필수 아님). 올린 파일은 이 PC에 기억해 다음에도 제안
let pqAiTool = false, acFile = (() => { try { return localStorage.pq_consent || ''; } catch(e){ return ''; } })();
function renderAcFile(){
  const has = !!acFile; $('#ac_drop').classList.toggle('has', has); $('#ac_card').classList.toggle('hidden', !has);
  $('#ac_name').textContent = has ? acFile.split(/[\\/]/).pop() : ''; $('#ac_name').title = acFile;
}
function useAcFile(f){
  if(!f) return;
  if(!/\.(pdf|png|jpe?g|webp)$/i.test(f)) return ($('#ac_err').textContent = '동의서는 PDF·이미지 파일이어야 해요.');
  acFile = f; $('#ac_err').textContent = ''; try { localStorage.pq_consent = f; } catch(e){ /* */ } renderAcFile();
}
/** → {act: 'ok'|'skip'|'cancel', limit} — 지원 한도는 앱이 정하지 않고 사용자에게 물음 */
function askAiConsent(){
  return new Promise(res => {
    const m = $('#aiConsentModal'); $('#ac_err').textContent = ''; renderAcFile(); m.classList.add('on');
    const done = act => { m.classList.remove('on'); ['#acOk', '#acSkip', '#acCancel', '#acX'].forEach(id => $(id).onclick = null); document.removeEventListener('keydown', key); res(act); };
    const key = e => { if(e.key === 'Escape') done('cancel'); };
    $('#acOk').onclick = () => acFile ? done('ok') : ($('#ac_err').textContent = '동의서를 올려 주세요. 팀에서 같이 쓰는 도구면 [건너뛰기]를 누르세요.');
    $('#acSkip').onclick = () => done('skip'); $('#acCancel').onclick = $('#acX').onclick = () => done('cancel');
    document.addEventListener('keydown', key);
  });
}
/** 동의서 전에 먼저: 지원 한도 → 금액(원) | 0(한도 없음) | null(취소). 앱이 정하지 않고 사용자에게 물음, 지난번 값은 미리 채움 */
function askAiLimit(total){
  return new Promise(res => {
    const m = $('#aiLimitModal'), lim = $('#al_limit'); $('#al_err').textContent = '';
    try { lim.value = localStorage.pq_limit ? num(localStorage.pq_limit).toLocaleString('ko-KR') : ''; } catch(e){ lim.value = ''; }
    const hint = () => { const v = lim.value ? num(lim.value) : 0; $('#al_sum').textContent = `청구 합계 ${total.toLocaleString('ko-KR')}원${v ? (total > v ? ` → ${v.toLocaleString('ko-KR')}원으로 품의해요` : ' — 한도 안이에요') : ''}`; };
    lim.oninput = () => { lim.value = lim.value ? num(lim.value).toLocaleString('ko-KR') : ''; $('#al_err').textContent = ''; hint(); }; hint();
    m.classList.add('on'); setTimeout(() => lim.focus(), 50);
    const done = v => { m.classList.remove('on'); ['#alOk', '#alNone', '#alCancel', '#alX'].forEach(id => $(id).onclick = null); document.removeEventListener('keydown', key);
      if(v !== null) try { localStorage.pq_limit = v ? String(v) : ''; } catch(e){ /* */ } res(v); };
    const key = e => { if(e.key === 'Escape') done(null); else if(e.key === 'Enter' && !e.isComposing) $('#alOk').click(); };
    $('#alOk').onclick = () => { const v = lim.value ? num(lim.value) : 0; if(!v) return ($('#al_err').textContent = '한도 금액을 넣거나 [한도 없음]을 누르세요.'); done(v); };
    $('#alNone').onclick = () => done(0); $('#alCancel').onclick = $('#alX').onclick = () => done(null);
    document.addEventListener('keydown', key);
  });
}
function setPqItems(items){
  if(!items || !items.length) return; pqItems = items;
  [...$('#pq_lines tbody').querySelectorAll('tr')].forEach(tr => { const s = tr.querySelector('.item'); s.innerHTML = pqItemOptions(s.value, tr.dataset.label); });   // 고른 값은 그대로
}
const pqRevealForm = () => $('#pqNew').classList.remove('pre');
let pqFiles = [];   // 청구서 및 견적서 (여러 개: Claude·Codex 구독 등)
function renderPqFile(busy = false){
  const has = pqFiles.length > 0; $('#pq_drop').classList.toggle('has', has); $('#pq_card').classList.toggle('hidden', !has);
  const box = $('#pq_files'); box.innerHTML = '';
  pqFiles.forEach(f => {
    const name = f.split(/[\\/]/).pop(), ext = name.split('.').pop().toLowerCase(), el = document.createElement('div'); el.className = 'pofile';
    el.innerHTML = `<span class="ico">${ext === 'pdf' ? '📄' : ext === 'docx' ? '📝' : ext === 'xlsx' ? '📊' : '🖼️'}</span><div class="meta"><b></b></div><span class="acts"><button class="btn small" type="button" title="빼기">✕</button></span>`;
    el.querySelector('b').textContent = name; el.querySelector('b').title = f;
    el.querySelector('button').onclick = () => { pqFiles = pqFiles.filter(x => x !== f); pqInfo = ''; pqFx = null; renderPqFile(); };
    box.appendChild(el);
  });
  $('#pq_info').textContent = busy ? `청구서 및 견적서 ${pqFiles.length}개 읽는 중` : (pqInfo || `${pqFiles.length}개 · 그룹웨어 품의에 모두 첨부돼요`); $('#pq_info').classList.toggle('busy', busy);
}
function usePqFiles(list){
  const ok = (list || []).filter(Boolean);
  if(ok.some(f => !/\.(pdf|docx|xlsx|png|jpe?g|jfif|webp)$/i.test(f))) return alertErr('청구서 및 견적서는 PDF·워드(.docx)·엑셀(.xlsx)·이미지 파일이어야 해요.');
  if(!ok.length) return;
  pqFiles = [...new Set([...pqFiles, ...ok])]; pqInfo = ''; pqFx = null; pqAiTool = false; renderPqFile();
}
/** 칸 값 → {data} 또는 {err} */
function pqRead(){
  const memo = $('#pq_memo').value.trim(), purpose = $('#pq_purpose').value.trim(), lines = readPqLines();
  const err = !pqFiles.length ? '청구서 및 견적서 파일을 올려 주세요. 품의에 첨부돼요.' : !memo ? '품의 적요를 적어 주세요.' : !purpose ? '품의목적을 적어 주세요.' : !lines.length ? '예산 줄을 한 줄 이상 넣어 주세요.'
    : lines.some(l => l.amount === '') ? '모든 줄에 품의금액을 넣어 주세요 (0원도 돼요).'
    : lines.some(l => !l.memo) ? '모든 줄에 적요를 적어 주세요.' : !lines.some(l => l.amount > 0) ? '품의 금액을 한 줄 이상 넣어 주세요 (지금은 전부 0원이에요).' : '';
  return err ? { err } : { data: { memo, title: $('#pq_title').value.trim(), purpose, detail: $('#pq_detail').value.trim(), lines, files: pqFiles, proofs: pqFx ? [pqFx.shot] : [], fx: pqFx && lines.some(l => l.usd !== '') ? { rate: pqFx.rate, date: pqFx.date } : null } };
}
function resetPui(){ ['#pq_cmd', '#pq_memo', '#pq_title', '#pq_purpose', '#pq_detail'].forEach(s => $(s).value = ''); $('#pq_lines tbody').replaceChildren(); addPqRow(); $('#pq_err').textContent = $('#pq_status').textContent = ''; pqDrafted = pqInfo = ''; pqFiles = []; pqFx = null; pqAiTool = false; pqTpl = null; renderPqFile(); $('#pqNew').classList.add('pre'); }
async function submitPui(){
  // 자동 작성 뒤 청구서를 바꿨으면 환율·AI 도구 판단이 지워져 있음 → 그대로 올리면 환율 증빙·지원 한도가 빠짐
  if(pqDrafted && pqDrafted.split('\n')[0] !== pqFiles.join('|')){ $('#pq_err').textContent = '청구서 및 견적서를 바꿨어요. [✦ 자동 작성]으로 다시 채운 뒤 올려 주세요.'; return; }
  const { data, err } = pqRead();
  $('#pq_err').textContent = err || '';
  if(err && !pqFiles.length){ $('#pq_drop').scrollIntoView({block: 'center'}); return alertErr(err); }
  if(err){ pqRevealForm(); $('#pq_err').scrollIntoView({block: 'center'}); return; }
  if(pqAiTool){   // 개인 AI 도구: ① 지원 한도 → ② 동의서
    const limit = await askAiLimit(data.lines.reduce((s, l) => s + l.amount, 0)); if(limit === null) return;
    const a = await askAiConsent(); if(a === 'cancel') return;
    data.consent = a === 'ok' ? acFile : ''; data.ai_tool = a === 'ok'; data.limit = limit;
  }
  const won = n => Number(n).toLocaleString('ko-KR'), sum = ls => ls.reduce((s, l) => s + l.amount, 0);
  // 사용자가 넣은 지원 한도까지만 품의: 앞 줄부터 채우고 넘는 만큼 깎음 (엔진 R.capTotal 과 같은 규칙 — 실제로 깎는 건 엔진)
  let left = data.limit || 0; const shown = data.limit ? data.lines.map(l => { const a = Math.min(l.amount, Math.max(0, left)); left -= a; return { ...l, amount: a, cut: a !== l.amount }; }) : data.lines;
  const html = `<div class="cf-title">${escH(data.title || data.memo)}</div>
    <dl class="cf-grid"><dt>적요</dt><dd>${escH(data.memo)}</dd><dt>청구서 및 견적서</dt><dd>${data.files.map(f => escH(f.split(/[\\/]/).pop())).join('<br>')}</dd>${pqFx ? `<dt>환율</dt><dd>USD ${won(pqFx.rate)}원 (${escH(pqFx.date)} 매매기준율, 조회 결과 첨부)</dd>` : ''}<dt>품의목적</dt><dd>${escH(data.purpose)}</dd>${shown.map((l, i) => `<dt>예산과목</dt><dd><select class="cf-item" data-i="${i}" style="width:100%">${pqItemOptions(l.code, l.label)}</select><br>${won(l.amount)}원${l.cut ? ' (한도로 깎음)' : ''} · ${escH(l.memo)}</dd>`).join('')}<dt>합계</dt><dd><b>${won(sum(shown))}원</b></dd>${pqAiTool ? `<dt>지원 한도</dt><dd>${data.limit ? `<b>${won(data.limit)}원</b>${sum(data.lines) > data.limit ? ` — 청구 ${won(sum(data.lines))}원에서 넘는 만큼 깎음` : ' — 청구 합계가 한도 안'}` : '없음'}</dd>` : ''}${data.ai_tool ? `<dt>동의서</dt><dd>${escH(data.consent.split(/[\\/]/).pop())}</dd>` : ''}</dl>
    <div class="cf-repeat"><label class="cf-repeat-head"><input type="checkbox" id="cf_repeat"><b>🔔 매달 알림 받기</b></label>
      <div class="cf-repeat-day">다음 달부터 매달 <input type="number" id="cf_day" min="1" max="31" placeholder="일" disabled> 일에 알려 줘요 — 그때 새 청구서만 넣고 바로 올리면 돼요 <span class="err" id="cf_day_err"></span></div></div>`;
  const asked = confirmSubmit({ title: '이대로 지출 품의를 올릴까요?', html, note: `결재양식 '품의서입력(복수)지출'로 본문까지 채워 [보관]해요. 결재선 지정과 [상신]은 직접.` });
  // 매달 알림: 체크하면 '며칠'이 필수 — 채우기 전엔 [보내기] 잠금
  const dayOk = () => { const d = Number($('#cf_day').value); return Number.isInteger(d) && d >= 1 && d <= 31; };
  const syncRepeat = () => { const on = $('#cf_repeat').checked; $('#cf_day').disabled = !on; $('.cf-repeat').classList.toggle('on', on);
    $('#cf_day_err').textContent = on && !dayOk() ? ($('#cf_day').value ? '1~31 사이로 넣어 주세요' : '며칠에 알릴지 넣어 주세요') : ''; $('#cfYes').disabled = on && !dayOk(); };
  $('#cf_repeat').onchange = () => { syncRepeat(); if($('#cf_repeat').checked) $('#cf_day').focus(); }; $('#cf_day').oninput = syncRepeat;
  // 예산과목은 AI 가 고른 걸 사용자가 보고 바꿀 수 있게 (그룹웨어 API 목록 드롭다운)
  if(!(await asked)) return;
  const picked = $$('#cfBody .cf-item').map((s, i) => ({ code: s.value, label: pqItemName(s.value) || (s.value ? data.lines[i].label : '') }));
  // 아래 예산 줄 표에도 반영 (빈 줄은 readPqLines 처럼 건너뜀)
  [...$('#pq_lines tbody').querySelectorAll('tr')].filter(tr => tr.querySelector('.item').value || tr.querySelector('.memo').value.trim() || tr.querySelector('.amt').value)
    .forEach((tr, i) => { if(!picked[i]) return; const s = tr.querySelector('.item'); s.innerHTML = pqItemOptions(picked[i].code, picked[i].label); tr.querySelector('.code').value = picked[i].code; tr.dataset.label = picked[i].label; });
  if(picked.some(p => !p.code)){ alertErr('예산과목을 모든 줄에 골라 주세요.'); return; }
  data.lines = data.lines.map((l, i) => ({ ...l, ...picked[i] }));
  const repeat = $('#cf_repeat').checked, day = Number($('#cf_day').value), from = pqTpl;   // 체크했으면 위에서 1~31 확인됨
  runJob('지출 품의 올리기', '/api/job/pui', {data}, async () => {
    $('#pq_status').textContent = $('#pq_err').textContent = '지출 품의를 보관했어요. 작성 창에서 결재선을 지정하고 직접 [상신]하세요. 승인되면 [📋 지출 결의]에서 지출 결의서를 써요.';
    if(from) { await rpc('/api/pui/repeat-done', {id: from.id}).catch(() => {}); pqTpl = null; loadPqRepeats(); }   // 알림 받고 올림 → 배지 끔
    if(repeat){ try { await rpc('/api/pui/repeat-add', {data: {...data, cmd: $('#pq_cmd').value.trim()}, day}); loadPqRepeats(); } catch(e){ alertErr(`매달 알림을 저장하지 못했어요: ${e.message}`); } }
    const msg = $('#pq_status').textContent; resetPui(); $('#pq_status').textContent = msg;   // 올린 내용은 비움 — 남아 있으면 [보내기] 한 번에 같은 품의가 또 올라가고 다음 달 청구서에 이번 달 것이 붙음
  }, {userAction: true});
}
/* 🔔 매달 알림 목록: [지금 올리기]·켜기·끄기·삭제 */
let pqTpl = null;   // 알림으로 다시 쓰는 지난 품의 {id, title, memo, lines} — 초안 때 예산과목 틀로
async function loadPqRepeats(){
  const list = await rpc('/api/pui/repeats').catch(() => []), box = $('#pqRepeatRows'), d = new Date(), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  $('#pqRepeats').classList.toggle('hidden', !list.length); box.innerHTML = '';
  list.forEach(r => {
    const el = document.createElement('div'); el.className = 'item'; const due = r.on && r.last > (r.done || '');   // 알림 온 달을 아직 안 올림 (다음 달 1일이 돼도 카드가 남음)
    el.innerHTML = `<div><b></b>${due ? ' <span class="pill bad">이번 달 올릴 차례</span>' : r.done === ym ? ' <span class="pill ok">이번 달 올림</span>' : ''}<div class="sub" style="margin:2px 0 0"></div></div>
      <div class="inline" style="gap:10px"><button class="btn ${due ? 'primary' : 'small'} go">지금 올리기</button><label class="inline" style="gap:6px;font-size:13px"><input type="checkbox" class="on" style="width:auto"> 켜짐</label><button class="btn small danger del">삭제</button></div>`;
    el.querySelector('b').textContent = r.data.memo;
    el.querySelector('.sub').textContent = `매달 ${r.day}일 알림${r.data.limit ? ` · 지원 한도 ${Number(r.data.limit).toLocaleString('ko-KR')}원` : ''} · 예산과목 ${r.data.lines.map(l => l.label || l.code).filter(Boolean).join(', ') || '-'}`;
    const on = el.querySelector('.on'); on.checked = r.on;
    on.onchange = async () => { await rpc('/api/pui/repeat-set', {id: r.id, on: on.checked}); loadPqRepeats(); };
    el.querySelector('.go').onclick = () => openPuiRemind(r.id);
    el.querySelector('.del').onclick = async () => { if(!confirm(`'${r.data.memo}' 매달 알림을 지울까요?`)) return; await rpc('/api/pui/repeat-del', {id: r.id}); loadPqRepeats(); };
    box.appendChild(el);
  });
}
/** 알림(또는 [지금 올리기]) → 지난 품의로 화면을 채우고 새 청구서만 받게 */
async function openPuiRemind(id){
  const r = (await rpc('/api/pui/repeats').catch(() => [])).find(x => x.id === id); if(!r) return;
  $('nav [data-tab="settle"], [data-tab="settle"]')?.click(); initSettle(); setRadio('st_view', 'pui'); $('#pqNew').classList.remove('hidden'); $('#stNew').classList.add('hidden');
  pqTpl = { id: r.id, title: r.data.title, memo: r.data.memo, lines: r.data.lines };
  pqFiles = []; pqFx = null; pqAiTool = false; pqDrafted = ''; pqInfo = ''; renderPqFile();
  $('#pq_cmd').value = r.data.cmd || r.data.memo; $('#pqNew').classList.add('pre');
  $('#pq_status').textContent = `🔔 '${r.data.memo}' — 새로 받은 청구서 및 견적서만 넣고 [그룹웨어에 보내기]를 누르세요. 예산과목은 지난번 그대로 써요.`;
  $('#pq_drop').scrollIntoView({block: 'center'});
}
window.api.onPuiRemind && window.api.onPuiRemind(id => openPuiRemind(id));
function pqFill(r){
  $('#pq_memo').value = r.memo || ''; $('#pq_title').value = r.title || ''; $('#pq_purpose').value = r.purpose || ''; $('#pq_detail').value = '';
  $('#pq_lines tbody').innerHTML = ''; (r.lines.length ? r.lines : [{}]).forEach(addPqRow);
}
function pqSend(){
  const memo = $('#pq_cmd').value.trim(), pre = $('#pqNew').classList.contains('pre');
  if(!pqFiles.length){ $('#pq_drop').scrollIntoView({block: 'center'}); return alertErr('청구서 및 견적서 파일을 먼저 올려 주세요. 품의에 첨부돼요.'); }
  if(!memo){ if(pre){ $('#pq_cmd').focus(); return alertErr('무엇에 쓰려고 사는지 한 줄 적어 주세요.'); } return submitPui(); }
  if(pqDrafted === pqFiles.join('|') + '\n' + memo) return submitPui();
  histSave(memo, 'pq_hist');
  $('#pq_status').textContent = ''; renderPqFile(true);
  runJob('지출 품의 초안', '/api/job/pui-draft', {memo, paths: pqFiles, tpl: pqTpl}, r => {
    pqDrafted = pqFiles.join('|') + '\n' + memo; pqFx = r.fx || null; setPqItems(r.items); pqFill(r);
    pqAiTool = !!r.aiTool;
    const total = r.lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
    pqInfo = `품의금액 ${total.toLocaleString('ko-KR')}원${pqFx ? ` (USD × ${pqFx.rate.toLocaleString('ko-KR')}원)` : ''} · 그룹웨어 품의에 첨부돼요`; renderPqFile();
    const noItem = r.lines.some(l => !l.code);
    $('#pq_status').textContent = [r.from ? `이전 품의를 틀로 썼어요: ${r.from}` : '', noItem ? '예산과목을 못 고른 줄이 있어요 — 칸에서 골라 주세요.' : ''].filter(Boolean).join(' · ');
    submitPui();
  }, {quiet: true, userAction: true, onEnd: () => renderPqFile()});
}
function initSettle(){
  if(stInited) return; stInited = true;
  setPqItems((META.config || {}).budgetItems);
  runJob('예산과목 목록', '/api/job/pui-items', {}, r => setPqItems(r.items), {quiet: true});   // 그룹웨어 API 로 최신 목록 (드롭다운)
  loadPqRepeats();
  $('#btnPqNotifyTest').onclick = () => rpc('/api/pui/notify-test').catch(e => alertErr(e.message));
  $('#btnAcPick').onclick = async () => { const {path} = await rpc('/api/pick-po', {what: 'consent'}); useAcFile(path); };
  $('#btnAcClear').onclick = () => { acFile = ''; try { localStorage.removeItem('pq_consent'); } catch(e){ /* */ } renderAcFile(); };
  { const dz = $('#ac_drop');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if(f) useAcFile(window.api.pathForFile(f)); }); }
  if(!$('#pq_lines tbody').children.length) addPqRow();
  $('#btnPqAdd').onclick = () => addPqRow();
  $('#btnPui').onclick = submitPui;
  $('#btnPqSend').onclick = pqSend;
  $$('input[name=st_view]').forEach(r => r.addEventListener('change', () => { const v = radio('st_view'); $('#pqNew').classList.toggle('hidden', v !== 'pui'); $('#stNew').classList.toggle('hidden', v !== 'settle'); window.scrollTo(0, 0); if(v === 'settle' && !stListed) loadStList(); }));
  stSetRange(3);
  $$('#stRange .quickr .btn').forEach(b => b.onclick = () => { stSetRange(Number(b.dataset.m)); loadStList(); });
  ['#stFrom', '#stTo'].forEach(s => $(s).onchange = () => { $$('#stRange .quickr .btn').forEach(b => b.classList.remove('on')); loadStList(); });
  $('#btnStList').onclick = loadStList;
  $('#pq_cmd').addEventListener('keydown', e => { if(e.key === 'Enter' && (e.metaKey || e.ctrlKey)) pqSend(); });
  $('#pqManual').onclick = e => { e.preventDefault(); pqRevealForm(); };
  $('#btnPqPick').onclick = $('#btnPqMore').onclick = async () => { const {paths} = await rpc('/api/pick-po', {what: 'invoice', many: true}); usePqFiles(paths); };
  { const dz = $('#pq_drop');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', e => usePqFiles([...e.dataTransfer.files].map(f => window.api.pathForFile(f)))); }   // 여러 개 한꺼번에
  $('#btnNewPui').onclick = () => { if(!confirm('입력 중인 지출 품의 내용을 모두 비울까요?')) return; resetPui(); };
  if(!$('#st_exp tbody').children.length) addStRow();
  $('#btnStAdd').onclick = () => addStRow();
  $('#btnNewSettle').onclick = () => { if(!confirm('입력 중인 지출 결의 내용을 모두 비울까요?')) return; $('#st_purpose').value = ''; $('#st_exp tbody').innerHTML = ''; addStRow(); $('#st_err').textContent = ''; };
  $('#btnSettle').onclick = submitSettle;
}
function submitSettle(){
  const err = $('#st_err'); err.textContent = '';
  const pui = $('#st_pui').value;
  if(!pui){ err.textContent = '위 목록에서 승인된 품의의 [지출 결의서 작성]을 눌러 주세요.'; return; }
  const purpose = $('#st_purpose').value.trim();
  if(!purpose){ err.textContent = '집행용도(적요)를 적어 주세요.'; return; }
  const expenses = readStExp();
  if(!expenses.length){ err.textContent = '지출 줄을 한 줄 이상 넣어 주세요.'; return; }
  const noAmt = [...$$('#st_exp tbody tr')].filter(tr => !tr.querySelector('.amt').value.trim() && (tr.querySelector('.memo').value.trim() || tr.dataset.file));   // 빈 칸 ≠ 0원
  if(noAmt.length){ noAmt.forEach(tr => tr.querySelector('.amt').classList.add('need')); err.textContent = `금액이 빈 줄 ${noAmt.length}개가 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`; return; }
  if(expenses.some(e => !e.memo)){ err.textContent = '모든 줄에 비용 세부내역(거래처비고)을 적어 주세요.'; return; }
  if(!expenses.some(e => e.amount > 0)){ err.textContent = '지출 금액을 한 줄 이상 넣어 주세요 (지금은 전부 0원이에요).'; return; }
  if(expenses.some(e => e.amount > 0 && !e.file) && !confirmNoProof('영수증')) return;
  const [ym, day, seq] = pui.split('|');
  const data = { pui: {ym, day, seq}, purpose, fund: stFund(), expenses };
  runJob('지출 결의서 작성', '/api/job/settle', {data}, r => { if(!r || !r.resolutionNo) return;   // [전송] 전에 멈췄으면 쓰던 내용 그대로
    $('#st_pui').value = ''; $('#st_pui_name').textContent = ''; $('#st_purpose').value = ''; $('#st_exp tbody').replaceChildren(); addStRow();   // 다음 품의에 이 결의 내용·영수증이 남지 않게
    $('#st_err').textContent = '결의서를 전송하고 결의서 작성 창을 띄웠어요. 본문·결재선 확인하고 [상신]은 직접 하세요.'; }, {userAction: true});
}
/* 방문 시간: 시작·끝 시각 칸 두 개 ↔ 엔진·본문은 "14:00~16:00" 한 줄. 끝을 안 골랐으면 빈 값(=빠진 것) */
const vsTimeOf = () => $('#vs_t1').value && $('#vs_t2').value ? `${$('#vs_t1').value}~${$('#vs_t2').value}` : '';
function vsSetTime(s){   // "14:00~16:00", "14~16", "9:30-11" (AI·예전 초안) → 두 칸. 못 읽으면 비움
  const str = String(s || ''); let pm = false;   /* 시각마다 앞(또는 뒤 PM)의 오전·오후. 표시가 없으면 앞 시각 것 ('오후 2시~4시', '오전 10시~오후 2시') */
  const t = [...str.matchAll(/(\d{1,2})(?:\s*[:시]\s*(\d{2}))?/g)].map(m => { const before = str.slice(Math.max(0, m.index - 4), m.index), after = str.slice(m.index + m[0].length, m.index + m[0].length + 4);
    if(/오후|저녁|pm/i.test(before) || /^\s*pm/i.test(after)) pm = true; else if(/오전|아침|am/i.test(before) || /^\s*am/i.test(after)) pm = false;
    const h = Number(m[1]) + (pm && Number(m[1]) < 12 ? 12 : 0); return h < 24 ? `${String(h).padStart(2, '0')}:${m[2] || '00'}` : ''; });
  $('#vs_t1').value = t[0] || ''; $('#vs_t2').value = t[1] || '';
}
$('#vs_t1').addEventListener('change', () => {   // 시작을 고르면 끝이 비었거나 시작보다 이르면 1시간 뒤로
  const [h, m] = $('#vs_t1').value.split(':').map(Number); if(isNaN(h)) return;
  if(!$('#vs_t2').value || $('#vs_t2').value <= $('#vs_t1').value) $('#vs_t2').value = `${String(Math.min(h + 1, 23)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  vsRender();
});
function visitorData(){
  const d = Object.fromEntries(VS_TEXT.map(k => [k, $('#vs_' + k).value.trim()]));
  return { ...d, time: vsTimeOf(), type: radio('vs_type') || '', count: $('#vs_count').value, urgent_reason: $('#vs_urgent').value.trim(), shoot_scope: radio('vs_scope') || '', title: $('#vs_title').value.trim(), memo: $('#vs_memo').value.trim(),
    areas: $$('.vs-area').filter(c => c.checked).map(c => ({ area: c.value, detail: (($$('.vs-detail').find(i => i.dataset.area === c.value)) || { value: '' }).value.trim() })),
    shoot: $$('.vs-shoot').filter(c => c.checked).map(c => c.value) };
}
function fillVisitor(d){
  VS_TEXT.forEach(k => { if(d[k] !== undefined) $('#vs_' + k).value = d[k]; });
  if(d.time !== undefined) vsSetTime(d.time);
  if(d.count) $('#vs_count').value = d.count;
  if(d.type) setRadio('vs_type', d.type); else $$('input[name=vs_type]').forEach(r => r.checked = false);
  if(d.shoot_scope) setRadio('vs_scope', d.shoot_scope); else $$('input[name=vs_scope]').forEach(r => r.checked = false);
  if(d.urgent_reason !== undefined) $('#vs_urgent').value = d.urgent_reason;
  if(d.memo !== undefined) $('#vs_memo').value = d.memo;
  if(d.title !== undefined){ $('#vs_title').value = d.title; if(d.title) $('#vs_title').dataset.manual = d.manual ? '1' : ''; }
  const areas = d.areas || [];
  $$('.vs-area').forEach(c => { const a = areas.find(x => x.area === c.value); c.checked = !!a; const i = $$('.vs-detail').find(x => x.dataset.area === c.value); if(i) i.value = a ? a.detail || '' : ''; });
  $$('.vs-shoot').forEach(c => c.checked = (d.shoot || []).includes(c.value));
  vsRender();
}
// 제목 기본값 — 엔진 R.visitorTitle 과 같은 모양 (제목 칸을 직접 고치면 그대로)
function vsTitle(d){
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d.date || ''), n = Number(d.count) || 1;
  const who = [d.org, d.name && `${d.name}${n > 1 ? ` 외 ${n - 1}명` : ''}`].filter(Boolean).join(' ');
  const tail = [m && `${Number(m[1])}/${Number(m[2])}`, who].filter(Boolean).join(' ');
  return `외부 방문객 내부 공간 출입 승인 요청의 건${tail ? ` (${tail})` : ''}`;
}
async function vsCheckUrgent(){
  const date = $('#vs_date').value;
  try { vsUrgent = date ? (await rpc('/api/visitor/urgent', { date })).urgent : false; } catch(e){ vsUrgent = false; }
  vsRender();
}
const vsBlank = () => ({ ...Object.fromEntries(VS_TEXT.map(k => [k, ''])), time: '', count: 1, urgent_reason: '', shoot_scope: '', memo: '', title: '', areas: [], shoot: [] });
function vsRender(){
  const d = visitorData(), bc = d.type === 'B' || d.type === 'C', shootOn = d.shoot.length && !d.shoot.includes('해당없음');
  $('#vs_bc').classList.toggle('hidden', !bc);
  $('#vs_shoot_more').classList.toggle('hidden', !shootOn); $('#vs_shoot_etc_row').classList.toggle('hidden', !d.shoot.includes('기타'));
  $('#vs_urgent').placeholder = vsUrgent ? '필수 — 방문 전 영업일·당일에 올리는 이유' : '방문 전 영업일·당일에 올리는 경우';
  $('#vs_urgent_row').classList.toggle('warn', vsUrgent && !d.urgent_reason);
  if(!$('#vs_title').dataset.manual) $('#vs_title').value = vsTitle(d);
  $('#vs_err').textContent = '';
  const ready = [
    // rows: 보낼 때 모달로 옮겨 묻는 칸 · confirm: AI 가 채웠어도 사람이 한 번 보는 칸 (결재선·출입 구역이 갈림)
    { label: '방문 유형', ok: !!d.type, focus: '#vs_type_seg', rows: ['#vs_type_seg'], confirm: true },
    { label: '방문자 성명·소속', ok: !!(d.name && d.org && /^\d{1,3}$/.test(String(d.count).trim()) && Number(d.count) >= 1), focus: d.name ? '#vs_org' : '#vs_name', rows: ['#vs_name', '#vs_org', '#vs_position', '#vs_count'] },
    { label: '방문 일정', ok: !!d.date, focus: '#vs_date', rows: ['#vs_date'], confirm: true },   // 날짜로 긴급 사유가 갈리고, 메모에 없어도 AI 가 오늘로 짐작할 때가 있음
    { label: '방문 시간', ok: !!d.time, focus: $('#vs_t1').value ? '#vs_t2' : '#vs_t1', rows: ['#vs_t1'] },
    { label: '방문 목적', ok: !!d.purpose, focus: '#vs_purpose', rows: ['#vs_purpose'] },
    { label: '요청 부서·담당자', ok: !!(d.dept && d.host), focus: d.dept ? '#vs_host' : '#vs_dept', rows: ['#vs_dept', '#vs_host'] },
    ...(bc ? [{ label: '출입 요청 구역', ok: d.areas.length > 0, focus: '#vs_areas', rows: ['#vs_areas'], confirm: true },
      { label: '촬영/녹음', ok: d.shoot.length > 0 && (!shootOn || !!(d.shoot_purpose && d.shoot_scope && (!d.shoot.includes('기타') || d.shoot_etc))), focus: '#vs_shoot', rows: ['#vs_shoot', '#vs_shoot_more'], confirm: true }] : []),
    ...(vsUrgent ? [{ label: '긴급 방문 사유 (전 영업일·당일 상신)', ok: !!d.urgent_reason, focus: '#vs_urgent', rows: ['#vs_urgent'] }] : []),
  ];
  vsReady = ready;
  renderReady('#vsReadyList', '#vsReadyBar', '#vsReadyPct', ready, '#btnVisitor', '그룹웨어에 입력하기');
  try { localStorage.vs_draft = JSON.stringify({ ...d, manual: !!$('#vs_title').dataset.manual, drafted: vsDrafted }); } catch(e){ /* 저장 공간 없음 */ }
}
$('#vs_title').addEventListener('input', () => { $('#vs_title').dataset.manual = $('#vs_title').value.trim() ? '1' : ''; });
function revealVisitor(){ const v = $('#vsNew'); if(!v.classList.contains('pre')) return; v.classList.remove('pre'); v.classList.add('reveal'); setTimeout(() => v.classList.remove('reveal'), 600); }
$('#vsManual').onclick = e => { e.preventDefault(); revealVisitor(); };
$('#vs_memo').addEventListener('keydown', e => { if(e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#btnVsSend').click(); });
$('#btnNewVisitor').onclick = () => { $('#vsNew').classList.add('pre'); delete $('#vs_title').dataset.manual; vsDrafted = ''; vsConfirmed.clear(); fillVisitor(vsBlank()); $('#vs_status').textContent = ''; initVisitor(); };
function loadVisitorList(){
  runJob('방문 신청 목록', '/api/job/visitor-list', {}, r => {
    const box = $('#vsList'); box.innerHTML = r.rows.length ? '' : '<p class="sub">최근 3개월에 올린 방문객 신청서가 없어요. [✍️ 새 방문 신청]에서 올리면 여기에 결재 상태와 인쇄 버튼이 생겨요.</p>';
    r.rows.forEach(x => {
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<div><b></b>${pill('결재', x.status || '', `${x.status || ''} · ${x.docNo}`)}<div class="sub" style="margin:2px 0 0"></div></div><div class="inline"></div>`;
      el.querySelector('b').textContent = x.title.replace(R_VISITOR_HEAD, '').replace(/^\(|\)$/g, '') || x.title;
      el.querySelector('.sub').textContent = [x.date, x.docNo].filter(Boolean).join(' · ');
      const doc = document.createElement('button'); doc.className = 'btn small'; doc.textContent = '🖨 신청서'; doc.title = '그룹웨어 문서 창을 열어 [인쇄 › 결재문서]를 눌러요 — 결재란까지 그룹웨어 인쇄 그대로';
      doc.onclick = async () => { doc.disabled = true; try { const r = await rpc('/api/visitor/print-doc', { docId: x.docId, formId: x.formId }); if(!r.clicked) alertErr('그룹웨어 문서 창을 열었어요. 창 위의 [인쇄 › 결재문서]를 눌러 주세요.'); } catch(e){ alertErr(e.message); } finally { doc.disabled = false; } };
      el.querySelector('.inline').appendChild(doc);
      if(DONE.test(x.status) && x.pledge){   // 유형 B·C 결재 완료: 방문객 각자 서명받아 출입증 반납할 때 낼 서약서
        const n = x.count || 1, b = document.createElement('button'); b.className = 'btn small'; b.textContent = '🖨 보안서약서'; b.title = '인쇄 창을 띄워요 — 파일로 받으려면 인쇄 창에서 PDF로 저장';
        b.onclick = async () => { try { await rpc('/api/visitor/pledge', { copies: n }); } catch(e){ alertErr(e.message); } };
        el.querySelector('.inline').appendChild(b);
      }
      box.appendChild(el);
    });
    if(r.rows.length && typeof maybeGuide === 'function') maybeGuide();   // 목록이 그려진 뒤: 처음 온 사람에게 버튼 설명 (빈 목록이면 아껴 둠 — 보면 본 걸로 남아 버튼 설명을 못 봄)
  }, {quiet: true});
}
const R_VISITOR_HEAD = /^외부 방문객 내부 공간 출입 승인 요청의 건\s*/;
$('#btnVsList').onclick = loadVisitorList;
function vsView(v){ setRadio('vs_view', v); $('#vsNew').classList.toggle('hidden', v !== 'new'); $('#vsHistory').classList.toggle('hidden', v !== 'list'); window.scrollTo(0, 0); }
$$('input[name=vs_view]').forEach(r => r.addEventListener('change', () => { vsView(radio('vs_view')); if(radio('vs_view') === 'list') loadVisitorList(); }));
// 메모로 칸 채우기 (AI 가 모르는 칸 "" 은 지금 값 그대로). 폼은 펼치지 않음 — 빠진 칸은 보낼 때 모달로 물음
async function vsDraft(memo){
  histSave(memo, 'vs_hist');
  $('#vs_status').textContent = '메모로 칸을 채우는 중…';
  try {
    const r = await rpc('/api/visitor/draft', { memo });
    // 폼을 펼쳐 직접 고치던 중이면 그 값 위에 채우고, 아니면 새로: 메모가 바뀌었는데 이전 신청 값(날짜·구역 등)이 남아 안 묻고 넘어가면 안 됨
    if($('#vsNew').classList.contains('pre')) delete $('#vs_title').dataset.manual;
    const cur = $('#vsNew').classList.contains('pre') ? { ...vsBlank(), dept: $('#vs_dept').value.trim(), host: $('#vs_host').value.trim(), memo } : visitorData(), pick = (a, b) => a === '' || a == null ? b : a;
    vsDrafted = memo; vsConfirmed.clear();   // 새로 채웠으면 확인도 다시
    fillVisitor({ ...cur, ...Object.fromEntries(VS_TEXT.map(k => [k, pick(r[k], cur[k])])), count: r.count || cur.count, type: r.type || cur.type, time: pick(r.time, cur.time),
      areas: r.areas.length ? r.areas : cur.areas, shoot: r.shoot.length ? r.shoot : cur.shoot, urgent_reason: pick(r.urgent_reason, cur.urgent_reason), title: $('#vs_title').dataset.manual ? cur.title : '', manual: !!$('#vs_title').dataset.manual });
    await vsCheckUrgent();
    $('#vs_status').textContent = '';
    return true;
  } catch(e){ vsDrafted = memo; vsConfirmed.clear(); if($('#vsNew').classList.contains('pre')) fillVisitor({ ...vsBlank(), dept: $('#vs_dept').value.trim(), host: $('#vs_host').value.trim(), memo });   /* 실패해도 새 메모면 앞 방문 값으로 넘어가지 않게 */
    $('#vs_status').textContent = `메모로 못 채웠어요 (${e.message}) — 칸을 하나씩 물어볼게요.`; return true; }   // AI 가 없거나 실패해도 모달로 다 물으면 됨
}
// 빠졌거나 사람이 볼 칸을 하나씩 모달로: 폼의 그 칸을 잠깐 모달로 옮겼다가 돌려놓음 (체크·시간·조건부 칸이 폼과 똑같이 동작)
function vsAsk(){
  return new Promise(res => {
    const m = $('#vsAskModal'); let cur = null, moved = [];
    const back = () => { moved.forEach(([el, mark]) => mark.replaceWith(el)); moved = []; };
    const pending = () => { vsRender(); return vsReady.filter(x => !x.ok || (x.confirm && !vsConfirmed.has(x.label))); };
    const done = v => { back(); m.classList.remove('on'); document.removeEventListener('keydown', key); vsRender(); res(v); };
    const show = () => {
      back(); const list = pending(); cur = list[0];
      if(!cur) return done(true);
      $('#vsAskTitle').textContent = cur.label; $('#vsAskLeft').textContent = `${list.length}개 남음`; $('#vsAskErr').textContent = '';
      $('#vsAskHint').textContent = cur.ok ? '메모로 채운 값이에요. 맞는지 보고 다르면 고쳐 주세요.' : '메모에 없어서 비어 있어요. 채워 주세요.';
      cur.rows.forEach(sel => { const el = $(sel).closest('.row') || $(sel), mark = document.createComment(''); el.replaceWith(mark); moved.push([el, mark]); $('#vsAskRows').appendChild(el); });
      $('#vsAskNext').textContent = list.length > 1 ? '다음' : '확인 ✦';
      m.classList.add('on'); setTimeout(() => { const f = $('#vsAskRows').querySelector('input:not([type=checkbox]):not([type=radio])'); (f && !cur.ok ? f : $('#vsAskNext')).focus(); }, 50);
    };
    let nexting = false;
    const next = async () => {
      if(nexting) return; nexting = true;   /* 확인 중 두 번 누르면 안 본 항목이 확인됐음 */
      try { await vsCheckUrgent(); } finally { nexting = false; }
      if(!$('#vsAskModal').classList.contains('on')) return;   // 날짜를 고쳤으면 긴급 사유가 필요해질 수 있음
      const it = vsReady.find(x => x.label === cur.label);
      if(it && !it.ok) return $('#vsAskErr').textContent = '이 칸을 채워야 넘어가요.';
      vsConfirmed.add(cur.label); show();
    };
    const key = e => { if(e.key === 'Escape') done(false); else if(e.key === 'Enter' && !e.isComposing && e.target.tagName !== 'TEXTAREA'){ e.preventDefault(); next(); } };
    $('#vsAskNext').onclick = next; $('#vsAskX').onclick = () => done(false);
    document.addEventListener('keydown', key);
    show();
  });
}
$('#vsAskModal').addEventListener('input', vsRender); $('#vsAskModal').addEventListener('change', vsRender);   // 옮겨 온 칸도 폼처럼 제출 준비에 반영
async function vsSend(){
  const memo = $('#vs_memo').value.trim();
  if(!memo && $('#vsNew').classList.contains('pre')){ $('#vs_memo').focus(); return alertErr('누가·언제·어디로·왜 오는지 한 줄 적어 주세요.'); }
  $('#btnVsSend').disabled = $('#btnVisitor').disabled = true;
  try {
    if(memo && memo !== vsDrafted) await vsDraft(memo);
    if(!(await vsAsk())) return;
  } finally { $('#btnVsSend').disabled = $('#btnVisitor').disabled = false; }
  const d = visitorData();
  const html = `<div class="cf-title">${escH(d.title)}</div>
    <dl class="cf-grid"><dt>유형</dt><dd>${escH(d.type)}</dd><dt>방문자</dt><dd>${escH([d.org, d.name, d.position].filter(Boolean).join(' '))} · ${escH(d.count)}명</dd><dt>일정</dt><dd>${escH([d.date, d.date_end].filter(Boolean).join(' ~ '))} ${escH(d.time)}</dd><dt>목적</dt><dd>${escH(d.purpose)}</dd>${d.areas.length ? `<dt>구역</dt><dd>${escH(d.areas.map(a => a.area + (a.detail ? ` (${a.detail})` : '')).join(', '))}</dd>` : ''}${d.shoot.length ? `<dt>촬영/녹음</dt><dd>${escH(d.shoot.join(', '))}</dd>` : ''}${d.urgent_reason ? `<dt>긴급 사유</dt><dd>${escH(d.urgent_reason)}</dd>` : ''}</dl>`;
  const steps = (META.visitor.lines || {})[d.type] || [];
  const lineBox = `<div class="cf-line"><h4>⚠️ 결재선은 직접 지정해요 — 유형 ${escH(d.type)}</h4><div class="flow">${steps.map(escH).map(x => `<b>${x}</b>`).join('<span>→</span>')}</div>
    <p>작성 창이 뜨면 이 순서로 결재선을 지정한 뒤 [상신]을 눌러 주세요.${d.type === 'C' ? ' <b>방문 사무실 사업부서장</b>을 꼭 추가해요.' : ''}${d.type !== 'A' ? ` 결재가 끝나면 '신청한 방문'에서 신청서와 보안 준수 서약서(${escH(d.count)}부)를 인쇄해요. 신청서는 경영지원부에 내고, 서약서는 방문객 각자에게 서명을 받아 출입증을 반납할 때 내요.` : ''}</p></div>`;
  if(!(await confirmSubmit({ title: '이대로 그룹웨어에 입력할까요?', html: lineBox + html, note: '본문·수신및참조(경영지원부)까지 채워요. 결재선 지정과 [상신]은 직접.' }))) return;
  runJob('방문객 신청서 입력', '/api/job/visitor', {data: d}, () => { $('#btnNewVisitor').click(); try { localStorage.removeItem('vs_draft'); } catch(e){ /* */ } $('#vs_status').textContent = '그룹웨어 작성 창에 채웠어요. 결재선을 지정하고 [상신]을 눌러 주세요.'; });   // 보낸 내용은 비움 (남아 있으면 다음에 같은 방문이 또 신청됨)
}
$('#btnVsSend').onclick = $('#btnVisitor').onclick = vsSend;

/* ---------- 작업 패널 ---------- */
let jobTimer = null, jobSince = 0;
async function runJob(title, path, body, onDone, opt = {}){
  // skipped: 다른 작업 중이라 뒤에서 하는 확인은 건너뜀 (사람이 누른 거면 알림). 시작 못 했으면 opt.onEnd 도 불러 기다리던 쪽이 멈추지 않게
  let r;
  try { r = await rpc(path, {...body, title}); if(r && r.skipped){ if(opt.userAction) alertErr('다른 작업이 진행 중이에요. 끝난 뒤 다시 눌러 주세요.'); if(opt.onSkip) opt.onSkip(); if(opt.onEnd) opt.onEnd(); return; } } catch(e){ alertErr(e.message); if(opt.onEnd) opt.onEnd(); return; }
  watchJob(title, onDone, {...opt, id: r && r.id});
}
/** 진행 중인 작업 화면에 붙기 (새 작업 시작, 또는 새로고침 후 이어보기) */
let watchedJobId = 0;   // 지금 보고 있는 작업 번호 (답·상태가 다른 작업 것과 섞이지 않게)
let watchEnd = null;    // 지금 감시의 onEnd — 새 작업이 감시를 넘겨받으면 앞 감시를 끝난 것으로 알림 (기다리던 쪽이 멈추지 않게)
function watchJob(title, onDone, {quiet = false, onEnd = null, id = 0} = {}){   // onEnd: 성공·실패·취소 상관없이 끝나면
  $('#jobTitle').textContent = title; $('#jobLog').textContent = ''; jobSince = 0; $('#jobShow').classList.add('hidden');
  if(quiet){ $('#gwRefreshIcon').classList.add('on'); $('#btnGwList').disabled = true; }
  if(!quiet) $('#jobPanel').style.display = 'block';   // quiet: 물어볼 게 있거나 실패할 때만 창을 띄움
  const dimQuiet = quiet && !gwMap;   // 조용한 갱신은 보여줄 게 없을 때만 딤
  if(!quiet || dimQuiet){ $('#dim').classList.add('on'); $('#dimStep').textContent = quiet ? '잠시만 기다려 주세요' : ''; }
  $('#jobCancel').classList.remove('hidden'); $('#jobSpin').classList.add('on'); $$('main .btn.primary').forEach(b => b.disabled = true);
  clearInterval(jobTimer); watchedJobId = id;
  if(watchEnd){ const f = watchEnd; watchEnd = null; f(); }
  watchEnd = onEnd;
  const myTimer = jobTimer = setInterval(async () => {
    const s = await rpc('/api/job', {since: jobSince});
    if(jobTimer !== myTimer) return;   // 그사이 새 작업을 보기 시작함 — 늦게 온 응답이 새 감시를 끊지 않게
    if(!watchedJobId && s.id) watchedJobId = s.id;
    if(s.id && s.id !== watchedJobId) return;   // 다른 작업의 상태
    if(s.logs && s.logs.length){ $('#jobLog').textContent += s.logs.join('\n') + '\n'; $('#jobLog').scrollTop = 1e9; jobSince = s.next; if(!quiet) $('#dimStep').textContent = s.logs[s.logs.length - 1].replace(/^[⚠✔—]\s*/, ''); }
    const q = s.question;
    // 도는 중: [👀 작업 보기] = 보기 전용 창 (누를 수 없음, 사람을 부르면 풀림). 질문·실패: 손볼 수 있는 창
    const watch = !q && s.state === 'running' && !quiet;
    $('#jobShow').textContent = watch ? (s.shown ? '작업 보기 닫기' : '👀 작업 보기') : '작업 중인 창 열기';
    $('#jobShow').dataset.hide = watch && s.shown ? '1' : '';
    $('#jobShow').classList.toggle('hidden', !(q || s.state === 'error' || watch));
    const what = {apply: '와니가 작성 중', report: '와니가 작성 중', fare: '와니가 교통비 조회 중', 'trip-delete': '와니가 삭제 중', 'gw-delete': '와니가 삭제 중', 'gw-list': '그룹웨어 로그인·품의 상태를 확인 중이에요', 'gw-profile': '그룹웨어에서 내 정보를 불러오는 중이에요', 'report-load': '그룹웨어에서 보고서를 불러오는 중이에요', 'po-read': '와니가 발주서 읽는 중', 'url-read': '와니가 제품 페이지 읽는 중', purchase: '와니가 작성 중', 'purchase-list': '구매의뢰 목록을 읽는 중이에요', visitor: '와니가 작성 중', 'visitor-list': '방문 신청 목록을 읽는 중이에요', settle: '와니가 지출 결의서 채우는 중', 'settle-approvals': '품의 목록을 불러오는 중이에요', pui: '와니가 지출 품의 올리는 중', 'pui-draft': '비슷한 이전 품의를 찾아 칸을 채우는 중이에요', 'pui-items': '예산과목 목록을 불러오는 중이에요', 'refund-check': '정산 환원을 확인하는 중이에요', receipts: '와니가 영수증 읽는 중', login: '그룹웨어 로그인 상태를 확인 중이에요'}[s.kind] || '와니가 처리 중';
    $('#dimWhat').textContent = what; $('.wani .pen').textContent = /삭제/.test(what) ? '🧹' : /조회|확인/.test(what) ? '🔍' : '✍️';
    const textQ = q && (q.type === 'text' || q.type === 'choice');
    $('#jobAsk').style.display = q && !textQ ? 'block' : 'none';
    if(textQ && !$('#askModal').classList.contains('on')) openAsk(q, s);
    if(!textQ) $('#askModal').classList.remove('on');
    $('#jobSpin').classList.toggle('on', !q && s.state === 'running');   // 사람 입력 기다릴 땐 멈춤
    if(!quiet || dimQuiet) $('#dim').classList.toggle('on', !q && s.state === 'running');   // 사람 입력 기다릴 땐 딤 해제 (화면 손봐야 하니)
    if(q || s.state==='error') $('#jobPanel').style.display = 'block';
    if(q){
      $('#jobQ').textContent = q.text;
      $('#jobInput').classList.toggle('hidden', q.type!=='int');
      $('#jobNo').classList.toggle('hidden', q.type!=='confirm');
      $('#jobYes').textContent = q.type==='confirm' ? '예' : q.type==='int' ? '입력' : '계속';
    }
    if(s.state==='done' || s.state==='error' || s.state==='cancelled' || s.state==='none'){
      clearInterval(jobTimer); jobTimer = null; $$('main .btn.primary').forEach(b => b.disabled = false); $('#btnGwList').disabled = false; $('#gwRefreshIcon').classList.remove('on'); $('#jobCancel').classList.add('hidden'); $('#jobSpin').classList.remove('on'); $('#dim').classList.remove('on'); $('#jobAsk').style.display='none';
      if(s.state==='error') $('#jobLog').textContent += '\n✖ ' + s.error + '\n';
      if(s.state==='cancelled') $('#jobLog').textContent += '\n— 취소했어요.\n';
      Promise.resolve(s.state==='done' && onDone ? onDone(s.result) : null).catch(e => alertErr(e.message)).finally(() => { if(onEnd && watchEnd === onEnd){ watchEnd = null; onEnd(); } });   // onDone(비동기일 수 있음)이 끝난 뒤 onEnd (한 번만)
      // 읽기만 하는 작업(영수증·발주서·페이지·교통비)은 끝나면 작업 창을 접는다 — 남아 있으면 오른쪽 [제출 준비]·입력 버튼을 가렸음
      if(s.state==='done' && ['receipts', 'po-read', 'url-read', 'fare', 'report-load'].includes(s.kind)) setTimeout(() => { if(!jobTimer) $('#jobPanel').style.display = 'none'; }, 1500);
    }
  }, 700);
}
async function answer(v){ $('#jobAsk').style.display='none'; await rpc('/api/job/answer', {value: v, id: watchedJobId}); }
$('#jobYes').onclick = () => {
  if(!$('#jobInput').classList.contains('hidden')){ const raw = $('#jobInput').value.normalize('NFKC'); if(!/^\s*\d[\d,]*\s*원?\s*$/.test(raw)){ $('#jobInput').classList.add('need'); return; } $('#jobInput').classList.remove('need'); const n = num(raw);   /* 숫자만 ('3만'이 3원이 됐음) */ $('#jobInput').value=''; return answer(n); }   // '0원'·' 0' 도 0 으로 답함
  answer(true);
};
$('#jobNo').onclick = () => answer(false);
$('#jobInput').addEventListener('keydown', e => { if(e.key === 'Enter' && !e.isComposing){ e.preventDefault(); $('#jobYes').click(); } });
function openAsk(q, job){
  const choice = q.type === 'choice', fare = !job || job.kind === 'fare' || /네이버 지도/.test(q.text || '');   // 신청 작업 안의 교통비 조회 질문도 지도 질문
  // 제목에 어떤 작업이 묻는지 같이 (갑자기 떠서 왜 묻는지 몰랐음). 거래처 고르기처럼 지도가 아닌 질문엔 '어디로 가나요?' 를 쓰지 않음
  $('#askTitle').textContent = (fare ? '📍 ' : '') + (job && job.title ? `${job.title} — ` : '') + (!fare ? '골라 주세요' : choice ? '어디로 가나요?' : '출장지를 다시 알려 주세요');
  $('#askQ').textContent = q.text; $('#askInput').classList.toggle('hidden', choice); $('#askChoices').classList.toggle('hidden', !choice); $('#askGo').classList.toggle('hidden', choice);
  $('#askSkip').textContent = !fare ? '작업 취소' : choice ? '다른 이름으로 다시 찾기' : '금액 직접 입력'; $('#askSkip').dataset.cancel = fare ? '' : '1';   // 지도 아닌 고르기는 '다시 찾기'가 없음 — 누르면 작업이 오류로 끝났고 창을 닫을 길도 없었음
  if(choice){ $('#askChoices').innerHTML = ''; (q.def || []).forEach((label, i) => { const b = document.createElement('button'); b.type = 'button'; const [name, addr] = String(label).split(' — '); b.textContent = name; if(addr){ const sm = document.createElement('small'); sm.textContent = addr; b.appendChild(sm); } b.onclick = () => askDone(i); $('#askChoices').appendChild(b); }); }
  else { $('#askInput').value = q.def || ''; }
  $('#askModal').classList.add('on'); if(!choice){ $('#askInput').focus(); $('#askInput').select(); }
}
const askDone = v => { $('#askModal').classList.remove('on'); answer(v); };
$('#askGo').onclick = () => { const v = $('#askInput').value.trim(); if(v) askDone(v); else $('#askInput').focus(); };
$('#askSkip').onclick = () => { if($('#askSkip').dataset.cancel){ $('#askModal').classList.remove('on'); rpc('/api/job/cancel'); } else askDone(''); };
attachAc($('#askInput'), $('#askAc'), { onPick: pl => { $('#askInput').value = pl.name; askDone(pl.name); } });
$('#askInput').addEventListener('keydown', e => { if(e.key === 'Enter' && !e.isComposing && !e.defaultPrevented) $('#askGo').click(); });
$('#jobClose').onclick = async () => {   // 닫기 = 진행 중이던 작업 취소(그룹웨어 품의도 삭제) → 진행 중이면 한 번 물어봄 (패널 치우려다 작업이 날아갔음)
  const cur = await rpc('/api/job').catch(() => null);
  const busy = cur && (cur.state === 'running' || cur.state === 'waiting');
  if(busy && !confirm('진행 중인 작업을 취소할까요?\n만들던 그룹웨어 품의도 지워요. (작업을 계속하려면 [취소])')) return;   // 패널만 치우면 딤이 다시 덮어 아무것도 못 눌렀음
  rpc('/api/job/cancel'); $('#jobPanel').style.display = 'none'; $('#dim').classList.remove('on'); };
$('#jobCancel').onclick = () => rpc('/api/job/cancel');
$('#jobShow').onclick = () => rpc($('#jobShow').dataset.hide ? '/api/gw/hide' : '/api/gw/show');
function alertErr(m){ $('#jobPanel').style.display='block'; $('#jobTitle').textContent='오류'; $('#jobLog').textContent = m; $('#jobAsk').style.display='none'; }

/* ---------- 그룹웨어 로그인 ---------- */
let gwChecked = 0;
// 로그인되면 한 번: 이름·예산 부서가 비었으면 그룹웨어에서 불러오고, 자차를 아직 안 물어봤으면 물어본다
let firstLoginDone = false;
async function whenJobIdle(){ for(;;){ const s = await rpc('/api/job', {since: 1e9}).catch(() => ({state: 'none'})); if(!jobTimer && !['running', 'waiting'].includes(s.state)) return; await new Promise(r => setTimeout(r, 800)); } }
async function afterLogin(){
  if(firstLoginDone) return; firstLoginDone = true;
  await whenJobIdle();
  META = await rpc('/api/meta');   // 로그인 창에서 다른 계정으로 들어왔을 수 있으니 새로
  const c = META.config, who = c.lastLoginId || c.gwId, other = !!(who && c.profileOf && who.toLowerCase() !== String(c.profileOf).toLowerCase());   // 내 정보가 다른 계정 것
  if(!c.name || !c.budgetDept || other){ await new Promise(done => runJob('내 정보 불러오기', '/api/job/gw-profile', {force: other}, async () => { META = await rpc('/api/meta'); renderSettings(); }, {quiet: true, onEnd: done})); }   // 실패·건너뜀이어도 다음 단계로
  if(META.config.hasCar == null) askCar();
}
function askCar(){
  $('#carPick').classList.add('hidden'); $('#carYes').textContent = '있어요'; $('#carNo').textContent = '없어요';
  $('#car_fuel').value = META.config.carFuel || 'gasoline'; $('#car_type').value = META.config.carType || '1';
  $('#carModal').classList.add('on');
}
const saveCar = async patch => { $('#carModal').classList.remove('on'); await rpc('/api/config', patch); META = await rpc('/api/meta'); renderSettings(); applyCarRule(); };
$('#carNo').onclick = () => saveCar({hasCar: false});
$('#carYes').onclick = () => {
  if($('#carPick').classList.contains('hidden')){ $('#carPick').classList.remove('hidden'); $('#carYes').textContent = '저장'; $('#carNo').textContent = '자차 없어요'; return; }   // 있어요 → 연료·차종 고르기
  saveCar({hasCar: true, carFuel: $('#car_fuel').value, carType: $('#car_type').value});
};
function setGwPill(st){
  const p = $('#gwPill'); p.classList.toggle('ok', st === 'ok'); p.classList.toggle('bad', st === 'bad');
  // 설정 › 그룹웨어 계정 버튼: 로그인돼 있으면 [로그아웃]만, 아니면 로그인 버튼들 (확인 중엔 그대로)
  if(st === 'ok' || st === 'bad'){ const on = st === 'ok';
    ['#btnGwLogin', '#btnLogin'].forEach(id => $(id).classList.toggle('hidden', on)); $('#btnGwLogout').classList.toggle('hidden', !on); }
  if(st === 'ok') afterLogin();
  p.querySelector('span').textContent = st === 'ok' ? '그룹웨어 로그인됨' : st === 'bad' ? '그룹웨어 로그인 필요' : '그룹웨어 확인 중';
}
function showGwSaved(){ $('#s_gw').textContent = META.config.gwSaved ? `저장된 계정: ${META.config.gwId} (자동 로그인)` : '저장된 계정 없음'; $('#btnGwForget').classList.toggle('hidden', !META.config.gwSaved); }
function openLogin(msg){
  $('#lg_err').textContent = msg || ''; $('#lg_id').value = $('#lg_id').value || META.config.gwId || '';
  $('#loginModal').classList.add('on'); ($('#lg_id').value ? $('#lg_pw') : $('#lg_id')).focus();
}
const closeLogin = () => { $('#loginModal').classList.remove('on'); $('#lg_pw').value = ''; };
async function checkGw(openIfNeeded = true){
  setGwPill('');
  // 확인하는 동안 딤 (작업 중이 아닐 때만 — 작업 딤은 폴링이 관리)
  const dimMine = !$('#dim').classList.contains('on'); if(dimMine){ $('#dimWhat').textContent = '그룹웨어 로그인 상태를 확인 중이에요'; $('#dimStep').textContent = '잠시만 기다려 주세요'; $('.wani .pen').textContent = '🔍'; $('#dim').classList.add('on'); }
  const st = await rpc('/api/gw/status').catch(e => ({ loggedIn: false, error: e.message }));
  if(dimMine) $('#dim').classList.remove('on');
  gwChecked = Date.now();
  setGwPill(st.loggedIn ? 'ok' : 'bad');
  if(st.loggedIn && (!META.config.name || !META.config.budgetDept || !(META.config.budgetDepts || []).length)) setTimeout(() => loadProfile(false), 300);   // 처음 깐 PC: 그룹웨어에서 채우기
  if(!st.loggedIn && openIfNeeded) openLogin(st.failed ? '저장된 계정으로 로그인하지 못했어요. 비밀번호가 바뀌었다면 다시 입력해 주세요.' : '');
  return st;
}
$('#gwPill').onclick = () => $('#gwPill').classList.contains('ok') ? checkGw() : openLogin();
$('#btnGwOpen').onclick = () => rpc('/api/gw/open');   // 어느 화면에서든 그룹웨어 창 띄우기
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  $('#lg_ok').disabled = true; $('#lg_ok').textContent = '로그인 중…'; $('#lg_err').textContent = '';
  try {
    const r = await rpc('/api/gw/login', { id: $('#lg_id').value, pw: $('#lg_pw').value, save: $('#lg_save').checked });
    if(r.loggedIn){ closeLogin(); firstLoginDone = false; setGwPill('ok');   /* 다른 계정일 수 있어 내 정보 확인을 다시 (전 사람 이름·부서로 문서가 채워졌음) */ META = await rpc('/api/meta'); showGwSaved(); if(r.note) alertErr(r.note); if(!$('#tab-trips').classList.contains('hidden')) autoGwCheck(true); }   // 출장 보고 탭에서 로그인했으면 바로 목록 읽기 ('확인하는 중' 글만 남았음 — 2026-11-10)
    else $('#lg_err').textContent = r.error;
  } catch(err){ $('#lg_err').textContent = err.message; }
  finally { $('#lg_ok').disabled = false; $('#lg_ok').textContent = '로그인'; }
};
$('#lg_close').onclick = closeLogin;
$('#lg_manual').onclick = () => { closeLogin(); runJob('로그인 확인', '/api/job/login', {}, () => checkGw(false)); };
$('#btnGwLogin').onclick = () => openLogin();
$('#btnGwLogout').onclick = async () => {
  if(!confirm('그룹웨어에서 로그아웃할까요?\n\n로그인 정보와 저장된 비밀번호, 내 정보(이름·예산 부서)가 지워져요. 다시 로그인하면 그룹웨어에서 새로 받아와요.')) return;
  try { await rpc('/api/gw/logout'); } catch(e){ alertErr(e.message); return; }
  try { localStorage.removeItem('gw_rows'); } catch(e){ /* */ }
  gwMap = null; gwAll = []; META = await rpc('/api/meta'); renderSettings(); setGwPill('bad'); showGwSaved();
  firstLoginDone = false;   // 다시 로그인하면 그 계정 정보를 새로 불러오고 자차도 다시 물어봄
  $('#s_msg').textContent = '로그아웃했어요';
  openLogin('로그아웃했어요. 다시 로그인해 주세요.');
};
$('#btnGwForget').onclick = async () => { await rpc('/api/gw/forget'); META = await rpc('/api/meta'); showGwSaved(); };
window.addEventListener('focus', () => { if(Date.now() - gwChecked > 20 * 60 * 1000 && !$('#loginModal').classList.contains('on')) checkGw(); });
// 앱으로 돌아오면 보고 있는 목록을 다시 읽음 (react-query refetchOnWindowFocus 처럼). 그룹웨어에서 결재가 바뀌었을 수 있어서
// ponytail: 30초 안 재포커스는 건너뜀 — 그룹웨어 조회가 몇 초씩 걸려 창 오갈 때마다 돌면 작업 줄이 막힘
let focusAt = 0;
window.addEventListener('focus', async () => {
  if(Date.now() - focusAt < 30 * 1000 || !$('#gwPill').classList.contains('ok') || $('[id$="Modal"].on')) return;   // 확인·로그인 창이 떠 있으면 그대로
  const cur = await rpc('/api/job').catch(() => null);
  if(cur && (cur.state === 'running' || cur.state === 'waiting')) return;   // 사람이 시킨 작업 중이면 안 끼어듦
  const shown = sel => { const el = $(sel); return !!el && el.offsetParent !== null; };
  focusAt = Date.now();
  if(shown('#tripList')) autoGwCheck(true);
  else if(shown('#stList')) loadStList();
  else if(shown('#puHistory')) loadPurchaseList();
  else if(shown('#vsHistory')) loadVisitorList();
});

/* ---------- 시작 ---------- */
(async () => {
  META = await rpc('/api/meta');
  const c = META.config; $('#ver').textContent = 'v' + META.version;
  renderSettings();
  lastOrigin = ''; syncApplyDefaults(); applyCarRule();
  // 업데이트: 켤 때·창에 다시 들어올 때 최신 버전 확인 → 있으면 물어보고 → [업데이트]면 받아서 설치·재시작
  let updLater = '', updTimer = null;
  const askUpdate = async (force) => {
    const u = await rpc('/api/update/check', {force}).catch(() => null);
    if(!u || u.status !== 'available' || updLater === u.version || $('#updModal').classList.contains('on')) return;
    $('#updMsg').textContent = `v${u.version}이 나왔어요 (지금 v${u.current}). 지금 업데이트할까요? 받는 동안 기다리면 앱이 다시 켜져요.`;
    $('#updNotes').textContent = u.notes || ''; $('#updNotes').classList.toggle('hidden', !u.notes);
    $('#updErr').textContent = ''; $('#updProg').style.display = 'none'; $('#updGo').disabled = false; $('#updLater').disabled = false;
    $('#updModal').classList.add('on');
  };
  $('#updLater').onclick = async () => { const u = await rpc('/api/update').catch(() => ({})); updLater = u.version || ''; $('#updModal').classList.remove('on'); };   // 이번에 켜 있는 동안은 같은 버전을 다시 묻지 않음
  $('#updGo').onclick = async () => {
    $('#updGo').disabled = true; $('#updLater').disabled = true; $('#updErr').textContent = '';
    const r = await rpc('/api/update/install').catch(e => ({error: e.message}));
    if(r.error){ $('#updErr').textContent = r.error; $('#updGo').disabled = false; $('#updLater').disabled = false; return; }
    if(!r.started){ $('#updModal').classList.remove('on'); return; }   // 자동 설치가 안 되는 환경: 다운로드 페이지가 열림
    $('#updProg').style.display = 'block';
    clearInterval(updTimer);
    updTimer = setInterval(async () => {
      const u = await rpc('/api/update').catch(() => null); if(!u) return;
      $('#updProg i').style.width = (u.percent || 0) + '%';
      $('#updMsg').textContent = u.status === 'downloading' ? `v${u.version} 받는 중… ${u.percent || 0}%` : u.status === 'installing' ? (u.platform === 'linux' ? '설치하고 다시 켜는 중이에요… (관리자 암호 창이 뜨면 입력해 주세요)' : '설치하고 다시 켜는 중이에요…') : $('#updMsg').textContent;
      if(u.status === 'error'){ clearInterval(updTimer); $('#updErr').textContent = `업데이트 실패: ${u.error}`; $('#updGo').disabled = false; $('#updLater').disabled = false; }
    }, 500);
  };
  setTimeout(() => askUpdate(true), 3000);
  window.addEventListener('focus', () => askUpdate(false));   // 다시 들어올 때 (메인 쪽에서 10분에 한 번만 실제 조회)
  const cur = await rpc('/api/job').catch(() => null);          // 새로고침 전 작업이 남아 있으면 이어서 보여주기
  if(cur && (cur.state === 'running' || cur.state === 'waiting')) watchJob(cur.title || '진행 중인 작업', cur.kind === 'fare' ? r => setFare(r) : (cur.kind === 'apply' || cur.kind === 'report') ? () => loadTrips() : null);
  $('#q_memo').focus();
  showGwSaved(); checkGw();
  if(!META.configured || !c.name){ $('nav button[data-tab="settings"]').click(); $('#s_msg').textContent = '처음이면 그룹웨어에 로그인해 주세요. 이름·예산 부서는 자동으로 채워져요. 기본 출발지가 다르면 고쳐서 저장하세요.'; }
})();
