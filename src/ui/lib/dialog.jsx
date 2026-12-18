import { createContext, useContext, useEffect } from 'react';
import { createStore } from './store';
import { useLatest } from './ui';

/* 창은 부르는 쪽에서 답을 기다린다:  const ok = await openDialog(ConfirmDialog, {title, body}) */
export const dialogs = createStore({ list: [] });
let n = 0;
export const openDialog = (View, props = {}) => new Promise(res => {
  const id = ++n;
  const close = v => { if (!dialogs.get().list.some(d => d.id === id)) return; dialogs.set(s => ({ list: s.list.filter(d => d.id !== id) })); res(v); };
  dialogs.set(s => ({ list: [...s.list, { id, View, props, close }] }));
});
const Top = createContext(false);
export const useInDialog = () => useContext(Top) !== false;
export function DialogHost() {
  const { list } = dialogs.use();
  return list.map(({ id, View, props, close }) => <Top.Provider key={id} value={id}><View {...props} close={close} /></Top.Provider>);
}

/** 창 틀. onX: ✕ 와 Esc · onEnter: Enter · backdrop: 바깥을 눌러도 닫힘 · foot: 아래 버튼 줄 */
export function Modal({ id, title, titleId, width, head, xId, onX, onEnter, backdrop, foot, footStyle, children }) {
  const top = useContext(Top), keys = useLatest({ onX, onEnter });
  useEffect(() => {
    const on = e => {
      if (top && dialogs.get().list.at(-1)?.id !== top) return;
      if (e.key === 'Escape') keys.current.onX?.();
      else if (e.key === 'Enter' && !e.isComposing && !e.target.closest?.('textarea, .cf-head, .cf-foot')) keys.current.onEnter?.();   // 아래 버튼에 포커스가 있으면 그 버튼이 눌림
    };
    document.addEventListener('keydown', on); return () => document.removeEventListener('keydown', on);
  }, []);
  return <div id={id} className="on" role="dialog" aria-modal="true" onClick={e => { if (backdrop && e.target === e.currentTarget) onX(); }}>
    <div className="box" style={width ? { width } : undefined}>
      <div className="cf-head"><b id={titleId}>{title}</b>{head}{onX && <button className="x" type="button" id={xId} aria-label="닫기" style={head ? { marginLeft: 0 } : undefined} onClick={onX}>✕</button>}</div>
      <div className="cf-body" id={id === 'cfmModal' ? 'cfBody' : undefined}>{children}</div>
      {foot && <div className="cf-foot" style={footStyle}>{foot}</div>}
    </div>
  </div>;
}

/** 보내기 전 확인 창의 틀. 값을 고르는 확인 창은 onYes·locked 로 */
export function ConfirmDialog({ title, body, note, yes = '보내기 ✦', locked, onYes, close }) {
  useEffect(() => { const t = setTimeout(() => document.querySelector('#cfYes')?.focus(), 50); return () => clearTimeout(t); }, []);
  return <Modal id="cfmModal" title={title} titleId="cfTitle" xId="cfX" onX={() => close(false)} backdrop
    foot={<><span className="cf-note" id="cfNote">{note}</span><button className="btn" type="button" id="cfNo" onClick={() => close(false)}>고칠게요</button><button className="btn primary glow" type="button" id="cfYes" disabled={locked} onClick={onYes || (() => close(true))}>{yes}</button></>}>{body}</Modal>;
}
export const confirmNoProof = (what = '영수증·증빙') => confirm(`${what} 없이 진행할까요?`) && confirm(`정말 ${what}을(를) 안 넣을 건가요?\n증빙이 없으면 결재 승인이 안 날 수 있어요.`);
/** 보내기 전 확인 → true | false */
export const confirmSubmit = props => openDialog(ConfirmDialog, props);
