'use strict';
// 그룹웨어 API 파악용: 작업하는 동안 그룹웨어 창(팝업 포함)의 XHR/fetch 요청·응답을 모은다 → 슬랙으로 (화면 입력을 API 로 옮기려고)
// ponytail: 임시 수집. 필요한 쓰기 API 를 다 찾으면 main.js 의 호출과 함께 지운다

const SECRET = /token|signkey|password|passwd|pwd|secret/i;
/** 요청·응답 본문에서 토큰·비밀번호 값 지움 (인증 헤더는 아예 안 모음) */
const scrub = s => String(s || '').replace(/("([^"\\]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/g, (m, k, name) => SECRET.test(name) ? `${k}"***"` : m);
/** 요청을 보낸 코드 위치(파일:줄:칸). 주소 없는 줄(앱이 넣은 스크립트)은 빠진다 */
const frames = st => { const out = []; for (let s = st; s; s = s.parent) for (const f of s.callFrames || []) if (f.url && out.length < 8) out.push(`${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}:${f.columnNumber + 1}`); return out; };

function start() {
  const list = [], marks = [], pending = [], offs = [];
  let step = '';
  /** 작업 기록 한 줄 = 그 뒤 요청들의 단계. 어느 동작이 어느 요청을 냈는지 맞춰 보려고 */
  const mark = text => { step = String(text).split('\n')[0].slice(0, 200); marks.push({ at: new Date().toISOString(), text: String(text) }); };
  const hook = wc => {
    if (!wc || wc.isDestroyed() || wc._apiRec) return;
    const dbg = wc.debugger, byId = new Map();
    try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch (e) { return; }   // 개발자 도구가 쥐고 있으면 못 붙음
    const on = (e, method, p) => {
      if (method === 'Network.requestWillBeSent' && /xhr|fetch/i.test(p.type || '')) {
        const r = p.request, st = p.initiator && p.initiator.stack, fr = frames(st);
        // from: 화면 코드가 보낸 요청이면 번들 위치, 앱(apiCall)이 보낸 요청이면 'app' — 화면이 실제로 보내는 값만 믿으려고
        const x = { at: new Date().toISOString(), page: String(wc.getURL()).replace(/^https?:\/\/[^/]+/, '').slice(0, 120), method: r.method, url: r.url.replace(/^https?:\/\/[^/]+/, ''), menu: (r.headers || {})['menu-code'] || '',
          step, from: st ? (fr.length ? fr : 'app') : undefined, req: scrub(r.postData).slice(0, 100000) };
        byId.set(p.requestId, { x, t: p.timestamp }); list.push(x);
        if (!r.postData && r.hasPostData) pending.push(dbg.sendCommand('Network.getRequestPostData', { requestId: p.requestId }).then(b => { x.req = scrub(b.postData).slice(0, 100000); }).catch(() => {}));
      }
      const h = byId.get(p.requestId); if (!h) return;
      if (method === 'Network.responseReceived') h.x.status = p.response.status;
      if (method === 'Network.loadingFailed') h.x.err = p.errorText;
      if (method === 'Network.loadingFinished') {
        h.x.ms = Math.round((p.timestamp - h.t) * 1000);
        pending.push(dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId }).then(b => { h.x.res = scrub(b.body).slice(0, 300000); }).catch(() => {}));   // 목록 응답이 2만 자에서 잘려 못 읽었음
      }
    };
    dbg.on('message', on); wc._apiRec = true;
    dbg.sendCommand('Network.enable').catch(() => {});
    dbg.sendCommand('Runtime.setAsyncCallStackDepth', { maxDepth: 4 }).catch(() => {});   // 요청은 Promise 뒤에서 나가 바로 위 줄만으론 어느 화면 코드인지 모름
    offs.push(() => { dbg.off('message', on); wc._apiRec = false; dbg.sendCommand('Runtime.setAsyncCallStackDepth', { maxDepth: 0 }).catch(() => {}); });   // Network 는 켜 둠 — 같은 창에서 엔진의 netLogStart 가 쓰는 중일 수 있음
  };
  const stop = async () => { await Promise.race([Promise.all(pending), new Promise(r => setTimeout(r, 3000))]); offs.forEach(f => f()); return list; };
  return { hook, stop, mark, list, marks };
}

/** 그룹웨어가 거절한 요청인지: 통신 실패·HTTP 오류·resultCode 가 0/200 아님 */
const failed = x => { const rc = (/"resultCode"\s*:\s*"?(-?\w+)/.exec(x.res || '') || [])[1]; return !!x.err || x.status >= 400 || (!!rc && rc !== '0' && rc !== '200'); };
/** 슬랙 글용: API 주소별 몇 번 불렸는지 (메뉴코드 포함), 실패가 섞였으면 몇 건인지 */
const summarize = list => {
  const n = new Map();
  for (const x of list) { const k = `${x.method && x.method !== 'POST' ? `${x.method} ` : ''}${x.url}${x.menu ? ` [${x.menu}]` : ''}`, c = n.get(k) || [0, 0]; c[0]++; if (failed(x)) c[1]++; n.set(k, c); }
  return [...n].map(([k, [c, f]]) => `${k} ×${c}${f ? ` (실패 ${f})` : ''}`).join('\n');
};

module.exports = { start, scrub, summarize, failed };
