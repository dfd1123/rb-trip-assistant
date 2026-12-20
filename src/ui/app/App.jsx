import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
import { rpc, getMeta, useMeta } from '../lib/api';
import { watchJob, jobState, isBusy, isReviewing, jobUi, BACKGROUND } from '../lib/job';
import { DialogHost, dialogs } from '../lib/dialog';
import { ui, act } from '../lib/ui';
import { currentTab, goTab, useTab } from '../lib/router';
import { Btn } from '../components/bits';
import { JobPanel, Dim } from './JobPanel';
import { Guide } from './Guide';
import { useUpdateCheck } from './Update';
import { checkGw, openLogin, loginStale, loginShown } from './session';
import Apply from '../features/apply/Apply';
import Trips from '../features/trips/Trips';
import Purchase from '../features/purchase/Purchase';
import Visitor from '../features/visitor/Visitor';
import Settle from '../features/settle/Settle';
import Review from '../features/review/Review';
import Settings from '../features/settings/Settings';

const TABS = [['apply', '출장'], ['purchase', '구매 의뢰'], ['settle', '지출 결의'], ['visitor', '방문 신청'], ['review', '결재 검토'], ['settings', '설정']];

function Header() {
  const { gw, review } = ui.use(), tab = useTab(), meta = useMeta();
  return <header><div className="bar">
    <div className="brand"><img src="favicon.png" alt="" /><div><b>와니의 결재 도우미</b><small>WANI'S APPROVAL ASSISTANT</small></div></div>
    <nav>{TABS.filter(([t]) => t !== 'review' || review).map(([t, name]) => <button key={t} type="button" data-tab={t} className={t === tab || (t === 'apply' && tab === 'trips') ? 'on' : undefined} onClick={() => goTab(t)}>{name}{t === 'settle' && <span className="beta">Beta</span>}</button>)}</nav>
    <button className={`gwpill ${gw}`.trim()} type="button" id="gwPill" title="그룹웨어 로그인 상태" onClick={() => gw === 'ok' ? checkGw() : openLogin()}><i /><span>{gw === 'ok' ? '그룹웨어 로그인됨' : gw === 'bad' ? '그룹웨어 로그인 필요' : '그룹웨어 확인 중'}</span></button>
    <Btn small id="btnGwOpen" title="그룹웨어를 새 창으로 열어요 (앱이 뒤에서 하는 작업과는 따로)" onClick={() => rpc('/api/gw/open')}>그룹웨어 열기</Btn>
    <span className="ver" id="ver" style={{ marginLeft: 0 }}>v{meta.version}</span>
  </div></header>;
}

/** 엔진 코드가 바뀌었는데 작업 중이라 못 읽은 때 (개발 중에만) */
function DevStale() {
  const [on, setOn] = useState(false);
  useEffect(() => { window.api.onDevStale?.(() => setOn(true)); }, []);
  return on && <div id="devStale" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 9999, background: '#f59e0b', color: '#111', fontSize: 13, padding: '6px 12px', textAlign: 'center' }}>엔진 코드가 바뀌었어요. 적용하려면 앱을 다시 켜 주세요 (yarn dev).</div>;
}

/** 앱으로 돌아오면: 20분이 지났으면 로그인 확인, 보고 있는 목록은 다시 읽음 */
let readAt = 0;
async function onFocus() {
  if (loginStale() && !loginShown()) checkGw();
  // ponytail: 30초 안에 돌아오면 건너뜀 — 그룹웨어 조회가 몇 초씩 걸려 창을 오갈 때마다 돌면 작업 줄이 막힘
  if (Date.now() - readAt < 30 * 1000 || ui.get().gw !== 'ok' || dialogs.get().list.length || jobUi.get().text || isBusy(await jobState())) return;
  readAt = Date.now();
  if (!act('refresh.' + currentTab())) act('review.ensure');
}

const on = (ev, fn) => { window.addEventListener(ev, fn); return () => window.removeEventListener(ev, fn); };
/** 파일 칸 밖에 떨어뜨려도 앱이 그 파일을 열어 버리지 않게 */
const noDrop = e => { if (!e.target.closest?.('[data-drop]')) e.preventDefault(); };

let started = false;
async function start() {
  if (started) return;
  started = true;
  const { config, configured } = getMeta();
  checkGw();
  const cur = await jobState();   // 새로고침 전 작업이 남아 있으면 이어서 보여 줌
  if (isBusy(cur) && !isReviewing(cur)) watchJob(cur.title || '진행 중인 작업', cur.kind === 'fare' ? r => act('apply.fare', r) : cur.kind === 'apply' || cur.kind === 'report' ? () => act('trips.load') : null, BACKGROUND.includes(cur.kind) ? { quiet: true, dim: false, lock: false } : {});
  if (!configured || !config.name) { goTab('settings'); setTimeout(() => act('settings.msg', '처음이면 그룹웨어에 로그인해 주세요. 이름·예산 부서는 자동으로 채워져요. 기본 출발지가 다르면 고쳐서 저장하세요.')); }
}

export default function App() {
  const { key, state } = useLocation(), type = useNavigationType();
  useUpdateCheck();
  useEffect(() => { if (state?.enter || type !== 'REPLACE') window.scrollTo(0, 0); }, [key]);   // 화면을 바꾸면 맨 위부터
  useEffect(() => { start(); const off = [on('focus', onFocus), on('dragover', noDrop), on('drop', noDrop)]; return () => off.forEach(f => f()); }, []);
  // 탭은 늘 떠 있고 숨기기만 한다 — 쓰던 내용이 남게
  return <>
    <Outlet />
    <Header />
    <main><Apply /><Trips /><Visitor /><Purchase /><Settle /><Review /><Settings /></main>
    <Dim /><JobPanel /><DialogHost /><Guide /><DevStale />
  </>;
}
