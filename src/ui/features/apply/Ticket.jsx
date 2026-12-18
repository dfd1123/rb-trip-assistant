import { useMeta, getMeta } from '../../lib/api';
import { won, itemName, list } from '../../lib/format';
import { setFold } from '../../lib/ui';
import { CountTo } from '../../components/bits';
import { fareParts, isOv, readRows } from './useApply';

const MODES = [['car', '🚗 자차'], ['transit', '🚆 대중교통'], ['corporate', '🚐 법인차량']], ICON = { car: '🚗', transit: '🚆', corporate: '🚐' };
const day = (d, t) => { if (!d) return '-'; const x = new Date(`${d}T00:00:00`); return `${x.getMonth() + 1}/${x.getDate()}(${'일월화수목금토'[x.getDay()]})${t ? ' ' + t : ''}`; };
export const applyTotal = v => { const { fare, margin } = fareParts(v); return readRows(v.exps).reduce((s, e) => s + e.amount, 0) + fare + margin; };

/** 출장 티켓: 교통편을 고르고 합계를 보는 곳 */
export function Ticket({ ap }) {
  const meta = useMeta(), { v } = ap, ov = isOv(v), end = v.end || v.start, noCar = meta.config.hasCar === false, from = v.from || getMeta().config.defaultOrigin || '출발지';
  const days = v.start ? Math.round((new Date(`${end}T00:00:00`) - new Date(`${v.start}T00:00:00`)) / 864e5) + 1 : 0;
  const by = {}, add = (k, n) => { by[k] = (by[k] || 0) + n; }, { fare, margin } = fareParts(v);
  readRows(v.exps).forEach(e => add(itemName(meta, e.item), e.amount)); if (fare + margin) add('교통비', fare + margin);
  const pick = m => { if (v.mode === m) return; ap.pickMode(m); if (m === 'corporate') { setFold('aFold', true); setTimeout(() => document.querySelector('#a_corporate_car')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); } };
  const pickGrade = g => { if (v.grade === g) return; ap.form.setValue('grade', g); ap.clear('grade'); ap.recalc(); };
  return <div className={['ticket', !ov && !v.mode && 'pick', ov && !v.grade && 'pickg'].filter(Boolean).join(' ')} id="aTicket">
    <div className="tk-top"><span className="tk-mode" id="tkMode">{ov ? '✈️' : ICON[v.mode] || '🧳'}</span><span className="tk-label">출장 티켓</span><span className="tk-days" id="tkDays">{days > 0 ? days === 1 ? '당일' : `${days - 1}박 ${days}일` : ''}</span></div>
    {!ov && <div className="tk-modes" id="tkModes">{MODES.map(([m, t]) => <button key={m} type="button" data-m={m} className={v.mode === m ? 'on' : undefined} disabled={m === 'car' && noCar} title={m === 'car' && noCar ? '설정에서 자차 없음으로 되어 있어요 (설정 › 내 차에서 바꿀 수 있어요)' : undefined} onClick={() => pick(m)}>{t}</button>)}</div>}
    <div className="tk-hint" id="tkHint">👆 교통편을 골라 주세요 — 고르면 교통비를 바로 계산해요</div>
    {ov && <div className="tk-ov" id="tkOv"><div className="tk-grades" id="tkGrades">{[['가', '미국·유럽·캐나다·싱가포르'], ['나', '그 외 국가']].map(([g, t]) => <button key={g} type="button" data-g={g} className={v.grade === g ? 'on' : undefined} onClick={() => pickGrade(g)}>{g} 등급<small>{t}</small></button>)}</div>
      <div className="tk-fx"><span id="tkFx">{v.rate ? `USD ${v.rate}원${v.rateDate ? ` · ${v.rateDate} 고시` : ''}` : '환율을 불러와 주세요'}</span><span><button type="button" id="tkFxBtn" onClick={ap.lookupRate}>환율 불러오기</button></span></div></div>}
    <div className="tk-route"><div><small>FROM</small><b id="tkFrom">{v.mode === 'corporate' ? v.car || '법인차량' : from}</b></div><div className="tk-arrow">✈︎</div><div className="r"><small>TO</small><b id="tkTo">{v.destination || '출장지'}</b></div></div>
    <div className="tk-dates"><div><small>출발</small><span id="tkStart">{day(v.start, v.startTime)}</span></div><div className="r"><small>복귀</small><span id="tkEnd">{day(end, v.endTime)}</span></div></div>
    <div className="tk-cut" />
    <div className="tk-total"><small>품의 합계</small><CountTo id="tkTotal" value={applyTotal(v)} /></div>
    <div className="tk-break" id="tkBreak">{Object.entries(by).filter(([, n]) => n).map(([k, n]) => <span key={k}>{k} {won(n)}</span>)}{!ov && !v.mode && <span className="need">교통비 · 교통편 선택 필요</span>}</div>
  </div>;
}

/** 제출 준비 체크리스트 항목 */
export function readyItems(v) {
  const ov = isOv(v), has = x => !!String(x || '').trim(), item = (label, ok, focus, optional) => ({ label, ok, focus, optional });
  return [
    ...(ov ? [item('국가 등급', !!v.grade, '#tkGrades button'), item('환율', !!(v.rate && v.rateShot), '#tkFxBtn'), item('항공권', readRows(v.exps).some(e => e.item === 'airfare'), '#a_air')] : [item('교통편', !!v.mode, '#tkModes button')]),
    item('출장 사유', has(v.reason), '#a_reason'), item('출장지', has(v.destination), '#a_destination'), item('날짜', !!v.start, '#a_start'), item('출발·복귀 시각', !!(v.startTime && v.endTime), '#a_start_time + .tsel select'), item('출장목적', has(v.purpose), '#a_purpose'),
    ...(ov ? [item('항공권 견적', has(v.air), '#a_air', true), item('숙박 견적', has(v.hotel), '#a_hotel', true)] : []),
    ...(!ov && v.mode && v.mode !== 'corporate' ? [item('교통비', v.fare !== '', '#a_fare')] : []),
    ...(v.category === '연구과제' ? [item('과제명', has(v.project), '#btnApply')] : []),
    ...(list(v.companions).length ? [item('동행목적', has(v.companionPurpose), '#btnApply')] : []),
  ];
}
