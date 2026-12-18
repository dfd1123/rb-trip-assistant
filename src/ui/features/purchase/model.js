import { blank, qtyNum, snum, won } from '../../lib/format';

/* 구매의뢰서. 화면 값(react-hook-form) ↔ 엔진에 보내고 저장하는 값(toData). form: normal(일반) | project(과제 양식) */
export const SUM_HEAD = '구매 제품 내용:';
export const DETAIL_REQ = ['기타'];   // 세부 프로젝트명 필수
const reasonBody = r => String(r || '').split(SUM_HEAD)[0].trim();
/** 사유 = 글 + '구매 제품 내용:' + 발주서·제품 페이지 요약. 이미 요약이 있으면 새 것으로 */
export const withSummary = (reason, sum) => { const body = reasonBody(reason); return sum.length ? `${body}${body ? '\n\n' : ''}${SUM_HEAD}\n${sum.map(l => '- ' + l.replace(/^[-·•]\s*/, '')).join('\n')}` : body; };

/* ---------- 통화: 견적서 통화 그대로. 원·엔은 소수 없음, 달러·유로는 2자리 ---------- */
export const CURRENCIES = [['KRW', '원 (KRW)'], ['USD'], ['EUR'], ['JPY'], ['CNY'], ['GBP']];
const curOf = c => /^[A-Z]{3}$/.test(c || '') ? c : 'KRW';
const dp = cur => { try { return new Intl.NumberFormat('en', { style: 'currency', currency: cur }).resolvedOptions().maximumFractionDigits; } catch { return 2; } };
export const fix = (x, cur) => { const k = 10 ** dp(cur); return Math.round(x * k) / k; };
/** 입력 칸에 넣을 글자 (단가는 5자리까지: 0.01235) */
export const numText = (n, cur, max = 0) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: Math.max(max, dp(cur)) });
/** 원화 "4,380원" · 외화 "USD 4,380.00" (unit: 단가는 견적서 자릿수 그대로) */
export const money = (n, cur, unit) => cur === 'KRW' ? won(n) : `${cur} ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: dp(cur), maximumFractionDigits: unit ? Math.max(5, dp(cur)) : dp(cur) })}`;
/** 견적서 요약엔 외화가 보이는데 통화가 원이면 그 통화 */
const foreignHint = (sum, cur) => { if (cur !== 'KRW') return ''; const t = sum.join(' '), m = /\b(USD|EUR|JPY|CNY|GBP)\b/.exec(t); return m ? m[1] : /US\$|\$\s?\d/.test(t) ? 'USD' : /€/.test(t) ? 'EUR' : /£/.test(t) ? 'GBP' : ''; };

/* ---------- 과제 구매 제목 '[휴머노이드 2차] …' ---------- */
/** 예산 부서 이름의 [정](정부과제 표시)은 과제명이 아님 */
export const pjClean = s => String(s || '').trim().replace(/^\[정\]\s*/, '');
/** '휴머노이드 2차' → 과제명·연차 */
export const splitPj = s => { const t = pjClean(s), m = /^(.*[^\s_])[\s_]*(\d{1,2})\s*차(?:년도)?$/.exec(t); return { name: m ? m[1] : t, year: m ? m[2] : '' }; };
const pjTagOf = (name, year) => { const n = String(name || '').trim(), y = Number(String(year || '').replace(/\D/g, '')); return n && y ? `[${n} ${y}차]` : ''; };
/** 직접 고친 제목에서 앞의 [ … ] 만 새 과제명으로. 예전 양식 제목은 끝도 '구매의 건'으로 */
export const retag = (title, tag) => `${tag} ${title.replace(/^\s*\[(?:[^\[\]]|\[[^\]]*\])*\]\s*/, '').replace(/\s*구매 요청의 건\s*$/, m => /^\s*\[구매의뢰서/.test(title) ? ' 구매의 건' : m)}`;

/* ---------- 품목·금액 ---------- */
export const toRow = (it = {}, cur) => { const n = (x, max) => x == null || x === '' ? '' : numText(x, cur, max); return {
  name: it.part_no && !(it.name || '').includes(it.part_no) ? `${it.name || ''} (${it.part_no})`.trim() : it.name || '', unit: it.unit || 'EA', qty: String(it.qty ?? 1), price: n(it.unit_price, 5), amt: n(it.amount), vat: n(it.vat), due: it.due || '', note: it.note || '' }; };
const fromRow = r => { const n = x => blank(x) ? '' : snum(x); return { name: r.name.trim(), part_no: '', unit: r.unit.trim() || 'EA', qty: qtyNum(r.qty), unit_price: n(r.price), amount: n(r.amt), vat: n(r.vat), due: r.due, note: r.note.trim() }; };
/** 과제 구매: 줄마다 공급가액·부가세 (엔진 rules.splitVat 과 같게). 직접 적은 부가세는 그대로, 나머지는 누계로 버림 */
function splitVat(items, { online, vatIn, cur }) {
  let cum = 0; const k = 10 ** dp(cur), auto = cur === 'KRW' || vatIn;   // 외화: VAT 포함을 골랐을 때만 10% (견적서에 없는 부가세를 지어내지 않음)
  return items.map(i => {
    const amt = i.amount === '' ? fix(i.qty * i.unit_price, cur) : i.amount;
    if (online) { const vat = i.vat === '' ? amt - Math.round(amt / 1.1) : i.vat; return { amt: amt - vat, vat }; }
    if (i.vat !== '') return { amt, vat: i.vat };
    if (!auto) return { amt, vat: 0 };
    const before = Math.floor(cum / 10); cum += Math.round(amt * k); return { amt, vat: (Math.floor(cum / 10) - before) / k };
  });
}
function sumsOf(items, o) {
  const { pj, online, vatIn, cur } = o, add = (xs, f) => fix(xs.reduce((a, x) => a + f(x), 0), cur);
  if (pj) { const rows = splitVat(items, o), supply = add(rows, r => r.amt), vat = add(rows, r => r.vat); return { rows, supply, vat, total: fix(supply + (vatIn ? vat : 0), cur) }; }
  const supply = add(items, i => i.amount === '' ? fix(i.qty * i.unit_price, cur) : i.amount), k = 10 ** dp(cur);
  return { rows: null, supply, vat: 0, total: vatIn && !online ? fix(supply + Math.floor(Math.round(supply * k) / 10) / k, cur) : supply };
}

/** 저장·엔진 값 → 화면 값 */
export function toForm(d = {}) {
  if (!d.form && d.project === '정부과제') { const p = splitPj(d.project_etc); d = { ...d, form: 'project', project_name: p.name, project_year: p.year, project: '', project_etc: '', vat_included: d.vat_included || null }; }   // 예전 기록: '포함 안 함'은 고른 게 아니라 기본값이었을 수 있음
  const pj = d.form === 'project', cur = curOf(d.currency), p = pj ? splitPj(d.project_name) : { name: '', year: '' }, year = String(d.project_year || p.year), tag = pj ? pjTagOf(p.name, year) : '', raw = pj && d.project_name ? `[${String(d.project_name).trim()} ${Number(d.project_year) || ''}차]` : '';
  const title = d.title || '', v = d.vendor || {};
  return {
    form: pj ? 'project' : 'normal', cur, src: d.link?.url ? 'url' : 'file', file: d.file || '', link: d.link?.url ? d.link : null, url: d.link?.url || '', priceVat: !!(d.file && d.price_vat), summary: Array.isArray(d.summary) ? d.summary : [], desc: d.desc || '', manual: !!d.manual,
    pjName: p.name, pjYear: year, lump: !!d.lump, vatSel: pj && d.vat_included != null ? (d.vat_included ? 'incl' : 'excl') : '', vat: !!d.vat_included, memo: d.memo || '', purpose: d.purpose || '', purposeEtc: d.purpose_etc || '', project: d.project || '', projectEtc: d.project_etc || '',
    urgency: d.urgency || '일반', sub: d.substitutable ? 'yes' : 'no', due: '', items: (d.items || []).map(i => toRow(i, cur)), vendor: v.name || '', contact: v.contact || '', phone: v.phone || '', email: v.email || '', reason: d.reason || '',
    title: tag ? title.replace(/^\s*\[구매의뢰서[^\]]*\]\s*(.*?)(\s*구매 요청의 건)?\s*$/, (_, t, e) => `${tag} ${t}${e ? ' 구매의 건' : ''}`).replace(raw && raw !== tag ? raw : tag, tag) : title,
  };
}

/** 화면 값 → 화면에 보일 계산 값 + 엔진에 보낼 값(data) */
export function derive(x) {
  const t = s => s.trim(), pj = x.form === 'project', url = x.src === 'url', cur = x.cur, items = x.items.map(fromRow);
  // online: 줄 금액이 부가세 포함가 — 온라인 판매가(VAT 별도 쇼핑몰 제외)·'부가세 포함'이라고 적힌 견적서. 외화는 아님
  const online = cur === 'KRW' && (url ? x.link?.priceVat !== 'excl' : x.priceVat), vatSel = online ? 'incl' : x.vatSel, vat = online || x.vat, vatIn = pj ? vatSel === 'incl' : vat;
  const pjTag = pjTagOf(x.pjName, x.pjYear), tag = pj ? pjTag.slice(1, -1) || t(x.pjName) : t(x.projectEtc) || x.project;
  // 제목 설명: AI 가 메모로 쓴 짧은 설명 → 없으면 메모 그대로 → 없으면 첫 품명. 긴 모델명 그대로 쓰지 않음
  const memo = t(x.memo).replace(/\s*(구매|요청|구입)(\s*요청)?(의\s*건)?\s*$/, ''), first = (items[0]?.name || '').replace(/\s*\(.*\)\s*$/, '').slice(0, 30);
  const desc = x.desc || (memo.length <= 40 ? memo : '') || (first && first + (items.length > 1 ? ` 외 ${items.length - 1}건` : ''));
  const title = x.manual ? t(x.title) : !desc ? '' : pj ? `${pjTag || '[과제명 0차]'} ${desc} 구매의 건` : `[구매의뢰서${tag ? ' - ' + tag : ''}] ${desc} 구매 요청의 건`;
  const flat = s => s.replace(/\s/g, '');
  return {
    pj, url, cur, items, online, vat, vatSel, vatIn, pjTag, tag, title, titleOk: !!title && (!pj || (!!pjTag && flat(title).startsWith(flat(pjTag)))), sums: sumsOf(items, { pj, online, vatIn, cur }), hint: foreignHint(x.summary, cur), hasReason: !!reasonBody(x.reason),
    data: { form: x.form, currency: cur, project_name: t(x.pjName), project_year: t(x.pjYear), lump: pj && x.lump, file: x.link ? '' : x.file, link: x.file ? null : x.link, summary: x.summary, memo: t(x.memo), purpose: x.purpose, purpose_etc: t(x.purposeEtc), project: x.project, project_etc: t(x.projectEtc),
      urgency: x.urgency, substitutable: x.sub === 'yes', items, vat_included: pj ? (vatSel ? vatSel === 'incl' : null) : vat, price_vat: online, total: '', vendor: { name: t(x.vendor), contact: t(x.contact), phone: t(x.phone), email: t(x.email) }, title, reason: t(x.reason) },
  };
}

export function readyItems(x, { pj, url, pjTag, titleOk, hasReason, data: d }) {
  const detail = DETAIL_REQ.includes(d.project);
  return [
    url ? { label: '제품 페이지', ok: !!x.link, focus: '#pu_url' } : { label: '발주서', ok: !!x.file, focus: '#po_drop' },
    { label: '구매 요청 내역', ok: d.items.length > 0 && d.items.every(i => i.name), focus: '#pu_items' },
    { label: '납기 요청일자', ok: d.items.length > 0 && d.items.every(i => i.due), optional: true, focus: '#pu_due_all' },
    ...(pj ? [{ label: '과제명·연차', ok: !!pjTag, focus: d.project_name ? '#pu_pj_year' : '#pu_pj_name' }, { label: '부가세 여부', ok: d.vat_included !== null, focus: '#pu_vat_seg' }]
      : [{ label: '구매목적', ok: !!d.purpose && (d.purpose !== '기타' || !!d.purpose_etc), focus: '#pu_purpose' }, { label: '프로젝트명', ok: !!d.project && (!detail || !!d.project_etc), focus: detail ? '#pu_project_etc' : '#pu_project' }]),
    { label: '거래처', ok: !!d.vendor.name, focus: '#pu_vendor' }, { label: '구매 상세 사유', ok: hasReason, focus: '#pu_memo' }, { label: '제목', ok: titleOk, focus: '#pu_title' },
  ];
}
/** [입력하기]를 막는 빠진 것들 */
export function missing(x, { pj, url, pjTag, titleOk, hasReason, data: d }) {
  return [
    url ? !x.link && '제품 페이지 (주소를 넣고 [페이지 읽기])' : !x.file && '발주서', !d.items.length && '구매 요청 내역', d.items.some(i => !i.name) && '품명', d.items.some(i => i.unit_price === '' && i.amount === '') && '단가 또는 금액 (0원이면 0)',
    ...(pj ? [!d.project_name && '과제명', !Number(d.project_year.replace(/\D/g, '')) && '과제 연차', d.vat_included === null && '부가세 여부']
      : [(!d.purpose || (d.purpose === '기타' && !d.purpose_etc)) && '구매목적', !d.project ? '프로젝트명' : DETAIL_REQ.includes(d.project) && !d.project_etc && `세부 프로젝트명 (${d.project})`]),
    !d.vendor.name && '거래처', !hasReason && '구매 상세 사유 (한 줄 메모 쓰고 [✦ 자동 작성])', !d.title ? '제목' : pjTag && pj && !titleOk && `제목 앞 ${pjTag}`,
  ].filter(Boolean);
}
