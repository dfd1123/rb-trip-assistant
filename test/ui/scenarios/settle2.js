'use strict';
// 지출 결의: 올린 품의 목록(기간·상태·삭제) → 승인된 품의로 결의서 → 줄·영수증 → 빠진 것 → 전송(중간에 멈춤/끝)
const row = (seq, o = {}) => ({ key: `k${seq}`, ym: '202612', day: '3', seq: String(seq), memo: `시험 품의 ${seq}`, docTitle: `[개발 2팀] 시험 품의 ${seq}`, total: '12,000', status: '종결', docNo: `시험-${seq}`, locked: true, ...o });
const rows = [row(1), row(2, { docTitle: '', memo: '둘째 품의' }), row(3, { status: '반려', docNo: '', locked: false }), row(4, { status: '보관', docNo: '', locked: false }), row(5, { status: '진행중' })];
module.exports = {
  api: { '/api/pick-proofs': () => ({ paths: ['/fake/영수증.pdf', '/fake/둘째.png'] }) }, jobs: { 'settle-approvals': b => ({ rows, from: b.from, to: b.to }), 'gw-delete': {}, settle: {} },
  run: async t => {
    const c = (n, k) => `#st_exp tbody tr:nth-child(${n}) .${k}`, it = (n, k) => `#stRows .item:nth-child(${n}) .${k}`;
    await t.click('nav [data-tab=settle]'); await t.settle(); await t.click('#st_view_seg input[value=settle]'); await t.snap('목록'); await t.click('#stRange [data-m="1"], #stRange .quickr .btn:first-child'); await t.snap('한 달'); await t.set('#stFrom', '2026-01-01'); await t.snap('날짜 직접');
    await t.confirms(false); await t.click(it(3, 'del')); await t.snap('안 지움'); await t.confirms(true); await t.click(it(3, 'del')); await t.snap('지움'); await t.click('#btnStList'); await t.snap('새로고침');
    await t.click(it(1, 'go')); await t.snap('결의서 열기'); await t.click('#btnSettle'); await t.snap('줄 없음'); await t.set('#st_purpose', ''); await t.click('#btnSettle'); await t.snap('용도 없음'); await t.set('#st_purpose', '직접 쓴 용도'); await t.click(it(1, 'go')); await t.snap('같은 품의: 용도 그대로'); await t.click(it(2, 'go')); await t.snap('다른 품의');
    await t.set(c(1, 'memo'), '볼펜'); await t.click('#btnSettle'); await t.snap('금액 빈 칸'); await t.set(c(1, 'amt'), '0'); await t.click('#btnSettle'); await t.snap('전부 0원'); await t.click('#st_fund_seg input[value=제조경비]'); await t.click('#btnStAdd'); await t.settle(); await t.set(c(2, 'amt'), '12000'); await t.snap('둘째 줄은 제조경비'); await t.click('#btnSettle'); await t.snap('세부내역 없음'); await t.set(c(2, 'memo'), '다과'); await t.set(c(2, 'plan'), '2026-12-25');
    await t.confirms(false); await t.click('#btnSettle'); await t.snap('영수증 없이 안 함'); await t.click(c(2, 'add')); await t.snap('영수증 붙임'); await t.click(`${c(2, 'files')} .nm`); await t.snap('영수증 열기'); await t.click(`${c(2, 'files')} .x`); await t.snap('영수증 뺌'); await t.confirms(true, true); await t.click('#btnSettle'); await t.snap('중간에 멈춤: 그대로');
    await t.click(c(2, 'add')); await t.settle(); await t.click(c(1, 'del')); await t.snap('첫 줄 지움'); t.jobs.settle = { resolutionNo: '7' }; await t.click('#btnSettle'); await t.snap('전송'); await t.click('#btnSettle'); await t.snap('품의 안 고름');
    await t.click(it(1, 'go')); await t.set(c(1, 'amt'), '5'); await t.confirms(false); await t.click('#btnNewSettle'); await t.snap('안 비움'); await t.confirms(true); await t.click('#btnNewSettle'); await t.snap('비움'); t.jobs['settle-approvals'] = { rows: [] }; await t.click('#btnStList'); await t.snap('빈 목록'); await t.click('#st_view_seg input[value=pui]'); await t.snap('지출 품의로'); t.jobs['settle-approvals'] = { error: '로그인이 끊겼어요' }; await t.click('#st_view_seg input[value=settle]'); await t.snap('다시 목록');
  },
};
