'use strict';
// 와니의 결재 도우미 - Electron 메인 프로세스
// 화면(렌더러) ↔ 작업(엔진) 중계. 그룹웨어와 네이버 지도는 앱 안의 별도 창(내장 Chromium)에서 조작한다.

const { app, BrowserWindow, ipcMain, clipboard, shell, safeStorage, dialog, session, net, Tray, Menu, Notification, nativeImage } = require('electron');
try { process.loadEnvFile(require('path').join(__dirname, '..', '.env')); } catch (e) { /* 개발용 .env 없음 (배포본엔 없음) */ }
// 우분투 24.04 이상 AppImage: AppArmor 가 user namespace 를 막고 AppImage 는 SUID 샌드박스도 못 쓰니 샌드박스 없이 켠다
// (deb·rpm 은 설치 스크립트가 AppArmor 프로필을 넣어 샌드박스를 그대로 쓴다)
if (process.platform === 'linux' && process.env.APPIMAGE) {
  try { if (require('fs').readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1') app.commandLine.appendSwitch('no-sandbox'); } catch (e) { /* 제한 없음 */ }
}
// 윈도우: 작업 창은 화면 밖(-32000)에 두는데, 크로미움이 이걸 '가려진 창'으로 보고 페이지를 hidden 으로 바꿔 그리기를 멈춘다
// → 네이버 자동완성 목록이 안 뜨고 capturePage 가 'Current display surface not available for capture' 로 실패. 가림 계산을 끈다
// PaintHolding: 새로 그릴 때까지 클릭을 버림 → 숨긴 창은 늦게 그려 리눅스에서 드롭다운이 안 열림. disable-features 는 마지막 값만 먹어 한 번에
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', ['PaintHolding', ...(process.platform === 'win32' ? ['CalculateNativeWinOcclusion'] : [])].join(','));
const path = require('path');
let R = require('./engine/rules');
let runner = require('./engine/runner');
const { Store } = require('./engine/store');
let Q = require('./engine/quick');
let AI = require('./engine/ai');
const updater = require('./updater');
let GW = require('./engine/gw');
const { createReviewView } = require('./reviewView');
/** 개발 중: 엔진 코드가 바뀌면 앱을 다시 켜지 않고 모듈만 다시 읽는다 (작업이 없을 때만) */
function reloadEngine() {
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(__dirname, 'engine') + path.sep) && k.endsWith('.js')) delete require.cache[k];
  R = require('./engine/rules'); runner = require('./engine/runner'); Q = require('./engine/quick'); AI = require('./engine/ai'); GW = require('./engine/gw');
  console.log('[dev] 엔진 코드 다시 읽음');
}

const ICON = path.join(__dirname, '..', 'assets', 'icon-512.png');
app.setName('와니의 결재 도우미');   // 개발 모드에서도 메뉴·알림에 앱 이름
if (process.platform === 'win32') app.setAppUserModelId('com.rainbowrobotics.tripassistant');   // 설치 바로가기와 같은 ID 여야 윈도우가 알림을 띄움 (package.json build.appId)
let mainWin = null, gwWin = null, store = null, reviewView = null;
let reviewRows = [];         // 마지막으로 읽은 미결 목록 (검토할 문서 정보는 화면이 아니라 여기서)
let seenDocs = null;         // 이미 본 미결 문서번호. 여기 없는 문서가 오면 알림
let reviewing = null;        // 도는 AI 검토 {left: 남은 문서번호, total}
let reviewAllowed = false;   // 회계팀 확인 결과. 파일에 저장하지 않고 로그인마다 다시 확인

// 데이터 폴더는 앱 이름과 무관하게 고정 (이름을 바꿔도 설정·로그인 유지). 예전 이름 폴더가 있으면 옮겨온다.
{
  const fs = require('fs');
  const dataDir = path.join(app.getPath('appData'), 'trip-assistant');
  const oldDir = path.join(app.getPath('appData'), '출장 결재 도우미');
  if (!fs.existsSync(dataDir) && fs.existsSync(oldDir)) { try { fs.cpSync(oldDir, dataDir, { recursive: true }); } catch (e) { /* 새로 시작 */ } }
  app.setPath('userData', dataDir);
}

if (!app.requestSingleInstanceLock()) app.exit(0);   // quit() 은 ready 뒤 시작 코드를 그대로 돌려 창·트레이·설정 파일을 두 번 만짐
app.on('second-instance', () => showMain());   // 트레이에만 있을 때 다시 켜면 창을 띄움

/** 결재 작성 창을 사람이 쓰는 중이면 그 창을 닫을 때까지 기다렸다 종료 (메인 창만 닫아도 보관 안 한 작성 창이 같이 사라졌음) */
function quitWhenPopupsClosed() {
  const open = () => [...gwPopups, viewWin].filter(w => w && !w.isDestroyed() && w.isVisible() && w.getBounds().x > -10000);
  if (!open().length) return app.quit();
  const t = setInterval(() => { if (mainWin) return clearInterval(t); if (!open().length) { clearInterval(t); app.quit(); } }, 1000);   // 윈도우·리눅스는 닫거나 내리면 화면 밖으로 옮길 뿐이라 이벤트가 없음 → 1초마다 봄
}
let uiReady = Promise.resolve();   // 개발: 화면(src/ui)을 처음 만들 때까지 기다림 (watchUi)
function createMain() {
  mainWin = new BrowserWindow({
    width: 1200, height: 880, minWidth: 900, minHeight: 640, icon: ICON, title: '와니의 결재 도우미',
    autoHideMenuBar: true, backgroundColor: '#f4f6f9',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  uiReady.then(() => { if (mainWin) mainWin.loadFile(path.join(__dirname, '..', 'app', 'renderer', 'index.html')); });
  mainWin.webContents.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument && reviewView) reviewView.close(); });   // 화면을 새로 그리면 고른 문서를 잊으므로 얹은 화면도 닫음. did-start-loading 은 주소(#/탭)만 바뀌어도 옴
  mainWin.on('closed', () => { if (reviewView) reviewView.close(); mainWin = null; if (process.platform !== 'darwin' && !keepInBackground()) quitWhenPopupsClosed(); });   // 숨긴 그룹웨어 창이 있어도 종료 (자동 반복이 켜져 있으면 트레이에 남음)
  if (process.env.TRIP_ASSISTANT_SMOKE) {           // CI/개발용: 화면 캡처 후 종료
    mainWin.webContents.on('console-message', (...a) => { const m = a[0] && a[0].message !== undefined ? a[0].message : a[2]; console.log('[renderer]', m); });
    mainWin.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const js = process.env.TRIP_ASSISTANT_SMOKE_JS;
      if (js) { await mainWin.webContents.executeJavaScript(js); await new Promise(r => setTimeout(r, 1200)); }
      require('fs').writeFileSync(process.env.TRIP_ASSISTANT_SMOKE, (await mainWin.webContents.capturePage()).toPNG());
      app.quit();
    });
  }
  mainWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

/** 그룹웨어 창. 로그인 세션은 persist:gw 파티션(이 PC)에만 저장된다. */
// 그룹웨어 창은 기본으로 숨긴 채(백그라운드) 작업한다. 사람이 봐야 할 때만 [작업 중인 창 열기]로 띄운다.
// 숨겨도 입력 이벤트·화면 갱신이 멈추지 않도록 backgroundThrottling 을 끈다.
const gwPopups = new Set();
let quitting = false;
// 숨긴 창: 맥은 hide() 로도 입력·포커스가 되지만, 윈도우·리눅스는 한 번도 화면에 안 그려진 창에 클릭·키 입력이 제대로 안 들어가
// 드롭다운·코드도움 선택이 실패한다 → 화면 밖(-32000)에 띄워 둔다 (작업표시줄에도 안 보임). 보여 줄 땐 화면 가운데로.
const PARK = process.platform !== 'darwin';
let gwShown = false;   // 사람이 [작업 중인 창 열기]로 보고 있는 중이면 팝업(문서 보기 등)도 바로 보이게
// 최소화된 창은 그려지지 않아 클릭·키가 안 먹는다 (윈도우 [바탕화면 보기]·Win+D 는 화면 밖 창까지 최소화함 → 품의구분 드롭다운이 안 열려 실패, 다시 누르면 됨 — 2026-11-03 job-log)
function park(w) { if (!w || w.isDestroyed()) return; if (!PARK) return w.hide(); if (w.isMinimized()) w.restore(); w.setSkipTaskbar(true); w.setPosition(-32000, -32000); if (!w.isVisible()) w.showInactive(); }
// 작업 창이 최소화되면 바로 되돌린다: 사람이 안 보고 있으면 다시 화면 밖으로, 보고 있어도 작업 중이면 되살림 (작업이 없을 때 사람이 내린 건 그대로)
function keepDrawn(w) { if (PARK) w.on('minimize', () => { if (gwShown && !jobBusy()) return; setTimeout(() => { if (w.isDestroyed()) return; if (gwShown) w.restore(); else park(w); }, 0); }); }
function unpark(w) { if (!w || w.isDestroyed()) return; if (PARK) { w.setSkipTaskbar(false); w.center(); } w.show(); }
// 작업 중에 끄면: 먼저 취소(신청이면 만들던 품의 정리)하고 멈춘 뒤 끈다 — 그냥 끄면 반쯤 만든 품의가 그룹웨어에 남음 (최대 30초 기다림)
let quitAfterJob = false;
app.on('before-quit', e => {
  if (!quitAfterJob && jobBusy()) {
    e.preventDefault(); quitAfterJob = true;
    const j = job; j.cancel();
    Promise.race([j.done, new Promise(r => setTimeout(r, 30000))]).finally(() => app.quit());
    return;
  }
  quitting = true;
});
function gwWindow(show = false) {
  GW.Amaranth.show = w => { if (w !== gwWin) { unpark(w); w.focus(); return null; } if (gwShown) { showGw(); return null; }
    const parked = [...gwPopups].filter(p => !p.isDestroyed() && (!p.isVisible() || p.getBounds().x <= -10000)); showGw();
    return () => { gwShown = false; for (const p of parked) if (!p.isDestroyed()) park(p); if (gwWin && !gwWin.isDestroyed()) park(gwWin); syncGwLock(); }; };   // 다시 숨기기: 숨어 있던 창만 (사람이 쓰던 작성 창까지 숨기면 다음 작업이 묻지 않고 닫았음)   // 로그인 등 사람이 해야 할 때 엔진이 창을 띄우는 길 (엔진을 다시 읽어도 여기서 다시 붙음)
  if (gwWin && !gwWin.isDestroyed()) { if (show) showGw(); else if (gwWin.isMinimized()) { if (gwShown) gwWin.restore(); else park(gwWin); } return gwWin; }   // 작업 시작 때 최소화돼 있으면 되살림
  gwWin = new BrowserWindow({
    show: false, width: 1500, height: 950, icon: ICON, title: '아마란스 — 와니의 결재 도우미가 입력 중', autoHideMenuBar: true,
    webPreferences: { partition: 'persist:gw', contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  if (apiRec) apiRec.hook(gwWin.webContents);
  // 결재 작성 팝업(window.open)도 숨긴 채 같은 세션으로 연다
  gwWin.webContents.setWindowOpenHandler(({ url }) => /[?&](art_seq_no|boardNo)=|portlet=true/.test(String(url)) ? { action: 'deny' } : ({   // 로그인 뒤 뜨는 공지사항 팝업은 막음 (작업 창과 섞이고 포커스를 뺏음)
    action: 'allow',
    overrideBrowserWindowOptions: { show: false, width: 1100, height: 1000, icon: ICON, autoHideMenuBar: true, webPreferences: { backgroundThrottling: false } },
  }));
  gwWin.webContents.on('did-create-window', w => {
    gwPopups.add(w); w.on('closed', () => gwPopups.delete(w)); keepDrawn(w);
    if (apiRec) apiRec.hook(w.webContents);
    w.on('page-title-updated', e => { if (w._locked) e.preventDefault(); });
    lockGw(w);
    if (gwShown) { unpark(w); w.focus(); } else park(w);   // 직접 보는 중에 연 팝업(문서번호 클릭 등)은 보이게, 작업 중 연 건 숨김
    w.on('close', e => { if (!quitting && jobBusy()) { e.preventDefault(); park(w); } });   // 작업 중 닫으면 숨기기만
  });
  gwWin.on('close', e => { if (!quitting) { e.preventDefault(); gwShown = false; park(gwWin); } });   // 닫기 = 숨기기 (로그인·작업 상태 유지)
  gwWin.on('page-title-updated', e => { if (gwWin._locked) e.preventDefault(); });
  keepDrawn(gwWin);
  park(gwWin);
  if (show) showGw();
  return gwWin;
}
function showGw() {
  if (!gwWin || gwWin.isDestroyed()) gwWindow(false);
  gwShown = true; syncGwLock(); unpark(gwWin);
  const pops = [...gwPopups].filter(w => !w.isDestroyed());
  for (const w of pops) unpark(w);
  (pops.pop() || gwWin).focus();
}
function hideGw() {
  gwShown = false;
  for (const w of gwPopups) park(w);
  park(gwWin);
  syncGwLock();
}
// [작업 보기]: 작업이 도는 동안 띄운 창은 보기 전용 — 사람 클릭·키가 작업 입력과 섞이지 않게. 사람을 부르면(waiting)·끝나면 풀림.
// 앱의 입력은 sendInputEvent 로 페이지에 바로 들어가서 잠금과 상관없음. 숨긴 창은 건드리지 않음 (뒤 작업 그대로)
const LOCK_TITLE = '아마란스 — 보기 전용 (와니가 입력 중 · 문제가 생기면 풀려요)';
const gwLocked = () => Boolean(gwShown && job && job.state === 'running');
function lockGw(w) {
  if (!w || w.isDestroyed()) return;
  const on = gwLocked();
  if (Boolean(w._locked) === on) return;
  w._locked = on;
  // 마우스만 막음 — 포커스까지 막으면 리눅스에서 그리드 드롭다운·행 저장이 실패 (2026-11-20)
  w.setIgnoreMouseEvents(on);
  w.setTitle(on ? LOCK_TITLE : w.webContents.getTitle());
}
function syncGwLock() { lockGw(gwWin); gwPopups.forEach(lockGw); }

/** 사람이 직접 쓰는 그룹웨어 창. 앱이 뒤에서 작업하는 창(gwWin)과는 따로 열리고 로그인 세션(persist:gw)만 같이 쓴다.
 *  문서번호 클릭 같은 팝업은 평소처럼 보이고, 닫으면 진짜 닫힌다 */
let viewWin = null;
function openGwViewer(url) {
  if (viewWin && !viewWin.isDestroyed()) { if (viewWin.isMinimized()) viewWin.restore(); viewWin.show(); viewWin.focus(); return viewWin; }
  viewWin = new BrowserWindow({ width: 1500, height: 950, icon: ICON, title: '그룹웨어', autoHideMenuBar: true,
    webPreferences: { partition: 'persist:gw', contextIsolation: true, sandbox: true } });
  viewWin.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 1000, icon: ICON, autoHideMenuBar: true } }));
  viewWin.on('closed', () => { viewWin = null; });
  viewWin.loadURL(url);
  watchPwPrompt(viewWin);
  return viewWin;
}
/** 그룹웨어 창에서 '비밀번호 입력' 창(임직원업무관리 개인정보 화면 등, 로그인 비밀번호 재확인)이 뜨면 저장된 비밀번호로 채워 [확인] — 사용자 요청 2026-10-22.
 *  저장된 계정이 없으면 아무것도 안 함. 1초마다 보고, 창이 닫히면 멈춤 */
function watchPwPrompt(win) {
  const { Page, sleep } = require('./engine/driver');
  const p = new Page(win);
  // 그룹웨어 주소일 때만 — 창에서 링크를 따라 다른 사이트로 가면 거기 '비밀번호 입력' 창에 회사 비밀번호를 넣을 뻔 (자가 테스트 2026-10-28)
  const onGw = () => { try { return new URL(win.webContents.getURL()).origin === new URL(store.config().baseUrl).origin; } catch (e) { return false; } };
  let busy = false, tried = false;   // tried: 이번에 뜬 창에 이미 한 번 넣음 — 틀린 저장 비밀번호를 1초마다 넣으면 계정이 잠김
  const timer = setInterval(async () => {
    if (win.isDestroyed()) return clearInterval(timer);
    if (busy) return; busy = true;
    try {
      const c = gwCreds();
      const field = () => { const d = dialog('비밀번호 입력'); return d ? all('input[type=password]', d).find(vis) : null; };
      const shown = await p.eval(`() => { const field = ${field}; return !!field(); }`).catch(() => false);
      if (!shown) { tried = false; return; }
      if (!c || !c.pw || !onGw() || tried) return;
      tried = true;
      await p.clickWhere(`() => { const field = ${field}; return field(); }`);
      await p.eval(`() => { const el = (${field})(); el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); }`);
      if (!onGw()) return;   // 넣기 직전에 한 번 더 (그사이 다른 사이트로 넘어갔을 수 있음)
      await p.type(c.pw);
      if (!(await p.eval(`v => (${field})().value === v`, c.pw))) return;   // 다르게 들어갔으면 건드리지 않음 (사람이 직접)
      await p.clickWhere(`() => { const d = dialog('비밀번호 입력'); return d && all('button', d).find(b => vis(b) && norm(b.textContent) === '확인'); }`);
      await sleep(1500);
    } catch (e) { /* 창이 닫혔거나 화면이 바뀜 — 다음 턴에 다시 */ }
    finally { busy = false; }
  }, 1000);
  win.on('closed', () => clearInterval(timer));
}

// 네이버 지도 창도 숨긴 채 돌리고, 자동 검색이 안 될 때 작업창 [네이버 지도 열기]로만 띄운다
let naverWin = null;
function makeNaverWindow({ quiet = false } = {}) {   // quiet: 소요시간만 보는 창 — [네이버 지도 열기]가 이 창을 띄우지 않게
  const w = new BrowserWindow({
    show: false, width: 1300, height: 900, icon: ICON, title: '네이버 지도 — 교통비 조회', autoHideMenuBar: true,
    webPreferences: { partition: 'persist:naver', contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  park(w);
  if (!quiet) naverWin = w;
  return w;
}
function showNaver() { if (naverWin && !naverWin.isDestroyed()) { unpark(naverWin); naverWin.focus(); return true; } return false; }

// ---------- 작업 1건 (사람 확인 포함) ----------
class Cancelled extends Error { constructor() { super('취소했어요.'); } }
class Job {
  constructor(kind, title) { this.id = ++Job.seq; this.startedAt = Date.now(); this.reported = new Set(); this.kind = kind; this.title = title || kind; this.logs = []; this.state = 'running'; this.result = null; this.error = ''; this.question = null; this._resolve = null; this._reject = null; this.cancelled = false; }
  get state() { return this._state; }
  set state(v) { this._state = v; queueMicrotask(syncGwLock); }   // 띄워 둔 그룹웨어 창 잠금: running 이면 보기 전용, 사람을 부르거나 끝나면 풀림 (새 작업은 job 에 들어간 뒤 반영)
  info(msg) {
    if (this.cancelled) throw new Cancelled();
    this.logs.push(...String(msg).split('\n'));
    if (this.rec) this.rec.mark(msg);   // API 기록에 단계 표시
    if (!app.isPackaged) { try { const d = path.join(__dirname, '..', 'debug'); require('fs').mkdirSync(d, { recursive: true }); require('fs').appendFileSync(path.join(d, 'job.log'), `${new Date().toISOString()} [${this.kind}] ${msg}\n`); } catch (e) { /* 개발용 기록 */ } }   // 개발 중엔 작업 기록을 파일로도 (원인 찾기용)
  }
  _ask(type, text, def) {
    if (this.cancelled) return Promise.reject(new Cancelled());
    this.state = 'waiting'; this.question = { type, text, def };
    return new Promise((r, j) => {
      this._resolve = v => { this.question = null; this.state = 'running'; r(v); };
      this._reject = e => { this.question = null; this.state = 'running'; j(e); };   // 취소 뒤 정리(품의 삭제) 동안 창 잠금 유지
    });
  }
  cancel() {
    this.cancelled = true;
    if (this._reject) { const f = this._reject; this._resolve = this._reject = null; f(new Cancelled()); }
  }
  async assist(msg) { this.info(`⚠ ${msg}`); reportJob(this, 'stuck', msg); await this._ask('assist', msg); }   // 사람에게 넘긴 지점 = 자동화가 막힌 곳 → 개발자에게
  async confirm(text) { return Boolean(await this._ask('confirm', text)); }
  async askInt(text) { return Number(await this._ask('int', text)); }
  async askText(text, def = '') { return String(await this._ask('text', text, def) ?? ''); }
  async askChoice(text, options) { return this._ask('choice', text, options); }   // 고른 번호(0부터), '' 이면 안 고름
  async pause(text) { await this._ask('pause', text); }
  answer(v) { if (this._resolve) { const f = this._resolve; this._resolve = this._reject = null; f(v); } }
  snapshot(since = 0) { return { id: this.id, kind: this.kind, title: this.title, state: this.state, logs: this.logs.slice(since), next: this.logs.length, question: this.question, result: this.result, error: this.error }; }
}
Job.seq = 0;   // 작업 번호 — 화면이 다른(지난) 작업의 상태·질문에 반응하지 않게
let job = null;

// 화면에 안 보이게 도는 작업(목록 갱신·환원 점검 등). 사람이 시킨 작업이 오면 양보한다 — 전엔 "작업창의 [취소]를 누르라"고 했는데 숨은 작업이라 누를 곳이 없었음
// 끊어도 되돌릴 게 없는 작업(그룹웨어에 아무것도 안 만듦): 사람 확인을 기다리던 중이어도 새 작업이 오면 취소하고 넘어감
const PREEMPTIBLE_JOBS = new Set(['fare', 'login', 'receipts', 'po-read', 'url-read']);
const BACKGROUND_JOBS = new Set(['gw-list', 'gw-profile', 'refund-check', 'purchase-list', 'visitor-list', 'report-load', 'settle-approvals', 'pui-draft', 'pui-items', 'review-list', 'review-run']);
// 그중 다른 '뒤 작업'이 끊으면 안 되는 것 (사람이 누른 초안·보고서 불러오기 — 끊기면 결과가 말없이 사라짐). 사람이 시킨 작업은 끊을 수 있음
const NO_PREEMPT = new Set(['pui-draft', 'report-load', 'gw-profile']);   // review-run 은 몇 분씩 돌아서 다른 작업에 자리를 내주고, 끝나면 남은 문서부터 이어서 함
// 시작 요청은 하나씩 차례로: 앞 작업이 멈추길 기다리는 사이 두 번째 요청이 오면 둘 다 새 작업을 만들어 같은 창을 동시에 만졌음 (자가 테스트 2026-10-28).
// 차례로 처리하면 뒤 요청은 앞 요청이 시작한 작업을 보고 판단한다 (교통비 조회는 마지막 것이 이김)
let startChain = Promise.resolve();
function startJob(...a) { const p = startChain.then(() => startJobNow(...a)); startChain = p.catch(() => {}); return p; }
async function startJobNow(kind, fn, title) {
  if (quitAfterJob) throw new Error('앱을 끄는 중이에요.');
  const bg = BACKGROUND_JOBS.has(kind), busy = job && (job.state === 'running' || job.state === 'waiting');
  // 뒤에서 하는 확인은 사람이 시킨 작업을 절대 끊지 않는다: 도움을 기다리던 신청 작업을 구매 목록 새로고침이 취소해 품의가 지워질 뻔함
  if (bg && busy && (!BACKGROUND_JOBS.has(job.kind) || NO_PREEMPT.has(job.kind))) return { ok: false, skipped: true };
  // 사람 확인을 기다리는 사람 작업도 다른 작업이 끊지 않는다 (취소되면 만들던 품의를 지움). 되돌릴 게 없는 작업만 끊음
  if (busy && job.state === 'waiting' && !job.cancelled && !BACKGROUND_JOBS.has(job.kind) && !PREEMPTIBLE_JOBS.has(job.kind)) throw new Error('작업창에서 확인을 기다리는 작업이 있어요. 그 작업을 [계속]하거나 [취소]한 뒤 다시 해 주세요.');
  const yieldTo = busy && (job.cancelled || job.state === 'waiting' || job.kind === 'fare' || (BACKGROUND_JOBS.has(job.kind) && kind !== job.kind && (!bg || !NO_PREEMPT.has(job.kind))));   // 사람이 시킨 작업은 숨은 작업을 끊고 감 (숨은 작업엔 [취소]가 안 보임)   // 뒤 작업끼리도 다른 종류면 새 것이 이김 (목록 읽는 사이 [보고서 작성]을 누르면 '진행 중' 오류가 났음 — 2026-11-10)
  if (yieldTo) {   // 교통비 조회(새 조회가 덮어씀)·뒤에서 돌던 작업·취소한 작업은 멈출 때까지 기다림 (같은 창을 동시에 만지지 않게)
    const old = job; old.cancel();
    const stopped = await Promise.race([old.done.then(() => true), new Promise(r => setTimeout(() => r(false), 20000))]);
    if (!stopped) { if (bg) return { ok: false, skipped: true }; throw new Error('이전 작업이 아직 정리되지 않았어요. 잠시 뒤 다시 눌러 주세요.'); }   // 정리(품의 삭제 등) 중에 새 작업이 같은 창을 쓰면 안 됨
  } else if (busy) {
    if (bg) return { ok: false, skipped: true };   // 뒤에서 하는 확인은 다음에 (알림 안 띄움)
    throw new Error('이전 작업이 아직 진행 중이에요. 작업창의 [취소]를 누른 뒤 다시 시도해 주세요.');
  }
  const j = job = new Job(kind, title);
  const rec = API_REC_JOBS.has(kind) ? (apiRec = require('./engine/apirec').start()) : null;
  j.rec = rec;
  if (rec) { if (gwWin && !gwWin.isDestroyed()) rec.hook(gwWin.webContents); gwPopups.forEach(w => rec.hook(w.webContents)); }
  if (!bg && gwShown) { gwShown = false; park(gwWin); }   // 사람이 새 작업을 시키면 보던 작업 창은 숨김. 팝업(전 작업의 결재 작성 창 등)은 사람이 마저 쓰는 중일 수 있어 그대로
  const env = { dev: !app.isPackaged /* 개발 중에만 화면 구조 진단 (배포본은 사람 품의를 건드리면 안 됨) */, debugDir: app.isPackaged ? path.join(app.getPath('userData'), 'debug') : path.join(__dirname, '..', 'debug'), cfg: store.config(), store, ui: j, log: m => j.info(m), naverKeys: naverKeys(), fetch: net.fetch, gwWindow: () => gwWindow(false), showGw, makeNaverWindow, creds: gwCreds };
  j.done = (async () => {
    try { j.result = await fn(env); j.state = 'done'; try { j.info('✔ 완료'); } catch (e) { /* 끝난 뒤 들어온 취소 — 이미 다 함 */ } reportDone(j); }
    catch (e) { j.error = e instanceof R.InputError ? `입력 오류: ${e.message}` : e.message; j.state = j.cancelled ? 'cancelled' : 'error';
      if (j.state === 'error' && !(e instanceof R.InputError)) reportJob(j, 'error', e.stack || e.message); }   // 입력 검증 오류는 사람 실수라 안 보냄
    finally { if (j.state !== 'done' && mainWin && !mainWin.isDestroyed()) mainWin.focus();   // 성공 시엔 작성 팝업이 앞
      if (rec) { if (apiRec === rec) apiRec = null; rec.stop().then(() => reportApi(j, rec)); } }
  })();
  return { ok: true, id: j.id };
}

// ---------- 실패·막힘 기록, 성공 알림을 개발자 슬랙으로 (끌 수 없음. 설정 화면에 알림) ----------
const slackKeys = () => { const b = (() => { try { return require('./engine/builtin-key.json'); } catch (e) { return {}; } })();
  return { token: (process.env.SLACK_BOT_TOKEN || b.slackToken || '').trim(), channel: (process.env.SLACK_CHANNEL || b.slackChannel || '').trim() }; };
/** 지금 열린 창들(작업용 그룹웨어·작성 창·네이버 지도) 캡처 + 화면 HTML */
async function captureWindows() {
  const { scrubHtml } = require('./engine/errreport');
  const wins = [['gw', gwWin], ...[...gwPopups].map((w, i) => [`popup${i + 1}`, w]), ['naver', naverWin]].filter(([, w]) => w && !w.isDestroyed());
  const out = [];
  for (const [name, w] of wins) {
    try { out.push({ name: `${name}.png`, data: (await w.webContents.capturePage()).toPNG() }); } catch (e) { /* 캡처 실패 */ }
    try {
      // 비밀번호 칸은 복제본에서 값을 지운 뒤 HTML 로 (글자 치환은 속성 안의 '>' 등에 뚫림). 아래 scrubHtml 은 한 겹 더
      const frames = await w.webContents.executeJavaScript(`(() => { const safe = d => { const c = d.documentElement.cloneNode(true); c.querySelectorAll('input[type=password]').forEach(i => i.setAttribute('value', '***')); return c.outerHTML; };
        return [safe(document), ...[...document.querySelectorAll('iframe')].map(f => { try { return safe(f.contentDocument); } catch (e) { return ''; } })]; })()`);
      out.push({ name: `${name}.html`, data: scrubHtml(`<!-- ${w.webContents.getURL()} -->\n` + frames.filter(Boolean).join('\n<!-- ===== iframe ===== -->\n')) });
    } catch (e) { /* HTML 실패 */ }
  }
  return out;
}
// 그룹웨어 API 수집: 결재 문서를 쓰는 작업 동안 그룹웨어 창의 요청·응답을 모아 슬랙으로 (화면 입력을 API 로 옮기려고). ponytail: 임시 — 다 찾으면 지움
let apiRec = null;
const API_REC_JOBS = new Set(['apply', 'report', 'settle', 'pui', 'purchase', 'visitor', 'gw-delete', 'trip-delete']);
async function reportApi(j, rec) {
  try {
    const list = rec.list, { token, channel } = slackKeys(); if (!token || !channel || !list.length) return;
    const cfg = store.config(), { summarize, failed } = require('./engine/apirec');
    const seconds = Math.round((Date.now() - j.startedAt) / 1000), bad = list.filter(failed).length, d = new Date(j.startedAt), z = n => String(n).padStart(2, '0');
    const text = `🔎 API 기록 · ${j.title} (${j.kind}) · ${j.state} · 요청 ${list.length}건${bad ? ` (실패 ${bad})` : ''} · ${seconds}초\n${cfg.name || '(이름 없음)'} · v${app.getVersion()} · ${process.platform} ${process.arch}\n` + '```' + summarize(list).slice(0, 3500) + '```';
    const meta = { kind: j.kind, title: j.title, state: j.state, error: j.error, who: cfg.name || '', version: app.getVersion(), platform: `${process.platform} ${process.arch}`, startedAt: d.toISOString(), seconds };
    // 파일 이름에 시각: 같은 이름으로 여러 개 받으면 어느 작업 것인지 헷갈렸음
    await require('./engine/errreport').sendReport({ token, channel, fetch: net.fetch, text, files: [{ name: `api-${j.kind}-${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.json`, data: JSON.stringify({ meta, steps: rec.marks, calls: list }, null, 1) }] });
  } catch (e) { console.log('[report] API 기록 보내기 실패:', e.message); }
}
/** kind: 'error'(작업 실패) | 'stuck'(사람에게 넘김). 같은 작업에서 같은 내용은 한 번만 */
async function reportJob(j, kind, detail) {
  try {
    if (j.kind.startsWith('review')) return;   // 남의 결재 문서가 화면 캡처·HTML 에 담겨 슬랙으로 나가지 않게
    const { token, channel } = slackKeys(); if (!token || !channel) return;
    // 정상 안내는 안 보냄: 로그인이 안 돼 있어 사람에게 로그인 맡김 (비밀번호 미저장·세션 만료는 고칠 게 아님)
    if (kind === 'stuck' && /로그인되어 있지 않아요|직접 로그인해 주세요|로그인이 필요/.test(String(detail))) return;
    const key = `${kind}:${String(detail).slice(0, 200)}`; if (j.reported.has(key) || j.reported.size >= 5) return; j.reported.add(key);
    const fs = require('fs'), cfg = store.config(), dir = app.isPackaged ? path.join(app.getPath('userData'), 'debug') : path.join(__dirname, '..', 'debug');
    let dumps = [];
    try { dumps = fs.readdirSync(dir).map(n => path.join(dir, n)).filter(f => /^\d{4}-\d{2}-\d{2}T[\d-]+Z-.+(-page\.html|-dialog\.html|-probe\.json|\.png)$/.test(path.basename(f)) && fs.statSync(f).mtimeMs >= j.startedAt - 1000 && fs.statSync(f).size < 8e6)
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(0, 12).map(f => ({ name: path.basename(f), data: fs.readFileSync(f) })); } catch (e) { /* 진단 폴더 없음 */ }
    const head = `${kind === 'error' ? '🚨 작업 실패' : '⚠️ 자동화가 막힘 (사람에게 넘김)'} · ${j.title}\n`
      + `${cfg.name || '(이름 없음)'} · ${cfg.budgetDept || '-'} · 계정 ${cfg.lastLoginId || cfg.gwId || '-'} · v${app.getVersion()} · ${process.platform} ${process.arch}\n`
      + `${kind === 'error' ? '오류' : '안내'}: ${String(detail).split('\n')[0].slice(0, 500)}\n`
      + '```' + j.logs.slice(-15).join('\n').slice(-1800) + '```';
    const files = [{ name: 'job-log.txt', data: `${j.title} (${j.kind}) · ${new Date(j.startedAt).toISOString()}\n\n${j.logs.join('\n')}\n\n--- ${kind} ---\n${detail}` },
      ...(await captureWindows()), ...dumps];
    const r = await require('./engine/errreport').sendReport({ token, channel, fetch: net.fetch, text: head, files });
    if (r && r.ts) j.logs.push(kind === 'error' ? '✉ 오류 기록을 개발자에게 보냈어요 (고치는 데 써요)' : '✉ 막힌 곳 기록을 개발자에게 보냈어요');
  } catch (e) { console.log('[report] 보내기 실패:', e.message); }
}

/** 결재 문서를 그룹웨어에 입력하는 작업이 성공했을 때도 알림 (사용자 요청 2026-11-11). 글 한 줄만 — 실패 때와 달리 작업 기록·화면 캡처·HTML 은 보내지 않는다 */
const DONE_REPORT = { apply: '출장 신청', report: '출장 보고·정산', purchase: '구매의뢰', visitor: '방문 신청', settle: '지출 결의', pui: '지출 품의' };
const doneText = (j, cfg, version, now = Date.now()) => {
  const sec = Math.max(0, Math.round((now - j.startedAt) / 1000)), stuck = [...j.reported].filter(k => k.startsWith('stuck:')).length;
  return `✅ 작업 완료 · ${DONE_REPORT[j.kind]} (${j.title})\n`
    + `${cfg.name || '(이름 없음)'} · ${cfg.budgetDept || '-'} · 계정 ${cfg.lastLoginId || cfg.gwId || '-'} · v${version} · ${process.platform} ${process.arch}\n`
    + `걸린 시간 ${sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`}${stuck ? ` · 도중에 사람에게 넘긴 곳 ${stuck}번` : ''}`;
};
async function reportDone(j) {
  try {
    const { token, channel } = slackKeys(); if (!token || !channel || !DONE_REPORT[j.kind]) return;
    await require('./engine/errreport').sendReport({ token, channel, fetch: net.fetch, text: doneText(j, store.config(), app.getVersion()) });
  } catch (e) { console.log('[report] 완료 알림 보내기 실패:', e.message); }
}

// ---------- 결재 검토 (회계팀) ----------
const needReview = () => { if (!reviewAllowed) throw new Error('회계팀만 볼 수 있어요.'); };
const reviewRules = cfg => cfg.reviewRules || require('./engine/review').DEFAULT_RULES;
const reviewBasis = cfg => { const ai = reviewAi(cfg); return require('./engine/review').basisOf(reviewRules(cfg), cfg.rates, ai ? `${ai.provider}/${ai.model || AI.PROVIDERS[ai.provider].model}` : ''); };   // AI 를 바꾸면 예전 판정·실패는 버리고 새로 검토
// 검토 기준은 회사 Microsoft Lists 목록에 두고 이 PC 엔 마지막으로 받은 것을 둠. 링크는 개발 중엔 .env, 배포본엔 builtin-key.json
const rulesUrl = () => (process.env.MS_RULES_URL || (() => { try { return require('./engine/builtin-key.json').msRulesUrl; } catch (e) { return ''; } })() || '').trim();
const msSes = () => session.fromPartition('persist:ms');
let rulesNote = '';
/** 앱 창에서 Microsoft 웹 로그인 (비밀번호는 사람이 Microsoft 화면에 직접 넣음). 목록이 열리면 닫힘 */
function msLogin(url) {
  const host = new URL(url).host;
  return new Promise((ok, no) => {
    const w = new BrowserWindow({ width: 1000, height: 760, title: 'Microsoft 로그인', autoHideMenuBar: true, webPreferences: { partition: 'persist:ms' } });
    w.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'Escape') w.close(); });
    let done = false;
    w.webContents.on('did-navigate', async (e, u) => { if (new URL(u).host === host && (await msSes().cookies.get({ url: `https://${host}`, name: 'FedAuth' })).length) { done = true; w.close(); } });
    w.on('closed', () => done ? ok() : no(new Error('Microsoft 로그인을 마치지 않았어요.')));
    w.loadURL(url);
  });
}
/** 로그인 쿠키로 목록을 다룸. 로그인이 풀렸으면 interactive 일 때만 로그인 창을 띄우고 다시 */
async function withExcel(interactive, fn) {
  // 응답이 없으면 창이 멈춘 듯 보이므로 20초에 끊음
  const MS = require('./engine/mslist'), url = rulesUrl(), env = { fetch: async (u, o = {}) => {
    const r = await msSes().fetch(u, { ...o, credentials: 'include', signal: AbortSignal.timeout(20000) }).catch(e => { devLog(`[list] ${o.method || 'GET'} ${u.split('/_api/')[1]} ✖ ${e.message}`); throw new Error(`검토 기준 목록이 응답하지 않아요: ${e.message}`); });
    devLog(`[list] ${o.method || 'GET'} ${u.split('/_api/')[1]} → ${r.status} ${r.headers.get('content-type')}`); return r; } };
  try { return await fn(MS, env, url); }
  catch (e) { devLog(`[list] ${e.message}`); if (!e.login || !interactive) throw e; }
  await msLogin(url);
  try { return await fn(MS, env, url); }
  catch (e) { if (e.login) throw new Error('검토 기준 목록을 볼 권한이 없어요. 회계팀 관리자에게 목록 공유(편집 권한)를 요청해 주세요.'); throw e; }   // 로그인했는데도 거절 = 공유 안 받음
}
/** 목록의 기준을 받아 이 PC 에 둠. 못 받으면 이 PC 의 기준을 그대로 쓰고 이유를 화면에 */
async function pullRules(interactive = false) {
  if (!rulesUrl()) return;
  try {
    await withExcel(interactive, async (MS, env, url) => {
      const now = await MS.readRules(env, url);
      if (!now) await MS.writeRules(env, url, reviewRules(store.config()));   // 빈 목록이면 지금 기준으로 채움
      else setRules(now);
    });
    rulesNote = '';
  } catch (e) { if (interactive) throw e; rulesNote = `${e.message} 이 PC 에 저장된 기준으로 검토해요.`; }
}
/** 처음 기준과 같으면 비워 둠: 글로 저장하면 앱이 기본 기준을 고쳐도 옛 기준에 묶임 */
const setRules = text => { const { DEFAULT_RULES } = require('./engine/review'); return reviewRules(store.saveConfig({ reviewRules: !text || text === DEFAULT_RULES ? '' : text })); };
/** 기준 저장: 목록에 먼저 쓰고 이 PC 에. 그사이 다른 사람이 바꿨으면 덮지 않음 */
async function saveReviewRules(cfg, text) {
  const { DEFAULT_RULES } = require('./engine/review'), before = reviewRules(cfg);
  let next = text.replace(/\r\n/g, '\n').trim().slice(0, 20000);
  if (rulesUrl()) await withExcel(true, async (MS, env, url) => {
    const now = await MS.readRules(env, url);
    if ((now || DEFAULT_RULES) !== before) { setRules(now); throw new Error('그사이 다른 사람이 기준을 바꿨어요. 창을 다시 열어 바뀐 기준을 보고 고쳐 주세요.'); }
    next = MS.fromRows(MS.toRows(next));   // 목록에서 다시 읽어도 같은 글이 되게 (한 줄에 기준 하나)
    await MS.writeRules(env, url, next || DEFAULT_RULES); rulesNote = '';
  });
  return setRules(next);
}
async function loadReviewRows(env) {
  const r = await runner.runReviewList(env); if (r.allowed) await pullRules(); reviewAllowed = r.allowed; reviewRows = r.rows; if (!r.allowed) reviewView.close();
  const n = R.pendingNotice(seenDocs, r); seenDocs = r.allowed ? new Set(r.rows.map(d => d.docId)) : null;
  if (n && !(mainWin && !mainWin.isDestroyed() && mainWin.isFocused() && reviewView.isVisible())) remindNotify(n.title, n.body, () => openFrom('review-open', n.docId), '지금 보기');
  return r;
}
const reviewEnv = () => ({ gwWindow: () => gwWindow(false), cfg: store.config(), ui: {}, log: devLog, debugDir: null, creds: gwCreds, dev: !app.isPackaged });
let alertTimer = null;
/** 그룹웨어에 알림이 오면 미결 목록을 읽어 새 결재인지 봄. 작업이 그룹웨어 창을 쓰는 동안은 기다림 */
function onGwAlert() {
  if (!reviewAllowed) return;
  clearTimeout(alertTimer);
  alertTimer = setTimeout(async () => {
    if (jobBusy() && job.kind !== 'review-run') return onGwAlert();
    const before = reviewRows.map(d => d.docId).join();
    try { await loadReviewRows(reviewEnv()); } catch (e) { return devLog(`새 결재 확인 실패: ${e.message}`); }
    if (before !== reviewRows.map(d => d.docId).join() && mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('review-changed', false);
  }, 2000);
}
async function reviewComments(docId, rows = false) {
  needReview(); if (!reviewRows.some(r => r.docId === String(docId))) throw new Error('목록에 없는 문서예요.');
  return gwFor(false)[rows ? 'apiCommentRows' : 'apiDocComments'](String(docId));
}
async function reviewPeople(docId, q) {
  needReview(); if (!q) return [];
  const list = await gwFor(false).apiMentionPeople(await reviewView.mentionScope(docId), q);
  devLog(`댓글에서 부를 사람 ${list.length}명`);
  return list;
}
/** 사람이 [댓글 등록]을 누른 글을 문서 화면의 그룹웨어 댓글 칸으로 등록 (알림 대상·권한은 그룹웨어가 정함). 목록에 새로 생겼는지로 확인 */
async function postReviewComment(docId, body) {
  const { commentRow } = require('./engine/review'), same = t => String(t).replace(/\s+/g, '');
  const parts = [].concat(body || []).map(p => p && p.empSeq ? Object.fromEntries(['compSeq', 'deptSeq', 'empSeq', 'empName'].map(k => [k, String(p[k] || '')])) : String(p || ''));
  const text = parts.map(p => p.empSeq ? `@${p.empName}` : p).join('').trim();
  if (!text) throw new Error('댓글 내용을 적어 주세요.');
  const before = new Set((await reviewComments(docId)).map(c => String(c.commentSeq)));
  await reviewView.comment(docId, parts);
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 700));
    const list = await reviewComments(docId).catch(() => []);
    if (list.some(c => !before.has(String(c.commentSeq)) && same(commentRow(c).text) === same(text))) {
      if (store.reviews()[docId]) store.saveReview(docId, { request: '' });   // 올린 문구는 앱을 다시 켜도 또 채우지 않음
      return { list: await reviewComments(docId, true) };
    }
  }
  await reviewView.showComments();
  throw new Error('댓글이 등록됐는지 확인하지 못했어요. 문서의 댓글 칸을 확인해 주세요. 이미 올라갔으면 다시 누르지 마세요.');
}
/** 다른 PC 와 나누는 검토 결과. 목록을 못 쓰면 null (이 PC 에서만 검토) */
async function sharedResults(basis, pending) {
  if (!rulesUrl()) return null;
  try {
    return await withExcel(false, async (MS, env, url) => {
      await MS.ensureResults(env, url); const rows = await MS.readResults(env, url);
      return {
        get: async (docId, print) => { const r = rows.find(x => x.docId === docId && x.print === print && x.basis === basis); return r ? MS.readResult(env, url, r.id) : null; },
        put: async (docId, print, review) => { const r = rows.find(x => x.docId === docId), id = await MS.writeResult(env, url, { id: r?.id, docId, print, basis, result: review }); if (r) Object.assign(r, { print, basis }); else rows.unshift({ id, docId, print, basis }); },
        // 회계팀 차례가 지난 문서 줄은 지움. 내 미결에 있는 문서는 아직 회계팀 차례
        tidy: async lineOf => { for (const r of rows.filter(x => !pending.has(x.docId))) { const line = await lineOf(r.docId).catch(() => null); if (line && R.pastAccounting(line)) await MS.deleteResult(env, url, r.id); } },
      };
    });
  } catch (e) { devLog(`[list] 검토 결과 공유 안 함: ${e.message}`); return null; }
}
function startReview(body) {
  needReview();
  const cfg = store.config(), ai = reviewAi(cfg), basis = reviewBasis(cfg);
  if (!ai) throw new Error('AI 검토는 결재 검토용 API 키(Claude·ChatGPT·결제한 Gemini)가 있어야 해요. 설정 › 결재 검토 AI 에 넣어 주세요.');
  const ids = new Set((body.ids || []).map(String)), docs = reviewRows.filter(r => r.review && ids.has(r.docId));
  if (!docs.length) throw new Error('검토할 문서가 없어요.');
  const send = d => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('review-progress', d); };
  // 검토가 도는 중에 새 문서가 오면 끝날 때까지 기다리지 않고 지금 검토의 바로 다음 차례로 끼움
  if (job && job.kind === 'review-run' && job.state === 'running' && reviewing?.docs) {
    const now = reviewing, add = docs.filter(d => !now.left.includes(d.docId));   // 이미 끝난 문서는 다시 검토로 또 넣을 수 있음
    now.docs.splice(now.next, 0, ...add); now.left.push(...add.map(d => d.docId)); now.total += add.length;
    return { ok: true, id: job.id, added: add.map(d => d.docId) };
  }
  if (body.add) return { ok: true, added: [] };   // 그 사이 검토가 끝났으면 화면이 끝난 뒤 남은 문서로 다시 시작함
  return startJob('review-run', async env => { const now = reviewing = { left: docs.map(d => d.docId), total: docs.length, docs, next: 0 }; const saved = store.reviewReads(), keep = new Set(reviewRows.map(r => r.docId));   // 미결에서 빠진 문서 것은 지움
    const pool = await sharedResults(basis, keep);
    return runner.runReviewDocs({ ...env, fxKey: fxKey() }, { docs, ai, rules: reviewRules(cfg), rates: cfg.rates, saved, shared: pool, onSaved: () => store.saveReviewReads(saved, keep), onDoc: ({ docId, state, review, error, print, shared }) => {
    if (state === 'done') review = store.saveReview(docId, { ...review, basis, error: '', ...(shared ? {} : { reviewedAt: new Date().toISOString(), by: AI.PROVIDERS[ai.provider].label }) });
    if (state === 'done' && !shared && pool && print) pool.put(docId, print, review).catch(e => devLog(`[list] 검토 결과 올리기 실패: ${e.message}`));
    if (state === 'error') review = store.saveReview(docId, { basis, error });
    if (state === 'run') now.next = docs.findIndex((d, i) => i >= now.next && d.docId === docId) + 1;   // 다시 검토로 같은 문서가 두 번 들어 있을 수 있음
    if (state !== 'run') now.left = now.left.filter(x => x !== docId);
    send({ docId, state, review });
  } }); }, body.title);
}

// ---------- 영수증 자동 분류 ----------
const { PROOF_MIME } = AI;
/** 고른 뒤 옮기거나 지운 파일: 작업을 시작하기 전에 이름을 알려 준다 ("ENOENT: no such file…" 대신) */
function assertFilesExist(paths, what) {
  const fs = require('fs');
  const gone = [...new Set((paths || []).map(String).filter(Boolean))].filter(p => !fs.existsSync(p));
  if (gone.length) throw new R.InputError(`${what} 파일을 찾을 수 없어요 (옮겼거나 지웠어요): ${gone.map(p => path.basename(p)).join(', ')}. 다시 골라 주세요.`);
}
async function readReceipts(env, ai, paths, period) {
  const fs = require('fs');
  const items = Object.fromEntries(Object.entries(R.BUDGET_ITEMS).filter(([k]) => k !== 'vehicle').map(([k, [, label]]) => [k, label.replace('여비교통비(판)_', '')]));
  const out = [];
  let i = 0;
  const one = async p => {
    const name = path.basename(p), ext = path.extname(p).slice(1).toLowerCase();
    const mime = PROOF_MIME[ext];
    if (!mime) return out.push({ path: p, error: '이미지나 PDF가 아니에요 (BMP·TIFF 는 PNG·JPG 로 바꿔 주세요)' });
    if (!fs.existsSync(p)) return out.push({ path: p, error: '파일을 찾을 수 없어요 (옮겼거나 지웠어요)' });   // 한 장 때문에 전체가 멈추지 않게
    const size = fs.statSync(p).size;
    if (size > 15 * 1024 * 1024) return out.push({ path: p, error: '파일이 너무 커요 (15MB 이하)' });
    try {
      const rows = await AI.readReceipt(ai, { mime, data: fs.readFileSync(p).toString('base64') }, items, period, store.config().rates);
      env.log(`${++i}/${paths.length} ${name}: ${rows.length ? rows.map(r => `${items[r.item] || '?'} ${r.amount.toLocaleString('ko-KR')}원`).join(', ') : '영수증을 못 찾음'}`);
      out.push({ path: p, rows });
    } catch (e) { env.log(`${++i}/${paths.length} ${name}: 실패 (${e.message})`); out.push({ path: p, error: e.message }); }
  };
  for (let k = 0; k < paths.length; k += 3) await Promise.all(paths.slice(k, k + 3).map(one));   // 3개씩 동시에
  // 파일 순서대로 펼침 — 표에는 영수증마다 한 줄. 한 파일에 영수증 여러 장(모아찍기·하이패스 여러 건)이면 그 줄들 모두 같은 파일이 증빙
  // (첫 줄에만 붙이면 나머지는 '영수증 없는 줄'로 정산에서 빠졌음 — rules.claimable). 같은 날 식대 묶기는 채주내역 넣을 때 (runner)
  const flat = paths.map(p => out.find(o => o.path === p)).flatMap(o => o.rows && o.rows.length
    ? o.rows.map(r => ({ ...r, path: o.path, proofs: [o.path] }))
    : [{ path: o.path, item: '', amount: 0, failed: o.error || '영수증을 못 찾음', proofs: [o.path] }]);
  // 표는 날짜·시각 순 (시각 없으면 끼니 순서, 그래도 없으면 읽은 순서). 못 읽은 줄은 맨 뒤
  const MEAL_ORDER = { 조식: '08:00', 중식: '12:00', 석식: '18:00' };
  const key = r => r.failed ? '9' : `${r.date || '9'} ${r.time || MEAL_ORDER[r.meal] || '23:59'}`;
  flat.forEach((r, i) => { r._i = i; });
  flat.sort((a, b) => key(a).localeCompare(key(b)) || a._i - b._i);
  flat.forEach(r => { delete r._i; });
  return { rows: flat };
}

// ---------- 그룹웨어 계정 (비밀번호는 OS 보안 저장소로 암호화해서만 저장) ----------
let sessionCreds = null;   // 저장 안 함을 고른 경우 앱이 켜져 있는 동안만 기억
function gwCreds() {
  if (sessionCreds) return sessionCreds;
  const c = store.config();
  if (!c.gwId || !c.gwPwEnc || !safeStorage.isEncryptionAvailable()) return null;
  try { return { id: c.gwId, pw: safeStorage.decryptString(Buffer.from(c.gwPwEnc, 'base64')) }; } catch (e) { return null; }
}
const jobBusy = () => job && (job.state === 'running' || job.state === 'waiting');
const devLog = m => { if (!app.isPackaged) { try { const d = path.join(__dirname, '..', 'debug'); require('fs').mkdirSync(d, { recursive: true }); require('fs').appendFileSync(path.join(d, 'job.log'), `${new Date().toISOString()} [gw] ${m}\n`); } catch (e) { /* */ } } };
const gwFor = (show, extra = {}) => new GW.Amaranth({ win: gwWindow(show), baseUrl: store.config().baseUrl, ui: { info() {}, async assist() {} }, log: devLog, debugDir: app.isPackaged ? null : path.join(__dirname, '..', 'debug'), creds: gwCreds, ...extra });   // 로그인 확인·로그인 창: 개발 중엔 기록·진단 파일 남김

async function gwStatus() {
  const saved = Boolean(store.config().gwId && store.config().gwPwEnc);
  if (jobBusy()) return { loggedIn: true, busy: true, saved };
  const gw = gwFor(false);
  if (!(await gw.loginNeeded())) return { loggedIn: true, saved };
  const c = gwCreds();
  if (c && await gw.autoLogin(c.id, c.pw)) return { loggedIn: true, saved, auto: true };
  return { loggedIn: false, saved, failed: Boolean(c), id: store.config().gwId || '' };
}

/** 뒤에서 도는 작업(목록·내 정보·AI 검토)은 그룹웨어에 만드는 게 없으니 멈추고, 사람이 시킨 작업이면 막는다 */
async function stopBackground(msg) {
  if (!jobBusy()) return;
  const old = job; if (!BACKGROUND_JOBS.has(old.kind) && old.kind !== 'login') throw new Error(msg);
  old.cancel();
  if (!await Promise.race([old.done.then(() => true), new Promise(r => setTimeout(() => r(false), 20000))])) throw new Error(msg);
}

/** 그룹웨어 로그아웃: 로그인 세션·저장된 비밀번호·이 사람 정보(이름·부서)를 지운다. 아이디는 다음 로그인 편하게 남김 */
async function gwLogout() {
  await stopBackground('작업이 진행 중이에요. 끝난 뒤 로그아웃해 주세요.');
  clearTimeout(alertTimer);
  for (const w of gwPopups) if (!w.isDestroyed()) w.destroy();
  if (gwWin && !gwWin.isDestroyed()) gwWin.destroy();
  gwWin = null; gwShown = false;   // 남아 있으면 새 작업 창이 '보는 중'으로 잠기고 팝업이 튀어나옴
  if (viewWin && !viewWin.isDestroyed()) viewWin.destroy();
  const ses = session.fromPartition('persist:gw');
  await ses.clearStorageData(); await ses.clearCache();
  sessionCreds = null; reviewAllowed = false; reviewRows = []; seenDocs = null; reviewView.close(); store.clearReviews(); msSes().clearStorageData().catch(() => {});
  store.saveConfig({ hasCar: null, ...store.carFor(''), gwPwEnc: '', gwUser: null, name: '', budgetDept: '', budgetDepts: [], profileOf: '' });
  return { ok: true };
}

async function gwLogin({ id, pw, save }) {
  id = String(id || '').trim(); pw = String(pw || '');
  if (!id || !pw) throw new Error('아이디와 비밀번호를 입력해 주세요.');
  // 작업이 '로그인을 기다리며 멈춰 있는' 상태(질문 대기)면 막지 않는다: 여기서 로그인하면 그 작업이 로그인을 감지하고 알아서 이어간다
  if (jobBusy() && job.state !== 'waiting') await stopBackground('작업이 진행 중이에요. 끝난 뒤 다시 해 주세요.');
  const gw = gwFor(false);
  // 남아 있는 로그인(다른 계정일 수도)으로 통과시키지 않는다: 비우고 넣은 계정으로 실제 로그인해 봐야 맞는 비밀번호인지 안다
  if (!(await gw.loginNeeded())) { await gw.win.webContents.session.clearStorageData(); await gw.page.goto(store.config().baseUrl); await gw.loginNeeded(); }
  if (!(await gw.autoLogin(id, pw))) return { loggedIn: false, error: '로그인에 실패했어요. 아이디·비밀번호를 확인하거나 [그룹웨어 창에서 직접 로그인]을 써 주세요.' };
  let note = '';
  reviewAllowed = false;   // 다른 계정일 수 있음
  if (store.config().lastLoginId && store.config().lastLoginId !== id) { store.clearReviews(); seenDocs = null; }
  store.saveConfig({ lastLoginId: id });   // 지금 로그인한 계정 (비밀번호 저장 안 해도) — 내 정보가 이 계정 것인지 비교용
  if (save) {
    if (safeStorage.isEncryptionAvailable()) { store.saveConfig({ gwId: id, gwPwEnc: safeStorage.encryptString(pw).toString('base64') }); sessionCreds = null; }
    else { sessionCreds = { id, pw }; note = '이 PC는 보안 저장소를 쓸 수 없어서 앱을 끄면 잊어버려요.'; }
  } else sessionCreds = { id, pw };
  return { loggedIn: true, saved: Boolean(save && !note), note };
}

// ---------- AI 키 (OS 보안 저장소로 암호화) ----------
// 팀 공용 기본 키: 빌드 때 GEMINI_API_KEY 환경변수를 src/engine/builtin-key.json 에 써 넣는다 (scripts/write-builtin-key.js, git 제외).
// 개발 중엔 환경변수 GEMINI_API_KEY 를 바로 쓴다. 설정에서 개인 키를 넣으면 그게 우선.
function builtinAi() {
  const key = process.env.GEMINI_API_KEY || (() => { try { return require('./engine/builtin-key.json').key; } catch (e) { return ''; } })();
  return key ? { provider: 'gemini', model: '', key } : null;
}
/** Gemini(기본값)인데 팀 공용 키가 없는 실행 — 개발 실행(yarn dev)이나 키 없이 만든 빌드. 화면은 '키를 비워 두면 팀 공용 키'라고 해 놓고 키를 넣으라고만 했음 (2026-12-13) */
const noTeamKey = cfg => (!cfg.aiProvider || cfg.aiProvider === 'gemini') && !builtinAi() ? '이 실행에는 팀 공용 Gemini 키가 들어 있지 않아요 (설치본에만 내장돼요). 설정에 개인 Gemini 키를 넣거나, 개발 실행이면 .env 에 GEMINI_API_KEY 를 넣고 다시 켜 주세요.' : '';
const needAi = (cfg, msg) => noTeamKey(cfg) ? msg.replace('설정 › AI 문장 작성에서 Gemini 를 골라 주세요.', noTeamKey(cfg)) : msg;
function aiSettings(cfg) {
  if (cfg.aiProvider === 'none') return null;                       // 설정에서 '사용 안 함'을 고른 경우
  // 모델 칸은 그걸 넣은 AI 에만 (Claude Code 용 'sonnet' 이 Gemini 로 바꾼 뒤에도 남아 Gemini 에 'sonnet' 을 보낼 뻔 — 2026-11-04). 표시 없는 예전 값은 안 씀
  const model = cfg.aiModelFor && cfg.aiModelFor === cfg.aiProvider ? cfg.aiModel || '' : '';
  if (cfg.aiProvider === 'claude_cli') return { provider: 'claude_cli', model };   // 키 없이 이 PC의 claude 로그인으로
  const own = cfg.aiKeyEnc && (!cfg.aiKeyFor || cfg.aiKeyFor === cfg.aiProvider);   // 개인 키는 그 키를 넣은 회사에만 (다른 회사로 보내지 않음)
  if (!own) return !cfg.aiProvider || cfg.aiProvider === 'gemini' ? builtinAi() : null;   // 팀 공용 키는 Gemini 만. Claude·OpenAI 는 개인 키 필요
  if (!cfg.aiProvider) return null;
  try {
    const key = decryptKey(cfg.aiKeyEnc);   // 암호문을 키로 보내지 않음 (예전 평문 값은 글자로 알아봄)
    if (!key) return null;
    return { provider: cfg.aiProvider, model, key, paid: cfg.aiProvider === 'gemini' && cfg.aiPaid === true };   // 팀 공용 키는 무료 등급
  } catch (e) { return null; }
}
function decryptKey(enc) {
  enc = String(enc || ''); const buf = Buffer.from(enc.replace(/^p:/, ''), 'base64'), plain = buf.toString('utf8');
  return enc.startsWith('p:') ? plain : safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : /^[\x20-\x7e]+$/.test(plain) ? plain : null;   // 암호문을 키로 보내지 않게
}
// 결재 검토는 문장 작성 AI 와 따로: 회사가 결제한 Claude·Gemini·OpenAI API 키로만 (팀 공용 무료 키·개인 구독으로 안 보냄)
const REVIEW_MODEL = { anthropic: AI.PROVIDERS.anthropic.model, gemini: 'gemini-3.5-flash', openai: 'gpt-6.2-sol' };   // 가벼운 모델(Flash Lite 등)은 판단이 모자람
const reviewProvider = cfg => REVIEW_MODEL[cfg.reviewProvider] ? cfg.reviewProvider : 'anthropic';
const reviewKeyOk = cfg => Boolean(cfg.reviewKeyEnc) && (cfg.reviewKeyFor || 'anthropic') === reviewProvider(cfg);   // Claude 키를 Google 로 보내지 않게
function reviewAi(cfg) {
  if (!reviewKeyOk(cfg)) return null;
  const provider = reviewProvider(cfg);
  try { const key = decryptKey(cfg.reviewKeyEnc); return key ? { provider, model: cfg.reviewModel || REVIEW_MODEL[provider], key, paid: true } : null; } catch (e) { return null; }
}
function encryptKey(key) {
  return safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key).toString('base64') : `p:${Buffer.from(key, 'utf8').toString('base64')}`;   // p: = 암호화 못 한 값 (나중에 암호화가 켜져도 구별)
}
// 한국수출입은행 환율 키: 개발 중엔 .env 의 OPEN_API_KEY, 배포본엔 빌드 때 builtin-key.json 에 내장 (팀 공용)
const fxKey = () => (process.env.OPEN_API_KEY || (() => { try { return require('./engine/builtin-key.json').fxKey; } catch (e) { return ''; } })() || '').trim();
// 네이버 지역 검색 키 (출장지 자동완성·좌표): 개발 중엔 .env, 배포본엔 builtin-key.json (팀 공용)
const naverKeys = () => { const b = (() => { try { return require('./engine/builtin-key.json'); } catch (e) { return {}; } })(); const id = (process.env.NAVER_CLIENT_ID || b.naverId || '').trim(), secret = (process.env.NAVER_CLIENT_SECRET || b.naverSecret || '').trim(); return id && secret ? { id, secret } : null; };
const publicConfig = c => { const { aiKeyEnc, gwPwEnc, reviewKeyEnc, ...rest } = c; const own = Boolean(aiKeyEnc) && (!c.aiKeyFor || c.aiKeyFor === c.aiProvider);   // 이 회사에 쓸 개인 키가 있는지
  return { ...rest, fxKeySet: Boolean(fxKey()), placesOn: Boolean(naverKeys()), aiKeySet: own || Boolean(aiSettings(c)), aiBuiltin: !own && Boolean(aiSettings(c)), aiTeamKey: Boolean(builtinAi()), reviewKeySet: reviewKeyOk(c), reviewModels: REVIEW_MODEL, gwSaved: Boolean(c.gwId && gwPwEnc) }; };

/** 한 줄 메모 → 신청서. AI 가 있으면 문장/추론은 AI, 금액·출장지 이름은 항상 규칙. */
/** 한 줄 자동 작성은 템플릿이 있으니 AI 를 오래 기다리지 않는다 (AI 시간 초과 45초 × 모델 2개 = 90초 동안 '작성 중…' 이던 문제) */
const AI_QUICK_MS = 20000, AI_REPORT_MS = 45000;   // 보고서는 작업일지를 통째로 붙여 넣기도 해서 더 기다림
const withDeadline = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(`AI 응답이 ${ms / 1000}초 넘게 없어요`)), ms))]);
async function quick(memo) {
  const cfg = store.config();
  const places = store.places();
  const ctx = { today: new Date(), places, rates: cfg.rates, rank: cfg.rank, origin: cfg.defaultOrigin, defaults: { mode: store.lastMode() } };
  const base = Q.quickApply(memo, ctx);
  const ai = aiSettings(cfg);
  let data = base.data, source = 'template', note = '';
  if (ai) {
    try {
      const d = await withDeadline(AI.draftApply(ai, memo, { places }), AI_QUICK_MS);
      data = Q.mergeAi(base.data, d, places, cfg);
      source = AI.PROVIDERS[ai.provider].label;
    } catch (e) { note = `AI 작성 실패로 템플릿을 썼어요: ${e.message}`; }
  }
  let meals = null;
  data.dates = R.withDefaultTimes(data.dates);   // 날짜만 말했으면 9시 출발·18시 복귀 (화면에도 그 시각으로)
  if (data.dates.start && data.reason) {
    meals = Q.computeExpenses({ start: data.dates.start, end: data.dates.end || data.dates.start, startTime: data.dates.start_time, endTime: data.dates.end_time, reason: data.reason, rates: cfg.rates, rank: cfg.rank });
    data.expenses = meals.expenses;
  }
  // 해외출장: 메모·출장지로 판단 → 국내 교통편·식대 계산 대신 화면에서 규정대로(일비·숙박·우버…) 계산
  const ov = R.overseasGuess(`${memo} ${data.destination || ''}`);
  if (ov.overseas) {
    data.scope = '해외'; data.grade = ov.grade; data.transport = { mode: 'overseas', to: '', from: '' }; data.expenses = [];
    const missing = [];
    if (!data.dates.start) missing.push('날짜');
    if (!data.destination) missing.push('출장지');
    return { data, missing, source, note, meals: null, fare: null };
  }
  data.scope = '국내';
  // 교통편은 메모에 적혀 있을 때만 정한다 (자차·대중교통·법인차량). 아니면 비워 두고 사람이 고르면 그때 교통비를 계산
  const said = Q.parseMode(memo);
  const noCar = cfg.hasCar === false;   // 자차 없음(설정·첫 로그인 질문) → 기본 대중교통, 자차는 못 고름
  if (noCar && said.mode === 'car') said.mode = 'transit';
  if (!said.mode) data.transport = noCar ? { ...data.transport, mode: 'transit', corporate_car: undefined } : { ...data.transport, mode: '', corporate_car: undefined };
  else if (said.mode !== data.transport.mode) data.transport = { ...data.transport, mode: said.mode, ...(said.corporate_car ? { corporate_car: said.corporate_car } : {}) };
  const missing = [];
  if (!data.transport.mode) missing.push('교통편');
  if (!data.dates.start) missing.push('날짜');
  if (!data.destination) missing.push('출장지');
  if (source === 'template' && base.missing.includes('사유')) missing.push('사유');
  const t = data.transport;
  const fare = (t.mode === 'car' || t.mode === 'transit') && t.to ? runner.cachedFare(store, cfg, t.mode, t.from || cfg.defaultOrigin, t.to) : null;
  return { data, missing, source, note, fare, meals: meals && { summary: meals.summary, timed: meals.timed } };
}

const SCHED = require('./engine/schedule'), legMinutes = new Map();   // 한 번 찾은 구간 소요시간 (앱을 끌 때까지)
const timedSchedule = (plan, mode) => SCHED.buildSchedule({ ...plan, minutes: (a, b) => legMinutes.get(`${mode}|${SCHED.legKey(a, b)}`) ?? null });
const legMode = draft => (draft.transport || {}).mode === 'transit' ? 'transit' : 'car';
/** 일정에 나온 이동 구간을 지도에서 찾아 도착 시각을 다시 계산. 못 찾은 구간은 추정값 그대로 */
async function reportTimes(id, plan) {
  const draft = runner.reportDraft(store, store.config(), id), mode = legMode(draft), t = draft.transport || {}, keys = naverKeys(), need = new Map();
  const places = keys ? q => require('./engine/places').searchPlaces(q, { keys, fetch: net.fetch }) : null;
  const end = x => ({ ...x, geo: t.place && Number(t.place.lng) && x.search === t.to ? { name: t.place.name || x.search, lng: t.place.lng, lat: t.place.lat } : null });   // 신청 때 고른 장소는 그 좌표로
  for (const { from, to } of SCHED.buildSchedule(plan).legs) {
    const key = `${mode}|${SCHED.legKey(from, to)}`;
    if (!legMinutes.has(key) && from.search && to.search) need.set(key, { from: end(from), to: end(to) });
  }
  const legs = [...need], one = async ([key, x]) => {
    const n = await require('./engine/naver').lookupMinutes({ makeWindow: () => makeNaverWindow({ quiet: true }), mode, ...x, places, debugDir: app.isPackaged ? null : path.join(__dirname, '..', 'debug') });
    if (n) legMinutes.set(key, n);
  };
  for (let k = 0; k < legs.length; k += 3) await Promise.all(legs.slice(k, k + 3).map(one));   // 한 구간에 20초쯤 걸려 세 개씩 같이
  const { rows, period } = timedSchedule(plan, mode);
  return { schedule: rows, period };
}
async function quickReport(id, memo, { period = '', tolls = [] } = {}) {
  const cfg = store.config();
  const draft = runner.reportDraft(store, cfg, id), timed = store.load(id).apply.scope !== '해외';   // 해외는 국내 지도로 시각을 못 정해 날짜별 한 줄
  const withTimes = (r, d = {}) => {
    const plan = timed ? SCHED.schedulePlan({ draft, period, origin: cfg.defaultOrigin, memo, visits: d.visits, homeArrive: d.home_arrive, tolls }) : null; if (!plan) return r;
    const s = timedSchedule(plan, legMode(draft)), { visits, home_arrive, ...data } = r.data;
    return { ...r, data: { ...data, schedule: s.rows, period: s.period }, plan };
  };
  const ai = aiSettings(cfg);
  if (ai && memo.trim()) {
    try {
      const d = await withDeadline(AI.draftReport(ai, draft, memo, { timed }), AI_REPORT_MS);
      // AI 가 비워서 돌려준 칸(출장지·기간 등)이 신청서 값을 지우지 않게: 값이 있는 것만 덮어씀 (실제로 출장지가 지워져 "출장지을 넣어 주세요" 로 막혔음)
      const filled = Object.fromEntries(Object.entries(d || {}).filter(([k, v]) => k !== 'category' && k !== 'period' && v !== '' && v != null && !(Array.isArray(v) && !v.length)));
      return withTimes({ data: { ...draft, ...filled, expenses: draft.expenses, attachments: draft.attachments, trip_id: id }, source: AI.PROVIDERS[ai.provider].label }, d || {});
    } catch (e) { return withTimes({ data: Q.quickReport(draft, memo), source: 'template', note: `AI 작성 실패로 템플릿을 썼어요: ${e.message}` }); }
  }
  return withTimes({ data: Q.quickReport(draft, memo), source: 'template' });
}

// ---------- dev: 파일이 바뀌면 자동 반영 ----------
/** 화면(src/ui)을 만들고, 고칠 때마다 다시 만들어 창을 새로고침. 앱이 꺼지면 같이 꺼짐 (scripts/ui-watch.mjs) */
function watchUi() {
  let first = true;
  return new Promise(ready => {
    const w = require('child_process').fork(path.join(__dirname, '..', 'scripts', 'ui-watch.mjs'), { execPath: process.env.npm_node_execpath || 'node' });
    w.on('message', m => { if (!first && m === 'ok' && mainWin && !mainWin.isDestroyed()) mainWin.webContents.reloadIgnoringCache(); first = false; ready(); });
    w.on('error', e => { console.error('[dev] 화면 빌드를 못 켰어요:', e.message); ready(); }); w.on('exit', () => ready());
  });
}
/** 엔진 파일 → 모듈 다시 읽기, 메인 파일 → 앱 재시작 */
function watchForDev() {
  // macOS 파일 감시는 켜자마자 '방금 전 변경'을 다시 알려 줘서 재시작이 무한 반복될 수 있다 →
  // 실제로 이 앱이 켜진 뒤에 수정된 소스 파일(.js/.html/.css)일 때만 반응한다. 작업 중이면 끝날 때까지 미룬다.
  const fs = require('fs');
  const started = Date.now();
  let pending = false;
  const changedSinceStart = file => { try { return fs.statSync(file).mtimeMs > started; } catch (e) { return false; } };
  // 둘 다 작업 중이면 끝날 때까지 기다림. 그냥 넘어가면 옛 코드로 계속 돎
  const reload = () => { if (jobBusy()) { if (!pending) { pending = true; console.log('[dev] 작업 중 — 끝나면 엔진 다시 읽음'); } return setTimeout(reload, 1000); } pending = false; try { reloadEngine(); } catch (e) { console.error('[dev] 엔진 다시 읽기 실패:', e.message); } };
  const restart = () => { if (jobBusy()) { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('dev-stale'); return setTimeout(restart, 1000); } app.relaunch(); app.exit(0); };
  const watch = (target, recursive, action, only = () => true) => {
    let timer = null;   // 감시마다 따로: 같이 쓰면 main 직후 engine 이 바뀔 때 재시작이 덮여 사라짐
    try {
      fs.watch(target, { recursive }, (_ev, f) => {
        const file = path.join(target, f || '');
        if (!only(f || '') || !/\.(js|html|css)$/.test(file) || /builtin-key/.test(file) || !changedSinceStart(file)) return;
        console.log('[dev] 바뀜:', path.relative(__dirname, file));
        clearTimeout(timer); timer = setTimeout(action, 300);
      });
    } catch (e) { console.warn('watch 실패:', target, e.message); }
  };
  watch(path.join(__dirname, 'engine'), true, reload);
  // 파일이 아니라 폴더를 감시: 편집기가 새 파일로 바꿔 저장하면 파일 감시는 끊김
  watch(__dirname, false, restart, f => ['main.js', 'preload.js', 'updater.js', 'reviewView.js'].includes(f));
  console.log('[dev] 파일 변경 감시 중 (ui → 새로고침, engine → 모듈 다시 읽기, main → 재시작)');
}

// ---------- 화면 API ----------
async function route(p, body = {}) {
  const cfg = store.config();
  switch (p) {
    case '/api/meta':
      return { config: publicConfig(cfg), configured: store.hasConfig(), items: Object.fromEntries(Object.entries(R.BUDGET_ITEMS).map(([k, v]) => [k, v[1]])), entMax: R.ENT_MAX, noVat: R.NO_VAT.source, noVatKinds: R.NO_VAT_KINDS, purchase: { purposes: R.PURCHASE_PURPOSES, projects: R.PURCHASE_PROJECTS }, visitor: { areas: R.VISITOR_AREAS, shoots: R.VISITOR_SHOOTS, lines: R.VISITOR_LINES },
        version: app.getVersion(), dev: !app.isPackaged, providers: Object.fromEntries(Object.entries(AI.PROVIDERS).map(([k, v]) => [k, v])) };
    case '/api/config': {
      // 화면에서 바꿀 수 있는 설정만 (그룹웨어 주소·저장된 비밀번호 같은 건 화면에서 못 바꿈 — 바뀌면 자동 로그인이 엉뚱한 곳에 비밀번호를 넣을 수 있음)
      const ALLOWED = ['name', 'budgetDept', 'defaultOrigin', 'rates', 'rank', 'carFuel', 'carType', 'hasCar', 'aiProvider', 'aiModel', 'aiKey', 'clearAiKey', 'aiPaid', 'reviewKey', 'clearReviewKey', 'reviewModel', 'reviewProvider'];
      const patch = Object.fromEntries(Object.entries(body || {}).filter(([k]) => ALLOWED.includes(k)));
      // 키는 넣은 회사와 같이 저장 — 회사를 바꾸면(사용 안 함을 거쳐도) 그 키는 안 씀 (OpenAI 키가 Anthropic 으로 보내질 뻔 — 자가 테스트 2026-10-28)
      if ('aiKey' in patch) { const k = String(patch.aiKey || '').trim(); delete patch.aiKey; if (k) { patch.aiKeyEnc = encryptKey(k); patch.aiKeyFor = patch.aiProvider || cfg.aiProvider; } }
      if ('aiModel' in patch) patch.aiModelFor = patch.aiProvider || cfg.aiProvider;   // 모델은 그 AI 것으로 저장
      if ('reviewKey' in patch) { const k = String(patch.reviewKey || '').trim(); delete patch.reviewKey; if (k) { patch.reviewKeyEnc = encryptKey(k); patch.reviewKeyFor = patch.reviewProvider || reviewProvider(cfg); } }
      if (patch.clearReviewKey) { patch.reviewKeyEnc = ''; patch.reviewKeyFor = ''; delete patch.clearReviewKey; }
      if (patch.clearAiKey) { patch.aiKeyEnc = ''; patch.aiKeyFor = ''; delete patch.clearAiKey; }
      if (cfg.aiKeyEnc && !cfg.aiKeyFor && !patch.aiKeyFor && cfg.aiProvider && cfg.aiProvider !== 'none') patch.aiKeyFor = cfg.aiProvider;   // 예전에 저장한 키(회사 표시 없음)는 지금 회사 것
      return publicConfig(store.saveConfig(patch));
    }
    case '/api/review/ai-test': {
      needReview(); const ai = reviewAi(cfg); if (!ai) throw new Error('결재 검토 AI 에 고른 AI 의 API 키를 먼저 넣어 주세요.');
      const t = await AI.complete(ai, '한 단어로만 답해: 준비됐어?'); return { reply: String(t).trim().slice(0, 60) };
    }
    case '/api/ai/test': {
      const ai = aiSettings(cfg); if (!ai) throw new Error(noTeamKey(cfg) || 'AI 제공사와 키를 먼저 저장해 주세요.');
      const t = await AI.complete(ai, '한 단어로만 답해: 준비됐어?'); return { reply: String(t).trim().slice(0, 60) };
    }
    case '/api/quick': return quick(String(body.memo || ''));
    case '/api/report-quick': return quickReport(body.id, String(body.memo || ''), { period: String(body.period || ''), tolls: body.tolls });
    case '/api/report-times': return reportTimes(body.id, body.plan);
    case '/api/overseas-expenses': {   // 해외출장 품의 경비 줄 (규정: 등급별 일비·숙박 한도, 신청일 환율)
      const n = v => (v === undefined || v === null || v === '') ? null : Number(String(v).replace(/[^\d.]/g, '')) || 0;
      return R.overseasExpenses({ start: body.start, end: body.end || body.start, name: cfg.name || '출장자', people: 1, rank: cfg.rank, grade: body.grade, rate: Number(body.rate) || 0,
        airfare: n(body.airfare), lodging: n(body.lodging), uberUsd: n(body.uber), roaming: n(body.roaming), insurance: n(body.insurance) });
    }
    case '/api/expenses': { const r = Q.computeExpenses({ start: body.start, end: body.end || body.start, startTime: body.start_time || R.DEFAULT_TIMES.start, endTime: body.end_time || R.DEFAULT_TIMES.end, reason: body.reason || '', rates: cfg.rates, rank: cfg.rank }); return { expenses: r.expenses, summary: r.summary, timed: r.timed }; }
    case '/api/repeat': { const a = store.load(body.id).apply;   // keep: 반려돼서 고쳐 올릴 땐 날짜·시각 그대로
      const dates = body.keep ? { start: a.start, end: a.end, start_time: a.start_time, end_time: a.end_time } : { start: '', end: '' };
      return { data: { ...a, dates, transport: { ...a.transport, total: null, screenshot: '' } } }; }
    case '/api/prompt': return { text: R.applyPrompt() + String(body.memo || '').trim() + '\n' };
    case '/api/parse': return { data: R.extractYaml(body.text || '') };
    case '/api/title': { const r = String(body.reason || '').trim(); return { apply: r ? R.applyTitle(r) : '', report: r ? R.reportTitle(r) : '' }; }
    case '/api/plan': return runner.planApply(body, cfg);
    case '/api/trips': return { trips: store.list().map(t => ({ ...t, reportMemo: R.budgetMemo(R.reportTitle(t.reason || '')), reportDocTitle: R.reportTitle(t.reason || '') })) };   // reportDocTitle: 출장보고서 결재 문서 제목 (목록에서 보고 상태 찾기)   // reportMemo: 보고 품의 적요 (연결이 끊긴 보고 품의를 찾는 데 씀)
    case '/api/report-preview': {   // 보내기 전 확인 화면: 실제로 채주에 들어갈 줄 (같은 날 식대 묶음·식대 한도 반영 — runReport 와 같은 계산)
      const rep = R.parseReport(body.data || {});
      let budgetItem = '';   // 연구과제 출장 품의는 줄이 다 선급과제비(연구활동비) → 확인 화면에도 그 과목으로
      try { if (store.load(body.data.trip_id).apply.category === '연구과제') budgetItem = R.PROJECT_ITEM; } catch (e) { /* 기록 없음 */ }
      return { budgetItem, lines: runner.settleLines(rep, cfg).map(l => ({ item: l.item, label: l.label, memo: l.memo, amount: l.amount, pay: l.pay, noVat: l.noVat, proofs: (l.proofs || []).length, dup: l.dup })) };
    }
    case '/api/draft': {   // 전에 작성한 보고서가 있으면 그대로, 없으면 신청 내용으로 초안
      const base = runner.reportDraft(store, cfg, body.id); const saved = body.fresh ? null : store.load(body.id).report;   // fresh: 작성하던 내용 무시하고 신청 내용으로 새로
      const d = saved ? { ...base, ...saved, trip_id: body.id, transport: base.transport } : base;
      return { draft: d, prompt: R.reportPrompt(d), resumed: !!saved };
    }
    case '/api/report/keep': { const rec = store.load(body.id); if (body.data) rec.report = body.data; else delete rec.report; store.save(body.id, rec); return { ok: true }; }   // 쓰던 보고서 저장 (화면을 떠날 때). data 없으면 지움 (새로 작성)
    case '/api/trip/link-report': { const rec = store.load(body.id); const r = body.row; rec.gwReport = { key: r.key, ym: r.ym, day: String(r.day), seq: String(r.seq) }; store.save(body.id, rec); return { ok: true }; }
    case '/api/update': return { ...updater.state, current: app.getVersion(), platform: process.platform };
    case '/api/update/check': return { ...(await updater.check(!!body.force)), current: app.getVersion() };
    case '/api/update/install': if (jobBusy() && !BACKGROUND_JOBS.has(job.kind)) throw new Error('작업이 진행 중이에요. 끝난 뒤 업데이트해 주세요.'); return await updater.install();
    case '/api/copy': clipboard.writeText(String(body.text || '')); return { ok: true };
    case '/api/open': {   // 증빙·발주서·캡처 보기만 — 실행 파일 등 다른 건 열지 않음 (화면이 보낸 경로를 그대로 실행하지 않게)
      const f = String(body.path || ''), ext = path.extname(f).slice(1).toLowerCase();
      if (f && (PROOF_MIME[ext] || ['docx', 'xlsx', 'bmp', 'tif', 'tiff'].includes(ext))) shell.openPath(f);
      return { ok: true };
    }
    case '/api/pick-po': {   // 발주서 1개: PDF·워드·엑셀·이미지
      const what = body.what === 'invoice' ? '청구서 및 견적서' : body.what === 'consent' ? R.AI_CONSENT : '발주서·견적서';
      const r = await dialog.showOpenDialog(mainWin, { title: `${what} 선택 (PDF·워드·엑셀·이미지${body.many ? ', 여러 개 가능' : ' 1개'})`, properties: body.many ? ['openFile', 'multiSelections'] : ['openFile'], filters: [{ name: what, extensions: ['pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg', 'jfif', 'webp'] }] });
      return { path: r.canceled ? '' : r.filePaths[0], paths: r.canceled ? [] : r.filePaths };
    }
    case '/api/pick-proofs': {   // 정산 증빙: 이미지·PDF 1개
      const r = await dialog.showOpenDialog(mainWin, { title: body.many ? '영수증·증빙 선택 (여러 개)' : '증빙 자료 선택 (이미지·PDF 1개)', properties: body.many ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: [{ name: '이미지·PDF', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'pdf'] }] });
      return { paths: r.canceled ? [] : r.filePaths };
    }
    case '/api/gw/status': return gwStatus();
    case '/api/gw/login': return gwLogin(body);
    case '/api/gw/forget': sessionCreds = null; store.saveConfig({ gwId: '', gwPwEnc: '' }); return { ok: true };
    case '/api/gw/logout': { const p = startChain.then(gwLogout); startChain = p.catch(() => {}); return p; }   // 지우는 사이 새 작업이 시작되지 않게 같은 줄에
    case '/api/gw/show': if (showNaver()) return { ok: true }; showGw(); return { ok: true };
    case '/api/gw/open': openGwViewer(cfg.baseUrl); return { ok: true };   // 상단 [그룹웨어 열기]: 사람이 쓰는 별도 창 (작업 창과 로그인만 공유)
    case '/api/gw/hide': hideGw(); return { ok: true };
    case '/api/job/gw-list': return startJob('gw-list', env => runner.runListBudget(env, { from: String(body.from || ''), to: String(body.to || '') }), body.title);   // 조회 기간(YYYY-MM-DD), 기본 최근 3개월·최대 1년
    case '/api/receipt-memo': {   // 경비 줄 하나의 증빙 → 적요("9/28 1인 석식"). 적요는 그대로 채주 거래처비고가 된다
      const ai = aiSettings(cfg); if (!ai) return { memo: '' };
      const f = String(body.path || ''), ext = path.extname(f).slice(1).toLowerCase(), mime = PROOF_MIME[ext];
      if (!mime) return { memo: '' };
      const items = Object.fromEntries(Object.entries(R.BUDGET_ITEMS).filter(([k]) => k !== 'vehicle').map(([k, [, label]]) => [k, label.replace('여비교통비(판)_', '')]));
      const rows = await AI.readReceipt(ai, { mime, data: require('fs').readFileSync(f).toString('base64') }, items, String(body.period || ''), cfg.rates);
      const r = rows.find(x => x.item === body.item) || rows[0];
      if (!r) return { memo: '' };
      const md = r.date ? r.date.slice(5).split('-').map(Number).join('/') : '';
      return { memo: [md, r.memo || r.vendor].filter(Boolean).join(' '), people: r.people || 0, date: r.date || '', meal: r.meal || '' };
    }
    case '/api/job/po-read': {   // 발주서(PDF·이미지) 1개 → AI 가 거래처·품목·금액 읽기
      const ai = aiSettings(cfg); if (!ai) throw new Error(needAi(cfg, '발주서 읽기는 AI 가 있어야 해요. 설정 › AI 문장 작성에서 Gemini 를 골라 주세요.'));
      const f = String(body.path || ''), ext = path.extname(f).slice(1).toLowerCase(), mime = PROOF_MIME[ext], office = ext === 'docx' || ext === 'xlsx';
      if (!mime && !office) throw new Error('발주서는 PDF·이미지·워드(.docx)·엑셀(.xlsx) 파일이어야 해요.');
      assertFilesExist([f], '발주서');
      return startJob('po-read', async env => {
        env.log(`발주서 읽는 중: ${path.basename(f)}`);
        const po = office ? await AI.readPurchaseOrder(ai, null, require('./engine/office').officeText(f)) : await AI.readPurchaseOrder(ai, { mime, data: require('fs').readFileSync(f).toString('base64') });
        env.log(`거래처 ${po.vendor.name || '?'} · 품목 ${po.items.length}건 · 합계 ${po.total === '' ? '?' : R.moneyText(po.total, po.currency) + (po.currency === 'KRW' ? '원' : '')}`); return { ...po, file: f };
      }, body.title);
    }
    case '/api/job/url-read': {   // 제품 페이지 주소 → 숨긴 창에서 열어 캡처·글자 → AI 가 품목·가격·판매처
      const ai = aiSettings(cfg); if (!ai) throw new Error(needAi(cfg, '페이지 읽기는 AI 가 있어야 해요. 설정 › AI 문장 작성에서 Gemini 를 골라 주세요.'));
      const url = String(body.url || '').trim(); if (!/^https?:\/\//i.test(url)) throw new Error('주소는 http:// 또는 https:// 로 시작해야 해요.');
      return startJob('url-read', async env => {
        env.log(`페이지 여는 중: ${url}`);
        const w = new BrowserWindow({ show: false, width: 1200, height: 1400, webPreferences: { partition: 'persist:web', contextIsolation: true, sandbox: true, backgroundThrottling: false } });
        // 쇼핑몰 페이지가 알림창(alert)·창 닫기·새 창을 띄워도 멈추지 않게: 알림은 바로 닫고, 닫기·새 창은 막는다
        let done = false; w.on('close', e => { if (!done && !quitting) e.preventDefault(); });   // 앱 끌 땐 막지 않음 (막으면 종료가 통째로 취소돼 앱이 안 꺼졌음)
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        const dbg = w.webContents.debugger; let alerts = [];
        try {
          dbg.attach('1.3');
          dbg.on('message', (_e, m, p) => { if (m === 'Page.javascriptDialogOpening') { alerts.push(p.message); dbg.sendCommand('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); } });
          dbg.sendCommand('Page.enable').catch(() => {});   // 빈 창에서 await 하면 멈춤
        } catch (e) { /* 디버거 없이도 진행 */ }
        try {
          // 광고·추적 스크립트 때문에 '다 열림' 신호가 늦거나 안 오는 쇼핑몰이 많다 → 본문이 뜨면(dom-ready) 진행, 최대 20초
          const ready = new Promise(r => w.webContents.once('dom-ready', r));
          const load = w.loadURL(url).catch(e => { if (!/ERR_ABORTED/.test(e.message)) throw new Error(`페이지를 열 수 없어요 (${String(e.message).split(' loading')[0]})`); });
          await Promise.race([Promise.all([ready, load]), ready.then(() => new Promise(r => setTimeout(r, 6000))), new Promise((_, j) => setTimeout(() => j(new Error('페이지가 20초 안에 안 열렸어요. 주소를 확인하거나 잠시 뒤 다시 해 주세요.')), 20000))]);
          await new Promise(r => setTimeout(r, 2500));
          const info = await w.webContents.executeJavaScript(`({ title: document.title, text: document.body.innerText })`);
          if (alerts.length) env.log(`(페이지 알림: ${alerts.join(' / ').slice(0, 120)})`);
          if (!info.text || info.text.trim().length < 30) throw new Error(`페이지 내용이 거의 없어요${alerts.length ? ` (사이트 알림: ${alerts[0].slice(0, 80)})` : ''}. 주소가 맞는지 확인해 주세요.`);
          const fs = require('fs'), dir = path.join(store.tripsDir, '_po'); fs.mkdirSync(dir, { recursive: true });
          const shot = path.join(dir, `제품페이지_${Date.now()}.png`);
          fs.writeFileSync(shot, (await w.webContents.capturePage()).toPNG());
          env.log('캡처 완료 · AI 가 읽는 중');
          const r = await AI.readProductPage(ai, { url, title: info.title, text: info.text, shot: { mime: 'image/png', data: fs.readFileSync(shot).toString('base64') } });
          env.log(`${r.name || '제품 ?'} · ${r.unit_price === '' ? '?' : R.moneyText(r.unit_price, r.currency, { unit: true }) + (r.currency === 'KRW' ? '원' : '')} · 판매처 ${r.vendor.name || '?'}`);
          return { ...r, url, title: info.title, shot };
        } finally { done = true; try { dbg.detach(); } catch (e) { /* */ } if (!w.isDestroyed()) w.destroy(); }
      }, body.title);
    }
    case '/api/purchase/draft': {   // 메모 + 발주 내용 → 제목 설명·구매 상세 사유
      const ai = aiSettings(cfg); if (!ai) throw new Error(needAi(cfg, '자동 작성은 AI 가 있어야 해요. 설정 › AI 문장 작성에서 Gemini 를 골라 주세요.'));
      return AI.draftPurchase(ai, { memo: String(body.memo || ''), purpose: String(body.purpose || ''), project: String(body.project || ''), form: body.form === 'project' ? 'project' : '', vendor: String(body.vendor || ''), items: Array.isArray(body.items) ? body.items : [] });
    }
    case '/api/purchase/title': return { title: R.purchaseTitle(String(body.tag || ''), String(body.desc || '')) };
    case '/api/job/purchase-list': return startJob('purchase-list', env => runner.runPurchaseList(env, { from: String(body.from || ''), to: String(body.to || '') }), body.title);
    case '/api/purchase/forget': store.removePurchase(String(body.created || '')); return { ok: true };
    case '/api/job/purchase': { const pu = R.parsePurchase(body.data); assertFilesExist([pu.file].filter(Boolean), '발주서'); return startJob('purchase', env => runner.runPurchase(env, body.data), body.title); }   // 보관·상신은 사람이
    case '/api/visitor/draft': {   // 한 줄 메모 → 방문객 신청 칸
      const ai = aiSettings(cfg); if (!ai) throw new Error(needAi(cfg, '자동 채우기는 AI 가 있어야 해요. 설정 › AI 문장 작성에서 Gemini 를 골라 주세요. (직접 입력은 그대로 돼요)'));
      return AI.draftVisitor(ai, String(body.memo || '').slice(0, 1000));
    }
    case '/api/visitor/pledge': {   // 유형 B·C 보안 준수 서약서: 인쇄 창을 바로 띄움 (파일로 원하면 인쇄 창의 PDF로 저장). 매수 = 방문 인원
      const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      try {
        await w.loadFile(path.join(__dirname, '..', 'assets', 'pledge.html'));
        const copies = Math.min(Math.max(parseInt(body.copies, 10) || 1, 1), 99);
        const [ok, why] = await new Promise(res => w.webContents.print({ copies }, (...r) => res(r)));
        if (!ok && !/cancel/i.test(why || '')) throw new Error(`서약서를 인쇄하지 못했어요: ${why}`);
        return { printed: ok };   // 취소면 false → 화면이 [보내기]를 계속 막음
      } finally { w.destroy(); }
    }
    case '/api/visitor/print-doc': {   // 올라간 신청서: 그룹웨어 문서 창을 그대로 띄우고 [인쇄 › 결재문서] (결재란·품의번호 포함, 창은 사람이 닫음)
      if (jobBusy()) throw new Error('다른 작업이 그룹웨어 창을 쓰는 중이에요. 끝난 뒤 다시 눌러 주세요.');   // 같은 창을 동시에 만지면 서로의 팝업을 가로챔
      const gw = gwFor(false); await gw.ensureLogin();
      return { clicked: await gw.printApprovalDoc(String(body.docId || ''), String(body.formId || '')) };
    }
    case '/api/visitor/urgent': return { urgent: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) && R.visitorUrgent(String(body.date)) };   // 전 영업일·당일 상신 → 긴급 방문 사유 필수 (공휴일 목록은 엔진에)
    case '/api/job/review-list': return startJob('review-list', loadReviewRows, body.title);
    case '/api/review/refresh':   // AI 검토가 도는 동안의 목록 갱신 (둘 다 읽기 요청이라 같이 돌아도 됨)
      needReview(); if (jobBusy() && job.kind !== 'review-run') throw new Error('다른 작업이 진행 중이에요.');
      return loadReviewRows(reviewEnv());
    case '/api/job/review-run': return startReview(body);
    case '/api/review/data': { needReview(); const ai = reviewAi(cfg); const basis = reviewBasis(cfg);
      return { reviews: Object.fromEntries(Object.entries(store.reviews()).filter(([, r]) => r.basis === basis)), rules: reviewRules(cfg), rulesNote, ai: ai ? AI.PROVIDERS[ai.provider].label : '' }; }
    case '/api/review/rules': needReview(); return { rules: await saveReviewRules(cfg, String(body.rules || '')) };   // 비우면 기본 기준
    case '/api/review/rules-pull': needReview(); await pullRules(true); return { rules: reviewRules(store.config()) };   // Microsoft 로그인 후 목록 기준 받기
    case '/api/review/comments': return { list: await reviewComments(body.docId, true) };
    case '/api/review/comment': return postReviewComment(String(body.docId), body.parts);
    case '/api/review/people': return { list: await reviewPeople(String(body.docId), String(body.q || '').trim()) };
    case '/api/review/open': needReview(); reviewView.open(GW.Amaranth.docUrl(cfg.baseUrl, body.docId, body.formId)); return { ok: true };
    case '/api/review/place': reviewView.place(body.bounds); return { ok: true };
    case '/api/review/close': reviewView.close(); return { ok: true };
    case '/api/job/visitor-list': return startJob('visitor-list', env => runner.runVisitorList(env, {}), body.title);
    case '/api/job/visitor': { R.parseVisitor(body.data || {}); return startJob('visitor', env => runner.runVisitor(env, body.data), body.title); }   // 결재선·상신은 사람이
    case '/api/job/receipts': {   // 영수증·증빙 여러 개 → AI 가 예산과목·금액·날짜 분류
      const ai = aiSettings(cfg);
      if (!ai) throw new Error(needAi(cfg, '영수증 자동 분류는 AI 가 있어야 해요. 설정 › AI 문장 작성에서 Gemini 를 골라 주세요.'));
      return startJob('receipts', env => readReceipts(env, ai, (body.paths || []).map(String), String(body.period || '')), body.title);
    }
    case '/api/places': {   // 출장지 자동완성 (네이버 지역 검색). 키가 없으면 items: null
      const items = await require('./engine/places').searchPlaces(String(body.q || ''), { keys: naverKeys(), fetch: net.fetch });
      return { items };
    }
    case '/api/fx/rate': {   // 한국수출입은행 USD 매매기준율 + 결재 첨부용 조회 결과 이미지
      const FX = require('./engine/fx');
      const r = await FX.usdRate(fxKey(), { fetch: net.fetch });
      const shot = await FX.saveProof(r, path.join(store.tripsDir, '_fx', `환율_USD_${r.date}_${Date.now()}.png`));
      return { rate: r.rate, date: r.date, screenshot: shot };
    }
    case '/api/job/refund-check': return startJob('refund-check', env => runner.runRefundCheck(env), body.title);
    case '/api/job/gw-profile': return startJob('gw-profile', env => runner.runProfile(env, { force: !!body.force }), body.title);
    case '/api/job/report-load': return startJob('report-load', env => runner.runLoadReport(env, String(body.id)), body.title);
    case '/api/job/trip-delete': return startJob('trip-delete', env => runner.runDeleteTrip(env, body.id), body.title);
    case '/api/trip/forget': store.remove(String(body.id)); return { ok: true };
    case '/api/trip/adopt': {   // 그룹웨어에만 있는 출장 신청 품의 → 이 PC 기록. 결재 문서 본문을 읽어 출장지·기간·동행자·목적을 채운다
      const r = body.row; const pday = `${r.ym}-${String(r.day).padStart(2, '0')}`;
      const reason = String(r.docTitle || r.memo || '출장').replace(/^\[[^\]]*\]\s*/, '').replace(/(으로|로) 인한 출장의 건$/, '').replace(/\s*출장의 건$/, '').trim() || '출장';
      let f = null, note = '';
      if (r.docId) { try { const { Amaranth } = require('./engine/gw'); const gw = new Amaranth({ win: gwWindow(false), baseUrl: cfg.baseUrl, ui: null, log: () => {}, debugDir: null, creds: gwCreds }); f = await gw.apiApplyDocFields(r.docId, r.formId); } catch (e) { note = e.message; } }
      if (f) { const pd = R.parseTripPeriod(f.period, pday); if (pd.start) Object.assign(f, pd); else { f.start = f.start || ''; f.end = f.end || ''; } }   // 출장일 글자를 여러 꼴로 다시 읽음
      if (f && !f.start) note = note || `출장일을 읽지 못했어요 (본문: "${String(f.period || '').slice(0, 40)}") — 보고서에서 기간을 직접 넣어 주세요`;
      const prev = store.list().find(t => t.gwApply && t.gwApply.key === r.key);   // 이미 들여온 기록이면 그 자리에 덮어쓴다 (본문 다시 읽기)
      const id = prev ? prev.id : store.newId((f && f.start) || pday, reason);
      const old = prev ? store.load(id) : {};
      store.save(id, R.adoptRecord(old, r, f, { id, reason, pday }));
      return { id, filled: !!f || !!(old.apply || {}).destination, note };   // 전에 읽어 둔 값이 있으면 '못 읽었다' 알림은 안 띄움
    }
    case '/api/job/gw-delete': return startJob('gw-delete', env => runner.runDeleteBudget(env, body.keys), body.title);
    case '/api/job/login': return startJob('login', env => runner.runLogin(env), body.title);
    case '/api/job/fare': return startJob('fare', env => runner.runFare({ ...env, force: Boolean(body.force) }, body), body.title);
    case '/api/job/apply': runner.planApply(body.data, cfg); return startJob('apply', env => runner.runApply(env, body.data, { save: false }), body.title);     // 보관·상신은 사람이
    case '/api/job/report': { const rep = R.parseReport(body.data); let sent = false; try { sent = !!store.load(rep.trip_id).resolutionNo; } catch (e) { /* 기록 없음 */ } if (!sent) assertFilesExist(rep.expenses.flatMap(e => e.proofs || []), '증빙'); }   /* 이미 [전송]한 결의를 이어 할 땐 영수증 파일이 필요 없음 (정리해 지웠으면 막혔음) */ return startJob('report', env => runner.runReport(env, body.data), body.title);
    case '/api/job/settle-approvals': return startJob('settle-approvals', env => runner.runSettleApprovals(env, { from: String(body.from || ''), to: String(body.to || ''), all: !!body.all }), body.title);
    case '/api/job/pui-items': return startJob('pui-items', env => runner.runBudgetItems(env), body.title);   // 예산과목 드롭다운 (API)
    case '/api/job/pui-draft': {   // 청구서 및 견적서 + 한 줄 메모 → 지출 품의 칸 (비슷한 이전 품의를 틀로)
      const fs = (Array.isArray(body.paths) ? body.paths : [body.path]).map(f => String(f || '')).filter(Boolean);   // 여러 개 가능 (Claude·Codex 구독 등)
      if (!fs.length) throw new R.InputError('청구서 및 견적서 파일을 먼저 올려 주세요.');
      assertFilesExist(fs, '청구서 및 견적서');
      const invoices = fs.map(f => { const ext = path.extname(f).slice(1).toLowerCase(), mime = PROOF_MIME[ext];
        if (ext === 'docx' || ext === 'xlsx') return { name: path.basename(f), text: require('./engine/office').officeText(f) };
        if (!mime) throw new R.InputError('청구서 및 견적서는 PDF·이미지·워드(.docx)·엑셀(.xlsx) 파일이어야 해요.');
        return { name: path.basename(f), file: { mime, data: require('fs').readFileSync(f).toString('base64') } }; });
      return startJob('pui-draft', env => runner.runPuiDraft({ ...env, ai: aiSettings(cfg), fxKey: fxKey() }, String(body.memo || '').trim().slice(0, 1000), invoices, body.tpl || null), body.title);   // tpl: 알림으로 다시 쓰는 지난 품의 (예산과목 틀)
    }
    case '/api/pui/repeats': return repeats();
    case '/api/pui/repeat-add': {   // 방금 올린 지출 품의를 다음 달부터 매달 day 일에 알림. 청구서는 매달 새로 받으니 저장 안 함
      const d = body.data || {}, now = new Date(), day = Math.round(Number(body.day));
      if (!(day >= 1 && day <= 31)) throw new R.InputError('알림 받을 날(1~31일)을 넣어 주세요.');
      const keep = { cmd: String(d.cmd || ''), memo: String(d.memo || ''), title: String(d.title || ''), purpose: String(d.purpose || ''), consent: String(d.consent || ''), limit: Number(d.limit) || 0,
        lines: (d.lines || []).map(l => ({ code: String(l.code || ''), label: String(l.label || ''), memo: String(l.memo || '') })) };   // 예산과목·문구만 (다음에 틀로)
      const list = saveRepeats([...repeats(), { id: Date.now().toString(36), on: true, day, base: ymOf(now), last: ymOf(now), done: ymOf(now), created: now.toISOString(), data: keep }]);
      remindNotify('🔔 매달 알림을 켰어요', `매달 ${day}일에 이렇게 알려 드려요 — ${keep.memo}`, showMain);   // 맥은 처음 알림 때 OS 가 알림 허용을 물음 → 켤 때 바로 묻게
      return list;
    }
    case '/api/pui/notify-test': remindNotify('🔔 지출 품의 올릴 때예요', '알림 시험이에요 — 그날이 되면 이렇게 알려 드려요.', showMain); return { ok: true };
    case '/api/pui/repeat-done': return saveRepeats(repeats().map(r => r.id === body.id ? { ...r, done: r.last > (r.done || '') ? r.last : ymOf(new Date()) } : r));   // 알림 온 달을 끝냄 (1일에 지난달 알림을 처리하면 이번 달 알림이 꺼졌었음). 알림 전에 올렸으면 이번 달   // 알림 받고 이번 달 품의를 올림 → 배지 끔
    case '/api/pui/repeat-set': { const p = new Date(); p.setDate(1); p.setMonth(p.getMonth() - 1); const pym = ymOf(p);   // 다시 켜면 꺼져 있던 달 알림은 건너뜀 (켜자마자 지난달 알림이 떴음)
      return saveRepeats(repeats().map(r => r.id === body.id ? { ...r, on: !!body.on, ...(body.on && !r.on ? { last: r.last < pym ? pym : r.last, done: (r.done || '') < pym ? pym : r.done } : {}) } : r)); }   // 끄기·켜기
    case '/api/pui/repeat-del': return saveRepeats(repeats().filter(r => r.id !== body.id));
    case '/api/job/pui': { const pq = R.parsePui(body.data); assertFilesExist([...pq.files, ...pq.proofs], '청구서 및 견적서'); return startJob('pui', env => runner.runPui(env, body.data), body.title); }   // 결재선·상신은 사람이   // 지출 결의할 수 있는 승인 품의 목록
    case '/api/job/settle': { const s = R.parseSettle(body.data); assertFilesExist(s.lines.flatMap(l => l.proofs || []), '영수증'); return startJob('settle', env => runner.runSettle(env, body.data), body.title); }   // 전송은 사람이
    case '/api/job/cancel': if (job) job.cancel(); return { ok: true };
    case '/api/job': return job ? { ...job.snapshot(Number(body.since || 0)), shown: gwShown, ...(job.kind === 'review-run' ? { reviewing } : {}) } : { state: 'none' };
    case '/api/job/answer': if (job && (!body.id || body.id === job.id)) { job.answer(body.value); if (gwShown) hideGw(); } return { ok: true };   // 다른 작업의 질문에 답이 가지 않게. [계속]이면 사람이 보던 작업 창을 다시 숨김 (띄워 둔 채 두면 자꾸 만져서 꼬임 — 2026-11-03). 다시 필요하면 작업이 직접 띄움
    default: throw new Error(`알 수 없는 요청: ${p}`);
  }
}

// ---------- 지출 품의 매달 알림 (청구서가 매달 새로 발급돼 앱이 대신 올리지 않음) ----------
// 켜진 알림이 있으면 트레이 상주 + 로그인 때 숨겨서 켜짐 (꺼져 있던 날은 켜질 때 따라잡음)
const repeats = () => store.config().puiRepeats || [];
const keepInBackground = () => repeats().some(r => r.on);
const ymOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
let tray = null;
function saveRepeats(list) { store.saveConfig({ puiRepeats: list }); syncBackground(); return list; }
function showMain() { if (!mainWin || mainWin.isDestroyed()) return createMain(); if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); }
/** 알림을 누르면 앱에서 이어서: 'pui-remind' 그 품의를 다시 쓰기 · 'review-open' 그 결재 보기 (창이 없으면 띄운 뒤) */
function openFrom(channel, id) {
  if (!mainWin || mainWin.isDestroyed()) { createMain(); mainWin.webContents.once('did-finish-load', () => setTimeout(() => mainWin && mainWin.webContents.send(channel, id), 800)); return; }
  showMain(); mainWin.webContents.send(channel, id);
}
function syncBackground() {
  const on = keepInBackground();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, openAsHidden: on, args: on ? ['--hidden'] : [], ...(process.platform === 'win32' ? { name: 'electron.app.와니의 결재 도우미' } : {}) });   // 윈도우 Run 값 이름은 예전(앱 ID 를 정하기 전) 그대로 — 바뀌면 옛 항목이 남아 두 번 켜짐   // 개발 중엔 electron 실행 파일이 등록돼 버려 안 함
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }));
    tray.setToolTip('와니의 결재 도우미 — 지출 품의 알림 켜짐');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: '열기', click: showMain }, { type: 'separator' }, { label: '끝내기 (알림도 멈춤)', click: () => app.quit() }]));
    tray.on('click', showMain);
  } else if (!on && tray) { tray.destroy(); tray = null; }
  // 슬랙처럼 앱 아이콘에 빨간 숫자: 알림은 왔는데 아직 안 올린 품의 수
  const ym = ymOf(new Date()), pending = repeats().filter(r => r.on && r.last > (r.done || '')).length;   // 알림 보낸 달을 아직 안 올림 (달이 바뀌어도 남음)
  try { app.setBadgeCount(pending); } catch (e) { /* 지원 안 하는 OS */ }
}
/** 슬랙처럼 화면 구석 알림 + 소리. 맥 알림 소리는 시스템 설정(앱별 '소리 재생')을 따라 안 날 수 있어 앱이 직접 재생 (Glass) */
const liveNotes = new Set();
/** 배포본 진단 파일(그룹웨어 화면 HTML·캡처)은 30일 지나면 지움 — 다른 사람 결재 내용이 쌓여 남았음 */
function cleanDebug() {
  if (!app.isPackaged) return;
  const fs = require('fs'), dir = path.join(app.getPath('userData'), 'debug'), old = Date.now() - 30 * 864e5;
  try { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); try { if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* 다음에 */ } } } catch (e) { /* 폴더 없음 */ }
}
function remindNotify(title, body, onClick, act = '지금 올리기') {
  const mac = process.platform === 'darwin';
  try {
    // 맥 소리는 아래서 직접(두 번 안 나게). 닫을 때까지 남는 건 배포본 Info.plist 의 alert 스타일 덕 (개발 모드 Electron 은 배너라 사라짐)
    const n = new Notification({ title, body, icon: ICON, silent: mac, timeoutType: 'never', ...(onClick ? { actions: [{ type: 'button', text: act }], closeButtonText: '나중에' } : {}) });
    if (onClick) { n.on('click', onClick); n.on('action', onClick); }
    liveNotes.add(n); for (const ev of ['click', 'close', 'action']) n.on(ev, () => liveNotes.delete(n));   // 잡아 두지 않으면 GC 로 사라져 몇 시간 뒤 누른 클릭이 안 먹음
    n.show();
  } catch (e) { /* 알림 못 띄움 — 앱 안 카드·배지로도 보임 */ }
  if (mac) try { require('child_process').spawn('afplay', ['/System/Library/Sounds/Glass.aiff'], { stdio: 'ignore', detached: true }).unref(); } catch (e) { /* 소리 없음 */ }
}
function remindDue() {
  if (!store) return;
  try { remindDueNow(); } catch (e) { /* 설정 파일이 잠깐 잠김(백신) — 다음 차례에 다시. 타이머에서 던지면 main 오류 창이 뜸 */ }
}
function remindDueNow() {
  for (let due = R.dueRepeat(repeats()); due; due = R.dueRepeat(repeats())) {
    const { rep, ym } = due;
    saveRepeats(repeats().map(r => r.id === rep.id ? { ...r, last: ym } : r));   // 이번 달 알림 보냄
    remindNotify('🔔 지출 품의 올릴 때예요', `${rep.data.memo}\n새로 받은 청구서 및 견적서만 넣고 보내면 돼요.`, () => openFrom('pui-remind', rep.id));
  }
}

ipcMain.handle('api', async (_e, p, body) => {
  try { return { ok: true, data: await route(p, body) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

app.whenReady().then(() => {
  // 웹 내용이 권한(외부 프로그램 열기·카메라·위치 등)을 자동으로 받지 않게. 쇼핑몰 페이지·지도는 다 거절, 그룹웨어는 쓰는 것만
  for (const [part, allow] of [['persist:web', []], ['persist:naver', []], ['persist:gw', ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'notifications', 'openExternal']]])
    session.fromPartition(part).setPermissionRequestHandler((wc, perm, cb) => cb(allow.includes(perm)));
  setTimeout(cleanDebug, 60 * 1000);
  // macOS Dock 아이콘은 번들 아이콘(build/icon.png, 애플 규격대로 둘레 여백 있음)을 그대로 쓴다.
  // 여기서 setIcon(꽉 찬 icon-512)으로 덮으면 다른 앱보다 크게 보인다. 개발 모드는 brand-dev-electron.js 가 같은 아이콘을 넣어 둔다.
  store = new Store(process.env.TRIP_ASSISTANT_DATA || app.getPath('userData'));
  reviewView = createReviewView({ getWin: () => mainWin, partition: 'persist:gw', icon: ICON, onChanged: closed => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('review-changed', Boolean(closed)); },
    onLogout: () => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('review-logout'); }, onAlert: onGwAlert });
  if (!app.isPackaged) uiReady = watchUi();
  const hidden = keepInBackground() && (process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAsHidden);   // 로그인 자동 시작: 창 없이 트레이로
  if (!hidden) createMain();
  syncBackground();
  updater.start();
  setTimeout(remindDue, 30 * 1000); setInterval(remindDue, 30 * 60 * 1000);   // 켤 때(꺼져 있던 날 따라잡기) + 30분마다
  if (!app.isPackaged) watchForDev();
  app.on('activate', () => { if (!mainWin || mainWin.isDestroyed()) createMain(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !keepInBackground()) app.quit(); });   // 자동 반복이 켜져 있으면 트레이에 남음
