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

/** 쓰기 요청. SharePoint 는 쓰기마다 폼 다이제스트가 필요함 */
async function poster(fetch, url) {
  const { api } = listOf(url), digest = await digestOf(fetch, url);
  if (!digest) throw needLogin();
  return (p, body, h = {}) => call(fetch, api(p), { method: 'POST', headers: { accept: J, 'content-type': J, 'X-RequestDigest': digest, ...h }, body: body ? JSON.stringify(body) : undefined });
}
const note = name => ({ parameters: { SchemaXml: `<Field Type="Note" Name="${name}" StaticName="${name}" DisplayName="${name}" RichText="FALSE" NumLines="3" />`, Options: 8 } });

/** 바뀐 줄만 고치고, 모자라면 더하고, 남으면 지움. 처음이면 검토 기준 열부터 만듦 */
async function writeRules({ fetch }, url, text) {
  const { api } = listOf(url), post = await poster(fetch, url);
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

// 검토 결과 공유: 기준 목록 옆 ReviewResults 에 문서마다 한 줄 (제목 = 문서 번호). 지문이 같으면 다른 PC 가 AI 없이 씀
const resultsUrl = url => { const u = new URL(url), m = /^(.*?)\/Lists\//i.exec(decodeURIComponent(u.pathname)); return `${u.origin}${m[1]}/Lists/ReviewResults`; };

/** 결과 목록이 없으면 만들고(목록 주인만 됨), 공유는 기준 목록과 같게 맞춤. 주인이 아니면 권한 맞추기는 건너뜀 */
async function ensureResults({ fetch }, url) {
  const to = resultsUrl(url), { api } = listOf(to), rules = listOf(url);
  if ((await fetch(api(''), { headers: { accept: J } })).status === 404) {
    await call(fetch, `${rules.site}/_api/web/lists`, { method: 'POST', headers: { accept: J, 'content-type': J, 'X-RequestDigest': await digestOf(fetch, url) }, body: JSON.stringify({ BaseTemplate: 100, Title: 'ReviewResults', Description: '와니의 결재 도우미가 쓰는 AI 결재 검토 결과 (고치지 마세요)' }) });
    const add = await poster(fetch, to);
    for (const f of ['Print', 'Basis', 'Result']) await add('/fields/CreateFieldAsXml', note(f));
  }
  await samePeople(fetch, url, to).catch(() => {});
}
const digestOf = async (fetch, url) => (await call(fetch, `${listOf(url).site}/_api/contextinfo`, { method: 'POST', headers: { accept: J } })).FormDigestValue;
/** 기준 목록을 공유받은 사람(편집 권한)이 결과 목록도 쓰게. 기준 목록에 새로 공유하면 다음 실행 때 따라옴 */
async function samePeople(fetch, url, to) {
  const get = (u, p, q = '') => call(fetch, listOf(u).api(p, q), { headers: { accept: J } });
  const want = (await get(url, '/RoleAssignments', '&$expand=RoleDefinitionBindings')).value || [];
  const have = new Set(((await get(to, '/RoleAssignments', '&$expand=RoleDefinitionBindings')).value || []).flatMap(a => (a.RoleDefinitionBindings || []).map(r => `${a.PrincipalId}/${r.Id}`)));
  const missing = want.flatMap(a => (a.RoleDefinitionBindings || []).map(r => [a.PrincipalId, r.Id])).filter(([p, r]) => !have.has(`${p}/${r}`));
  if (!missing.length) return;   // 이미 같으면 아무것도 안 씀
  const post = await poster(fetch, to);
  if (!(await get(to, '', '&$select=HasUniqueRoleAssignments')).HasUniqueRoleAssignments) await post('/breakroleinheritance(copyRoleAssignments=true,clearSubscopes=true)');
  for (const [p, r] of missing) await post(`/roleassignments/addroleassignment(principalid=${p},roledefid=${r})`);
}
/** [{ id, docId, print, basis }] 최근 것부터. 판정 글(Result)은 쓸 때만 따로 받음 */
const readResults = async ({ fetch }, url) => ((await call(fetch, listOf(resultsUrl(url)).api('/items', '&$select=Id,Title,Print,Basis&$orderby=Id desc&$top=2000'), { headers: { accept: J } })).value || [])
  .map(i => ({ id: i.Id, docId: String(i.Title || ''), print: i.Print || '', basis: i.Basis || '' }));   // ponytail: 최근 2000건만, 결재 끝난 줄은 지우므로 넘칠 일 없음
const readResult = async ({ fetch }, url, id) => JSON.parse((await call(fetch, listOf(resultsUrl(url)).api(`/items(${id})`, '&$select=Result'), { headers: { accept: J } })).Result || 'null');
/** 있으면 고치고 없으면 더함. 새 줄의 번호를 돌려줌 */
async function writeResult({ fetch }, url, { id, docId, print, basis, result }) {
  const post = await poster(fetch, resultsUrl(url)), body = { Title: docId, Print: print, Basis: basis, Result: JSON.stringify(result) };
  if (id) { await post(`/items(${id})`, body, { 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '*' }); return id; }
  return (await post('/items', body)).Id;
}
const deleteResult = async ({ fetch }, url, id) => (await poster(fetch, resultsUrl(url)))(`/items(${id})`, null, { 'X-HTTP-Method': 'DELETE', 'IF-MATCH': '*' });

module.exports = { listOf, readRules, writeRules, toRows, fromRows, resultsUrl, ensureResults, readResults, readResult, writeResult, deleteResult };
