'use strict';
// 출장 보고서: 영수증 + 한 줄 → 자동 작성 → 영수증 읽기·유류대·식대 한도 → 줄 고치기 → 빈 칸 막기 → 확인 창 → 입력. 저장했다 다시 열기
const trip = (id, seq, reason) => ({ id, reason, start: '2026-12-14', end: '2026-12-15', status: '입력', gwApply: { key: `k${seq}`, ym: '2026-12', day: '10', seq: String(seq) }, reportMemo: reason, reportDocTitle: reason });
const trips = [trip('t1', 1, '가 지사 점검'), trip('t2', 2, '나 공장')], kept = {};
const draft = id => ({ trip_id: id, name: '김시험', department: '시험팀', position: '선임', reason: trips.find(t => t.id === id).reason, period: '2026-12-14 ~ 2026-12-15', destination: '시험 지사 (경기 성남시 시험로 12)', visit_org: '', companions: ['김동행'], purpose: '점검해요.', report: '', category: '', fund: '', project: '', schedule: [{ date: '12/14', place: '시험 지사', detail: '' }, { date: '12/15', place: '시험 지사', detail: '' }],
  expenses: [{ item: 'domestic_lodging', amount: 70000, memo: '출장 숙박비' }, { item: 'meal', amount: 66000, memo: '출장 식대 (아침 2회, 점심 2회, 저녁 2회)' }, { item: 'domestic_transport', amount: 45200, memo: '출장 유류비 예상' }], attachments: [], transport: { mode: id === 't1' ? 'car' : 'transit', to: '시험 지사', from: '시험 본사' } });
const receipts = [
  { item: 'meal', amount: 60000, date: '2026-12-14', meal: '석식', memo: '석식', people: 1, kind: '식당', proofs: ['/fake/a.jpg'] }, { item: 'domestic_transport', amount: 5400, date: '2026-12-14', time: '08:52', memo: '통행료', kind: '통행료', proofs: ['/fake/b.pdf'] },
  { item: 'overseas_transport', amount: 12.5, currency: 'USD', date: '2026-12-15', memo: 'Uber', proofs: ['/fake/c.png'] }, { failed: true, proofs: ['/fake/d.png'] }, { item: 'meal', amount: 8000, date: '2026-12-15', memo: '', vendor: '시험식당', proofs: ['/fake/e.png'] }];
const timed = at => [{ date: '2026.12.14 08:50', place: '본사', detail: '출장지 이동', est: false }, { date: `2026.12.14 ${at}`, place: '시험 지사', detail: '출장지 도착 및 1일차 업무시작', est: true }];
module.exports = {
  storage: { gw_rows: JSON.stringify(trips.map(t => ({ ...t.gwApply, memo: `${t.reason} 출장`, docTitle: '', status: '종결', total: '100,000', sent: 0, locked: true, trip: 'apply', docNo: '시험' }))), gw_rdocs: '[]' },
  api: { '/api/trips': () => ({ trips }), '/api/draft': b => ({ draft: !b.fresh && kept[b.id] ? { ...draft(b.id), ...kept[b.id], trip_id: b.id } : draft(b.id), prompt: '보고 지시문\n', resumed: !b.fresh && !!kept[b.id] }), '/api/report/keep': b => { if (b.data) kept[b.id] = b.data; else delete kept[b.id]; return { ok: true }; },
    '/api/report-quick': b => ({ source: 'template', data: { ...draft(b.id), report: `${b.memo} 했어요.`, period: '2026.12.14 09:00 - 2026.12.15 18:00', schedule: timed('11:00') }, plan: { of: b.id } }),
    '/api/report-times': b => { if (b.plan.of === 't2') throw new Error('지도 없음'); return { schedule: timed('10:40'), period: '2026.12.14 08:50 - 2026.12.15 18:00' }; },
    '/api/pick-proofs': () => ({ paths: ['/fake/pick.png'] }), '/api/receipt-memo': b => { if (b.path.includes('pick')) return { memo: '12/15 중식', date: '2026-12-15', meal: '중식', people: 2 }; throw new Error('AI 없음'); } },
  jobs: { 'gw-list': () => ({ rows: JSON.parse(module.exports.storage.gw_rows), reportDocs: [], via: 'api', ms: 1200 }), receipts: () => ({ rows: receipts }), fare: () => ({ fuel: 12300, basis: '연비 8km/L', screenshot: '/fake/교통비_car_1.png' }), report: {} },
  run: async t => {
    const row = (n, c) => `#r_exp tbody tr:nth-child(${n}) ${c}`, open = n => t.js(`document.querySelectorAll('#trips .rep')[${n}].click()`);
    await t.click('.trip-view [data-go=trips]'); await t.settle(); await open(0); await t.snap('처음 쓰는 보고서');
    await t.drop('#r_drop', ['a.jpg', 'b.pdf', 'c.heic', 'd.txt']); await t.snap('영수증 놓기'); await t.click('#rq_files .chip button'); await t.snap('하나 빼기'); await t.click('#btnPickReceipts'); await t.snap('파일 고르기');
    await t.set('#rq_memo', '점검 완료'); await t.snap('한 줄'); await t.click('#btnRQuick'); await t.snap('자동 작성, 식대 한도 확인');
    await t.set('#mealRows .p', '2'); await t.snap('두 명이면'); await t.set('#mealRows .k', '조식'); await t.snap('끼니 바꿈'); await t.set('#mealRows .k', '석식'); await t.click('#mealOk'); await t.snap('한도까지로 맞춤, 유류대');
    await t.click('#rFold .fold-head').catch(() => {}); await t.snap('세부 내용 접기·펴기'); if (!await t.js(`document.querySelector('#rFold').classList.contains('open')`)) await t.click('#rFold .fold-head');
    await t.set('#r_sched tbody tr:nth-child(2) input', '2026.12.14 10:30'); await t.snap('추정 시각을 고치면 추정 표시가 없어짐');
    await t.set(row(1, '.ppl'), '1'); await t.snap('인원을 줄이면 영수증 금액부터'); await t.set(row(1, '.amt'), '15000'); await t.snap('금액 고침');
    await t.set(row(2, '.pay'), 'card'); await t.snap('법인카드'); await t.set(row(2, '.memo'), '주유'); await t.snap('종류를 알면 종류로'); await t.click(row(2, '.nv')); await t.set(row(2, '.memo'), '통행료'); await t.snap('면세를 손으로');
    await t.click('#btnReport'); await t.snap('금액 빈 줄'); await t.set(row(3, '.amt'), '18000'); await t.click(row(4, '.del')); await t.snap('못 읽은 줄 지움');
    await t.click('#btnAddRExp'); await t.snap('줄 추가'); await t.set('#r_exp tbody tr:last-child .item', 'meal'); await t.set('#r_exp tbody tr:last-child .amt', '22000'); await t.click('#r_exp tbody tr:last-child .add'); await t.snap('증빙 붙이면 AI 가 적요');
    await t.click('#r_exp tbody tr:last-child .nm'); await t.click('#r_exp tbody tr:last-child .x'); await t.snap('증빙 빼기'); await t.click('#btnBack'); await t.snap('목록으로 (저장)');
    await open(0); await t.snap('다시 열기'); await t.click('nav [data-tab=settings]'); await t.snap('다른 메뉴로 (저장)'); await t.click('nav [data-tab=apply]'); await t.click('.trip-view [data-go=trips]'); await t.settle(); await open(0); await t.settle();
    await t.set('#r_destination', ''); await t.click('#btnReport'); await t.snap('출장지 빔'); await t.set('#r_destination', '시험 지사'); await t.set('#r_report', ''); await t.click('#btnReport'); await t.snap('보고사항 빔'); await t.set('#r_report', '점검을 마쳤어요.');
    await t.set('#r_sched tbody tr:nth-child(2) textarea', ''); await t.click('#btnReport'); await t.snap('일정 빔'); await t.click('#r_sched tbody tr:nth-child(2) button'); await t.click('#btnAddDay'); await t.snap('일정 추가'); await t.click('#r_sched tbody tr:nth-child(2) button');
    await t.confirms(false); await t.click('#btnReport'); await t.snap('영수증 없는 줄: 취소'); await t.set(row(2, '.memo'), ''); await t.click('#btnReport'); await t.snap('적요 빔, AI 없음'); await t.set(row(2, '.memo'), '12/14 통행료'); await t.set(row(1, '.ppl'), ''); await t.set(row(1, '.memo'), '12/14 석식'); await t.click('#btnReport'); await t.snap('인원 짐작');
    await t.click('#btnReport'); await t.snap('한도 또 넘으면 확인'); if (await t.js(`!!document.querySelector('#mealModal.on')`)) await t.click('#mealOk'); await t.snap('출장구분'); await t.press('기타', '#pm_cats'); await t.click('#pmOk'); await t.snap('기타 내용 빔'); await t.set('#pm_etc', '고객 지원'); await t.click('#pmOk'); await t.snap('자금과목'); await t.click('#pmOk'); await t.snap('자금과목 안 고름'); await t.press('제조경비', '#pm_fund'); await t.click('#pmOk'); await t.snap('보낼 내용');
    await t.click('#cfYes'); await t.snap('입력 끝'); await t.click('#btnBackTop'); await t.settle(); await open(1); await t.snap('다른 출장'); await t.confirms(true, false); await t.set('#rq_memo', '공장 점검'); await t.click('#btnRQuick'); await t.snap('영수증 없이: 취소'); await t.click('#btnRQuick'); await t.snap('영수증 없이 작성');
    await t.js(`document.querySelectorAll('#reportView details').forEach(d => d.open = true); if(!document.querySelector('#rFold').classList.contains('open')) document.querySelector('#rFold .fold-head').click()`); await t.click('#btnRPrompt'); await t.snap('프롬프트 복사'); await t.set('#rPaste', '```yaml\nreport: AI 가 쓴 보고\nschedule:\n  - {date: 12/14, place: 공장, detail: 점검}\n```'); await t.click('#btnRFill'); await t.snap('AI 답 채우기');
    await t.confirms(false); await t.click('#btnNewReport'); await t.snap('새로 작성 취소'); await t.click('#btnNewReport'); await t.snap('새로 작성'); await t.click('#rManual'); await t.snap('직접 입력'); await t.set('#r_destination', ''); await t.click('#btnFuel'); await t.snap('유류대 다시');
  },
};
