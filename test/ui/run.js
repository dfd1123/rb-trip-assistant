'use strict';
// 화면 시험: 같은 조작을 하고, 화면에 보이는 글·칸 값·서버로 보낸 요청이 golden 과 같은지 본다. 그룹웨어·네이버·AI 는 전부 가짜 (실제 접속 없음).
// 실행: npx electron test/ui/run.js [--page 경로/index.html] [--write] [--shot 폴더] [시나리오…]
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const R = require('../../src/engine/rules'), Q = require('../../src/engine/quick'), AI = require('../../src/engine/ai'), runner = require('../../src/engine/runner');
const { DEFAULT_CONFIG } = require('../../src/engine/store');

if (app.dock) app.dock.hide();
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-test-')));
const args = process.argv.slice(2).filter(a => a !== '.' && !/run\.js$/.test(a) && a !== '--no-sandbox'), opt = k => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
const write = args.includes('--write') && !!args.splice(args.indexOf('--write'), 1);
const page = path.resolve(opt('--page') || path.join(__dirname, '../../app/renderer/index.html')), shot = opt('--shot');
const names = args.length ? args : fs.readdirSync(path.join(__dirname, 'scenarios')).map(f => f.replace(/\.js$/, '')).sort();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const config = (over = {}) => ({ ...DEFAULT_CONFIG, baseUrl: undefined, name: '홍길동', budgetDept: '개발 2팀', budgetDepts: ['개발 2팀', '[정] 휴머노이드 2차', '소방 로봇 과제'], hasCar: true, lastLoginId: 'hong', profileOf: 'hong', gwId: 'hong', gwSaved: true,
  aiProvider: 'gemini', aiKeySet: true, aiBuiltin: true, aiTeamKey: true, placesOn: true, fxKeySet: true, defaultOrigin: '시험 본사', ...over });
const meta = cfg => ({ config: cfg, configured: true, items: Object.fromEntries(Object.entries(R.BUDGET_ITEMS).map(([k, v]) => [k, v[1]])), entMax: R.ENT_MAX, noVat: R.NO_VAT.source, noVatKinds: R.NO_VAT_KINDS,
  purchase: { purposes: R.PURCHASE_PURPOSES, projects: R.PURCHASE_PROJECTS }, visitor: { areas: R.VISITOR_AREAS, shoots: R.VISITOR_SHOOTS, lines: R.VISITOR_LINES }, version: '0.0.0', dev: false, providers: AI.PROVIDERS });

/** 화면에 보이는 것: 글 줄, 칸 값, 주황 칸(need), 꺼진 버튼, 떠 있는 창 */
const SNAP = `(() => {
  const vis = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const cls = el => [...el.classList].filter(c => !['need', 'sparkle', 'btn', 'small', 'primary', 'glow', 'hidden'].includes(c)).join('.');
  const key = el => { if(el.type === 'radio') return '#' + el.closest('[id]').id + '=' + el.value; if(el.id) return '#' + el.id; const tr = el.closest('tr'), box = el.closest('[id]'); return '#' + (box ? box.id : '') + (tr && tr.parentElement.tagName === 'TBODY' ? '[' + [...tr.parentElement.children].indexOf(tr) + ']' : '') + '.' + (cls(el) || el.tagName.toLowerCase()); };
  const values = {};
  document.querySelectorAll('input,textarea,select').forEach(el => { if(!vis(el)) return; let k = key(el); while(k in values) k += "'"; values[k] = el.type === 'radio' || el.type === 'checkbox' ? el.checked : el.value; });
  return { text: document.body.innerText.split('\\n').map(s => s.replace(/\\s+/g, ' ').trim()).filter(Boolean),
    values, need: [...document.querySelectorAll('.need')].filter(vis).map(key).sort(),
    off: [...document.querySelectorAll('button:disabled')].filter(vis).map(b => b.id || b.textContent.trim()),
    open: [...document.querySelectorAll('[id$="Modal"].on,#dim.on')].map(e => e.id) };
})()`;

async function runOne(name) {
  const sc = require(`./scenarios/${name}`);
  let cfg = config(sc.config), job = null, seq = 0, calls = [];
  const jobs = {};   // 경로 → 결과(값·함수) 또는 {error} {question}
  const routes = {
    '/api/meta': () => ({ ...meta(cfg), ...(sc.meta || {}) }), '/api/config': b => { cfg = { ...cfg, ...b, rates: { ...cfg.rates, ...(b.rates || {}) } }; return cfg; },
    '/api/gw/status': () => ({ loggedIn: true }), '/api/update/check': () => ({}), '/api/update': () => ({}), '/api/places': () => ({ items: null }), '/api/trips': () => ({ trips: [] }),
    '/api/title': b => { const r = String(b.reason || '').trim(); return { apply: r ? R.applyTitle(r) : '', report: r ? R.reportTitle(r) : '' }; },
    '/api/expenses': b => { const r = Q.computeExpenses({ start: b.start, end: b.end || b.start, startTime: b.start_time || R.DEFAULT_TIMES.start, endTime: b.end_time || R.DEFAULT_TIMES.end, reason: b.reason || '', rates: cfg.rates, rank: cfg.rank }); return { expenses: r.expenses, summary: r.summary, timed: r.timed }; },
    '/api/overseas-expenses': b => { const n = v => (v === undefined || v === null || v === '') ? null : Number(String(v).replace(/[^\d.]/g, '')) || 0; return R.overseasExpenses({ start: b.start, end: b.end || b.start, name: cfg.name, people: 1, rank: cfg.rank, grade: b.grade, rate: Number(b.rate) || 0, airfare: n(b.airfare), lodging: n(b.lodging), uberUsd: n(b.uber), roaming: n(b.roaming), insurance: n(b.insurance) }); },
    '/api/plan': b => runner.planApply(b, cfg), '/api/parse': b => ({ data: R.extractYaml(b.text || '') }),
    '/api/report-preview': b => ({ budgetItem: '', lines: runner.settleLines(R.parseReport(b.data || {}), cfg).map(l => ({ item: l.item, label: l.label, memo: l.memo, amount: l.amount, pay: l.pay, noVat: l.noVat, proofs: (l.proofs || []).length, dup: l.dup })) }),
    '/api/review/data': () => ({ reviews: {}, rules: '', ai: '' }), '/api/pui/repeats': () => [], '/api/visitor/urgent': () => ({ urgent: false }),
    '/api/job': () => job ? { ...job, logs: [], next: 0, shown: false } : { state: 'none' },
    '/api/job/answer': b => { if (job && job.question) { job.question = null; job.answered = b.value; Promise.resolve(job.then ? job.then(b.value) : undefined).then(r => { job.result = r; job.state = 'done'; }); } return { ok: true }; },
    '/api/job/cancel': () => { if (job && job.state !== 'done') job.state = 'cancelled'; return { ok: true }; },
    ...(sc.api || {}),
  };
  const defJobs = { 'gw-list': { rows: [], reportDocs: [] }, 'purchase-list': { rows: [] }, 'visitor-list': { rows: [] }, 'review-list': { allowed: false, rows: [] }, 'pui-items': { items: [] }, 'settle-approvals': { rows: [] }, 'gw-profile': {}, 'refund-check': {}, login: {} };
  Object.assign(jobs, defJobs, sc.jobs || {});
  ipcMain.removeHandler('api'); ipcMain.removeAllListeners('confirm');
  const QUIET = new Set(['/api/job', '/api/meta', '/api/title', '/api/review/place', '/api/review/close', '/api/update/check', '/api/gw/status']);
  ipcMain.handle('api', async (_e, p, b) => {
    if (!QUIET.has(p)) calls.push([p, b]);
    try {
      const m = /^\/api\/job\/([\w-]+)$/.exec(p);
      if (m && !routes[p]) {
        let r = m[1] in jobs ? jobs[m[1]] : {}; if (typeof r === 'function') r = await r(b);
        job = { id: ++seq, kind: m[1], title: b.title || '', state: 'done', question: null };
        if (r && r.error) Object.assign(job, { state: 'error', error: r.error }); else if (r && r.question) Object.assign(job, { state: 'waiting', question: r.question, then: r.then }); else if (r && r.running) job.state = 'running'; else job.result = r;
        return { ok: true, data: { ok: true, id: job.id } };
      }
      return { ok: true, data: routes[p] ? await routes[p](b) : {} };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.on('confirm', (_e, m, v) => calls.push(['confirm', m, v]));
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: false, sandbox: false, backgroundThrottling: false, partition: `ui-${name}-${Date.now()}` } });
  const errors = []; win.webContents.on('console-message', (...a) => { const m = a[0] && a[0].message !== undefined ? a[0] : { level: a[1], message: a[2] }; if (m.level === 'error' || m.level === 3) errors.push(m.message); });
  const js = async c => { try { return await win.webContents.executeJavaScript(c, true); } catch (e) { throw new Error(`${e.message} — ${c.slice(0, 200)}`); } }, S = JSON.stringify, out = [];
  const settle = async () => { let last = '', same = 0; for (let i = 0; i < 120; i++) { await sleep(60); const now = await js(`JSON.stringify([window.T.inflight, ${SNAP}])`); same = now === last && now.startsWith('[0,') ? same + 1 : 0; last = now; if (same >= 5) return; } throw new Error('화면이 멈추지 않음'); };
  const el = sel => `(() => { const e = [...document.querySelectorAll(${S(sel)})]; const v = e.find(x => x.getClientRects().length) || e[0]; if(!v) throw new Error('없음: ' + ${S(sel)}); return v; })()`;
  const fire = (sel, body) => js(`(() => { const e = ${el(sel)}; ${body} })()`);
  const t = {
    js, settle, jobs, routes, setConfig: p => { cfg = { ...cfg, ...p }; }, emit: (n, a) => win.webContents.send('emit', n, a), job: () => job,
    /** 글 칸·선택 상자에 값 넣기 (사람이 친 것처럼 input → change). 시각 칸은 'HH:MM' */
    set: async (sel, v) => fire(sel, `if(e.type === 'hidden' && e.nextElementSibling && e.nextElementSibling.matches('.tsel')){ const [h, m] = ${S(String(v))}.split(':'), ss = e.nextElementSibling.querySelectorAll('select'); [[0, h || ''], [1, m || '']].forEach(([i, x]) => { const s = e.nextElementSibling.querySelectorAll('select')[i]; s.value = x; s.dispatchEvent(new Event('change', {bubbles: true})); }); return; }
      const P = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement : e.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; e.focus(); Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(e, ${S(String(v))}); e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true}));`),
    /** 누르기. 라디오·체크박스도 이걸로 (이미 고른 라디오면 아무 일 없음) */
    click: sel => fire(sel, 'if(!e.contains(document.activeElement)) document.activeElement.blur(); e.click();'),
    /** 글자로 찾아 누르기: t.press('보내기 ✦') — 보이는 button·a·label 중 글자가 같은 첫 번째 (within: 그 안에서만) */
    press: (text, within = 'body') => js(`(() => { const b = [...document.querySelectorAll(${S(within)} + ' button, ' + ${S(within)} + ' a, ' + ${S(within)} + ' label')].find(x => x.getClientRects().length && x.textContent.trim() === ${S(text)}); if(!b) throw new Error('버튼 없음: ' + ${S(text)}); b.click(); })()`),
    key: (sel, k, o = {}) => fire(sel, `e.dispatchEvent(new KeyboardEvent('keydown', {key: ${S(k)}, bubbles: true, cancelable: true, ...${S(o)}}));`),
    drop: (sel, files) => fire(sel, `const dt = new DataTransfer(); ${S(files)}.forEach(n => dt.items.add(new File(['x'], n))); e.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: dt}));`),
    /** 다음 confirm() 들의 답 */
    confirms: (...v) => js(`window.T.confirms.push(...${S(v)})`),
    reload: async () => { const p = new Promise(r => win.webContents.once('did-finish-load', r)); win.reload(); await p; await settle(); },
    /** 지금 화면 + 앞 snap 뒤로 보낸 요청을 기록 */
    snap: async label => { await settle(); const s = JSON.parse(await js(`JSON.stringify(${SNAP})`)); out.push({ label, ...s, calls: JSON.parse(S(calls)) }); calls = []; if (shot) { await sleep(150); fs.writeFileSync(path.join(shot, `${name}-${String(out.length).padStart(2, '0')}.png`), (await win.webContents.capturePage()).toPNG()); } },
  };
  let err = null;
  try {
    const pre = `['apply','applyResult','trips','report','reportResult','purchase','purchaseResult','visitor','visitorResult','visitorList'].forEach(k => localStorage['guide_' + k] = '1');`;
    await win.loadFile(page);
    win.webContents.debugger.attach(); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });   // 숨은 창에서도 focus·blur 가 일어나게
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });   // 올라가는 숫자를 중간에 찍지 않게
    await settle(); await js(`localStorage.clear(); sessionStorage.clear(); ${sc.guide ? '' : pre} ${sc.storage ? `Object.assign(localStorage, ${S(sc.storage)}); 0;` : ''}`); calls = []; job = null; await t.reload();
    await sc.run(t);
  } catch (e) { err = e; }
  win.destroy();
  return { out, err, errors: errors.filter(m => !/Autofill|Electron Security|ERR_FILE_NOT_FOUND|Not allowed to load local/.test(m)) };
}

function diff(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (at.endsWith('.calls')) { const key = c => c.map(x => JSON.stringify(x)).sort(); if (key(a || []).join() === key(b || []).join()) return []; }   // 같이 보낸 요청의 순서는 상관없음
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    if (Array.isArray(a) && a.every(x => typeof x === 'string') && b.every(x => typeof x === 'string')) { const A = a.filter(x => !b.includes(x)), B = b.filter(x => !a.includes(x)); if (A.length || B.length) return [`${at}: 빠짐 ${JSON.stringify(A)} · 더 있음 ${JSON.stringify(B)}`]; return [`${at}: 순서·개수가 다름 ${JSON.stringify(a)} → ${JSON.stringify(b)}`]; }
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diff(a[k], b[k], `${at}.${k}`));
  }
  return [`${at}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  setTimeout(() => { console.error('✖ 시간 초과'); app.exit(2); }, names.length * 60 * 1000);
  let bad = 0;
  for (const name of names) {
    const file = path.join(__dirname, 'golden', `${name}.json`), r = await runOne(name);
    const fails = r.err ? [r.err.stack] : []; fails.push(...r.errors.map(m => `콘솔 오류: ${m}`));
    if (write && !fails.length) fs.writeFileSync(file, JSON.stringify(r.out, null, 1) + '\n');
    else if (!write) { const g = JSON.parse(fs.readFileSync(file, 'utf8')); g.slice(0, r.err ? r.out.length : undefined).forEach((s, i) => fails.push(...diff(s, r.out[i] || {}, `[${i + 1} ${s.label}]`))); if (!r.err && g.length !== r.out.length) fails.push(`단계 수 ${g.length} → ${r.out.length}`); }
    if (fails.length) { bad++; console.log(`✖ ${name}\n  ${fails.slice(0, 60).join('\n  ')}`); } else console.log(`✔ ${name} (${r.out.length}단계)`);
  }
  app.exit(bad ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
