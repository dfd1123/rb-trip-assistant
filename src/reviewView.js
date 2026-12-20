'use strict';
// 결재 검토 탭 가운데에 그룹웨어 결재 문서 화면을 그대로 얹는다. 승인·반려는 사람이 그 안의 버튼을 직접 누른다.
// iframe 이 아닌 이유: 앱 화면과 그룹웨어는 로그인 세션(partition)이 달라 iframe 안은 로그아웃 상태다.
const { WebContentsView, session, shell } = require('electron');

/** onChanged(닫혔는지): 문서를 처리했을 수 있음 · onLogout: 오래 안 써서 그룹웨어가 로그아웃함 · onAlert: 새 알림이 왔을 수 있음 */
function createReviewView({ getWin, partition, icon, onChanged, onLogout, onAlert = () => {} }) {
  let view = null, owner = null, visible = false;

  // 결재 처리(승인·반려·접수) 요청이 끝난 때. 결과는 목록으로 확인하니 실패한 요청이어도 상관없음
  session.fromPartition(partition).webRequest.onCompleted({ urls: ['*://*/eap/eap110A01*', '*://*/eap/eap110A08*', '*://*/eap/eap110A21*', '*://*/gw/api/gw026A01*', '*://*/gw/api/gw026A02*',   // 이 둘은 댓글 쓰기·지우기
    '*://*/event/event02A12*'] },   // 알림 수. 그룹웨어 화면이 실시간 알림을 받을 때마다 다시 물음 (세션에 onCompleted 는 하나만 걸 수 있어 여기서 같이 봄)
    d => { if (d.url.includes('event02A12')) return onAlert(); if (view && !view.webContents.isDestroyed() && d.webContentsId === view.webContents.id) onChanged(); });

  function close() {
    const v = view, w = owner; view = owner = null; visible = false;
    if (!v) return;
    if (w && !w.isDestroyed()) w.contentView.removeChildView(v);
    if (!v.webContents.isDestroyed()) v.webContents.close();
  }

  function open(url) {
    close();
    const win = getWin(); if (!win || win.isDestroyed()) return;
    const origin = new URL(url).origin, sameSite = u => { try { return new URL(u).origin === origin; } catch (e) { return false; } };
    const v = view = new WebContentsView({ webPreferences: { partition, contextIsolation: true, sandbox: true } });
    owner = win;
    v.setVisible(false);   // 자리를 받기 전엔 앱 화면을 덮지 않게
    win.contentView.addChildView(v);
    const wc = v.webContents;
    // 문서 안 댓글은 오른쪽 리포트에서 보여 주므로 숨김. 댓글 등록이 막혀 사람이 직접 해야 할 때만 다시 보임
    wc.on('dom-ready', () => wc.insertCSS('html:not([data-rv-comments]) .commentBox{display:none!important}').catch(() => { /* 닫힘 */ }));
    wc.on('dom-ready', () => wc.executeJavaScript(`new Promise(done => {
      const out = () => (/login/i.test(location.href) || document.querySelector('.loginForm')) && (mo.disconnect(), done());
      const mo = new MutationObserver(out); mo.observe(document, { childList: true, subtree: true }); out();
    })`).then(() => { if (view === v) { close(); onLogout(); } }).catch(() => { /* 다른 화면으로 넘어가거나 닫힘 */ }));
    let loads = 0;
    wc.on('did-finish-load', () => { if (view === v && ++loads > 1) onChanged(); });   // 처리 뒤 그룹웨어가 스스로 새로고침
    wc.on('destroyed', () => { if (view === v) { close(); onChanged(true); } });            // 처리 뒤 그룹웨어가 창을 닫음
    wc.on('will-navigate', (e, u) => { if (!sameSite(u)) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); } });
    wc.setWindowOpenHandler(({ url: u }) => {
      if (u && !/^(about:|blob:)/.test(u) && !sameSite(u)) { if (/^https?:/.test(u)) shell.openExternal(u); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 1000, icon, autoHideMenuBar: true } };
    });
    wc.loadURL(url).catch(() => { /* 못 열면 화면에 그대로 보임 */ });
  }

  /** b: 앱 화면(CSS px) 좌표 {x, y, width, height} 또는 null(숨김) */
  function place(b) {
    if (!view) return;
    const ok = b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0;
    if (ok) { const z = owner.webContents.getZoomFactor(); view.setBounds({ x: Math.round(b.x * z), y: Math.round(b.y * z), width: Math.round(b.width * z), height: Math.round(b.height * z) }); }
    view.setVisible(visible = Boolean(ok));
  }

  const run = (fn, ...a) => { if (!view || view.webContents.isDestroyed()) throw new Error('문서가 닫혀 있어요. 왼쪽에서 문서를 다시 골라 주세요.'); return view.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(a)})`); };

  const showComments = () => run(() => { document.documentElement.setAttribute('data-rv-comments', ''); const b = document.querySelector('.commentBox'); if (b) b.scrollIntoView(); });

  const needDoc = docId => { if (!view || !String(view.webContents.getURL()).includes(`docID=${encodeURIComponent(docId)}&`)) throw new Error('문서가 열려 있지 않아요. 왼쪽에서 문서를 다시 골라 주세요.'); };

  /** 이 문서의 댓글에서 부를 수 있는 사람 범위. 문서마다 다르고 그룹웨어 댓글 칸만 알고 있어 그 칸의 설정값을 읽음 */
  async function mentionScope(docId) {
    needDoc(docId);
    const scope = await run(async () => {
      for (const end = Date.now() + 8000; Date.now() < end; await new Promise(r => setTimeout(r, 100))) {
        const ed = document.querySelector('.commentBox #rpText'), key = ed && Object.keys(ed).find(k => /^__react(Fiber|InternalInstance)\$/.test(k));
        for (let f = key && ed[key]; f; f = f.return) {
          const p = f.stateNode && f.stateNode.props && f.stateNode.props.param && f.stateNode.props.param.params;
          if (p && 'compFilterMen' in p) return p.mentionYn === 'N' ? null : { ...Object.fromEntries(['comp', 'biz', 'dept', 'emp', 'duty', 'posi'].map(k => [`${k}Filter`, p[`${k}FilterMen`] || ''])), includeSubDeptYn: p.includeSubDeptYn || 'N' };
        }
      }
      return null;
    });
    if (!scope) throw new Error('이 문서에서는 사람을 부를 수 없어요.');
    return scope;
  }

  /** 숨겨 둔 그룹웨어 댓글 칸에 글을 넣고 저장. 사람이 앱에서 [댓글 등록]을 눌렀을 때만 부름.
   *  parts 의 사람은 그룹웨어가 @ 로 고른 사람을 넣는 모양(mentionSpan) 그대로 넣어야 알림이 감 */
  async function comment(docId, parts) {
    needDoc(docId);
    const r = await run(async parts => {
      const wait = async (f, ms) => { for (const end = Date.now() + ms; ;) { const v = f(); if (v || Date.now() > end) return v; await new Promise(r => setTimeout(r, 100)); } };
      // 줄바꿈과 첨부·알림 처리는 이 칸의 [등록]이 함. 저장할지 다시 묻지 않고 바로 올라감
      const ed = await wait(() => document.querySelector('.commentBox #rpText'), 8000), box = ed && ed.closest('.rpWrite');
      const post = box && [...box.querySelectorAll('button')].find(b => b.textContent.trim() === '등록');
      if (!ed) return 'none';
      if (ed.textContent.trim() || ed.querySelector('[name=mentionSpan]')) return 'draft';
      ed.replaceChildren(...parts.map(p => {
        if (typeof p === 'string') return p.replace(/\r\n?/g, '\n');
        const m = document.createElement('input');
        for (const [k, v] of Object.entries({ type: 'button', name: 'mentionSpan', class: 'naSed', compseq: p.compSeq, deptseq: p.deptSeq, empseq: p.empSeq, value: p.empName })) m.setAttribute(k, v);
        return m;
      }));
      if (!post || post.disabled) return 'manual';
      post.click(); return 'ok';
    }, parts);
    if (r === 'none') throw new Error('이 문서에서 댓글 칸을 찾지 못했어요. 댓글을 쓸 수 없는 문서일 수 있어요.');
    if (r === 'draft') { await showComments(); throw new Error('문서의 댓글 칸에 쓰던 글이 있어요. 먼저 정리해 주세요.'); }
    if (r === 'manual') { await showComments(); throw new Error('문서의 댓글 칸에 글을 넣어 두었어요. 거기서 [등록]을 눌러 주세요.'); }
  }

  return { open, close, place, comment, mentionScope, showComments, current: () => view, isVisible: () => visible };
}

module.exports = { createReviewView };
