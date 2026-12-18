import { QueryClient, useQuery } from '@tanstack/react-query';

/** 앱(메인 프로세스)에 요청. 실패하면 던진다 */
export const rpc = (path, body = {}) => window.api.call(path, body);

// 요청은 전부 이 PC 안(IPC)이라 인터넷 연결 여부와 상관없이 보낸다. 다시 읽는 때는 코드가 정함 (창 포커스마다 그룹웨어를 읽으면 작업 줄이 막힘)
export const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: 'always', retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: Infinity, gcTime: Infinity }, mutations: { networkMode: 'always' } },
});

const META = { queryKey: ['meta'], queryFn: () => rpc('/api/meta') };
/** 설정·목록값 {config, items, providers, purchase, visitor, …}. App 이 받은 뒤에 화면을 그리므로 늘 값이 있다 */
export const useMeta = () => useQuery(META).data;
export const getMeta = () => queryClient.getQueryData(META.queryKey);
export const refreshMeta = () => queryClient.fetchQuery({ ...META, staleTime: 0 });
/** 설정 저장 → 새 설정 */
export const saveConfig = async patch => { await rpc('/api/config', patch); return refreshMeta(); };

/** 그룹웨어 출장 품의 {rows, docs}. 지난 결과를 먼저 보여 주고 뒤에서 갱신. null = 아직 모름 */
const GW = ['gw'];
export const getGw = () => queryClient.getQueryData(GW) || null;
export const useGw = () => useQuery({ queryKey: GW, queryFn: () => null, enabled: false }).data || null;
export function setGw(rows, docs) {
  const gw = rows ? { rows, docs: docs || getGw()?.docs || [] } : null;
  queryClient.setQueryData(GW, gw);
  if (gw) { saved.set('gw_rows', JSON.stringify(gw.rows)); saved.set('gw_rdocs', JSON.stringify(gw.docs)); }
}

/** localStorage (저장 공간이 없거나 막혀 있어도 멈추지 않음) */
export const saved = {
  get: k => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 공간 없음 */ } },
  del: k => { try { localStorage.removeItem(k); } catch { /* */ } },
  json: (k, or = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
};
{ const rows = saved.json('gw_rows'); if (rows) queryClient.setQueryData(GW, { rows, docs: saved.json('gw_rdocs', []) }); }
