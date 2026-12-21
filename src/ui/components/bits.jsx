import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useController } from 'react-hook-form';
import { rpc } from '../lib/api';
import { jobUi } from '../lib/job';
import { useInDialog } from '../lib/dialog';
import { baseName, won, DONE, REJECTED, stWord, pad2 } from '../lib/format';
import { folds, setFold, focusTo, hist, act } from '../lib/ui';

/** 버튼. primary 는 작업이 도는 동안 잠긴다 (창 안의 버튼은 안 잠김) */
/** busy: 처리 중이면 버튼에 스피너를 띄우고 다시 못 누르게 */
export function Btn({ primary, small, danger, glow, className = '', disabled, busy, type = 'button', children, ...p }) {
  const lock = jobUi.use(s => s.lock), inDialog = useInDialog();
  return <button type={type} disabled={disabled || busy || (primary && lock && !inDialog)} aria-busy={busy || undefined} className={['btn', small && 'small', danger && 'danger', primary && 'primary', glow && 'glow', className].filter(Boolean).join(' ')} {...p}>{busy && <span className="btn-spin" aria-hidden="true" />}{children}</button>;
}
/** 새로고침 아이콘. on: 읽는 동안 돎 */
export const RefreshIcon = ({ on, size = 16 }) => <svg className={`re-icon${on ? ' on' : ''}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>;
/** 글자 링크 */
export const Link = ({ onClick, children, ...p }) => <a href="#" onClick={e => { e.preventDefault(); onClick(e); }} {...p}>{children}</a>;
/** 이름표 + 칸 한 줄 */
export const Row = ({ label, top, children, className = '', ...p }) => <div className={`row ${className}`.trim()} style={top ? { alignItems: 'start' } : undefined} {...p}><label style={top ? { paddingTop: 8 } : undefined}>{label}</label>{children}</div>;
export const Pill = ({ label, st, tip }) => <span className={`pill ${DONE.test(st) ? 'ok' : REJECTED.test(st) ? 'bad' : ''}`} title={tip || st || ''}>{label} {stWord(st)}</span>;
export const GuideBtn = ({ k }) => <Btn small title="이 화면 쓰는 법을 처음부터 다시 보여 줘요" onClick={() => act('guide.start', k)}>❓ 가이드</Btn>;

/** 라디오 묶음. items: [[값, 글자, title?]…], reg: f('이름') */
export const Seg = ({ items, reg, disabled, ...p }) => { const { className, ...r } = reg; return <div {...p} className={['seg', className].filter(Boolean).join(' ')}>{items.map(([v, t, title]) => <label key={v} title={title}><input type="radio" value={v} disabled={disabled} {...r} />{t}</label>)}</div>; };
/** 화면 위쪽의 큰 두 갈래 (새로 쓰기 / 목록). name 은 시험·가이드가 찾는 이름 */
export const ViewTabs = ({ id, name, value, items, onPick }) => <div className="scope pu-view" id={id}>{items.map(([v, t]) => <label key={v}><input type="radio" name={name} value={v} checked={value === v} onChange={() => onPick(v)} /><span>{t}</span></label>)}</div>;

/** 시각 'HH:MM' — 시·분(5분 단위) 선택 상자. 분을 안 고르면 00 */
export function TimePicker({ form, name, id, title, onPick, style }) {
  const { field, fieldState } = useController({ control: form.control, name }), [h = '', m = ''] = String(field.value || '').split(':');
  const mins = Array.from({ length: 12 }, (_, i) => pad2(i * 5)); if (m && !mins.includes(m)) mins.push(m);
  const put = (hh, mm) => { const v = hh ? `${hh}:${mm || '00'}` : ''; field.onChange(v); form.clearErrors(name); onPick?.(v); };
  return <><input type="hidden" id={id} value={field.value || ''} readOnly className={fieldState.invalid ? 'need' : undefined} /><span className="tsel" style={style}>
    <select value={h} title={title} aria-label={`${title} 시`} onChange={e => put(e.target.value, m)}><option value="">시</option>{Array.from({ length: 24 }, (_, i) => <option key={i}>{pad2(i)}</option>)}</select>:
    <select value={m} title={title} aria-label={`${title} 분`} onChange={e => put(h, e.target.value)}><option value="">분</option>{mins.map(x => <option key={x}>{x}</option>)}</select></span></>;
}

/** 이전에 입력한 문장 고르기. storeKey: q_hist | vs_hist | pq_hist */
export function HistSelect({ storeKey, onPick }) {
  const items = hist.use(s => s[storeKey]);
  return <div className="chips"><select id={storeKey} className="btn small" title="이전에 입력한 문장 (최근 30개)" style={items.length ? undefined : { display: 'none' }} value="" onChange={e => e.target.value && onPick(e.target.value)}>
    <option value="">이전 문장…</option>{items.map(m => <option key={m} value={m}>{m.length > 60 ? m.slice(0, 60) + '…' : m}</option>)}</select></div>;
}

/** 비어 있을 때 예시 문장이 타이핑되는 글 칸. examples: 문장들, head: '예: ' | '② 예: ' */
export function TypingArea({ examples, head = '예: ', reg, ...p }) {
  const el = useRef(null), { ref, ...r } = reg;
  useEffect(() => {
    let i = 0, j = 0, back = false, wait = 0;
    const t = setInterval(() => {
      const ta = el.current; if (!ta || ta.value || document.activeElement === ta) return;
      if (wait > 0) { wait--; return; }
      const s = examples[i];
      if (!back) { j++; if (j >= s.length) { back = true; wait = 28; } }
      else { j -= 2; if (j <= 0) { j = 0; back = false; i = (i + 1) % examples.length; wait = 4; } }
      ta.placeholder = head + s.slice(0, j) + (back || wait ? '' : '▍');
    }, 55);
    return () => clearInterval(t);
  }, []);
  return <textarea placeholder={head + examples[0]} ref={e => { el.current = e; ref(e); }} {...r} {...p} />;
}

/** 세부 내용 접기. 안에 주황 칸(need)이 처음 생기면 펼치고 개수를 보임 */
export function Fold({ id, title = '세부 내용 확인·수정', sub, children }) {
  const open = folds.use(s => !!s[id]), body = useRef(null), [n, setN] = useState(0), had = useRef(0);
  useEffect(() => {
    const count = () => { const k = body.current.querySelectorAll('.need').length; if (k && !had.current) setFold(id, true); had.current = k; setN(k); };
    const mo = new MutationObserver(count); mo.observe(body.current, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); count();
    return () => mo.disconnect();
  }, []);
  return <div className={`fold${open ? ' open' : ''}`} id={id}>
    <button className="fold-head" type="button" aria-expanded={open} onClick={() => setFold(id, !open)}><span className="fh-t">{title}</span><span className="fh-s">{sub}</span>{n > 0 && <span className="fh-badge">확인 필요 {n}</span>}<span className="fh-i" aria-hidden="true" /></button>
    <div className="fold-body" ref={body}>{children}</div>
  </div>;
}

/** 숫자가 올라가는 금액 */
export function CountTo({ value, ...p }) {
  const [shown, setShown] = useState(value), from = useRef(value);
  useEffect(() => {
    const a = from.current, t0 = performance.now(); let h;
    if (a === value) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { from.current = value; setShown(value); return; }
    const step = t => { const k = Math.min(1, Math.max(0, t - t0) / 520), v = Math.round(a + (value - a) * (1 - (1 - k) ** 3)); from.current = v; setShown(v); if (k < 1) h = requestAnimationFrame(step); };
    h = requestAnimationFrame(step); return () => cancelAnimationFrame(h);
  }, [value]);
  return <b {...p}>{won(shown)}</b>;
}

/**
 * 제출 준비 체크리스트 + 제출 버튼. 버튼이 화면 밖이면 오른쪽 아래에 떠 있는 버튼을 보임.
 * p: id 앞글자(a·r·pu·vs) · items: [{label, ok, optional?, focus: 선택자}] · btnId·label·onSubmit · title: 제목 칸 · err: 오류 글 · busy: 버튼 잠금
 */
export function Ready({ p, id, items, btnId, label, onSubmit, title, err, errId, busy, btnStyle, children }) {
  const need = items.filter(x => !x.optional), done = need.filter(x => x.ok).length, pct = need.length ? Math.round(done / need.length * 100) : 100;
  const text = need.length - done ? `${label} · ${need.length - done}개 남음` : `${label} ✦`;
  const box = useRef(null), [off, setOff] = useState(false), panel = jobUi.use(s => s.panel), lock = jobUi.use(s => s.lock);
  useEffect(() => {
    const btn = box.current.querySelector(`#${btnId}`), look = () => { const r = btn.getBoundingClientRect(); setOff(r.height > 0 && (r.top >= innerHeight || r.bottom <= 0)); };
    const eyes = [new IntersectionObserver(look), new ResizeObserver(look)];   // 화면째 숨고 나타나는 건 ResizeObserver 만 알려 줌
    eyes.forEach(o => o.observe(btn)); return () => eyes.forEach(o => o.disconnect());
  }, []);
  return <div className={`card ready${pct === 100 ? ' all' : ''}`} id={id} ref={box}>
    <div className="rd-head"><b>제출 준비</b><span id={`${p}ReadyPct`}>{pct}%</span></div>
    <div className="rd-bar"><i id={`${p}ReadyBar`} style={{ width: `${pct}%` }} /></div>
    <ul className="rd-list" id={`${p}ReadyList`}>{items.map(x => <li key={x.label} className={x.ok ? 'ok' : undefined} onClick={x.focus ? () => focusTo(x.focus) : undefined}><i>{x.ok ? '✓' : x.optional ? '·' : ''}</i><span>{x.label}{x.optional ? ' (선택)' : ''}</span></li>)}</ul>
    <h2 style={{ marginTop: 14 }}>결재 문서 제목</h2>
    {title}
    <div className="err" id={errId} role="alert">{err}</div>
    <Btn primary id={btnId} style={{ width: '100%', ...btnStyle }} disabled={busy} onClick={onSubmit}>{text}</Btn>
    {children}
    {off && !panel && createPortal(<button className="btn primary glow fab" id="fabSubmit" type="button" disabled={busy || lock} onClick={onSubmit}>{text}</button>, document.body)}
  </div>;
}

/** 끌어다 놓는 칸. onFiles(경로들) */
export function DropZone({ id, className = '', onFiles, children }) {
  const [over, setOver] = useState(false), hold = fn => e => { e.preventDefault(); fn(e); };
  return <div id={id} data-drop className={`${className}${over ? ' over' : ''}`.trim() || undefined} onDragEnter={hold(() => setOver(true))} onDragOver={hold(() => setOver(true))} onDragLeave={hold(() => setOver(false))}
    onDrop={hold(e => { setOver(false); onFiles([...e.dataTransfer.files].map(f => window.api.pathForFile(f))); })}>{children}</div>;
}
/** 붙인 파일 한 개 (누르면 열기) */
export const FileChip = ({ path, onRemove }) => <div className="chip"><span className="nm" title={`${path} (눌러서 열기)`} onClick={() => rpc('/api/open', { path })}>{/\.pdf$/i.test(path) ? '📄 ' : '🖼️ '}{baseName(path)}</span><button className="x" type="button" title="빼기" onClick={onRemove}>✕</button></div>;

/** 조회 기간: 1·3·6개월 버튼 + 날짜 두 개 */
export function DateRange({ id, className, months, onMonths, from, to, children, title }) {
  return <div id={id} className={className} title={title}><span className="lbl">조회 기간</span><span className="quickr">{[1, 3, 6].map(m => <button key={m} type="button" className={`btn small${months === m ? ' on' : ''}`} data-m={m} onClick={() => onMonths(m)}>{m}개월</button>)}</span>
    <span className="dates"><input type="date" {...from} /><span className="tilde">~</span><input type="date" {...to} /></span>{children}</div>;
}
