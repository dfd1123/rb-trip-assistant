'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/engine/rules');

test('로/으로', () => {
  assert.equal(R.ro('회의'), '회의로');
  assert.equal(R.ro('FCC인증'), 'FCC인증으로');
  assert.equal(R.ro('설치'), '설치로');
  assert.equal(R.ro('판교 출장 지원'), '판교 출장 지원으로');
  assert.equal(R.ro('검증'), '검증으로');
  assert.equal(R.ro('전시회 참관'), '전시회 참관으로');
  assert.equal(R.ro('세미나 발표'), '세미나 발표로');
  assert.equal(R.ro('행사 3'), '행사 3으로');
  assert.equal(R.ro('RBY1'), 'RBY1로');
  assert.equal(R.ro('PyFM'), 'PyFM으로');
  assert.equal(R.ro('물'), '물로');
});

test('제목 형식', () => {
  assert.equal(R.applyTitle('SIMTOS 전시회 참관'), '[출장신청 및 출장경비 사전품의] SIMTOS 전시회 참관으로 인한 출장의 건');
  assert.equal(R.reportTitle('고객사 미팅'), '[출장보고서 및 경비정산 지출결의서] 고객사 미팅 출장 보고의 건');
});

test('네이버 지도 금액 읽기 / 왕복', () => {
  const car = R.parseCarText('1시간 39분 | 131km\n택시비 168,820원 | 통행료 7,100원 | 연료비 30,307원');
  assert.deepEqual(car, { fuel: 30307, toll: 7100 });
  assert.equal(R.roundTrip(car.fuel + car.toll), 74814);
  assert.equal(R.parseCarText('통행료 없음'), null);
  assert.equal(R.parseTransitText('총 요금 16,050원'), 16050);
});

test('신청서 검증과 기본 적요', () => {
  const a = R.parseApply({ reason: '판교 출장', destination: '판교', dates: { start: '2026-10-20', end: '2026-10-22', start_time: '09:00', end_time: '18:00' },
    transport: { mode: 'car', to: '판교' }, purpose: '목적', expenses: [{ item: 'meal', amount: '90,000원' }] });
  assert.equal(a.period, '2026.10.20 - 2026.10.22');
  assert.equal(a.expenses[0].amount, 90000);
  assert.equal(a.expenses[0].memo, '출장 식대');
  assert.equal(a.expenses[0].code, '8120004');
  assert.deepEqual(a.transport.check, ['자차']);
  assert.throws(() => R.parseApply({ ...a, dates: { start: '2026-10-22', end: '2026-10-20' } }), R.InputError);
  assert.throws(() => R.parseApply({ reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, transport: { mode: 'car' }, purpose: 'p' }), /도착지/);
  {   // 시각을 안 넣으면 9시 출발·18시 복귀 (사용자 요청 2026-11-20)
    const t = R.parseApply({ reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-21' }, transport: { mode: 'car', to: 'z' }, purpose: 'p' });
    assert.deepEqual([t.start_time, t.end_time, t.period], ['09:00', '18:00', '2026.10.20 - 2026.10.21']);
    assert.equal(R.parseApply({ reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', end_time: '15:00' }, transport: { mode: 'car', to: 'z' }, purpose: 'p' }).end_time, '15:00');
    assert.deepEqual(R.withDefaultTimes({ start: '2026-10-20', end: '', start_time: '', end_time: '' }), { start: '2026-10-20', end: '', start_time: '09:00', end_time: '18:00' });
    assert.deepEqual(R.withDefaultTimes({ start: '', end: '' }), { start: '', end: '', start_time: '', end_time: '' });   // 날짜 모르면 시각도 안 지어냄
    const ad = R.adoptRecord({}, { key: 'k', ym: '2026-10', day: 1, seq: 1 }, { start: '2026-10-20', end: '2026-10-20', start_time: '', end_time: '' }, { id: 'i', reason: 'r', pday: '2026-10-01' }).apply;
    assert.deepEqual([ad.start_time, ad.end_time], ['09:00', '18:00']);   // 그룹웨어 신청서에 시각이 없던 출장의 보고서도
  }
  assert.throws(() => R.parseApply({ reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, transport: { mode: 'car', to: 'z' }, purpose: 'p',
    expenses: [{ item: 'domestic_transport', amount: 1 }] }), /국내교통비/);
});

test('AI 답변에서 YAML 꺼내기 (날짜는 문자열로)', () => {
  const d = R.extractYaml('네!\n```yaml\nreason: 회의\ndates: {start: 2026-10-20, end: 2026-10-21}\n```\n끝');
  assert.equal(d.reason, '회의');
  assert.equal(d.dates.start, '2026-10-20');
  assert.throws(() => R.extractYaml('그냥 문장'), R.InputError);
});

test('보고서: 정부과제는 과제명 필수', () => {
  const base = { reason: 'r', name: 'n', fund: '일반경비', category: '로봇', period: 'p', destination: 'd', purpose: 'p', report: 'r', schedule: [{ date: '10/20', place: 'x', detail: '점검' }], expenses: [{ item: 'meal', amount: 1000, proofs: ['/tmp/영수증.jpg'] }] };
  assert.throws(() => R.parseReport({ ...base, category: '정부과제' }), /과제명/);
  assert.equal(R.parseReport({ ...base, category: '로봇' }).category, '로봇');
  assert.throws(() => R.parseReport({ ...base, category: '기타', project: ' ' }), /기타는 내용/);   // 기타는 내용 필수 (과제구분 칸)
  assert.equal(R.parseReport({ ...base, category: '기타', project: '고객사 데모' }).project, '고객사 데모');
  assert.throws(() => R.parseReport({ ...base, schedule: [{ date: '10/20', place: 'x', detail: '' }] }), /세부 활동/);   // 세부 활동 내용 필수
  assert.throws(() => R.parseReport({ ...base, category: '' }), /출장구분/);   // 기본값 없음, 필수 (사용자 요청 2026-11-10)
  assert.equal(R.parseReport({ ...base, expenses: [] }).expenses.length, 0);                                            // 정산할 경비가 없어도 됨 (전액 환원)
  assert.equal(R.parseReport({ ...base, expenses: [{ item: 'meal', amount: 1000 }] }).expenses[0].proofs.length, 0);   // 증빙 없이도 됨 (화면에서 두 번 확인)
  assert.throws(() => R.parseReport({ ...base, expenses: [{ item: 'meal', amount: 1000, proofs: ['/tmp/a.docx'] }] }), /이미지나 PDF/);
  assert.throws(() => R.parseReport({ ...base, expenses: [{ item: 'meal', amount: 1000, proofs: ['/tmp/IMG_5971.HEIC'] }] }), /HEIC/);   // HEIC 는 받지 않음 (사용자 요청 2026-11-10)
  assert.deepEqual(R.parseReport({ ...base, category: '로봇' }).attachments, ['/tmp/영수증.jpg']);                    // 증빙은 보고서 첨부로
});

const Q = require('../src/engine/quick');
const AI = require('../src/engine/ai');
const TODAY = new Date(2026, 9, 15); // 2026-10-15 목
const PLACES = require('../src/engine/store').PRESET_PLACES;

test('날짜 말 해석', () => {
  const d = s => { const r = Q.parseDates(s, TODAY); return [r.start, r.end]; };
  assert.deepEqual(d('다음주 화~목'), ['2026-10-20', '2026-10-22']);
  assert.deepEqual(d('이번주 금'), ['2026-10-16', '2026-10-16']);
  assert.deepEqual(d('10/28~30'), ['2026-10-28', '2026-10-30']);
  assert.deepEqual(d('10/30~11/2'), ['2026-10-30', '2026-11-02']);
  assert.deepEqual(d('11월 3일부터 2박3일'), ['2026-11-03', '2026-11-05']);
  assert.deepEqual(d('내일 당일'), ['2026-10-16', '2026-10-16']);
  assert.deepEqual(d('1/5~7'), ['2027-01-05', '2027-01-07']);
});

test('규정 경비 (별첨 1): 숙박 7만/박, 첫날 중·석 · 중간 조·중·석 · 마지막 날 조·중, 당일은 중식', () => {
  const e = Q.computeExpenses({ start: '2026-09-28', end: '2026-10-02', reason: '판교', rates: Q.DEFAULT_RATES }).expenses;
  assert.deepEqual(e.map(x => [x.item, x.amount]), [['domestic_lodging', 280000], ['meal', 30000 + 38000 * 3 + 23000]]);   // 4박 5일
  const day = Q.computeExpenses({ start: '2026-10-16', end: '2026-10-16', reason: 'x', rates: Q.DEFAULT_RATES }).expenses;
  assert.deepEqual(day.map(x => [x.item, x.amount]), [['meal', 15000]]);
  const ex = Q.computeExpenses({ start: '2026-09-28', end: '2026-09-29', reason: 'x', rates: Q.DEFAULT_RATES, rank: 'exec' }).expenses;   // 임원 숙박 35만
  assert.equal(ex[0].amount, 350000);
});

test('한 줄 메모 → 신청서', () => {
  const { data, missing } = Q.quickApply('다음주 화~목 판교 RBY1 Muscat 연동 검증, 자차, 홍길동이랑 같이', { today: TODAY, places: PLACES, rates: Q.DEFAULT_RATES, origin: '세종' });
  assert.equal(data.reason, 'RBY1 Muscat 연동 검증');
  assert.equal(data.destination, '레인보우로보틱스 판교 AI 사무소');
  assert.deepEqual(data.companions, ['홍길동']);
  assert.equal(data.transport.mode, 'car');
  assert.deepEqual(missing, ['출발 시각', '복귀 시각']);
  assert.equal(data.purpose, '레인보우로보틱스 판교 AI 사무소에서 RBY1 Muscat 연동 검증을 수행하기 위해 홍길동과 함께 출장을 신청합니다.');
  const r2 = Q.quickApply('11월 3일부터 2박3일 KINTEX 로봇 전시회 참관 법인차 스타렉스', { today: TODAY, places: PLACES });
  assert.equal(r2.data.destination, '킨텍스');
  assert.equal(r2.data.reason, '로봇 전시회 참관');
  assert.equal(r2.data.transport.corporate_car, '스타렉스');
  assert.ok(Q.quickApply('판교 미팅', { today: TODAY, places: PLACES }).missing.includes('날짜'));
  // 신청서 검증까지 통과해야 함
  assert.equal(R.parseApply({ ...data, dates: { ...data.dates, start_time: '09:00', end_time: '18:00' }, transport: { ...data.transport, total: 74814 } }).expenses.length, 2);
  // 연도·장소·'하러 감'이 섞인 메모
  const r3 = Q.quickApply('2026년 10월 15일부터 19일까지\n판교에 레인보우로보틱스 판교 사무소에 RBY1에 Muscat 연동하러 감 오전 9시 출발 18시 복귀', { today: TODAY, places: PLACES });
  assert.deepEqual(r3.data.dates, { start: '2026-10-15', end: '2026-10-19', start_time: '09:00', end_time: '18:00' });
  assert.equal(r3.data.reason, 'RBY1 Muscat 연동');
  assert.deepEqual(Q.parseTimes('아침에 출발해서 저녁에 복귀'), { startTime: '08:00', endTime: '19:00' });
});

test('AI 결과 병합: 출장지 이름은 기존 목록으로, 금액은 규칙으로', () => {
  const base = Q.quickApply('다음주 화~목 판교 검증', { today: TODAY, places: PLACES }).data;
  const m = Q.mergeAi(base, { reason: 'RBY1-Muscat 연동 검증', destination: '판교 AI 사무소', dates: { start: '2026-10-20', end: '2026-10-22' }, purpose: 'AI 문장', transport: { mode: 'transit' } }, PLACES, { defaultOrigin: '세종' });
  assert.equal(m.destination, '레인보우로보틱스 판교 AI 사무소');
  assert.equal(m.transport.to, '텔레칩스 판교사옥');   // 지도 검색어는 네이버에 등록된 이름
  assert.equal(m.transport.mode, 'transit');
  assert.equal(m.transport.from, '세종');
  assert.equal(m.purpose, 'AI 문장');
});

test('AI 호출 형식 (Claude / OpenAI / Gemini)', async () => {
  const calls = [];
  const orig = global.fetch;
  global.fetch = async (url, opt) => {
    calls.push({ url, headers: opt.headers, body: JSON.parse(opt.body) });
    const yamlText = '```yaml\nreason: 테스트\n```';
    const body = url.includes('anthropic') ? { content: [{ type: 'text', text: yamlText }] }
      : url.includes('openai') ? { choices: [{ message: { content: yamlText } }] }
      : { candidates: [{ content: { parts: [{ text: yamlText }] } }] };
    return { ok: true, status: 200, json: async () => body };
  };
  try {
    for (const provider of ['anthropic', 'openai', 'gemini']) {
      const d = await AI.draftApply({ provider, key: 'k', model: '' }, '다음주 판교', { places: PLACES, today: TODAY });
      assert.equal(d.reason, '테스트');
    }
    assert.equal(calls[0].headers['x-api-key'], 'k');
    assert.equal(calls[0].body.model, 'claude-sonnet-5-5');
    assert.ok(calls[0].body.messages[0].content.includes('2026-10-15 (목요일)'));
    assert.ok(calls[0].body.messages[0].content.includes('expenses 는 쓰지 마'));
    assert.equal(calls[1].headers.authorization, 'Bearer k');
    assert.equal(calls[2].headers['x-goog-api-key'], 'k');
  } finally { global.fetch = orig; }
});

test('시각 기준 식대 (규정): 13시 이후 출발이면 중식 없음, 당일 7시 이전(정각 포함) 출발이면 조식, 20시 넘어 복귀하면 석식', () => {
  const c = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-22', startTime: '19:00', endTime: '15:00', reason: 'r' });
  assert.equal(c.summary, '10/20 저녁 · 10/21 아침·점심·저녁 · 10/22 아침·점심');
  assert.deepEqual(c.expenses.map(e => e.amount), [140000, 15000 + 38000 + 23000]);
  const e17 = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-21', startTime: '17:30', endTime: '12:30', reason: 'r' });
  assert.equal(e17.summary, '10/20 저녁 · 10/21 아침·점심');
  const one = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '09:00', endTime: '18:30', reason: 'r' });
  assert.equal(one.summary, '10/20 점심');
  const early = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '06:30', endTime: '20:00', reason: 'r' });
  assert.equal(early.summary, '10/20 아침·점심');                       // 20시 정각 복귀는 '초과' 아님
  const at7 = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '07:00', endTime: '18:00', reason: 'r' });
  assert.equal(at7.summary, '10/20 아침·점심');                         // '7시 이전'은 7시 정각 포함
  const after7 = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '07:01', endTime: '18:00', reason: 'r' });
  assert.equal(after7.summary, '10/20 점심');
  const late = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '06:30', endTime: '20:30', reason: 'r' });
  assert.equal(late.summary, '10/20 아침·점심·저녁');
  const pm = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-20', startTime: '13:30', endTime: '18:00', reason: 'r' });
  assert.equal(pm.expenses.length, 0);                                   // 13시 이후 출발 당일: 식대 없음
  const back = Q.computeExpenses({ start: '2026-10-20', end: '2026-10-21', startTime: '09:00', endTime: '21:00', reason: 'r' });
  assert.equal(back.summary, '10/20 점심·저녁 · 10/21 아침·점심·저녁');   // 마지막 날도 20시 넘어 복귀하면 석식
});

test('시각 말 해석', () => {
  assert.deepEqual(Q.parseTimes('화 19시 출발 ~ 목 15시 복귀'), { startTime: '19:00', endTime: '15:00' });
  assert.deepEqual(Q.parseTimes('저녁에 출발 목 오후 3시 복귀'), { startTime: '19:00', endTime: '15:00' });
  assert.deepEqual(Q.parseTimes('점심 먹고 출발'), { startTime: '13:00', endTime: '' });
  assert.deepEqual(Q.parseTimes('화 19:30~목 3시'), { startTime: '19:30', endTime: '15:00' });
  const q = Q.quickApply('다음주 화 저녁에 출발 목 3시 복귀 판교 RBY1 연동 검증 자차', { today: TODAY, places: PLACES });
  assert.deepEqual(q.data.dates, { start: '2026-10-20', end: '2026-10-22', start_time: '19:00', end_time: '15:00' });
  assert.equal(q.data.reason, 'RBY1 연동 검증');
  assert.deepEqual(q.data.expenses.map(e => e.amount), [140000, 15000 + 38000 + 23000]);   // 19시 출발: 첫날 석식만 (규정)
  assert.equal(Q.parseDates('다음주 월 목적지 판교', TODAY).end, '2026-10-19');   // '목적지'는 목요일 아님
  const a = R.parseApply({ ...q.data, transport: { ...q.data.transport, total: 1 }, purpose: 'p' });
  assert.equal(a.start_time, '19:00');
  assert.throws(() => R.parseApply({ ...q.data, dates: { start: '2026-10-20', end: '2026-10-20', start_time: '19:00', end_time: '09:00' }, transport: { mode: 'car', total: 1 }, purpose: 'p' }), /복귀 시각/);
});

test('월 없는 날짜·조사 정리 (16일날, 16~18일, 정비를)', () => {
  const Qk = require('../src/engine/quick');
  const ctx = { today: new Date('2026-10-15T10:00'), places: [{ name: '레인보우로보틱스 판교 AI 사무소', aliases: ['판교'] }], rates: { lodgingPerNight: 70000, breakfast: 8000, lunch: 15000, dinner: 15000 } };
  const q = m => Qk.quickApply(m, ctx).data;
  let d = q('16일날 판교 RBY1 정비를 하러 감 9시 출발 18시 복귀');
  assert.deepEqual([d.dates.start, d.dates.end, d.reason], ['2026-10-16', '2026-10-16', 'RBY1 정비']);
  d = q('16~18일 판교 RBY1 정비 9시 출발 18시 복귀');
  assert.deepEqual([d.dates.start, d.dates.end], ['2026-10-16', '2026-10-18']);
  d = q('3일 판교 미팅 9시 출발 18시 복귀');
  assert.equal(d.dates.start, '2026-11-03');
  d = q('판교 정비 1박2일 내일 9시 출발 18시 복귀');
  assert.deepEqual([d.dates.start, d.dates.end, d.reason], ['2026-10-16', '2026-10-17', '정비']);
});

test('품의 삭제 가능 여부 (결재상태)', () => {
  const { Amaranth } = require('../src/engine/gw');
  for (const t of ['상신대기', '작성', '보관', '반려', '']) assert.equal(Amaranth.locked(t), false, t);
  for (const t of ['결재중', '진행중', '결재완료', '승인', '종결']) assert.equal(Amaranth.locked(t), true, t);
});

test('신청 직전 교통비 필수 (자차·대중교통)', () => {
  const { planApply } = require('../src/engine/runner');
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, purpose: 'p' };
  assert.throws(() => planApply({ ...base, transport: { mode: 'car', to: '판교' } }, { budgetDept: 'x' }), /교통비는 필수/);
  assert.ok(planApply({ ...base, transport: { mode: 'transit', to: '판교', total: 0 } }, { budgetDept: 'x' }));   // 0원도 입력으로 인정
  assert.ok(planApply({ ...base, transport: { mode: 'car', to: '판교', total: 74814 } }, { budgetDept: 'x' }).transport.total === 74814);
  assert.ok(planApply({ ...base, transport: { mode: 'corporate' }, expenses: [{ item: 'meal', amount: 9000 }] }, { budgetDept: 'x' }));
});

test('품의 적요', () => {
  assert.equal(R.budgetMemo(R.applyTitle('RBY1 정비')), 'RBY1 정비로 인한 출장');
  assert.equal(R.budgetMemo(R.reportTitle('FCC인증')), 'FCC인증 출장 보고');
});

test('한 줄: "9시부터 가서 … 복귀"', () => {
  const Q = require('../src/engine/quick');
  const r = Q.quickApply('다음주 화~목 아침 9시부터 가서 오후 6시에 복귀 레인보우로보틱스 판교 사무소로 RBY1 정비를 위해 출장', { today: new Date('2026-10-15'), places: require('../src/engine/store').PRESET_PLACES });
  assert.equal(r.data.dates.start_time, '09:00');
  assert.equal(r.data.dates.end_time, '18:00');
  assert.equal(r.data.reason, 'RBY1 정비');
});

test('네이버 대중교통: 총 요금 줄이 없으면 첫 경로 구간 요금 합', () => {
  assert.equal(R.parseTransitText('최적\n1시간59분\n세종\nB4\n33분\nKTX-산천\n30분10,700원\n6003\n44분3,200원\n상세보기\n최소시간\n30분10,700원\n상세보기'), 13900);
  assert.equal(R.parseTransitText('총 요금 4,500원'), 4500);
  assert.equal(R.parseTransitText('경로 없음'), null);
});

test('연구과제는 과제명 필수', () => {
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, purpose: 'p', transport: { mode: 'car', to: 'z', total: 1000 } };
  assert.throws(() => R.parseApply({ ...base, category: '연구과제' }), /과제명/);
  assert.equal(R.parseApply({ ...base, category: '연구과제', project: 'RBY1 과제' }).project, 'RBY1 과제');
});

test('예산 부서 없으면 신청 막기', () => {
  const { planApply } = require('../src/engine/runner');
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, purpose: 'p', transport: { mode: 'corporate' } };
  assert.throws(() => planApply(base, {}), /예산 부서/);
});

test('신청 교통비 여유분: 자차·대중교통만 +2만원', () => {
  const t = mode => ({ transport: { mode } });
  assert.equal(R.transportExpense(t('car'), 54528, 20000).amount, 74528);
  assert.match(R.transportExpense(t('car'), 54528, 20000).memo, /여유 20,000원/);
  assert.equal(R.transportExpense(t('transit'), 37000, 20000).amount, 57000);
  assert.equal(R.transportExpense(t('corporate'), 0, 20000).amount, 0);
  assert.equal(R.transportExpense(t('car'), 54528).amount, 54528);
});

test('동행자가 있으면 동행목적 필수', () => {
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, purpose: 'p', transport: { mode: 'car', to: 'z', total: 1000 } };
  assert.throws(() => R.parseApply({ ...base, companions: ['홍길동'] }), /동행목적/);
  assert.equal(R.parseApply({ ...base, companions: ['홍길동'], companion_purpose: '셋업 지원' }).companion_purpose, '셋업 지원');
  assert.equal(R.parseApply(base).companions.length, 0);   // 동행자 없으면 비워도 됨
});

test('네이버 지도 장소 → 출장지 이름·주소', () => {
  const { parsePlace } = require('../src/engine/naver');
  assert.deepEqual(parsePlace('장소\n항공기제조업\n한국항공우주산업\n경남 사천시 사남면 공단1로 78 한국항공우주산업'), { name: '한국항공우주산업', address: '경남 사천시 사남면 공단1로 78' });
  assert.deepEqual(parsePlace('장소\n기업,빌딩\n텔레칩스 판교사옥\n경기 성남시 수정구 금토로80번길 27'), { name: '텔레칩스 판교사옥', address: '경기 성남시 수정구 금토로80번길 27' });
  assert.equal(parsePlace('검색어\n판교 텔레칩스'), null);
});

test('교통비·경비 0원 허용, 비운 교통비만 막음', () => {
  const { planApply } = require('../src/engine/runner');
  const cfg = { budgetDept: 'D', defaultOrigin: 'o' };
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-10-20', end: '2026-10-20', start_time: '09:00', end_time: '18:00' }, purpose: 'p' };
  assert.ok(planApply({ ...base, transport: { mode: 'transit', to: 'z', total: 0 }, expenses: [{ item: 'meal', amount: 9000 }] }, cfg));
  assert.ok(planApply({ ...base, transport: { mode: 'transit', to: 'z', total: 0 }, expenses: [{ item: 'meal', amount: 0 }] }, cfg));   // 전부 0원도 사용자가 넣은 그대로
  assert.throws(() => planApply({ ...base, transport: { mode: 'transit', to: 'z' }, expenses: [{ item: 'meal', amount: 9000 }] }, cfg), /교통비는 필수/);
});

test('결의서전송 규칙: 자금계획일 · 공급가액', () => {
  const d = s => new Date(`${s}T09:00:00`);
  assert.equal(R.fundPlanDate('personal', { today: d('2026-10-16') }), '2026-10-20');   // 10~19일 → 20일(화)
  assert.equal(R.fundPlanDate('personal', { today: d('2026-10-05') }), '2026-10-08');   // 1~9일 → 10일(토) → 9일 한글날 → 8일(목)
  assert.equal(R.fundPlanDate('personal', { today: d('2026-10-20') }), '2026-10-23');   // 20~24일 → 25일(일) → 23일(금)
  assert.equal(R.fundPlanDate('personal', { today: d('2026-10-25') }), '2026-11-10');   // 25일~ → 다음 달 10일(화)
  assert.equal(R.fundPlanDate('personal', { today: d('2026-12-28') }), '2027-01-08');   // 2027-01-10(일) → 8일(금)
  assert.equal(R.fundPlanDate('personal', { today: d('2026-06-15') }), '2026-06-19');   // 6/20(토) → 19일(금)
  assert.equal(R.fundPlanDate('card', { today: d('2026-11-03'), usedOn: '2026-10-02' }), '2026-11-23');
  assert.equal(R.fundPlanDate('card', { today: d('2026-12-05') }), '2027-01-23');
  assert.equal(R.supplyAmount(11000, 'card'), 10000);
  assert.equal(R.supplyAmount(11000, 'personal'), 11000);
});

test('정산은 품의 금액까지만', () => {
  const l = (amount, pay = 'personal') => ({ amount, pay });
  assert.deepEqual(R.capToBudget([l(79000)], 60000).map(x => [x.supply, x.cut]), [[60000, 19000]]);
  assert.deepEqual(R.capToBudget([l(40000), l(40000), l(10000)], 60000).map(x => [x.amount, x.cut]), [[40000, 0], [20000, 20000]]);
  assert.deepEqual(R.capToBudget([l(15000)], 190000).map(x => x.supply), [15000]);
  assert.deepEqual(R.capToBudget([l(110000, 'card')], 66000).map(x => [x.amount, x.supply]), [[66000, 60000]]);   // 법인카드: 합계 66,000 = 공급 60,000 + 부가세 6,000
});

test('예산과목비고에 날짜가 있는 예산 줄: 그 날짜 영수증만, 넘쳐도 다른 날 줄로 안 넘김', () => {
  const budgets = [
    { 예산과목: '여비교통비(판)_식대', 예산과목비고: '10/19 (9시 본사 출발) 식대', 품의금액: '30,000', 미지출액: '30,000' },
    { 예산과목: '여비교통비(판)_식대', 예산과목비고: '10/20 (7시 출발 예정) 식대', 품의금액: '38,000', 미지출액: '38,000' },
    { 예산과목: '여비교통비(판)_국내숙박비', 예산과목비고: '10/19 ~ 20 숙박 예정', 품의금액: '70,000', 미지출액: '70,000' },
    { 예산과목: '여비교통비(판)_국내교통비', 예산과목비고: 'ktx, 버스이용 복귀', 품의금액: '100,000', 미지출액: '100,000' },
  ];
  const L = (label, memo, amount, date = '') => ({ label: `여비교통비(판)_${label}`, pay: 'personal', amount, supply: amount, memo, date });
  const { plan } = R.planPayees(budgets, [L('식대', '10/19 3인 석식', 42000, '2026-10-19'), L('식대', '10/20 1인 조식·중식·석식 3건', 36900, '2026-10-20'), L('국내숙박비', '10/19 숙박 1박', 70000), L('국내교통비', '출장 대중교통비 (왕복)', 45000)]);
  assert.deepEqual(plan.map(pb => pb.lines.map(l => [l.memo, l.amount, l.cut])), [
    [['10/19 3인 석식', 30000, 12000]],   // 19일 줄 한도까지, 나머지는 깎음 (20일 줄로 안 감)
    [['10/20 1인 조식·중식·석식 3건', 36900, 0]],
    [['10/19 숙박 1박', 70000, 0]],
    [['출장 대중교통비 (왕복)', 45000, 0]],   // 날짜 없는 줄엔 날짜 없는 영수증
  ]);
  // 날짜 줄 한도가 0이면 그 줄 dropped
  const z = R.planPayees([{ ...budgets[0], 미지출액: '0', 품의금액: '0' }], [L('식대', '10/19 1인 석식', 15000, '2026-10-19')]);
  assert.equal(z.plan[0].dropped, 1);
});

test('품의가 통째로 0원(동행자 일괄 품의)이면 본인 0원 채주 한 줄 — 채주가 없으면 그룹웨어가 [전송]을 안 받음', () => {
  const zero = [{ 예산과목: '여비교통비(판)_기타', 예산과목비고: '동행자 일괄 품의', 품의금액: '0', 미지출액: '0' }];
  const { plan } = R.planPayees(zero, []);
  assert.equal(plan[0].lines.length, 1);
  const l = plan[0].lines[0];
  assert.deepEqual([l.pay, l.amount, l.supply], ['personal', 0, 0]);
  assert.match(l.planDate, /^\d{4}-\d{2}-\d{2}$/);
  // 품의에 돈이 있어도 쓴 돈이 없으면(전액 환원) 똑같이 0원 채주 — 환원 줄만으로는 [전송]이 막힘 (2026-11-20 정효빈)
  const full = R.planPayees([{ 예산과목: '여비교통비(판)_식대', 품의금액: '15,000', 미지출액: '15,000' }], []).plan;
  assert.deepEqual(full[0].lines.map(l => [l.amount, l.memo]), [[0, '경비 없음 (전액 환원)']]);
});

test('같은 과목 예산 줄이 여러 개(비고에 날짜 없음): 영수증은 한 번만, 앞 줄부터 채우고 넘치면 다음 줄로', () => {
  const budgets = [
    { 예산과목: '여비교통비(판)_식대', 품의금액: '30,000', 미지출액: '30,000' },
    { 예산과목: '여비교통비(판)_식대', 품의금액: '38,000', 미지출액: '38,000' },
    { 예산과목: '여비교통비(판)_국내숙박비', 품의금액: '70,000', 미지출액: '70,000' },
  ];
  const meal = (memo, amount) => ({ label: '여비교통비(판)_식대', pay: 'personal', amount, supply: amount, memo });
  const { plan } = R.planPayees(budgets, [meal('3인 석식', 42000), meal('1인 조식·중식·석식 3건', 36900), { label: '여비교통비(판)_국내숙박비', pay: 'personal', amount: 70000, supply: 70000, memo: '10/19 숙박 1박' }]);
  assert.deepEqual(plan.map(pb => pb.lines.map(l => [l.memo, l.amount, l.cut])), [
    [['3인 석식', 30000, 0]],
    [['3인 석식', 12000, 0], ['1인 조식·중식·석식 3건', 26000, 10900]],
    [['10/19 숙박 1박', 70000, 0]],
  ]);
  assert.equal(plan[0].lines[0].amount + plan[1].lines[0].amount, 42000);   // 두 번 청구 안 됨
  assert.deepEqual(plan.map(pb => pb.dropped), [0, 0, 0]);
  const two = R.planPayees(budgets.slice(0, 1), [meal('a', 30000), meal('b', 5000), meal('c', 0)]);   // 한도 다 쓰면 뒤 영수증은 dropped, 0원은 안 셈
  assert.deepEqual(two.plan[0].lines.map(l => l.memo), ['a']); assert.equal(two.plan[0].dropped, 1);
});

test('식대 여러 번(4일 출장): 예산 줄 하나 아래 채주 여러 줄, 한도까지', () => {
  const budgets = [
    { 예산과목: '여비교통비(판)_국내교통비', 품의금액: '60,000', 미지출액: '60,000' },
    { 예산과목: '여비교통비(판)_국내숙박비', 품의금액: '280,000', 미지출액: '280,000' },
    { 예산과목: '여비교통비(판)_식대', 품의금액: '190,000', 미지출액: '190,000' },
  ];
  const meal = (memo, amount) => ({ label: '여비교통비(판)_식대', pay: 'personal', amount, supply: amount, memo });
  const lines = [
    { label: '여비교통비(판)_국내교통비', pay: 'personal', amount: 79000, supply: 79000, memo: '10/2 주유비' },
    meal('9/27 1인 석식', 15000), meal('9/28 1인 조식', 9000), meal('9/28 1인 중식', 12000), meal('9/28 1인 석식', 18000),
    meal('9/29 1인 조식', 9000), meal('9/29 1인 중식', 11000), meal('9/29 1인 석식', 20000), meal('9/30 1인 조식', 8000),
  ];
  const { plan, left } = R.planPayees(budgets, lines);
  assert.equal(left.length, 0);
  assert.deepEqual(plan.map(x => x.lines.length), [1, 0, 8]);            // 식대 영수증 8장 → 식대 예산 줄 아래 채주 8줄
  assert.equal(plan[2].lines.reduce((s, l) => s + l.supply, 0), 102000);   // 한도 190,000 안이라 그대로
  assert.equal(plan[0].lines[0].supply, 60000);                            // 교통비는 품의 60,000 까지
  // 한도를 넘으면 뒤 영수증부터 깎이고 빠진다
  const tight = R.planPayees([{ ...budgets[2], 미지출액: '30,000' }], lines.slice(1)).plan[0];
  assert.deepEqual(tight.lines.map(l => l.supply), [15000, 9000, 6000]);
  assert.equal(tight.dropped, 5);
});

test('해외출장 사전품의: 규정·예시대로 경비 줄과 적요', () => {
  const r = R.overseasExpenses({ start: '2026-04-23', end: '2026-04-30', name: '안재용', grade: '가', rate: 1480.3, airfare: 3000000, lodging: 2800000, uberUsd: 70, roaming: 100000, insurance: 50000 });
  assert.equal(r.days, 8);
  const by = Object.fromEntries(r.expenses.map(e => [e.memo.split('해외출장 ')[1].split(/[ (]/)[0], e]));
  assert.equal(by['일비'].amount, 1065600);                     // $90 x 8일 x 1,480 (예시와 같음)
  assert.equal(by['일비'].memo, '04/23~04/30 안재용 1인 해외출장 일비 신청($90 x 8일 x 1,480) - 신청일 환율 기준');
  assert.equal(by['우버'].amount, 828800);                      // $70 x 8일 x 1,480
  assert.equal(by['항공'].item, 'airfare'); assert.equal(by['숙박'].item, 'overseas_lodging'); assert.equal(by['로밍'].item, 'travel_etc'); assert.equal(by['여행자'].item, 'travel_etc');
  // 나 등급, 숙박 견적 없음 → 일비 $50, 숙박은 한도 $150 x 박
  const n = R.overseasExpenses({ start: '2026-11-02', end: '2026-11-04', name: '김종완', grade: '나', rate: 1348.5 });
  const ex = R.overseasExpenses({ start: '2026-11-02', end: '2026-11-04', name: '김종완', grade: '가', rate: 1348.5, rank: 'exec' });   // 임원: 일비 없음, 숙박 한도 $280
  assert.deepEqual(ex.expenses.map(e => [e.item, e.amount]), [['overseas_lodging', 280 * 2 * 1349]]);
  assert.deepEqual(n.expenses.map(e => [e.item, e.amount]), [['overseas_per_diem', 50 * 3 * 1349], ['overseas_lodging', 150 * 2 * 1349]]);
  assert.deepEqual(R.overseasGuess('1월 라스베가스 CES'), { overseas: true, grade: '가' });
  assert.deepEqual(R.overseasGuess('도쿄 고객사 미팅'), { overseas: true, grade: '나' });
  assert.equal(R.overseasGuess('판교 AI 사무소').overseas, false);
});

test('보고서 부가세: 개인 = 공급가액만, 법인카드 과세 = 공급가액+부가세, 법인카드 면세(항공권·주유비) = 부가세 0', () => {
  assert.deepEqual([R.supplyAmount(55000, 'personal'), R.vatAmount(55000, 'personal')], [55000, 0]);
  assert.deepEqual([R.supplyAmount(55000, 'card'), R.vatAmount(55000, 'card')], [50000, 5000]);
  assert.deepEqual([R.supplyAmount(79000, 'card', true), R.vatAmount(79000, 'card', true)], [79000, 0]);
  assert.equal(R.noVatOf({ item: 'airfare', memo: '' }), true);
  assert.equal(R.noVatOf({ item: 'domestic_transport', memo: '10/2 주유비' }), true);
  assert.equal(R.noVatOf({ item: 'meal', memo: '9/28 1인 석식' }), false);
  assert.equal(R.noVatOf({ item: 'meal', memo: '주유', noVat: false }), false);   // 화면에서 끈 값이 우선
  const [c] = R.capToBudget([{ amount: 66000, pay: 'card', noVat: false }], 60000);   // 한도까지 깎은 뒤 부가세 계산
  assert.deepEqual([c.amount, c.supply, c.vat], [60000, 54546, 5454]);
});

test('수출입은행 환율: 고시 없는 날은 거슬러 가고, 키 오류는 알려 줌', async () => {
  const FX = require('../src/engine/fx');
  const seen = [];
  const fake = byDate => async url => { const d = /searchdate=(\d+)/.exec(url)[1]; seen.push(d); return { ok: true, json: async () => byDate[d] || [] }; };
  const usd = [{ result: 1, cur_unit: 'JPY(100)', deal_bas_r: '950.1' }, { result: 1, cur_unit: 'USD', cur_nm: '미국 달러', deal_bas_r: '1,348.5', ttb: '1,335', tts: '1,362', bkpr: '1,348' }];
  const r = await FX.usdRate('k', { from: new Date(2026, 9, 18), fetch: fake({ '20261016': usd }) });   // 일요일 → 금요일 고시값
  assert.deepEqual([r.rate, r.date, seen], [1348.5, '2026-10-16', ['20261018', '20261017', '20261016']]);
  await assert.rejects(FX.usdRate('bad', { fetch: fake({ '20261018': [{ result: 3 }] }), from: new Date(2026, 9, 18) }), /인증키/);
  await assert.rejects(FX.usdRate(''), /OPEN_API_KEY/);
  assert.match(FX.proofHtml(r), /1,348\.5/);
});

test('네이버 자동완성 장소 글자 해석: 번지만 있는 두 줄도 장소', () => {
  const { parsePlace } = require('../src/engine/naver');
  assert.deepEqual(parsePlace('장소\n세종 집현동 1095'), { name: '세종 집현동 1095', address: '' });
  assert.deepEqual(parsePlace('장소\n기업,빌딩\n한국항공우주산업\n경남 사천시 사남면 공단1로 78 한국항공우주산업'), { name: '한국항공우주산업', address: '경남 사천시 사남면 공단1로 78' });
  assert.equal(parsePlace('대중교통\n출발\n세종 집현동 1095'), null);
  assert.equal(parsePlace('장소'), null);
});

test('네이버 지역 검색: 이름·도로명 주소·좌표로 정리, 키 없으면 null', async () => {
  const { searchPlaces } = require('../src/engine/places');
  const fake = async () => ({ ok: true, status: 200, json: async () => ({ items: [
    { title: '<b>한국항공우주산업</b>', address: '경상남도 사천시 사남면 유천리 802', roadAddress: '경상남도 사천시 사남면 공단1로 78 한국항공우주산업', mapx: '1280652238', mapy: '350761198', category: '서비스,산업>기업' },
    { title: '좌표 없음', address: '', roadAddress: '', mapx: '0', mapy: '0', category: '' }] }) });
  const r = await searchPlaces('한국항공우주산업', { keys: { id: 'a', secret: 'b' }, fetch: fake });
  assert.deepEqual(r, [{ name: '한국항공우주산업', address: '경상남도 사천시 사남면 공단1로 78 한국항공우주산업', category: '서비스,산업>기업', lng: 128.0652238, lat: 35.0761198 }]);
  assert.equal(await searchPlaces('x', { keys: null, fetch: fake }), null);
  assert.deepEqual(await searchPlaces('   ', { keys: { id: 'a', secret: 'b' }, fetch: fake }), []);
  await assert.rejects(searchPlaces('x', { keys: { id: 'a', secret: 'b' }, fetch: async () => ({ ok: false, status: 401 }) }), /키가 올바르지/);
});

test('네이버 길찾기 주소: 도착지 좌표를 주소에 넣고 출발지는 -', () => {
  const { directionsUrl } = require('../src/engine/naver');
  const d = { name: '한국항공우주산업', lng: 128.0652238, lat: 35.0761198 };
  assert.equal(directionsUrl('car', null, d), 'https://map.naver.com/p/directions/-/128.0652238,35.0761198,%ED%95%9C%EA%B5%AD%ED%95%AD%EA%B3%B5%EC%9A%B0%EC%A3%BC%EC%82%B0%EC%97%85,,/-/car');
  assert.equal(directionsUrl('transit', null, d).split('/').pop(), 'transit');
  assert.equal(directionsUrl('car', null, { name: 'x', lng: 0, lat: 0 }), 'https://map.naver.com/p/directions/-/-/-/car');
});

test('보고서 자차 교통비: 유류대만 왕복, 통행료는 빠짐', () => {
  const e = R.fuelOnlyExpense({ fuel: 50166, toll: 9800, total: 119932, basis: '1종 휘발유 8km/L', screenshot: '/x/교통비_car_1.png' });
  assert.deepEqual(e, { item: 'domestic_transport', amount: 100332, memo: '출장 유류비 (왕복, 1종 휘발유 8km/L 네이버 지도 기준)', proofs: ['/x/교통비_car_1.png'] });
  assert.equal(R.fuelOnlyExpense({ total: 1000 }).amount, 0);
});

test('구매의뢰서 입력 검증: 납기 필수, 합계는 VAT 포함이면 1.1배, 제목 자동', () => {
  const base = { vendor: { name: '다성 오토메이션' }, purpose: '생산 운영', project: 'KAI', items: [{ name: '모션 컨트롤러', part_no: 'Ez-ML', qty: 2, unit_price: 105000, due: '2026-04-22' }], vat_included: true, reason: '사유', file: '/x/po.pdf' };
  const p = R.parsePurchase(base);
  assert.deepEqual([p.items[0].amount, p.supply, p.total, p.urgency, p.substitutable, p.title], [210000, 210000, 231000, '일반', false, '[구매의뢰서 - KAI] 모션 컨트롤러 구매 요청의 건']);
  assert.equal(R.parsePurchase({ ...base, vat_included: false, total: '' }).total, 210000);
  assert.equal(R.parsePurchase({ ...base, items: [{ ...base.items[0], amount: 0 }] }).items[0].amount, 0);   // 0 도 그대로
  assert.equal(R.parsePurchase({ ...base, items: [{ ...base.items[0], due: '' }] }).items[0].due, '');   // 납기는 선택
  assert.throws(() => R.parsePurchase({ ...base, project: '기타' }), /세부 프로젝트명/);
  assert.equal(R.parsePurchase({ ...base, project_etc: 'KAI 정비 3차' }).title, '[구매의뢰서 - KAI 정비 3차] 모션 컨트롤러 구매 요청의 건');
  assert.throws(() => R.parsePurchase({ ...base, items: [] }), /비어/);
  assert.equal(R.purchaseTitle('', '무선 LAN 안테나'), '[구매의뢰서] 무선 LAN 안테나 구매 요청의 건');
});

/* 구매의뢰서(과제): 연구기획운영팀 공지 2026-12 */
const PJ = { form: 'project', project_name: '휴머노이드', project_year: '2', vendor: { name: '대진금속', contact: '임용철' }, vat_included: true, reason: '사유', file: '/x/po.pdf',
  items: [{ name: 'AL6061(4면)', unit: 'KG', qty: 78.7, unit_price: 9739, amount: 766470, due: '2026-12-11' }, { name: 'AL6061(봉재)', unit: 'KG', qty: 10.7, unit_price: 8794, amount: 94100, due: '2026-12-11' }] };
test('구매의뢰서(과제): 제목 [과제명 0차], 구매목적·프로젝트명 없이도 됨, 줄마다 부가세', () => {
  const p = R.parsePurchase(PJ);
  assert.equal(p.form, 'project');
  assert.equal(p.title, '[휴머노이드 2차] AL6061(4면) 외 1건 구매의 건');
  assert.deepEqual(p.items.map(i => i.vat), [76647, 9410]);   // 공지 예시 금액
  assert.deepEqual([p.supply, p.vat, p.total], [860570, 86057, 946627]);
  assert.equal(R.parsePurchase({ ...PJ, vat_included: false }).total, 860570);
  assert.throws(() => R.parsePurchase({ ...PJ, vat_included: undefined }), /부가세 여부/);   // 필수 선택
  assert.throws(() => R.parsePurchase({ ...PJ, project_name: '' }), /과제명/);
  for (const y of ['', '0', '2026']) assert.throws(() => R.parsePurchase({ ...PJ, project_year: y }), /연차/);
  assert.equal(R.parsePurchase({ ...PJ, project_year: '2차' }).title, p.title);
  assert.equal(R.parsePurchase({ ...PJ, project_name: '휴머노이드 2차', project_year: '' }).title, p.title);   // 과제명에 연차까지 적은 경우
  assert.throws(() => R.parsePurchase({ ...PJ, project_name: '휴머노이드 2차', project_year: '1' }), /연차 1차가 달라요/);   // '[휴머노이드 2차 1차]' 가 되지 않게
  assert.equal(R.parsePurchase({ ...PJ, title: '[휴머노이드 2차] 로봇 구동부 제작용 부품 구매의 건' }).title, '[휴머노이드 2차] 로봇 구동부 제작용 부품 구매의 건');
  assert.throws(() => R.parsePurchase({ ...PJ, title: '[휴머노이드 1차] 부품 구매의 건' }), /제목은 \[휴머노이드 2차\]/);
});
test('구매의뢰서(과제): 줄 부가세 합 = 전체 부가세(원 단위 버림), 직접 고친 부가세·할인 줄·온라인 판매가', () => {
  const V = (items, more = {}) => { const p = R.parsePurchase({ ...PJ, items, ...more }); return [p.items.map(i => [i.amount, i.vat]), p.total]; };
  assert.deepEqual(V([{ name: 'a', amount: 15 }, { name: 'b', amount: 15 }]), [[[15, 1], [15, 2]], 33]);   // 줄마다 버리면 2원, 합계로는 3원
  assert.deepEqual(V([{ name: 'a', amount: 1000, vat: 0 }, { name: 'b', amount: 1000 }]), [[[1000, 0], [1000, 100]], 2100]);   // 면세 줄
  assert.deepEqual(V([{ name: 'a', amount: 10000 }, { name: '할인', amount: -1000 }]), [[[10000, 1000], [-1000, -100]], 9900]);
  assert.deepEqual(V([{ name: 'a', qty: 2, unit_price: 5500 }], { file: '', link: { url: 'https://shop.example/x' } }), [[[10000, 1000]], 11000]);   // 판매가에서 부가세를 떼어 냄
  assert.equal(R.parsePurchase({ ...PJ, items: [{ name: 'a', qty: 2, unit_price: 5500 }], file: '', link: { url: 'https://shop.example/x' } }).items[0].unit_price, 5000);
});
test('구매의뢰서(과제): 대표 품목 외 ○건 한 줄로', () => {
  const p = R.parsePurchase({ ...PJ, lump: true });
  assert.deepEqual(p.items.map(i => [i.name, i.unit, i.qty, i.unit_price, i.amount, i.vat]), [['AL6061(4면) 외 1건', '식', 1, 860570, 860570, 86057]]);
  assert.deepEqual([p.title, p.total], ['[휴머노이드 2차] AL6061(4면) 외 1건 구매의 건', 946627]);
  assert.equal(R.parsePurchase({ ...PJ, lump: true, items: PJ.items.slice(0, 1) }).items[0].unit, 'KG');   // 한 품목이면 그대로
});
test('구매의뢰서(과제) 본문: 새 양식 칸만, 합계는 숫자만, 납기·담당자', () => {
  const { purchasePayload } = require('../src/engine/editorFill');
  const pl = purchasePayload(R.parsePurchase(PJ)), by = l => pl.fields.find(f => [].concat(f.label || f.name)[0] === l);
  assert.deepEqual(pl.table.rows[0], ['대진금속', 'AL6061(4면)', 'KG', '78.7', '9,739', '766,470', '76,647']);
  assert.equal(by('합계').text, '946,627');
  assert.equal(by('부가세 여부').pick, 'VAT포함'); assert.equal(by('긴급도').pick, '일반');
  assert.equal(by('납기 요청일자').text, '2026. 12. 11'); assert.equal(by('담당자').text, '임용철');
  for (const gone of ['구매목적', '프로젝트명', '대체 가능 여부']) assert.equal(by(gone), undefined);
});
test('구매 외화: 소수점·통화 단위 그대로, 원화로 안 바뀜 (Arrow 견적 USD 87.60 × 50 이 4,380원으로 올라감 — 2026-12-13)', () => {
  const { purchasePayload } = require('../src/engine/editorFill');
  const items = [{ name: 'DC-DC 모듈', unit: 'EACH', qty: 50, unit_price: 87.6, amount: 4380 }];
  const total = pl => pl.fields.find(f => /^합계/.test([].concat(f.label || '')[0])).text;
  const n = R.parsePurchase({ vendor: { name: 'ARROW' }, purpose: '생산 운영', project: 'KAI', currency: 'USD', items, vat_included: false, reason: 'r', file: '/x.pdf' });
  assert.deepEqual([n.currency, n.items[0].unit_price, n.total], ['USD', 87.6, 4380]);
  assert.deepEqual(purchasePayload(n).table.rows[0].slice(4, 7), ['50', 'USD 87.60', 'USD 4,380.00']); assert.equal(total(purchasePayload(n)), 'USD 4,380.00');
  const p = R.parsePurchase({ ...PJ, currency: 'USD', items, vat_included: false });
  assert.deepEqual(purchasePayload(p).table.rows[0].slice(3), ['50', 'USD 87.60', 'USD 4,380.00', 'USD 0.00']);   // 미포함이면 10% 를 지어내지 않음
  assert.equal(total(purchasePayload(p)), 'USD 4,380.00');
  const v = R.parsePurchase({ ...PJ, currency: 'USD', items, vat_included: true }); assert.deepEqual([v.vat, v.total], [438, 4818]);   // 포함을 고르면 10%
  const c = R.parsePurchase({ ...PJ, currency: 'USD', vat_included: true, items: [{ name: 'a', qty: 3, unit_price: '0.01235' }, { name: 'b', qty: 3, unit_price: '$1,234.56' }] });
  assert.deepEqual(c.items.map(i => [i.unit_price, i.amount]), [[0.01235, 0.04], [1234.56, 3703.68]]); assert.deepEqual([c.supply, c.vat, c.total], [3703.72, 370.37, 4074.09]);   // 부동소수점 찌꺼기 없음
  assert.equal(R.parsePurchase({ ...PJ, currency: 'USD', vat_included: false, items: [{ name: 'a', qty: 50, unit_price: '', amount: 4380 }] }).items[0].unit_price, 87.6);
  assert.equal(R.parsePurchase(PJ).currency, 'KRW');
  assert.throws(() => R.parsePurchase({ ...PJ, items: [{ name: 'a', qty: 1, unit_price: 87.6 }] }), /금액은 숫자/);   // 원화에 소수점은 그대로 막음
  assert.throws(() => R.parsePurchase({ ...PJ, currency: '달러' }), /통화/);
  const web = R.parsePurchase({ ...PJ, currency: 'USD', vat_included: false, file: '', link: { url: 'https://shop.example/x' }, items });
  assert.deepEqual([web.price_vat, web.supply], [false, 4380]);   // 해외 쇼핑몰 가격에서 국내 부가세를 떼지 않음
});
test('과제명: 예산 부서 이름의 [정] 표시·밑줄은 과제명이 아님 ("[정] 민군응용개발4차" 를 골라 제목이 [[정] 민군응용개발 4차] 가 됐음 — 2026-12-13)', () => {
  const t = d => R.parsePurchase({ ...PJ, ...d }).title.split(']').slice(0, -1).join(']') + ']';
  assert.equal(t({ project_name: '[정] 민군응용개발', project_year: '4' }), '[민군응용개발 4차]');
  assert.equal(t({ project_name: '[정]휴머노이드2차', project_year: '' }), '[휴머노이드 2차]');
  assert.equal(t({ project_name: '[정]소방로봇_3차', project_year: '' }), '[소방로봇 3차]');
  assert.equal(t({ project_name: '[정] 민군 시험개발 1차', project_year: '1' }), '[민군 시험개발 1차]');
});
test('발주서 읽기: 통화·소수점과 부가세 표시(포함·별도·표시 없음)를 그대로', async () => {
  const AI = require('../src/engine/ai'), real = global.fetch;
  const read = async j => { global.fetch = async () => { const b = { content: [{ type: 'text', text: JSON.stringify({ vendor: { name: 'v' }, ...j }) }] }; return { ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) }; };
    try { return await AI.readPurchaseOrder({ provider: 'anthropic', key: 'k' }, null, 'x'); } finally { global.fetch = real; } };
  const usd = await read({ currency: 'USD', items: [{ name: 'DC-DC', qty: 50, unit_price: 87.6, amount: 4380 }], supply: 4380, vat: 0, total: 4380, vat_note: '' });
  assert.deepEqual([usd.currency, usd.items[0].unit_price, usd.items[0].amount, usd.vat_state], ['USD', 87.6, 4380, '']);
  const krw = { items: [{ name: 'a', qty: 1, unit_price: 1000.4, amount: 1000 }], supply: 1000 };
  assert.deepEqual([(await read({ ...krw, vat: 100, total: 1100 })).vat_state, (await read({ ...krw, vat: 0, vat_note: '별도' })).vat_state, (await read({ ...krw, vat: 0, vat_note: '포함' })).vat_state], ['incl', 'excl', 'incl_price']);
  const k = await read(krw); assert.deepEqual([k.currency, k.items[0].unit_price], ['KRW', 1000]);
});
test('정부과제는 예전 구매의뢰서로 못 올림 → 구매의뢰서(과제)', () => {
  assert.throws(() => R.parsePurchase({ ...PJ, form: 'normal', purpose: '생산 운영', project: '정부과제', project_etc: '핵심부품 국산화' }), /구매의뢰서\(과제\)/);
  assert.ok(!R.PURCHASE_PROJECTS.includes('정부과제'));
});

test('워드·엑셀 발주서 글자 뽑기', () => {
  const { officeText } = require('../src/engine/office');
  const path = require('path');
  assert.equal(officeText(path.join(__dirname, 'fixtures', 'po.docx')), '구매 발주서\n품명\t수량\n모션 컨트롤러 & 케이블\t1');
  assert.equal(officeText(path.join(__dirname, 'fixtures', 'po.xlsx')), '품명\t단가\n모션 컨트롤러\t105000\n합계\t115500');
  assert.throws(() => officeText('x.xls'), /docx/);
  // 길찾기 캡처를 pptx 에 붙여 올린 경우: 장마다 글자, 그림은 AI 가 읽는 형식만 (emf 빼고)
  const pptx = path.join(__dirname, 'fixtures', 'route.pptx');
  assert.equal(officeText(pptx), '교통비 & 길찾기\n왕복 21km\n\n둘째 장');
  assert.deepEqual(require('../src/engine/office').officeImages(pptx).map(g => g.ext), ['png', 'jpeg']);
});

test('구매의뢰서: 제품 페이지 링크면 사유 칸에 링크·캡처·글 (html), 아니면 글만', () => {
  const { purchasePayload } = require('../src/engine/editorFill');
  const base = { vendor: { name: 'v' }, purpose: '생산 운영', project: 'KAI', items: [{ name: 'a', qty: 1, unit_price: 100, due: '2026-05-01' }], reason: '사유 <한 줄>\n둘째 줄', file: '/x/po.pdf' };
  assert.throws(() => R.parsePurchase({ ...base, link: { url: 'https://shop.example/x' } }), /둘 중 하나/);
  assert.throws(() => R.parsePurchase({ ...base, file: '' }), /발주서 파일이나 제품 페이지/);
  const p1 = R.parsePurchase({ ...base, file: '', link: { url: 'https://shop.example/x', title: '안테나 | 알에프마트', shot: '/t/s.png' } });
  assert.deepEqual(p1.link, { url: 'https://shop.example/x', title: '안테나 | 알에프마트', shot: '/t/s.png' });
  assert.deepEqual([p1.vat_included, p1.price_vat, p1.total], [true, true, 100]);   // 온라인 판매가는 부가세 포함 그대로
  const f = purchasePayload(p1, { shotDataUrl: 'data:image/png;base64,AAA' }).fields.find(x => x.label === '구매 상세 사유');
  assert.ok(f.html.includes('href="https://shop.example/x"') && f.html.includes('src="data:image/png;base64,AAA"') && f.html.includes('사유 &lt;한 줄&gt;<br />둘째 줄'));
  assert.throws(() => R.parsePurchase({ ...base, file: '', link: { url: 'javascript:alert(1)' } }), /발주서 파일이나 제품 페이지/);
  assert.equal(purchasePayload(R.parsePurchase(base)).fields.find(x => x.label === '구매 상세 사유').text, base.reason);
  assert.deepEqual(R.PURCHASE_RECIPIENTS, ['구매팀', '경영지원부(전자결재용)', ['연구지원팀', '연구기획운영팀']]);
});

test('구매의뢰서 거래처 담당자 칸: 거래처명 / 담당자명, 하나만 있으면 그것만', () => {
  const { purchasePayload } = require('../src/engine/editorFill');
  const mk = v => purchasePayload(R.parsePurchase({ vendor: v, purpose: '생산 운영', project: 'KAI', items: [{ name: 'a', qty: 1, unit_price: 1 }], reason: 'r', file: '/x.pdf' })).fields.find(f => f.label === '담당자').text;
  assert.equal(mk({ name: '㈜은성일렉콤', contact: '이현규' }), '㈜은성일렉콤 / 이현규');
  assert.equal(mk({ name: '알에프씨엠', contact: '' }), '알에프씨엠');
  assert.equal(mk({ name: '알에프씨엠', contact: '알에프씨엠' }), '알에프씨엠');
});

test('오류 기록 슬랙 전송: 메시지 → 파일 올리기 → 스레드에 묶기, 비밀번호 칸 지움, 키 없으면 건너뜀', async () => {
  const { sendReport, scrubHtml } = require('../src/engine/errreport');
  const calls = [];
  const fake = async (url, opt) => { calls.push([url.replace('https://slack.com/api/', ''), opt.body]);
    if (url.endsWith('chat.postMessage')) return { ok: true, json: async () => ({ ok: true, ts: '1.2', channel: 'C1' }) };
    if (url.endsWith('files.getUploadURLExternal')) return { ok: true, json: async () => ({ ok: true, upload_url: 'https://up/1', file_id: 'F1' }) };
    if (url === 'https://up/1') return { ok: true };
    return { ok: true, json: async () => ({ ok: true }) }; };
  const r = await sendReport({ token: 't', channel: 'C1', fetch: fake, text: '실패', files: [{ name: 'log.txt', data: 'hello' }, { name: 'empty.txt', data: '' }] });
  assert.deepEqual(r, { ts: '1.2', files: 1 });
  assert.deepEqual(calls.map(c => c[0]), ['chat.postMessage', 'files.getUploadURLExternal', 'https://up/1', 'files.completeUploadExternal']);
  assert.deepEqual(JSON.parse(calls[3][1]), { files: [{ id: 'F1', title: 'log.txt' }], channel_id: 'C1', thread_ts: '1.2' });
  assert.equal(scrubHtml('<input type="password" name="pw" value="secret1">'), '<input type="password" name="pw" value="***">');
  assert.deepEqual(await sendReport({ token: '', channel: 'C1', fetch: fake, text: 'x' }), { skipped: true });
});

test('결재 문서 출장일 글자 읽기: 여러 꼴, 연도 없으면 품의일 해, 못 읽으면 빈 값', () => {
  const P = R.parseTripPeriod;
  assert.deepEqual(P('2026.10.19 09:00 - 2026.10.20 18:00', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '09:00', end_time: '18:00' });
  assert.deepEqual(P('2026-10-19 ~ 2026-10-20', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '', end_time: '' });
  assert.deepEqual(P('2026년 10월 19일 ~ 20일', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '', end_time: '' });
  assert.deepEqual(P('10/19~10/20', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '', end_time: '' });
  assert.deepEqual(P('10월 19일(월) 9시 ~ 10월 20일(화) 18시', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '09:00', end_time: '18:00' });
  assert.deepEqual(P('1/6~1/12', '2026-12-20'), { start: '2027-01-06', end: '2027-01-12', start_time: '', end_time: '' });   // 해 넘김
  assert.deepEqual(P('10.22', '2026-10-21'), { start: '2026-10-22', end: '2026-10-22', start_time: '', end_time: '' });
  assert.deepEqual(P('', '2026-10-14'), { start: '', end: '', start_time: '', end_time: '' });
});

test('식대 규정 한도: 조식 8,300 → 8,000, 2인 중식 28,000 은 그대로, 끼니 모르면 안 깎음', () => {
  const rates = { breakfast: 8000, lunch: 15000, dinner: 15000 };
  const c = R.capMealRows([
    { item: 'meal', amount: 8300, meal: '조식', people: 1, memo: '10/21 1인 조식' },
    { item: 'meal', amount: 28000, meal: '중식', people: 2, memo: '10/21 2인 중식' },
    { item: 'meal', amount: 42000, people: 3, memo: '10/19 3인 석식' },   // 끼니는 적요에서
    { item: 'meal', amount: 50000, people: 1, memo: '10/19 1인 편의점' },   // 끼니 모름
    { item: 'domestic_lodging', amount: 90000, memo: '숙박 1박' },
  ], rates);
  assert.deepEqual(c.map(r => [r.amount, !!r.capped, r.paid]), [[8000, true, 8300], [28000, false, undefined], [42000, false, undefined], [50000, false, undefined], [90000, false, undefined]]);
  assert.equal(R.capMealRows([{ item: 'meal', amount: 20000, meal: '석식', people: 1 }], rates)[0].amount, 15000);
});

test('같은 날 식대 영수증은 한 줄로 (10/19~21 네이버페이 영수증 9장, 2026-10-22)', () => {
  const rc = (path, item, amount, date, memo, vendor, people = 0) => ({ path, item, amount, date, memo, vendor, people, proofs: [path] });
  const rows = [
    rc('a.png', 'meal', 13500, '2026-10-21', '1인 중식', '키오스크_스마트로_A', 1),
    rc('b.png', 'meal', 8300, '2026-10-21', '1인 조식', '씨유인계중앙점', 1),
    rc('c.png', 'meal', 15000, '2026-10-20', '1인 석식', '양복점 인계점', 1),
    rc('d.png', 'domestic_lodging', 65000, '2026-10-20', '숙박 1박', '여기어때컴퍼니'),
    rc('e.png', 'meal', 15000, '2026-10-20', '1인 중식', '윤돈', 1),
    rc('f.png', 'meal', 6900, '2026-10-20', '1인 조식', 'GS25 수원다모아점', 1),
    rc('g.png', 'meal', 42000, '2026-10-19', '3인 석식', '계화정', 3),
    rc('h.png', 'domestic_lodging', 70000, '2026-10-19', '숙박 1박', '아늑 료칸 호텔 수원 인계'),
    rc('i.png', 'meal', 15000, '2026-10-20', '1인 중식', '윤돈', 1),   // 같은 영수증 두 번 올림 → 금액은 합쳐지고 증빙 2개 (사람이 표에서 확인)
  ];
  const m = R.mergeMealRows(rows);
  assert.deepEqual(m.map(r => [r.date, r.item, r.amount, r.memo, r.people, r.proofs.length]), [
    ['2026-10-21', 'meal', 21800, '1인 조식·중식 2건', 1, 2],
    ['2026-10-20', 'meal', 51900, '1인 조식·중식·석식 4건', 1, 4],
    ['2026-10-20', 'domestic_lodging', 65000, '숙박 1박', 0, 1],
    ['2026-10-19', 'meal', 42000, '3인 석식', 3, 1],   // 하루 한 장이면 그대로
    ['2026-10-19', 'domestic_lodging', 70000, '숙박 1박', 0, 1],
  ]);
  assert.deepEqual(m[0].proofs, ['a.png', 'b.png']);
  assert.equal(m[1].vendor, '양복점 인계점, 윤돈, GS25 수원다모아점');
  assert.equal(m[1].dup, 4);
  // 화면 표 줄(적요 "10/20 1인 조식")을 채주로 묶을 때: 날짜·인원은 첫 줄 적요에서, 결제수단 다르면 따로
  const scr = [
    { item: 'meal', amount: 6900, date: '2026-10-20', memo: '10/20 1인 조식', pay: 'personal', proofs: ['a'] },
    { item: 'meal', amount: 15000, date: '2026-10-20', memo: '10/20 1인 중식', pay: 'personal', proofs: ['b'] },
    { item: 'meal', amount: 15000, date: '2026-10-20', memo: '10/20 1인 석식', pay: 'card', proofs: ['c'] },
  ];
  assert.deepEqual(R.mergeMealRows(scr).map(r => [r.amount, r.memo, r.pay, r.proofs]), [[21900, '10/20 1인 조식·중식 2건', 'personal', ['a', 'b']], [15000, '10/20 1인 석식', 'card', ['c']]]);
  // 끼니는 AI 가 읽은 meal 필드가 적요 글자보다 우선 (적요를 사람이 고쳐도 됨)
  const byField = [{ item: 'meal', amount: 1000, date: '2026-10-20', memo: '10/20 1인 편의점', meal: '조식', proofs: ['a'] }, { item: 'meal', amount: 2000, date: '2026-10-20', memo: '10/20 1인 윤돈', meal: '중식', proofs: ['b'] }];
  assert.equal(R.mergeMealRows(byField)[0].memo, '10/20 1인 조식·중식 2건');
  // 날짜를 못 읽은 식대·실패한 줄은 안 묶음
  const n = R.mergeMealRows([rc('x', 'meal', 1000, '', '중식', ''), rc('y', 'meal', 2000, '', '석식', ''), { path: 'z', item: '', amount: 0, failed: '못 읽음', date: '2026-10-20', proofs: ['z'] }]);
  assert.equal(n.length, 3);
  assert.deepEqual(n[2].proofs, ['z']);
});

test('한 줄 메모 날짜·시각: 요일 괄호, 떨어진 끝 날짜, 거꾸로 쓴 기간, 낱말 뒤 시각, 시간(기간)은 시각 아님 (자가 테스트 2026-10-22)', () => {
  const today = new Date(2026, 9, 22);
  const d = m => { const r = Q.parseDates(m, today); return `${r.start}~${r.end}`; };
  const t = m => { const r = Q.parseTimes(m); return `${r.startTime}/${r.endTime}`; };
  assert.equal(d('10/27(화)~10/29(목) 판교'), '2026-10-27~2026-10-29');
  assert.equal(d('10/27 13시 출발 10/28 21시 복귀 판교'), '2026-10-27~2026-10-28');
  assert.equal(d('10/27 판교 왕복 10.5km'), '2026-10-27~2026-10-27');   // 거리 숫자를 끝 날짜로 안 봄
  assert.equal(d('10/29~10/27 판교'), '2026-10-27~2026-10-29');         // 1년짜리가 되지 않음
  assert.equal(d('12/30~1/2 부산'), '2026-12-30~2027-01-02');           // 연말은 해를 넘김
  assert.equal(t('10/27 판교 출발 9:00 복귀 17:30'), '09:00/17:30');
  assert.equal(t('출발은 9시, 복귀는 6시'), '09:00/18:00');
  assert.equal(t('10/27 판교 3.5시간 운전'), '/');
  assert.equal(t('10/27 판교 2시간 회의 9시 출발'), '09:00/');
  assert.equal(t('9시 출발 18시 복귀'), '09:00/18:00');
  assert.equal(t('화 19시 출발 목 15시 복귀'), '19:00/15:00');
});

test('한 줄 메모: 작업장·공항·빌딩 같은 장소, 사유 정리(교통수단 이동·N월 말·저녁 먹고), 저녁 먹고 복귀 = 20시 넘음 (자가 테스트 2026-10-22)', () => {
  const today = new Date(2026, 9, 22);
  const qa = m => Q.quickApply(m, { today, places: PLACES, rates: Q.DEFAULT_RATES, origin: '세종' });
  assert.equal(qa('10/27 삼성전자 구미 A동 작업장 설치 지원').data.destination, '삼성전자 구미 A동 작업장');
  assert.equal(qa('10/27 설치 지원 LG전자 창원 공장').data.destination, 'LG전자 창원 공장');   // 업무 낱말은 장소에서 뺌
  assert.equal(qa('10/27 인천공항 장비 통관').data.destination, '인천공항');
  assert.equal(qa('10/27 화성 현대차 남양연구소 테스트 지원 자차 이동').data.reason, '화성 현대차 남양연구소 테스트 지원');
  const late = qa('10/27 판교 본사 가서 회의 하고 저녁 먹고 복귀');
  assert.equal(late.data.reason, '본사 회의');
  assert.equal(late.data.dates.end_time, '20:30');
  assert.deepEqual(late.data.expenses.map(e => e.amount), [30000]);   // 중식 + 석식
  const vague = qa('10월 말 판교 출장');
  assert.ok(vague.missing.includes('사유') && vague.missing.includes('날짜'));
});

test('한 줄 메모 동행자·사유: 차 이름 조각을 사람으로 안 봄, 요일 괄호·홀로 남은 요일 글자는 사유에서 뺌 / 빈 칸 오류는 한글 (자가 테스트 2026-10-22)', () => {
  const today = new Date(2026, 9, 22);
  const qa = m => Q.quickApply(m, { today, places: PLACES, rates: Q.DEFAULT_RATES }).data;
  const a = qa('다음주 화~목 판교 RBY1 Muscat 연동 검증, 법인차 스타렉스, 홍길동이랑 같이 9시 출발 목 18시 복귀');
  assert.deepEqual(a.companions, ['홍길동']);
  assert.equal(a.reason, 'RBY1 Muscat 연동 검증');
  assert.equal(qa('10/27(화)~10/29(목) 대전 ETRI 연구원 과제 회의').reason, '대전 ETRI 연구원 과제 회의');
  assert.deepEqual(qa('김철수, 홍길동이랑 같이 10/27 판교 회의').companions, ['김철수', '홍길동']);
  assert.throws(() => R.parseApply({ transport: { mode: 'corporate' }, dates: { start: '2026-10-27', end: '2026-10-27', start_time: '09:00', end_time: '18:00' }, reason: '회의', destination: '  ', purpose: 'x', expenses: [] }), /출장지을\(를\) 넣어 주세요/);
});

test('채주 계획: 다른 날짜 예산 줄로 안 넘김, 나뉜 영수증 증빙은 첫 조각에만, 같은 적요·금액 채주는 (2) 로 구분, 묶은 식대 적요 인원은 최대 (자가 테스트 2026-10-22)', () => {
  const L = (label, memo, amount, date, id) => ({ id, label: `여비교통비(판)_${label}`, pay: 'personal', amount, supply: amount, memo, date, proofs: [`${id}.png`] });
  const dated = [{ 예산과목: '여비교통비(판)_식대', 예산과목비고: '10/19 식대', 미지출액: '30,000' }, { 예산과목: '여비교통비(판)_식대', 예산과목비고: '10/20 식대', 미지출액: '38,000' }];
  const a = R.planPayees(dated, [L('식대', '10/21 1인 중식', 15000, '2026-10-21', 'x')]);
  assert.deepEqual(a.plan.map(p => p.lines.length), [0, 0]);   // 21일 영수증은 19·20일 줄에 안 들어감
  assert.equal(a.plan[1].dropped, 1);
  const two = [{ 예산과목: '여비교통비(판)_국내교통비', 예산과목비고: '교통비', 미지출액: '10,000' }, { 예산과목: '여비교통비(판)_국내교통비', 예산과목비고: '교통비', 미지출액: '10,000' }];
  const b = R.planPayees(two, [L('국내교통비', '택시', 15000, '', 't')]);
  assert.deepEqual(b.plan.map(p => p.lines.map(l => [l.amount, l.proofs.length])), [[[10000, 1]], [[5000, 0]]]);
  const c = R.planPayees([{ 예산과목: '여비교통비(판)_국내교통비', 예산과목비고: '교통비', 미지출액: '50,000' }], [L('국내교통비', '10/20 택시', 8000, '', 'a'), L('국내교통비', '10/20 택시', 8000, '', 'b')]);
  assert.deepEqual(c.plan[0].lines.map(l => l.memo), ['10/20 택시', '10/20 택시 (2)']);
  const m = R.mergeMealRows([{ item: 'meal', amount: 8000, date: '2026-10-20', memo: '10/20 1인 조식', meal: '조식', people: 1, proofs: ['a'] }, { item: 'meal', amount: 45000, date: '2026-10-20', memo: '10/20 3인 석식', meal: '석식', people: 3, proofs: ['b'] }]);
  assert.equal(m[0].memo, '10/20 3인 조식·석식 2건');
});

test('구매의뢰 금액: 음수는 막고 ₩·원 표기는 받음, 수량 소수(1.5m), 단가 없이 금액만 있는 줄 (자가 테스트 2026-10-22)', () => {
  const base = { vendor: { name: '다성' }, purpose: '기타', purpose_etc: '시험', project: '기타', project_etc: '디스플레이 2차', reason: '사유', file: '/a.pdf' };
  const P = items => R.parsePurchase({ ...base, items }).items.map(i => [i.qty, i.unit_price, i.amount]);
  assert.deepEqual(P([{ name: 'A', qty: '3', unit_price: '₩12,345원' }]), [[3, 12345, 37035]]);
  assert.deepEqual(P([{ name: '케이블', qty: '1.5', unit_price: 1000 }]), [[1.5, 1000, 1500]]);
  assert.deepEqual(P([{ name: 'A', qty: 2, unit_price: '', amount: '50,000' }]), [[2, 25000, 50000]]);
  assert.deepEqual(P([{ name: 'A', qty: 1, unit_price: 50000 }, { name: '할인', qty: 1, unit_price: '-5,000' }]), [[1, 50000, 50000], [1, -5000, -5000]]);   // 견적 할인 줄
  assert.throws(() => P([{ name: '할인', qty: 1, unit_price: -1000 }]), /0원보다 작아요/);
  assert.throws(() => R.parseExpenses([{ item: 'meal', amount: -5000 }]), /금액은 숫자/);
});

test('출장지 검색 순서: 지역 붙인 이름("부산 벡스코")에 식당만 나와도 컨벤션센터·기업이 먼저, 식당·카페는 뒤 (자가 테스트 2026-10-22)', () => {
  const { rankPlaces } = require('../src/engine/places');
  const P = (name, category) => ({ name, category, address: '', lng: 129, lat: 35 });
  const r = rankPlaces('부산 벡스코', [P('고담현불고기 해운대센텀시티 본점', '한식>육류,고기요리'), P('W웨딩 벡스코웨딩홀', '연애,결혼>웨딩컨설팅,플래너'), P('BEXCO', '문화,예술>컨벤션센터'), P('손의손 센텀벡스코점', '해물,생선요리>주꾸미요리')]);
  assert.equal(r[0].name, 'BEXCO');
  assert.equal(rankPlaces('판교 맛집', [P('A식당', '음식점>한식'), P('B빌딩', '기업,빌딩')])[0].name, 'A식당');   // 식당을 찾을 땐 그대로
  assert.equal(rankPlaces('한국항공우주산업', [P('에비오시스테크놀러지스', '서비스,산업>제조업'), P('한국항공우주산업', '서비스,산업>기업')])[0].name, '한국항공우주산업');
});

test('보고서 경비의 식대 인원은 엔진까지 넘어가야 함 — 빠지면 보낼 때 3인 식대를 1인 한도로 깎음 (자가 테스트 2026-10-22)', () => {
  const base = { trip_id: 't', reason: 'r', name: 'n', destination: 'd', fund: '일반경비', category: '로봇', period: '2026.10.19 - 2026.10.20', purpose: 'p', report: 'x', schedule: [{ date: '10/19', place: 'a', detail: 'b' }] };
  const rep = R.parseReport({ ...base, expenses: [{ item: 'meal', amount: 42000, memo: '10/19 3인 석식', meal: '석식', people: 3, pay: 'personal' }] });
  assert.equal(rep.expenses[0].people, 3);
  assert.equal(R.capMealRows(rep.expenses, { breakfast: 8000, lunch: 15000, dinner: 15000 })[0].amount, 42000);
  assert.equal(R.capMealRows([{ item: 'meal', amount: 42000, memo: '10/19 3인 석식' }], { dinner: 15000 })[0].amount, 42000);   // 인원 칸 없이 적요만
});

test('정산 줄 날짜: 직접 쓴 줄의 "1/1" 은 해를 넘긴 출장(12/30~1/2)이면 다음 해 (자가 테스트 2026-10-22)', () => {
  const runner = require('../src/engine/runner');
  const rep = { period: '2026.12.30 09:00 - 2027.01.02 18:00', expenses: [{ item: 'meal', label: '여비교통비(판)_식대', amount: 15000, memo: '12/31 1인 석식', pay: 'personal', proofs: ['/tmp/r.jpg'] }, { item: 'meal', label: '여비교통비(판)_식대', amount: 8000, memo: '1/1 1인 조식', pay: 'personal', proofs: ['/tmp/r.jpg'] }] };
  assert.deepEqual(runner.settleLines(rep, { rates: { breakfast: 8000, lunch: 15000, dinner: 15000 } }).map(l => l.date), ['2026-12-31', '2027-01-01']);
});

test('한 줄 메모: 해외 도시·나라를 출장지로, 나라 이름은 사유에서 빼고, "다음주 일본·수원"의 일·수는 요일 아님 (자가 테스트 2026-10-22)', () => {
  const today = new Date(2026, 9, 22);
  const qa = m => Q.quickApply(m, { today, places: PLACES, rates: Q.DEFAULT_RATES }).data;
  const sg = qa('다음주 화~목 싱가포르 고객사 RBY1 데모 9시 출발 18시 복귀');
  assert.equal(sg.destination, '싱가포르'); assert.ok(sg.purpose.startsWith('싱가포르에서'));
  const lv = qa('1/6~1/9 미국 라스베이거스 CES 참관');
  assert.equal(lv.destination, '라스베이거스'); assert.equal(lv.reason, 'CES 참관');
  const jp = qa('다음주 일본 도쿄 로봇 전시회');
  assert.equal(jp.reason, '로봇 전시회'); assert.equal(jp.dates.start, '');   // '다음주 일(요일)' 로 읽으면 안 됨
  const sw = qa('다음주 월 수원 출장');
  assert.equal(sw.dates.start, '2026-10-26'); assert.equal(sw.dates.end, '2026-10-26');   // '수원'의 수 ≠ 수요일
});

test('AI 결과 병합: AI 가 비워 둔 칸은 규칙으로 읽은 값을 지우지 않음 (자가 테스트 2026-10-23)', () => {
  const base = Q.quickApply('10/27 킨텍스 로봇 전시회 참관 법인차 8시 출발 21시 복귀', { today: new Date(2026, 9, 22), places: PLACES, rates: Q.DEFAULT_RATES }).data;
  const m = Q.mergeAi(base, { reason: '', purpose: null, destination: '', transport: { mode: '' }, companions: [], dates: { start: '' } }, PLACES, { defaultOrigin: '세종' });
  assert.equal(m.reason, base.reason); assert.equal(m.destination, '킨텍스'); assert.equal(m.transport.mode, 'corporate'); assert.equal(m.dates.start, '2026-10-27'); assert.ok(m.purpose);
});

test('법인차량 출장의 주유·통행료는 차량유지비(판) 예산 줄로, 택시는 국내교통비 그대로 — 영수증 종류(AI)로 판단 (최병관 2026-10-28)', () => {
  const { settleLines } = require('../src/engine/runner');
  const rep = R.parseReport({ reason: 'x', name: '홍길동', period: '2026.10.22 - 2026.10.22', destination: 'd', purpose: 'p', report: 'r', fund: '일반경비', category: '로봇',
    schedule: [{ date: '10/22', place: 'd', detail: 'a' }], transport: { mode: 'corporate' },
    expenses: [{ item: 'domestic_transport', kind: '주유', amount: 50000, memo: '10/22 셀프주유소', proofs: ['/tmp/r.jpg'] }, { item: 'domestic_transport', kind: '택시', amount: 12000, memo: '10/22 서울역→판교', proofs: ['/tmp/r.jpg'] }] });
  const lines = settleLines(rep, {});
  assert.equal(lines.find(l => l.amount === 50000).label, '차량유지비(판)');
  assert.equal(lines.find(l => l.amount === 12000).label, '여비교통비(판)_국내교통비');
  const { plan, left } = R.planPayees([{ 예산과목: '여비교통비(판)_식대', 품의금액: '30,000' }, { 예산과목: '차량유지비(판)', 품의금액: '150,000' }], lines);
  assert.equal(plan[1].lines[0].amount, 50000); assert.deepEqual(left.map(l => l.amount), [12000]);
  const car = R.parseReport({ ...rep, name: '홍길동', fund: '일반경비', transport: { mode: 'car' }, expenses: [{ item: 'domestic_transport', kind: '주유', amount: 50000, memo: '10/22 주유', proofs: ['/tmp/r.jpg'] }] });
  assert.equal(settleLines(car, {})[0].label, '여비교통비(판)_국내교통비');   // 자차는 그대로
});

test('주유비는 품의에 있는 줄로: 예전 법인차량 품의(국내교통비만) ↔ 법인차량 품의(차량유지비만), 택시는 차량유지비로 안 감 (자가 테스트 2026-10-28)', () => {
  const VH = '차량유지비(판)', TR = '여비교통비(판)_국내교통비';
  const L = (label, amount, memo, kind = '') => ({ label, amount, memo, kind, supply: amount, pay: 'personal' });
  const old = R.planPayees([{ 예산과목: TR, 품의금액: '100,000' }], [L(VH, 50000, '10/22 주유', '주유')]);
  assert.equal(old.plan[0].lines[0].amount, 50000); assert.equal(old.left.length, 0);
  const nw = R.planPayees([{ 예산과목: VH, 품의금액: '150,000' }], [L(TR, 50000, '10/22 주유', '주유'), L(TR, 12000, '10/22 택시', '택시')]);
  assert.equal(nw.plan[0].lines.length, 1); assert.deepEqual(nw.left.map(l => l.amount), [12000]);
  const both = R.planPayees([{ 예산과목: TR, 품의금액: '100,000' }, { 예산과목: VH, 품의금액: '150,000' }], [L(VH, 50000, '주유', '주유'), L(TR, 12000, '택시', '택시')]);
  assert.equal(both.plan[1].lines[0].amount, 50000); assert.equal(both.plan[0].lines[0].amount, 12000);
});

test('진단·보고 HTML 의 비밀번호 값은 속성 순서와 상관없이 지움 (자가 테스트 2026-10-28)', () => {
  const { scrubHtml } = require('../src/engine/errreport');
  for (const t of ['<input type="password" value="s3cret">', '<input value="s3cret" type="password">', "<input class='x' value='s3cret' id=p type=password>", '<input value=s3cret type="password" name="pw">'])
    assert.ok(!scrubHtml(t).includes('s3cret'), t);
  assert.equal(scrubHtml('<input type="text" value="홍길동">'), '<input type="text" value="홍길동">');
});

test('설정 파일을 못 읽으면(깨짐·잠김) 기본값으로 덮어쓰지 않음 — 로그인 정보·AI 키 보존 (자가 테스트 2026-10-28)', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/engine/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-store-')); const s = new Store(dir);
  s.saveConfig({ gwId: 'me', aiKeyEnc: 'K', rates: { lunch: 0 } });
  assert.equal(s.config().rates.lunch, 0); assert.equal(s.config().rates.breakfast, 8000);
  fs.writeFileSync(s.configPath, '{"gwId":"me","aiKe');   // 쓰다 만(깨진) 파일 → 옆에 남겨 두고 새로 (다시 켜도 안 고쳐지니 막지 않음)
  s.saveConfig({ name: '홍길동' });
  const broken = fs.readdirSync(dir).find(n => n.startsWith('config.json.broken-'));
  assert.ok(broken && fs.readFileSync(path.join(dir, broken), 'utf8') === '{"gwId":"me","aiKe', '깨진 파일은 그대로 남겨야 함');
  fs.rmSync(s.configPath); fs.mkdirSync(s.configPath);   // 못 읽는 상태(잠김 등 — 깨진 게 아님) → 덮어쓰지 않고 멈춤
  assert.throws(() => s.saveConfig({ name: '홍길동' }), /설정 파일을 못 읽었어요/);
  fs.rmSync(s.configPath, { recursive: true });
  s.save('t', { a: 1 }); assert.deepEqual(s.load('t'), { a: 1 }); assert.ok(!fs.existsSync(path.join(dir, 'trips', 't', 'trip.json.tmp')));
});

test('자차 설정은 사람별로 기억: 로그아웃 뒤 다시 로그인하면 안 묻고, 다른 사람이면 물음', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/engine/store');
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ta-car-')));
  const login = empCd => s.saveConfig({ ...s.carFor(empCd), gwUser: { empCd } }), logout = () => s.saveConfig({ hasCar: null, ...s.carFor(''), gwUser: null });
  const car = () => { const c = s.config(); return [c.hasCar, c.carFuel, c.carType]; };
  login('A'); assert.equal(s.config().hasCar, null);
  s.saveConfig({ hasCar: true, carFuel: 'diesel', carType: '6' }); logout(); assert.equal(s.config().hasCar, null);
  login('B'); assert.deepEqual(car(), [null, 'gasoline', '1']);
  s.saveConfig({ hasCar: false });
  login('A'); assert.deepEqual(car(), [true, 'diesel', '6']);   // 로그아웃 없이 계정만 바뀜
  logout(); login('B'); assert.equal(s.config().hasCar, false);
});

test('정산 자가 테스트 2026-10-28: 미지출액 0·면세 오판·식대 묶음·대중교통 판정·카드 자금계획일·여유분', () => {
  const L = (label, amount, memo, extra = {}) => ({ label, amount, memo, supply: amount, pay: 'personal', ...extra });
  // 미지출액 0 = 다 쓴 줄 → 넣지 않음 (빈 칸이면 품의금액)
  const z = R.planPayees([{ 예산과목: '여비교통비(판)_식대', 품의금액: '60,000', 미지출액: '0' }], [L('여비교통비(판)_식대', 30000, '10/19 중식')]);
  assert.equal(z.plan[0].limit, 0); assert.equal(z.plan[0].lines.length, 0);
  assert.equal(R.planPayees([{ 예산과목: '여비교통비(판)_식대', 품의금액: '60,000', 미지출액: '' }], []).plan[0].limit, 60000);
  // 면세: AI 가 읽은 종류로 (적요에 '항공우주연구원'·'대전 경유'가 있어도 식사·택시면 과세). 종류 모르는 직접 쓴 줄만 적요로 짐작
  assert.equal(R.noVatOf({ item: 'meal', kind: '식사', memo: '10/19 한국항공우주연구원 앞 식당 중식' }), false);
  assert.equal(R.noVatOf({ item: 'domestic_transport', kind: '택시', memo: '대전 경유 택시' }), false);
  assert.equal(R.noVatOf({ item: 'domestic_transport', kind: '주유', memo: '10/19 셀프' }), true);
  assert.equal(R.noVatOf({ item: 'domestic_transport', memo: '10/19 주유' }), true);
  // 개인경비 식대는 면세 여부와 상관없이 같은 날 한 줄
  assert.equal(R.mergeMealRows([{ item: 'meal', amount: 8000, date: '2026-10-19', memo: '10/19 1인 조식', pay: 'personal', noVat: false }, { item: 'meal', amount: 15000, date: '2026-10-19', memo: '10/19 항공 1인 중식', pay: 'personal', noVat: true }]).length, 1);
  // 법인차량: 종류로만 — 택시는 국내교통비, KTX역 주차장은 차량유지비, 종류 모르는 직접 쓴 줄은 고른 과목 그대로
  assert.equal(R.vehicleItem({ item: 'domestic_transport', kind: '택시', memo: '서울역→판교' }, 'corporate').item, 'domestic_transport');
  assert.equal(R.vehicleItem({ item: 'domestic_transport', kind: '주차', memo: '오송역' }, 'corporate').item, 'vehicle');
  assert.equal(R.vehicleItem({ item: 'domestic_transport', memo: '10/22 주유' }, 'corporate').item, 'domestic_transport');
  // 법인카드 자금계획일 = 그 영수증을 쓴 달의 다음 달 23일 (월을 넘긴 출장)
  const { settleLines, reportDraft } = require('../src/engine/runner');
  const rep = R.parseReport({ reason: 'x', name: '홍길동', period: '2026.10.30 - 2026.11.02', destination: 'd', purpose: 'p', report: 'r', fund: '일반경비', category: '로봇', schedule: [{ date: '10/30', place: 'd', detail: 'a' }],
    expenses: [{ item: 'meal', amount: 15000, memo: '11/01 1인 중식', date: '2026-11-01', pay: 'card', proofs: ['/tmp/r.jpg'] }, { item: 'meal', amount: 15000, memo: '10/30 1인 중식', date: '2026-10-30', pay: 'card', proofs: ['/tmp/r.jpg'] }] });
  assert.deepEqual(settleLines(rep, {}).map(l => l.planDate), ['2026-11-23', '2026-12-23']);
});

test('보고서 초안: 자차 유류비 줄은 넣지 않음(화면이 네이버 지도로 조회), 대중교통은 여유분 빼고 증빙 없이 (사용자 확인 2026-11-10)', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/engine/store'); const { reportDraft } = require('../src/engine/runner');
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ta-draft-')));
  const apply = mode => ({ reason: 'r', destination: 'd', start: '2026-10-30', end: '2026-10-30', purpose: 'p', companions: [], transport: { mode, to: 'd' },
    expenses: [{ item: 'domestic_transport', amount: 80000, memo: `출장 ${mode === 'car' ? '유류비 및 통행료' : '대중교통비'} (왕복 + 여유 20,000원)` }, { item: 'meal', amount: 9000, memo: '식대' }] });
  s.save('c', { apply: apply('car'), fare: { total: 60000, screenshot: '/x/교통비_car_1.png', source: 'input' } });
  assert.deepEqual(reportDraft(s, {}, 'c').expenses.map(e => e.item), ['meal']);   // 신청 금액(유류비+통행료)을 넣어 두면 조회 실패 때 그대로 청구됐음
  s.save('t', { apply: apply('transit'), fare: { total: 60000, screenshot: '/x/교통비_transit_1.png', source: 'input' } });
  const e = reportDraft(s, {}, 't').expenses[0];
  assert.equal(e.amount, 60000); assert.ok(!/여유/.test(e.memo), e.memo); assert.deepEqual(e.proofs, []);   // 지도 캡처는 영수증이 아님
  s.save('t2', { apply: apply('transit') });
  assert.equal(reportDraft(s, {}, 't2').expenses[0].amount, 60000);   // 조회값이 없으면 신청액에서 여유분만 뺌
  assert.equal(reportDraft(s, {}, 't2').category, undefined);   // 출장구분 기본값 없음
  s.save('p', { apply: { ...apply('transit'), category: '연구과제', project: '휴머노이드 과제' } });
  const pd = reportDraft(s, {}, 'p'); assert.equal(pd.category, '정부과제'); assert.equal(pd.project, '휴머노이드 과제');
});

test('한 줄 메모 자가 테스트 2026-10-28: 모델명 숫자·요일 조사·주말 걸친 범위·잘못된 M/D·해 넘김·새벽 출발·밤 12시·장소', () => {
  const qa = (m, today = new Date(2026, 9, 28)) => Q.quickApply(m, { today, places: PLACES, rates: Q.DEFAULT_RATES }).data;
  let d = qa('10/30 판교 RBY1 시연'); assert.equal(d.dates.start_time, ''); assert.ok(d.reason.includes('RBY1 시연'), d.reason);
  assert.equal(qa('RB5 시운전 10/30').dates.start_time, '');
  assert.equal(qa('판교 RBY1 일정 협의').dates.start, '');   // 'RBY1 일정' 의 1일 아님
  assert.deepEqual([qa('다음주 화요일부터 목요일까지 판교 회의').dates.start, qa('다음주 화요일부터 목요일까지 판교 회의').dates.end], ['2026-11-03', '2026-11-05']);
  assert.equal(qa('다음주 수요일날 판교 회의').dates.start, '2026-11-04');
  d = qa('이번주 금~월 부산 공장'); assert.deepEqual([d.dates.start, d.dates.end], ['2026-10-30', '2026-11-02']);
  assert.equal(qa('판교 v2.3 펌웨어 배포 10/30').dates.start, '2026-10-30');
  assert.equal(qa('13/5 회의').dates.start, '');
  d = qa('12/30~1/2 판교 회의', new Date(2027, 0, 5)); assert.deepEqual([d.dates.start, d.dates.end], ['2026-12-30', '2027-01-02']);
  d = qa('10/30 판교 회의 6시 출발 13시 복귀'); assert.deepEqual([d.dates.start_time, d.dates.end_time], ['06:00', '13:00']);
  assert.equal(qa('10/30 회의 9시 출발 3시 복귀').dates.end_time, '15:00');
  assert.equal(qa('10/30 회의 9시 출발 밤 12시 복귀').dates.end_time, '23:59');
  assert.equal(qa('다음주 월 출발 금 복귀 대전 공장').destination, '대전 공장');
  assert.equal(qa('10/30 LG전자(창원) 공장 설치').destination, 'LG전자(창원) 공장');
  assert.equal(qa('10/30 회의 9시~18시 대전 공장').destination, '대전 공장');
  assert.equal(R.parseTripPeriod('2026.12.30 ~ 1.2', '2026-12-20').end, '2027-01-02');
  for (const t of ['10/27 인천공항 장비 통관', '제주 항공권', '고객사 장비 인도 지원', '10/30 파리바게뜨 평택공장']) assert.equal(R.overseasGuess(t).overseas, false, t);
  assert.deepEqual(R.overseasGuess('1/6 라스베이거스 CES'), { overseas: true, grade: '가' });
  assert.equal(R.overseasGuess('하노이 빈패스트 미팅').grade, '나');
});

test('개인경비 자금계획일이 지난 날짜가 되지 않음: 10/24(토) 올림 → 25일이 일요일이라 앞 평일 10/23 은 지났으니 다음 자금일 (자가 테스트 2026-10-28)', () => {
  const f = d => R.fundPlanDate('personal', { today: new Date(`${d}T00:00:00`) });
  assert.equal(f('2026-10-24'), '2026-11-10');
  assert.equal(f('2026-10-19'), '2026-10-20');
  assert.equal(f('2026-10-26'), '2026-11-10');
  assert.equal(f('2026-12-28'), '2027-01-08');   // 1/10 일요일 → 1/8
});

test('발주서 글자 읽기: 엑셀 빈 칸(<c/>)·건너뛴 칸에서 열이 안 밀림, 워드 변경 추적의 지운 글자는 뺌 (자가 테스트 2026-10-28)', () => {
  const { officeText } = require('../src/engine/office'); const F = n => require('path').join(__dirname, 'fixtures', n);
  assert.equal(officeText(F('po_empty_cells.xlsx')), '품명\t규격\t수량\t단가\n모션 컨트롤러\t\t2\t105000\n\t모션 컨트롤러');
  assert.equal(officeText(F('po_sparse_row.xlsx')), '품명\t규격\t수량\n모션 컨트롤러\t\t2');
  assert.equal(officeText(F('po_tracked_changes.docx')), '수량\t20\nA\nB');   // 10 → 20 으로 고친 문서
});

test('네이버 자차 경로: 통행료는 첫 경로 줄에서만 — 첫 경로가 무료면 0 (다음 경로 통행료를 읽으면 안 됨) (실제 화면 글자, 2026-10-28)', () => {
  const page = '1실시간 추천\n1시간 36분127km\n택시비163,320원통행료6,400원연료비29,498원\n원활경부고속도로103km\n상세보기\n2세종포천고속도로\n택시비179,850원통행료6,100원연료비32,441원\n';
  assert.deepEqual(R.parseCarText(page), { fuel: 29498, toll: 6400 });
  const free = '1무료우선\n2시간 14분142km\n택시비182,770원통행료 무료연료비32,825원\n상세보기\n2큰길우선\n택시비170,520원통행료7,100원연료비30,801원\n';
  assert.deepEqual(R.parseCarText(free), { fuel: 32825, toll: 0 });
});

test('AI 답 숫자는 첫 번째 수만 ("1 SET (2EA)" → 1, "1,460,000 (VAT 146,000)" → 1460000) (자가 테스트 2026-10-28)', () => {
  const { firstNum } = require('../src/engine/ai');
  assert.equal(firstNum('1 SET (2EA)'), 1); assert.equal(firstNum('1,460,000 (VAT 146,000)'), 1460000); assert.equal(firstNum('12,000.00'), 12000); assert.equal(firstNum('-5,000'), -5000); assert.equal(firstNum(0), 0);
});

test('정산 자가 테스트 2026-10-28 (2): 같은 날짜 예산 줄 둘이면 차례로 채움 · 출장 전달에 쓴 영수증(9/28)은 그해', () => {
  const T = '여비교통비(판)_식대';
  const p = R.planPayees([{ 예산과목: T, 예산과목비고: '10/19 조식', 품의금액: '8,000' }, { 예산과목: T, 예산과목비고: '10/19 중식·석식', 품의금액: '30,000' }],
    [{ label: T, amount: 38000, memo: '10/19 1인 조식·중식·석식', date: '2026-10-19', supply: 38000, pay: 'personal' }]);
  assert.deepEqual(p.plan.map(x => x.lines.map(l => l.amount)), [[8000], [30000]]);
  const { settleLines } = require('../src/engine/runner');
  const rep = R.parseReport({ reason: 'x', name: 'a', period: '2026.10.30 - 2026.11.02', destination: 'd', purpose: 'p', report: 'r', fund: '일반경비', category: '로봇', schedule: [{ date: '10/30', place: 'd', detail: 'a' }],
    expenses: [{ item: 'domestic_transport', amount: 50000, memo: '9/28 KTX 예매', pay: 'card', proofs: ['/tmp/r.jpg'] }, { item: 'meal', amount: 8000, memo: '10/32 1인 조식', pay: 'card', proofs: ['/tmp/r.jpg'] }] });
  const ls = settleLines(rep, {});
  assert.equal(ls.find(l => l.amount === 50000).date, '2026-09-28'); assert.equal(ls.find(l => l.amount === 50000).planDate, '2026-10-23');
  assert.equal(ls.find(l => l.amount === 8000).date, '');   // 오타 날짜는 날짜 없음 → 자금계획일은 출장 시작 기준
  assert.equal(ls.find(l => l.amount === 8000).planDate, '2026-11-23');
});

test('해외 판정: 흔한 말과 같은 이름(빈도·빈 시간·US 고객)만으론 해외 아님, 등급만 정함 / 법인차량·해외 신청엔 교통비 줄 없음 (자가 테스트 2026-10-28)', () => {
  for (const t of ['점검 빈도 확인차 창원 방문', '10/30 대전 빈 시간에 고객사 방문', 'US 고객 미팅 판교', '10/30 파리바게뜨 평택공장']) assert.equal(R.overseasGuess(t).overseas, false, t);
  assert.deepEqual(R.overseasGuess('오스트리아 빈 전시회'), { overseas: true, grade: '가' });
  assert.deepEqual(R.overseasGuess('미국출장 LA 지사'), { overseas: true, grade: '가' });
  const base = { reason: 'r', destination: 'd', dates: { start: '2026-10-30', end: '2026-10-30', start_time: '09:00', end_time: '18:00' }, purpose: 'p', companions: [] };
  assert.equal(R.parseApply({ ...base, transport: { mode: 'corporate', total: 60000, screenshot: '/x.png' } }).transport.total, null);   // 숨은 칸에 남은 교통비
  assert.equal(R.parseApply({ ...base, transport: { mode: 'car', to: 'd', total: 0 } }).transport.total, 0);   // 0원은 넣은 값
});

test('외부 방문객 신청: 1영업일 전 상신·유형별 칸·검증', () => {
  const thu = new Date('2026-11-05T10:00:00'), fri = new Date('2026-11-06T10:00:00'), sat = new Date('2026-11-07T10:00:00');
  assert.equal(R.visitorUrgent('2026-11-09', thu), false);   // 목요일에 월요일 방문 = 전 영업일(금)보다 먼저
  assert.equal(R.visitorUrgent('2026-11-09', fri), true);    // 금요일에 월요일 방문 = 전 영업일 당일 → 긴급
  assert.equal(R.visitorUrgent('2026-11-09', sat), true);    // 토요일에 월요일 방문 = 늦음
  assert.equal(R.visitorUrgent('2026-11-06', fri), true);    // 당일
  assert.equal(R.visitorUrgent('2026-10-12', new Date('2026-10-07T10:00:00')), false);   // 10/9 한글날 낀 수→월: 전 영업일은 목요일
  assert.equal(R.visitorUrgent('2026-10-12', new Date('2026-10-08T10:00:00')), true);
  const today = new Date('2026-11-02T09:00:00');
  const base = { type: 'B', name: '김철수', org: '현대자동차', count: '3', date: '2026-11-05', time: '14:00~16:00', purpose: 'p', dept: 'd', host: 'h', areas: [{ area: '7층', detail: '외부회의실' }], shoot: ['해당없음'] };
  const v = R.parseVisitor(base, { today });
  assert.equal(v.count, 3); assert.equal(v.period, '2026-11-05 (목)'); assert.equal(v.title, '외부 방문객 내부 공간 출입 승인 요청의 건 (11/5 현대자동차 김철수 외 2명)');
  assert.deepEqual(R.parseVisitor({ ...base, type: 'A' }, { today }).areas, [], '유형 A 는 구역 비움');
  assert.throws(() => R.parseVisitor({ ...base, areas: [] }, { today }), /출입 요청 구역/);
  assert.throws(() => R.parseVisitor({ ...base, time: ' ' }, { today }), /방문 시간/);
  assert.throws(() => R.parseVisitor({ ...base, shoot: ['해당없음', '사진 촬영 필요'] }, { today }), /같이/);
  assert.throws(() => R.parseVisitor({ ...base, shoot: ['사진 촬영 필요'] }, { today }), /촬영\/녹음 목적/);
  assert.throws(() => R.parseVisitor({ ...base, date: '2026-11-02' }, { today }), /긴급 방문 사유/);
  assert.throws(() => R.parseVisitor({ ...base, date: '2026-11-03' }, { today }), /긴급 방문 사유/, '내일 방문(오늘이 전 영업일)도 긴급');
  assert.equal(R.parseVisitor({ ...base, date: '2026-11-02', urgent_reason: '당일 확정' }, { today }).urgent, true);
  assert.throws(() => R.parseVisitor({ ...base, date: '2026-11-01' }, { today }), /지났어요/);
  assert.throws(() => R.parseVisitor({ ...base, count: 0 }, { today }), /1 이상/);
  assert.equal(R.parseVisitor({ ...base, date_end: '2026-11-05' }, { today }).date_end, '', '같은 날이면 하루');
});

test('Claude Code CLI 찾는 자리: 앱으로 켜면 PATH 가 짧으니 설치기 자리도 — 윈도우는 claude.exe·npm claude.cmd, 맥·리눅스는 ~/.local/bin 등', () => {
  const win = AI.claudeCandidates('win32', { PATH: 'C:\\Windows', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'C:\\Users\\a');
  assert.ok(win.includes('C:\\Users\\a\\.local\\bin\\claude.exe'), '공식 설치기 (윈도우)');
  assert.ok(win.includes('C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd'), 'npm i -g (윈도우)');
  assert.ok(win.every(f => /\.(exe|cmd)$/.test(f)));
  const lin = AI.claudeCandidates('linux', { PATH: '/usr/bin:/bin' }, '/home/a');
  assert.ok(lin.includes('/home/a/.local/bin/claude') && lin.includes('/usr/local/bin/claude'));
  assert.equal(new Set(lin).size, lin.length, '같은 자리 두 번 안 봄');
  assert.equal(AI.PROVIDERS.claude_cli.cli, true);
});

test('"내일부터 이번주 토요일 오후 6시까지": 시작은 내일, 끝은 토요일, 6시는 복귀 (전엔 11/7~11/7, 18시 출발 — 2026-11-04)', () => {
  const today = new Date(2026, 10, 4);   // 수요일
  const d = m => Q.quickApply(m, { today, places: [], rates: Q.DEFAULT_RATES }).data.dates;
  assert.deepEqual(d('내일부터 이번주 토요일 오후 6시까지 로보월드 전시에 RBY2 전시 담당하러 출장간다. 일산 킨텍스 전시장임'),
    { start: '2026-11-05', end: '2026-11-07', start_time: '', end_time: '18:00' });
  assert.deepEqual([d('오늘부터 11/7까지 킨텍스 전시').start, d('오늘부터 11/7까지 킨텍스 전시').end], ['2026-11-04', '2026-11-07']);
  assert.deepEqual([d('모레부터 다음주 화요일까지 대전').start, d('모레부터 다음주 화요일까지 대전').end], ['2026-11-06', '2026-11-10']);
  assert.deepEqual([d('내일부터 2박3일 부산 출장').start, d('내일부터 2박3일 부산 출장').end], ['2026-11-05', '2026-11-07']);   // 뒤에 날짜가 없으면 예전대로
  assert.deepEqual([d('내일 9시~18시 판교 회의').start_time, d('내일 9시~18시 판교 회의').end_time], ['09:00', '18:00']);
});

test('출장일·메모의 두 자리 해: "26.11.04 ~26.11.05" (전상민 2026-11-06 품의 본문) — "11.04" 의 11 은 해가 아님', () => {
  assert.deepEqual([R.parseTripPeriod('26.11.04 ~26.11.05', '2026-11-04').start, R.parseTripPeriod('26.11.04 ~26.11.05', '2026-11-04').end], ['2026-11-04', '2026-11-05']);
  assert.deepEqual([R.parseTripPeriod('11.04 ~ 11.05', '2026-11-04').start, R.parseTripPeriod('11.04 ~ 11.05', '2026-11-04').end], ['2026-11-04', '2026-11-05']);
  const d = m => Q.quickApply(m, { today: new Date(2026, 10, 4), places: [], rates: Q.DEFAULT_RATES }).data.dates;
  assert.deepEqual([d('26.11.04 ~ 26.11.05 킨텍스 전시').start, d('26.11.04 ~ 26.11.05 킨텍스 전시').end], ['2026-11-04', '2026-11-05']);
  assert.deepEqual([d('11/04~11/05 킨텍스').start, d('11/04~11/05 킨텍스').end], ['2026-11-04', '2026-11-05']);
  assert.equal(d('5.5km 거리 내일 판교').start, '2026-11-05');   // 거리 숫자는 날짜 아님
  assert.deepEqual([d('10/30-11/2 부산 출장').start, d('10/30-11/2 부산 출장').end], ['2026-10-30', '2026-11-02']);   // '30-11/2' 의 30 을 해(2030)로 읽었음
  assert.deepEqual([d('11.30-12.1 서울').start, d('11.30-12.1 서울').end], ['2026-11-30', '2026-12-01']);
  assert.deepEqual([R.parseTripPeriod('10/30-11/2', '2026-10-28').start, R.parseTripPeriod('10/30-11/2', '2026-10-28').end], ['2026-10-30', '2026-11-02']);
});

test('상대 날짜 두 개·다음날: "오늘 18시 출발 내일 09시 복귀" 는 이틀 (전엔 같은 날로 읽어 복귀가 출발보다 빨랐음)', () => {
  const d = m => Q.quickApply(m, { today: new Date(2026, 10, 10), places: [], rates: Q.DEFAULT_RATES }).data.dates;
  assert.deepEqual([d('오늘 18시 출발 내일 09시 복귀 야간 작업 천안').start, d('오늘 18시 출발 내일 09시 복귀 야간 작업 천안').end], ['2026-11-10', '2026-11-11']);
  assert.deepEqual([d('모레 오후 2시 반 출발 글피 12시 복귀 대구').start, d('모레 오후 2시 반 출발 글피 12시 복귀 대구').end, d('모레 오후 2시 반 출발 글피 12시 복귀 대구').start_time, d('모레 오후 2시 반 출발 글피 12시 복귀 대구').end_time], ['2026-11-12', '2026-11-13', '14:30', '12:00']);
  assert.deepEqual([d('내일 13시 출발 다음날 18시 복귀 광주').start, d('내일 13시 출발 다음날 18시 복귀 광주').end], ['2026-11-11', '2026-11-12']);
  assert.deepEqual([d('10/20 13시 출발 다음날 18시 복귀 광주').start, d('10/20 13시 출발 다음날 18시 복귀 광주').end], ['2026-10-20', '2026-10-21']);
  assert.deepEqual([d('내일 당일 판교').start, d('내일 당일 판교').end], ['2026-11-11', '2026-11-11']);   // 상대 날짜 하나는 예전대로
  assert.deepEqual([d('내일 출장 (오늘 품의)').start, d('내일 출장 (오늘 품의)').end], ['2026-11-11', '2026-11-11']);   // 뒤의 날이 앞서면 무시
});

test('단위 붙은 소수·"9~18시"·막차 (2026-11-10 퍼징): "3.5시간" 은 3/5 가 아니고, "9~18시" 는 09:00~18:00', () => {
  const d = m => Q.quickApply(m, { today: new Date(2026, 10, 10), places: [], rates: Q.DEFAULT_RATES }).data.dates;
  assert.deepEqual([d('내일 RBY1 시연 3.5시간 9시 출발 15시 복귀').start, d('내일 RBY1 시연 3.5시간 9시 출발 15시 복귀').end], ['2026-11-11', '2026-11-11']);
  assert.equal(d('2.5명 참석 내일 판교').start, '2026-11-11');
  assert.deepEqual([d('11/20 대전 본사 회의').start, d('11/20 분당 미팅').start, d('11/20 명동 고객').start, d('11/20 대구 엑스코 3.5시간동안 발표').start], ['2026-11-20', '2026-11-20', '2026-11-20', '2026-11-20']);   // 단위 글자로 시작하는 지명은 날짜를 막지 않음
  assert.deepEqual([d('3/5 판교 당일').start, d('3/5 판교 당일').end], ['2027-03-05', '2027-03-05']);   // 진짜 날짜는 그대로
  assert.deepEqual([d('내일 9~18시 판교').start_time, d('내일 9~18시 판교').end_time], ['09:00', '18:00']);
  assert.deepEqual([d('내일 13~15시 판교').start_time, d('내일 13~15시 판교').end_time], ['13:00', '15:00']);
  assert.deepEqual([d('10/20-22 판교 9-18시').start, d('10/20-22 판교 9-18시').end, d('10/20-22 판교 9-18시').start_time, d('10/20-22 판교 9-18시').end_time], ['2026-10-20', '2026-10-22', '09:00', '18:00']);   // 날짜의 '-' 와 안 섞임
  assert.deepEqual([d('내일 첫차로 출발 막차 복귀 대구').start_time, d('내일 첫차로 출발 막차 복귀 대구').end_time], ['06:30', '23:00']);
});

test('없는 날짜 "2026-02-30" 은 거절 (Date.parse 는 3/2 로 받아 줌), Date 객체는 현지 날짜로', () => {
  const base = { reason: '테스트', destination: '판교', purpose: '목적', dates: { start: '2026-11-11', end: '2026-11-11', start_time: '09:00', end_time: '18:00' }, category: '일반', transport: { mode: 'car', to: '판교', total: 0 }, expenses: [], companions: [] };
  assert.throws(() => R.parseApply({ ...base, dates: { ...base.dates, start: '2026-02-30', end: '2026-02-30' } }), /날짜 형식/);
  assert.throws(() => R.parseApply({ ...base, dates: { ...base.dates, start: '2026-04-31', end: '2026-04-31' } }), /날짜 형식/);
  assert.equal(R.parseApply({ ...base, dates: { ...base.dates, start: '2028-02-29', end: '2028-02-29' } }).start, '2028-02-29');   // 윤년은 됨
  assert.equal(R.parseApply({ ...base, dates: { ...base.dates, start: new Date(2026, 10, 11), end: new Date(2026, 10, 11) } }).start, '2026-11-11');
});

test('파서 리뷰 (2026-11-10): 부터 뒤 숫자·양쪽 연도·떨어진 끝 날짜·긴 대시·없는 날', () => {
  const d = m => Q.quickApply(m, { today: new Date(2026, 10, 10), places: [], rates: Q.DEFAULT_RATES }).data.dates;
  const se = m => [d(m).start, d(m).end];
  assert.deepEqual(se('11/20부터 9시 출발 18시 복귀 판교 RBY1 점검'), ['2026-11-20', '2026-11-20']);   // '9' 는 끝 날이 아님 (전엔 11/9~11/20 열이틀)
  assert.deepEqual(se('11/20부터 3일간 판교'), ['2026-11-20', '2026-11-22']);
  assert.deepEqual(se('11월 20일부터 9시 출발 판교'), ['2026-11-20', '2026-11-20']);
  assert.deepEqual(se('2026.11.20부터 9시 출발 판교'), ['2026-11-20', '2026-11-20']);
  assert.deepEqual(se('11/20부터 22일까지 판교'), ['2026-11-20', '2026-11-22']);
  assert.deepEqual(se('2026년 12월 30일~2027년 1월 2일 부산 공장'), ['2026-12-30', '2027-01-02']);   // 전엔 2027 의 '20' 이 끝 날
  assert.deepEqual(se('2026년 11월 20일 ~ 2026년 11월 21일 판교'), ['2026-11-20', '2026-11-21']);
  assert.deepEqual(se('2026-11-20 09:00 ~ 2026-11-21 18:00 판교'), ['2026-11-20', '2026-11-21']);   // 그룹웨어 출장일 꼴
  assert.deepEqual(se('2026.11.20(금) 9시 ~ 2026.11.21(토) 18시 판교'), ['2026-11-20', '2026-11-21']);
  assert.deepEqual(se('11/20–22 판교'), ['2026-11-20', '2026-11-22']);   // 긴 대시
  assert.deepEqual(se('11/20～22 판교'), ['2026-11-20', '2026-11-22']);   // 전각 물결
  assert.deepEqual(se('다음주 화–목 판교'), ['2026-11-17', '2026-11-19']);
  assert.deepEqual([se('11/31 판교')[0], se('4/31~5/2 판교')[0], se('2/29 판교')[0]], ['', '', '']);   // 없는 날은 날짜 아님 (전엔 12/1·5/1·3/1 로 밀렸음)
  assert.deepEqual(se('2028년 2월 29일~3월 1일 판교'), ['2028-02-29', '2028-03-01']);   // 윤년의 2/29 는 됨
});

test('파서 리뷰 (2026-11-10): 시각 — "출발 오전 9시 복귀 저녁"·"9시 출발 7시 복귀"·"9시 출발 오후 6시까지"', () => {
  const t = m => { const x = Q.quickApply(m, { today: new Date(2026, 10, 10), places: [], rates: Q.DEFAULT_RATES }).data.dates; return [x.start_time, x.end_time]; };
  assert.deepEqual(t('11/20 판교 회의 출발 오전 9시 복귀 저녁'), ['09:00', '19:00']);   // 전엔 복귀도 09:00
  assert.deepEqual(t('출발 아침 복귀 저녁 11/20 판교'), ['08:00', '19:00']);
  assert.deepEqual(t('11/20 판교 회의 9시 출발 7시 복귀'), ['09:00', '19:00']);   // 당일: 복귀 7시는 저녁
  assert.deepEqual(t('11/20~21 판교 화 19시 출발 목 9시 복귀'), ['19:00', '09:00']);   // 이틀이면 그대로
  assert.deepEqual(t('11/20 판교 회의 9시 출발 오후 6시까지'), ['09:00', '18:00']);
  assert.deepEqual(t('9시 출발 18시 복귀 11/20 판교'), ['09:00', '18:00']);
  assert.deepEqual(t('출발 9시 복귀 18시 11/20 판교'), ['09:00', '18:00']);
  assert.deepEqual(t('11/20 판교 6시 출발 13시 복귀'), ['06:00', '13:00']);
});

test('파서 리뷰 (2026-11-10): parseTripPeriod 붙은 하이픈·해 뒤로, capMealRows 두 끼, planPayees 비고 날짜 구간', () => {
  assert.deepEqual(R.parseTripPeriod('2026.10.19 09:00-2026.10.20 18:00', '2026-10-14'), { start: '2026-10-19', end: '2026-10-20', start_time: '09:00', end_time: '18:00' });
  assert.deepEqual([R.parseTripPeriod('12/29~12/31', '2027-01-03').start, R.parseTripPeriod('12/30~1/2', '2027-01-05').end], ['2026-12-29', '2027-01-02']);   // 해 바뀐 뒤 올린 품의
  assert.equal(R.parseTripPeriod('2026.02.30 ~ 03.02', '2026-02-20').start, '2026-03-02');   // 없는 날은 건너뜀
  const rates = { lodgingPerNight: 70000, breakfast: 8000, lunch: 15000, dinner: 15000 };
  assert.deepEqual(R.capMealRows([{ item: 'meal', amount: 30000, people: 1, memo: '10/20 1인 조식·중식 2건' }, { item: 'meal', amount: 30000, people: 1, memo: '10/20 1인 중식' }], rates).map(r => r.amount), [23000, 15000]);
  const L = '여비교통비(판)_국내숙박비', M = '여비교통비(판)_식대';
  const lines = [{ label: L, amount: 70000, date: '2026-10-19', memo: '10/19 숙박', pay: 'personal', proofs: [] }, { label: L, amount: 70000, date: '2026-10-20', memo: '10/20 숙박', pay: 'personal', proofs: [] },
    { label: M, amount: 15000, date: '2026-10-19', memo: '10/19 1인 중식', pay: 'personal', proofs: [] }, { label: M, amount: 15000, date: '2026-10-21', memo: '10/21 1인 중식', pay: 'personal', proofs: [] }];
  const p1 = R.planPayees([{ 예산과목: L, 예산과목비고: '10/19 ~ 20 숙박 예정', 품의금액: '140,000', 미지출액: '140,000' }, { 예산과목: M, 예산과목비고: '10/19~21 식대', 품의금액: '91,000', 미지출액: '91,000' }], lines).plan;
  assert.deepEqual(p1.map(r => [r.lines.length, r.dropped]), [[2, 0], [2, 0]]);   // 전엔 비고의 첫 날짜만 봐서 10/20 숙박·10/21 식대가 버려졌음
  const p2 = R.planPayees([{ 예산과목: L, 예산과목비고: '10/19 숙박 (2박)', 품의금액: '140,000', 미지출액: '140,000' }], lines.slice(0, 2)).plan;
  assert.deepEqual(p2.map(r => [r.lines.length, r.dropped]), [[2, 0]]);
  const p3 = R.planPayees([{ 예산과목: M, 예산과목비고: '10/19 식대', 품의금액: '15,000', 미지출액: '15,000' }, { 예산과목: M, 예산과목비고: '10/21 식대', 품의금액: '15,000', 미지출액: '15,000' }], lines.slice(2)).plan;
  assert.deepEqual(p3.map(r => r.lines.map(l => l.memo)), [['10/19 1인 중식'], ['10/21 1인 중식']]);   // 날짜 한 개짜리 비고는 예전 그대로
});

test('영수증 없는 경비는 정산에서 빠짐 — 자차 유류대만 예외 (사용자 요청 2026-11-10)', () => {
  const { settleLines } = require('../src/engine/runner');
  const base = { reason: 'x', name: 'a', period: '2026.10.20 - 2026.10.20', destination: 'd', purpose: 'p', report: 'r', fund: '일반경비', category: '로봇', schedule: [{ date: '10/20', place: 'd', detail: 'a' }] };
  const exp = [{ item: 'domestic_transport', amount: 30000, memo: '출장 유류비 (왕복, 연비 8km/L 네이버 지도 기준)' }, { item: 'domestic_transport', amount: 7000, memo: '10/20 통행료' }, { item: 'meal', amount: 9000, memo: '10/20 1인 중식', proofs: ['/tmp/a.jpg'] }, { item: 'domestic_lodging', amount: 0, memo: '10/20 숙박', proofs: ['/tmp/b.jpg'] }];
  assert.deepEqual(settleLines(R.parseReport({ ...base, transport: { mode: 'transit' }, expenses: exp }), {}).map(l => l.amount), [9000, 0]);   // 대중교통: 영수증 없는 교통비 빠짐, 0원 영수증 줄은 남음
  assert.deepEqual(settleLines(R.parseReport({ ...base, transport: { mode: 'car' }, expenses: exp }), {}).map(l => l.amount).sort(), [0, 30000, 9000].sort());   // 자차 유류비 줄은 영수증 없어도 들어감, 영수증 없는 통행료는 빠짐
  assert.deepEqual(settleLines(R.parseReport({ ...base, transport: { mode: 'car' }, expenses: [{ item: 'meal', amount: 9000, memo: '10/20 1인 중식' }] }), {}), []);   // 자차라도 식대는 영수증 필요
  assert.deepEqual(settleLines(R.parseReport({ ...base, expenses: exp }), {}).map(l => l.amount), [9000, 0]);   // 교통편 모름도 자차 아님
  assert.deepEqual(settleLines(R.parseReport({ ...base, transport: { mode: 'car' }, expenses: [{ item: 'domestic_transport', amount: 75814, memo: '출장 유류비 및 통행료 (왕복)' }] }), {}), []);   // 예전 초안 줄(통행료 포함)은 영수증 없이 안 들어감
});

test('지출 품의 parsePui — 예산과목 코드·적요 필수, 0 유효, 전부 0원은 막음, 제목 기본 = 적요', () => {
  const base = { memo: '11월 사무용품', purpose: '사무용품 구매', file: '/tmp/invoice.pdf', lines: [{ code: '8120004', label: '여비교통비(판)_식대', amount: '45,000', memo: '회의 식대' }, { code: '8120002', amount: 0, memo: '0원 줄' }] };
  const p = R.parsePui(base);
  assert.equal(p.title, '11월 사무용품');
  assert.deepEqual(p.lines.map(l => [l.code, l.label, l.amount]), [['8120004', '여비교통비(판)_식대', 45000], ['8120002', '', 0]]);
  assert.deepEqual(R.parsePui({ ...base, lines: [{ label: '지급수수료', amount: 30000, memo: 'x' }] }).lines.map(l => [l.code, l.label]), [['', '지급수수료']]);   // 코드 몰라도 이름이면 됨 (코드도움에서 이름으로 찾음)
  assert.throws(() => R.parsePui({ ...base, lines: [{ amount: 1, memo: 'x' }] }), /예산과목을 골라/);
  assert.deepEqual(R.parsePui({ ...base, proofs: ['/tmp/fx.png'] }).proofs, ['/tmp/fx.png']);
  assert.deepEqual(R.parsePui({ ...base, consent: '/tmp/동의서.pdf', proofs: ['/tmp/fx.png'] }).proofs, ['/tmp/동의서.pdf', '/tmp/fx.png']);   // AI 도구 동의서는 넣었으면 첨부
  assert.deepEqual(R.parsePui({ ...base, ai_tool: true }).proofs, [], '동의서 없이도 올라감 (팀 단위 도구는 건너뛰기)');
  assert.deepEqual(R.parsePui({ ...base, file: undefined, files: ['/a/claude.pdf', '/a/codex.pdf'] }).files, ['/a/claude.pdf', '/a/codex.pdf'], '청구서 여러 개');
  assert.deepEqual(R.parsePui(base).files, ['/tmp/invoice.pdf'], '예전 반복 기록(file 하나)도 됨');
  // 지원 한도는 사용자가 넣은 금액(limit)까지만: Claude 29,161 + Codex 29,161, 한도 50,000 → 29,161 + 20,839
  const two = [{ code: '1', amount: 29161, memo: 'Claude Pro' }, { code: '1', amount: 29161, memo: 'Codex' }];
  assert.deepEqual(R.parsePui({ ...base, limit: 50000, lines: two }).lines.map(l => l.amount), [29161, 20839]);
  assert.deepEqual(R.parsePui({ ...base, ai_tool: true, lines: two }).lines.map(l => l.amount), [29161, 29161], '한도를 안 넣으면 앱이 깎지 않음');
  assert.deepEqual(R.parsePui({ ...base, limit: '', lines: two }).lines.map(l => l.amount), [29161, 29161]);
  assert.deepEqual(R.capTotal([{ amount: 60000 }, { amount: 0 }, { amount: 5000 }], 50000).map(l => l.amount), [50000, 0, 0]);
  assert.equal(R.parsePui({ ...base, title: '직접 쓴 제목' }).title, '직접 쓴 제목');
  assert.throws(() => R.parsePui({ ...base, memo: ' ' }), /품의 적요/);
  assert.throws(() => R.parsePui({ ...base, purpose: '' }), /품의목적/);
  assert.throws(() => R.parsePui({ ...base, lines: [{ code: '식대', amount: 1, memo: 'x' }] }), /예산과목 코드/);
  assert.throws(() => R.parsePui({ ...base, lines: [{ code: '8120004', amount: 1, memo: '' }] }), /적요/);
  assert.throws(() => R.parsePui({ ...base, lines: [{ code: '8120004', amount: 0, memo: 'x' }] }), /모두 0원/);
  assert.throws(() => R.parsePui({ ...base, lines: [] }), /한 줄 이상/);
  assert.throws(() => R.parsePui({ ...base, lines: [{ code: '8120004', amount: '', memo: 'x' }] }), /품의금액을 넣어/);
  assert.throws(() => R.parsePui({ ...base, file: '' }), /청구서 및 견적서 파일을 올려/);   // 청구서 및 견적서 첨부 필수
  assert.throws(() => R.parsePui({ ...base, file: '/tmp/a.heic' }), /PDF·이미지/);
});

test('지출 품의 제목 puiTitle — [품의서] YY년 M월 … 요청의 건 (청구서 날짜 기준)', () => {
  assert.equal(R.puiTitle('AI 툴 결제', '2026-10-22'), '[품의서] 26년 10월 AI 툴 결제 요청의 건');
  assert.equal(R.puiTitle('[품의서] 26년 10월 AI 툴 결제 요청의 건', '2026-10-22'), '[품의서] 26년 10월 AI 툴 결제 요청의 건', 'AI 가 틀까지 써도 한 번만');
  assert.equal(R.puiTitle('사무용품 구매의 건', new Date('2027-01-05T00:00:00')), '[품의서] 27년 1월 사무용품 구매 요청의 건');
  assert.equal(R.puiTitle('', '2026-11-01'), '[품의서] 26년 11월 지출 요청의 건');
});

test('매달 알림 dueRepeat — 그날 지나면, 달마다 한 번, 만든 달 제외, 꺼지면 안 함, 꺼져 있던 날 따라잡기', () => {
  const r = { id: 'a', on: true, day: 16, base: '2026-11', last: '2026-11' };
  const at = s => new Date(`${s}T10:00:00`);
  assert.equal(R.dueRepeat([r], at('2026-11-20')), null, '처음 올린 달은 안 함');
  assert.equal(R.dueRepeat([r], at('2026-12-15')), null, '그날 전');
  assert.equal(R.dueRepeat([r], at('2026-12-16')).ym, '2026-12');
  assert.equal(R.dueRepeat([{ ...r, last: '2026-12' }], at('2026-12-30')), null, '이번 달 이미 함');
  assert.equal(R.dueRepeat([{ ...r, on: false }], at('2026-12-20')), null, '끄면 안 함');
  assert.equal(R.dueRepeat([{ ...r, last: '2026-12' }], at('2027-01-18')).ym, '2027-01', '16일에 PC 꺼져 있었으면 켜진 날 따라잡음');
  assert.equal(R.dueRepeat([{ ...r, day: 31 }], at('2027-02-28')).ym, '2027-02', '31일 반복은 짧은 달엔 말일');
});

test('지출 결의 parseSettle — 개인카드(외상+과세), 공급가액=총액·부가세0, 0 유효, 필수칸·자금과목 (가이드 06)', () => {
  const base = { pui: { ym: '2026-10', day: '15', seq: '3' }, purpose: '10월 사무용품 구매', fund: '일반경비',
    expenses: [{ amount: 33000, memo: '10/2 사무용품', file: '/tmp/a.jpg' }] };
  const s = R.parseSettle(base);
  assert.deepEqual(s.pui, { ym: '2026-10', day: '15', seq: '3' });
  assert.equal(s.purpose, '10월 사무용품 구매'); assert.equal(s.fund, '일반경비');
  const l = s.lines[0];
  assert.equal(l.pay, 'personalCard'); assert.equal(l.label, '');   // 예산과목 비움 → settleTransfer 가 품의 과목으로
  assert.equal(l.amount, 33000); assert.equal(l.memo, '10/2 사무용품'); assert.equal(l.fund, '일반경비');
  assert.deepEqual(l.proofs, ['/tmp/a.jpg']); assert.match(l.planDate, /^\d{4}-\d{2}-\d{2}$/);   // 자금계획일 자동 (정기자금일)
  // 개인카드 = 공급가액 총액·부가세 0 (법인카드와 달리 /11 안 함)
  assert.equal(R.supplyAmount(33000, 'personalCard'), 33000); assert.equal(R.vatAmount(33000, 'personalCard'), 0);
  // 0원 줄 유효 (빈 칸만 미입력), 줄별 자금과목·자금계획일
  const z = R.parseSettle({ ...base, expenses: [{ amount: 0, memo: '0원 줄' }, { amount: 5000, memo: 'x', fund: '제조경비', planDate: '2026-10-20' }] });
  assert.deepEqual(z.lines.map(l => l.amount), [0, 5000]);
  assert.equal(z.lines[1].fund, '제조경비'); assert.equal(z.lines[1].planDate, '2026-10-20');
  // 검증
  assert.throws(() => R.parseSettle({ ...base, pui: {} }), /품의/);
  assert.throws(() => R.parseSettle({ ...base, purpose: '  ' }), /집행용도/);
  assert.throws(() => R.parseSettle({ ...base, expenses: [{ amount: 1000, memo: '' }] }), /세부내역/);
  assert.throws(() => R.parseSettle({ ...base, fund: '교통비' }), /자금과목/);
  assert.throws(() => R.parseSettle({ ...base, expenses: [{ amount: 1000, memo: 'm', fund: '교통비' }] }), /자금과목/);
  assert.throws(() => R.parseSettle({ ...base, expenses: [] }), /한 줄 이상/);
  assert.throws(() => R.parseSettle({ ...base, expenses: [{ amount: 0, memo: 'a' }, { amount: 0, memo: 'b' }] }), /0원/);   // 전부 0원
});

test('그룹웨어 신청 품의 들여오기: 품의 연결(gwApply)이 남아야 보고서 정산이 됨', () => {
  const row = { key: '2026-11|17|3', ym: '2026-11', day: 17, seq: 3 };
  const opt = { id: 't1', reason: '현대제철 4족로봇 보행환경 테스트', pday: '2026-11-17', now: 'N' };
  // 처음 들여옴, 본문 못 읽음 → 품의일로 기간
  const a = R.adoptRecord({}, row, null, opt);
  assert.deepEqual(a.gwApply, { key: '2026-11|17|3', ym: '2026-11', day: '17', seq: '3' });   // runReport 가 보는 ym·seq
  assert.deepEqual([a.apply.start, a.apply.end, a.created, a.status], ['2026-11-17', '2026-11-17', 'N', '그룹웨어']);
  // 다시 들여옴: 전 기록(보고서 초안·결의번호)과 전에 읽은 본문은 그대로, 새로 읽은 칸만 바뀜
  const old = { ...a, created: 'old', report: { x: 1 }, resolutionNo: 'R1', apply: { ...a.apply, destination: '당진' } };
  const b = R.adoptRecord(old, row, { start: '2026-11-18', end: '2026-11-19', destination: '' }, opt);
  assert.deepEqual([b.created, b.report, b.resolutionNo, b.apply.destination, b.apply.start], ['old', { x: 1 }, 'R1', '당진', '2026-11-18']);
  assert.ok(b.gwApply && b.gwApply.seq === '3');
});

test('연구과제 출장 품의(줄이 다 선급과제비(연구활동비)): 교통·식대 영수증도 그 줄들로 들어감 (경영지원부 2026-11-20)', () => {
  const P = R.PROJECT_ITEM;
  const budgets = [{ 예산과목: P, 예산과목비고: '출장 대중교통비 (왕복)', 품의금액: '64,400' }, { 예산과목: P, 예산과목비고: '출장 식대 (점심 1회)', 품의금액: '15,000' }];
  const L = (label, amount, memo) => ({ label: `여비교통비(판)_${label}`, pay: 'personal', amount, supply: amount, memo, proofs: ['x.png'] });
  const { plan, left } = R.planPayees(budgets, [L('국내교통비', 40000, 'KTX'), L('식대', 12000, '11/20 1인 중식')]);
  assert.equal(left.length, 0, '못 넣은 영수증이 없어야 함');
  assert.equal(plan.reduce((a, pb) => a + pb.lines.reduce((x, l) => x + l.amount, 0), 0), 52000);
  // 줄마다 비고(교통·숙박·식대)에 맞는 영수증이 들어가야 함 — 앞 줄부터 채우면 숙박 영수증이 교통 줄·숙박 줄로 쪼개졌음 (2026-11-22)
  const b3 = [{ 예산과목: P, 예산과목비고: '출장 대중교통비 (왕복)', 품의금액: '94,814' }, { 예산과목: P, 예산과목비고: '출장 숙박비 (2박 × 70,000원)', 품의금액: '140,000' }, { 예산과목: P, 예산과목비고: '출장 식대 (아침 2회, 점심 3회, 저녁 2회)', 품의금액: '91,000' }];
  const D = (label, amount, memo, date) => ({ ...L(label, amount, memo), date });
  const r3 = R.planPayees(b3, [D('국내교통비', 45000, '10/19 KTX', '2026-10-19'), D('식대', 15000, '10/19 1인 중식', '2026-10-19'), D('국내숙박비', 70000, '10/19 숙박', '2026-10-19'),
    D('식대', 15000, '10/20 1인 석식', '2026-10-20'), D('국내숙박비', 70000, '10/20 숙박', '2026-10-20'), D('국내교통비', 45000, '10/21 KTX', '2026-10-21')]);
  assert.deepEqual(r3.plan.map(pb => pb.lines.map(l => l.memo)), [['10/19 KTX', '10/21 KTX'], ['10/19 숙박', '10/20 숙박'], ['10/19 1인 중식', '10/20 1인 석식']]);
  assert.ok(r3.plan.every(pb => pb.lines.every(l => !l.split)), '영수증이 줄 사이로 쪼개지면 안 됨');
  // 숙박이 숙박 줄을 넘으면 남는 줄로 (예산과목이 같아 결의 가능)
  const r4 = R.planPayees(b3, [D('국내숙박비', 150000, '10/19 숙박 (2박)', '2026-10-19')]);
  assert.deepEqual(r4.plan.map(pb => pb.lines.reduce((x, l) => x + l.amount, 0)), [10000, 140000, 0]);
  // 품의가 선급과제비 한 줄(교통·식대·숙박 합친 금액)뿐이면 영수증이 다 그 줄로, 넘는 금액만 cut
  const one = [{ 예산과목: P, 예산과목비고: '출장 경비 (교통·숙박·식대)', 품의금액: '250,000' }];
  const lines5 = [D('국내교통비', 45000, '10/19 KTX', '2026-10-19'), D('식대', 15000, '10/19 1인 중식', '2026-10-19'), D('국내숙박비', 70000, '10/19 숙박', '2026-10-19'), D('국내교통비', 45000, '10/20 KTX', '2026-10-20')];
  const r5 = R.planPayees(one, lines5);
  assert.equal(r5.left.length, 0); assert.deepEqual(r5.plan[0].lines.map(l => [l.memo, l.amount, l.cut]), [['10/19 KTX', 45000, 0], ['10/19 1인 중식', 15000, 0], ['10/19 숙박', 70000, 0], ['10/20 KTX', 45000, 0]]);
  const r6 = R.planPayees([{ ...one[0], 품의금액: '150,000' }], lines5);   // 175,000 > 150,000 → 마지막 KTX 가 20,000 만
  assert.deepEqual(r6.plan[0].lines.map(l => [l.amount, l.cut]), [[45000, 0], [15000, 0], [70000, 0], [20000, 25000]]);
});

test('버그 탐색 2026-11-22: 한 줄 메모 날짜·시각·동행자·사유', () => {
  const Q = require('../src/engine/quick');
  const T = (y, m, d) => new Date(y, m - 1, d), D = (s, t) => { const r = Q.parseDates(s, t); return `${r.start}~${r.end}`; };
  assert.equal(D('12/31~2 부산 공장 설치', T(2026, 12, 28)), '2026-12-31~2027-01-02', '월 없는 끝 날이 앞서면 다음 달 (전엔 12/2~12/31 로 뒤집힘)');
  assert.equal(D('12월 31일~2일', T(2026, 12, 28)), '2026-12-31~2027-01-02');
  assert.equal(D('10/20~10/18', T(2026, 10, 1)), '2026-10-18~2026-10-20', '월을 쓴 거꾸로 범위는 그대로 뒤집음');
  assert.equal(D('이번주 화요일 출발 다음주 수요일 복귀', T(2026, 12, 28)), '2026-12-29~2027-01-06');
  assert.equal(D('내일 출발 다음주 월요일 복귀 대전', T(2026, 12, 28)), '2026-12-29~2027-01-04');
  assert.equal(D('30일 출발 2일 복귀 대전 공장', T(2026, 12, 28)), '2026-12-30~2027-01-02');
  assert.deepEqual(Q.parseTimes('내일 판교 회의 06:00 출발 21:00 복귀'), { startTime: '06:00', endTime: '21:00' }, "'06:00' 은 오후 아님");
  assert.deepEqual(['박지성 과장님이랑 같이 판교 회의', '이영희 님과 같이', '김철수·이영희와 같이'].map(Q.parseCompanions), [['박지성'], ['이영희'], ['김철수', '이영희']]);
  const P = [{ name: '레인보우로보틱스 판교 AI 사무소', to: 'x', aliases: ['판교'] }], A = m => Q.quickApply(m, { today: T(2026, 11, 22), places: P }).data;
  assert.equal(A('내일 판교 Gain 튜닝').reason, 'Gain 튜닝', "출장지 이름의 'AI' 가 Gain 안에서 지워졌음");
  assert.equal(A('판교 AI 모델 학습 검증').reason, 'AI 모델 학습 검증');
  assert.equal(A('내일 판교 고객 미팅 안건').reason, '고객 미팅 안건');
  assert.equal(A('내일 판교 회의 저녁 늦게 복귀').reason, '회의');
  assert.equal(Q.parseMode('모레 현대자동차 남양연구소 시험').mode, '');
  assert.deepEqual(Q.parseMode('법인차 스포티지 4241'), { mode: 'corporate', corporate_car: '스포티지(4241)', matched: [] });
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/ui/components/options.jsx'), 'utf8');
  const shown = [...src.match(/CORPORATE_CARS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(shown, R.CORPORATE_CARS);   // 화면에서 고를 수 있는 차 = 양식에 있는 차 (없는 차를 고르면 본문에서 못 찾아 멈춤)
});

test('버그 탐색 2026-11-22: 규칙 (조사·출장일·품의 제목·알림·식대 한도·해외 영수증)', () => {
  assert.equal(R.ro('Meeting'), 'Meeting으로');
  assert.deepEqual(['10.19~20', '12월 30일 ~ 2일', '10/19 09:00~18:00'].map(s => { const r = R.parseTripPeriod(s, '2026-12-20'); return [r.end, r.end_time]; }),
    [['2026-10-20', ''], ['2027-01-02', ''], ['2026-10-19', '18:00']]);
  assert.equal(R.puiTitle('서버 증설 요청', '2026-10-05'), '[품의서] 26년 10월 서버 증설 요청의 건');
  assert.equal(R.puiTitle('10월 AI 툴 결제', '2026-10-05'), '[품의서] 26년 10월 AI 툴 결제 요청의 건');
  assert.equal(R.dueRepeat([{ on: true, day: 25, base: '2026-10', last: '2026-10', done: '2026-11' }], new Date(2026, 10, 25)), null, '이번 달에 이미 올렸으면 알림 없음');
  const rates = { breakfast: 8000, lunch: 15000, dinner: 15000 };
  assert.equal(R.capMealRows([{ item: 'meal', amount: 106000, memo: '출장 식대 (아침 2회, 점심 3회, 저녁 3회)' }], rates)[0].amount, 106000, '끼니 횟수만큼 한도');
  assert.equal(R.capMealRows([{ item: 'meal', amount: 9000, meal: '조식' }], { ...rates, breakfast: 0 })[0].amount, 0, '한도 0 도 한도');
  const air = [{ 예산과목: '여비교통비(판)_항공권', 예산과목비고: '12/01~12/05 김 1인 해외출장 항공 비용', 품의금액: '1,500,000' }];
  assert.equal(R.planPayees(air, [{ label: '여비교통비(판)_항공권', amount: 1400000, date: '2026-11-10', pay: 'personal', memo: '항공', proofs: ['a'] }]).plan[0].lines[0].amount, 1400000, '출장 전에 산 항공권도 정산');
});

test('버그 탐색 2026-11-22: 그리드 글 칸 100자, 띄어쓰기만 다른 같은 적요', () => {
  assert.equal(R.budgetMemo(`[x] ${'가'.repeat(120)}의 건`).length, 100, '그룹웨어 글 칸은 100자 — 넘으면 저장 확인이 늘 실패');
  const b = [{ 예산과목: '여비교통비(판)_국내교통비', 예산과목비고: '', 품의금액: '100,000' }];
  const L = memo => ({ label: '여비교통비(판)_국내교통비', pay: 'personal', amount: 12000, memo, proofs: ['x.png'] });
  const memos = R.planPayees(b, [L('10/20 택시'), L('10/20  택시')]).plan[0].lines.map(l => l.memo);
  assert.notEqual(memos[0].replace(/\s/g, ''), memos[1].replace(/\s/g, ''), '줄 찾기가 공백을 무시하니 (2) 를 붙여 구분');
});

test('버그 탐색 2026-11-22: 매달 알림 — 말일에 PC 꺼져 있으면 다음 달 초에 따라잡음', () => {
  const r = { on: true, day: 31, base: '2026-12', last: '2026-12', done: '2026-12' };
  assert.equal(R.dueRepeat([r], new Date(2027, 1, 1)).ym, '2027-01', '1월 31일 알림을 2/1 에');
  assert.equal(R.dueRepeat([{ ...r, last: '2027-01' }], new Date(2027, 1, 1)), null, '보냈으면 다시 안 함');
  assert.equal(R.dueRepeat([{ ...r, last: '2027-01' }], new Date(2027, 1, 28)).ym, '2027-02', '2월 알림은 그대로');
});

test('버그 탐색 2026-11-22: 고친 파서가 넘치지 않게 (회귀)', () => {
  const Q = require('../src/engine/quick');
  const D = s => { const r = Q.parseDates(s, new Date(2026, 10, 18)); return `${r.start}~${r.end}`; };
  assert.equal(D('오늘 결재 11/25 출발 11/26 복귀 판교'), '2026-11-25~2026-11-26', "사이에 날짜가 있으면 '오늘'은 시작이 아님");
  assert.equal(D('20일 출발 3일 일정'), '2026-11-20~2026-11-20', "'3일 일정' 은 복귀 날이 아님");
  assert.equal(D('27일 출발, 1일 2회 미팅'), '2026-11-27~2026-11-27');
  assert.equal(R.parseTripPeriod('10월 19일 - 1박 2일', '2026-10-10').end, '2026-10-19', "'1박' 의 1 은 날짜 아님");
  const b = [{ 예산과목: '여비교통비(판)_국내숙박비', 예산과목비고: '10/30~2 숙박', 품의금액: '300,000' }, { 예산과목: '여비교통비(판)_국내숙박비', 예산과목비고: '11/15 숙박', 품의금액: '70,000' }];
  assert.deepEqual(R.planPayees(b, [{ label: '여비교통비(판)_국내숙박비', amount: 70000, date: '2026-11-15', pay: 'personal', memo: '숙박', proofs: ['a'] }]).plan.map(p => p.lines.length), [0, 1], "'10/30~2' 는 11/2 까지");
});

test('버그 탐색 2026-11-22: 채주 계획 — 날짜 안 맞는 영수증은 알림, 한도 초과와 구별, 비고 숫자는 날짜 아님', () => {
  const B = (s, l, a = '100,000') => ({ 예산과목: `여비교통비(판)_${l}`, 예산과목비고: s, 품의금액: a });
  const L = (d, a, l) => ({ label: `여비교통비(판)_${l}`, amount: a, date: d, pay: 'personal', memo: d, proofs: [`p${d}${a}`] });
  const amounts = r => r.plan.map(p => p.lines.map(l => l.amount));
  const early = R.planPayees([B('10/19 ~ 20 숙박 예정', '국내숙박비')], [L('2026-10-10', 70000, '국내숙박비')]).plan[0];
  assert.equal(early.missed.length, 1, '미리 결제한 숙박 영수증은 말없이 빠지지 않고 알림');
  assert.equal(R.planPayees([B('출장 식대', '식대', '50,000')], [L('2026-10-19', 30000, '식대'), L('2026-10-20', 30000, '식대'), L('2026-10-21', 30000, '식대')]).plan[0].missed.length, 0, '한도 초과는 날짜 문제가 아님');
  assert.deepEqual(amounts(R.planPayees([B('10/22 - 2매 KTX', '국내교통비'), B('10/24 - KTX 복귀', '국내교통비')], [L('2026-10-24', 50000, '국내교통비')])), [[], [50000]], "'2매' 는 끝 날 아님");
  assert.deepEqual(amounts(R.planPayees([B('10/19 숙박 1박', '국내숙박비'), B('10/20 숙박 1박', '국내숙박비')], [L('2026-10-19', 60000, '국내숙박비'), L('2026-10-20', 70000, '국내숙박비')])), [[60000], [70000]], '그 날 시작하는 줄 먼저');
  assert.deepEqual(amounts(R.planPayees([B('10/22 - 2인 중식', '식대', '30,000'), B('10/23 - 1인 석식', '식대', '15,000')], [L('2026-10-22', 20000, '식대'), L('2026-10-23', 15000, '식대')])), [[20000], [15000]]);
});

test('API 기록: 토큰·비밀번호 값은 지우고 주소별로 셈', () => {
  const { scrub, summarize } = require('../src/engine/apirec');
  assert.equal(scrub('{"empCd":"123","oAuthToken":"abc","userPwd":"p\\"w","signKey":"k"}'), '{"empCd":"123","oAuthToken":"***","userPwd":"***","signKey":"***"}');
  assert.equal(summarize([{ url: '/a', menu: 'M1' }, { url: '/a', menu: 'M1' }, { url: '/b' }]), '/a [M1] ×2\n/b ×1');
  assert.equal(summarize([{ method: 'POST', url: '/a', res: '{"resultCode":0}' }, { method: 'POST', url: '/a', res: '{"resultCode":"BUDGET_OVER"}' }, { method: 'GET', url: '/c', status: 500 }]), '/a ×2 (실패 1)\nGET /c ×1 (실패 1)');
});

test('접대비(카드) 줄: 코드 8130002, 법인카드 부가세 불공제', () => {
  const a = R.parseApply({ reason: '고객 미팅', destination: '판교', dates: { start: '2026-12-03', end: '2026-12-03' }, transport: { mode: 'corporate' }, purpose: 'p',
    expenses: [{ item: 'entertainment', amount: '200,000' }] });
  assert.deepEqual([a.expenses[0].code, a.expenses[0].amount, a.expenses[0].memo], ['8130002', 200000, '출장 접대비(카드)']);
  assert.equal(R.noVatOf({ item: 'entertainment', memo: '거래처 식사' }), true);
});

test('접대비 한도 20만원 (빈 칸 아님, 0원 허용)', () => {
  const base = { reason: 'x', destination: 'y', dates: { start: '2026-12-03', end: '2026-12-03' }, transport: { mode: 'corporate' }, purpose: 'p' };
  assert.equal(R.parseApply({ ...base, expenses: [{ item: 'entertainment', amount: 200000 }] }).expenses[0].amount, 200000);
  assert.equal(R.parseApply({ ...base, expenses: [{ item: 'entertainment', amount: 0 }] }).expenses[0].amount, 0);
  assert.throws(() => R.parseApply({ ...base, expenses: [{ item: 'entertainment', amount: 200001 }] }), /최대 200,000원/);
  assert.throws(() => R.parseApply({ ...base, expenses: [{ item: 'entertainment', amount: 150000 }, { item: 'entertainment', amount: 60000 }] }), /최대/);
});

test('결재 검토 탭: 배포본은 회계팀만, 개발 실행은 모두', () => {
  const doc = id => ({ docId: id, title: `문서 ${id}`, dept: '시험팀', user: '홍길동' }), rows = [doc('1'), doc('2'), doc('3')];
  assert.equal(R.pendingNotice(null, { team: true, rows }), null, '처음 읽은 목록은 알리지 않음');
  assert.equal(R.pendingNotice(new Set(['1']), { team: false, rows }), null, '회계팀이 아니면 알리지 않음');
  assert.equal(R.pendingNotice(new Set(['1', '2', '3', '4']), { team: true, rows }), null);
  assert.deepEqual(R.pendingNotice(new Set(['1', '2']), { team: true, rows }), { docId: '3', title: '📥 새 결재 요청이 왔어요', body: '문서 3\n시험팀 · 홍길동' });
  assert.deepEqual(R.pendingNotice(new Set(), { team: true, rows }), { docId: '', title: '📥 새 결재 요청이 3건 왔어요', body: '문서 1 외 2건\n시험팀 · 홍길동' });
  assert.equal(R.canReview('회계팀'), true);
  assert.equal(R.canReview(' 회계 팀 '), true);
  for (const d of ['개발 2팀', '회계팀지원', '', null, undefined]) assert.equal(R.canReview(d), false, String(d));
  assert.equal(R.canReview('개발 2팀', true), true);
});

const RV = require('../src/engine/review');
const RATES = { breakfast: 8000, lunch: 15000, dinner: 15000 };
/** 그룹웨어 결의서 본문 글(표의 칸마다 한 줄) 흉내 */
const body = (total, rows) => ['금액', `일금 ( ￦ ${total.toLocaleString('en')} )`, '집행총금액', `일금 ( ￦ ${total.toLocaleString('en')} )`, 'No', '거래처명', '(사업자번호)', '은행', '계좌번호', '(카드번호)', '예금주', '총금액',
  ...rows.flatMap(([cells, memo], i) => [`70-1-${i + 1}`, ...cells, '비고', memo || '']), '합계', total.toLocaleString('en')].join('\n');
const ev = (id, amount, o = {}) => ({ id, name: `증빙${id}.jpg`, where: '결의서', kind: '카드매출전표', vendor: '가게', bizno: '', date: '2026-12-10', time: '', place: '', items: '', supply: null, currency: 'KRW', amount, ...o });

test('결재 검토 계산: 결의서 채주내역 표에서 청구 줄을 읽음 (계좌번호·카드번호는 금액이 아님)', () => {
  const t = body(261964, [[['동우종합상사 (306-27-66339)', '(9500-6100-0642-4305)', '61,600'], 'AS 소모품'], [['서일상사 (305-22-55101)', 'KB국민', '46840104050642', '신동욱(서일상사)', '4,000']], [['홍길동(임직원)', '0'], '0원 줄']]);
  assert.deepEqual(RV.claimsOf(t), [{ no: '70-1-1', vendor: '동우종합상사', bizno: '306-27-66339', amount: 61600, memo: 'AS 소모품', budget: '' }, { no: '70-1-2', vendor: '서일상사', bizno: '305-22-55101', amount: 4000, memo: '', budget: '' }, { no: '70-1-3', vendor: '홍길동(임직원)', bizno: '', amount: 0, memo: '0원 줄', budget: '' }]);
  assert.equal(RV.claimsOf('금회집행액 1,000'), null, '표가 없으면 모름');
  assert.equal(RV.approvedOf([{ text: '품의서정보\n적요\n소모품\n품의금액\n300,000\n4. 예산정보\n품의금액\n57-1' }]), 300000);
  assert.equal(RV.approvedOf([{ text: '예산과목\n품의금액\n57-1' }]), null);
});

test('결재 검토 계산: 청구 줄 ↔ 증빙 (같음·공급가액·여러 장 합계·더 큰 결제·없음), 같은 거래의 다른 증빙은 한 번만', () => {
  const c = (amount, vendor = '홍길동(임직원)') => ({ no: `1-1-${amount}`, vendor, bizno: '', amount, memo: '' });
  // 159345: 공급가액으로 청구, 증빙은 부가세 포함. 세금계산서와 거래명세서가 같은 거래
  const m = RV.match([c(61600, '동우종합상사'), c(196364, '대화톱공구'), c(4000, '서일상사')], [ev(1, 216000, { kind: '거래명세서', vendor: '대화톱공구' }), ev(2, 67760, { vendor: '동우종합상사' }), ev(3, 4400, { vendor: '서일상사' }), ev(4, 216000, { kind: '세금계산서', supply: 196364, vendor: '대화톱공구' })]);
  assert.deepEqual(m.claims.map(x => [x.how, x.ev]), [['vat', [2]], ['vat', [1]], ['vat', [3]]]); assert.deepEqual(m.unused, [4]);
  const s = RV.match([c(23180), c(54715), c(50000, '가게'), c(9000)], [ev(1, 8380), ev(2, 14800), ev(3, 54715, { kind: '길찾기 캡처' }), ev(4, 110000), ev(5, null), ev(6, 22, { currency: 'USD' })]);
  assert.deepEqual(s.claims.map(x => [x.how, x.ev]), [['sum', [1, 2]], ['same', [3]], ['over', [4]], ['none', []]]);
  assert.deepEqual([27102, 27000].map(n => RV.match([c(n)], [ev(1, 29812, { vendor: 'ANTHROPIC' }), ev(2, 22, { currency: 'USD' })]).claims[0].how), ['vat', 'over'], '남은 줄 하나·원화 증빙 하나면 결제액이 더 큰 것');
  assert.equal(RV.match([c(0)], [ev(1, 0)]).claims[0].how, 'zero', '0원 줄은 증빙 없이도 맞음');
  assert.deepEqual(['over', [1, 2, 3]], (x => [x.how, x.ev])(RV.match([c(160000)], [ev(1, 115840), ev(2, 23400), ev(3, 22120)]).claims[0]), '남은 줄 하나·여러 장 합이 더 크면 청구액만큼만 청구');
  assert.equal(RV.match([c(160000)], [ev(1, 115840), ev(2, 23400)]).claims[0].how, 'none', '합이 모자라면 증빙 없음');
  // 159413: 5만원 청구에 $110 인보이스. 환율을 알면 더 큰 결제, 모르면 맞는 증빙 없음
  const usd = rate => RV.match([c(50000, 'OpenAI')], [ev(1, 110, { currency: 'USD', vendor: 'OpenAI OpCo, LLC' })], rate).claims[0].how;
  assert.deepEqual([usd(1400), usd(null), usd(400)], ['over', 'none', 'none']);
  // 159383: 하루 식대에 하이패스가, 통행료에 식당 영수증이 섞이지 않게. 적요 날짜의 증빙만
  const t = (amount, memo) => ({ ...c(amount), memo }), day = (id, amount, date, o) => ev(id, amount, { date, ...o });
  const k = RV.match([t(13500, '왕복 통행료'), t(17980, '12/15 식대 (조식, 중식, 석식)')], [day(1, 7000, '2026-12-14', { kind: '하이패스', vendor: '한국도로공사' }), day(2, 6500, '2026-12-18', { kind: '하이패스' }), day(3, 6500, '2026-12-15'), day(4, 7000, '2026-12-16'), day(5, 3100, '2026-12-15'), day(6, 8380, '2026-12-15'), day(7, 8380, '2026-12-14')]);
  assert.deepEqual(k.claims.map(x => x.ev), [[1, 2], [3, 5, 6]]);
  // 159411: 공급가액 줄 하나 ↔ 부가세 포함 영수증 여러 장
  assert.deepEqual(RV.match([c(116363)], [ev(1, 69000), ev(2, 59000), ev(3, 12600)]).claims[0], { ...c(116363), how: 'sum', ev: [1, 2] });
});

test('결재 검토 계산: 채주 적요의 식대 끼니·인원 → 한도 (설정이 비면 안 봄)', () => {
  assert.deepEqual(RV.mealOf('1215식대(중, 석식)', RATES), { kinds: ['중식', '석식'], people: 1, limit: 30000 });
  assert.deepEqual(RV.mealOf('12/15 중식·석식 2건', RATES).kinds, ['중식', '석식']);
  assert.deepEqual(RV.mealOf('점심 식대 4인(조일웅, 정찬우, 이원무, 이재영)', RATES), { kinds: ['중식'], people: 4, limit: 60000 });
  assert.deepEqual([RV.mealOf('유류비(왕복)', RATES), RV.mealOf('출장 중 식대', RATES), RV.mealOf('중식', { lunch: '' })], [null, null, null]);
  assert.equal(RV.mealOf('조식', { breakfast: 0 }).limit, 0, '0 은 한도 0');
  assert.equal(RV.mealOf('점심/저녁 2人 식대', RATES).people, 2);
  // 끼니마다 한도까지로 깎아 청구: 조식 2,500+2,500 · 중식 8,380 · 석식 11,000+12,500→15,000 = 28,380
  const day = (id, amount, time, kind = '카드앱 캡처') => ev(id, amount, { kind, date: '2026-12-18', time });
  const meals = [day(1, 2500, '08:49'), day(2, 2500, '08:50'), day(3, 8380, '11:29'), day(4, 11000, '18:04'), day(5, 12500, '18:30'), day(6, 4700, '19:00', '하이패스')];
  const line = (amount, memo) => ({ no: '82-8-1', vendor: '김철수(임직원)', bizno: '', amount, memo });
  const cap = RV.match([line(28380, '12/18 식대 (조식, 중식, 석식 / 3식)')], meals, null, RATES).claims[0];
  assert.deepEqual([cap.how, cap.ev], ['cap', [1, 2, 3, 4, 5]], '하이패스는 빼고 그날 영수증');
  assert.equal(RV.match([line(30000, '12/18 식대 (조식, 중식, 석식)')], meals, null, RATES).claims[0].how, 'none', '깎은 합과 다르면 아님');
  // 적요가 비어도 예산 과목이 식대면, 여러 날 영수증을 날짜·끼니마다 한도로 (조식 8,600→8,000 · 석식 15,800→15,000)
  const trip = [ev(1, 9000, { date: '2026-12-14', time: '12:30', use: '식대' }), ev(2, 15800, { date: '2026-12-15', time: '19:00', use: '식대' }), ev(3, 8600, { date: '2026-12-15', time: '08:00', use: '식대' }), ev(4, 7400, { date: '2026-12-16', time: '08:10', use: '식대' }), ev(5, 205600, { date: '2026-12-14', use: '숙박' })];   // 파일 이름 말고 영수증 내용(날짜·시각·업종)으로
  const food = RV.match([{ ...line(39400, ''), budget: '여비교통비(판) 여비교통비(판)_식대' }], trip, null, RATES).claims[0];
  assert.deepEqual([food.how, food.ev], ['cap', [1, 2, 3, 4]], '숙박 영수증은 빼고');
  assert.notEqual(RV.match([{ ...line(39400, ''), budget: '여비교통비(판)_국내교통비' }], trip, null, RATES).claims[0].how, 'cap', '식대 과목이 아니면 한도로 안 깎음');
  // 유류비+통행료를 국내교통비 두 줄로 나눠 청구 (79,590 + 100,000 = 유류 71,995×2 + 통행료 35,600). 식대 영수증은 안 씀
  const road = [ev(1, 20000, { kind: '하이패스', name: '하이패스.png' }), ev(2, 15600, { kind: '하이패스', name: '하이패스.png' }), ev(3, 143990, { kind: '길찾기 캡처', name: '유류비(2회).png' }), ev(4, 100000, { use: '식대' })];
  const two = RV.match([{ ...line(79590, ''), budget: '_국내교통비' }, { ...line(100000, ''), no: '82-8-2', budget: '_국내교통비' }], road, null, RATES).claims;
  assert.deepEqual(two.map(c => [c.how, c.ev]), [['split', [1, 2, 3]], ['split', [1, 2, 3]]], '중식 100,000 영수증은 교통비 줄에 안 씀');
  // 임직원 개인 지출 15,000원 ↔ 그날 18,000원 영수증 (휴게소 5,300·6,500 은 작아서 안 씀)
  const out = RV.match([line(15000, '261215 출장')], [ev(1, 5300, { date: '2026-12-15' }), ev(2, 6500, { date: '2026-12-15' }), ev(3, 18000, { date: '2026-12-15' })]).claims[0];
  assert.deepEqual([out.how, out.ev], ['over', [3]]);
});

test('결재 검토 계산: AI 에 주는 계산 결과 글', () => {
  const it = { text: body(23180, [[['홍길동(임직원)', '23,180'], '1215식대(중, 석식)']]), refs: [{ text: '품의금액\n30,000' }] };
  const d = { date: '2026-12-15' }, f = RV.factsOf(it, [ev(1, 8380, d), ev(2, 14800, d), ev(3, 8380, { kind: '카드앱 캡처' }), ev(4, null), ev(5, 22, { currency: 'USD' })], { rates: { ...RATES, dinner: 5000 }, usd: 1400 });
  assert.equal(f.amount, 23180); assert.equal(f.approved, 30000);
  assert.match(f.text, /결의 금액 23,180원 · 참조 품의 금액 30,000원 \(품의 안\)/);
  assert.match(f.text, /청구 70-1-1 홍길동\(임직원\) · 1215식대\(중, 석식\) · 23,180원 → 증빙 여러 장의 합계: 증빙 1\(카드매출전표 8,380원\) \+ 증빙 2\(카드매출전표 14,800원\) · 식대 중식·석식 1명 한도 20,000원, 3,180원 넘음/);
  assert.match(f.text, /청구 줄에 안 쓴 증빙 3\(카드앱 캡처 8,380원\): 이미 쓴 증빙과 금액이 같아/);
  assert.match(f.text, /증빙 4\(카드매출전표 금액 못 읽음\): 금액을 못 읽었어요/); assert.match(f.text, /증빙 5\(카드매출전표 22 USD\): 외화, 환율 1,400원이면 약 30,800원/);
  assert.match(RV.factsOf({ text: '금회집행액 1,000', refs: [] }, [], {}).text, /결의 금액 본문에서 못 찾음[\s\S]*채주내역 표를 찾지 못했어요/);
});

test('결재 검토 판정: 판정은 AI 가 기준으로, 못 읽은 자료·결의 금액을 모르면 정상이 아님', () => {
  const facts = { amount: 30000, approved: null, claims: [{ no: '1', vendor: 'a', memo: '', amount: 30000, how: 'same', ev: [1], meal: null }] };
  const j = (o = {}) => ({ checks: [{ title: '예산과목', level: 'pass', detail: '맞음' }], evidence: [], summary: '문제 없음', request: [], confidence: 0.9, ...o });
  const ok = RV.finalize(j(), { evidence: [ev(1, 30000), ev(2, 30000)], facts });
  assert.equal(ok.verdict, 'pass'); assert.equal(ok.request, ''); assert.deepEqual(ok.evidence.map(e => e.used), [true, false]); assert.equal(ok.claims[0].howText, '금액 같음');
  const bad = RV.finalize(j({ checks: [{ title: '대리운전비', level: 'fail', detail: 'x' }], evidence: [{ id: 2, level: 'warn', note: '카드앱 캡처' }], request: ['영수증 주세요', '카드 1234-5678-9012-3456'] }), { evidence: [ev(1, 1), ev(2, 2)], facts });
  assert.equal(bad.verdict, 'critical'); assert.equal(bad.request, '1. 영수증 주세요\n2. 카드 1234-****-****-3456'); assert.ok(bad.checks.some(c => c.title === '증빙: 증빙2.jpg' && c.level === 'warn'));
  assert.equal(RV.finalize(j({ checks: [{ title: 'x', level: 'great' }] }), { facts }).verdict, 'warning', '모르는 값은 정상으로 안 봄');
  assert.equal(RV.finalize(j(), { facts, unread: [{ name: 'a.hwp', why: '읽을 수 없는 형식' }] }).verdict, 'warning');
  const none = RV.finalize(j(), { facts: { ...facts, amount: null } }); assert.equal(none.verdict, 'warning'); assert.match(none.summary, /결의 금액을 찾지 못했어요/);
  assert.equal(RV.finalize(j(), { facts: { ...facts, amount: 0 } }).verdict, 'pass', '0원은 정상 값');
  assert.throws(() => RV.finalize(j({ checks: [] }), { facts }), /검토 항목/);
});

test('결재 검토: 검토 기준·식대 한도가 바뀌면 예전 판정을 버림', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { Store } = require('../src/engine/store');
  const a = RV.basisOf('기준', { lunch: 15000 });
  assert.equal(a, RV.basisOf('기준', { lunch: 15000, fareMargin: 1 }), '검토와 상관없는 설정은 그대로');
  assert.notEqual(a, RV.basisOf('새 기준', { lunch: 15000 })); assert.notEqual(RV.basisOf('기준', { lunch: 0 }), RV.basisOf('기준', { lunch: '' }));
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ta-rv-')));
  s.saveReview('1', { basis: a, verdict: 'critical' });
  assert.equal(s.saveReview('1', { request: '' }).verdict, 'critical'); assert.equal(s.saveReview('1', { basis: a, error: 'x' }).verdict, 'critical');
  assert.deepEqual(s.saveReview('1', { basis: 'b', error: 'x' }), { basis: 'b', error: 'x' });
});

test('결재 검토: 카드번호·주민번호 가리기, 금액 찾기, 댓글 이름', () => {
  assert.equal(RV.mask('카드 1234-5678-9012-3456 / 900101-1234567'), '카드 1234-****-****-3456 / 900101-*******');
  assert.deepEqual([RV.hasNumber('합계 1,230,000원', 1230000), RV.hasNumber('합계 1,230,000원', 230000), RV.hasNumber('11,230,000', 1230000), RV.hasNumber('합계 0원', 0), RV.hasNumber('합계 10원', 0)], [true, false, false, true, false]);
  assert.match(RV.commentText({ empName: '김회계', deptName: '회계팀', createDate: '2026-12-10 10:00:00', contents: '|>@empseq="1",name="홍길동"@<| 영수증 주세요' }), /김회계: @홍길동 영수증 주세요/);
});

/** 가짜 AI: 읽기 질문엔 첨부마다 증빙을, 판정 질문엔 문서마다 판정을. 받은 질문 종류를 기록 */
function fakeAI(read, judge = () => [{ title: '확인', level: 'pass', detail: '' }]) {
  const asked = [];
  AI.completeWithFiles = async (_a, p, files) => {
    if (p.startsWith('아래 첨부마다')) { asked.push(`읽기 ${files.length}`); return JSON.stringify({ files: [...p.matchAll(/<첨부 번호="(\d+)">/g)].map(m => ({ file: Number(m[1]), evidence: read(files.find(f => f.label === `첨부 ${m[1]}`).data) })) }); }   // data = id + 파일 이름 (AI 에는 이름을 안 보냄)
    asked.push('판정');
    return JSON.stringify({ documents: p.split('<문서 번호="').slice(1).map((s, i) => ({ doc: i + 1, checks: judge(s), summary: '요약', request: [] })) });
  };
  return asked;
}
const item = (id, text, names = [`${id}.png`]) => ({ doc: { docId: id, docNo: id }, text, refs: [], comments: [], unread: [], files: names.map(n => ({ name: n, where: '결의서', mime: 'image/png', data: id + n })) });

test('결재 검토 묶음: 저장해 둔 읽기 결과는 첨부 내용이 같을 때만 다시 씀 (이름이 같아도 내용이 바뀌면 새로 읽음)', async () => {
  const real = AI.completeWithFiles;
  try {
    const asked = fakeAI(() => [{ kind: '카드매출전표', amount: 1000, currency: 'KRW' }]), saved = {};
    await RV.reviewBatch({}, [item('sv1', '본문')], { rules: '', rates: {}, saved });
    assert.deepEqual(asked.splice(0), ['읽기 1', '판정']); assert.equal(saved.sv1.files[0][0].amount, 1000);
    const kept = { sv2: { ...saved.sv1 } }, same = { ...item('sv1', '본문'), doc: { docId: 'sv2', docNo: 'sv2' } };
    await RV.reviewBatch({}, [same], { rules: '', rates: {}, saved: kept });
    assert.deepEqual(asked.splice(0), ['판정'], '같은 첨부는 저장본으로');
    const fixed = { ...same, files: [{ ...same.files[0], data: 'sv1sv1.png 고친 영수증' }] };
    await RV.reviewBatch({}, [fixed], { rules: '', rates: {}, saved: kept });
    assert.deepEqual(asked.splice(0), ['읽기 1', '판정'], '파일 이름이 같아도 내용이 바뀌면 다시 읽음');
  } finally { AI.completeWithFiles = real; }
});

test('결재 검토 대사: 종류는 파일 이름이 아니라 영수증 내용(use)으로', () => {
  const ev = [{ id: 12, name: '청주-안산_통행료 및 연료비_54,703.png', kind: '길찾기 캡처', amount: 54703, currency: 'KRW', vendor: '', place: '' }];
  assert.equal(RV.match([{ no: '57-4-1', vendor: '홍길동(임직원)', memo: '자차 이용 유류비', amount: 54703 }], ev).claims[0].how, 'same');
  assert.equal(RV.match([{ no: '1-1', vendor: '홍(임직원)', memo: '식대', amount: 54703 }], [{ ...ev[0], kind: '카드매출전표', use: '숙박' }]).claims[0].how, 'none', '숙박 영수증은 식대 줄에 안 씀');
  const park = { id: 5, name: '', kind: '카드매출전표', use: '기타', vendor: '가나병원 주차장', place: '', amount: 30000, currency: 'KRW' }, conv = { ...park, id: 6, vendor: '지에스25 안산', amount: 8600 };
  const tr = (amount, memo) => ({ no: '68-5-1', vendor: '정(임직원)', memo, amount, budget: '여비교통비_국내교통비' });
  assert.equal(RV.match([tr(30000, '출장 주차비')], [park]).claims[0].how, 'same', '주차장 영수증은 교통비 줄에');
  assert.equal(RV.match([tr(8600, '출장')], [conv]).claims[0].how, 'none', '업종 모를 편의점 결제는 교통비 줄에 안 씀');
});

test('결재 검토 대사: 딱 맞는 증빙이 없으면 1% 안 차이를 알림', () => {
  const ev = [36902, 35667, 7500, 1900, 8600].map((amount, i) => ({ id: i + 1, name: i < 2 ? '길찾기.png' : '하이패스.png', kind: i < 2 ? '길찾기 캡처' : '하이패스', amount, currency: 'KRW', vendor: '', place: '' }));
  const [c] = RV.match([{ no: '1-1', vendor: '홍길동', memo: '', amount: 90369, budget: '국내교통비' }], ev).claims;
  assert.deepEqual([c.how, c.diff], ['near', 200]);
  assert.equal(RV.match([{ no: '1-1', vendor: '홍길동', memo: '', amount: 30000, budget: '국내교통비' }], ev).claims[0].how, 'none', '1% 넘게 다르면 증빙 없음');
});

test('AI: OpenAI 로도 PDF 를 보냄 (추론 모델엔 temperature 없음)', async () => {
  const fetched = global.fetch; let body;
  global.fetch = async (u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) }; };
  try {
    await AI.completeWithFiles({ provider: 'openai', key: 'k', model: 'gpt-6.2-sol' }, 'Q', [{ mime: 'application/pdf', data: 'UERG', label: '첨부 1' }]);
    assert.deepEqual(body.messages[0].content.at(-1), { type: 'file', file: { filename: '첨부 1.pdf', file_data: 'data:application/pdf;base64,UERG' } });
    assert.equal(body.temperature, undefined);
  } finally { global.fetch = fetched; }
});

test('AI: Claude 는 문서마다 같은 앞부분을 캐시 블록으로 보냄', async () => {
  const fetched = global.fetch; let body;
  global.fetch = async (u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ content: [{ text: '{}' }] }) }; };
  try {
    await AI.completeWithFiles({ provider: 'anthropic', key: 'k' }, 'DOC', [], { head: 'RULES' });
    assert.deepEqual(body.messages[0].content, [{ type: 'text', text: 'RULES', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'DOC' }]);
  } finally { global.fetch = fetched; }
});

test('AI: 하루 한도 429 는 다시 보내지 않음', async () => {
  const fetched = global.fetch; let n = 0;
  global.fetch = async () => { n++; return { ok: false, status: 429, json: async () => ({ error: { message: 'Generate content requests per day limit exceeded on Free Tier.' } }) }; };
  try { await assert.rejects(AI.complete({ provider: 'gemini', key: 'k', paid: true }, 'Q'), /하루 무료 한도/); assert.equal(n, 1); } finally { global.fetch = fetched; }
});

test('결재 검토 계산: 기준에 이름이 나온 사람이 결재라인에 있는지는 앱이 찾음', () => {
  const rules = '- 결재라인에 박대표 대표님까지 포함되어 있어야 함', it = line => ({ text: '', refs: [], line });
  assert.match(RV.factsOf(it(['결재 김철수(팀원·선임연구원) 승인', '결재 박대표(CEO·대표이사) 대기']), [], { rules }).text, /박대표 → 이 문서 결재라인에 있음/);
  assert.doesNotMatch(RV.factsOf(it(['결재 김철수(팀원·선임연구원) 승인', '합의 홍길동(CFO·이사) 대기']), [], { rules }).text, /결재라인 확인/, '없다고는 앱이 단정하지 않음 (그 기준이 이 문서에 대는 것인지는 AI 가 판단)');
  assert.doesNotMatch(RV.factsOf(it([]), [], { rules }).text, /결재라인 확인/, '결재라인을 못 읽었으면 단정하지 않음');
});

test('결재 검토 묶음: 결재라인을 AI 에 넘김', async () => {
  const real = AI.completeWithFiles, prompts = [];
  try {
    fakeAI(() => []); const ask = AI.completeWithFiles; AI.completeWithFiles = (a, p, f) => { prompts.push(p); return ask(a, p, f); };
    const it = { ...item('ln1', '본문'), line: ['결재 김철수(팀원·대리) 승인', '결재 홍길동(CFO·이사) 대기'] };
    await RV.reviewBatch({}, [it, item('ln2', '본문')], { rules: '', rates: {} });   // 다른 시험과 첨부가 겹치면 읽은 값 캐시가 섞임
    const p = prompts.filter(p => p.includes('<결재라인>')).join('\n');
    assert.match(p, /<결재라인>\n1\. 결재 김철수\(팀원·대리\) 승인\n2\. 결재 홍길동\(CFO·이사\) 대기\n\(2명\. 마지막: 결재 홍길동\(CFO·이사\) 대기\)\n/);
    assert.match(p, /<결재라인>\n\(못 읽음\)\n/, '예전에 읽어 둔 문서는 결재라인 없음');
  } finally { AI.completeWithFiles = real; }
});

test('결재 검토 묶음: 길찾기 캡처는 연료비를 유류비 증빙으로, 편도 한 장이면 두 배', async () => {
  const real = AI.completeWithFiles;
  try {
    fakeAI(n => /길/.test(n) ? [{ kind: '길찾기 캡처', amount: n.includes('왕복') ? 6089 : n.includes('갈') ? 30752 : n.includes('올') ? 30725 : 6089, round_trip: n.includes('왕복'), currency: 'KRW' }] : [{ kind: '카드매출전표', amount: 54000, currency: 'KRW' }]);
    const [round, one, both] = await RV.reviewBatch({}, [item('a', body(60089, [[['홍(임직원)', '54,000']], [['홍(임직원)', '6,089']]]), ['a식대.jpg', 'a길 왕복.png']),
      item('b', body(66178, [[['홍(임직원)', '54,000']], [['홍(임직원)', '12,178']]]), ['b식대.jpg', 'b길.png']), item('c', body(61477, [[['홍(임직원)', '61,477']]]), ['c길 갈.png', 'c길 올.png'])], { rules: '', rates: {} });
    assert.deepEqual(round.review.claims.map(c => c.how), ['same', 'same']);
    assert.equal(one.review.evidence[1].amount, 12178); assert.deepEqual(one.review.claims.map(c => c.how), ['same', 'same'], '편도 캡처는 왕복으로');
    assert.deepEqual(both.review.claims.map(c => [c.how, c.ev]), [['sum', [1, 2]]], '갈 때·올 때 편도 두 장은 한 번씩');
  } finally { AI.completeWithFiles = real; }
});

test('결재 검토 묶음: 기준만 바뀌면 첨부는 다시 안 읽고 판정만, 요청 횟수·한도·못 여는 첨부', async () => {
  const real = AI.completeWithFiles, t = body(1000, [[['가게', '1,000']]]);
  try {
    let asked = fakeAI(() => [{ kind: '카드매출전표', amount: 1000, currency: 'KRW' }]);
    const items = ['a', 'b', 'c'].map(x => item(x, t));
    assert.deepEqual((await RV.reviewBatch({}, items, { rules: '기준', rates: {} })).map(r => [r.doc.docId, r.review.verdict]), [['a', 'pass'], ['b', 'pass'], ['c', 'pass']]);
    assert.deepEqual(asked, ['읽기 3', '판정', '판정', '판정'], '세 문서의 첨부는 한 번에 읽고, 판정은 문서마다 (묶으면 문서끼리 섞임)');
    asked = fakeAI(() => { throw new Error('다시 읽으면 안 됨'); }, () => [{ title: '새 기준', level: 'warn', detail: '' }]);
    assert.deepEqual((await RV.reviewBatch({}, items, { rules: '새 기준', rates: {} })).map(r => r.review.verdict), ['warning', 'warning', 'warning']);
    assert.deepEqual(asked, ['판정', '판정', '판정']);
    AI.completeWithFiles = async () => { throw new Error('AI 호출 실패 (429): quota'); };
    const over = await RV.reviewBatch({}, ['d', 'e'].map(x => item(x, t)), { rules: '', rates: {} });
    assert.ok(over.every(r => /429/.test(r.error.message)));
    asked = fakeAI(() => [{ kind: '카드매출전표', amount: 1000, currency: 'KRW' }]);
    const open = AI.completeWithFiles; AI.completeWithFiles = async (a, p, f) => { if (f.some(y => y.data.startsWith('x'))) throw new Error('AI 호출 실패 (400): no pages'); return open(a, p, f); };
    const bad = await RV.reviewBatch({}, ['f', 'x'].map(x => item(x, t)), { rules: '', rates: {} });
    assert.deepEqual(bad.map(r => [r.doc.docId, r.review.verdict]), [['f', 'pass'], ['x', 'warning']], '못 여는 첨부는 그 문서에만 영향');
    assert.match(bad[1].review.summary, /x\.png: AI 가 첨부를 열지 못했어요/);
  } finally { AI.completeWithFiles = real; }
  const fetched = global.fetch; let sent; global.fetch = async (_u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) }; };
  try { await AI.completeWithFiles({ provider: 'gemini', key: 'k' }, 'Q', [{ mime: 'image/png', data: 'x', label: '첨부 1' }, { mime: 'image/png', data: 'y' }]); } finally { global.fetch = fetched; }
  assert.deepEqual(sent.contents[0].parts.map(p => p.text || p.inline_data.data), ['첨부 1', 'x', 'y', 'Q'], '첨부 번호를 파일 바로 앞에');
  assert.equal(sent.generationConfig.temperature, 0, '같은 자료면 같은 답');
  global.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) });
  try { const t0 = Date.now(); await Promise.all([1, 2, 3].map(() => AI.complete({ provider: 'gemini', key: 'k', paid: true }, 'Q'))); assert.ok(Date.now() - t0 < 1000, '유료 키는 간격 없이'); } finally { global.fetch = fetched; }
});

test('공유한 검토 결과 정리: 회계팀 차례가 지나면 지움', () => {
  const ln = (n, s) => ({ user_name: n, doc_line_sts_nm: s });
  assert.equal(R.pastAccounting([ln('홍길동', '승인'), ln('회계팀(전자결재용)', '대기'), ln('박대표', '대기')]), false, '회계팀 차례 전');
  assert.equal(R.pastAccounting([ln('홍길동', '승인'), ln('회계팀(전자결재용)', '진행')]), false, '회계팀 차례');
  assert.equal(R.pastAccounting([ln('홍길동', '승인'), ln('회계팀(전자결재용)', '승인'), ln('박대표', '대기')]), true, '회계팀 승인 뒤');
  assert.equal(R.pastAccounting([ln('홍길동', '승인'), ln('박대표', '승인')]), true, '결재 끝');
});

test('검토 자료 지문: 결재 진행·파일 이름은 안 보고, 본문·영수증·댓글이 바뀌면 달라짐', () => {
  const base = { text: '본문', refs: [], comments: [], who: ['결재 홍(팀원)'], files: [{ name: 'KakaoTalk_1.jpg', data: 'AAA' }], unread: [] }, p = RV.printOf(base);
  assert.equal(RV.printOf({ ...base, line: ['결재 홍(팀원) 승인'] }), p, '누가 승인해도 그대로');
  assert.equal(RV.printOf({ ...base, files: [{ name: '영수증.jpg', data: 'AAA' }] }), p, '파일 이름만 바뀐 건 그대로');
  assert.notEqual(RV.printOf({ ...base, files: [{ name: 'KakaoTalk_1.jpg', data: 'BBB' }] }), p, '영수증을 바꾸면');
  assert.notEqual(RV.printOf({ ...base, text: '본문 고침' }), p);
  assert.notEqual(RV.printOf({ ...base, comments: ['회계팀: 보완해 주세요'] }), p);
  assert.notEqual(RV.printOf({ ...base, who: ['결재 홍(팀원)', '결재 이(대표)'] }), p, '결재라인 사람이 바뀌면');
});

test('교통비 최근 조회값: 높이 제한이 잘못 걸린 채 조회한 2~5종 값은 안 쓴다', () => {
  const { cachedFare } = require('../src/engine/runner');
  const get = (fare, carType) => cachedFare({ getFare: () => fare }, { carType, carFuel: 'gasoline' }, 'car', 'a', 'b');
  const old2 = { basis: '2종 휘발유 8km/L', total: 110470 }, old1 = { basis: '1종 휘발유 8km/L', total: 79318 };
  assert.equal(get(old2, '2'), null);
  assert.equal(get({ ...old2, noLimit: true }, '2').total, 110470);
  assert.equal(get(old1, '1'), old1);
});
