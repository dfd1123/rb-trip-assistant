'use strict';
// 전자결재 팝업 본문(dzEditor iframe) 채우기.
// 라벨 셀 텍스트로 값 셀을 찾고, 체크박스는 바로 뒤 글자로 찾는다. 체크 상태는 checked 속성까지 넣는다.
// 실제 '출장신청 및 출장경비 사전품의' 양식 HTML(test/fixtures)로 검증됨.

// 페이지(iframe) 안에서 실행되는 함수. 문자열로 보내기 위해 toString() 사용.
const fillForm = (payload) => {
  const norm = s => (s || '').replace(/[\s\u200b\u00a0]/g, '');
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const bare = s => norm(s).replace(/[□■☐☑☒]/g, '');   // 라벨 비교는 글자 체크(□/■) 빼고
  const doc = document;
  const cells = () => Array.from(doc.querySelectorAll('td,th'));
  const result = { filled: [], missing: [] };

  const findLabel = (labels, nth = 1) => {   // nth: 같은 라벨이 여러 줄이면 n번째 (예: 출입 구역 '7층' 두 줄)
    for (const label of [].concat(labels)) {
      const hit = cells().filter(td => bare(td.textContent) === bare(label))[nth - 1];
      if (hit) return hit;
    }
    return null;
  };

  // 라벨 오른쪽 셀, 없으면(세로 배치) 아래 행의 첫 셀
  const valueCell = (labelTd) => {
    let sib = labelTd.nextElementSibling;
    while (sib && !/^(TD|TH)$/.test(sib.tagName)) sib = sib.nextElementSibling;
    if (sib) return sib;
    const tr = labelTd.parentElement;
    const next = tr && tr.nextElementSibling;
    return next ? next.querySelector('td,th') : null;
  };

  const setText = (td, text) => {
    const lines = String(text ?? '').split(/\r?\n/);
    let p = td.querySelector('p');
    if (!p) { p = doc.createElement('p'); td.appendChild(p); }
    const span = p.querySelector('span');
    // 안내 문구 스타일(빨간 기울임 "정부과제의 경우 과제명 기입 필수")은 물려받지 않는다
    const style = ((span && span.getAttribute('style')) || 'font-size:10pt;').replace(/color:[^;]*;?|font-style:[^;]*;?/g, '') || 'font-size:10pt;';
    p.innerHTML = `<span style="${style}">${lines.map(esc).join('<br />') || '<br />'}</span>`;
    Array.from(td.querySelectorAll('p')).slice(1).forEach(x => x.remove());
  };

  // 체크박스 i 뒤에 오는 글자(다음 체크박스 전까지)
  const optionTexts = (td) => {
    const inputs = Array.from(td.querySelectorAll('input[type=checkbox]'));
    const walker = doc.createTreeWalker(td, NodeFilter.SHOW_ALL);
    const seg = inputs.map(() => '');
    let cur = -1, n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 1 && n.tagName === 'INPUT' && n.type === 'checkbox') cur = inputs.indexOf(n);
      else if (n.nodeType === 3 && cur >= 0) seg[cur] += n.textContent;
    }
    return inputs.map((el, i) => ({ el, text: norm(seg[i]) }));
  };

  const check = (td, options) => {
    const want = [].concat(options).map(norm);
    const found = [];
    for (const { el, text } of optionTexts(td)) {
      const on = want.some(w => text.startsWith(w));
      el.checked = on;
      if (on) { el.setAttribute('checked', 'checked'); found.push(text); }
      else el.removeAttribute('checked');
    }
    return found;
  };

  // 글자로 된 체크 (□/■): [{ text: 뒤 글자, set(on) }]
  const glyphOptions = (td) => {
    const w = doc.createTreeWalker(td, NodeFilter.SHOW_TEXT), out = [];
    let n;
    while ((n = w.nextNode())) for (let i = 0; i < n.textContent.length; i++) {
      const c = n.textContent[i], node = n, at = i;
      if (/[□■☐☑☒]/.test(c)) out.push({ text: '', set: on => { const t = node.textContent; node.textContent = t.slice(0, at) + (/[□■]/.test(c) ? (on ? '■' : '□') : (on ? '☑' : '☐')) + t.slice(at + 1); } });
      else if (out.length) out[out.length - 1].text += c;
    }
    return out.map(o => ({ ...o, text: norm(o.text) }));
  };
  const boxOptions = td => optionTexts(td).map(({ el, text }) => ({ text, set: on => { el.checked = on; if (on) el.setAttribute('checked', 'checked'); else el.removeAttribute('checked'); } }));

  // 빈칸 채우기: 칸 안 첫 '(   )'(공백만 든 괄호) 또는 '____' 를 글자로. 괄호는 남김
  const fillBlank = (td, text) => {
    const w = doc.createTreeWalker(td, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (/\(\s*\)/.test(n.textContent)) { n.textContent = n.textContent.replace(/\(\s*\)/, () => `(${text})`); return true; }
      if (/_{3,}/.test(n.textContent)) { n.textContent = n.textContent.replace(/_{3,}/, () => text); return true; }
    }
    return false;
  };

  // 표가 아닌 문단 칸 (품의서입력(복수)지출: "<p>1. 품의목적</p><p>   - </p>"): 제목 문단 바로 다음 '- ' 문단에 글을 넣는다. 줄마다 '- '
  for (const s of payload.paras || []) {
    const ps = Array.from(doc.querySelectorAll('p'));
    const head = ps.find(p => norm(p.textContent) === norm(s.heading));
    if (!head) { result.missing.push(s.heading); continue; }
    let slot = head.nextElementSibling;
    if (!slot || slot.tagName !== 'P' || !/^-?$/.test(norm(slot.textContent))) { slot = doc.createElement('p'); head.after(slot); }   // 자리 문단이 없거나 이미 글이 있으면 새 문단
    const lines = String(s.text ?? '').split(/\r?\n/).map(l => l.trim().replace(/^[-•·]\s+/, '')).filter(Boolean);   // 사람이 쓴 '- ' 는 떼고 붙임 ('- - A' 가 됐음)
    slot.innerHTML = lines.map(l => `&nbsp;&nbsp;&nbsp;- ${esc(l)}`).join('<br />') || '&nbsp;&nbsp;&nbsp;- ';
    result.filled.push(s.heading);
  }

  for (const f of payload.fields || []) {
    const name = [].concat(f.label || f.option || f.name)[0];
    if (f.pick) {   // 여럿 중 하나 고르기 — 칸이 나뉘어 있어도(긴급도 두 줄), 체크가 □/■ 글자여도 됨. 고른 것만 켜고 나머지는 끔
      const want = norm(f.pick), all = f.options.map(norm);
      let hit = false;
      for (const td of cells().filter(c => !c.querySelector('td,th'))) for (const o of [...boxOptions(td), ...glyphOptions(td)]) {
        if (!all.some(x => o.text.startsWith(x))) continue;
        const on = o.text.startsWith(want); o.set(on); if (on) hit = true;
      }
      (hit ? result.filled : result.missing).push(hit ? f.name : `${f.name}:${f.pick}`);
      continue;
    }
    if (!f.label && f.option) {   // 라벨 칸 없는 체크박스 줄 (예: 촬영/녹음 '☐해당없음 ☐사진 촬영 필요 …'): 체크박스 뒤 글자로 그 칸을 찾아 그것만 체크
      const want = norm(f.option);
      const hit = cells().map(td => ({ td, opt: optionTexts(td).find(o => o.text.startsWith(want)) })).find(x => x.opt);
      if (!hit) { result.missing.push(name); continue; }
      hit.opt.el.checked = true; hit.opt.el.setAttribute('checked', 'checked');
      if (f.blank && !fillBlank(hit.td, f.blank)) result.missing.push(`${name}:빈칸`);
      result.filled.push(name);
      continue;
    }
    const label = findLabel(f.label, f.nth);
    const td = label && valueCell(label);
    if (!td) { result.missing.push(name); continue; }
    if (f.checkAll) { optionTexts(td).forEach(({ el }) => { el.checked = true; el.setAttribute('checked', 'checked'); }); result.filled.push(name); }
    if (f.blank !== undefined && f.blank !== '' && !fillBlank(td, f.blank)) result.missing.push(`${name}:빈칸`);
    if (f.check) {
      const found = check(td, f.check);
      if (found.length < [].concat(f.check).length) result.missing.push(`${[].concat(f.label)[0]}:${f.check}`);
      else result.filled.push([].concat(f.label)[0]);
    }
    if (f.replace) {
      const w = doc.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      let n, done = false;
      while ((n = w.nextNode())) {
        if (n.textContent.includes(f.replace[0])) { n.textContent = n.textContent.replace(f.replace[0], () => f.replace[1]); done = true; }   // 바꿀 글자는 함수로: 넣는 글자의 '$&'·'$$' 를 특수 기호로 해석하지 않게
      }
      if (!done) result.missing.push(`${[].concat(f.label)[0]}:${f.replace[0]}`);
    }
    if (f.text !== undefined) { setText(td, f.text); result.filled.push([].concat(f.label)[0]); }
    if (f.html !== undefined) { td.innerHTML = f.html; result.filled.push([].concat(f.label)[0]); }   // 링크·이미지가 든 칸
    if (f.checkLabel) {   // 체크박스가 라벨 칸 안에 있는 경우 (예: "합계 금액( ☐VAT포함 ☐VAT미포함)")
      const found = check(label, f.checkLabel);
      if (found.length < [].concat(f.checkLabel).length) result.missing.push(`${[].concat(f.label)[0]}:${f.checkLabel}`);
    }
    if (f.input !== undefined) {   // 값 칸 안의 글자 입력칸 (예: 프로젝트명 '기타' 옆)
      const inp = td.querySelector('input[type=text]');
      if (inp) { inp.value = f.input; inp.setAttribute('value', f.input); }
      else result.missing.push(`${[].concat(f.label)[0]}:input`);
    }
  }

  if (payload.table) {
    // 헤더 행(예: 일자/장소/세부 활동...)을 찾아 아래 행부터 채운다. 모자라면 마지막 행을 복제.
    const t = payload.table;
    const head = cells().find(td => norm(td.textContent) === norm(t.header));
    if (!head) result.missing.push(`table:${t.header}`);
    else {
      const headRow = head.parentElement;
      const tbody = headRow.parentElement;
      let row = headRow.nextElementSibling;
      // 데이터 줄에 세로로 합친 칸(거래처 한 칸에 품목 여러 줄)이 있으면 풀어서 줄마다 칸 수를 머리 행과 같게 — 안 풀면 둘째 줄부터 칸이 밀림
      const width = r => Array.from(r.children).map(c => c.colSpan).join(',');
      for (let r = row; r && width(r) === width(headRow); r = r.nextElementSibling) Array.from(r.children).forEach((c, i) => {
        const span = c.rowSpan; if (span <= 1) return;
        c.rowSpan = 1;
        for (let k = 1, below = r.nextElementSibling; k < span && below; k++, below = below.nextElementSibling) { const copy = c.cloneNode(true); setText(copy, ''); below.insertBefore(copy, below.children[i] || null); }
      });
      t.rows.forEach((vals, i) => {
        // 빈 행이 모자라면: 합계 행 앞에 바로 위 행을 복제해 끼움, 합계 행이 없으면 맨 뒤에.
        // 합계 행 = 머리 행과 칸 구조(칸 수·합친 칸)가 다른 행. 실제 보고서 일정 표는 데이터 행도 '세부 활동'이 2칸 합쳐져 있어 colspan 만으론 못 가름
        const shape = r => Array.from(r.querySelectorAll('td')).map(td => td.colSpan).join(',');
        const isSum = r => r && shape(r) !== shape(headRow);
        if (!row || isSum(row)) {
          const src = row ? row.previousElementSibling : tbody.lastElementChild;
          const clone = src.cloneNode(true);
          Array.from(clone.querySelectorAll('td')).forEach(td => setText(td, ''));
          if (row) tbody.insertBefore(clone, row); else tbody.appendChild(clone);
          row = clone;
        }
        const tds = Array.from(row.querySelectorAll('td'));
        vals.forEach((v, j) => { if (tds[j]) setText(tds[j], v); });
        row = row.nextElementSibling;
      });
      result.filled.push(`table:${t.header}(${t.rows.length})`);
    }
  }

  // 에디터가 변경을 인식하도록 이벤트 발생
  const root = doc.querySelector('[contenteditable=true]') || doc.body;
  ['input', 'keyup', 'change'].forEach(ev => root.dispatchEvent(new Event(ev, { bubbles: true })));
  return result;
};

const hasLabel = (label) => {
  const norm = s => (s || '').replace(/[\s\u200b\u00a0]/g, '');
  return Array.from(document.querySelectorAll('td,th,p')).some(td => norm(td.textContent) === norm(label));   // p: 문단 제목으로 찾는 양식 (품의서입력(복수)지출 '1. 품의목적')
};

const FILL_JS = fillForm.toString();
const FIND_JS = hasLabel.toString();

function applyPayload(a) {
  const t = a.transport;
  const overseas = a.scope === '해외';
  const fields = [
    ...(overseas ? [{ label: '해외', check: [a.overseas.grade] }] : [{ label: '국내', text: a.destination }]),   // 해외: 가·나 등급 체크 (국가·도시는 출장목적에)
    { label: '출장일', text: a.period },
    { label: '구분', check: [a.category] },
    ...(overseas ? [] : [{ label: '교통편', check: t.check }]),
    { label: '동행자', text: a.companions.join(', ') },
    { label: '동행목적', text: a.companions.length ? a.companion_purpose : '' },   // 동행자를 지웠으면 남은 목적도 안 씀
    { label: ['출장목적(상세기입)', '출장목적'], text: overseas && a.destination && !a.purpose.includes(a.destination) ? `출장지: ${a.destination}\n${a.purpose}` : a.purpose },   // 해외는 출장지 칸이 없어 목적에 (안 쓰면 문서 어디에도 없었음)
  ];
  if (a.category === '연구과제' && a.project) fields.push({ label: '구분', replace: ['과제명', a.project] });
  if (t.mode === 'corporate' && t.corporate_car) fields.push({ label: '법인차량이용시', check: [t.corporate_car] });
  return { fields };
}

/** 지출 품의 본문 (실제 양식 구조: test/fixtures/pui_multi_body.html). 3·4번 표(dbTable1·2)는 그룹웨어가 품의 그리드로 채운다.
 *  지출 세부내역을 비우면 예산 줄로 만든다 */
function puiPayload(p) {
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  const fx = p.fx ? [`환율: USD ${Number(p.fx.rate).toLocaleString('ko-KR')}원 (${p.fx.date} 수출입은행 매매기준율, 조회 결과 첨부)`] : [];
  const line = l => `${(l.label || l.code).split('_').pop()} ${won(l.amount)}원 (${l.memo}${l.usd !== '' && l.usd != null ? `, $${Number(l.usd).toFixed(2)}` : ''}${l.capped ? `, 지원 한도로 ${won(l.capped)}원에서 깎음` : ''})`;
  const detail = [p.detail || p.lines.map(line).join('\n'), ...fx].filter(Boolean).join('\n');   // 환율 줄은 직접 쓴 세부내역에도 붙임
  return { fields: [], paras: [{ heading: '1. 품의목적', text: p.purpose }, { heading: '2. 지출 세부내역', text: detail }] };
}

function reportPayload(r) {
  const fields = [
    { label: '성명', text: r.name },
    { label: '동행자', text: r.companions.join(', ') },
    { label: '출장구분', check: [r.category] },
    { label: '출장일시', text: r.period },
    { label: '출장지', text: r.destination },
    { label: '출장시방문기관', text: r.visit_org },
    { label: '출장목적', text: r.purpose },
    { label: '출장시담당업무및보고사항', text: r.report },
  ];
  fields.push({ label: '과제구분', text: r.project || '' });   // 비어도 써야 양식 안내 글(빨간 '과제명 기입 필수')이 지워짐
  const payload = { fields };
  if (r.schedule.length) payload.table = { header: '일자', rows: r.schedule.map(s => [s.date, s.place, s.detail]) };
  return payload;
}

/** 구매의뢰서 본문 (실제 양식 HTML: test/fixtures/purchase_body.html) */
function purchasePayload(p, { shotDataUrl = '' } = {}) {
  const { moneyText } = require('./rules'), cur = p.currency || 'KRW', krw = cur === 'KRW';
  const won = n => moneyText(n, cur), unit = n => moneyText(n, cur, { unit: true });   // 원화 "4,380" · 외화 "USD 4,380.00" (원으로 바꾸지 않고 단위 표현)
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const dues = [...new Set(p.items.map(i => i.due).filter(Boolean))];
  // 제품 페이지로 올리는 경우: 사유 칸에 링크 + 페이지 캡처 + 글 (캡처 파일은 첨부로도)
  const reasonField = p.link
    ? { label: '구매 상세 사유', html: `<p><span style="font-size:10pt;"><a href="${esc(p.link.url)}" target="_blank">${esc(p.link.title || p.link.url)}</a></span></p>${shotDataUrl ? `<p style="margin:6px 0;"><img src="${shotDataUrl}" style="max-width:100%;display:block;" alt="제품 페이지" /></p><p><br /></p>` : ''}<p style="margin-top:8px;"><span style="font-size:10pt;">${esc(p.reason).replace(/\r?\n/g, '<br />')}</span></p>` }
    : { label: '구매 상세 사유', text: p.reason };
  if (p.form === 'project') return {   // 구매의뢰서(과제): 구매목적·프로젝트명·대체 가능 여부 칸이 없고, 부가세가 줄마다 (test/fixtures/purchase_project_body.html)
    fields: [
      { name: '부가세 여부', options: ['VAT포함', 'VAT미포함'], pick: p.vat_included ? 'VAT포함' : 'VAT미포함' },
      { label: ['합계', '합계금액'], text: won(p.total) },   // 숫자만 ('원' 안 붙임). 외화는 단위 표현
      reasonField,
      { name: '긴급도', options: ['긴급', '일반'], pick: p.urgency },
      { label: '납기 요청일자', text: p.due_text },
      { label: '담당자', text: p.vendor.contact || p.vendor.name },
      { label: '연락처', text: p.vendor.phone },
      { label: '이메일', text: p.vendor.email },
    ],
    // 거래처 · 품명(규격·비고는 괄호로 — 비고 칸이 없음) · 단위 · 수량(중량) · 단가 · 공급가액 · 부가세
    table: { header: '거래처', rows: p.items.map(i => { const extra = [i.part_no, i.note].filter(x => x && !i.name.includes(x)).join(', ');
      return [p.vendor.name, extra ? `${i.name} (${extra})` : i.name, i.unit, String(i.qty), unit(i.unit_price), won(i.amount), won(i.vat)]; }) },
  };
  const fields = [
    { label: '합계금액(VAT포함VAT미포함)', text: `${won(p.total)}${krw ? '원' : ''}`, checkLabel: [p.vat_included ? 'VAT포함' : 'VAT미포함'] },
    { label: '구매목적', check: [p.purpose], ...(p.purpose === '기타' ? { replace: ['__________________', p.purpose_etc] } : {}) },
    { label: '프로젝트명', check: [p.project], ...(p.project === '기타' ? { input: p.project_etc } : {}) },
    reasonField,
    { label: '긴급도', check: [p.urgency] },
    { label: '납기 요청일자', text: dues.length <= 1 ? (dues[0] || '') : p.items.filter(i => i.due).map(i => `${i.name}: ${i.due}`).join('\n') },
    { label: '대체 가능 여부', check: [p.substitutable ? '대체 가능' : '대체 불가'] },
    { label: '담당자', text: [p.vendor.name, p.vendor.contact].filter((x, i, a) => x && a.indexOf(x) === i).join(' / ') },   // 거래처명 / 담당자명 (하나만 있으면 그것만)
    { label: '연락처', text: p.vendor.phone },
    { label: '이메일', text: p.vendor.email },
  ];
  // 구매 요청 내역: 거래처 · 품번(목록 순서 1,2,3) · 품명(규격·모델은 괄호로) · 단위 · 발주수량 · 단가 · 공급가액 · 비고(납기 요청일자)
  const table = { header: '거래처', rows: p.items.map((i, n) => [p.vendor.name, String(n + 1), i.part_no && !i.name.includes(i.part_no) ? `${i.name} (${i.part_no})` : i.name, i.unit, String(i.qty), unit(i.unit_price), won(i.amount), [i.due && `납기 ${i.due}`, i.note].filter(Boolean).join(' / ')]) };   // 비고 = 납기 요청일 + 비고
  return { fields, table };
}

/** 외부 방문객 내부 공간 출입 신청서 본문 (실제 양식 HTML: test/fixtures/visitor_body.html). 유형 A 는 구역·촬영 칸을 비워 둠 */
function visitorPayload(v) {
  const fields = [
    { label: '방문자 성명', text: v.name },
    { label: '소속(회사명)', text: v.org },
    { label: '직위', text: v.position },
    { label: '연락처', text: v.phone },
    { label: '방문 인원', text: `${v.count}명` },
    { label: '방문 차량 정보(있는 경우)', text: v.car },
    { label: '방문 일정', text: v.period },
    { label: '방문 시간', text: v.time },
    { label: '방문 목적', text: v.purpose },
    { label: '요청 부서', text: v.dept },
    { label: '담당자', text: v.host },
  ];
  // 출입 구역: 줄의 체크박스를 체크하고 '(    )' 에 세부 장소. '7층 대회의실'은 두 번째 '7층' 줄
  for (const a of v.areas) {
    const big = a.area === '7층 대회의실';
    fields.push({ label: big ? '7층' : a.area, nth: big ? 2 : 1, checkAll: true, ...(a.detail && a.area !== '1층' && !big ? { blank: a.detail } : {}) });
  }
  // 촬영/녹음: 첫 줄은 라벨 칸 없이 체크박스만 → 글자로 찾음
  for (const o of v.shoot) fields.push({ option: o, ...(o === '기타' ? { blank: v.shoot_etc } : {}) });
  if (v.shoot_purpose) fields.push({ label: '촬영/녹음 목적', blank: v.shoot_purpose });
  if (v.shoot_scope) fields.push({ label: '허용 범위', check: [v.shoot_scope] });
  if (v.urgent_reason) fields.push({ label: '긴급 방문 사유', text: v.urgent_reason });
  return { fields };
}

/** 올라간 방문객 신청서 본문(HTML) → 방문 인원, 보안 서약서 필요 여부.
 *  본문엔 유형 칸이 없음: 유형 A 는 출입 요청 구역을 비우고 B·C 는 하나 이상 체크 필수 → 'N층' 줄에 체크가 있으면 B·C (서약서 대상).
 *  양식 안내문 "(ex. 7층 (경영지원부)…" 에 미리 체크된 예시 상자가 있어서 아무 체크나 세면 안 됨 */
const readVisitorDoc = (html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const norm = s => (s || '').replace(/[\s\u200b\u00a0]/g, '');
  const lb = [...doc.querySelectorAll('td,th')].find(td => norm(td.textContent) === '방문인원');
  const m = lb && lb.nextElementSibling && /(\d+)/.exec(lb.nextElementSibling.textContent);
  return { count: m ? Number(m[1]) : 0, pledge: [...doc.querySelectorAll('tr')].some(tr => tr.cells[0] && /^\d층$/.test(norm(tr.cells[0].textContent)) && [...tr.querySelectorAll('input[type=checkbox]')].some(i => i.checked || i.hasAttribute('checked'))) };
};
const VISITOR_READ_JS = readVisitorDoc.toString();

module.exports = { FILL_JS, FIND_JS, VISITOR_READ_JS, applyPayload, reportPayload, puiPayload, purchasePayload, visitorPayload };
