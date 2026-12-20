import { useQuery } from '@tanstack/react-query';
import { createStore } from './store';
import { rpc, getGw } from './api';

/**
 * 메인이 도는 작업(한 번에 하나)을 지켜보는 상태. 화면은 app/JobPanel.jsx 가 그린다.
 * watching: 지금 지켜보는 순번(0 = 없음) · lock: 주 버튼(Btn primary) 잠금 · quiet: 뒤에서 도는 작업이라 창을 안 띄움 · text: 글·고르기 질문
 */
export const jobUi = createStore({ watching: 0, panel: false, title: '작업', log: '', spin: false, cancel: false, show: null, ask: null, text: null, kind: '', dim: false, what: '와니가 작성 중', step: '', pen: '✍️', lock: false, quietLock: false });
const set = jobUi.set;

let cur = null;   // {n, id, since, opt, onDone}
let seq = 0;

/** 작업 시작. opt: quiet 창 안 띄움 · dim 화면 가림 · lock 버튼 잠금 · userAction 사람이 눌렀음(못 돌면 알림) · onSkip 다른 작업 중이라 건너뜀 · onEnd 어떻게든 끝나면 */
export async function runJob(title, path, body, onDone, opt = {}) {
  let r;
  try {
    r = await rpc(path, { ...body, title });
    if (r && r.skipped) { if (opt.userAction) alertErr('다른 작업이 진행 중이에요. 끝난 뒤 다시 눌러 주세요.'); opt.onSkip?.(); opt.onEnd?.(); return; }
  } catch (e) { alertErr(e.message); opt.onEnd?.(); return; }
  watchJob(title, onDone, { ...opt, id: r && r.id });
}
/** 이미 도는 작업에 붙기 (새로고침 뒤 이어 보기 포함) */
export function watchJob(title, onDone, { quiet = false, dim = !getGw(), lock = true, userAction = false, onEnd = null, id = 0 } = {}) {
  const prev = cur, dimQuiet = quiet && dim;
  cur = { n: ++seq, id, since: 0, quiet, dimQuiet, onDone, onEnd, hidden: quiet && { title, log: '', cancel: true } };   // hidden: 창에 안 보이는 동안 모아 두는 것 (떠 있던 창의 글을 덮지 않게)
  set(s => ({ watching: cur.n, kind: '', lock, ...(quiet ? { spin: false, cancel: false, panel: s.panel && !userAction && s.title !== title }   /* 사람이 새로 눌렀거나 같은 일을 다시 하면 지난 창은 접음 */ : { title, log: '', show: null, panel: true, spin: true, cancel: true }), quietLock: quiet && lock ? true : s.quietLock,
    ...(!quiet || dimQuiet ? { dim: true, step: quiet ? '잠시만 기다려 주세요' : '' } : {}) }));
  prev?.onEnd?.();   // 새 작업이 감시를 넘겨받음 — 앞 작업을 기다리던 쪽이 멈추지 않게
}

const WHAT = { apply: '와니가 작성 중', report: '와니가 작성 중', fare: '와니가 교통비 조회 중', 'trip-delete': '와니가 삭제 중', 'gw-delete': '와니가 삭제 중', 'gw-list': '그룹웨어 로그인·품의 상태를 확인 중이에요', 'gw-profile': '그룹웨어에서 내 정보를 불러오는 중이에요', 'report-load': '그룹웨어에서 보고서를 불러오는 중이에요', 'po-read': '와니가 발주서 읽는 중', 'url-read': '와니가 제품 페이지 읽는 중', purchase: '와니가 작성 중', 'purchase-list': '구매의뢰 목록을 읽는 중이에요', visitor: '와니가 작성 중', 'visitor-list': '방문 신청 목록을 읽는 중이에요', settle: '와니가 지출 결의서 채우는 중', 'settle-approvals': '품의 목록을 불러오는 중이에요', pui: '와니가 지출 품의 올리는 중', 'pui-draft': '비슷한 이전 품의를 찾아 칸을 채우는 중이에요', 'pui-items': '예산과목 목록을 불러오는 중이에요', 'refund-check': '정산 환원을 확인하는 중이에요', receipts: '와니가 영수증 읽는 중', login: '그룹웨어 로그인 상태를 확인 중이에요' };
/** 뒤에서 조용히 도는 작업. 새로고침 뒤 이어 볼 때도 창을 안 띄움 */
export const BACKGROUND = ['gw-profile', 'gw-list', 'refund-check', 'pui-items', 'purchase-list', 'visitor-list', 'settle-approvals', 'review-list', 'review-run'];
const READ_ONLY = ['receipts', 'po-read', 'url-read', 'fare', 'report-load'];   // 끝나면 작업 창을 접음 (남아 있으면 입력 버튼을 가림)
const END = ['done', 'error', 'cancelled', 'none'];

async function tick() {
  const w = cur; if (!w) return null;
  const s = await rpc('/api/job', { since: w.since });
  if (cur !== w) return null;   // 그사이 새 작업을 보기 시작함
  if (!w.id && s.id) w.id = s.id;
  if (s.id && s.id !== w.id) return null;   // 다른 작업의 상태
  const q = s.question, running = !q && s.state === 'running', textQ = q && (q.type === 'text' || q.type === 'choice'), watch = running && !w.quiet, up = {};
  if (s.logs?.length) {
    const more = s.logs.join('\n') + '\n'; w.since = s.next;
    if (w.hidden) w.hidden.log += more; else up.log = jobUi.get().log + more;
    if (!w.quiet) up.step = s.logs[s.logs.length - 1].replace(/^[⚠✔—]\s*/, '');
  }
  if (w.hidden && (q || s.state === 'error')) { Object.assign(up, w.hidden); w.hidden = null; }   // 물어볼 게 있거나 실패하면 그때부터 창에
  const what = WHAT[s.kind] || '와니가 처리 중';
  Object.assign(up, { kind: s.kind || '', what, pen: /삭제/.test(what) ? '🧹' : /조회|확인/.test(what) ? '🔍' : '✍️', spin: running && !w.hidden, ask: q && !textQ ? q : null, text: textQ ? { ...q, job: s } : null });
  if (!w.hidden) up.show = q || s.state === 'error' || watch ? { label: watch ? (s.shown ? '작업 보기 닫기' : '👀 작업 보기') : '작업 중인 창 열기', hide: !!(watch && s.shown) } : null;
  if (!w.quiet || w.dimQuiet) up.dim = running;   // 사람이 손봐야 할 땐 가리지 않음
  if (q || s.state === 'error') up.panel = true;
  if (!END.includes(s.state)) { set(up); return s; }
  cur = null;
  const log = up.log ?? jobUi.get().log;
  set({ ...up, watching: 0, lock: false, quietLock: false, cancel: false, spin: false, dim: false, ask: null, text: null, log: w.hidden ? log : log + (s.state === 'error' ? `\n✖ ${s.error}\n` : s.state === 'cancelled' ? '\n— 취소했어요.\n' : '') });
  Promise.resolve().then(() => s.state === 'done' ? w.onDone?.(s.result) : null).catch(e => alertErr(e.message)).finally(() => w.onEnd?.());
  if (s.state === 'done' && READ_ONLY.includes(s.kind)) setTimeout(() => { if (!cur) set({ panel: false }); }, 1500);
  return s;
}
/** 0.7초마다 작업 상태를 물음. 창을 내려 둬도 계속 */
export function useJobPolling() {
  const n = jobUi.use(s => s.watching);
  useQuery({ queryKey: ['job', n], queryFn: tick, enabled: n > 0, refetchInterval: 700, refetchIntervalInBackground: true, staleTime: 0, gcTime: 0 });
}

export const watchingJob = () => !!cur;
export const jobState = () => rpc('/api/job').catch(() => null);
export const isReviewing = s => isBusy(s) && s.kind === 'review-run';
export const isBusy = s => !!s && (s.state === 'running' || s.state === 'waiting');
/** 그룹웨어 창을 쓰는 작업이 끝나면. AI 검토는 몇 분씩 돌고 목록 읽기와 같이 돌아도 되니 기다리지 않음 */
export async function whenGwFree() { if (!isReviewing(await jobState())) await whenJobIdle(); }
export async function whenJobIdle() { while (cur || isBusy(await jobState())) await new Promise(r => setTimeout(r, 800)); }
export const answer = value => { const id = cur?.id || 0; set({ ask: null, text: null }); return rpc('/api/job/answer', { value, id }); };
export const cancelJob = () => rpc('/api/job/cancel');
export const closePanel = () => set({ panel: false, dim: false });
export const alertErr = m => set({ panel: true, title: '오류', log: m, ask: null, show: null });
export const setDim = patch => set(patch);
