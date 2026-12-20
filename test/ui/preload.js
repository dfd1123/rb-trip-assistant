'use strict';
// 화면 시험용 preload: 날짜를 고정하고 기다리는 시간을 줄인 뒤, 가짜 서버(run.js)에 연결한다. contextIsolation: false 로 연다.
const { ipcRenderer } = require('electron');
const base = new Date('2026-12-18T10:00:00+09:00').getTime(), t0 = performance.now(), Real = Date;
window.Date = class extends Real {
  constructor(...a) { if (a.length) super(...a); else super(base + (performance.now() - t0)); }
  static now() { return base + (performance.now() - t0); }
};
const st = window.setTimeout.bind(window), si = window.setInterval.bind(window);
window.setTimeout = (f, ms = 0, ...a) => st(f, ms / 8, ...a);
window.setInterval = (f, ms = 0, ...a) => si(f, ms / 8, ...a);
const on = {};
window.T = { inflight: 0, log: [], confirms: [] };
ipcRenderer.on('emit', (_e, name, arg) => (on[name] || []).forEach(f => f(arg)));
const sub = name => f => (on[name] ||= []).push(f);
window.api = {
  onDevStale: sub('dev-stale'), onPuiRemind: sub('pui-remind'), onReviewChanged: sub('review-changed'), onReviewProgress: sub('review-progress'), onReviewOpen: sub('review-open'), onReviewLogout: sub('review-logout'),
  call: async (route, body) => {
    const poll = route === '/api/job';
    if (!poll) window.T.inflight++;
    try { const r = await ipcRenderer.invoke('api', route, body); if (!r.ok) throw new Error(r.error); return r.data; }
    finally { if (!poll) window.T.inflight--; }
  },
  pathForFile: f => `/fake/${f.name}`,
};
// 확인 창: 시험이 미리 정한 답(T.confirms), 없으면 예
window.confirm = m => { const v = window.T.confirms.length ? window.T.confirms.shift() : true; ipcRenderer.send('confirm', String(m), v); return v; };
