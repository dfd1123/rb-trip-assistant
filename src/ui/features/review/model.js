import { useQuery } from '@tanstack/react-query';
import { createStore } from '../../lib/store';
import { rpc, queryClient, getMeta, saved } from '../../lib/api';
import { runJob, watchJob, isReviewing, whenJobIdle, jobState, alertErr, cancelJob } from '../../lib/job';
import { ui } from '../../lib/ui';
import { go, goTab, currentTab } from '../../lib/router';

export const VERDICT = { critical: '반려 권고', warning: '확인 필요', pass: '정상' }, LEVEL = { fail: '불일치', warn: '확인', pass: '정상' };

/** known: 회계팀인지 확인했음 · paused: 사람이 [검토 중지]를 누름
 *  picks: @ 로 고른 사람 · expired: 문서를 보던 중 그룹웨어가 로그아웃함 */
const INIT = { rows: [], known: false, sel: '', running: [], job: null, loading: false, paused: false, drafts: {}, picks: {}, posting: '', hint: '왼쪽에서 문서를 고르세요.', opened: 0, expired: false };
export const rv = createStore(INIT);

/* ---------- AI 검토 결과 {reviews: {문서: 결과}, rules, ai} ---------- */
const EMPTY = { reviews: {}, rules: '', ai: '' }, DATA = { queryKey: ['review', 'data'], queryFn: () => rpc('/api/review/data') };
export const getData = () => queryClient.getQueryData(DATA.queryKey) || EMPTY;
export const useData = () => useQuery({ ...DATA, enabled: false }).data || EMPTY;
const patchData = patch => queryClient.setQueryData(DATA.queryKey, { ...getData(), ...patch });
export const reviewOf = (data, d) => data.reviews[d?.docId] || {};
export const todo = (rows, data) => rows.filter(d => d.review && (!reviewOf(data, d).verdict || reviewOf(data, d).error));

/* ---------- 미결문서 목록 ---------- */
const showTab = on => { ui.set({ review: on }); if (!on && currentTab() === 'review') goTab('apply'); };
const shown = () => currentTab() === 'review';
export function resetReview() { rv.set(INIT); queryClient.removeQueries({ queryKey: ['review'] }); pickDoc(''); showTab(!!getMeta().dev); }
async function applyList(r) {
  if (r.allowed) await queryClient.fetchQuery({ ...DATA, staleTime: 0 });
  const { rows: old, sel } = rv.get(), at = old.findIndex(d => d.docId === sel);
  rv.set({ known: true, rows: r.rows }); showTab(r.allowed);
  if (sel && !r.rows.some(d => d.docId === sel)) pickDoc(r.rows[Math.min(Math.max(at, 0), r.rows.length - 1)]?.docId || '');   // 처리한 문서가 빠지면 그 자리의 다음 문서
  else queryClient.invalidateQueries({ queryKey: ['review', 'comments'] });
  autoReview();
}
export async function loadReview(user = false) {
  const onEnd = () => rv.set({ loading: false });
  rv.set({ loading: true });
  if (!rv.get().job) await resumeReview();
  if (rv.get().job) { rpc('/api/review/refresh').then(applyList).catch(e => { if (user) alertErr(e.message); }).finally(onEnd); return; }
  runJob('미결문서 불러오기', '/api/job/review-list', {}, applyList, { quiet: true, dim: false, userAction: user, onEnd, onSkip: () => { if (shown()) setTimeout(loadReview, 5000); } });
}
/** 문서 열기 ('' 이면 닫기) */
export function pickDoc(id) {
  const d = rv.get().rows.find(x => x.docId === id);
  rv.set({ expired: false, sel: d ? id : '', hint: d ? '문서를 여는 중이에요…' : INIT.hint });
  if (shown()) go('review', d ? id : '', { replace: true });
  rpc(d ? '/api/review/open' : '/api/review/close', d ? { docId: d.docId, formId: d.formId } : {}).then(() => rv.set(s => ({ opened: s.opened + 1 }))).catch(e => rv.set({ hint: e.message }));
}

/* ---------- AI 검토 ---------- */
const okKey = () => `rv_ai_ok_${getData().ai}`;
/** 목록을 읽으면 아직 분류하지 않은 문서를 바로 검토. 실패한 문서는 사람이 다시 누를 때만 */
function autoReview() {
  const { rows, job, paused } = rv.get(), data = getData(), ids = todo(rows, data).filter(d => !reviewOf(data, d).error).map(d => d.docId);
  if (ids.length && !job && !paused && data.ai && (shown() || saved.get(okKey()))) runReview(ids, true);
}
export function runReview(ids, auto = false) {
  const { ai } = getData();
  if (!ai) return alertErr('AI 검토는 AI 가 있어야 해요. 설정 › AI 문장 작성에서 골라 주세요.');
  if (!saved.get(okKey())) {
    if (!confirm(`미결 결의서의 본문, 참조 문서, 첨부 증빙, 댓글을 외부 AI(${ai})로 보내 검토해요. 앞으로 새 문서도 목록을 읽을 때 자동으로 보내요.\n\n전산·보안팀 확인을 받았을 때만 계속해 주세요. 계속할까요?`)) return rv.set({ paused: true });
    saved.set(okKey(), '1');
  }
  const [onDone, opt] = track(ids, ids.length);
  runJob('AI 결재 검토', '/api/job/review-run', { ids }, onDone, { ...opt, userAction: !auto });
}
/** 화면을 새로 열었는데 검토가 돌고 있으면 이어서 봄. 목록을 새 작업으로 읽으면 그 검토가 끊김 */
async function resumeReview() {
  const s = await jobState(); if (rv.get().job || !isReviewing(s) || !s.reviewing) return;
  const [onDone, opt] = track(s.reviewing.left, s.reviewing.total);
  watchJob('AI 결재 검토', onDone, opt);
}
function track(left, total) {
  const id = {}; let ok = false, skipped = false;   // id: 이 검토가 아직 화면의 검토인지
  rv.set({ paused: false, running: left, job: { id, done: total - left.length, total } });
  return [() => { ok = true; }, { quiet: true, dim: false, lock: false, onSkip: () => { skipped = true; }, onEnd: async () => {
    if (rv.get().job?.id !== id) return;
    rv.set({ job: null, running: [] });
    if (ok) return queryClient.fetchQuery({ ...DATA, staleTime: 0 }).then(autoReview, () => {});   // 도는 사이 새로 온 문서. 진행 소식이 '끝남'보다 늦게 올 수 있어 저장된 결과로 다시 봄
    const s = skipped ? null : await jobState();
    if (rv.get().paused || (s?.kind === 'review-run' && s.state === 'error')) return;
    await whenJobIdle(); autoReview();   // 다른 작업에 자리를 내준 것이면 끝나고 남은 문서부터
  } }];
}
export const stopReview = () => { rv.set({ paused: true }); cancelJob(); };

let timer;
/** 메인이 보내는 소식: 문서가 처리됐을 수 있음 · 검토 진행 */
export function listenReview() {
  window.api.onReviewChanged?.(closed => { if (closed) rv.set({ hint: '문서가 닫혔어요. 왼쪽에서 다시 고르면 열려요.' }); clearTimeout(timer); timer = setTimeout(loadReview, 1000); });
  window.api.onReviewLogout?.(() => { ui.set({ gw: 'bad' }); rv.set({ expired: true, hint: '오래 쓰지 않아 그룹웨어에서 로그아웃됐어요.' }); });
  window.api.onReviewOpen?.(id => go('review', id));
  window.api.onReviewProgress?.(({ docId, state, review }) => {
    if (review) {
      patchData({ reviews: { ...getData().reviews, [docId]: review } });
      if (!rv.get().drafts[docId]) setDraft(docId, undefined);   // 다시 검토하면 새 문구 (사람이 쓴 글은 그대로)
    }
    rv.set(s => ({ running: [...s.running.filter(x => x !== docId), ...(state === 'run' ? [docId] : [])], job: s.job && (state === 'done' || state === 'error') ? { ...s.job, done: s.job.done + 1 } : s.job }));
  });
}
/** 기준이 바뀌면 예전 판정은 빠져서 오고, 빠진 문서는 바로 다시 검토 */
export async function saveRules(rules) { await rpc('/api/review/rules', { rules }); await queryClient.fetchQuery({ ...DATA, staleTime: 0 }); autoReview(); }
export async function pullRules() { const { rules } = await rpc('/api/review/rules-pull'); await queryClient.fetchQuery({ ...DATA, staleTime: 0 }); autoReview(); return rules; }

/* ---------- 댓글 ---------- */
export const commentsQuery = docId => ({ queryKey: ['review', 'comments', docId], queryFn: async () => (await rpc('/api/review/comments', { docId })).list, enabled: !!docId, staleTime: 0, gcTime: 0 });
export const setDraft = (id, text) => rv.set(s => ({ drafts: { ...s.drafts, [id]: text } }));
export const setPicks = (id, picks) => rv.set(s => ({ picks: { ...s.picks, [id]: picks } }));
/** 글을 나눔. 홀수 번째가 목록에서 고른 멘션(@ 뒤 글자), 손으로 친 @이름 은 글자 그대로 */
export function splitMentions(text, picks = {}) {
  const tags = Object.keys(picks).sort((a, b) => b.length - a.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));   // 긴 이름부터: 김민수가 김민 + 수 로 갈리지 않게
  return tags.length ? text.split(new RegExp(`@(${tags.join('|')})`)) : [text];
}
const mentionParts = (text, picks) => splitMentions(text, picks).map((s, i) => i % 2 ? picks[s] : s).filter(Boolean);
export async function postComment(text) {
  const { sel: docId, posting, picks } = rv.get(); if (!docId || !text || posting) return;
  const parts = mentionParts(text, picks[docId]), who = [...new Set(parts.filter(p => p.empSeq).map(p => `${p.empName}${p.dept ? ` (${p.dept})` : ''}`))];
  const loose = [...new Set(parts.filter(p => !p.empSeq).flatMap(s => s.match(/(?<=^|[\s(])@[^\s@]+/g) || []))];
  if (!confirm('이 문서에 댓글을 등록할까요?\n기안자와 이 문서를 보는 사람에게 보여요.' + (who.length ? `\n\n멘션 알림: ${who.join(', ')}` : '') + (loose.length ? `\n\n${loose.join(', ')} — 목록에서 고르지 않아 글자로만 올라가요.` : ''))) return;
  rv.set({ posting: docId });
  const key = commentsQuery(docId).queryKey;
  try { const r = await rpc('/api/review/comment', { docId, parts }); setDraft(docId, ''); setPicks(docId, undefined); if (rv.get().sel === docId) queryClient.setQueryData(key, r.list); }
  catch (e) { alertErr(e.message); queryClient.invalidateQueries({ queryKey: key }); }
  finally { rv.set({ posting: '' }); }
}
