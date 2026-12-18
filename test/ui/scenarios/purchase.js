'use strict';
// 구매 의뢰(일반): 발주서 읽기 → 사유 → 구매 정보 → 품목·금액 고치기 → 확인 → 입력. 빠진 것·부가세·쓰던 값 되살리기
const po = { vendor: { name: '시험상사', contact: '박담당', phone: '02-000-0000', email: 'a@example.com', address: '서울' }, items: [{ name: '모션 컨트롤러', part_no: 'MC-100', unit: 'EA', qty: 2, unit_price: 150000, amount: 300000 }, { name: '케이블', part_no: '', unit: 'M', qty: 1.5, unit_price: 3333, amount: 5000 }], supply: 305000, vat: 30500, total: 335500, vat_state: '', currency: 'KRW', summary: ['24V 전원', '- 납기 2주'] };
module.exports = {
  po, api: { '/api/pick-po': () => ({ path: '/fake/견적서.pdf' }), '/api/purchase/draft': b => { if (/실패/.test(b.memo)) throw new Error('AI 없음'); return { desc: '시험 장비용 컨트롤러', reason: `${b.memo} 때문에 사요.` }; } },
  jobs: { 'po-read': () => po, purchase: {} },
  run: async t => {
    const row = (n, c) => `#pu_items tbody tr:nth-child(${n}) .${c}`;
    await t.click('nav [data-tab=purchase]'); await t.snap('처음'); await t.click('#btnPuDraft'); await t.snap('파일 없음'); await t.drop('#po_drop', ['a.hwp']); await t.snap('못 여는 파일'); await t.click('#btnPoPick'); await t.snap('파일 고름'); await t.click('#btnPuDraft'); await t.snap('메모 없음');
    await t.set('#pu_memo', '시험 장비 제어용 구매 요청'); await t.click('#btnPuDraft'); await t.snap('자동 작성'); await t.click('#btnPurchase'); await t.snap('빠진 것');
    await t.set('#pu_purpose', '기타'); await t.set('#pu_purpose_etc', '시험 목적'); await t.set('#pu_project', '기타'); await t.snap('세부 프로젝트명 필수'); await t.click('#btnPurchase'); await t.snap('세부 이름 빠짐'); await t.set('#pu_project_etc', '시험 과제'); await t.click('#pu_urgency_seg input[value=긴급]'); await t.click('input[name=pu_sub][value=yes], #puInfo input[value=yes]'); await t.set('#pu_due_all', '2026-12-30'); await t.snap('구매 정보');
    await t.set(row(1, 'qty'), '3'); await t.snap('수량'); await t.set(row(1, 'price'), '-5,000.5'); await t.snap('할인'); await t.set(row(1, 'price'), ''); await t.set(row(1, 'amt'), '450000'); await t.snap('금액만'); await t.set(row(2, 'due'), '2027-01-05'); await t.set(row(2, 'note'), '1.5m'); await t.click('#btnPuAddItem'); await t.snap('품목 추가'); await t.click('#btnPurchase'); await t.snap('품명·금액 빔'); await t.set(row(3, 'name'), '나사'); await t.set(row(3, 'price'), '0'); await t.snap('0원'); await t.click(row(2, 'del')); await t.snap('품목 지움');
    await t.click('#pu_vat'); await t.snap('부가세 켬'); await t.set('#pu_title', '직접 쓴 제목'); await t.snap('제목 직접'); await t.set('#pu_title', ''); await t.snap('제목 비움'); await t.set('#pu_vendor', '다른상사');
    await t.reload(); await t.click('nav [data-tab=purchase]'); await t.snap('다시 켜도 그대로'); await t.click('#btnPurchase'); await t.snap('보낼 내용'); await t.click('#cfNo'); await t.set('#pu_memo', '실패'); await t.click('#btnPuDraft'); await t.snap('AI 실패'); await t.jobs; t.jobs['po-read'] = () => ({ ...po, vat_state: 'incl_price' });
    await t.click('#btnPoChange'); await t.set('#pu_memo', '정비 부품'); await t.click('#btnPuDraft'); await t.snap('부가세 포함가'); await t.click('#btnPurchase'); await t.click('#cfYes'); await t.snap('입력 끝'); await t.click('#puManual'); await t.snap('빈 칸에서 직접'); await t.click('#btnPoPick'); await t.settle(); await t.click('#btnPoClear'); await t.snap('발주서 뺌');
  },
};
