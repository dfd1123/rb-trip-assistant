import { useEffect, useRef } from 'react';
import { Navigate, createHashRouter, useLocation, useNavigationType } from 'react-router';
import { ui, useLatest } from './ui';

/**
 * 어느 화면을 볼지는 주소(#/탭/세부) 하나로 정한다. 파일(file://)로 여는 앱이라 해시 주소를 쓴다.
 * 탭 화면은 늘 떠 있고 주소에 맞는 것만 보인다 (탭을 옮겨도 쓰던 내용이 남게) → 주소마다 따로 그릴 것은 없다.
 */
const PATHS = ['apply', 'trips/:id?', 'purchase/:view?', 'visitor/:view?', 'settle/:view?', 'settings'], HOME = <Navigate to="/apply" replace />;
const ReviewGate = () => ui.use(s => s.review) ? null : HOME;   // 회계팀이 아니면 주소로도 못 엶
const split = path => path.split('/').slice(1).map(decodeURIComponent);
const last = {};   // 탭 → 마지막으로 본 주소
let router;
export function makeRouter(App) {
  router = createHashRouter([{ path: '/', Component: App, children: [{ index: true, element: HOME }, ...PATHS.map(path => ({ path, element: null })), { path: 'review/:docId?', element: <ReviewGate /> }, { path: '*', element: HOME }] }]);
  const note = ({ location: { pathname } }) => { last[split(pathname)[0]] = pathname; };
  note(router.state); router.subscribe(note);
  return router;
}

/** go('purchase', 'list') → #/purchase/list. 바로 그려지므로 다음 줄에서 새 화면의 칸에 포커스할 수 있다 */
export function go(tab, sub = '', { enter = false, replace = false } = {}) {
  const to = `/${tab}${sub ? `/${encodeURIComponent(sub)}` : ''}`;
  return router.navigate(to, { state: { enter }, replace: replace || to === router.state.location.pathname, flushSync: true });
}
/** 메뉴로 탭에 들어감: 보던 세부 화면으로, 출장 보고는 늘 목록부터 */
export const goTab = tab => go(tab, tab === 'trips' ? '' : split(last[tab] || '')[1], { enter: true });
export const currentTab = () => split(router.state.location.pathname)[0];

export const useTab = () => split(useLocation().pathname)[0];
export const useShown = tab => useTab() === tab;
/** 그 탭 안의 세부 주소 ('' = 첫 화면). 다른 탭을 보는 동안엔 마지막 값 */
export function useSub(tab) { const [now, sub = ''] = split(useLocation().pathname), keep = useRef(''); if (now === tab) keep.current = sub; return keep.current; }
/** 그 탭에 들어올 때마다 fn (같은 메뉴를 다시 눌러도. 탭 안에서 뒤로 간 것은 빼고) */
export function useTabEnter(tab, fn) {
  const { key, state } = useLocation(), type = useNavigationType(), now = useTab(), before = useRef(''), f = useLatest(fn);
  useEffect(() => { const from = before.current; before.current = now; if (now === tab && (from !== tab || (state?.enter && type !== 'POP'))) f.current(); }, [key]);
}
