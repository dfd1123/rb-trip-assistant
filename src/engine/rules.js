'use strict';
// 회사 규칙: 제목, 예산과목, 교통비 계산, 입력 검증. (그룹웨어/브라우저와 무관한 순수 로직)

const yaml = require('js-yaml');

const APPLY_FORM = '출장신청 및 출장경비 사전품의';
const PURCHASE_FORM = '구매의뢰서';   // 결재작성 › 전체 양식 (품의 입력 없이 바로 전자결재)
const PROJECT_PURCHASE_FORM = '구매의뢰서(과제)';   // 국가연구개발과제 구매 전용 (연구기획운영팀 공지 2026-12). 합의·수신및참조·시행자는 양식이 자동 지정 → 앱이 안 넣음
const PURCHASE_PURPOSES = ['생산 운영', '신규 프로젝트', '고객 요청 대응', '품질 개선 / 불량 대응', '설비 유지보수 / 수리', '기타'];
const PURCHASE_RECIPIENTS = ['구매팀', '경영지원부(전자결재용)', ['연구지원팀', '연구기획운영팀']];   // 구매의뢰서 수신및참조 기본. 배열 = 앞 이름이 조직도에 없으면 다음 (2026-11 조직개편)
const PROJECT_DETAIL_REQUIRED = ['기타'];   // 세부 프로젝트명 필수 (다른 프로젝트는 선택). 제목엔 세부 이름이 들어감
const PURCHASE_PROJECTS = ['협동로봇', '천문', '2족보행', '4족보행', '양팔로봇', '관리', 'S사이족보행', '모바일로봇', 'KAI', '기타'];   // '정부과제'는 구매의뢰서(과제) 로만 (2026-12)
const VISITOR_FORM = '외부 방문객 내부 공간 출입 승인 요청의 건';   // 결재작성 › 전체 양식 (예전 '방문자 신청' 양식은 안 씀). 유형 A·B·C 모두 이 양식
const VISITOR_RECIPIENTS = ['경영지원부(전자결재용)'];   // 방문 사실 공유
const VISITOR_AREAS = ['1층', '3층', '4층', '5층', '6층', '7층', '7층 대회의실'];   // 양식 '3. 출입 요청 구역' 줄 순서 (7층이 두 줄)
const VISITOR_SHOOTS = ['해당없음', '사진 촬영 필요', '영상 촬영 필요', '기타'];
// 유형별 결재선 (외부 방문객 프로세스 4-2). 앱은 결재선을 넣지 않고 사람에게 보여 주기만 함
const VISITOR_LINES = { A: ['기안자', '담당자'], B: ['기안자', '기안부서 사업부서장'], C: ['기안자', '기안부서 사업부서장', '방문 사무실 사업부서장'] };
const REPORT_FORM = '출장보고서 및 경비정산 지출결의서';   // 결의서입력 → 결재상신 양식 (예전 '출장보고서 및 정산 품의서'는 안 씀)

// 예산과목 (사업코드도움에서 코드로 검색)
const BUDGET_ITEMS = {
  domestic_transport: ['8120002', '여비교통비(판)_국내교통비'],
  domestic_lodging: ['8120003', '여비교통비(판)_국내숙박비'],
  meal: ['8120004', '여비교통비(판)_식대'],
  overseas_transport: ['8120005', '여비교통비(판)_해외교통비'],
  overseas_lodging: ['8120006', '여비교통비(판)_해외숙박비'],
  airfare: ['8120007', '여비교통비(판)_항공권'],
  overseas_per_diem: ['8120008', '여비교통비(판)_해외일비'],
  travel_etc: ['8120001', '여비교통비(판)_기타'],   // 해외 로밍(여행잡비)·여행자 보험
  vehicle: ['8220000', '차량유지비(판)'],   // 법인차량 주유·통행료·주차 (회계팀: 법인차량 비용은 차량유지비로 — 2026-10-15 결재의견)
  entertainment: ['8130002', '접대비(판)_접대비(카드)'],   // 출장신청 때 [그룹웨어에 입력하기] 창에서 물어 넣음
};
const ENT_MAX = 200000;   // 출장신청 접대비 한도 (창의 기본 금액도 이 값)
// 영수증 종류 (AI 가 영수증을 보고 고름 — 적요 글자로 짐작하지 않음). 차 비용이면 법인차량 출장에선 차량유지비, 주유·항공은 부가세 불공제
const RECEIPT_KINDS = ['주유', '통행료', '주차', '세차', '택시', '버스', '기차', '항공', '숙박', '식사', '기타'];
const CAR_KINDS = ['주유', '통행료', '주차', '세차'], NO_VAT_KINDS = ['주유', '항공'];
// 법인차량 출장의 차 비용(주유·통행료·주차·세차) 영수증은 차량유지비로. 택시·기차 등은 그대로 국내교통비. 사람이 직접 쓴 줄(종류 없음)은 고른 과목 그대로
const vehicleItem = (e, mode) => mode === 'corporate' && e.item === 'domestic_transport' && CAR_KINDS.includes(e.kind)
  ? { ...e, item: 'vehicle', code: BUDGET_ITEMS.vehicle[0], label: BUDGET_ITEMS.vehicle[1] } : e;

const TRANSPORT_MODES = {
  car: { check: ['자차'], autoFare: true },
  transit: { check: ['기차', '버스'], autoFare: true },
  corporate: { check: ['법인차량'], autoFare: false },
  overseas: { check: [], autoFare: false },   // 해외출장: 국내 교통편 체크 없음 (항공·현지교통은 경비 줄로)
};
// 출장신청 양식 '법인차량 이용시' 체크박스 그대로 (양식이 바뀌면 여기만, 화면 목록은 테스트가 맞춰 봄)
const CORPORATE_CARS = ['스타렉스', '스포티지(2550)', '스포티지(5717)', '스포티지(5718)', '캐스퍼', 'QM6', '스포티지(4241)'];
const APPLY_CATEGORIES = ['일반', '연구과제'];
const PROJECT_ITEM = '선급과제비(연구활동비)';   // 연구과제 출장 예산과목 (사업 = 그 과제)
const REPORT_CATEGORIES = ['로봇', '천문', '생산', '기타', '정부과제'];

class InputError extends Error {}

// ---------- 조사 ----------
const DIGIT_FINAL = { 0: 'o', 1: 'ㄹ', 2: null, 3: 'o', 4: null, 5: null, 6: 'o', 7: 'ㄹ', 8: 'ㄹ', 9: null };
function finalConsonant(word) {
  const chars = [...String(word).trim()].reverse();
  const ch = chars.find(c => /[\p{L}\p{N}]/u.test(c));
  if (!ch) return null;
  const code = ch.codePointAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    if (jong === 0) return null;
    return jong === 8 ? 'ㄹ' : 'o';
  }
  if (/\d/.test(ch)) return DIGIT_FINAL[ch];
  if (/ng$/i.test(String(word).replace(/[^\p{L}\p{N}]+$/u, ''))) return 'o';   // Meeting·Setup 아님, -ng = ㅇ 받침
  if (/[lL]/.test(ch)) return 'ㄹ';
  if (/[mnMN]/.test(ch)) return 'o';
  return null; // 영문은 대부분 모음으로 끝나게 읽힘 (비, 씨, 디 ...)
}
/** '로/으로' : 받침 없음·ㄹ받침 → 로, 그 외 → 으로 */
const ro = w => `${w}${finalConsonant(w) === 'o' ? '으로' : '로'}`;
const applyTitle = reason => `[${APPLY_FORM}] ${ro(String(reason).trim())} 인한 출장의 건`;
const reportTitle = reason => `[${REPORT_FORM}] ${String(reason).trim()} 출장 보고의 건`;   // 예: [출장보고서 및 경비정산 지출결의서] KAI 기술 지원 출장 보고의 건

// ---------- 교통비 (네이버 지도) ----------
const toNum = s => Number(String(s).replace(/,/g, ''));
/** '통행료 7,100원 | 연료비 30,307원' → {fuel, toll} */
function parseCarText(text) {
  const fuel = /연료비\s*([\d,]+)\s*원/.exec(text);
  if (!fuel) return null;
  // 통행료는 같은 경로 줄에서만 ("택시비…통행료6,400원연료비29,498원"). 첫 경로가 '통행료 무료'면 0 — 페이지 전체에서 찾으면 다음 경로의 통행료를 읽었음
  const line = text.slice(text.lastIndexOf('\n', fuel.index) + 1, fuel.index);
  const toll = /통행료\s*([\d,]+)\s*원/.exec(line);
  return { fuel: toNum(fuel[1]), toll: toll ? toNum(toll[1]) : 0 };
}
/** 길찾기 첫 경로의 소요시간(분). 못 읽으면 null */
function parseMinutes(text, mode) {
  const transit = mode === 'transit', lines = String(text || '').split(transit ? '상세보기' : '연료비')[0].split('\n');
  const line = lines.find(l => transit ? /^\s*(\d+\s*시간)?\s*(\d+\s*분)?\s*$/.test(l) && /\d/.test(l) : /\d\s*(시간|분).*km/.test(l)) || '', n = re => Number((re.exec(line) || [])[1] || 0);
  return n(/(\d+)\s*시간/) * 60 + n(/(\d+)\s*분/) || null;
}
/** 대중교통 상세의 총 요금 */
function parseTransitText(text) {
  const pats = [/(?:총\s*요금|요금\s*합계|카드\s*요금|총\s*금액)\s*:?\s*([\d,]+)\s*원/, /([\d,]+)\s*원\s*\(?\s*(?:카드|총)/];
  for (const p of pats) { const m = p.exec(text); if (m) return toNum(m[1]); }
  // 2026 네이버 지도: 총 요금 줄이 없고 첫 경로 블록에 구간별 "30분10,700원" 만 있다 → 첫 경로(첫 '상세보기' 전)의 구간 요금 합
  const first = text.split(/상세보기/)[0];
  const legs = [...first.matchAll(/(?:분|시간)\s*([\d,]+)\s*원/g)].map(m => toNum(m[1]));
  return legs.length ? legs.reduce((a, b) => a + b, 0) : null;
}
/** 자차 (연료비+통행료)×2, 대중교통 총요금×2, 원 단위 */
/** 품의 행 적요: 결재 제목에서 양식 이름과 '의 건'을 뺀 것 (예: "RBY1 정비로 인한 출장") */
const GRID_TEXT_MAX = 100;   // 그룹웨어 그리드 글 칸 maxlength — 넘으면 조용히 잘리고, 저장 확인(같은 글인지)이 계속 실패함
const budgetMemo = title => String(title).replace(/^\[[^\]]*\]\s*/, '').replace(/의 건$/, '').trim().slice(0, GRID_TEXT_MAX);
const roundTrip = oneWay => oneWay * 2;

// ---------- 입력 검증 ----------
const FIELD_KO = { reason: '사유', purpose: '출장목적', destination: '출장지', mode: '교통편', transport: '교통편', item: '예산과목', amount: '금액', start: '시작일', end: '종료일', dates: '날짜', report: '보고사항', period: '출장 기간', name: '이름' };
function req(d, key, where) {
  const v = d ? d[key] : undefined;
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) throw new InputError(`${where}: ${FIELD_KO[key] || key}을(를) 넣어 주세요.`);   // 공백만 있는 값도 빈 값
  return v;
}
function amount(v, where) {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;   // 음수는 금액이 아님 (숫자로 오면 그냥 통과하던 것)
  const s = String(v).replace(/[,\s원₩]/g, '');
  if (!/^\d+$/.test(s)) throw new InputError(`${where}: 금액은 숫자여야 합니다: ${v}`);
  return Number(s);
}
function date(v, key) {
  const pad = n => String(n).padStart(2, '0');
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;   // 현지 날짜 (toISOString 은 UTC 라 한국 자정이 전날로 밀림)
  const s = String(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : NaN;   // '2026-02-30' 은 Date.parse 가 3/2 로 받아 줘서 날짜 토막을 되읽어 본다
  if (isNaN(d) || d.getDate() !== Number(s.slice(8, 10))) throw new InputError(`'${key}' 날짜 형식은 YYYY-MM-DD 입니다: ${v}`);
  return s;
}
const asList = v => (v == null || v === '') ? [] : (typeof v === 'string' ? v.split(',') : v).map(s => String(s).trim()).filter(Boolean);
const shortLabel = item => BUDGET_ITEMS[item][1].split('_').pop();

const PROOF_EXT = /\.(png|jpe?g|jfif|gif|webp|bmp|tiff?|pdf)$/i;   // HEIC·HEIF(아이폰 사진)는 받지 않음 (사용자 요청 2026-11-10)
function parseExpenses(rows, where = 'expenses', reason = '') {
  return (rows || []).map((r, i) => {
    const w = `${where}[${i + 1}]`;
    const item = req(r, 'item', w);
    if (!BUDGET_ITEMS[item]) throw new InputError(`${w}: 알 수 없는 item '${item}'. 가능: ${Object.keys(BUDGET_ITEMS).join(', ')}`);
    const memo = (String(r.memo || '').trim() || `출장 ${shortLabel(item)}`).slice(0, GRID_TEXT_MAX);
    return { item, amount: amount(req(r, 'amount', w), w), memo, code: BUDGET_ITEMS[item][0], label: BUDGET_ITEMS[item][1] };
  });
}

function parseApply(data) {
  const where = '신청서';
  const t = req(data, 'transport', where);
  const mode = req(t, 'mode', 'transport');
  if (!TRANSPORT_MODES[mode]) throw new InputError(`transport.mode 는 ${Object.keys(TRANSPORT_MODES).join(', ')} 중 하나입니다: ${mode}`);
  const car = String(t.corporate_car || '');
  if (mode === 'corporate' && car && !CORPORATE_CARS.includes(car)) throw new InputError(`corporate_car 는 ${CORPORATE_CARS.join(', ')} 중 하나입니다.`);
  const transport = {
    mode, to: String(t.to || ''), from: String(t.from || ''), corporate_car: car,
    check: asList(t.check).length ? asList(t.check) : TRANSPORT_MODES[mode].check,
    // 교통비는 자차·대중교통만 (법인차량·해외는 화면에 교통비가 없음 — 숨은 칸에 남은 값이 국내교통비 줄로 들어갈 뻔)
    total: !TRANSPORT_MODES[mode].autoFare || t.total === undefined || t.total === null || t.total === '' ? null : amount(t.total, 'transport.total'),
    screenshot: TRANSPORT_MODES[mode].autoFare ? String(t.screenshot || '') : '',
    place: t.place && Number(t.place.lng) && Number(t.place.lat) ? { name: String(t.place.name || ''), address: String(t.place.address || ''), lng: Number(t.place.lng), lat: Number(t.place.lat) } : null,   // 지역 검색으로 고른 출장지 좌표
  };
  if (TRANSPORT_MODES[mode].autoFare && transport.total === null && !transport.to)
    throw new InputError('도착지(transport.to) 또는 교통비(transport.total)가 필요합니다.');

  const category = String(data.category || '일반');
  if (!APPLY_CATEGORIES.includes(category)) throw new InputError(`category 는 ${APPLY_CATEGORIES.join(', ')} 중 하나입니다.`);
  if (category === '연구과제' && !String(data.project || '').trim()) throw new InputError('연구과제는 과제명이 필수예요.');
  const dates = req(data, 'dates', where);
  const start = date(req(dates, 'start', 'dates'), '시작일'), end = date(req(dates, 'end', 'dates'), '종료일');
  if (end < start) throw new InputError('종료일이 시작일보다 빠릅니다.');
  const hm = (v, k) => { const t = String(v || '').trim(); const h = /^(\d{1,2}):(\d{2})$/.exec(t); if (t && !(h && +h[1] < 24 && +h[2] < 60)) throw new InputError(`${k}은 HH:MM 형식입니다: ${t}`); return t ? t.padStart(5, '0') : ''; };   // 24:00·99:99 는 안 받음
  const startTime = hm(dates.start_time, '출발 시각') || DEFAULT_TIMES.start, endTime = hm(dates.end_time, '복귀 시각') || DEFAULT_TIMES.end;   // 날짜만 알면 9시 출발·18시 복귀로
  if (start === end && startTime && endTime && endTime < startTime) throw new InputError('복귀 시각이 출발 시각보다 빠릅니다.');
  const reason = String(req(data, 'reason', where)).trim();
  const expenses = parseExpenses(data.expenses, 'expenses', reason);
  const ent = expenses.filter(e => e.item === 'entertainment').reduce((s, e) => s + e.amount, 0);
  if (ent > ENT_MAX) throw new InputError(`접대비는 최대 ${ENT_MAX.toLocaleString('ko-KR')}원까지예요 (지금 ${ent.toLocaleString('ko-KR')}원).`);
  const scope = data.scope === '해외' || mode === 'overseas' ? '해외' : '국내';
  let overseas = null;
  if (scope === '해외') {
    const grade = String(data.grade || '');
    if (!OVERSEAS_GRADES.includes(grade)) throw new InputError('해외출장은 국가 등급(가·나)을 골라 주세요. 가 = 미국·유럽·캐나다·싱가포르, 나 = 그 외');
    const rate = Number(data.rate || 0);
    if (!(rate > 0)) throw new InputError('해외출장은 환율(USD)이 필요해요. [환율 조회]를 눌러 주세요.');
    overseas = { grade, rate, rateDate: String(data.rate_date || ''), rateShot: String(data.rate_shot || '') };
  }
  if (expenses.some(e => e.item === 'domestic_transport') && TRANSPORT_MODES[mode].autoFare)
    throw new InputError('국내교통비는 교통비 칸(네이버 지도 조회)으로 넣어 주세요. 경비 목록에서는 빼 주세요.');
  if (asList(data.companions).length && !String(data.companion_purpose || '').trim()) throw new InputError('동행자가 있으면 동행목적도 적어 주세요.');
  return {
    reason, destination: String(req(data, 'destination', where)).trim(), start, end, start_time: startTime, end_time: endTime,
    period: `${start.replace(/-/g, '.')} - ${end.replace(/-/g, '.')}`,
    category, project: String(data.project || ''), transport,
    companions: asList(data.companions), companion_purpose: String(data.companion_purpose || ''),
    purpose: String(req(data, 'purpose', where)).trim(), expenses, scope, overseas,
  };
}

// ---------- 해외출장 (출장여비지급규정 별첨 2·3, 부장 이하) ----------
const OVERSEAS_GRADES = ['가', '나'];
/** 등급별 1일 일비(식대 포함)·1박 숙박 한도, USD. 임원은 별도라 여기선 부장 이하 기준 */
const OVERSEAS_RATES = { 가: { perDiem: 90, lodging: 200 }, 나: { perDiem: 50, lodging: 150 } };
/** 임원: Business, 숙박 한도 가 $280·나 $265, 식대는 실비라 일비 없음 (규정 별첨 2) */
const OVERSEAS_RATES_EXEC = { 가: { perDiem: 0, lodging: 280 }, 나: { perDiem: 0, lodging: 265 } };
// 가 = 미국·유럽·캐나다·싱가포르 (도시 이름으로도). ponytail: 자주 가는 곳만 — 없으면 '나'로 보고 화면에서 바꿀 수 있음
const PLACES_A = ['미국', 'USA', 'US', '뉴욕', '샌프란', '샌프란시스코', '산호세', '실리콘밸리', 'LA', '로스앤젤레스', '라스베가스', '라스베이거스', '시애틀', '보스턴', '시카고', '디트로이트', '오스틴', '샌디에이고', '워싱턴', '휴스턴', '댈러스', '애틀랜타', '피닉스', '덴버',
  '캐나다', '토론토', '밴쿠버', '몬트리올', '싱가포르', '유럽', '영국', '런던', '프랑스', '파리', '독일', '베를린', '뮌헨', '프랑크푸르트', '하노버', '함부르크', '슈투트가르트', '쾰른', '뒤셀도르프', '이탈리아', '로마', '밀라노', '스페인', '마드리드', '바르셀로나',
  '네덜란드', '암스테르담', '벨기에', '브뤼셀', '스위스', '취리히', '제네바', '오스트리아', '빈', '스웨덴', '스톡홀름', '노르웨이', '오슬로', '덴마크', '코펜하겐', '핀란드', '헬싱키', '포르투갈', '리스본', '아일랜드', '더블린', '폴란드', '바르샤바', '체코', '프라하', '헝가리', '부다페스트', '그리스', '아테네'];
// 흔한 말과 같은 이름(빈 시간·US 고객·LA·파리·로마)은 해외로 정하는 근거는 못 되고, 해외가 다른 이름으로 정해졌을 때 등급만 정함
const AMBIGUOUS_PLACES = ['빈', 'US', 'LA', '파리', '로마'];
// 나 = 그 밖. '인도'(장비 인도)·'선전'(홍보)도 같은 이유로 목록에 없음 — 해외면 화면에서 [해외]
const PLACES_B = ['일본', '도쿄', '오사카', '나고야', '후쿠오카', '중국', '상하이', '베이징', '광저우', '홍콩', '대만', '타이베이', '베트남', '하노이', '호치민', '태국', '방콕', '뉴델리', '뭄바이', '벵갈루루', '말레이시아', '쿠알라룸푸르', '인도네시아', '자카르타',
  '필리핀', '마닐라', '호주', '시드니', '멜버른', '두바이', '사우디', '리야드', '이스라엘', '멕시코', '브라질'];
const JOSA = /(에서|에게|으로|까지|부터|에|의|로|은|는|이|가|을|를|과|와|도)$/;
/** 메모를 낱말로 나눠(조사 뗀 꼴, 붙여 쓴 두 낱말 '라스 베가스' 포함) 이름과 '정확히' 같은지 보게 — 글자 일부(파리바게뜨의 파리, 빈패스트의 빈)는 안 맞음 */
function placeTokens(text) {
  const w = String(text || '').split(/[^가-힣A-Za-z]+/).filter(Boolean);
  const all = [...w, ...w.slice(1).map((x, i) => w[i] + x)];
  const cut = (x, re) => { const y = x.replace(re, ''); return y.length >= 2 ? y : x; };   // 떼고 한 글자만 남으면 조사가 아님 ('빈도' ≠ '빈'+'도')
  const bare = x => cut(cut(x, JOSA), /(출장|행)$/);   // 출장 메모라 '미국출장'·'도쿄행'처럼 붙여 쓰는 말
  return new Set(all.flatMap(x => [x, cut(x, JOSA), bare(x)]).map(x => x.toUpperCase()));
}
const hasPlace = (toks, names) => names.some(n => toks.has(n.toUpperCase()));
/** 메모·출장지로 해외 여부와 국가 등급 짐작 */
function overseasGuess(text) {
  const t = String(text || ''), toks = placeTokens(t);
  const sure = n => !AMBIGUOUS_PLACES.includes(n);
  if (!hasPlace(toks, PLACES_A.filter(sure)) && !hasPlace(toks, PLACES_B) && !/해외|국외|출국/.test(t)) return { overseas: false, grade: '' };
  return { overseas: true, grade: hasPlace(toks, PLACES_A) ? '가' : '나' };
}
const md = d => { const [, m, dd] = String(d).split('-'); return `${m}/${dd}`; };
/** 해외출장 품의 경비 줄. 적요 = "04/23~04/30 김종완 1인 해외출장 일비 신청($90 x 8일 x 1,480) - 신청일 환율 기준" (사전품의 작성 예시)
 *  환율은 원 단위로 반올림해 계산·표시 (예시와 같음). 비운 항목(null)은 빼고, 0 은 넣은 그대로 */
function overseasExpenses({ start, end, name, people = 1, grade, rate, rank = 'staff', rates = rank === 'exec' ? OVERSEAS_RATES_EXEC : OVERSEAS_RATES, airfare = null, lodging = null, uberUsd = null, roaming = null, insurance = null }) {
  const days = Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 864e5) + 1, nights = Math.max(0, days - 1);
  const r = Math.round(Number(rate) || 0), g = rates[grade] || OVERSEAS_RATES[grade];
  const pre = `${md(start)}~${md(end)} ${name} ${people}인 해외출장`, rf = r.toLocaleString('en-US');
  const out = [];
  if (airfare !== null) out.push({ item: 'airfare', amount: Number(airfare), memo: `${pre} 항공 비용` });
  if (g.perDiem) out.push({ item: 'overseas_per_diem', amount: g.perDiem * days * r * people, memo: `${pre} 일비 신청($${g.perDiem} x ${days}일 x ${rf}${people > 1 ? ` x ${people}인` : ''}) - 신청일 환율 기준` });
  if (lodging !== null) out.push({ item: 'overseas_lodging', amount: Number(lodging), memo: `${pre} 숙박 비용` });
  else if (nights) out.push({ item: 'overseas_lodging', amount: g.lodging * nights * r * people, memo: `${pre} 숙박 비용(한도 $${g.lodging} x ${nights}박 x ${rf}${people > 1 ? ` x ${people}인` : ''}) - 신청일 환율 기준` });
  if (uberUsd !== null) out.push({ item: 'overseas_transport', amount: Number(uberUsd) * days * r, memo: `${pre} 우버 비용($${Number(uberUsd)} x ${days}일 x ${rf}) - 신청일 환율 기준` });
  if (roaming !== null) out.push({ item: 'travel_etc', amount: Number(roaming), memo: `${pre} 로밍 비용` });
  if (insurance !== null) out.push({ item: 'travel_etc', amount: Number(insurance), memo: `${pre} 여행자 보험 비용` });
  return { expenses: out, days, nights, perDiem: g.perDiem, lodgingCap: g.lodging };   // 화면 안내 문구도 직급별 규정으로
}

/** 정산에 넣는 경비 = 영수증(증빙)이 붙은 줄. 자차 유류대만 예외 — 네이버 지도 기준 금액이라 영수증이 없다 (사용자 요청 2026-11-10: 자차가 아니면 영수증 없는 줄은 집계 안 함). 화면 합계(app.js claimable)도 같은 규칙 */
// 유류비 줄 = 보고서 화면이 네이버 지도로 조회해 넣은 '출장 유류비 (왕복, …)' 줄 (보통 지도 캡처가 증빙으로 붙음 — 캡처를 못 찍었을 때만 이 예외에 걸림).
// 통행료·택시, 예전 초안의 '출장 유류비 및 통행료' 줄은 자차여도 영수증이 있어야 함 (사용자 확인 2026-11-10)
// ponytail: 적요 앞머리로 알아봄 — 사람이 적요를 고치면 영수증 없는 줄로 빠짐(흐린 줄로 보임). 줄에 표시를 따로 달게 되면 그걸로
const FUEL_MEMO = /^출장 유류비 \(/;
const claimable = (e, mode) => (e.proofs || []).length > 0 || (mode === 'car' && e.item === 'domestic_transport' && FUEL_MEMO.test(String(e.memo || '').trim()));

function parseReport(data) {
  const where = '보고서';
  const category = String(data.category || '');
  if (!category) throw new InputError('출장구분을 골라 주세요.');   // 기본값 없음, 필수
  if (!REPORT_CATEGORIES.includes(category)) throw new InputError(`출장구분은 ${REPORT_CATEGORIES.join(', ')} 중 하나입니다.`);
  if (category === '정부과제' && !data.project) throw new InputError('정부과제는 과제명이 필수입니다.');
  if (category === '기타' && !String(data.project || '').trim()) throw new InputError('출장구분 기타는 내용을 적어 주세요.');   // 양식 '과제구분' 칸에 들어감
  const reason = String(req(data, 'reason', where)).trim();
  const out = {
    trip_id: String(data.trip_id || ''), reason, name: String(req(data, 'name', where)).trim(),
    companions: asList(data.companions), category, project: String(data.project || ''),
    period: String(req(data, 'period', where)), destination: String(req(data, 'destination', where)),
    visit_org: String(data.visit_org || ''), purpose: String(req(data, 'purpose', where)).trim(),
    report: String(req(data, 'report', where)).trim(),
    schedule: (data.schedule || []).map(r => ({ date: String(r.date || ''), place: String(r.place || ''), detail: String(r.detail || '').trim() })),
    expenses: parseExpenses(data.expenses, 'expenses', reason),
    attachments: (data.attachments || []).map(String),
    transport_mode: String((data.transport && data.transport.mode) || ''),
  };
  if (!out.schedule.length || out.schedule.some(r => !r.detail)) throw new InputError('출장일정의 세부 활동 내용은 날짜마다 필수예요.');
  // 정산할 경비가 없을 수도 있다(전액 환원). 증빙 없는 줄도 받되 정산(settleLines)에서는 claimable 로 뺀다. 줄마다 증빙 여러 개 가능(채주 한 줄에 다 붙임), 이미지·PDF만
  (data.expenses || []).forEach((e, i) => {
    const proofs = (e.proofs || []).map(String).filter(Boolean);
    const bad = proofs.find(p => !PROOF_EXT.test(p));
    if (bad) throw new InputError(/\.hei[cf]$/i.test(bad) ? `HEIC 사진은 증빙으로 받지 않아요. JPG·PNG로 바꿔서 넣어 주세요: ${bad.split(/[\\/]/).pop()}` : `증빙은 이미지나 PDF만 돼요: ${bad.split(/[\\/]/).pop()}`);
    out.expenses[i].proofs = proofs;
    out.expenses[i].pay = e.pay === 'card' ? 'card' : 'personal';
    out.expenses[i].kind = RECEIPT_KINDS.includes(e.kind) ? e.kind : '';   // 면세 판단에 쓰니 먼저
    out.expenses[i].noVat = noVatOf({ ...out.expenses[i], noVat: e.noVat });   // 법인카드 면세·불공제 (화면에서 고친 값 우선)
    { const ds = String(e.date || ''); out.expenses[i].date = /^\d{4}-\d{2}-\d{2}$/.test(ds) && new Date(`${ds}T00:00:00`).getDate() === Number(ds.slice(8)) ? ds : ''; }   // 없는 날(10-32)은 날짜 없음으로 (자금계획일이 NaN 이 됐음)   // AI 가 영수증에서 읽은 날짜·끼니 (채주 묶기·예산 줄 맞추기)
    out.expenses[i].meal = /^(조식|중식|석식)$/.test(String(e.meal || '')) ? String(e.meal) : '';
    out.expenses[i].people = Math.max(0, Math.round(Number(e.people) || 0));   // 식대 인원 — 빠지면 보낼 때 식대 한도를 1인으로 다시 깎음 (3인 42,000 → 15,000 이 될 뻔)
    out.expenses[i].kind = RECEIPT_KINDS.includes(e.kind) ? e.kind : '';   // AI 가 읽은 영수증 종류 (법인차량 차 비용·면세 판단)
  });
  out.fund = String(data.fund || '');   // 자금과목: 일반경비 / 제조경비 (출장마다 사람이 고름)
  if (!FUNDS.includes(out.fund)) throw new InputError('자금과목(일반경비·제조경비)을 골라 주세요.');
  out.attachments = [...new Set([...out.attachments, ...out.expenses.flatMap(e => e.proofs)])];
  return out;
}

// ---------- 결의서전송(지출 결의) 규칙 ----------
const FUNDS = ['일반경비', '제조경비'];
/** 예산 줄 결제수단·과세구분. 출장 개인경비 = 외상+기타, 법인카드 = 신용카드+과세 (2026-10-16).
 *  개인카드 지출 결의(가이드 06)는 외상+'과세' — 출장 개인경비(기타)와 다르다 */
const PAY_MODES = { personal: { method: '외상', tax: '기타' }, personalCard: { method: '외상', tax: '과세' }, card: { method: '신용카드', tax: '과세' } };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// 공휴일 (주말 아닌 날만 의미 있음). ponytail: 2026~2027 목록만 — 해가 바뀌면 여기에 추가 (음력 명절·대체공휴일·선거일은 해마다 다름)
const HOLIDAYS = new Set([
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-02', '2026-05-05', '2026-05-25', '2026-06-03', '2026-08-17',
  '2026-09-24', '2026-09-25', '2026-09-28', '2026-10-05', '2026-10-09', '2026-12-25',
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16',
  '2027-10-04', '2027-10-11', '2027-12-27',
]);
const workday = d => d.getDay() !== 0 && d.getDay() !== 6 && !HOLIDAYS.has(ymd(d));
/** 그날이 주말·공휴일이면 바로 전 평일 */
const prevWorkday = d => { const x = new Date(d); while (!workday(x)) x.setDate(x.getDate() - 1); return x; };
/** 자금계획일 (올리는 날 기준). 개인경비 = 정기자금일: 1~9일 → 10일, 10~19일 → 20일, 20~24일 → 25일, 25일~말일 → 다음 달 10일.
 *  정기자금일이 주말·공휴일이면 바로 전 평일. 법인카드 = 사용한 달의 다음 달 23일 */
function fundPlanDate(pay, { today = new Date(), usedOn = '' } = {}) {
  if (pay === 'card') { const b = usedOn ? new Date(`${usedOn}T00:00:00`) : today; return ymd(new Date(b.getFullYear(), b.getMonth() + 1, 23)); }
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  // 오늘 뒤의 첫 정기자금일(10·20·25일). 주말이라 앞 평일로 당겼더니 오늘보다 이르면(10/24 토 → 25일 일요일 → 10/23) 그다음 자금일
  const t0 = ymd(today), pays = [0, 1].flatMap(k => [10, 20, 25].map(dd => new Date(y, m + k, dd))).filter(x => x > today);
  return pays.map(x => ymd(prevWorkday(x))).find(w => w >= t0);
}
/** 채주 금액은 공급가액만 넣는다(부가세·총액은 그룹웨어가 계산). 과세(법인카드)면 합계에서 부가세(합계/11, 버림)를 뺀다 */
// 부가세: 개인카드 = 공급가액만(부가세 없음). 법인카드 = 과세면 공급가액+부가세(합계/11, 버림), 면세·불공제(항공권·주유비 등)면 부가세 0
const NO_VAT = /항공|주유|유류|기름|휘발유|경유|LPG|면세|불공제/i;   // 종류를 모를 때(사람이 직접 쓴 줄)만 적요 글자로 짐작 — 화면의 '면세' 칸에서 고칠 수 있음
const noVatOf = e => (e.noVat === true || e.noVat === false) ? e.noVat : (e.item === 'airfare' || e.item === 'entertainment' || (e.kind ? NO_VAT_KINDS.includes(e.kind) : NO_VAT.test(String(e.memo || ''))));
const vatAmount = (total, pay, noVat) => pay === 'card' && !noVat ? Math.floor(total / 11) : 0;
const supplyAmount = (total, pay, noVat = false) => total - vatAmount(total, pay, noVat);
/** 품의한 금액보다 많이 청구할 수 없다: 예산 줄 한도(limit) 안에서 앞 영수증부터 채우고 넘는 만큼 깎는다. 한도를 다 쓰면 나머지 줄은 뺀다
 *  예) 교통비 품의 60,000 · 실제 79,000 → 공급가액 60,000 */
function capToBudget(lines, limit) {   // 한도는 합계(부가세 포함) 기준. 깎은 합계로 공급가액을 다시 계산
  let left = Math.max(0, Number(limit) || 0);
  return lines.map(l => { const amount = Math.min(l.amount, left); left -= amount; return { ...l, amount, supply: supplyAmount(amount, l.pay, l.noVat), vat: vatAmount(amount, l.pay, l.noVat), cut: l.amount - amount }; }).filter(l => l.amount > 0);
}
/** 예산 줄마다 넣을 채주 → [{ index, label, limit, lines, dropped }]. 예산에 없는 과목은 left 로
 *  budgets: [{ 예산과목, 예산과목비고, 품의금액, 미지출액 }] (결의서전송 창 예산내역 그대로)
 *  ① 예산과목비고가 "10/19 …"처럼 날짜로 시작하는 예산 줄엔 그 날짜 영수증만 (19일 식대가 20일 줄에 들어가면 안 됨 — 2026-10-22). 한도 넘치면 깎고 다른 날 줄로 안 넘김
 *  ② 날짜가 없거나 맞는 줄이 없는 영수증은 같은 과목 줄을 앞에서부터 차례로, 한 장이 넘치면 나머지를 다음 줄에 (같은 영수증을 예산 줄마다 또 넣지 않음)
 *     단 날짜 있는 영수증은 다른 날짜 줄로는 안 감 (21일 식대가 19일 줄로 가면 안 됨) — 날짜 없는 줄로만
 *  ③ 한 영수증이 두 줄로 나뉘면 증빙은 첫 조각에만 (같은 파일을 두 번 첨부하지 않음) */
function planPayees(budgets, lines) {
  const n = s => String(s || '').replace(/\s/g, '');
  const num = v => Number(String(v || '').replace(/[^\d]/g, '')) || 0;
  const md = s => { const m = /^(\d{1,2})\/(\d{1,2})/.exec(String(s || '').trim()); return m ? `${+m[1]}/${+m[2]}` : ''; };
  // 비고의 날짜들: "10/19 숙박" → [10/19], "10/19 ~ 20 숙박 예정"·"10/19~10/21 식대" → 구간의 날마다, "10/19 숙박 (2박)" → 밤 수만큼 (전엔 첫 날짜만 봐서 다음 날 영수증이 버려졌음 — 2026-11-10)
  const mdList = s => { const t = String(s || '').trim(), m = /^(\d{1,2})\/(\d{1,2})(?:\s*[~\-–]\s*(?:(\d{1,2})\/)?(\d{1,2})(?![\d:]|\s*(?:인|명|박|시|회|개|건|일\s*(?:간|동안))))?/.exec(t); if (!m || /해외출장/.test(t)) return [];
    if (m[4] && !m[3] && /^\d{1,2}\/\d{1,2}\s*[-–]/.test(t) && /^(?:매|장|끼|식|만|천|원|대|병|잔|팀|부)/.test(t.slice(m[0].length))) m[3] = m[4] = undefined;   // 수량 단위가 붙은 수만 ('2매 KTX'). '10/22-24숙박' 은 구간   // '10/22 - 2매 KTX' 의 2 는 끝 날 아님 ('~' 구간은 붙여 써도 구간)   // 끝 날 뒤 '인·박·시…' 이면 날짜 아님 ('10/22 - 2인 중식')   // 해외출장 줄 적요의 기간은 출장 기간일 뿐 (항공권·보험은 출장 전에 삼)
    const n = /(\d+)\s*박(?:\s*(\d+)\s*일)?/.exec(t), a = new Date(2024, +m[1] - 1, +m[2]);   // 2024: 윤년이라 2/29 도 셈
    const b = m[4] ? new Date(2024, (m[3] ? +m[3] : +m[1]) - 1, +m[4]) : n ? new Date(2024, +m[1] - 1, +m[2] + (n[2] ? +n[2] - 1 : +n[1])) : a;   // N박 = 체크아웃 날까지 (N박 M일과 같게)
    if (b < a) { if (m[3] && +m[3] < +m[1]) b.setFullYear(2025); else if (/^\d{1,2}\/\d{1,2}\s*~/.test(t)) b.setMonth(b.getMonth() + 1); }   // 다음 달로는 '~' 구간만 ('10/30~2'). '10/22 - 2매' 같은 건 그 날 하루   // "12/30~1/2" = 해 넘김, "10/30~2" = 다음 달
    const out = []; for (let x = new Date(a); x <= b && out.length < 62; x.setDate(x.getDate() + 1)) out.push(`${x.getMonth() + 1}/${x.getDate()}`); return out.length ? out : [`${+m[1]}/${+m[2]}`]; };
  const lineMd = l => /^\d{4}-\d{2}-\d{2}$/.test(l.date || '') ? `${+l.date.slice(5, 7)}/${+l.date.slice(8, 10)}` : md(l.memo);
  // 연구과제 품의는 예산과목이 다 같아(선급과제비) 비고로 종류를 보고 영수증 종류에 맞는 줄부터 채운다 (안 그러면 앞 줄부터 채워 영수증이 줄 사이로 쪼개짐)
  const kindOf = s => [/교통|유류|통행|주유|차량|KTX|SRT|택시|버스|기차/i, /숙박/, /식대|식비|조식|중식|석식/].findIndex(re => re.test(String(s || '')));
  const rows = budgets.map((b, index) => { const limit = String(b['미지출액'] ?? '').trim() !== '' ? num(b['미지출액']) : num(b['품의금액']);   /* 미지출액 0 = 이미 다 쓴 줄 (0도 값 — 빈 칸만 품의금액) */ return { index, label: b['예산과목'], lab: n(b['예산과목']), mds: mdList(b['예산과목비고']), kind: kindOf(b['예산과목비고']), limit, room: limit, lines: [], dropped: 0 }; });
  // 주유·통행료는 품의에 잡힌 줄로: 차량유지비 줄이 없으면 국내교통비 줄, 국내교통비 줄이 없으면 차량유지비 줄 (예전 법인차량 품의는 국내교통비로 잡혀 있음). 택시·대중교통은 차량유지비로 안 감
  const has = lab => rows.some(r => r.lab === n(lab));
  const [TR, VH] = [BUDGET_ITEMS.domestic_transport[1], BUDGET_ITEMS.vehicle[1]];
  // 연구과제 출장 품의는 줄이 다 선급과제비(연구활동비) → 영수증 과목(교통·숙박·식대)과 상관없이 그 줄들로 (경영지원부 2026-11-20)
  const labOf = l => !has(l.label) && has(PROJECT_ITEM) ? n(PROJECT_ITEM)
    : n(l.label) === n(VH) && !has(VH) && has(TR) ? n(TR)
    : n(l.label) === n(TR) && !has(TR) && has(VH) && CAR_KINDS.includes(l.kind) ? n(VH) : n(l.label);
  const items = lines.map(l => ({ src: l, left: l.amount, last: null, row: null, lab: labOf(l), kind: kindOf(String(l.label || '').split('_').pop()), md: lineMd(l) })).filter(m => rows.some(r => r.lab === m.lab));
  const put = (r, m) => { const amount = Math.min(m.left, r.room); if (amount <= 0) return; m.left -= amount; r.room -= amount;
    r.lines.push(m.last = { ...m.src, amount, supply: supplyAmount(amount, m.src.pay, m.src.noVat), vat: vatAmount(amount, m.src.pay, m.src.noVat), cut: 0, ...(m.last ? { proofs: [], split: true } : {}) }); };
  for (const m of items) for (const r of m.md ? rows.filter(r => r.lab === m.lab && r.mds.includes(m.md)).sort((x, y) => (y.mds[0] === m.md) - (x.mds[0] === m.md)) : []) {   /* 그 날 시작하는 줄 먼저 (1박 줄이 다음 날까지 덮어도) */ if (m.left <= 0) break; m.row = r; put(r, m); }   // 같은 날짜 줄이 둘이면(조식 줄·중석식 줄) 차례로
  for (const m of items.filter(m => !m.row)) for (const r of rows.filter(r => r.lab === m.lab && (!m.md || !r.mds.length)).sort((x, y) => (y.kind === m.kind) - (x.kind === m.kind))) { if (m.left <= 0) break; put(r, m); }
  // 못 넣은 금액은 그 영수증의 마지막 조각에 cut 으로, 아예 못 넣은 영수증은 (날짜 줄이면 그 줄, 아니면 그 과목 마지막 줄의) dropped 로
  for (const m of items) { if (m.left <= 0) continue; if (m.last) m.last.cut = m.left; else if (m.src.amount > 0) { const r = m.row || [...rows].reverse().find(r => r.lab === m.lab); r.dropped++;
    if (!m.row && m.md && !rows.some(x => x.lab === m.lab && !x.mds.length)) (r.missed = r.missed || []).push(`${m.md} ${m.src.memo || ''} ${m.src.amount.toLocaleString('ko-KR')}원`.replace(/\s+/g, ' ')); } }   // missed: 날짜가 품의 날짜 줄과 안 맞아 못 넣은 영수증 (한도와 다른 이유)
  // 같은 예산 줄에 적요·공급가액이 똑같은 채주가 둘이면(같은 날 택시 2번 등) 그룹웨어에서 '이미 넣은 줄'로 보고 하나를 건너뛴다 → 적요 뒤에 (2) 를 붙여 구분
  for (const r of rows) { const seen = {}; for (const l of r.lines) { const k = `${String(l.memo).replace(/\s/g, '')}|${l.supply}`; seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) l.memo = `${String(l.memo).slice(0, GRID_TEXT_MAX - 5)} (${seen[k]})`; } }   // 띄어쓰기만 다른 적요도 같은 줄로 보임 (줄 찾기가 공백을 무시)
  // 쓴 돈이 없으면(0원 품의·전액 환원) 채주가 0줄이라 그룹웨어가 [전송]을 거부 (환원 줄만 있어도 — 2026-11-20 정효빈) → 첫 예산 줄에 본인 0원 채주
  if (rows.length && !lines.some(l => l.amount > 0)) {
    const zero = budgets.every(b => String(b['품의금액'] ?? '').trim() !== '' && num(b['품의금액']) === 0);
    rows[0].lines.push({ label: rows[0].label, pay: 'personal', amount: 0, supply: 0, vat: 0, cut: 0, memo: zero ? '경비 없음 (0원 품의)' : '경비 없음 (전액 환원)', planDate: fundPlanDate('personal'), proofs: [] });
  }
  const plan = rows.map(({ index, label, limit, lines, dropped, missed }) => ({ index, label, limit, lines, dropped, missed: missed || [] }));
  const left = lines.filter(l => !rows.some(r => r.lab === labOf(l)));
  return { plan, left };
}

/** 식대 규정 한도: 1인 한 끼 조식 8,000 · 중식 15,000 · 석식 15,000 (설정 rates). 영수증이 그보다 크면 인원 × 한도로 깎는다 (8,300 조식 → 8,000).
 *  끼니는 meal 필드, 없으면 적요 글자. 인원은 people, 없으면 1. 끼니를 모르면 안 깎음. 깎인 줄은 paid(원래 금액)·capped 표시 */
const MEAL_RATE_KEY = { 조식: 'breakfast', 중식: 'lunch', 석식: 'dinner' };
function capMealRows(rows, rates = {}) {
  return rows.map(r => {
    if (r.item !== 'meal' || r.failed) return r;
    const kinds = r.meal ? [r.meal] : MEAL_KINDS.filter(([, re]) => re.test(r.memo || '')).map(([k]) => k);   // 직접 쓴 "조식·중식 2건" 은 두 끼 한도의 합 (전엔 첫 끼 한도로 깎았음)
    const rateOf = k => { const v = rates[MEAL_RATE_KEY[k]]; return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); };   // 0 원 한도도 한도 (빈 값만 모름)
    if (!kinds.length || kinds.some(k => rateOf(k) === null)) return r;
    const times = k => r.meal ? 1 : Number((new RegExp(`(?:${MEAL_KINDS.find(([x]) => x === k)[1].source})\\s*(\\d+)\\s*(?:회|끼|번)`, 'i').exec(r.memo || '') || [])[1]) || 1;   // 신청 식대 줄 "아침 2회, 점심 3회"
    const per = kinds.reduce((s, k) => s + rateOf(k) * times(k), 0);
    const cap = per * Math.max(1, Number(r.people) || Number((/(\d+)\s*인/.exec(r.memo || '') || [])[1]) || 1);   // 인원 필드가 없으면 적요의 "3인"
    return Number(r.amount) > cap ? { ...r, amount: cap, paid: Number(r.amount), capped: true } : r;
  });
}
/** 영수증 줄 묶기: 같은 날 식대 여러 장(조식·중식·석식)은 한 줄로 — 금액 합산, 인원은 가장 많은 끼니, 증빙은 전부 그 줄에.
 *  채주내역 한 줄 = 하루 식대 (사용자 요청 2026-10-22). 화면 표는 영수증마다 한 줄이고 채주 넣을 때만 묶는다. 날짜 없는 식대·다른 과목·결제수단 다른 건 그대로.
 *  rows: [{ item, amount, date, memo, vendor, people, pay, proofs }] → 같은 모양. 묶인 줄 memo "10/20 1인 조식·중식 2건" (날짜·인원은 적요에서), dup: 묶인 장수 */
const MEAL_KINDS = [['조식', /조식|아침|breakfast/i], ['중식', /중식|점심|lunch/i], ['석식', /석식|저녁|dinner/i]];
function mergeMealRows(rows) {
  const out = [], byDay = {};
  for (const r of rows) {
    const day = r.item === 'meal' && !r.failed && /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? `${r.date}|${r.pay || ''}|${r.pay === 'card' && r.noVat ? 1 : 0}` : '';
    if (!day) { out.push({ ...r, proofs: [...(r.proofs || [])] }); continue; }
    if (!byDay[day]) out.push(byDay[day] = { ...r, amount: 0, people: 0, proofs: [], parts: [] });
    const g = byDay[day];
    g.amount += Number(r.amount) || 0; g.people = Math.max(g.people, Number(r.people) || 0);
    (r.proofs || []).forEach(p => { if (!g.proofs.includes(p)) g.proofs.push(p); });
    g.parts.push(r);
  }
  return out.map(({ parts, ...r }) => {
    if (!parts || parts.length < 2) return r;
    const kinds = MEAL_KINDS.map(([k, re]) => parts.some(p => p.meal ? p.meal === k : re.test(p.memo || '')) ? k : '').filter(Boolean);   // 끼니 필드 우선, 없으면 적요 글자
    const day = (/^\d{1,2}\/\d{1,2}/.exec(parts[0].memo || '') || [])[0] || '';
    const ppl = Math.max(0, ...parts.map(p => Number(p.people) || Number((/(\d+)\s*인/.exec(p.memo || '') || [])[1]) || 0));   // 묶인 끼니 중 가장 많은 인원
    const memo = [day, ppl ? `${ppl}인` : '', kinds.length ? kinds.join('·') : '식대', `${parts.length}건`].filter(Boolean).join(' ');
    return { ...r, memo, vendor: [...new Set(parts.map(p => p.vendor).filter(Boolean))].join(', '), dup: parts.length };
  });
}

/** 지출 결의(개인카드/개인지출만, 가이드 06). 승인 품의 하나로 지출 결의서 채주를 만든다.
 *  label 은 비워 둔다 — 예산과목이 하나면 settleTransfer 가 그 과목으로 채운다 */
function parseSettle(data) {
  const p = data.pui || {};
  const ym = String(p.ym || '').trim(), day = String(p.day || '').trim(), seq = String(p.seq || '').trim();
  if (!/^\d{4}-\d{2}$/.test(ym) || !/^\d+$/.test(day) || !/^\d+$/.test(seq)) throw new InputError('정산할 승인 품의를 골라 주세요.');
  const purpose = String(data.purpose || '').trim();
  if (!purpose) throw new InputError('집행용도(적요)를 적어 주세요.');
  const fund0 = String(data.fund || '일반경비').trim();
  if (!FUNDS.includes(fund0)) throw new InputError('자금과목은 일반경비·제조경비 중 하나예요.');
  const lines = (Array.isArray(data.expenses) ? data.expenses : []).map((e, i) => {
    const w = `expenses[${i}]`;
    const amt = amount(e.amount === '' || e.amount == null ? 0 : e.amount, w);   // 0 은 유효 (빈 칸만 미입력)
    const memo = String(e.memo || '').trim().slice(0, GRID_TEXT_MAX - 4);   // 같은 적요가 두 줄이면 ' (2)' 를 붙임
    if (!memo) throw new InputError(`${w}: 비용 세부내역(거래처비고)을 적어 주세요.`);
    const fund = String(e.fund || fund0).trim();
    if (!FUNDS.includes(fund)) throw new InputError(`${w}: 자금과목은 일반경비·제조경비 중 하나예요.`);
    const planDate = e.planDate ? date(e.planDate, `${w}.planDate`) : fundPlanDate('personalCard');
    return { label: '', pay: 'personalCard', amount: amt, memo, fund, planDate, proofs: [e.file].filter(Boolean).map(String) };
  });
  if (!lines.length) throw new InputError('지출 줄을 한 줄 이상 넣어 주세요.');
  if (!lines.some(l => l.amount > 0)) throw new InputError('지출 금액이 모두 0원이에요. 금액을 넣어 주세요.');
  return { pui: { ym, day, seq }, purpose, fund: fund0, lines };
}

// 지출 결의 앞 단계 품의의 결재양식 (전자결재상신 창에서 고름 — 사용자 화면 2026-11-16)
const PUI_FORM = '품의서입력(복수)지출';
const INVOICE_EXT = /\.(pdf|png|jpe?g|jfif|webp|docx|xlsx)$/i;
const AI_CONSENT = 'AI 도구 이용 지원 및 비용 환수에 관한 동의서';
/** 지출 품의 (지출 결의 앞 단계). 예산과목은 코드로, 코드를 모르면 이름으로 예산과목 코드도움에서 찾는다.
 *  그룹웨어 '복사'는 결재양식·제목·결재선·본문을 안 가져와 쓸모없음 → 앱이 매번 새로 작성 (사용자 확인 2026-11-16) */
function parsePui(data) {
  const memo = String(data.memo || '').trim().slice(0, GRID_TEXT_MAX);
  if (!memo) throw new InputError('품의 적요를 적어 주세요.');
  const purpose = String(data.purpose || '').trim();
  if (!purpose) throw new InputError('품의목적을 적어 주세요.');
  const lines = (Array.isArray(data.lines) ? data.lines : []).map((e, i) => {
    const w = `lines[${i + 1}]`;
    const code = String(e.code || '').trim(), label = String(e.label || '').trim();
    if (code && !/^\d+$/.test(code)) throw new InputError(`${w}: 예산과목 코드는 숫자예요 (예: 8120002).`);
    if (!code && !label) throw new InputError(`${w}: 예산과목을 골라 주세요.`);
    const lineMemo = String(e.memo || '').trim().slice(0, GRID_TEXT_MAX);
    if (!lineMemo) throw new InputError(`${w}: 적요를 적어 주세요.`);
    if (e.amount === '' || e.amount == null) throw new InputError(`${w}: 품의금액을 넣어 주세요 (0원도 돼요).`);   // 0 은 유효, 빈 칸만 미입력
    const usd = e.usd === '' || e.usd == null || !(Number(e.usd) >= 0) ? '' : Number(e.usd);   // 외화 줄 원금액 (본문·자동 반복 환산용)
    return { code, label, amount: amount(e.amount, w), memo: lineMemo, usd };
  });
  if (!lines.length) throw new InputError('예산 줄을 한 줄 이상 넣어 주세요.');
  if (!lines.some(l => l.amount > 0)) throw new InputError('품의 금액이 모두 0원이에요. 금액을 넣어 주세요.');
  // 청구서 및 견적서 첨부 필수, 여러 개 가능 (예: Claude·Codex 구독 — 사용자 2026-11-16). 예전 반복 기록은 file 하나
  const files = (Array.isArray(data.files) ? data.files : [data.file]).map(f => String(f || '').trim()).filter(Boolean);
  if (!files.length) throw new InputError('청구서 및 견적서 파일을 올려 주세요. 품의에 첨부돼요.');
  if (files.some(f => !INVOICE_EXT.test(f))) throw new InputError('청구서 및 견적서는 PDF·이미지·워드(.docx)·엑셀(.xlsx) 파일이어야 해요.');
  const proofs = (Array.isArray(data.proofs) ? data.proofs : []).map(String).filter(Boolean);   // 외화 청구서: 환율 조회 결과 이미지
  // 개인 AI 도구 이용 지원 품의의 동의서 (Flex 서명본). 개인용인지 팀용인지 앱은 몰라 필수로 막지 않음 — 화면이 물어서 넣음 (사용자 2026-11-16)
  const consent = String(data.consent || '').trim();
  const limit = Number(data.limit) > 0 ? Math.round(Number(data.limit)) : 0;   // 지원 한도: 사용자가 확인 모달에서 넣은 금액까지만 품의 (앱이 정하지 않음 — 사용자 2026-11-16)
  const fx = data.fx && Number(data.fx.rate) > 0 ? { rate: Number(data.fx.rate), date: String(data.fx.date || '') } : null;   // 외화 청구서 환율 (본문 지출 세부내역에)
  return { title: String(data.title || '').trim() || memo, memo, purpose, detail: String(data.detail || '').trim(), files,
    lines: limit ? capTotal(lines, limit) : lines, limit, proofs: consent ? [consent, ...proofs] : proofs, fx };
}
/** 합계를 limit 까지: 앞 줄부터 채우고 넘는 만큼 깎는다 (깎인 줄은 capped 에 원래 금액) */
function capTotal(lines, limit) {
  let left = limit;
  return lines.map(l => { const a = Math.min(l.amount, Math.max(0, left)); left -= a; return a === l.amount ? l : { ...l, amount: a, capped: l.amount }; });
}

/** 지출 품의 결재 제목: '[품의서] 26년 10월 AI 툴 결제 요청의 건' (사용자가 정한 꼴, 2026-11-16). 연월은 청구서 날짜 기준 */
function puiTitle(subject, date = new Date()) {
  const d = typeof date === 'string' && /^\d{4}-\d{2}/.test(date) ? new Date(`${date.slice(0, 7)}-01T00:00:00`) : date instanceof Date ? date : new Date();
  const core = String(subject || '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/^\s*(?:\d{2,4}년\s*)?\d{1,2}월\s*/, '').replace(/\s*(?:요청(?:의\s*건)?|(?:의\s*)?건)\s*$/, '').trim() || '지출';   // '서버 증설 요청'·'10월 …' 이 두 번 붙지 않게
  return `[품의서] ${String(d.getFullYear()).slice(2)}년 ${d.getMonth() + 1}월 ${core} 요청의 건`;
}

/** 지금 알릴 매달 알림 하나: 켜짐 · 이번 달 아직 안 알림 · 만든 달 이후 · 그날 지남(짧은 달은 말일). PC 가 꺼져 있던 날은 켜질 때 따라잡음 */
function dueRepeat(list, now = new Date()) {
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, today = `${ym}-${String(now.getDate()).padStart(2, '0')}`;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const rep = (list || []).find(r => r.on && r.last !== ym && r.done !== ym && ym > r.base && now.getDate() >= Math.min(r.day, lastDay));
  if (rep) return { rep, ym, today };
  // 지난달 알림을 PC 가 꺼져 있어 못 보냈으면 지금이라도 (말일 알림이 사라졌음). ym = 그 지난달
  const p = new Date(now.getFullYear(), now.getMonth() - 1, 1), pym = `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}`;
  const late = (list || []).find(r => r.on && r.last < pym && r.done !== pym && pym > r.base);
  return late ? { rep: late, ym: pym, today } : null;
}

/** 신청 교통비 = 네이버 지도 왕복 + 여유분(자차·대중교통, 기본 2만원). 보고서 정산은 실제 금액으로 */
/** 보고서(정산)의 자차 교통비 줄: 네이버 조회값 중 유류대만 왕복. 통행료·하이패스는 영수증으로 따로 올린다 */
function fuelOnlyExpense(fare) {
  const fuel = Number(fare.fuel) || 0;
  return { item: 'domestic_transport', amount: roundTrip(fuel), memo: `출장 유류비 (왕복, ${fare.basis || '연비 8km/L'} 네이버 지도 기준)`, proofs: fare.screenshot ? [fare.screenshot] : [] };
}
function transportExpense(a, total, margin = 0) {
  const extra = (a.transport.mode === 'car' || a.transport.mode === 'transit') ? Math.max(0, Number(margin) || 0) : 0;
  const base = a.transport.mode === 'car' ? '출장 유류비 및 통행료 (왕복' : '출장 대중교통비 (왕복';
  const memo = `${base}${extra ? ` + 여유 ${extra.toLocaleString('ko-KR')}원` : ''})`;
  return { item: 'domestic_transport', amount: total + extra, memo, code: BUDGET_ITEMS.domestic_transport[0], label: BUDGET_ITEMS.domestic_transport[1] };
}

// ---------- AI 프롬프트 ----------
function applyPrompt(today = ymd(new Date())) {   // 현지 날짜 (toISOString 은 UTC 라 한국 오전 9시 전엔 어제가 됨)
  return `너는 레인보우로보틱스 출장신청서 입력 도우미야.
아래 [메모]를 읽고 YAML 하나만 출력해. 설명이나 다른 말은 쓰지 마.
오늘 날짜는 ${today} 이야. '다음주 화요일' 같은 표현은 실제 날짜로 바꿔.

규칙
- reason: 제목에 들어갈 출장 사유. 짧은 명사구. 끝에 '출장', '건'은 붙이지 마.
  (제목은 "[${APPLY_FORM}] {reason}로 인한 출장의 건" 으로 자동 생성됨)
- destination: 국내 출장지의 정식 이름. 약칭·영문 약자는 풀어서 (예: KAI → 한국항공우주산업, 레인보우로보틱스 판교 AI 사무소). 주소는 지어내지 마 (앱이 네이버 지도에서 붙임)
- category: 일반 | 연구과제   (연구과제면 project 에 과제명)
- transport.mode: car(자차) | transit(대중교통) | corporate(법인차량)
- dates.start_time / end_time: 출발·복귀 시각 HH:MM ('저녁에 출발'→19:00, '3시 복귀'→15:00). 모르면 "" (식대 계산에 쓰임)
- transport.to: 네이버 지도에서 검색할 도착지 (정식 장소명이나 주소. 약자 말고 풀네임, 예: 한국항공우주산업)
- 교통비는 앱이 네이버 지도로 계산하니 expenses 에 국내교통비를 넣지 마.
- expenses.item: domestic_lodging(국내숙박비) | meal(식대)
- 금액을 모르면 그 줄은 빼. 지어내지 마.
- purpose: 출장목적을 2~4문장의 업무 문체로 다듬어. 메모에 없는 사실은 추가하지 마.

출력 형식
\`\`\`yaml
reason: 판교 AI 사무소 RBY1-Muscat 연동 검증
destination: 레인보우로보틱스 판교 AI 사무소
dates: {start: 2026-09-28, start_time: "09:00", end: 2026-10-02, end_time: "18:00"}
category: 일반
project: ""
transport: {mode: car, to: 레인보우로보틱스 판교 AI 사무소}
companions: []
companion_purpose: ""
purpose: |
  판교 AI 연구소의 RBY1 로봇과 Muscat 플랫폼의 정식 연동을 위해 ...
expenses:
  - {item: domestic_lodging, amount: 140000, memo: "출장 숙박비 (2박 × 70,000원)"}
  - {item: meal, amount: 106000, memo: "출장 식대 (아침 2회, 점심 3회, 저녁 3회)"}
\`\`\`

[메모]
`;
}

function reportPrompt(draft) {
  return `너는 레인보우로보틱스 출장보고서 작성 도우미야.
아래 [초안 YAML]의 빈 칸을 [메모]로 채워서 YAML 하나만 출력해. 설명은 쓰지 마.
- report: '출장시 담당업무 및 보고사항'. 수행 내용, 결과, 이슈, 후속 조치를 업무 문체로 정리.
- report 는 일한 장소가 두 곳 이상이면 장소 이름 아래에 " - 조치 내용" 을 한 줄씩.
- schedule: 출발·도착·업무시작·업무종료를 시각 순서로 한 줄씩. date 는 "2026.12.14 08:00" 꼴이고 메모에 시각이 없으면 날짜만. detail 은 그때 한 일(이동, 업무, 면담자, 협의사항).
- expenses 는 실제 쓴 금액으로 고쳐. 모르면 그대로 둬.
- 메모에 없는 사실은 지어내지 마.

[초안 YAML]
${yaml.dump(draft, { lineWidth: 1000 })}
[메모]
`;
}

/** AI 답변에서 \`\`\`yaml 블록(없으면 전체)을 꺼낸다 */
function extractYaml(text) {
  const t = String(text || ''), m = /```ya?ml\s*\n([\s\S]*?)```/i.exec(t) || /```\s*\n([\s\S]*?)```/.exec(t);   // yaml 표시한 블록 먼저 (```YAML 도)
  let data; try { data = yaml.load(m ? m[1] : t, { schema: yaml.JSON_SCHEMA }); } catch (e) { data = null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError('YAML 을 읽지 못했습니다. AI 답변 전체를 그대로 붙여 넣어 주세요.');
  if (typeof data.companions === 'string') data.companions = data.companions.split(/[,、·]/).map(s => s.trim()).filter(Boolean);   // '김철수, 이영희' 처럼 글로 오면 (화면이 .join 에서 죽었음)
  if (Array.isArray(data.report)) data.report = data.report.map(String).join('\n');
  return data;
}

/** 신청 품의(row) → 이 PC 출장 기록. old(전 기록)는 그대로 두고, 본문(f)을 못 읽은 칸은 전 값을 쓴다.
 *  gwApply 가 없으면 보고서 정산이 '신청 품의를 몰라요'로 멈춘다 */
function adoptRecord(old, row, f, { id, reason, pday, now = new Date().toISOString() }) {
  const pa = old.apply || {};
  const or = (v, p) => (v !== '' && v != null && !(Array.isArray(v) && !v.length)) ? v : p;
  return { ...old, id, created: old.created || now, title: applyTitle(reason), status: '그룹웨어',
    gwApply: { key: row.key, ym: row.ym, day: String(row.day), seq: String(row.seq) },
    apply: { reason, destination: or(f && f.destination, pa.destination || ''), start: or(f && f.start, pa.start || pday), end: or(f && f.end, pa.end || pday), start_time: or(f && f.start_time, pa.start_time || DEFAULT_TIMES.start), end_time: or(f && f.end_time, pa.end_time || DEFAULT_TIMES.end),
      category: or(f && f.category, pa.category || '일반'), project: or(f && f.project, pa.project || ''), transport: f && f.transport ? { mode: f.transport, to: '', from: '', total: null } : (pa.transport || { mode: '', to: '', from: '', total: null }),   // 본문을 못 읽으면 교통편 모름 (보고서에서 자차·대중교통 둘 다 안내)
      companions: or(f && f.companions, pa.companions || []), companion_purpose: or(f && f.companion_purpose, pa.companion_purpose || ''), purpose: or(f && f.purpose, pa.purpose || ''), expenses: pa.expenses || [] } };
}

/** 출장 시각을 모를 때 (날짜만 앎): 9시 출발·18시 복귀 (사용자 요청 2026-11-20) */
const DEFAULT_TIMES = { start: '09:00', end: '18:00' };
/** dates {start, end, start_time, end_time} 의 빈 시각을 기본값으로 (날짜가 있을 때만) */
const withDefaultTimes = d => ({ ...d, start_time: d.start_time || (d.start ? DEFAULT_TIMES.start : ''), end_time: d.end_time || (d.end || d.start ? DEFAULT_TIMES.end : '') });

/** 결재 문서 '출장일' 칸 글자 → {start, end, start_time, end_time}. 사람이 쓴 여러 꼴을 받는다:
 *  "2026.10.19 09:00 - 2026.10.20 18:00", "2026-10-19 ~ 2026-10-20", "2026년 10월 19일 ~ 20일", "10/19~10/20", "10월 19일(월) 9시 ~ 10월 20일".
 *  연도가 없으면 base(품의일 'YYYY-MM-DD')의 해 (품의일보다 두 달 넘게 앞서면 다음 해). 못 읽으면 빈 값 — 품의일로 지어내지 않는다 */
function parseTripPeriod(text, base = '') {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const by = Number(String(base).slice(0, 4)) || new Date().getFullYear(), bd = base ? new Date(`${base}T00:00:00`) : null;
  const pad = n => String(n).padStart(2, '0');
  // 해는 네 자리, 또는 "26.11.04" 처럼 두 자리(20년대·30년대만 — "11.04" 의 11 을 해로 보지 않게 세 토막일 때만) (전상민 2026-11-06: 품의 본문 "26.11.04 ~26.11.05" 를 못 읽음)
  const re = /(?:(?<!\d)(\d{4}|[23]\d)\s*[.\-/년]\s*)?(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?(?:\s*\([^)]*\))?(?:\s*(\d{1,2})(?::(\d{2})|\s*시(?:\s*(\d{1,2})\s*분)?))?/g;
  const hits = []; let m;
  while ((m = re.exec(t))) {
    const mo = Number(m[2]), d = Number(m[3]); if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const prev = hits[hits.length - 1];
    let y = m[1] ? (m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1])) : (prev ? prev.y + (mo * 100 + d < prev.mo * 100 + prev.d ? 1 : 0) : by);   // "12/30 ~ 1/2": 끝 날짜는 다음 해
    if (!m[1] && !hits.length && bd && new Date(`${y}-${pad(mo)}-${pad(d)}T00:00:00`) < new Date(bd.getTime() - 60 * 864e5)) y++;
    if (!m[1] && !hits.length && bd && new Date(`${y}-${pad(mo)}-${pad(d)}T00:00:00`) > new Date(bd.getTime() + 300 * 864e5)) y--;   // 해 바뀐 뒤 올린 품의의 "12/29~12/31" 은 지난해
    if (new Date(y, mo - 1, d).getDate() !== d) continue;   // 2/30 같은 없는 날
    const time = m[4] ? `${pad(m[4])}:${m[5] || m[6] || '00'}`.replace(/:(\d)$/, ':0$1') : '';
    hits.push({ y, mo, d, time, end: re.lastIndex });
  }
  if (hits.length === 1) {   // 끝에 월이 빠진 날("10월 19일 ~ 20일", "10.19~20", 월 넘김 "12/30~2") 또는 시각만("10/19 09:00~18:00")
    const h = hits[0], rest = t.slice(h.end), m2 = /^\s*[~\-–]\s*(?:(\d{1,2})(?![\d:]|\s*(?:시|박|주|개|명|회|일\s*(?:간|동안|정)))\s*일?(?:\s*\([^)]*\))?(?:\s*(\d{1,2})(?::(\d{2})|\s*시))?|(\d{1,2}):(\d{2}))/.exec(rest);
    if (m2 && m2[4]) hits.push({ ...h, time: `${pad(m2[4])}:${m2[5]}` });
    else if (m2) { const d = Number(m2[1]); let y = h.y, mo = h.mo; if (d < h.d) { mo++; if (mo > 12) { mo = 1; y++; } }
      if (new Date(y, mo - 1, d).getDate() === d) hits.push({ y, mo, d, time: m2[2] ? `${pad(m2[2])}:${m2[3] || '00'}` : '' }); }
  }
  const iso = h => h ? `${h.y}-${pad(h.mo)}-${pad(h.d)}` : '';
  const a = hits[0], b = hits[1] || hits[0];
  return { start: iso(a), end: iso(b), start_time: a ? a.time : '', end_time: hits[1] ? hits[1].time : '' };
}

/** 구매의뢰서 결재 제목: "[구매의뢰서 - 양팔로봇] 무선 LAN 안테나 연장선 구매 요청의 건" */
const purchaseTitle = (tag, desc) => `[${PURCHASE_FORM}${tag ? ` - ${tag}` : ''}] ${String(desc || '').trim()} 구매 요청의 건`;

/** 구매의뢰서(과제) 결재 제목: "[휴머노이드 2차] 로봇 구동부 제작용 부품 구매의 건" */
const projectTag = (name, year) => `[${name} ${year}차]`;
const projectPurchaseTitle = (name, year, desc) => `${projectTag(name, year)} ${String(desc || '').trim()} 구매의 건`;

/** 줄마다 공급가액·부가세로 나눔. priceVat: 금액이 부가세 포함(온라인 판매가)이면 떼어 냄. 줄에 vat 를 직접 적었으면 그대로 (면세 0 등).
 *  나머지 줄은 누계로 버림 → 줄 부가세 합 = 전체 공급가액의 10% (원 단위 버림, 세금계산서와 같게) */
/** 구매 통화: ISO 코드와 소수 자릿수 (KRW·JPY 0, USD·EUR 2). 계산은 최소 단위(원·센트) 정수로 해서 부동소수점 찌꺼기를 막음 */
function currencyOf(v) {
  const code = String(v == null || v === '' ? 'KRW' : v).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw new InputError(`통화는 KRW·USD 같은 세 글자 코드여야 해요: ${v}`);
  const dp = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits, k = 10 ** dp;
  return { code, krw: code === 'KRW', dp, k, fix: x => Math.round(x * k) / k };
}
/** 외화 금액: 소수점 그대로 ("$1,234.56"·"USD 87.60" → 숫자). 원화는 amount() 가 정수만 받음 */
function money(v, where, cur) {
  if (cur.krw) return amount(v, where);
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
  const s = String(v).replace(/[,\s$€£¥]/g, '').replace(new RegExp(`^${cur.code}`, 'i'), '');
  if (!/^\d+(\.\d+)?$/.test(s)) throw new InputError(`${where}: 금액은 숫자여야 합니다: ${v}`);
  return Number(s);
}
/** 금액 표기: 원화 "4,380" (단위는 부르는 쪽이), 외화 "USD 4,380.00". 단가는 견적서 자릿수 그대로 (87.60000 → 87.60, 0.01235) */
function moneyText(n, code = 'KRW', { unit = false } = {}) {
  const { dp } = currencyOf(code);
  if (code === 'KRW') return Math.round(Number(n) || 0).toLocaleString('ko-KR');
  return `${code} ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: unit ? Math.max(dp, 5) : dp })}`;
}
/** 줄 부가세. k: 통화 최소 단위 배수 (원 1, 달러 100). auto=false 면 직접 적은 줄만 (외화 견적에 국내 부가세 10% 를 지어내지 않음) */
function splitVat(rows, priceVat, k = 1, auto = true) {
  let cum = 0;
  return rows.map(r => {
    if (priceVat) { const vat = r.vat ?? r.amount - Math.round(r.amount / 1.1), amt = r.amount - vat; return { ...r, vat, amount: amt, unit_price: r.qty ? Math.round(amt / r.qty) : amt }; }
    if (r.vat != null) return r;
    if (!auto) return { ...r, vat: 0 };
    const before = Math.floor(cum / 10); cum += Math.round(r.amount * k);
    return { ...r, vat: (Math.floor(cum / 10) - before) / k };
  });
}
/** 구매의뢰서(과제) 만의 칸: 과제명·연차·부가세 여부(필수), 줄 부가세, 대표 품목 외 ○건 */
function parseProjectPurchase(data, rows, priceVat, cur) {
  // 예산 부서 이름을 그대로 고른 경우: '[정] 민군응용개발4차'·'[정]소방로봇_3차' 의 [정](정부과제 표시)·밑줄은 과제명이 아님 (제목이 [[정] 민군응용개발 4차] 가 됐음)
  let name = String(data.project_name || '').trim().replace(/^\[정\]\s*/, ''), year = String(data.project_year ?? '').trim().replace(/\s*차(년도)?$/, '');
  const m = /^(.*[^\s_])[\s_]*(\d{1,2})\s*차(?:년도)?$/.exec(name);   // '휴머노이드 2차' 처럼 과제명에 연차까지 적은 경우
  if (m && year && Number(year) !== Number(m[2])) throw new InputError(`과제명의 ${m[2]}차와 연차 ${year}차가 달라요.`);
  if (m) { name = m[1]; year = m[2]; }
  if (!name) throw new InputError('과제명을 적어 주세요.');
  if (!/^\d{1,2}$/.test(year) || Number(year) < 1) throw new InputError('과제 연차를 숫자로 적어 주세요. (예: 2)');
  year = String(Number(year));
  if (!priceVat && typeof data.vat_included !== 'boolean') throw new InputError('부가세 여부(VAT 포함·미포함)를 골라 주세요.');
  const vat_included = priceVat || data.vat_included;
  let items = splitVat(rows, priceVat, cur.k, cur.krw || vat_included);   // 외화: VAT 포함을 골랐을 때만 10%
  const supply = cur.fix(items.reduce((a, i) => a + i.amount, 0)), vat = cur.fix(items.reduce((a, i) => a + i.vat, 0));
  const real = items.filter(i => i.amount >= 0), lead = real[0] || items[0];   // 할인 줄은 품목 수에 안 셈
  const summary = lead.name + (real.length > 1 ? ` 외 ${real.length - 1}건` : '');
  const dues = [...new Set(items.map(i => i.due).filter(Boolean))], day = d => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1. $2. $3');
  const due_text = dues.length <= 1 ? day(dues[0] || '') : items.filter(i => i.due).map(i => `${i.name}: ${day(i.due)}`).join('\n');   // 한 줄로 묶기 전에
  if (data.lump && real.length > 1) items = [{ ...lead, name: summary, part_no: '', note: '', unit: '식', qty: 1, unit_price: supply, amount: supply, vat }];
  const tag = projectTag(name, year), given = String(data.title || '').trim(), nz = s => s.replace(/\s/g, '');
  if (given && !nz(given).startsWith(nz(tag))) throw new InputError(`제목은 ${tag} 로 시작해야 해요. (과제명·연차 필수)`);
  return { form: 'project', project_name: name, project_year: year, items, supply, vat, vat_included, total: cur.fix(supply + (vat_included ? vat : 0)), due_text, title: given || projectPurchaseTitle(name, year, summary) };
}

/** 구매의뢰서 입력 검증 (화면 → 엔진). data.form 'project' = 구매의뢰서(과제). 금액 0 도 그대로 (사용자가 넣은 값) */
function parsePurchase(data) {
  const isProject = data.form === 'project', cur = currencyOf(data.currency);
  const unitFix = cur.krw ? Math.round : x => Math.round(x * 1e5) / 1e5;   // 외화 단가는 소수 5자리까지 (견적서 87.60000)
  const items = asList(data.items ? [] : []).length ? [] : (Array.isArray(data.items) ? data.items : []);
  if (!items.length) throw new InputError('구매 요청 내역이 비어 있어요. 발주서를 올리거나 줄을 추가해 주세요.');
  const rows = items.map((it, i) => {
    const w = `items[${i}]`;
    const name = String(it.name || '').trim(); if (!name) throw new InputError(`${w}: 품명이 없어요.`);
    // 수량은 소수 가능 (케이블 1.5m 등). 단가가 비고 금액만 있으면 금액 ÷ 수량
    const qs = String(it.qty === '' || it.qty == null ? 1 : it.qty).replace(/[,\s]/g, '');
    if (!/^\d+(\.\d{1,3})?$/.test(qs)) throw new InputError(`${w}: 수량은 0 이상의 숫자여야 해요: ${it.qty}`);
    const qty = Number(qs);
    const empty = x => x === '' || x == null;
    const signed = (x, k) => { const s = String(x).replace(/[,\s원₩]/g, ''); const neg = /^-/.test(s); return (neg ? -1 : 1) * money(neg ? s.slice(1) : s, k, cur); };   // 견적서 할인 줄(-10,000)은 받음
    const amt = empty(it.amount) ? null : cur.fix(signed(it.amount, `${w}.amount`));
    const unit_price = empty(it.unit_price) ? (amt !== null && qty ? unitFix(amt / qty) : 0) : unitFix(signed(it.unit_price, `${w}.unit_price`));
    const row = { name, part_no: String(it.part_no || '').trim(), unit: String(it.unit || 'EA').trim() || 'EA', qty, unit_price,
      amount: amt === null ? cur.fix(qty * unit_price) : amt, due: String(it.due || '').trim(), note: String(it.note || '').trim().slice(0, 80),
      ...(isProject ? { vat: empty(it.vat) ? null : cur.fix(signed(it.vat, `${w}.vat`)) } : {}) };
    return row;   // 납기 요청일자는 선택
  });
  const purpose = String(data.purpose || '').trim();
  if (!isProject && !PURCHASE_PURPOSES.includes(purpose)) throw new InputError('구매목적을 골라 주세요.');
  const project = String(data.project || '').trim();
  if (!isProject && project === '정부과제') throw new InputError(`과제 구매는 '${PROJECT_PURCHASE_FORM}' 양식으로 올려요. [과제 구매]를 골라 주세요.`);
  if (!isProject && !PURCHASE_PROJECTS.includes(project)) throw new InputError('프로젝트명을 골라 주세요.');
  const purpose_etc = String(data.purpose_etc || '').trim(), project_etc = String(data.project_etc || '').trim();
  if (!isProject && purpose === '기타' && !purpose_etc) throw new InputError('구매목적 기타 내용을 적어 주세요.');
  if (!isProject && PROJECT_DETAIL_REQUIRED.includes(project) && !project_etc) throw new InputError(`${project}는 세부 프로젝트명을 적어 주세요.`);
  const urgency = String(data.urgency || '일반').trim();
  if (!['긴급', '일반'].includes(urgency)) throw new InputError('긴급도는 긴급·일반 중 하나예요.');
  const v = data.vendor || {};
  const vendor = { name: String(v.name || '').trim(), contact: String(v.contact || '').trim(), phone: String(v.phone || '').trim(), email: String(v.email || '').trim() };
  if (!vendor.name) throw new InputError('거래처 이름이 없어요.');
  const supply = cur.fix(rows.reduce((a, r) => a + r.amount, 0));
  if (supply < 0) throw new InputError('구매 금액 합계가 0원보다 작아요. 할인 줄 금액을 확인해 주세요.');
  // 온라인 판매가(제품 페이지)는 이미 부가세 포함 → 합계는 그대로 더하고 'VAT포함'. 발주서는 공급가액 + 부가세
  const price_vat = cur.krw && (data.price_vat === undefined ? Boolean(data.link && data.link.url && data.link.priceVat !== 'excl') : Boolean(data.price_vat));   // 외화 가격(해외 쇼핑몰)에서는 국내 부가세를 떼지 않음
  const pj = isProject ? parseProjectPurchase(data, rows, price_vat, cur) : null;
  const vat_included = price_vat || Boolean(data.vat_included);
  const total = data.total === '' || data.total == null ? (vat_included && !price_vat ? cur.fix(supply + Math.floor(Math.round(supply * cur.k) / 10) / cur.k) : supply)   /* 부가세 원 단위 버림 (세금계산서와 같게) */ : cur.fix(money(data.total, 'total', cur));
  const reason = String(data.reason || '').trim(); if (!reason) throw new InputError('구매 상세 사유를 적어 주세요.');
  const title = pj ? pj.title : String(data.title || '').trim() || purchaseTitle(project_etc || project, rows[0].name + ((n => n > 1 ? ` 외 ${n - 1}건` : '')(rows.filter(r => r.amount >= 0).length)));   // 할인 줄은 품목 수에 안 셈
  const file = String(data.file || '').trim();
  const l = data.link || {};
  if (file && l.url) throw new InputError('발주서 파일과 제품 페이지는 둘 중 하나만 쓸 수 있어요.');
  const link = l.url && /^https?:\/\//i.test(String(l.url)) ? { url: String(l.url).trim(), title: String(l.title || '').trim().slice(0, 120), shot: String(l.shot || '').trim(), ...(l.priceVat ? { priceVat: String(l.priceVat) } : {}) } : null;   // 제품 페이지 (사유에 링크·캡처)
  if (!file && !link) throw new InputError('발주서 파일이나 제품 페이지가 있어야 해요.');
  return { items: rows, link, price_vat, purpose, purpose_etc, project, project_etc, urgency, substitutable: Boolean(data.substitutable), vendor, supply, vat_included, total, currency: cur.code, reason, title, file, memo: String(data.memo || '').trim(), ...(pj || { form: 'normal' }) };
}

/** 외부 방문객 결재 제목: "외부 방문객 내부 공간 출입 승인 요청의 건 (11/5 현대자동차 김철수 외 2명)" */
function visitorTitle({ date, org, name, count }) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date || '');
  const who = [org, name && `${name}${count > 1 ? ` 외 ${count - 1}명` : ''}`].filter(Boolean).join(' ');
  const tail = [m && `${Number(m[1])}/${Number(m[2])}`, who].filter(Boolean).join(' ');
  return `${VISITOR_FORM}${tail ? ` (${tail})` : ''}`;
}
/** 방문 최소 1영업일 전 상신: 방문 전 마지막 평일(전 영업일)이 오늘이거나 지났으면 긴급 (금요일에 월요일 방문, 당일 방문 등) */
const visitorUrgent = (date, today = new Date()) => {
  const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() - 1);
  return ymd(prevWorkday(d)) <= ymd(today);
};
const WEEK = '일월화수목금토';
const dayLabel = iso => `${iso} (${WEEK[new Date(`${iso}T00:00:00`).getDay()]})`;

/** 외부 방문객 신청 검증 (화면 → 엔진). 유형 A(1층 로비 견학)는 구역·촬영 칸을 비움 (양식: "유형 A의 경우는 기재할 필요가 없습니다") */
function parseVisitor(data, { today = new Date() } = {}) {
  const s = x => String(x ?? '').trim();
  const type = s(data.type);
  if (!['A', 'B', 'C'].includes(type)) throw new InputError('방문 유형(A·B·C)을 골라 주세요.');
  const name = s(data.name), org = s(data.org);
  if (!name) throw new InputError('방문자 성명을 적어 주세요.');
  if (!org) throw new InputError('방문자 소속(회사명)을 적어 주세요.');
  const cs = s(data.count === '' || data.count == null ? 1 : data.count).replace(/명$/, '');   // 0명은 1명으로 바꾸지 않고 오류
  if (!/^\d{1,3}$/.test(cs) || Number(cs) < 1) throw new InputError(`방문 인원은 1 이상의 숫자여야 해요: ${data.count}`);
  const count = Number(cs);
  const date = s(data.date), date_end = s(data.date_end);
  const okDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(new Date(`${x}T00:00:00`));
  if (!okDate(date)) throw new InputError('방문 일정(날짜)을 골라 주세요.');
  if (date < ymd(today)) throw new InputError(`방문일(${date})이 지났어요.`);
  if (date_end && (!okDate(date_end) || date_end < date)) throw new InputError('방문 마지막 날이 첫날보다 빨라요.');
  if (!s(data.time)) throw new InputError('방문 시간을 적어 주세요. (예: 14:00~16:00)');
  const purpose = s(data.purpose); if (!purpose) throw new InputError('방문 목적을 적어 주세요.');
  const dept = s(data.dept), host = s(data.host);
  if (!dept) throw new InputError('요청 부서를 적어 주세요.');
  if (!host) throw new InputError('담당자를 적어 주세요.');
  const urgent = visitorUrgent(date, today), urgent_reason = s(data.urgent_reason);
  if (urgent && !urgent_reason) throw new InputError('방문 전 영업일보다 먼저 올려야 해요. 전 영업일·당일에 올리면 긴급 방문 사유를 적어 주세요.');
  let areas = [], shoot = [], shoot_etc = '', shoot_purpose = '', shoot_scope = '';
  if (type !== 'A') {
    areas = (Array.isArray(data.areas) ? data.areas : []).map(a => ({ area: s(a.area), detail: s(a.detail) })).filter(a => a.area);
    const bad = areas.find(a => !VISITOR_AREAS.includes(a.area)); if (bad) throw new InputError(`출입 구역을 모르겠어요: ${bad.area}`);
    if (!areas.length) throw new InputError('유형 B·C는 출입 요청 구역을 하나 이상 골라야 해요.');
    shoot = [...new Set((Array.isArray(data.shoot) ? data.shoot : []).map(s))].filter(Boolean);
    const badS = shoot.find(x => !VISITOR_SHOOTS.includes(x)); if (badS) throw new InputError(`촬영/녹음 항목을 모르겠어요: ${badS}`);
    if (!shoot.length) throw new InputError('유형 B·C는 촬영/녹음 필요 여부를 골라야 해요 (없으면 해당없음).');
    if (shoot.includes('해당없음') && shoot.length > 1) throw new InputError('촬영/녹음은 해당없음과 다른 항목을 같이 고를 수 없어요.');
    if (!shoot.includes('해당없음')) {
      shoot_etc = shoot.includes('기타') ? s(data.shoot_etc) : '';
      if (shoot.includes('기타') && !shoot_etc) throw new InputError('촬영/녹음 기타 내용을 적어 주세요.');
      shoot_purpose = s(data.shoot_purpose); if (!shoot_purpose) throw new InputError('촬영/녹음 목적을 적어 주세요.');
      shoot_scope = s(data.shoot_scope); if (!['지정 구역 내', '별도협의'].includes(shoot_scope)) throw new InputError('촬영/녹음 허용 범위(지정 구역 내·별도협의)를 골라 주세요.');
    }
  }
  const v = { type, name, org, position: s(data.position), phone: s(data.phone), count, car: s(data.car), date, date_end: date_end === date ? '' : date_end, time: s(data.time), purpose, dept, host,
    areas, shoot, shoot_etc, shoot_purpose, shoot_scope, urgent, urgent_reason };
  v.period = v.date_end ? `${dayLabel(date)} ~ ${dayLabel(v.date_end)}` : dayLabel(date);
  v.title = s(data.title) || visitorTitle(v);
  return v;
}

/** 결재 검토 탭을 볼 수 있는지: 그룹웨어 소속 부서가 회계팀. 개발 실행(yarn dev)에선 모두.
 *  예산 부서·품의부서로 보면 안 됨 — 예산 부서는 설정에서 바꿀 수 있고, 품의부서는 팀이 아니라 사업부 */
const REVIEW_DEPT = '회계팀';
const canReview = (dept, dev = false) => Boolean(dev) || String(dept || '').replace(/\s/g, '') === REVIEW_DEPT;

/** 결재라인에 회계팀이 기다리는 칸이 없음 = 회계팀이 승인했거나 결재가 끝남 (공유한 검토 결과를 지울 때) */
const pastAccounting = line => !line.some(l => String(l.user_name || '').includes(REVIEW_DEPT) && /대기|진행|보류/.test(l.doc_line_sts_nm || ''));

/** AI 검토 대상 양식: 지출결의서류와 계정대체 */
const isReviewForm = form => /결의서|계정\s*대체/.test(String(form || ''));

/** 새 결재 요청 알림. seen 이 null 이면 처음 읽은 목록이라 안 알림. 개발 실행이어도 회계팀에게만 */
function pendingNotice(seen, { team, rows }) {
  const fresh = team && seen ? rows.filter(d => !seen.has(d.docId)) : [];
  if (!fresh.length) return null;
  const [d] = fresh, one = fresh.length === 1;
  return { docId: one ? d.docId : '', title: one ? '📥 새 결재 요청이 왔어요' : `📥 새 결재 요청이 ${fresh.length}건 왔어요`, body: `${d.title}${one ? '' : ` 외 ${fresh.length - 1}건`}\n${[d.dept, d.user].filter(Boolean).join(' · ')}` };
}

module.exports = { parseMinutes, canReview, pastAccounting, isReviewForm, pendingNotice,
  claimable,
  VISITOR_FORM, VISITOR_RECIPIENTS, VISITOR_AREAS, VISITOR_SHOOTS, VISITOR_LINES, visitorTitle, visitorUrgent, parseVisitor,
  NO_VAT, RECEIPT_KINDS, NO_VAT_KINDS, placeTokens, AMBIGUOUS_PLACES,
  APPLY_FORM, REPORT_FORM, PURCHASE_FORM, PROJECT_PURCHASE_FORM, projectPurchaseTitle, currencyOf, moneyText, ENT_MAX, parseTripPeriod, adoptRecord, DEFAULT_TIMES, withDefaultTimes,PURCHASE_PURPOSES, PURCHASE_PROJECTS, PURCHASE_RECIPIENTS, PROJECT_DETAIL_REQUIRED, purchaseTitle, parsePurchase, BUDGET_ITEMS, TRANSPORT_MODES, CORPORATE_CARS, APPLY_CATEGORIES, REPORT_CATEGORIES,
  InputError, ro, applyTitle, reportTitle, budgetMemo, parseCarText, parseTransitText, roundTrip,
  parseApply, parseReport, parseSettle, PUI_FORM, parsePui, AI_CONSENT, capTotal, dueRepeat, puiTitle, parseExpenses, transportExpense, fuelOnlyExpense, applyPrompt, reportPrompt, extractYaml,
  OVERSEAS_GRADES, OVERSEAS_RATES, OVERSEAS_RATES_EXEC, overseasGuess, overseasExpenses,
  FUNDS, PAY_MODES, PROJECT_ITEM, vehicleItem, fundPlanDate, supplyAmount, vatAmount, noVatOf, capToBudget, planPayees, mergeMealRows, capMealRows,
};
