'use strict';
// AI 는 메모에서 '언제 어디에 있었는지'만 뽑고 시각은 여기서 계산한다: 메모 → 통행료 영수증 → 신청서의 출발·복귀 → 지도 소요시간 → 기본값.
// est: 실제 기록이 아닌 시각 (화면에만 '추정'으로 표시)

const { DEFAULT_TIMES, parseTripPeriod } = require('./rules');

const DAY = 1440, WORK_START = 540, WORK_END = 1080;
const UNKNOWN_MINUTES = 120;   // 지도에서 소요시간을 못 찾은 구간 (추정으로 표시됨)
const pad = n => String(n).padStart(2, '0');
const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const up10 = n => Math.ceil(n / 10) * 10, down10 = n => Math.floor(n / 10) * 10;
const squash = s => String(s || '').replace(/\s/g, '');
const dayNo = iso => Date.parse(`${iso}T00:00:00Z`) / 864e5;

/** 주소·장소 → 짧은 지역 이름 ("세종특별자치시 집현동 1095" → 세종, "경북 구미시 3공단로" → 구미) */
function areaOf(text) {
  const t = String(text || '').trim(), m = /([가-힣]+?)(?:특별자치시|특별시|광역시|시|군)(?=\s|$)/.exec(t) || /(서울|부산|대구|인천|광주|대전|울산|세종|제주)/.exec(t);
  return m ? m[1] : t && t.length <= 10 && !/\d/.test(t) ? t : '';
}

/** 메모에 그 시각이 적혀 있는지 (AI 가 지어낸 시각 거르기). "18시" "8:30" "오후 6시" "9~18시" "0830". 날짜 숫자는 시각으로 안 봄 */
function saidTime(memo, t) {
  const min = toMin(t); if (min === null) return false;
  const h = Math.floor(min / 60), mm = min % 60, text = String(memo || '');
  if ((h === 12 && /정오/.test(text)) || (h === 0 && /자정/.test(text))) return true;
  const hs = [...new Set([h, h > 12 ? h - 12 : h])].map(x => `0?${x}`).join('|');
  return new RegExp(`(?<![\\d:./])(?:${hs})\\s*(?::\\s*\\d{2}|시(?!간)|[~\\-–]\\s*\\d{1,2}\\s*(?:시(?!간)|:\\d))`).test(text) || new RegExp(`(?<![\\d./])${pad(h)}${pad(mm)}(?![\\d./])`).test(text);
}

/** AI 답 → 쓸 수 있는 방문 목록. 출장 기간 밖·장소 없는 줄은 버리고, 메모에 없는 시각은 비운다 */
function cleanVisits(raw, { start, end, memo }) {
  const n0 = dayNo(start), days = dayNo(end) - n0 + 1, time = v => { const t = String(v ?? '').trim(); return saidTime(memo, t) ? t : ''; };
  return (Array.isArray(raw) ? raw : []).filter(v => v && typeof v === 'object').map(v => {
    const md = (String(v.date || '').match(/\d+/g) || []).slice(-2).map(Number);
    const day = Array.from({ length: days }, (_, i) => i).find(i => { const d = new Date((n0 + i) * 864e5); return d.getUTCMonth() + 1 === md[0] && d.getUTCDate() === md[1]; });
    const place = String(v.place || '').trim().slice(0, 60);
    return { day, place, area: String(v.area || '').trim().slice(0, 12) || areaOf(place) || place, search: String(v.search || '').trim() || place, leave: time(v.leave), arrive: time(v.arrive), start: time(v.start), end: time(v.end), task: String(v.task || '').trim().slice(0, 80) };
  }).filter(v => v.day !== undefined && v.place).sort((a, b) => a.day - b.day);
}

/** 시각별 일정 {rows: [{date, place, detail, est}], legs, period}. minutes: (from, to) => 분 | null */
function buildSchedule({ start, end, startTime, endTime, home, visits, minutes = () => null, tolls = [] }, legTolls = null) {
  const n0 = dayNo(start), days = Math.max(1, dayNo(end) - n0 + 1), rows = [], legs = [];
  const stamp = t => { const d = new Date((n0 + Math.floor(t / DAY)) * 864e5); return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())} ${pad(Math.floor((t % DAY) / 60))}:${pad(t % 60)}`; };
  const push = (x, place, detail) => rows.push({ date: stamp(x.t), place, detail, est: !!x.est });
  const said = (day, t) => { const m = toMin(t); return m === null ? null : { t: day * DAY + m, said: true }; };
  const def = (day, m) => ({ t: day * DAY + m, est: true });
  // 신청서에 시각이 없으면 앱이 09:00·18:00 을 넣어 두므로, 그 값과 같으면 실제로 적은 것인지 알 수 없다 → 추정으로
  const applied = (day, t, dflt) => { const m = toMin(t); return m === null ? def(day, toMin(dflt)) : { t: day * DAY + m, est: t === dflt }; };
  /** 이동 한 번. dep·arr 중 아는 것으로 나머지를 계산 */
  const move = (from, to, dep, arr) => {
    const took = up10(minutes(from, to) || UNKNOWN_MINUTES), tl = (legTolls && legTolls[legs.length]) || [], first = Math.min(...tl), last = Math.max(...tl);
    let D, A;
    if (dep?.said && arr?.said) { D = dep; A = arr; }
    else if (dep?.said) { D = dep; A = tl.length && up10(last) > dep.t ? { t: up10(last) } : { t: dep.t + took, est: true }; }
    else if (arr?.said) { A = arr; D = { t: Math.min(arr.t - took, down10(first)), est: true }; }
    else if (tl.length) { A = { t: up10(last) }; D = { t: Math.min(A.t - took, down10(first)), est: true }; }
    else if (dep) { D = dep; A = { t: dep.t + took, est: true }; }
    else { A = arr; D = { t: arr.t - took, est: true }; }
    legs.push({ from, to, dep: D.t, arr: A.t });
    return { D, A };
  };
  // 메모에 없는 날은 가장 많이 나온 곳에서 일한 것으로
  const count = {}; visits.forEach(v => { count[v.place] = (count[v.place] || 0) + 1; });
  const main = [...visits].sort((a, b) => count[b.place] - count[a.place])[0];
  const byDay = Array.from({ length: days }, (_, d) => { const l = visits.filter(v => v.day === d).filter((v, i, a) => !i || v.place !== a[i - 1].place); return l.length ? l : [{ ...main, day: d, leave: '', arrive: '', start: '', end: '', task: '' }]; });
  const same = (a, b) => a.place === b.place, name = (x, other) => x.area !== other.area ? x.area : x.place;

  let cur = home, night = home, at = null;   // cur 지금 있는 곳, night 어젯밤 잔 곳, at 방금 도착한 시각
  byDay.forEach((list, d) => {
    const no = `${d + 1}일차`;
    list.forEach((s, j) => {
      const first = !d && !j, lastDay = d === days - 1;
      if (!same(cur, s)) {   // 아침에 이동
        const r = move(cur, s, said(d, s.leave) || (said(d, s.arrive) ? null : first ? applied(0, startTime, DEFAULT_TIMES.start) : def(d, WORK_START)), said(d, s.arrive));
        push(r.D, first ? home.area : cur.area, first ? '출장지 이동' : `${name(s, cur)} 출발`); at = r.A; cur = s;
      }
      // 일을 마치고 오늘 가는 곳: 같은 날 다음 장소 → 마지막 날이면 복귀 → 내일 어제 숙소 쪽에서 일하면 그리로 돌아감 (당일로 다른 곳에 다녀온 날)
      const nextStop = list[j + 1], to = nextStop || (lastDay ? home : !same(night, s) && same(byDay[d + 1][0], night) && !said(d + 1, byDay[d + 1][0].leave) ? night : null);
      const begin = said(d, s.start) || at || def(d, WORK_START), leaving = said(d, s.end);
      let go = null;
      if (to) {
        const arr = nextStop ? said(d, nextStop.arrive) : to === home && lastDay ? said(d, home.arrive) || (leaving ? null : applied(d, endTime, DEFAULT_TIMES.end)) : null;
        const depart = leaving || (nextStop && said(d, nextStop.leave)) || (arr ? null : nextStop ? def(d, WORK_START + Math.round((WORK_END - WORK_START) * (j + 1) / list.length / 10) * 10) : def(d, WORK_END));
        go = move(s, to, depart, arr);
        if (at && !depart?.said && !arr?.said && go.D.t < at.t + 60) { const by = at.t + 60 - go.D.t; go = { D: { t: go.D.t + by, est: true }, A: { t: go.A.t + by, est: true } }; }   // 도착하자마자 떠난 일정이 되지 않게
      }
      const fin = go ? go.D : leaving || def(d, WORK_END), worked = s.start || s.end || fin.t > begin.t;   // 저녁에 도착했거나 아침에 떠난 날은 업무 줄 없이
      const task = s.task ? ` - ${s.task}` : '', arrived = at && (first ? '출장지 도착' : '도착'), bye = to && (to === home ? `${name(home, s)} 복귀` : `${name(to, s)} 출발`);
      if (at && (!worked || (s.start && begin.t !== at.t))) push(at, s.place, arrived);
      if (worked) push(begin, s.place, `${at && begin.t === at.t ? `${arrived} 및 ` : ''}${j ? '' : `${no} `}업무시작${task}`);
      if (go) push(go.D, s.place, worked ? `${nextStop ? '' : `${no} `}업무종료 및 ${bye}` : bye);
      else if (worked && fin.t > begin.t) push(fin, s.place, `${no} 업무종료`);
      at = null;
      if (go) { cur = to; if (nextStop) at = go.A; else push(go.A, to.area, `${to.area} 도착`); }
    });
    night = cur;
  });

  if (!legTolls && tolls.length) {   // 통행료 영수증을 가장 가까운 이동에 붙여 다시 계산. 일정과 3시간 넘게 떨어진 것은 다른 일로 보고 안 씀
    const got = legs.map(() => []);
    for (const x of tolls) {
      const m = toMin(x.time), t = m === null || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) ? NaN : (dayNo(x.date) - n0) * DAY + m;
      const far = legs.map(l => t < l.dep ? l.dep - t : t > l.arr ? t - l.arr : 0), k = far.indexOf(Math.min(...far));
      if (k >= 0 && far[k] <= 180) got[k].push(t);
    }
    if (got.some(g => g.length)) return buildSchedule({ start, end, startTime, endTime, home, visits, minutes, tolls }, got);
  }
  return { rows, legs, period: `${rows[0].date} - ${rows[rows.length - 1].date}` };
}

/** 보고서 초안 + AI 가 뽑은 방문 목록 → 일정 재료. 화면이 들고 있다가 지도 소요시간을 알게 되면 다시 계산한다. 기간을 못 읽으면 null */
function schedulePlan({ draft, period, origin, memo = '', visits = [], homeArrive = '', tolls = [] }) {
  const p = [period, draft.period].map(x => parseTripPeriod(x)).find(x => x.start && x.end >= x.start && dayNo(x.end) - dayNo(x.start) < 60); if (!p) return null;
  const place = String(draft.destination || '').replace(/\s*\([^)]*\)\s*$/, '').trim(), to = (draft.transport || {}).to || '';
  const list = cleanVisits(visits, { start: p.start, end: p.end, memo });
  if (!list.length) {
    if (!place) return null;
    list.push({ day: 0, place, area: areaOf(/\(([^)]*)\)\s*$/.exec(draft.destination)?.[1]) || areaOf(place) || place, search: to || place, leave: '', arrive: '', start: '', end: '', task: '' });
  }
  const from = (draft.transport || {}).from || origin || '', area = areaOf(from) || '출발지';
  return { start: p.start, end: p.end, startTime: p.start_time, endTime: p.end_time, home: { place: from || area, area, search: from, arrive: saidTime(memo, homeArrive) ? homeArrive : '' }, visits: list,
    tolls: (Array.isArray(tolls) ? tolls : []).map(x => ({ date: String(x.date || ''), time: String(x.time || '') })) };
}
/** 오간 두 곳의 열쇠. 가는 길과 오는 길은 소요시간이 같다고 본다 (지도 조회를 반으로) */
const legKey = (a, b) => [squash(a.search), squash(b.search)].sort().join('|');

/** 앱 안에서 AI 에게 보내는 지시문. 일정은 완성된 표가 아니라 방문 목록으로 받는다 */
function reportAiPrompt(draft) {
  const { schedule, period, ...rest } = draft, yaml = require('js-yaml');
  return `너는 레인보우로보틱스 출장보고서 작성 도우미야.
[초안]과 [메모]를 보고 아래 형식의 YAML 하나만 출력해. 설명은 쓰지 마. 메모는 한 줄일 수도, 작업일지·카톡을 그대로 붙여 넣은 것일 수도 있어.

- report: '출장시 담당업무 및 보고사항'. 업무 문체로 정리.
  - 일한 장소가 두 곳 이상이면 장소 이름을 한 줄 쓰고 그 아래에 " - 조치 내용" 을 한 줄씩, 장소 사이는 빈 줄. 한 곳이면 "- " 줄만.
  - 메모에 나온 조치·이슈는 하나도 빼지 말고 한 줄에 하나씩. 호기 번호·부품 이름·숫자는 메모 그대로.
  - 메모에 없는 작업·결과·원인·후속 조치는 절대 지어내지 마. 메모가 짧으면 보고도 짧게.
- visits: 날짜마다 일한 장소. 출장 기간(${period})의 모든 날을 한 줄씩, 하루에 두 곳이면 시간 순서로 두 줄.
  - date: "MM/DD". place: 짧은 장소 이름 (예: 구미 삼성전자). 같은 곳은 글자까지 똑같이. area: 지역 이름만 (예: 구미).
  - search: 네이버 지도에서 찾을 정식 이름 (예: 삼성전자 구미사업장). 신청한 출장지와 같은 곳이면 "${String((draft.transport || {}).to || draft.destination || '').replace(/"/g, '')}" 그대로.
  - leave: 그 장소로 출발한 시각, arrive: 도착한 시각, start: 업무 시작, end: 업무 종료. "HH:MM" 24시간. 메모에 적힌 것만, 없으면 "". 절대 짐작하지 마.
  - task: 그날 한 일이 메모에 날짜별로 나뉘어 있을 때만 20자 안팎. 아니면 "".
  - 메모에 장소 얘기가 없는 날은 신청한 출장지로.
- home_arrive: 마지막 날 복귀해서 도착한 시각. 메모에 있을 때만 "HH:MM", 없으면 "".
- visit_org: 방문기관. 두 곳 이상이면 쉼표로.

\`\`\`yaml
report: |
  구미 삼성전자
   - 물류 2호기 음성 출력 불가 조치 완료
   - 공정 3, 4호기 터치모니터 교체 완료

  대전 한밭대
   - 0, 1번 모터 교체 및 주행 테스트 완료
visit_org: 삼성전자 구미사업장, 한밭대학교
visits:
  - {date: "12/14", place: 구미 삼성전자, area: 구미, search: 삼성전자 구미사업장, leave: "08:00", arrive: "", start: "", end: "20:30", task: ""}
  - {date: "12/16", place: 대전 한밭대, area: 대전, search: 한밭대학교, leave: "", arrive: "", start: "", end: "18:00", task: 모터 교체}
home_arrive: ""
\`\`\`
(위는 형식 예시야. 내용은 쓰지 마.)

[초안]
${yaml.dump(rest, { lineWidth: 1000 })}
[메모]
`;
}

module.exports = { areaOf, saidTime, cleanVisits, buildSchedule, schedulePlan, legKey, reportAiPrompt };
