import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createStore } from './store';
import { saved } from './api';

/** review: 결재 검토 탭을 보일지 · gw: 그룹웨어 로그인 '' | 'ok' | 'bad' */
export const ui = createStore({ review: false, gw: '' });

/* ---------- 탭끼리 부르는 일 (예: 출장 목록의 [다시 신청] → 신청 화면 채우기) ---------- */
const actions = {};
/** 이 화면이 할 수 있는 일을 등록. 탭은 늘 떠 있으므로 언제든 act 로 부를 수 있다 */
export const useAction = (name, fn) => useLayoutEffect(() => { actions[name] = fn; });
export const act = (name, ...args) => actions[name]?.(...args);

export const useLatest = v => { const r = useRef(v); useLayoutEffect(() => { r.current = v; }); return r; };

/* ---------- 펼치기 ---------- */
/** 처음엔 한 줄 칸만(pre) 보이고, 채워지면 아래가 펼쳐지는 화면. cls 를 바깥 상자 className 에 */
export function useReveal(open = false) {
  const [pre, setPre] = useState(!open), [anim, setAnim] = useState(false), now = useRef(!open);
  return {
    pre, isPre: () => now.current, cls: pre ? 'pre' : anim ? 'reveal' : '',
    fold: () => { now.current = true; setPre(true); },
    reveal: () => { if (!now.current) return; now.current = false; setPre(false); setAnim(true); setTimeout(() => setAnim(false), 600); setTimeout(() => act('guide'), 300); },
  };
}
/** 세부 내용 접기 (id → 펼침). 기본은 접힘 */
export const folds = createStore({});
export const setFold = (id, open) => folds.set({ [id]: open });
/** 그 칸으로 데려감: 접힌 곳 안이면 펼치고 */
export function focusTo(sel, delay = 30) {
  const el = document.querySelector(sel); if (!el) return;
  const f = el.closest('.fold'); if (f) setFold(f.id, true);
  setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => el.focus(), 300); }, delay);
}
export const focusNow = sel => setTimeout(() => document.querySelector(sel)?.focus(), 0);

/* ---------- 이전에 입력한 한 줄 문장 (최근 30개, 이 PC) ---------- */
export const hist = createStore({ q_hist: saved.json('q_hist', []), vs_hist: saved.json('vs_hist', []), pq_hist: saved.json('pq_hist', []) });
export function saveHist(key, memo) {
  const next = [memo, ...hist.get()[key].filter(m => m !== memo)].slice(0, 30);
  hist.set({ [key]: next }); saved.set(key, JSON.stringify(next));
}

/** 코드가 칸을 채운 뒤 바뀐 칸을 반짝이게. root 안의 칸을 fn 앞뒤로 비교 */
export function sparkle(root, fn) {
  const els = () => [...document.querySelectorAll(`${root} input, ${root} textarea, ${root} select`)], val = el => el.type === 'radio' || el.type === 'checkbox' ? el.checked : el.value;
  const before = new Map(els().map(el => [el, val(el)]));
  fn();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    let n = 0;
    els().forEach(el => {
      const now = val(el); if ((before.has(el) && before.get(el) === now) || el.type === 'hidden' || (!now && now !== 0)) return;
      const t = el.type === 'radio' ? el.closest('label') : el; if (!t) return;
      setTimeout(() => { t.classList.remove('sparkle'); void t.offsetWidth; t.classList.add('sparkle'); }, 45 * n++);
    });
    setTimeout(() => document.querySelectorAll(`${root} .sparkle`).forEach(x => x.classList.remove('sparkle')), 45 * n + 1600);
  }));
}
