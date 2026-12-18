import { DONE, REJECTED } from '../../lib/format';

const nz = x => String(x || '').replace(/\s/g, '');
const core = x => nz(x).replace(/^(\([^)]*\)|\[[^\]]*\])+/, '').replace(/(으?로인한)?출장(보고)?(의건)?$/, '');   // '(결재라인수정)[양식] KAI 기술 지원 출장의 건' → 'KAI기술지원'
const dnum = x => String(x || '').replace(/\D/g, '').slice(0, 8);
const day = r => r.ym.replace('-', '') + String(r.day).padStart(2, '0');
const byDay = (a, b) => day(b).localeCompare(day(a));

/**
 * 출장 목록. 그룹웨어 품의가 기준이고, 이 PC 기록(기간·보고서 초안)은 순번으로 붙인다.
 * → {rows: [출장…] 반려가 맨 위, orphans: 어느 출장에도 안 붙은 품의, relink: 끊긴 연결을 다시 이을 것 [{id, row}]}
 */
export function pairTrips(list, gw) {
  const trips = list.map(t => ({ ...t })), map = Object.fromEntries(gw.rows.map(r => [r.key, r])), stOf = k => map[k]?.status || '';
  const byApply = {}, byReport = {}, relink = [];
  trips.forEach(t => { if (t.gwApply) byApply[t.gwApply.key] ??= t; if (t.gwReport) byReport[t.gwReport.key] = t; });
  // 연결이 끊긴 보고 품의를 같은 출장에 다시 붙임 (보고서 올리다 앱을 끈 경우). 같은 사유가 여럿이면 보고 품의일 이전 신청 중 가장 늦은 것
  for (const r of gw.rows) {
    if (byReport[r.key] || !(r.trip === 'report' || /출장\s*보고/.test(r.memo || ''))) continue;
    const t = trips.filter(x => x.gwApply && !x.gwReport && map[x.gwApply.key] && x.reportMemo === (r.memo || '').trim() && day(x.gwApply) <= day(r)).sort((a, b) => byDay(a.gwApply, b.gwApply))[0];
    if (t) { t.gwReport = { key: r.key, ym: r.ym, day: r.day, seq: r.seq }; byReport[r.key] = t; relink.push({ id: t.id, row: r }); }
  }
  const applies = gw.rows.filter(r => (r.trip !== undefined ? r.trip === 'apply' : /출장/.test(r.memo || '')) && !byReport[r.key]);   // trip '' = 다른 양식 문서 (적요에 '출장'이 있어도 출장 아님)

  // 올라간 출장보고서 결재 문서 짝짓기: 이 PC 에서 올린 건 제목으로, 그룹웨어에서 직접 올린 건 출장 이름으로. 문서 하나를 두 출장에 붙이지 않음
  // ponytail: 같은 이름 출장 중 앞의 것만 보고서를 늦게 올리면 짝이 바뀔 수 있음 — 결의서입력 API로 품의↔결의를 직접 잇게 되면 그걸로
  const used = new Set(), paired = {}, recent = [...applies].sort(byDay);
  const pair = (r, same) => {
    const c = gw.docs.filter(d => !used.has(d) && same(d) && dnum(d.date) >= day(r)).sort((a, b) => dnum(a.date).localeCompare(dnum(b.date)));
    const d = c.find((x, i) => !REJECTED.test(x.status) || i === c.length - 1);   // 반려된 뒤 다시 올린 보고서가 있으면 그것
    if (d) { paired[r.key] = d; used.add(d); }
  };
  recent.forEach(r => { const t = byApply[r.key]; if (t) pair(r, d => nz(d.title) === nz(t.reportDocTitle)); });
  recent.forEach(r => { const c = core(r.docTitle || r.memo); if (!paired[r.key] && DONE.test(stOf(r.key)) && c) pair(r, d => core(d.title) === c); });

  const rows = applies.map(r => {
    const t = byApply[r.key], doc = paired[r.key] || null, applySt = stOf(r.key), reportSt = t?.gwReport ? stOf(t.gwReport.key) : '';
    const applyRejected = REJECTED.test(applySt), reportRejected = REJECTED.test(reportSt) || (!!doc && REJECTED.test(doc.status)), approved = DONE.test(applySt);
    const links = t ? [t.gwApply, t.gwReport].filter(Boolean) : [{ key: r.key, seq: r.seq }];
    return {
      r, t, doc, links, applyRejected, reportRejected, rejected: applyRejected || reportRejected,
      locked: links.some(l => map[l.key]?.locked), settled: (r.sent || 0) > 0 || !!doc,
      canReport: approved && !DONE.test(reportSt) && (!doc || REJECTED.test(doc.status)),   // 신청 결재가 끝나야 보고서를 쓸 수 있음
      done: approved && (doc ? DONE.test(doc.status) : DONE.test(reportSt)),
    };
  }).sort((a, b) => b.rejected - a.rejected || byDay(a.r, b.r) || String(b.r.seq).padStart(5, '0').localeCompare(String(a.r.seq).padStart(5, '0')));
  const known = new Set([...trips.flatMap(t => [t.gwApply, t.gwReport].filter(Boolean).map(l => l.key)), ...applies.map(r => r.key)]);
  const orphans = gw.rows.filter(r => !r.locked && !known.has(r.key) && (r.trip !== undefined ? !!r.trip : /출장/.test(r.memo || '')));   // 결재가 걸린 품의는 못 지우니 안 보임
  return { rows, orphans, relink, map };
}
