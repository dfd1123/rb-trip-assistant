'use strict';
// 자동 입력 엔진 E2E: 가짜 아마란스에 신청서를 끝까지 입력하고 보관된 본문을 검사한다.
// 실행: xvfb-run -a npx electron test/e2e.js --no-sandbox   (Mac/Windows 는 npx electron test/e2e.js)

const { app, BrowserWindow } = require('electron');
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const mock = require('./mock-gw/server');
const runner = require('../src/engine/runner');
const R = require('../src/engine/rules');
const { Store } = require('../src/engine/store');

const ui = {
  logs: [],
  info(m) { this.logs.push(m); },
  async assist(m) { throw new Error(`자동화가 사람 도움을 요청함: ${m}`); },
  async confirm() { return true; },
  async askInt(t) { throw new Error(`입력 요청: ${t}`); },
  async pause() {},
};

if (app.dock) app.dock.hide();   // 테스트용 앱이 Dock 에 두 번째 아이콘으로 뜨지 않게
app.commandLine.appendSwitch('disable-features', 'PaintHolding');   // 앱(main.js)과 같게
app.whenReady().then(async () => {
  let code = 0;
  const { srv, url, saved } = await mock.start();
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-e2e-'));
    const store = new Store(dir);
    store.saveConfig({ baseUrl: url, name: '김종완', budgetDept: '매니퓰레이터 사업부', defaultOrigin: '세종특별자치시 집현동 1095' });
    let gw;
    const gwWindow = () => {
      if (gw && !gw.isDestroyed()) return gw;
      // 앱처럼 숨긴 창(백그라운드)에서 진행
      gw = new BrowserWindow({ width: 1400, height: 950, show: !!process.env.E2E_SHOW, webPreferences: { partition: 'e2e-' + Date.now(), backgroundThrottling: false } });
      gw.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { show: false, webPreferences: { backgroundThrottling: false } } }));
      if (!process.env.E2E_SHOW) gw.webContents.on('did-create-window', w => w.on('show', () => w.hide()));   // 성공 시 띄우는 작성 팝업도 테스트에선 숨김
      // E2E_LOCK: 사람이 [작업 보기]로 보는 중처럼 창을 띄우고 잠금 (main.js lockGw 와 같게 마우스만). E2E_LOCK=focus 는 예전 잠금(포커스도 막음) 재현용
      if (process.env.E2E_LOCK) { gw.showInactive(); gw.setIgnoreMouseEvents(true); if (process.env.E2E_LOCK === 'focus') gw.setFocusable(false); }
      return gw;
    };
    const env = { cfg: store.config(), store, ui, log: m => { ui.info(m); console.log('  ·', m); }, gwWindow, makeNaverWindow: () => { throw new Error('no naver'); }, creds: () => ({ id: 'tester', pw: 'pw1234' }) };

    const data = {
      reason: '판교 AI 사무소 RBY1-Muscat 연동 검증', destination: '레인보우로보틱스 판교 AI 사무소',
      dates: { start: '2026-10-20', end: '2026-10-22', start_time: '09:00', end_time: '18:00' }, category: '연구과제', project: 'RBY1 과제',
      transport: { mode: 'car', to: '판교', total: 74814 }, companions: ['홍길동'], companion_purpose: '셋업 지원',
      purpose: 'SDK 래핑 및 실기 검증\n두번째 줄',
      expenses: [{ item: 'domestic_lodging', amount: 160000 }, { item: 'meal', amount: 90000, memo: '판교 출장 식대' }],
    };
    // 자동 로그인: 틀린 비밀번호는 실패, 맞으면 성공
    {
      const { Amaranth } = require('../src/engine/gw');
      const g = new Amaranth({ win: gwWindow(), baseUrl: url, ui, log: () => {} });
      assert.equal(await g.loginNeeded(), true);
      assert.equal(await g.autoLogin('tester', 'wrong'), false);
      await gw.webContents.executeJavaScript("location.reload()"); await new Promise(r => setTimeout(r, 1500));
      console.log('  자동 로그인 실패 케이스 OK');
      // 사용자 시나리오: 아이디를 'ftester'로 잘못 쳐서 실패(비밀번호 화면에 그 아이디가 고정돼 남음) → 'tester'로 고쳐 다시 로그인 → 성공해야 함
      assert.equal(await g.autoLogin('ftester', 'pw1234'), false);
      assert.ok(await gw.webContents.executeJavaScript("!!document.querySelector('#uid_fixed') && document.querySelector('#uid_fixed').value === 'ftester'"), '틀린 아이디가 고정된 비밀번호 화면이어야 함');
      assert.equal(await g.autoLogin('tester', 'pw1234'), true, '아이디를 고쳐 다시 로그인하면 성공해야 함');
      await gw.webContents.executeJavaScript("localStorage.removeItem('auth'); location.hash='#/login'; location.reload()"); await new Promise(r => setTimeout(r, 1500));
      console.log('  아이디 고쳐서 다시 로그인 OK');
      // 로그아웃 직후: 로그인 화면이 뜨기 전 6초쯤 'Loading' 만 보임 → '로그인됨'으로 보면 안 됨 (틀린 비밀번호로도 들어가졌음 2026-12-20)
      const js = s => gw.webContents.executeJavaScript(s), reset = async () => { await js("localStorage.removeItem('auth'); for (const c of ['oAuthToken','signKey']) document.cookie = c + '=; path=/; max-age=0'"); await gw.webContents.loadURL('about:blank'); };
      await reset(); mock.setSlowLogin({ ms: 6000, text: 'Loading' });
      assert.equal(await g.loginNeeded(), true, 'Loading 중을 로그인된 것으로 보면 안 됨');
      assert.equal(await g.autoLogin('tester', 'pw1234'), true);
      // 서버 세션만 끊김: 쿠키가 남아 로그인된 듯 보이다가, 연 화면이 늦게 로그인으로 넘어감 → 로그인하고 이어서 열기
      await js("localStorage.removeItem('auth')"); mock.setSlowLogin({ ms: 4000, text: '메뉴' });
      const g2 = new Amaranth({ win: gwWindow(), baseUrl: url, ui, log: () => {}, creds: () => ({ id: 'tester', pw: 'pw1234' }) });
      await gw.webContents.loadURL('about:blank'); await gw.webContents.loadURL(url + '/?x');
      await g2.openBudgetList();
      assert.ok(await js("!!localStorage.auth && location.hash.includes('NCA0018')"), '로그인한 뒤 품의서입력이 열려야 함');
      mock.setSlowLogin(null); await reset(); await g.loginNeeded();
      console.log('  늦게 뜨는 로그인 화면 OK');
    }
    const t0 = Date.now();
    const { id } = await runner.runApply(env, data);
    console.log(`  runApply ${((Date.now() - t0) / 1000).toFixed(1)}s, id=${id}`);
    {   // 연구과제 과제명 목록 = 사업코드도움 전체 (화면 그리드는 보이는 줄만 읽혀 과제가 빠졌음)
      const { Amaranth } = require('../src/engine/gw');
      const names = await new Amaranth({ win: gwWindow(), baseUrl: url, ui, log: () => {} }).budgetDeptList({ coCd: '1000', empCd: '1' }, '16');
      assert.ok(names.includes('RBY1 과제 (2026)') && names.length === 32, `사업코드 목록: ${names.length}개`);
      console.log('E2E 사업코드 목록(API) OK');
    }

    // 그리드 상태
    const st = await gw.webContents.executeJavaScript('JSON.stringify({top:S.top, bot:S.bot, approval:window.__approval})');
    const s = JSON.parse(st);
    const mineTop = s.top.find(r => r.순번 === '45');
    assert.equal(mineTop.품의구분, '지출');
    assert.equal(mineTop.총금액, '344,814');   // 교통비 74,814 + 여유분 20,000
    assert.equal(mineTop.적요, '판교 AI 사무소 RBY1-Muscat 연동 검증으로 인한 출장');
    // 연구과제 출장: 사업 = 그 과제(사업코드도움의 이름), 예산과목 = 선급과제비(연구활동비) (경영지원부 2026-11-20)
    assert.deepEqual(s.bot.slice(0, 3).map(r => [r.부서, r.예산과목, r.품의금액]), [
      ['RBY1 과제 (2026)', '선급과제비(연구활동비)', '94,814'],
      ['RBY1 과제 (2026)', '선급과제비(연구활동비)', '160,000'],
      ['RBY1 과제 (2026)', '선급과제비(연구활동비)', '90,000'],
    ]);
    assert.equal(s.bot[1].적요, '출장 국내숙박비');
    assert.equal(s.approval.form, '출장신청 및 출장경비 사전품의');

    // 보관된 문서
    assert.equal(saved.length, 1, '보관이 1번 되어야 함');
    const doc = saved[0];
    assert.equal(doc.title, '[출장신청 및 출장경비 사전품의] 판교 AI 사무소 RBY1-Muscat 연동 검증으로 인한 출장의 건');
    for (const needle of ['레인보우로보틱스 판교 AI 사무소', '2026.10.20 - 2026.10.22', 'SDK 래핑 및 실기 검증<br>두번째 줄', '홍길동', '셋업 지원', 'RBY1 과제'])
      assert.ok(doc.body.includes(needle), `본문에 '${needle}' 없음`);
    const checked = (doc.body.match(/checked="checked"/g) || []).length;
    assert.equal(checked, 2, '연구과제 + 자차 체크');
    assert.equal(store.load(id).status, '보관됨');
    console.log('E2E 신청서 OK');

    // ---- 품의부서에 예산이 없는 사람 (김용완 이사 2026-11-04): 첫 줄을 저장하자 "예산이 초과되었습니다" 알림 → 닫고 바로 멈춰 이유를 알리고, 만들던 품의는 지움.
    //      전엔 알림창 뒤에서 코드도움을 못 열어 '코드도움 창이 열리지 않았습니다'로 멈췄음
    {
      await gw.webContents.executeJavaScript("localStorage.budgetZero='1'; localStorage.alerts='0'; location.reload()"); await new Promise(r => setTimeout(r, 1500));
      ui.logs.length = 0;
      const before = JSON.parse(await gw.webContents.executeJavaScript("JSON.stringify(S.top.filter(r => r.순번).map(r => r.순번))"));
      await assert.rejects(() => runner.runApply(env, { ...data, reason: '예산 없는 부서 출장' }), e => e instanceof R.InputError && /예산이 초과되었습니다/.test(e.message) && /매니퓰레이터 사업부/.test(e.message));
      const z = JSON.parse(await gw.webContents.executeJavaScript("JSON.stringify({alerts: +localStorage.alerts, open: document.querySelectorAll('.OBTAlert_root').length, top: S.top.filter(r => r.순번).map(r => r.순번)})"));
      assert.equal(z.alerts, 1, '첫 줄에서 바로 멈춰야 함');
      assert.equal(z.open, 0, '알림창은 닫혀 있어야 함');
      assert.deepEqual(z.top, before, '만들던 품의는 지워져야 함');
      assert.ok(ui.logs.some(m => /품의.*삭제했어요/.test(m)), '품의 삭제 기록: ' + JSON.stringify(ui.logs.slice(-3)));
      assert.ok(!ui.logs.some(m => /코드도움 창이 열리지 않았습니다/.test(m)), '알림창 때문에 코드도움이 막히면 안 됨');
      await gw.webContents.executeJavaScript("localStorage.removeItem('budgetZero'); localStorage.removeItem('alerts')");
      console.log('E2E 예산 없는 부서 (예산 초과 → 멈추고 알림) OK');
    }

    // ---- 보고서: 신청 기록으로 초안 → 보고 내용 채워서 입력 ----
    process.env.MOCK_FORM = 'report_form_body.html';
    const draft = runner.reportDraft(store, store.config(), id);
    assert.equal(draft.schedule.length, 3);
    assert.ok(!draft.expenses.some(e => e.item === 'domestic_transport'), '자차 유류비는 초안에 없음 (화면이 네이버 지도로 조회)');
    draft.report = 'SDK 래핑 완료\n실기 검증 3건 통과';
    draft.fund = '일반경비'; draft.category = '로봇';   // 출장구분은 기본값 없음
    draft.schedule[0].detail = '로봇 셋업'; draft.schedule[1].detail = '실기 검증'; draft.schedule[2].detail = '결과 공유';
    draft.expenses.find(e => e.item === 'domestic_lodging').amount = 150000;            // 실제 숙박비
    draft.attachments = [];
    // 정산 경비는 줄마다 증빙(이미지·PDF) 필수 → 테스트용 파일을 만들어 붙인다
    const proofDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-proof-'));
    draft.expenses.forEach((e, i) => { const f = path.join(proofDir, `proof${i}.${i % 2 ? 'pdf' : 'png'}`); fs.writeFileSync(f, 'x'); e.proofs = [f]; });
    // 보고서 그룹웨어 입력은 이제 품의서승인 → 결의서전송 흐름이라 가짜 아마란스에 그 화면이 생기면 다시 넣는다. 지금은 초안 검증까지만
    const rp = R.parseReport(draft);
    assert.equal(rp.fund, '일반경비');
    assert.equal(rp.attachments.length, draft.expenses.length, '증빙이 전부 첨부 대상');
    console.log('E2E 보고서(초안) OK');

    // ---- 출장보고서 및 경비정산 지출 결의서 본문 채우기 (실제 양식 HTML) ----
    {
      const { FILL_JS, reportPayload } = require('../src/engine/editorFill');
      const w = new BrowserWindow({ show: false });
      await w.loadFile(path.join(__dirname, 'fixtures', 'report_settle_body.html'));
      const rp6 = { ...rp, category: '로봇', project: 'RBY1 과제', companions: ['홍길동'], visit_org: 'KAI',
        schedule: Array.from({ length: 6 }, (_, i) => ({ date: `9/${27 + i}`, place: '판교', detail: `활동 ${i + 1}` })) };   // 일정 6일 > 양식 5줄 → 줄 추가
      const res = await w.webContents.executeJavaScript(`(${FILL_JS})(${JSON.stringify(reportPayload(rp6))})`);
      assert.deepEqual(res.missing, [], '못 채운 칸: ' + res.missing.join(', '));
      const html = await w.webContents.executeJavaScript('document.body.innerHTML');
      for (const needle of ['김종완', '홍길동', 'RBY1 과제', 'KAI', 'SDK 래핑 완료<br>실기 검증 3건 통과', '활동 6', '9/32'])
        assert.ok(html.includes(needle), `본문에 '${needle}' 없음`);
      // 일정은 머리 줄 바로 아래 빈 줄부터 차례로 (머리 줄을 복제해 끼우면 안 됨 — 데이터 줄도 '세부 활동' 칸이 합쳐져 있음)
      const sched = await w.webContents.executeJavaScript(`(() => { const h = [...document.querySelectorAll('td')].find(td => td.textContent.replace(/\\s/g, '') === '일자');
        return [...h.parentElement.parentElement.children].slice([...h.parentElement.parentElement.children].indexOf(h.parentElement)).map(tr => tr.textContent.replace(/\\s+/g, ' ').trim()); })()`);
      assert.equal(sched.filter(t => /^일자/.test(t)).length, 1, '머리 줄이 복제됨: ' + JSON.stringify(sched));
      assert.deepEqual(sched.slice(1, 7).map(t => (/^\d+\/\d+/.exec(t) || [''])[0]), ['9/27', '9/28', '9/29', '9/30', '9/31', '9/32'], JSON.stringify(sched));
      assert.ok(!/font-style:\s*italic[^>]*>RBY1 과제/.test(html), '과제명이 안내 문구 스타일(빨간 기울임)로 들어감');
      assert.equal((html.match(/checked="checked"/g) || []).length, 1, '출장구분 로봇만 체크');
      assert.ok(html.includes('20261016-60'), '결의 표(자동)는 그대로');
      w.destroy();
      console.log('E2E 정산 보고서 본문 OK');
    }

    // ---- 출장신청 본문: 고를 수 있는 법인차량이 전부 양식에 있음 ----
    {
      const { FILL_JS } = require('../src/engine/editorFill');
      const w = new BrowserWindow({ show: false });
      for (const car of R.CORPORATE_CARS) {
        await w.loadFile(path.join(__dirname, 'fixtures', 'apply_form_body.html'));
        const res = await w.webContents.executeJavaScript(`(${FILL_JS})(${JSON.stringify({ fields: [{ label: '법인차량이용시', check: [car] }] })})`);
        assert.deepEqual(res.missing, [], `양식에 없는 차: ${car}`);
      }
      w.destroy();
      console.log('E2E 출장신청 법인차량 목록 OK');
    }

    // ---- 구매의뢰서 본문 채우기 (실제 양식 HTML) ----
    {
      const { FILL_JS, purchasePayload } = require('../src/engine/editorFill');
      const w = new BrowserWindow({ show: false });
      await w.loadFile(path.join(__dirname, 'fixtures', 'purchase_body.html'));
      const pu = R.parsePurchase({ vendor: { name: '다성 오토메이션', contact: '서성문', phone: '', email: 'dsa01@dasungauto.com' }, purpose: '기타', purpose_etc: '시험 장비', project: '기타', project_etc: '디스플레이 2차', urgency: '긴급', substitutable: false,
        items: Array.from({ length: 6 }, (_, i) => ({ name: `모션 컨트롤러 ${i + 1}`, part_no: 'Ez-ML-PE-RSA', unit: 'EA', qty: 1, unit_price: 105000, amount: 105000, due: i < 5 ? '2026-04-22' : '2026-04-30', note: i === 0 ? '옵션 1.0M' : '' })),   // 6줄 > 양식 5줄 → 합계 행 앞에 줄 추가
        vat_included: true, total: 693000, reason: '양팔로봇 시험 장비 제어용으로 구매합니다.', memo: '', file: '/x/발주서.pdf' });
      const res = await w.webContents.executeJavaScript(`(${FILL_JS})(${JSON.stringify(purchasePayload(pu))})`);
      assert.deepEqual(res.missing, [], '못 채운 칸: ' + res.missing.join(', '));
      const html = await w.webContents.executeJavaScript('document.body.innerHTML');
      for (const needle of ['다성 오토메이션', '모션 컨트롤러 6 (Ez-ML-PE-RSA)', '>6<', '납기 2026-04-22 / 옵션 1.0M', '납기 2026-04-30', '105,000', '693,000원', '시험 장비', '양팔로봇 시험 장비 제어용', '다성 오토메이션 / 서성문', 'dsa01@dasungauto.com', '모션 컨트롤러 6: 2026-04-30', 'value="디스플레이 2차"'])
        assert.ok(html.includes(needle), `본문에 '${needle}' 없음`);
      assert.equal((html.match(/checked="checked"/g) || []).length, 5, 'VAT포함·구매목적 기타·프로젝트 기타·긴급·대체 불가 = 5개 체크');
      assert.ok(!html.includes('__________________'), '구매목적 기타 밑줄이 글자로 바뀜');
      const sumIdx = html.indexOf('합계 금액'), lastRowIdx = html.indexOf('모션 컨트롤러 6');
      assert.ok(lastRowIdx < sumIdx, '추가한 줄이 합계 행 앞에');
      assert.equal(pu.title, '[구매의뢰서 - 디스플레이 2차] 모션 컨트롤러 1 외 5건 구매 요청의 건');
      w.destroy();
      console.log('E2E 구매의뢰서 본문 OK');
    }

    // ---- 외부 방문객 내부 공간 출입 신청서 본문 (실제 양식 HTML) ----
    {
      const { FILL_JS, VISITOR_READ_JS, visitorPayload } = require('../src/engine/editorFill');
      const fill = async v => { const w = new BrowserWindow({ show: false }); await w.loadFile(path.join(__dirname, 'fixtures', 'visitor_body.html'));
        const res = await w.webContents.executeJavaScript(`(${FILL_JS})(${JSON.stringify(visitorPayload(v))})`);
        const st = await w.webContents.executeJavaScript(`(() => { const n = s => s.replace(/[\\s\\u200b\\u00a0]/g, '');
          const on = [...document.querySelectorAll('table input[type=checkbox]')].map(i => { const r = i.closest('tr'); return i.hasAttribute('checked') ? n(r.cells[0].textContent) + '|' + n(i.closest('td').textContent) : ''; }).filter(Boolean);
          return { on, html: document.body.innerHTML }; })()`);
        const read = await w.webContents.executeJavaScript(`(${VISITOR_READ_JS})(${JSON.stringify(st.html)})`);   // 결재 끝난 문서 본문 → 인원·서약서 대상
        w.destroy(); return { res, ...st, read }; };
      const today = new Date('2026-11-02T09:00:00');
      const c = R.parseVisitor({ type: 'C', name: '김철수', org: '현대자동차', position: '부장', phone: '010-1234-5678', count: 3, car: '12가3456', date: '2026-11-05', date_end: '2026-11-06', time: '14:00~16:00',
        purpose: 'AMR 협업 미팅', dept: '자율주행팀', host: '김명선', areas: [{ area: '1층' }, { area: '7층', detail: '외부회의실 및 경영지원부' }, { area: '7층 대회의실' }],
        shoot: ['사진 촬영 필요', '기타'], shoot_etc: '녹음', shoot_purpose: '시연 기록', shoot_scope: '지정 구역 내' }, { today });
      const r = await fill(c);
      assert.deepEqual(r.res.missing, [], '못 채운 칸: ' + r.res.missing.join(', '));
      for (const needle of ['김철수', '현대자동차', '부장', '010-1234-5678', '>3명<', '12가3456', '2026-11-05 (목) ~ 2026-11-06 (금)', '14:00~16:00', 'AMR 협업 미팅', '자율주행팀', '김명선', '(외부회의실 및 경영지원부)', '기타(녹음)', '시연 기록'])
        assert.ok(r.html.includes(needle), `본문에 '${needle}' 없음`);
      assert.deepEqual(r.on, ['1층|(로비/쇼룸/회의실등출입게이트내)', '7층|(외부회의실및경영지원부)', '7층|대회의실', '해당없음|사진촬영필요', '해당없음|기타(녹음)', '촬영/녹음목적|지정구역내별도협의'], JSON.stringify(r.on));   // 줄 첫 칸|체크된 칸 (촬영 첫 줄은 라벨 칸이 없어 첫 칸이 '해당없음')
      assert.ok(!r.html.includes('____'), '촬영 목적 밑줄이 글자로 바뀜');
      assert.deepEqual(r.read, { count: 3, pledge: true }, '유형 C 문서: 3명·서약서 대상');
      assert.ok(r.html.includes('(해당 시 기재)'), '긴급 아니면 기타 칸 그대로');
      assert.equal(c.title, '외부 방문객 내부 공간 출입 승인 요청의 건 (11/5 현대자동차 김철수 외 2명)');
      // 유형 A: 구역·촬영 칸은 비움, 긴급(당일) 사유는 기타 칸에
      const a = R.parseVisitor({ type: 'A', name: '이영희', org: 'KAIST', count: 1, date: '2026-11-02', time: '10:00~11:00', purpose: '로비 견학', dept: '자율주행팀', host: '김명선', urgent_reason: '당일 일정 확정', areas: [{ area: '3층' }], shoot: ['해당없음'] }, { today });
      const ra = await fill(a);
      assert.deepEqual(ra.res.missing, [], '못 채운 칸: ' + ra.res.missing.join(', '));
      assert.deepEqual(ra.on, [], '유형 A 는 체크 없음');
      assert.ok(ra.html.includes('당일 일정 확정') && ra.html.includes('>1명<'));
      assert.deepEqual(ra.read, { count: 1, pledge: false }, '유형 A 문서: 서약서 없음');
      console.log('E2E 방문객 신청서 본문 OK');
    }

    // 올린 품의 목록·삭제: 결재 진행 중(순번 44)은 잠김, 나머지만 삭제
    const { rows } = await runner.runListBudget(env);
    assert.equal(rows.find(r => r.seq === '44').locked, true);
    assert.ok(rows.length && rows.every(r => r.sent === Number(r.seq) * 100 && r.refund === 5), '결의 금액은 품의서승인 목록 API 값: ' + JSON.stringify(rows.map(r => [r.seq, r.sent])));
    const mine = rows.filter(r => !r.locked);
    assert.ok(mine.length >= 1, `삭제 가능한 품의가 1건 이상이어야 함: ${JSON.stringify(rows)}`);
    const res = await runner.runDeleteBudget(env, [...mine.map(r => r.key), rows.find(r => r.seq === '44').key]);
    assert.equal(res.deleted, mine.length); assert.equal(res.skipped, 1);
    assert.deepEqual(res.rows.map(r => r.seq), ['40', '41', '42', '43', '44']);   // 결재완료·진행중만 남음
    console.log('E2E 품의 삭제 OK');
    // 임시보관 문서가 걸린 품의: 그룹웨어가 삭제를 막는다 → 누르지 않고 할 일을 알려야 함 (2026-12-17 이용호)
    {
      const [ym, dd] = res.rows[0].key.split('|');
      await gw.webContents.executeJavaScript(`(() => { const t = JSON.parse(localStorage.top); t.splice(t.length - 1, 0, { 품의연월: '${ym}', 품의일: '${dd}', 순번: '99', 품의구분: '지출', 적요: '임시보관 품의', 총금액: '1,000', 결재상태: '임시보관' }); localStorage.top = JSON.stringify(t); location.reload(); })()`);
      await new Promise(r => setTimeout(r, 1500));
      await assert.rejects(runner.runDeleteBudget(env, [`${ym}|${dd}|99`]), /전자결재에서.*임시보관.*먼저 삭제/);
      assert.ok((await runner.runListBudget(env)).rows.some(r => r.seq === '99'), '임시보관 품의는 남아 있어야 함');
      assert.equal(await gw.webContents.executeJavaScript("document.querySelectorAll('.dlg').length"), 0, '경고 창이 남으면 안 됨');
      await gw.webContents.executeJavaScript("localStorage.top = JSON.stringify(JSON.parse(localStorage.top).filter(r => r.순번 !== '99')); location.reload()");
      await new Promise(r => setTimeout(r, 1500));
      console.log('E2E 임시보관 품의 삭제 안내 OK');
    }

    // 출장 기록 삭제: 연결된 품의(신청)까지 삭제. 새로 신청 하나 더 만든 뒤 지운다
    delete process.env.MOCK_FORM;   // 다시 신청서 양식
    const { id: id2 } = await runner.runApply(env, { ...data, reason: '삭제 테스트 출장' });
    const link = store.load(id2).gwApply;
    assert.ok(link && link.seq, '신청 품의 순번이 기록돼야 함');
    const dr = await runner.runDeleteTrip(env, id2);
    assert.ok(!dr.rows.some(r => r.key === link.key), '연결된 품의가 지워져야 함');
    assert.ok(!store.list().some(t => t.id === id2), '출장 기록이 지워져야 함');
    console.log('E2E 출장 삭제 OK');

    // 취소: 품의 입력이 끝난 직후 [취소] → 그룹웨어 품의 행 삭제 + 출장 기록 삭제
    {
      const before = (await runner.runListBudget(env)).rows.length;
      const cui = { ...ui, cancelled: false, logs: [], info(m) { if (this.cancelled) throw new Error('취소했어요.'); this.logs.push(m); if (/품의 입력 완료/.test(m)) this.cancelled = true; } };
      await assert.rejects(runner.runApply({ ...env, ui: cui, log: m => cui.info(m) }, { ...data, reason: '취소 테스트 출장' }), /취소했어요/);
      assert.ok(cui.logs.some(m => /품의.*삭제했어요/.test(m)), `롤백 로그 없음: ${cui.logs.slice(-3).join(' / ')}`);
      assert.equal((await runner.runListBudget(env)).rows.length, before, '취소한 품의가 그룹웨어에 남아 있음');
      assert.ok(!store.list().some(t => t.apply && t.apply.reason === '취소 테스트 출장'), '취소한 출장 기록이 남아 있음');
      console.log('E2E 취소 롤백 OK');
    }

    // 지출 품의 (지출 결의 앞 단계): 품의·예산 줄 → 결재양식 '품의서입력(복수)지출' → 본문 문단(품의목적·지출 세부내역) → 보관
    {
      process.env.MOCK_FORM = 'pui_multi_body.html';
      const n0 = saved.length;
      const inv = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ta-inv-')), 'invoice-1116.png');
      fs.writeFileSync(inv, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'));
      const inv2 = path.join(path.dirname(inv), 'invoice-codex.png'); fs.copyFileSync(inv, inv2);   // 청구서 여러 개 (Claude·Codex)
      await runner.runPui(env, { files: [inv, inv2], memo: '11월 사무용품 구매', purpose: '개발 2팀 사무용품 구매\n프린터 토너 포함', lines: [
        { code: '8120002', label: '여비교통비(판)_국내교통비', amount: 0, memo: '0원 줄' },   // 0 은 유효
        { code: '', label: '여비교통비(판)_식대', amount: 45000, memo: '회의 식대' }] });   // 코드 없이 이름으로 코드도움 검색
      const s2 = JSON.parse(await gw.webContents.executeJavaScript('JSON.stringify({top:S.top, approval:window.__approval})'));
      const top = s2.top.filter(r => r.적요 === '11월 사무용품 구매');
      assert.equal(top.length, 1, '품의 행 1개');
      assert.equal(top[0].총금액, '45,000');
      assert.equal(s2.approval.form, '품의서입력(복수)지출');
      assert.equal(saved.length, n0 + 1, '보관 1번');
      const d = saved[saved.length - 1];
      assert.equal(d.title, '11월 사무용품 구매', '제목 비우면 품의 적요');
      assert.equal(d.files, 2, '청구서 및 견적서 두 개 모두 첨부');
      for (const needle of ['- 개발 2팀 사무용품 구매<br>&nbsp;&nbsp;&nbsp;- 프린터 토너 포함', '- 국내교통비 0원 (0원 줄)<br>&nbsp;&nbsp;&nbsp;- 식대 45,000원 (회의 식대)'])
        assert.ok(d.body.includes(needle), `본문에 '${needle}' 없음: ${d.body.slice(0, 400)}`);
      delete process.env.MOCK_FORM;
      console.log('E2E 지출 품의 OK');

      // 품의 목록: 결재양식이 '품의서입력(복수)지출'인 것만 (출장 신청 품의도 품의구분은 '지출'), 상신 전(문서번호 없음)은 뺌
      await gw.webContents.executeJavaScript(`(() => { const t = JSON.parse(localStorage.top || '[]'); const mine = r => r.적요 === '11월 사무용품 구매';
        t.forEach((r, i) => { if (mine(r)) r.문서번호 = 'PUI-1'; else if (r.순번 && i % 2) r.문서번호 = 'TRIP-' + r.순번; });
        localStorage.top = JSON.stringify(t);
        localStorage.docs = JSON.stringify([{ DOC_NO: 'PUI-1', FORM_NM: '품의서입력(복수)지출', DOC_TITLE: '11월 사무용품 구매' },
          ...t.filter(r => r.문서번호 && !mine(r)).map(r => ({ DOC_NO: r.문서번호, FORM_NM: '출장신청 및 출장경비 사전품의', DOC_TITLE: r.적요 }))]); return true; })()`);
      const lr = await runner.runSettleApprovals(env, { all: true });
      assert.deepEqual(lr.rows.map(r => r.memo), ['11월 사무용품 구매'], '지출 품의만: ' + JSON.stringify(lr.rows.map(r => [r.memo, r.form])));
      assert.equal((await runner.runSettleApprovals(env, {})).rows.length, 0, '승인완료만 (방금 올린 건 상신대기)');
      console.log('E2E 지출 품의 목록 (양식으로 거름) OK');
    }
  } catch (e) {
    console.error('E2E FAIL:', e.stack || e.message);
    code = 1;
  } finally {
    srv.close();
    app.exit(code);
  }
});
