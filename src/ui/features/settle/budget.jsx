import { getMeta } from '../../lib/api';
import { createStore } from '../../lib/store';
import { runJob } from '../../lib/job';

/** 회사 예산과목 [{code, name, path}]: 설정에 저장해 둔 것 → 탭을 열면 그룹웨어의 최신 목록 */
const store = createStore({ items: [] });
export const setItems = items => { if (items?.length) store.set({ items }); };
export const nameOf = code => store.get().items.find(x => x.code === code)?.name || '';
let asked = false;
export function loadItems() {
  if (asked) return; asked = true; setItems(getMeta().config.budgetItems);
  runJob('예산과목 목록', '/api/job/pui-items', {}, r => setItems(r.items), { quiet: true, onSkip: () => { asked = false; } });
}
/** 예산과목 고르기 (분류별). 목록에 없는 코드가 들어 있으면 그것도 보여 줌 */
export function ItemSelect({ value, label, ...p }) {
  const { items } = store.use(), groups = Map.groupBy(items, x => (x.path || '').includes('>') ? x.path.split('>')[0].trim() : '기타');
  return <select value={value} aria-label="예산과목" {...p}><option value="">{items.length ? '예산과목 고르기' : '예산과목 목록 불러오는 중…'}</option>{value && !items.some(x => x.code === value) && <option value={value}>{label || value} ({value})</option>}
    {[...groups].map(([g, xs]) => <optgroup key={g} label={g}>{xs.map(x => <option key={x.code} value={x.code}>{x.name} ({x.code})</option>)}</optgroup>)}</select>;
}
