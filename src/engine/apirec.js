'use strict';
// 그룹웨어 API 파악용: 작업하는 동안 그룹웨어 창(팝업 포함)의 XHR/fetch POST 요청·응답을 모은다 → 슬랙으로 (화면 입력을 API 로 옮기려고)
// ponytail: 임시 수집. 필요한 쓰기 API 를 다 찾으면 main.js 의 호출과 함께 지운다

const SECRET = /token|signkey|password|passwd|pwd|secret/i;
/** 요청·응답 본문에서 토큰·비밀번호 값 지움 (인증 헤더는 아예 안 모음) */
const scrub = s => String(s || '').replace(/("([^"\\]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/g, (m, k, name) => SECRET.test(name) ? `${k}"***"` : m);

function start() {
  const list = [], pending = [], offs = [];
  const hook = wc => {
    if (!wc || wc.isDestroyed() || wc._apiRec) return;
    const dbg = wc.debugger, byId = new Map();
    try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch (e) { return; }   // 개발자 도구가 쥐고 있으면 못 붙음
    const on = (e, method, p) => {
      if (method === 'Network.requestWillBeSent' && /xhr|fetch/i.test(p.type || '') && p.request.method === 'POST') {
        const r = p.request, x = { at: new Date().toISOString(), page: String(wc.getURL()).replace(/^https?:\/\/[^/]+/, '').slice(0, 120), url: r.url.replace(/^https?:\/\/[^/]+/, ''), menu: (r.headers || {})['menu-code'] || '', req: scrub(r.postData).slice(0, 100000) };
        byId.set(p.requestId, x); list.push(x);
        if (!r.postData && r.hasPostData) pending.push(dbg.sendCommand('Network.getRequestPostData', { requestId: p.requestId }).then(b => { x.req = scrub(b.postData).slice(0, 100000); }).catch(() => {}));
      }
      if (method === 'Network.responseReceived' && byId.has(p.requestId)) byId.get(p.requestId).status = p.response.status;
      if (method === 'Network.loadingFinished' && byId.has(p.requestId)) {
        const x = byId.get(p.requestId);
        pending.push(dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId }).then(b => { x.res = scrub(b.body).slice(0, 20000); }).catch(() => {}));
      }
    };
    dbg.on('message', on); wc._apiRec = true;
    dbg.sendCommand('Network.enable').catch(() => {});
    offs.push(() => { dbg.off('message', on); wc._apiRec = false; });   // Network 는 켜 둠 — 같은 창에서 엔진의 netLogStart 가 쓰는 중일 수 있음
  };
  const stop = async () => { await Promise.race([Promise.all(pending), new Promise(r => setTimeout(r, 3000))]); offs.forEach(f => f()); return list; };
  return { hook, stop, list };
}

/** 슬랙 글용: API 주소별 몇 번 불렸는지 (메뉴코드 포함) */
const summarize = list => {
  const n = new Map();
  for (const x of list) { const k = `${x.url}${x.menu ? ` [${x.menu}]` : ''}`; n.set(k, (n.get(k) || 0) + 1); }
  return [...n].map(([k, c]) => `${k} ×${c}`).join('\n');
};

module.exports = { start, scrub, summarize };
