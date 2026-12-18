import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { rpc, queryClient, saved, setGw } from '../../lib/api';
import { createStore } from '../../lib/store';
import { runJob, alertErr, jobUi, jobState, isBusy } from '../../lib/job';
import { monthsAgo, ymd } from '../../lib/format';
import { ui } from '../../lib/ui';
import { go } from '../../lib/router';

/* ---------- 이 PC 의 출장 기록 ---------- */
const TRIPS = { queryKey: ['trips'], queryFn: async () => {
  const { trips } = await rpc('/api/trips');
  trips.filter(t => !t.gwApply).forEach(t => rpc('/api/trip/forget', { id: t.id }));   // 순번 없는 기록(중간에 멈춘 입력)은 정리
  return trips;
} };
export const loadTrips = () => queryClient.fetchQuery({ ...TRIPS, staleTime: 0 });
export const useTrips = () => useQuery({ ...TRIPS, enabled: false }).data;

/* ---------- 조회 기간: 기본 오늘까지 3개월, 최대 1년. 고른 기간은 이 PC 에 기억 ---------- */
// 끝 날짜는 '오늘'을 따라온다 (gw_follow). 사람이 지난 날로 고른 때만 그 날에 고정 — 멈춰 있으면 오늘 올린 보고서가 조회에서 빠져 [보고서 작성]이 다시 보인다
const follow = () => saved.get('gw_follow') !== '0', setFollow = on => saved.set('gw_follow', on ? '1' : '0');
const at = s => new Date(`${s}T00:00:00`);
function fit({ from, to }) {
  const today = ymd(new Date()); from ||= ymd(monthsAgo(new Date(), 3)); to ||= today;
  if (follow() && to !== today) { const d = at(from); d.setDate(d.getDate() + Math.round((at(today) - at(to)) / 864e5)); from = ymd(d); to = today; }   // 날이 바뀌었으면 같은 길이로 오늘까지
  if (from > to) [from, to] = [to, from];
  const lim = at(to); lim.setFullYear(lim.getFullYear() - 1); if (from < ymd(lim)) from = ymd(lim);
  saved.set('gw_from', from); saved.set('gw_to', to);
  return { from, to };
}
export function useRange() {
  const form = useForm({ defaultValues: useState(() => fit({ from: saved.get('gw_from'), to: saved.get('gw_to') }))[0] }), { register, control, getValues, reset } = form, { from, to } = useWatch({ control });
  const range = () => { const r = fit(getValues()); reset(r); return r; }, today = ymd(new Date()), reread = () => { range(); refresh(range); };
  return {
    range, months: to === today ? [1, 3, 6].find(m => from === ymd(monthsAgo(new Date(), m))) : 0,
    pick: m => { setFollow(true); reset({ from: ymd(monthsAgo(new Date(), m)), to: today }); reread(); },
    from: register('from', { onChange: () => { if (follow()) reset({ from: getValues('from'), to: today }); reread(); } }),
    to: register('to', { onChange: () => { setFollow(getValues('to') >= today); reread(); } }),
  };
}

/* ---------- 그룹웨어에서 다시 읽기 ---------- */
/** 목록을 어떻게 읽었는지 (개발 중에만 보임) */
export const via = createStore({ last: null });
let refunded = false, retry;
/** 정산 환원 점검: 앱을 켜고 한 번, 목록을 보여 준 뒤 뒤에서. 다른 작업 때문에 건너뛰면 다음 목록 때 다시 */
const refundOnce = () => { if (refunded) return; refunded = true; setTimeout(() => runJob('정산 환원 점검', '/api/job/refund-check', {}, null, { quiet: true, onSkip: () => { refunded = false; } }), 500); };
export const readGw = range => runJob('그룹웨어 상태 확인', '/api/job/gw-list', range(), r => { setGw(r.rows, r.reportDocs); via.set({ last: r }); loadTrips(); refundOnce(); }, { quiet: true });
/** 다른 숨은 작업 중이면 끝난 뒤에 */
const refresh = range => { clearTimeout(retry); if (jobUi.get().quietLock) retry = setTimeout(refresh, 1000, range); else readGw(range); };
/** 조용히 확인 (로그인 전이거나 다른 작업 중이면 건너뜀) */
export async function checkTrips(range) { if (ui.get().gw === 'ok' && !isBusy(await jobState())) readGw(range); }

/* ---------- 출장 하나에 하는 일 ---------- */
export function removeTrip({ r, t, links }, range) {
  if (!t) return removeRows([r], range);
  if (!confirm(`'${t.reason}' 출장을 삭제할까요?\n\n그룹웨어 품의(${links.map(l => '순번 ' + l.seq).join(', ')})도 함께 삭제돼요. 결재가 진행 중이면 삭제하지 않아요. 되돌릴 수 없어요.`)) return;
  runJob('출장 삭제', '/api/job/trip-delete', { id: t.id }, () => { loadTrips(); checkTrips(range); });
}
export function removeRows(rows, range) {
  if (!rows.length || !confirm(`그룹웨어에서 품의 ${rows.length}건을 삭제할까요? 되돌릴 수 없어요.\n\n${rows.map(r => `· ${r.ym} ${r.day}일 순번 ${r.seq}  ${r.memo || ''}  ${r.total}`).join('\n')}`)) return;
  runJob(`품의 ${rows.length}건 삭제`, '/api/job/gw-delete', { keys: rows.map(r => r.key) }, () => checkTrips(range));
}
/** 보고서 열기. 이 PC 기록이 없거나 그룹웨어에서 들여온 기록이면 결재 문서 본문을 (다시) 읽어 채움 */
export async function writeReport({ r, t }) {
  if (t && t.status !== '그룹웨어') return go('trips', t.id);
  const { id, filled, note } = await rpc('/api/trip/adopt', { row: r });
  if (!filled) alertErr(`결재 문서 본문을 읽지 못했어요${note ? ' (' + note + ')' : ''}. 기간·출장지는 직접 채워 주세요.`);
  else if (note) alertErr(note);   // 출장일을 못 읽어 품의일로 채운 기간이니 고쳐야 함
  go('trips', id);
}
/** 끊긴 연결을 이 PC 기록에도 남김 */
export const useRelink = links => useEffect(() => { links?.forEach(l => rpc('/api/trip/link-report', l)); }, [links]);
