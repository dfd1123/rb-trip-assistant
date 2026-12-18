import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '../lib/api';
import { openDialog, dialogs } from '../lib/dialog';
import { Btn } from '../components/bits';

let later = '';   // 이번에 켜 있는 동안 [나중에] 한 버전
async function askUpdate(force) {
  const u = await rpc('/api/update/check', { force }).catch(() => null);
  if (u?.status === 'available' && later !== u.version && !dialogs.get().list.some(d => d.View === UpdateDialog)) openDialog(UpdateDialog, { u });
}
/** 켤 때와 앱으로 돌아올 때 새 버전 확인 (실제 조회는 메인이 10분에 한 번) */
export function useUpdateCheck() {
  useEffect(() => {
    const t = setTimeout(() => askUpdate(true), 3000), on = () => askUpdate(false);
    window.addEventListener('focus', on); return () => { clearTimeout(t); window.removeEventListener('focus', on); };
  }, []);
}

function UpdateDialog({ u, close }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [going, setGoing] = useState(false);
  const { data: s } = useQuery({ queryKey: ['update'], queryFn: () => rpc('/api/update'), enabled: going, refetchInterval: 500, refetchIntervalInBackground: true, staleTime: 0, gcTime: 0 });
  useEffect(() => { if (going && s?.status === 'error') { setGoing(false); setBusy(false); setErr(`업데이트 실패: ${s.error}`); } }, [s]);
  const go = async () => {
    setBusy(true); setErr('');
    const r = await rpc('/api/update/install').catch(e => ({ error: e.message }));
    if (r.error) { setErr(r.error); return setBusy(false); }
    if (!r.started) return close();   // 자동 설치가 안 되는 환경: 다운로드 페이지가 열림
    setGoing(true);
  };
  const msg = s?.status === 'downloading' ? `v${s.version} 받는 중… ${s.percent || 0}%` : s?.status === 'installing' ? `설치하고 다시 켜는 중이에요…${s.platform === 'linux' ? ' (관리자 암호 창이 뜨면 입력해 주세요)' : ''}`
    : `v${u.version}이 나왔어요 (지금 v${u.current}). 지금 업데이트할까요? 받는 동안 기다리면 앱이 다시 켜져요.`;
  return <div id="updModal" className="on" role="dialog" aria-modal="true"><div className="box">
    <h2 style={{ margin: '0 0 4px' }}>새 버전이 있어요</h2>
    <p className="sub" id="updMsg" style={{ margin: 0 }}>{msg}</p>
    {u.notes && <pre id="updNotes">{u.notes}</pre>}
    <div id="updProg" style={{ display: going || s ? 'block' : 'none' }}><i style={{ width: `${s?.percent || 0}%` }} /></div>
    <p className="err" id="updErr" style={{ margin: '8px 0 0' }}>{err}</p>
    <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 16 }}><Btn id="updLater" disabled={busy} onClick={() => { later = u.version; close(); }}>나중에</Btn><Btn primary id="updGo" disabled={busy} onClick={go}>업데이트</Btn></div>
  </div></div>;
}
