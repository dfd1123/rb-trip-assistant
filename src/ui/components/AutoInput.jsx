import { Fragment, useEffect, useRef, useState } from 'react';
import { rpc, getMeta } from '../lib/api';
import { useLatest } from '../lib/ui';

/**
 * 치는 동안 아래에 후보가 뜨는 칸. ↑↓ 로 고르고 Enter, Esc 로 닫음.
 * query(칸) 빈 값이면 안 찾음 · find(글) → 후보들 · row(후보) → [이름, 작은 글] · first 첫 후보를 골라 둠 · none 후보가 없을 때 글 · onEnter 후보를 안 고른 채 Enter · after 칸 바로 뒤에 둘 것
 */
export function AutoInput({ as: Tag = 'input', reg, acId, query, find, row, onPick, skip = () => false, first = false, none = '', onEnter, wrap = true, after, ...p }) {
  const [items, setItems] = useState(null), [at, setAt] = useState(-1), timer = useRef(0), seq = useRef(0), fn = useLatest({ query, find, onPick, skip });
  const hide = () => setItems(null);
  const search = async el => {
    const my = ++seq.current, q = fn.current.query(el);
    if (!q || fn.current.skip()) return hide();
    let r; try { r = await fn.current.find(q); } catch { return hide(); }
    if (my !== seq.current || document.activeElement !== el) return;
    setAt(first ? 0 : -1); setItems(r && (r.length || none) ? r : null);
  };
  const later = e => { const el = e.target; clearTimeout(timer.current); timer.current = setTimeout(() => search(el), 350); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = x => { hide(); fn.current.onPick(x); };
  const key = e => {
    if (e.nativeEvent.isComposing) return;
    const n = items?.length, d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (n && d) { e.preventDefault(); setAt(i => (i < 0 && d < 0 ? n - 1 : i + d + n) % n); }
    else if (n && e.key === 'Enter' && at >= 0) { e.preventDefault(); e.stopPropagation(); pick(items[at]); }
    else if (items && e.key === 'Escape') { e.stopPropagation(); hide(); }
    else if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); }
  };
  const Box = wrap ? 'div' : Fragment;
  return <Box {...(wrap && { className: 'acwrap' })}>
    <Tag autoComplete="off" {...reg} {...p} onInput={later} onFocus={e => { if (!skip()) later(e); }} onBlur={e => { reg.onBlur?.(e); setTimeout(hide, 150); }} onKeyDown={key} />
    {after}
    {items && <div id={acId} className="ac">{items.length ? items.map((x, i) => { const [name, sub] = row(x); return <button key={i} type="button" className={i === at ? 'on' : undefined} onMouseDown={e => { e.preventDefault(); pick(x); }}>{name}<small>{sub}</small></button>; }) : <div className="none">{none}</div>}</div>}
  </Box>;
}

/** 장소 칸: 네이버 지역 검색 후보 */
export const PlaceInput = p => <AutoInput none="지도에서 못 찾았어요 — 주소를 적으면 교통비 조회 때 그 주소로 찾아요" query={el => { const q = el.value.trim(); return q.length >= 2 && getMeta().config.placesOn ? q : ''; }}
  find={async q => (await rpc('/api/places', { q })).items} row={pl => [pl.name, pl.address || pl.category || '']} {...p} />;
