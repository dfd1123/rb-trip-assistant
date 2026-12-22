'use strict';
// 결재 검토 E2E: 회계팀만 목록 → 문서 내장 → 문서 안에서 승인·반려 → 목록에서 빠지고 다음 문서로. 실제 화면(renderer)과 가짜 아마란스를 쓴다.
// 실행: npx electron test/e2e-review.js   (화면 캡처가 필요하면 E2E_SHOT=폴더)
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mock = require('./mock-gw/server');
const runner = require('../src/engine/runner');
const { Amaranth } = require('../src/engine/gw');
const { createReviewView } = require('../src/reviewView');
const AI = require('../src/engine/ai');
const Review = require('../src/engine/review');

if (app.dock) app.dock.hide();
const until = async (what, fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { let v, err = ''; try { v = await fn(); } catch (e) { err = ` (${e.message})`; } if (v) return v; if (Date.now() > end) throw new Error(`시간 초과: ${what}${err}`); await new Promise(r => setTimeout(r, 100)); } };
// 사람이 친 것처럼 글 넣기 (React 는 t.value = … 로 바꾸면 못 알아챔)
const PUT = `(t, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, v); t.dispatchEvent(new Event('input', { bubbles: true })); }`;
const row = (id, title, form = '지출결의서') => ({ DOC_ID: id, FORM_ID: 7, DOC_NO: `시험팀-26-12-000${id}`, DOC_TITLE: title, FORM_NM: form, DEPT_NM: '시험팀', USER_NM: '홍길동', DOC_STSNM: '진행', REP_DT: '20261214', ARRIVED_DT: '20261215' });

app.whenReady().then(async () => {
  let code = 0;
  const { srv, url } = await mock.start();
  try {
    const partition = `review-${Date.now()}`;
    mock.setPending([row(1, '<img src=x onerror=window.xss=1>택배비'), row(2, '소모품'), row(3, '출장 정산', '출장보고서 및 경비정산 지출결의서')]);
    const gw = new BrowserWindow({ show: false, webPreferences: { partition, backgroundThrottling: false } });
    const login = async dept => { await gw.loadURL(url); await gw.webContents.executeJavaScript(`localStorage.auth='1'; localStorage.dept=${JSON.stringify(dept)}`); await gw.loadURL(`${url}/?${encodeURIComponent(dept)}`); };
    const env = { dev: false, cfg: { baseUrl: url }, ui: {}, log() {}, gwWindow: () => gw };

    await login('개발 2팀');
    assert.deepEqual(await runner.runReviewList(env), { allowed: false, team: false, rows: [] }, '회계팀이 아니면 목록을 안 읽음');
    const dev = await runner.runReviewList({ ...env, dev: true }); assert.deepEqual([dev.rows.length, dev.team], [3, false], '개발 실행은 부서 상관없이 보이지만 회계팀은 아님');
    await login('회계팀');
    assert.deepEqual((await runner.runReviewList(env)).rows.map(r => [r.docId, r.formId, r.form]), [['1', '7', '지출결의서'], ['2', '7', '지출결의서'], ['3', '7', '출장보고서 및 경비정산 지출결의서']]);
    console.log('E2E 회계팀 판별·미결 목록 OK');

    // AI 검토: 문서 1 은 합계 일치(증빙은 참조 품의서에), 2 는 부족 + 못 읽는 첨부, 4 는 AI 오류
    const b64 = s => Buffer.from(s).toString('base64');
    mock.setReview({ docs: {
      1: { html: '<table><tr><td>집행총금액</td><td>일금 사천칠백원 정 ( ￦ 4,700 )</td></tr></table><table><tr><td>No</td><td>거래처명<br>(사업자번호)</td><td>은행</td><td>계좌번호<br>(카드번호)</td><td>예금주</td><td>총금액</td></tr>'
        + '<tr><td>1-1-1</td><td>우체국 (101-83-02925)</td><td></td><td>(1234-5678-9012-3456)</td><td></td><td>4,700</td></tr><tr><td>비고</td><td>택배비</td></tr><tr><td>합계</td><td>4,700</td></tr></table>', refs: ['R1'], comments: [{ empName: '김회계', picFileId: 'p1', deptName: '회계팀', createDate: '2026-12-10 10:00:00', contents: '영수증 첨부해 주세요' }] },
      R1: { html: '<p>품의금액 5,000</p>', files: [{ sn: 'F1', name: '영수증', ext: 'jpg' }] },
      2: { html: '<p>금회집행액 30,000</p>', files: [{ sn: 'F2', name: '전표', ext: 'pdf' }, { sn: 'F3', name: '내역', ext: 'hwp' }, { sn: 'F2B', name: '전표 사본', ext: 'pdf' }] },
      3: { html: '<p>금회집행액 30,000</p>' },
      4: { html: '<p>금회집행액 1</p>' },
    },
      files: { F1: b64('r1'), F2: b64('r2'), F2B: b64('r2') } });
    // 가짜 AI: 읽기엔 첨부마다 증빙, 판정엔 문서마다 답. 4 는 물을 때마다 엉뚱한 답
    const asked = [];
    AI.completeWithFiles = async (_ai, p, files) => { asked.push(p);
      if (p.startsWith('아래 첨부마다')) return JSON.stringify({ files: [...p.matchAll(/<첨부 번호="(\d+)"/g)].map(([, no]) => ({ file: Number(no),
        evidence: [{ kind: '카드매출전표', vendor: '우체국', date: '2026-12-09', amount: Buffer.from(files.find(f => f.label === `첨부 ${no}`).data, 'base64').toString() === 'r1' ? 4700 : '10,000', currency: 'KRW' }] })) });
      const documents = p.split('<문서 번호="').slice(1).map(s => { const id = /시험팀-26-12-000(\d)/.exec(s)[1];
        return id === '4' ? null : { doc: Number(/^\d+/.exec(s)[0]), checks: [{ title: '예산과목', level: 'pass', detail: '맞음' }], summary: '확인했어요.', request: [], confidence: 0.8 }; });
      return JSON.stringify({ documents: documents.filter(Boolean) }); };
    const reviews = {}, runReview = (ids, send = () => {}, ai = { provider: 'anthropic', paid: true }) => runner.runReviewDocs(env, { docs: ids.map(id => ({ docId: id, formId: '7', docNo: `시험팀-26-12-000${id}`, title: '시험' })), ai, rules: Review.DEFAULT_RULES, rates: { lunch: 15000 },
      onDoc: d => { if (d.state === 'done') reviews[d.docId] = { ...reviews[d.docId], ...d.review, by: '가짜 AI', reviewedAt: new Date().toISOString() }; if (d.state === 'error') reviews[d.docId] = { error: d.error }; send({ ...d, review: reviews[d.docId] }); } });
    assert.deepEqual(await runReview(['1', '2', '4']), { total: 3, failed: 1 }, '한 문서가 실패해도 나머지는 계속');
    assert.equal(asked.filter(p => p.startsWith('아래 첨부마다')).length, 2, '첨부 읽기도 문서마다 따로 (결재 검토는 결제한 키만 씀)');
    { // 마지막 AI 답을 기다리는 사이에 끼워 넣은 문서도 검토함 (끝날 때까지 '검토 전'으로 남지 않게)
      const docs = [{ docId: '1', formId: '7', docNo: '시험팀-26-12-0001' }], done = [];
      await runner.runReviewDocs(env, { docs, ai: { provider: 'anthropic', paid: true }, rules: '', rates: {}, onDoc: d => { if (d.state !== 'done') return; done.push(d.docId); if (d.docId === '1') docs.push({ docId: '2', formId: '7', docNo: '시험팀-26-12-0002' }); } });   // 1 의 답이 올 때 = 읽기는 다 끝나고 답만 기다리는 때
      assert.deepEqual(done.sort(), ['1', '2']);
    }
    { // 검토가 도는 중에 이미 끝난 문서를 다시 검토로 또 넣으면 한 번 더 검토함
      const docs = [{ docId: '1', formId: '7', docNo: '시험팀-26-12-0001' }], done = [];
      await runner.runReviewDocs(env, { docs, ai: { provider: 'anthropic', paid: true }, rules: '', rates: {}, onDoc: d => { if (d.state !== 'done') return; done.push(d.docId); if (done.length === 1) docs.push(docs[0]); } });
      assert.deepEqual(done, ['1', '1']);
    }
    { // 다른 PC 가 같은 자료로 검토해 둔 결과가 있으면 AI 를 부르지 않음. 결재가 끝난 문서 줄은 정리
      const n = asked.length, done = [], seen = []; let tidied;
      const shared = { get: async (docId, print) => { seen.push(print); return docId === '1' ? { verdict: 'pass', checks: [], by: '다른 PC' } : null; }, tidy: async lineOf => { tidied = await lineOf('2'); } };
      await runner.runReviewDocs(env, { docs: [{ docId: '1', formId: '7', docNo: '시험팀-26-12-0001' }], ai: { provider: 'anthropic', paid: true }, rules: '', rates: {}, shared, onDoc: d => d.state === 'done' && done.push(d) });
      assert.equal(asked.length, n, '같은 자료면 AI 를 안 부름');
      assert.deepEqual([done[0].shared, done[0].review.by], [true, '다른 PC']); assert.match(seen[0], /^[0-9a-f]{40}$/);
      assert.ok(Array.isArray(tidied), '끝난 문서 정리에 결재라인을 읽음');
    }
    const judged = asked.find(p => p.includes('<문서 번호="'));
    assert.deepEqual(reviews[1].claims.map(c => [c.vendor, c.amount, c.how]), [['우체국', 4700, 'same']], '채주 줄과 증빙을 맞춤');
    assert.equal(reviews[1].verdict, 'pass', JSON.stringify(reviews[1]));
    assert.equal(reviews[1].evidence[0].where, '참조 문서', '증빙이 품의서에 있어도 찾음');
    assert.ok(judged.includes('1234-****-****-3456') && !asked.some(p => p.includes('5678')), '카드번호는 가려서 보냄');
    assert.ok(judged.includes('택배비') && judged.includes('영수증 첨부해 주세요') && judged.includes('품의금액 5,000') && judged.includes('<앱 계산>'), '본문·댓글·참조문서·앱 계산을 같이 봄');
    assert.equal(reviews[2].evidence.length, 1, '같은 파일은 한 번만');
    assert.equal(reviews[2].verdict, 'warning', '못 읽은 첨부가 있으면 부족분을 확정하지 않음'); assert.match(reviews[2].summary, /내역\.hwp/);
    assert.match(reviews[4].error, /AI 답을 읽지 못했어요/);
    assert.deepEqual((await runner.runReviewDocs({ ...env }, { docs: [], ai: {}, onDoc() {} })), { total: 0, failed: 0 });
    console.log('E2E AI 검토(본문·참조·첨부·댓글) OK');
    for (const k of Object.keys(reviews)) delete reviews[k];

    // 실제 화면에 붙이기: main.js 대신 필요한 요청만 답함
    let alerts = 0, win, job = null, seq = 0, rules = Review.DEFAULT_RULES;
    const view = createReviewView({ getWin: () => win, partition, onChanged: c => win.webContents.send('review-changed', Boolean(c)), onLogout: () => win.webContents.send('review-logout'), onAlert: () => alerts++ });
    const routes = {
      '/api/meta': () => ({ version: 't', dev: false, configured: true, items: {}, providers: {}, purchase: { purposes: [], projects: [] }, visitor: { areas: [], shoots: [], lines: [] }, config: { name: '홍길동', budgetDept: 'x', budgetDepts: ['x'], hasCar: false, rates: {} } }),
      '/api/gw/status': () => ({ loggedIn: true }),
      '/api/job/review-list': async () => { job = { id: ++seq, state: 'done', logs: [], next: 0, result: await runner.runReviewList(env) }; return { ok: true, id: seq }; },
      '/api/job/review-run': b => { const j = job = { id: ++seq, state: 'running', logs: [], next: 0 }; runReview(b.ids, d => win.webContents.send('review-progress', d)).then(r => { j.result = r; j.state = 'done'; }); return { ok: true, id: j.id }; },
      '/api/review/data': () => ({ reviews, rules, ai: '가짜 AI' }),
      '/api/review/refresh': () => runner.runReviewList(env),
      '/api/review/comments': async b => ({ list: await new Amaranth({ win: gw, baseUrl: url, ui: {}, log() {} }).apiCommentRows(b.docId) }),
      '/api/review/comment': async b => { await view.comment(b.docId, b.parts); await new Promise(r => setTimeout(r, 500)); return routes['/api/review/comments'](b); },
      '/api/review/people': async b => ({ list: await new Amaranth({ win: gw, baseUrl: url, ui: {}, log() {} }).apiMentionPeople(await view.mentionScope(b.docId), b.q) }),
      '/api/review/rules': b => ({ rules: rules = b.rules }),
      '/api/job': () => job || { state: 'none' },
      '/api/review/open': b => view.open(Amaranth.docUrl(url, b.docId, b.formId)), '/api/review/place': b => view.place(b.bounds), '/api/review/close': () => view.close(),
      '/api/update/check': () => ({}), '/api/places': () => ({ items: null }), '/api/trips': () => ({ trips: [] }),
    };
    ipcMain.handle('api', async (_e, p, b) => { try { return { ok: true, data: routes[p] ? await routes[p](b) : {} }; } catch (e) { return { ok: false, error: e.message }; } });
    win = new BrowserWindow({ show: false, width: 1400, height: 880, webPreferences: { preload: path.join(__dirname, '../src/preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    await win.loadFile(path.join(__dirname, '../app/renderer/index.html'));
    win.webContents.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument) view.close(); });   // main.js 와 같게
    const js = c => win.webContents.executeJavaScript(c, true).catch(e => { throw new Error(`${e.message} — ${c.slice(0, 160)}`); }), doc = c => view.current().webContents.executeJavaScript(c, true);
    const tabHidden = () => js(`(document.querySelector('nav [data-tab=review]')?.classList.contains('hidden') ?? true)`);
    await js(`window.asked = 0; window.confirm = () => { window.asked++; return false; }; localStorage.clear(); document.querySelectorAll('[class*=tour],[id*=tour]').forEach(e => e.remove())`);
    await until('회계팀 확인 뒤 탭 보임', async () => !(await tabHidden()));
    await js(`document.querySelector('nav [data-tab=review]').click()`);
    await until('목록 3건', () => js(`document.querySelectorAll('.rv-it').length === 3`));
    assert.equal(await js('window.xss'), undefined, '제목의 HTML 은 글자로');

    const open = async id => { await js(`document.querySelector('.rv-it[data-id="${id}"]').click()`); await until(`문서 ${id} 열림`, async () => (await doc('document.body.innerText')).includes(`결재 문서 ${id}`)); };
    await open(2);
    const host = await js(`(() => { const r = document.querySelector('#rvHost').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
    await until('문서가 자리에 맞음', () => { assert.deepEqual(view.current().getBounds(), host); return view.isVisible(); });
    assert.ok(host.height > 500 && host.width > 700, JSON.stringify(host));
    const kpi = () => js(`[...document.querySelectorAll('#rvKpi b')].map(b => b.textContent).join()`);
    await until('탭을 열면 외부 AI 로 보내도 되는지 물음', async () => (await js('window.asked')) === 1);
    assert.equal(await kpi(), '3,3,0,0,0', '된다고 답하기 전엔 검토하지 않음');
    const runBtn = () => js(`(() => { const b = document.querySelector('#rvRun'); return b?.offsetParent ? b.textContent : ''; })()`);
    assert.equal(await runBtn(), '남은 문서 검토 (3)', '안 보내기로 했으면 나중에 시작할 버튼');
    await js(`localStorage.guide_apply = '1'; document.querySelector('#gdSkip')?.click(); window.confirm = () => true; document.querySelector('#rvRun').click()`);
    await until('목록을 읽으면 누르지 않아도 전부 분류', async () => { assert.equal(await kpi(), '3,0,0,2,1'); return (await runBtn()) === ''; });
    assert.match(await js(`document.querySelector('#rvRep').innerText`), /확인 필요[\s\S]*항목별 검증[\s\S]*보완 요청 문구[\s\S]*댓글이 없어요/);
    assert.equal(await js(`!!document.querySelector('#rvMemo, [data-st]')`), false);

    const boxShown = () => doc(`getComputedStyle(document.querySelector('.commentBox')).display !== 'none'`);
    assert.equal(await boxShown(), false, '문서 안 댓글은 숨김');
    await js(`(() => { const t = document.querySelector('#rvReq'); (${PUT})(t, '1. 영수증 <원본>을\\n다시 첨부해 주세요.'); document.querySelector('#rvReload').click(); window.confirm = () => false; })()`);
    await new Promise(r => setTimeout(r, 400)); await js(`document.querySelector('#rvPost').click()`);
    assert.match(await js(`document.querySelector('#rvReq').value`), /다시 첨부/, '목록을 다시 읽어도 쓰던 글이 남음');
    await new Promise(r => setTimeout(r, 400)); assert.match(await js(`document.querySelector('#rvCms').innerText`), /댓글이 없어요/, '확인에서 취소하면 안 올림');
    await js(`window.confirm = () => true; document.querySelector('#rvPost').click()`);
    await until('오른쪽에 새 댓글', async () => /나회계/.test(await js(`document.querySelector('#rvCms').innerText`)));
    assert.equal(await js(`document.querySelector('#rvCms .rv-cm p').textContent`), '1. 영수증 <원본>을\n다시 첨부해 주세요.', '줄바꿈과 꺾쇠가 그대로');
    assert.equal(await js(`document.querySelectorAll('#rvCms .rv-cm').length`), 1, '한 번만 올라감');
    assert.equal(await js(`document.querySelector('#rvCms span.av').textContent`), '나', '사진이 없으면 이름 첫 글자');
    assert.equal(await js(`document.querySelector('#rvReq').value`), '');
    const firstAsk = reviews[2].request, again = async request => { reviews[2].request = request; const p = new Promise(r => win.webContents.once('did-finish-load', r)); win.reload(); await p; await until('회계팀 확인', async () => !(await tabHidden())); await js(`document.querySelector('nav [data-tab=review]').click()`); await until('목록 다시', () => js(`document.querySelectorAll('.rv-it').length === 3`)); await open(2); await until('댓글 다시 읽음', () => js(`document.querySelectorAll('#rvCms .rv-cm').length === 1`)); await new Promise(r => setTimeout(r, 300)); return js(`document.querySelector('#rvReq').value`); };
    assert.equal(await again('1. 영수증 <원본>을 다시 첨부해 주세요.'), '', '화면을 새로 열어도 이미 올린 문구는 다시 안 채움');
    assert.equal(await again('2. 다른 요청'), '2. 다른 요청', '아직 안 올린 문구는 채움');
    reviews[2].request = firstAsk;
    // 멘션: @ 뒤 이름으로 찾아 고르면 그룹웨어가 알림을 보내는 모양으로 올라감
    const acText = () => js(`(() => { const a = document.querySelector('#rvAc'); return !a || a.classList.contains('hidden') ? '' : [...a.querySelectorAll('button')].map(b => b.innerText.replace(/\\s+/g, ' ')).join('|'); })()`);
    const type = add => js(`(() => { const t = document.querySelector('#rvReq'); t.focus(); t.setRangeText(${JSON.stringify(add)}, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const enter = () => js(`document.querySelector('#rvReq').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
    await js(`(() => { const t = document.querySelector('#rvReq'); (${PUT})(t, ''); })()`);
    await type('@'); await until('@ 만 치면 기안자부터', async () => (await acText()) === '홍길동 시험팀|홍길동 개발팀');
    if (process.env.E2E_SHOT) { await js(`document.querySelector('#rvReq').scrollIntoView()`); await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-mention.png'), (await win.webContents.capturePage()).toPNG()); }
    await enter(); assert.equal(await js(`document.querySelector('#rvReq').value`), '@홍길동 ');
    await type('@홍길'); await until('이름으로 찾기', async () => /홍길순/.test(await acText()));
    await js(`document.querySelector('#rvAc button:nth-child(3)').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))`);
    assert.equal(await js(`document.querySelector('#rvReq').value`), '@홍길동 @홍길동(개발팀) ', '이름이 같으면 부서로 구분');
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-tag.png'), (await win.webContents.capturePage()).toPNG());
    await type('확인 부탁드립니다.\n@아무개 a@b.c');
    assert.equal(await js(`[...document.querySelectorAll('#rvMark .tag')].map(x => x.textContent).join()`), '@홍길동,@홍길동(개발팀)', '고른 멘션만 색칠');
    assert.deepEqual(await js(`(() => { const t = document.querySelector('#rvReq'), m = document.querySelector('#rvMark'), c = getComputedStyle(t), d = getComputedStyle(m); return ['font', 'lineHeight', 'padding', 'letterSpacing', 'borderWidth'].filter(k => c[k] !== d[k]).concat([t.offsetWidth - m.offsetWidth, t.offsetHeight - m.offsetHeight, t.clientWidth - m.clientWidth]); })()`), [0, 0, 0], '겹친 글이 글 칸과 같은 자리');
    await js(`window.confirm = m => { window.said = m; return true; }; document.querySelector('#rvPost').click()`);
    const raw = async () => (await new Amaranth({ win: gw, baseUrl: url, ui: {}, log() {} }).apiDocComments('2'))[0];
    await until('멘션 댓글이 올라감', async () => /확인 부탁/.test((await raw()).contents));
    assert.deepEqual([(await raw()).contents, (await raw()).recv], ['|>@empseq="11",name="홍길동"@<| |>@empseq="21",name="홍길동"@<| 확인 부탁드립니다.\n@아무개 a@b.c', ['1000,D11,11', '1000,D21,21']]);
    assert.match(await js('window.said'), /멘션 알림: 홍길동 \(시험팀\), 홍길동 \(개발팀\)\n\n@아무개 — 목록에서 고르지 않아/);
    await until('오른쪽에는 이름으로 보임', async () => (await js(`document.querySelector('#rvCms .rv-cm p').textContent`)) === '@홍길동 @홍길동 확인 부탁드립니다.\n@아무개 a@b.c');
    assert.equal(await js(`[...document.querySelectorAll('#rvCms .rv-cm:first-child .tag')].map(x => x.textContent).join()`), '@홍길동,@홍길동', '댓글에서도 실제 멘션만 색칠');
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-tag2.png'), (await win.webContents.capturePage()).toPNG());
    console.log('E2E 댓글 멘션 OK');
    await open(1); await until('프로필 사진이 그려짐', () => js(`(() => { const i = document.querySelector('#rvCms img.av'); return !!i && i.naturalWidth > 0; })()`));
    if (process.env.E2E_SHOT) { await js(`document.querySelector('#rvCms').scrollIntoView()`); fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-cm.png'), (await win.webContents.capturePage()).toPNG()); }
    const repW = () => js(`document.querySelector('.rv-rep').offsetWidth`);
    await js(`document.querySelector('#rvFold').click()`); assert.equal(await repW(), 0, '리포트 접기');
    await js(`document.querySelector('#rvFold').click()`); assert.ok(await repW() > 200, '다시 펴기');
    await open(2);
    await doc(`document.querySelector('#rpText').textContent = '쓰던 글'`);
    await js(`(() => { const t = document.querySelector('#rvReq'); (${PUT})(t, '두 번째'); document.querySelector('#rvPost').click(); })()`);
    await until('쓰던 글이 있으면 덮어쓰지 않고 문서의 댓글 칸을 보여 줌', boxShown);
    assert.deepEqual([await doc(`document.querySelector('#rpText').textContent`), await js(`document.querySelector('#rvReq').value`)], ['쓰던 글', '두 번째']);
    await js(`document.querySelector('#jobClose').click()`);
    console.log('E2E 댓글 보기·등록 OK');
    await js(`document.querySelector('#rvKpi [data-k=pass]').click()`);
    assert.equal(await js(`document.querySelectorAll('.rv-it').length`), 1, '정상 카드로 거르기');
    await js(`document.querySelector('#rvKpi [data-k=pass]').click(); document.querySelector('#rvT2').click()`);
    await until('대사표를 보면 문서 숨김', () => !view.isVisible());
    assert.match(await js(`document.querySelector('#rvEv').innerText`), /전표\.pdf[\s\S]*10,000원/);
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-table.png'), (await win.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#rvT1').click()`);
    await until('원본 탭이면 다시 보임', () => view.isVisible());
    console.log('E2E AI 자동 분류 화면·필터 OK');
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review.png'), (await win.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#rvRules').click()`);
    await until('검토 기준 창이 뜨면 문서 숨김', () => !view.isVisible());
    assert.ok(await js(`(() => { const r = document.querySelector('#rvRulesModal .box').getBoundingClientRect(); return r.width > 400 && r.bottom <= innerHeight && document.querySelector('#rvRText').value.length > 100; })()`), '기준 창이 화면 안에 보임');
    await new Promise(r => setTimeout(r, 400));   // 나타나는 효과가 끝난 뒤
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-rules.png'), (await win.webContents.capturePage()).toPNG());
    await js(`(() => { const t = document.querySelector('#rvRText'); (${PUT})(t, t.value + ' 시험'); })(); document.querySelector('#rvRSave').click()`);
    await until('기준 저장 뒤 닫힘', async () => view.isVisible() && rules.endsWith(' 시험'));
    const size = win.getSize(); win.setSize(900, 640);
    await until('최소 창에서도 문서 자리가 남음', () => { const b = view.current().getBounds(); return b.width > 250 && b.height > 250 && b.x + b.width <= 900; });
    assert.equal(await js(`document.documentElement.scrollWidth > innerWidth`), false, '가로로 넘치지 않음');
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-900.png'), (await win.webContents.capturePage()).toPNG());
    win.setSize(...size);
    routes['/api/gw/status'] = () => ({ loggedIn: false }); await js(`document.querySelector('#gwPill').click()`);
    await until('안내 창이 뜨면 문서 숨김', () => !view.isVisible());
    await js(`document.querySelector('#lg_close').click()`);
    await until('닫으면 다시 보임', () => view.isVisible());
    await js(`document.querySelector('nav [data-tab=settings]').click()`);
    await until('다른 탭이면 문서 숨김', () => !view.isVisible());
    await js(`document.querySelector('nav [data-tab=review]').click()`);
    await until('돌아오면 다시 보임', () => view.isVisible());
    console.log('E2E 문서 내장·자리·가림 OK');

    // 오래 안 써서 그룹웨어가 로그아웃: 앱이 알아채고, [다시 로그인]을 눌러야 이어짐
    const g = new Amaranth({ win: gw, baseUrl: url, ui: {}, log() {} }), behind = () => gw.webContents.executeJavaScript(`document.querySelector('#behind')?.value`);
    routes['/api/gw/status'] = async () => ({ loggedIn: !(await g.loginNeeded()) || await g.autoLogin('tester', 'pw1234') });
    await open(2); await gw.webContents.executeJavaScript('autoLogout()'); assert.equal(await g.loginNeeded(), true, '자동 로그아웃 창을 로그인된 화면으로 보지 않음');
    await doc('autoLogout()');
    await until('문서가 닫히고 다시 로그인 버튼', async () => !view.current() && (await js(`!!document.querySelector('#rvLogin') && document.querySelector('#gwPill').classList.contains('bad')`)));
    if (process.env.E2E_SHOT) fs.writeFileSync(path.join(process.env.E2E_SHOT, 'review-logout.png'), (await win.webContents.capturePage()).toPNG());
    await new Promise(r => setTimeout(r, 1500)); assert.equal(await g.isLoginPage(), true, '누르기 전에는 로그인하지 않음');
    await js(`document.querySelector('#rvLogin').click()`);
    await until('보던 문서가 다시 열림', async () => !!view.current() && (await doc('document.body.innerText')).includes('결재 문서 2') && view.isVisible(), 30000);
    assert.equal(await js(`!!document.querySelector('#rvLogin')`), false); assert.equal(await behind(), '', '뒤 화면의 칸에는 아무것도 안 씀');
    await gw.webContents.executeJavaScript(`autoLogout('other')`); assert.equal(await g.autoLogin('tester', 'pw1234'), true, '창에 다른 아이디가 고정돼 있으면 처음부터 로그인');
    routes['/api/gw/status'] = () => ({ loggedIn: true });
    await gw.webContents.executeJavaScript(`fetch('/event/event02A12', { method: 'POST' }).catch(() => {})`); await until('그룹웨어에 온 알림을 알아챔', () => alerts === 1);
    console.log('E2E 자동 로그아웃 뒤 다시 로그인 OK');

    await doc(`document.querySelector('#ok').click()`);   // 승인 → 문서 창이 스스로 닫힘
    await until('승인한 문서가 빠짐', () => js(`document.querySelectorAll('.rv-it').length === 2`));
    await until('다음 문서(3)가 열림', async () => (await doc('document.body.innerText')).includes('결재 문서 3'));
    await doc(`document.querySelector('#no').click()`);   // 반려 → 창은 그대로, 처리 요청으로 감지
    await until('반려한 문서가 빠짐', () => js(`document.querySelectorAll('.rv-it').length === 1`));
    await until('남은 문서(1)가 열림', async () => (await doc('document.body.innerText')).includes('결재 문서 1'));
    console.log('E2E 승인·반려 뒤 목록 갱신 OK');

    await login('개발 2팀');
    await js(`document.querySelector('#rvReload').click()`);
    await until('회계팀이 아니게 되면 탭 숨김', tabHidden);
    await until('문서도 닫힘', () => !view.current());
    console.log('E2E 부서가 바뀌면 숨김 OK');
  } catch (e) { console.error('E2E FAIL:', e.stack || e.message); code = 1; }
  finally { srv.close(); app.exit(code); }
});
