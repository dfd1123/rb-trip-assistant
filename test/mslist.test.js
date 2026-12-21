'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/engine/mslist');
const { DEFAULT_RULES } = require('../src/engine/review');

const URL = 'https://co-my.sharepoint.com/personal/kim_co_com/Lists/List%201/AllItems.aspx?viewid=x';

/** 가짜 SharePoint 목록: 항목 목록·열·요청 기록 */
function fakeSp({ rule = false } = {}) {
  const sp = { items: [], next: 1, rule, sent: [] };
  sp.fetch = async (u, o = {}) => {
    const m = o.headers?.['X-HTTP-Method'] || o.method || 'GET', path = decodeURIComponent(u.split('/_api/')[1]), body = o.body && JSON.parse(o.body);
    sp.sent.push(`${m} ${path.split('?')[0]}`);
    const ok = j => ({ ok: true, status: j ? 200 : 204, json: async () => j });
    if (path === 'contextinfo') return ok({ FormDigestValue: 'D' });
    if (path.startsWith('web/GetList(@u)/fields?')) return ok({ value: sp.rule ? [{ InternalName: 'Rule' }] : [] });
    if (path.startsWith('web/GetList(@u)/fields/CreateFieldAsXml')) { sp.rule = true; return ok({}); }
    if (path.startsWith('web/GetList(@u)/fields/')) return ok(null);
    if (path.startsWith('web/GetList(@u)/DefaultView/ViewFields?')) return ok({ Items: sp.view || ['LinkTitle'] });
    if (path.startsWith('web/GetList(@u)/DefaultView/ViewFields/addViewField(')) { sp.view = [...(sp.view || ['LinkTitle']), /'(\w+)'/.exec(path)[1]]; return ok(null); }
    if (path.startsWith('web/GetList(@u)/items?')) {
      assert.match(path, /@u='\/personal\/kim_co_com\/Lists\/List 1'/);
      return m === 'POST' ? (sp.items.push({ Id: sp.next++, ...body }), ok({})) : ok({ value: sp.items.map(i => ({ ...i })) });
    }
    const id = Number((/items\((\d+)\)/.exec(path) || [])[1]), at = sp.items.findIndex(i => i.Id === id);
    if (m === 'DELETE') sp.items.splice(at, 1); else Object.assign(sp.items[at], body);
    return ok(null);
  };
  return sp;
}

test('목록 주소 → API, 이상한 주소는 알려 줌', () => {
  assert.equal(M.listOf(URL).api('/items'), `https://co-my.sharepoint.com/personal/kim_co_com/_api/web/GetList(@u)/items?@u='${encodeURIComponent('/personal/kim_co_com/Lists/List 1')}'`);
  assert.throws(() => M.listOf('https://co-my.sharepoint.com/:l:/g/personal/x'), /목록 링크가 이상/);
});

test('처음 저장이면 검토 기준 열을 만들고 채움, 다음 저장은 바뀐 줄만', async () => {
  const sp = fakeSp(), env = { fetch: sp.fetch };
  await M.writeRules(env, URL, DEFAULT_RULES);
  assert.ok(sp.sent.includes('POST web/GetList(@u)/fields/CreateFieldAsXml'));
  assert.deepEqual(sp.view, ['LinkTitle', 'Rule', 'Created', 'Modified', 'Editor'], '보기에 검토 기준·추가·수정 시각·수정한 사람');
  assert.equal(await M.readRules(env, URL), DEFAULT_RULES);
  sp.sent = [];
  await M.writeRules(env, URL, '[공통]\n- 하나\n- 둘');
  assert.equal(await M.readRules(env, URL), '[공통]\n- 하나\n- 둘');
  const n = DEFAULT_RULES.split('\n- ').length - 1, did = k => sp.sent.filter(x => x.startsWith(k)).length;
  assert.deepEqual([did('MERGE'), did('DELETE'), did('POST web/GetList(@u)/items')], [2, n - 2, 0], '바뀐 두 줄만 고치고 남은 줄은 지움');
  assert.equal(sp.items.length, 2);
  sp.items.push({ Id: 99, Title: '공통', Rule: '웹에서 더한 줄' });   // 웹에서 맨 아래에 더해도 제 구분으로
  sp.items.push({ Id: 100, Title: '출장 경비', Rule: '셋' });
  assert.equal(await M.readRules(env, URL), '[공통]\n- 하나\n- 둘\n- 웹에서 더한 줄\n\n[출장 경비]\n- 셋');
});

test('로그인 풀림·권한 없음은 login, 다른 오류는 SharePoint 메시지', async () => {
  const html = async () => ({ ok: true, status: 200, json: async () => { throw new Error('html'); } });
  await assert.rejects(M.readRules({ fetch: html }, URL), e => e.login);
  await assert.rejects(M.readRules({ fetch: async () => ({ ok: false, status: 403, json: async () => ({}) }) }, URL), e => e.login);
  const err = async () => ({ ok: false, status: 400, json: async () => ({ 'odata.error': { message: { value: '열이 없어요\n자세히' } } }) });
  await assert.rejects(M.readRules({ fetch: err }, URL), /목록을 읽지 못했어요: 열이 없어요$/);
});

test('검토 결과 공유: 결과 목록을 만들고 기준 목록과 같은 사람에게 공유, 줄 쓰기·읽기·지우기', async () => {
  const sent = [], lists = { 'List 1': { roles: [{ PrincipalId: 7, RoleDefinitionBindings: [{ Id: 3 }] }], unique: true }, };
  let next = 1; const items = [];
  const fetch = async (u, o = {}) => {
    const m = o.headers?.['X-HTTP-Method'] || o.method || 'GET', path = decodeURIComponent(u.split('/_api/')[1]), body = o.body && JSON.parse(o.body);
    sent.push(`${m} ${path.split('?')[0]}`);
    const ok = j => ({ ok: true, status: j ? 200 : 204, json: async () => j }), name = (/Lists\/([^']+)'/.exec(path) || [])[1], l = lists[name];
    if (path === 'contextinfo') return ok({ FormDigestValue: 'D' });
    if (path === 'web/lists') { lists[body.Title] = { roles: [{ PrincipalId: 1, RoleDefinitionBindings: [{ Id: 5 }] }], unique: false }; return ok({}); }
    if (path.startsWith('web/GetList(@u)?')) return l ? ok(path.includes('HasUnique') ? { HasUniqueRoleAssignments: l.unique } : {}) : { ok: false, status: 404, json: async () => ({}) };
    if (path.startsWith('web/GetList(@u)/RoleAssignments?')) return ok({ value: l.roles });
    if (path.startsWith('web/GetList(@u)/breakroleinheritance')) { l.unique = true; return ok({}); }
    if (path.startsWith('web/GetList(@u)/roleassignments/addroleassignment')) { const [, p, r] = /principalid=(\d+),roledefid=(\d+)/.exec(path); l.roles.push({ PrincipalId: +p, RoleDefinitionBindings: [{ Id: +r }] }); return ok({}); }
    if (path.startsWith('web/GetList(@u)/fields/CreateFieldAsXml')) return ok({});
    if (path.startsWith('web/GetList(@u)/items?')) return m === 'POST' ? (items.push({ Id: next, ...body }), ok({ Id: next++ })) : ok({ value: [...items].reverse() });
    const id = Number((/items\((\d+)\)/.exec(path) || [])[1]), at = items.findIndex(i => i.Id === id);
    if (m === 'GET') return ok({ Result: items[at].Result });
    if (m === 'DELETE') items.splice(at, 1); else Object.assign(items[at], body);
    return ok(null);
  };
  const env = { fetch };
  assert.equal(M.resultsUrl(URL), 'https://co-my.sharepoint.com/personal/kim_co_com/Lists/ReviewResults');
  await M.ensureResults(env, URL);
  assert.ok(lists.ReviewResults, '없으면 만듦');
  assert.equal(sent.filter(s => s.includes('CreateFieldAsXml')).length, 3);
  assert.deepEqual(lists.ReviewResults.roles.map(r => r.PrincipalId), [1, 7], '기준 목록을 공유받은 사람도 씀');
  sent.length = 0; await M.ensureResults(env, URL);
  assert.ok(!sent.some(s => /web\/lists|CreateField|addroleassignment|breakroleinheritance|contextinfo/.test(s)), '있고 공유도 같으면 아무것도 안 씀');
  const id = await M.writeResult(env, URL, { docId: '1001', print: 'p1', basis: 'b', result: { verdict: 'pass' } });
  assert.deepEqual(await M.readResults(env, URL), [{ id, docId: '1001', print: 'p1', basis: 'b' }]);
  await M.writeResult(env, URL, { id, docId: '1001', print: 'p2', basis: 'b', result: { verdict: 'warning' } });
  assert.deepEqual(await M.readResult(env, URL, id), { verdict: 'warning' }, '같은 문서는 고침');
  await M.deleteResult(env, URL, id);
  assert.deepEqual(await M.readResults(env, URL), []);
});
