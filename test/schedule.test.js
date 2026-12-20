'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/engine/schedule');

const MEMO = '구미 삼성 14~18, 16일은 대전 한밭대\n첫날 8시 세종 출발, 20:30 종료 / 15일 8시~18시 / 16일 9시 출발 18시 종료 / 17일 8시~19시 / 18일 8시, 18시 끝나고 복귀';
const gumi = (date, x = {}) => ({ date, place: '구미 삼성전자', area: '구미', search: '삼성전자 구미사업장', ...x });
const draft = { period: '2026.12.14 08:00 - 2026.12.18 20:00', destination: '삼성전자 구미사업장 (경북 구미시 3공단3로 302)', transport: { mode: 'car', from: '세종특별자치시 집현동 1095', to: '삼성전자 구미사업장' } };
const build = (over = {}, minutes = null) => { const p = S.schedulePlan({ draft, ...over }); return S.buildSchedule({ ...p, ...(minutes && { minutes }) }); };
const lines = r => r.rows.map(x => `${x.date.slice(5)} ${x.place} | ${x.detail}${x.est ? ' *' : ''}`);

test('닷새 출장, 가운데 하루 다른 곳: 사람이 손으로 쓰던 14줄이 그대로 나온다', () => {
  const r = build({ memo: MEMO, visits: [gumi('12/14', { leave: '08:00', end: '20:30' }), gumi('12/15', { start: '08:00', end: '18:00' }),
    { date: '12/16', place: '대전 한밭대', area: '대전', search: '한밭대학교', leave: '09:00', end: '18:00' }, gumi('12/17', { start: '08:00', end: '19:00' }), gumi('12/18', { start: '08:00', end: '18:00' })] },
  (a, b) => [a, b].some(x => x.area === '세종') ? 112 : 117);
  assert.deepEqual(lines(r), [
    '12.14 08:00 세종 | 출장지 이동', '12.14 10:00 구미 삼성전자 | 출장지 도착 및 1일차 업무시작 *', '12.14 20:30 구미 삼성전자 | 1일차 업무종료',
    '12.15 08:00 구미 삼성전자 | 2일차 업무시작', '12.15 18:00 구미 삼성전자 | 2일차 업무종료',
    '12.16 09:00 구미 | 대전 출발', '12.16 11:00 대전 한밭대 | 도착 및 3일차 업무시작 *', '12.16 18:00 대전 한밭대 | 3일차 업무종료 및 구미 출발', '12.16 20:00 구미 | 구미 도착 *',
    '12.17 08:00 구미 삼성전자 | 4일차 업무시작', '12.17 19:00 구미 삼성전자 | 4일차 업무종료',
    '12.18 08:00 구미 삼성전자 | 5일차 업무시작', '12.18 18:00 구미 삼성전자 | 5일차 업무종료 및 세종 복귀', '12.18 20:00 세종 | 세종 도착 *']);
  assert.equal(r.period, '2026.12.14 08:00 - 2026.12.18 20:00');
});

test('시각을 하나도 안 적어도 빈칸 없이, 모르는 시각은 추정으로', () => {
  const r = build({ memo: '구미 AMR 조치, 16일은 한밭대', visits: [gumi('12/14'), { date: '12/16', place: '대전 한밭대', area: '대전' }] }, () => 110);
  assert.equal(r.rows.length, 14);
  assert.ok(r.rows.every(x => x.date && x.place && x.detail));
  assert.deepEqual(r.rows.filter(x => !x.est).map(x => x.date), ['2026.12.14 08:00', '2026.12.18 20:00']);   // 신청서에 적힌 출발·복귀만 추정이 아님
  assert.equal(r.rows[12].date, '2026.12.18 18:10');   // 복귀 20:00 − 1시간 50분
  const d = build({ draft: { ...draft, period: '2026.12.14 09:00 - 2026.12.14 18:00' } });   // 앱 기본값과 같은 시각은 적은 것인지 알 수 없음
  assert.ok(d.rows.every(x => x.est));
  assert.deepEqual(lines(d), ['12.14 09:00 세종 | 출장지 이동 *', '12.14 11:00 삼성전자 구미사업장 | 출장지 도착 및 1일차 업무시작 *', '12.14 16:00 삼성전자 구미사업장 | 1일차 업무종료 및 세종 복귀 *', '12.14 18:00 세종 | 세종 도착 *']);
});

test('AI 가 지어낸 시각·기간 밖 날짜는 버린다', () => {
  const said = t => S.saidTime('12/14~18 구미, 오후 6시 30분 종료, 9~17시 작업, 0830 출발, 2시간 이동', t);
  assert.deepEqual(['18:30', '09:00', '08:30', '14:00', '12:00', '02:00', '25:00', ''].map(said), [true, true, true, false, false, false, false, false]);
  const v = S.cleanVisits([gumi('12/14', { end: '21:00' }), gumi('12/25'), { date: '12/15' }, null, gumi('2026-12-15')], { start: '2026-12-14', end: '2026-12-18', memo: '구미 점검' });
  assert.deepEqual(v.map(x => [x.day, x.end]), [[0, ''], [1, '']]);
  assert.deepEqual(S.cleanVisits('엉뚱한 답', { start: '2026-12-14', end: '2026-12-14', memo: '' }), []);
});

test('하이패스 시각이 일정과 어긋나지 않게, 메모에 적힌 시각은 안 바꿈', () => {
  const tolls = [{ date: '2026-12-14', time: '08:52' }, { date: '2026-12-14', time: '10:23' }, { date: '2026-12-18', time: '19:41' }, { date: '2026-12-15', time: '13:00' }];
  const r = build({ tolls }, () => 110);
  assert.deepEqual([r.rows[0], r.rows[1]].map(x => [x.date.slice(11), x.est]), [['08:40', true], ['10:30', false]]);
  assert.deepEqual(r.rows.slice(-2).map(x => [x.date.slice(11), x.est]), [['18:00', true], ['19:50', false]]);
  assert.equal(build({ tolls, memo: '8시 출발', visits: [gumi('12/14', { leave: '08:00' })] }, () => 110).rows[0].date, '2026.12.14 08:00');
  assert.equal(r.rows.filter(x => x.date.startsWith('2026.12.15')).map(x => x.date.slice(11)).join(), '09:00,18:00');   // 이동이 없는 날의 통행료는 안 씀
});

test('저녁에 도착·아침에 떠남·하루 두 곳·자정 넘김', () => {
  const eve = build({ draft: { ...draft, period: '2026.12.14 19:00 - 2026.12.15 10:00' } }, () => 120);
  assert.deepEqual(lines(eve), ['12.14 19:00 세종 | 출장지 이동', '12.14 21:00 삼성전자 구미사업장 | 출장지 도착 *', '12.15 08:00 삼성전자 구미사업장 | 세종 복귀 *', '12.15 10:00 세종 | 세종 도착']);
  const two = build({ draft: { ...draft, period: '2026.12.14 08:00 - 2026.12.14 20:00' }, visits: [gumi('12/14'), { date: '12/14', place: '대전 한밭대', area: '대전' }] }, () => 60);
  assert.deepEqual(two.rows.map(x => x.date.slice(11)), ['08:00', '09:00', '13:30', '14:30', '19:00', '20:00']);
  const late = build({ draft: { ...draft, period: '2026.12.31 08:00 - 2026.12.31 20:00' }, memo: '23시 종료', visits: [gumi('12/31', { end: '23:00' })] }, () => 120);
  assert.equal(late.rows.at(-1).date, '2027.01.01 01:00');
});

test('지역 이름', () => {
  assert.deepEqual(['세종특별자치시 집현동 1095', '경북 구미시 3공단3로 302', '서울 강남구', '경기 성남시 수정구', '시험 본사', '123-4번지 어딘가 긴 주소'].map(S.areaOf), ['세종', '구미', '서울', '성남', '시험 본사', '']);
});

test('네이버 지도 소요시간 읽기', () => {
  const { parseMinutes } = require('../src/engine/rules');
  const car = '1실시간 추천\n1시간 36분127km\n택시비163,320원통행료6,400원연료비29,498원\n원활경부고속도로103km\n상세보기\n2세종포천고속도로\n';
  assert.deepEqual([car, '1시간 39분 | 131km\n택시비 1원 | 연료비 2원', '35분12km\n연료비900원', '3시간 250km\n연료비1원', '경로 없음'].map(t => parseMinutes(t, 'car')), [96, 99, 35, 180, null]);
  assert.equal(parseMinutes('최적\n1시간59분\n세종\nB4\n33분\nKTX-산천\n30분10,700원\n상세보기\n최소시간', 'transit'), 119);
  assert.equal(parseMinutes('', 'transit'), null);
});
