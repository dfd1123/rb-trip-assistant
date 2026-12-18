import { useEffect, useState } from 'react';
import { runJob } from './job';
import { act, useAction } from './ui';
import { useSub } from './router';

/**
 * 그룹웨어에 올린 것들의 목록 (#/<탭>/<view>). 열 때마다, 앱으로 돌아왔을 때 다시 읽음.
 * body(): 같이 보낼 조건 · onDone(결과)
 */
export function useSentList(tab, title, path, { view = 'list', body, onDone, ...opt } = {}) {
  const on = useSub(tab) === view, [rows, setRows] = useState(null), [reading, setReading] = useState(false);
  const load = () => { setReading(true); return runJob(title, path, body?.() || {}, r => { setRows(r.rows || []); onDone?.(r); if (r.rows?.length) setTimeout(() => act('guide')); }, { quiet: true, onEnd: () => setReading(false), ...opt }); };   // 빈 목록이면 버튼 설명을 아껴 둠
  useEffect(() => { if (on) load(); }, [on]);
  useAction(`refresh.${tab}`, () => { if (on) load(); return on; });
  return { on, rows, load, reading };
}
