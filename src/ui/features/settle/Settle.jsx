import { go, useShown, useSub } from '../../lib/router';
import { ViewTabs } from '../../components/bits';
import { Pui } from './Pui';
import { Resolve } from './Resolve';

/** 지출 품의(앞 단계) → 승인되면 지출 결의 */
export default function Settle() {
  const shown = useShown('settle'), resolve = useSub('settle') === 'resolve';
  return <section id="tab-settle" className={shown ? undefined : 'hidden'}>
    <ViewTabs id="st_view_seg" name="st_view" value={resolve ? 'settle' : 'pui'} items={[['pui', '✍️ 지출 품의'], ['settle', '📋 지출 결의']]} onPick={v => go('settle', v === 'settle' ? 'resolve' : '')} />
    <Pui hidden={resolve} /><Resolve hidden={!resolve} />
  </section>;
}
