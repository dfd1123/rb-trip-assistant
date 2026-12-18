'use strict';
// 출장 보고 목록: 신청·보고 짝짓기(끊긴 연결, 이름이 같은 출장, 반려), 기간, 삭제, 정리할 품의, 다시 신청, 그룹웨어에서 들여오기
const R = require('../../../src/engine/rules');
const row = (seq, day, memo, status, o = {}) => ({ key: `k${seq}`, ym: day.slice(0, 7), day: String(Number(day.slice(8))), seq: String(seq), memo, docTitle: '', status, total: '100,000', sent: 0, locked: /종결|진행/.test(status), docNo: status ? `시험-${seq}` : '', trip: 'apply', ...o });
const trip = (id, seq, reason, day, o = {}) => ({ id, reason, start: day, end: day, status: '입력', gwApply: { key: `k${seq}`, ym: day.slice(0, 7), day: String(Number(day.slice(8))), seq: String(seq) }, reportMemo: R.budgetMemo(R.reportTitle(reason)), reportDocTitle: R.reportTitle(reason), ...o });
let rows = [
  row(1, '2026-12-14', '가 지사 점검 출장', '종결', { docTitle: '[출장신청] 가 지사 점검 출장의 건' }), row(2, '2026-12-10', '나 공장 출장', '진행'), row(3, '2026-12-09', '다 고객 출장', '반려'), row(4, '2026-12-01', '라 전시 출장', '종결', { sent: 80000 }),
  row(5, '2026-12-02', R.budgetMemo(R.reportTitle('가 지사 점검')), '', { trip: 'report' }), row(6, '2026-11-20', '마 정비 출장', '종결'), row(7, '2026-11-21', '마 정비 출장', '종결'), row(8, '2026-12-11', '비품 구입', '', { trip: '' }), row(9, '2026-12-15', R.budgetMemo(R.reportTitle('나 공장')), '', { trip: 'report' }), row(10, '2026-12-16', '바 회의 출장', ''), row(11, '2026-12-12', '출장 보고 남은 것', '', { trip: 'report' }),
];
const docs = [{ title: R.reportTitle('마 정비'), status: '반려', date: '2026-11-22', docNo: '보고-1' }, { title: R.reportTitle('마 정비'), status: '종결', date: '2026-11-25', docNo: '보고-2' }];
let trips = [trip('t1', 1, '가 지사 점검', '2026-12-14'), trip('t2', 2, '나 공장', '2026-12-10', { end: '2026-12-12' }), trip('t3', 3, '다 고객', '2026-12-09'), { id: 't0', reason: '멈춘 기록' }];
module.exports = {
  api: { '/api/trips': () => ({ trips }), '/api/trip/adopt': b => ({ id: 't9', filled: false, note: '본문 없음' }), '/api/repeat': b => ({ data: { reason: '다 고객', destination: '대전', dates: { start: '2026-12-09', end: '2026-12-09', start_time: '09:00', end_time: '18:00' }, transport: { mode: 'transit', to: '대전', from: '시험 본사', total: null, screenshot: '' }, purpose: '고객을 만나요.', expenses: [{ item: 'meal', amount: 33000, memo: '직접 쓴 식대' }] } }),
    '/api/draft': b => ({ draft: { trip_id: b.id, reason: '라 전시', expenses: [], schedule: [] }, prompt: '', resumed: false }) },
  jobs: { 'gw-list': () => ({ rows, reportDocs: docs, via: 'api', ms: 1200 }), fare: b => ({ mode: b.mode, total: 40000, describe: 'KTX 왕복', screenshot: '/fake/f.png', source: 'map' }) },
  run: async t => {
    await t.click('.trip-view [data-go=trips]'); await t.snap('목록');
    await t.press('결재가 모두 끝난 출장 1건 보기', '#trips'); await t.snap('끝난 출장도'); await t.press('결재가 모두 끝난 출장 1건 숨기기', '#trips');
    await t.click('#gwRange [data-m="1"]'); await t.snap('1개월'); await t.set('#gwTo', '2026-12-10'); await t.snap('끝을 지난 날로 고정'); await t.set('#gwFrom', '2024-01-01'); await t.snap('최대 1년'); await t.click('#gwRange [data-m="3"]'); await t.snap('3개월'); await t.set('#gwFrom', '2026-12-31'); await t.snap('거꾸로 고름');
    await t.confirms(false); await t.press('삭제', '#trips .rejected'); await t.snap('삭제 취소'); await t.press('삭제', '#trips .rejected'); await t.snap('삭제');
    await t.click('#gwRows tbody input'); await t.snap('품의 고름'); await t.click('#gwAllCb'); await t.snap('모두 고름'); rows = rows.filter(r => !['k5', 'k11'].includes(r.key)); await t.click('#btnGwDel'); await t.snap('선택 삭제');
    trips = [...trips, trip('t10', 10, '바 회의', '2026-12-16')]; await t.click('#btnGwList'); await t.snap('새로고침'); await t.press('다시 신청', '#trips'); await t.snap('반려된 신청 다시');
    await t.click('.trip-view [data-go=trips]'); await t.settle(); trips = [...trips, trip('t9', 4, '라 전시', '2026-12-01', { status: '그룹웨어' })]; await t.js(`[...document.querySelectorAll('#trips .item')].find(x => /라 전시/.test(x.textContent)).querySelector('.rep').click()`); await t.snap('그룹웨어에서 들여오기'); await t.click('#btnBackTop'); await t.snap('목록으로');
    await t.setConfig({ hasCar: true }); t.jobs['gw-list'] = () => ({ rows: [], reportDocs: [] }); await t.click('#btnGwList'); await t.snap('빈 목록');
  },
};
