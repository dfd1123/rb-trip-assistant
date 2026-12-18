import { useMemo, useState } from 'react';
import { useGw, useMeta } from '../../lib/api';
import { jobUi } from '../../lib/job';
import { dropHead } from '../../lib/format';
import { act, useAction } from '../../lib/ui';
import { useShown, useTabEnter } from '../../lib/router';
import { Btn, DateRange, GuideBtn, Link, Pill } from '../../components/bits';
import { TripTabs } from '../../components/extras';
import { Report } from './Report';
import { useReport } from './useReport';
import { pairTrips } from './pair';
import { checkTrips, loadTrips, readGw, removeRows, removeTrip, useRange, useRelink, useTrips, via, writeReport } from './list';

export default function Trips() {
  const shown = useShown('trips'), rp = useReport(), range = useRange(), lock = jobUi.use(s => s.quietLock);
  const check = () => checkTrips(range.range);
  useTabEnter('trips', () => { loadTrips(); check(); });   // 저장된 목록을 먼저 보여 주고 그룹웨어에서 다시 읽음
  useAction('trips.load', loadTrips); useAction('trips.check', check); useAction('refresh.trips', () => { if (!rp.open) check(); return !rp.open; });
  return <section id="tab-trips" className={shown ? undefined : 'hidden'}>
    <TripTabs on="trips" />
    <div className={`card list${rp.open ? ' hidden' : ''}`} id="tripList">
      <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}><div><h2 style={{ margin: 0 }}>신청한 출장 <Via /></h2>
        <p className="sub" style={{ margin: '2px 0 0' }}>출장마다 지금 상태와 다음에 할 일만 보여 줘요. 다 끝난 출장은 숨겨요.</p></div>
        <span className="inline" style={{ gap: 6, flex: 'none' }}><GuideBtn k="trips" /><Btn small id="btnGwList" title="그룹웨어에서 다시 읽기" disabled={lock} onClick={() => readGw(range.range)}><span id="gwRefreshIcon" className={lock ? 'on' : undefined} style={{ display: 'inline-block' }}>↻</span> 새로고침</Btn></span></div>
      <DateRange id="gwRange" title="조회 기간 (기본 최근 3개월, 최대 1년)" months={range.months} onMonths={range.pick} from={{ id: 'gwFrom', ...range.from }} to={{ id: 'gwTo', ...range.to }} />
      <List range={range.range} />
    </div>
    <Report rp={rp} shown={shown} />
  </section>;
}

function Via() {
  const { dev } = useMeta(), r = via.use(s => s.last); if (!dev || !r) return null;
  const sec = `${(r.ms / 1000).toFixed(1)}초`;
  return <span id="gwVia" className={`pill ${r.via === 'api' ? 'ok' : 'bad'}`} title="개발용: 목록을 어떻게 읽었는지">{r.via === 'api' ? `API · ${sec}` : `화면 읽기 · ${sec}${r.apiError ? ' · API 실패: ' + r.apiError.slice(0, 60) : ''}`}</span>;
}

function List({ range }) {
  const trips = useTrips(), gw = useGw(), [showDone, setShowDone] = useState(false);
  const p = useMemo(() => trips && gw && pairTrips(trips, gw), [trips, gw]); useRelink(p?.relink);
  if (!p) return <div id="trips" style={{ marginTop: 8 }}>{trips && <p className="sub">그룹웨어 상태를 확인하는 중이에요…</p>}</div>;
  const n = p.rows.filter(x => x.done).length, rows = p.rows.filter(x => showDone || !x.done);
  return <>
    <div id="trips" style={{ marginTop: 8 }}>{rows.length ? rows.map(x => <Trip key={x.r.key} x={x} map={p.map} range={range} />) : <p className="sub">진행 중인 출장 품의가 없어요.</p>}
      {n > 0 && <p className="sub" style={{ marginTop: 10 }}><Link onClick={() => setShowDone(!showDone)}>결재가 모두 끝난 출장 {n}건 {showDone ? '숨기기' : '보기'}</Link></p>}</div>
    {p.orphans.length > 0 && <Orphans rows={p.orphans} range={range} />}
  </>;
}

const md = d => d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '';
function Trip({ x, map, range }) {
  const { r, t, doc, links, applyRejected, reportRejected } = x;
  const pill = (label, l) => { const g = map[l.key], st = g?.status || ''; return <Pill label={label} st={st} tip={`순번 ${l.seq}${st ? ' · ' + st : ''}${g?.docNo ? ' · ' + g.docNo : ''}`} />; };
  const when = t ? `${md(t.start)}${t.end && t.end !== t.start ? ' ~ ' + md(t.end) : ' 당일'} 출장` : `${Number(r.ym.slice(5, 7))}월 ${r.day}일 신청`;
  return <div className={`item${x.rejected ? ' rejected' : ''}`}><div><b>{dropHead(r.docTitle || r.memo)}</b>{pill('신청', links[0])}
      {doc ? <Pill label="보고" st={doc.status || ''} tip={`${doc.status || ''} · ${doc.docNo}`} /> : x.settled ? <span className="pill ok">정산 전송됨</span> : t?.gwReport && pill('보고', t.gwReport)}
      <div className="sub" style={{ margin: '2px 0 0' }}>{when} · {r.sent > 0 ? `신청 ${r.total}원 · 정산 ${r.sent.toLocaleString('ko-KR')}원` : `${r.total}원`}</div>
      {applyRejected ? <div className="err" style={{ marginTop: 4 }}>신청이 반려됐어요. 반려 사유를 그룹웨어에서 확인하고 [다시 신청]으로 고쳐 올리세요. 반려된 품의는 [삭제]로 지울 수 있어요.</div> : reportRejected && <div className="err" style={{ marginTop: 4 }}>보고서가 반려됐어요. 반려 사유를 확인하고 고쳐서 다시 올리세요.</div>}</div>
    <div className="inline">{!x.locked && <Btn small danger className="del" onClick={() => removeTrip(x, range)}>삭제</Btn>}
      {t && applyRejected && <Btn primary className="again" onClick={() => act('apply.repeat', t.id, true)}>다시 신청</Btn>}
      {x.canReport && <Btn primary className="rep" onClick={() => writeReport(x)}>보고서 작성</Btn>}</div></div>;
}

/** 어느 출장에도 연결되지 않은 품의를 골라 지움 */
function Orphans({ rows, range }) {
  const [picked, setPicked] = useState([]), on = rows.filter(r => picked.includes(r.key));
  return <div id="gwOrphans" style={{ marginTop: 18 }}>
    <div className="inline" style={{ justifyContent: 'space-between' }}><div><b>정리할 품의</b><p className="sub" style={{ margin: '2px 0 0' }}>어느 출장에도 연결되지 않은 출장 품의예요. 필요 없으면 지우세요.</p></div>
      <Btn danger id="btnGwDel" disabled={!on.length} onClick={() => removeRows(on, range)}>선택 삭제</Btn></div>
    <div id="gwRows" style={{ marginTop: 8 }}><table className="gw"><thead><tr><th style={{ width: 28 }}><input type="checkbox" id="gwAllCb" aria-label="모두 고르기" style={{ width: 'auto' }} checked={on.length === rows.length} onChange={e => setPicked(e.target.checked ? rows.map(r => r.key) : [])} /></th><th>품의일</th><th>순번</th><th>적요</th><th className="num">총금액</th><th>결재상태</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.key}><td><input type="checkbox" aria-label={`순번 ${r.seq} 고르기`} style={{ width: 'auto' }} checked={picked.includes(r.key)} onChange={e => setPicked(p => e.target.checked ? [...p, r.key] : p.filter(k => k !== r.key))} /></td><td>{r.ym} {r.day}일</td><td>{r.seq}</td><td>{r.memo || '(적요 없음)'}</td><td className="num">{r.total}</td><td>{r.status || '-'}</td></tr>)}</tbody></table></div>
  </div>;
}
