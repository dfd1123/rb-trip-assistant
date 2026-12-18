import { getMeta } from '../../lib/api';
import { pad2 } from '../../lib/format';

/* 방문 신청서 값. 화면 칸은 시작·끝 시각과 구역별 체크, 엔진·저장은 time '14:00~16:00' 과 areas [{area, detail}] */
const TEXT = ['name', 'org', 'position', 'phone', 'car', 'date', 'date_end', 'purpose', 'dept', 'host', 'shoot_etc', 'shoot_purpose'];
export const vis = () => getMeta().visitor || { areas: [], shoots: [], lines: {} };

/** "14:00~16:00", "14~16", "오후 2시~4시" (AI·예전 초안) → [시작, 끝]. 못 읽으면 빈 값 */
export function parseTimes(s) {
  const str = String(s || ''); let pm = false;   // 오전·오후 표시가 없으면 앞 시각 것 ('오후 2시~4시')
  const t = [...str.matchAll(/(\d{1,2})(?:\s*[:시]\s*(\d{2}))?/g)].map(m => {
    const before = str.slice(Math.max(0, m.index - 4), m.index), after = str.slice(m.index + m[0].length, m.index + m[0].length + 4);
    if (/오후|저녁|pm/i.test(before) || /^\s*pm/i.test(after)) pm = true; else if (/오전|아침|am/i.test(before) || /^\s*am/i.test(after)) pm = false;
    const h = Number(m[1]) + (pm && Number(m[1]) < 12 ? 12 : 0); return h < 24 ? `${pad2(h)}:${m[2] || '00'}` : '';
  });
  return [t[0] || '', t[1] || ''];
}

export function toForm(d = {}) {
  const [t1, t2] = parseTimes(d.time);
  return { ...Object.fromEntries(TEXT.map(k => [k, d[k] || ''])), memo: d.memo || '', t1, t2, type: d.type || '', count: String(d.count || 1), urgent: d.urgent_reason || '', scope: d.shoot_scope || '', title: d.title || '', manual: !!(d.title && d.manual),
    areas: vis().areas.map(area => { const a = (d.areas || []).find(x => x.area === area); return { area, on: !!a, detail: a?.detail || '' }; }), shoot: d.shoot || [] };
}
export function fromForm(x) {
  const d = { ...Object.fromEntries(TEXT.map(k => [k, x[k].trim()])), time: x.t1 && x.t2 ? `${x.t1}~${x.t2}` : '', type: x.type || '', count: x.count, urgent_reason: x.urgent.trim(), shoot_scope: x.scope || '', memo: x.memo.trim(), areas: x.areas.filter(a => a.on).map(a => ({ area: a.area, detail: a.detail.trim() })), shoot: x.shoot };
  return { ...d, title: (x.manual && x.title.trim()) || titleOf(d) };
}
// 엔진 R.visitorTitle 과 같은 모양
function titleOf(d) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d.date || ''), n = Number(d.count) || 1;
  const tail = [m && `${Number(m[1])}/${Number(m[2])}`, d.org, d.name && `${d.name}${n > 1 ? ` 외 ${n - 1}명` : ''}`].filter(Boolean).join(' ');
  return `외부 방문객 내부 공간 출입 승인 요청의 건${tail ? ` (${tail})` : ''}`;
}
export const shortTitle = t => t.replace(/^외부 방문객 내부 공간 출입 승인 요청의 건\s*/, '').replace(/^\(|\)$/g, '') || t;

export const isBC = d => d.type === 'B' || d.type === 'C';
export const shooting = d => d.shoot.length > 0 && !d.shoot.includes('해당없음');
/** 제출 준비 항목. rows: 보낼 때 하나씩 묻는 칸 · confirm: AI 가 채웠어도 사람이 한 번 보는 칸 (결재선·출입 구역이 갈림) */
export const readyItems = (d, { urgent, t1 }) => [
  { label: '방문 유형', ok: !!d.type, focus: '#vs_type_seg', rows: ['type'], confirm: true },
  { label: '방문자 성명·소속', ok: !!(d.name && d.org && /^\d{1,3}$/.test(d.count.trim()) && Number(d.count) >= 1), focus: d.name ? '#vs_org' : '#vs_name', rows: ['name', 'org', 'position', 'count'] },
  { label: '방문 일정', ok: !!d.date, focus: '#vs_date', rows: ['date'], confirm: true },   // 메모에 날짜가 없어도 AI 가 오늘로 짐작할 때가 있음
  { label: '방문 시간', ok: !!d.time, focus: t1 ? '#vs_t2' : '#vs_t1', rows: ['time'] },
  { label: '방문 목적', ok: !!d.purpose, focus: '#vs_purpose', rows: ['purpose'] },
  { label: '요청 부서·담당자', ok: !!(d.dept && d.host), focus: d.dept ? '#vs_host' : '#vs_dept', rows: ['dept', 'host'] },
  ...(isBC(d) ? [{ label: '출입 요청 구역', ok: d.areas.length > 0, focus: '#vs_areas', rows: ['areas'], confirm: true },
    { label: '촬영/녹음', ok: d.shoot.length > 0 && (!shooting(d) || !!(d.shoot_purpose && d.shoot_scope && (!d.shoot.includes('기타') || d.shoot_etc))), focus: '#vs_shoot', rows: ['shoot', 'shootMore'], confirm: true }] : []),
  ...(urgent ? [{ label: '긴급 방문 사유 (전 영업일·당일 상신)', ok: !!d.urgent_reason, focus: '#vs_urgent', rows: ['urgent'] }] : []),
];
