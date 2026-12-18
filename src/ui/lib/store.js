import { useSyncExternalStore } from 'react';

/** 탭끼리 같이 쓰는 작은 상태. set({…}) 또는 set(s => ({…})), use(s => s.x) — 고르는 함수는 늘 같은 값(원시값·저장된 객체)을 돌려줘야 한다 */
export function createStore(init) {
  let state = init; const subs = new Set();
  const get = () => state;
  return {
    get,
    set: p => { state = { ...state, ...(typeof p === 'function' ? p(state) : p) }; subs.forEach(f => f()); },
    use: (pick = s => s) => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => pick(state)),
  };
}
