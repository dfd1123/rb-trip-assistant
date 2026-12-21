'use strict';
// 검토 기준은 Microsoft Lists 목록에 줄 단위로 둠 (엑셀 파일은 누가 열어 두면 잠겨서 저장이 막힘). Graph 는 회사가 앱 승인을 막아 웹 로그인 쿠키로 SharePoint API 를 부름
// 열: 제목(Title) = 구분, Rule = 검토 기준 (제목 열은 255자 제한)

const J = 'application/json;odata=nometadata';

/** 목록 주소(…/personal/…/Lists/이름/AllItems.aspx) → API 주소 */
function listOf(url) {
  const u = new URL(url), m = /^(.*?)\/Lists\/([^/]+)/i.exec(decodeURIComponent(u.pathname));
  if (!m) throw new Error('검토 기준 목록 링크가 이상해요. 목록을 웹에서 열었을 때 주소창의 주소(…/Lists/…)를 넣어 주세요.');
  const site = u.origin + m[1], path = `${m[1]}/Lists/${m[2]}`;
  return { site, api: (p, q = '') => `${site}/_api/web/GetList(@u)${p}?@u='${encodeURIComponent(path)}'${q}` };
}
const needLogin = () => Object.assign(new Error('Microsoft 로그인이 필요해요.'), { login: true });
async function call(fetch, url, init = {}) {
  const r = await fetch(url, init);
  if (r.status === 401 || r.status === 403) throw needLogin();
  const j = r.status === 204 ? {} : await r.json().catch(() => null);
  if (!j) { if (r.ok) throw needLogin(); }   // 로그인 화면(HTML)이 돌아온 것
  else if (!r.ok) throw new Error(`검토 기준 목록을 ${init.method ? '저장하지' : '읽지'} 못했어요: ${String((j['odata.error'] && j['odata.error'].message && j['odata.error'].message.value) || r.status).split('\n')[0]}`);
  return j || {};
}
const items = (fetch, url) => call(fetch, listOf(url).api('/items', '&$top=5000&$orderby=Id'), { headers: { accept: J } }).then(j => j.value || []);

/** "[구분]\n- 기준" 글 → [[번호, 구분, 기준]] */
function toRows(text) {
  let sec = ''; const rows = [];
  for (const l of text.split('\n').map(x => x.trim()).filter(Boolean)) {
    const h = /^\[(.+)\]$/.exec(l);
    if (h) sec = h[1].trim(); else rows.push([rows.length + 1, sec, l.replace(/^-\s*/, '')]);
  }
  return rows;
}
/** 행 → 글. 같은 구분끼리 모아 "[구분]" 아래 "- 기준" (웹에서 맨 아래에 더한 줄도 제 구분으로 감) */
function fromRows(rows) {
  const by = new Map();
  for (const [, sec, rule] of rows) { const r = String(rule ?? '').trim(), s = String(sec ?? '').trim(); if (r) by.set(s, [...(by.get(s) || []), r]); }
  return [...by].map(([sec, list]) => [sec && `[${sec}]`, ...list.map(r => `- ${r}`)].filter(Boolean).join('\n')).join('\n\n');
}

/** 목록의 기준 글. 비어 있으면 '' (= 앱의 처음 기준) */
const readRules = async ({ fetch }, url) => fromRows((await items(fetch, url)).map(i => [i.Id, i.Title, i.Rule]));

/** 바뀐 줄만 고치고, 모자라면 더하고, 남으면 지움. 처음이면 검토 기준 열부터 만듦 */
async function writeRules({ fetch }, url, text) {
  const { site, api } = listOf(url);
  const digest = (await call(fetch, `${site}/_api/contextinfo`, { method: 'POST', headers: { accept: J } })).FormDigestValue;
  if (!digest) throw needLogin();
  const post = (p, body, h = {}) => call(fetch, api(p), { method: 'POST', headers: { accept: J, 'content-type': J, 'X-RequestDigest': digest, ...h }, body: body ? JSON.stringify(body) : undefined });
  const fields = (await call(fetch, api('/fields', "&$filter=InternalName eq 'Rule'&$select=InternalName"), { headers: { accept: J } })).value || [];
  if (!fields.length) {
    await post('/fields/CreateFieldAsXml', { parameters: { SchemaXml: '<Field Type="Note" Name="Rule" StaticName="Rule" DisplayName="검토 기준" RichText="FALSE" NumLines="3" />', Options: 8 } });   // 8: 기본 보기에 넣기
    await post("/fields/getbyinternalnameortitle('Title')", { Title: '구분' }, { 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '*' });
  }
  // 열을 만들 때 보기에 넣으라고 해도 새 목록의 "모든 항목" 보기엔 안 붙어서 따로 넣음. 보기를 못 고치는 사람(편집 권한만)은 건너뜀
  const shown = (await call(fetch, api('/DefaultView/ViewFields'), { headers: { accept: J } }).catch(() => ({}))).Items;
  // 검토 기준 · 추가한 시각 · 수정한 시각 · 수정한 사람
  if (shown) for (const f of ['Rule', 'Created', 'Modified', 'Editor'].filter(f => !shown.includes(f))) await post(`/DefaultView/ViewFields/addViewField('${f}')`).catch(() => {});
  const old = await items(fetch, url), rows = toRows(text);
  for (let i = 0; i < Math.max(rows.length, old.length); i++) {
    const [, sec, rule] = rows[i] || [], o = old[i];
    if (!o) await post('/items', { Title: sec, Rule: rule });
    else if (!rows[i]) await post(`/items(${o.Id})`, null, { 'X-HTTP-Method': 'DELETE', 'IF-MATCH': '*' });
    else if (o.Title !== sec || o.Rule !== rule) await post(`/items(${o.Id})`, { Title: sec, Rule: rule }, { 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '*' });
  }
}

module.exports = { listOf, readRules, writeRules, toRows, fromRows };
