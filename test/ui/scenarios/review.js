'use strict';
// 결재 검토: 목록 → AI 로 보내기 거절·허락 → 진행 → 거르기·검색 → 대사표·기준 → 실패한 문서 다시 검토 → 다른 부서면 탭 숨김
const docs = [['101', '지출결의서', '10월 출장 정산', true], ['102', '지출결의서', '회식비 <b>정산</b>', true], ['103', '지출결의서', '소모품 구입', true], ['104', '휴가신청서', '연차 신청', false]];
const rows = docs.map(([docId, form, title, review], i) => ({ docId, formId: 'f' + i, docNo: `시험-${docId}`, title, form, review, user: '김기안', dept: '시험팀', date: `2026-12-1${i}` }));
const ok = (verdict, o = {}) => ({ verdict, confidence: .87, summary: `요약 ${verdict}`, request: verdict === 'pass' ? '' : `${verdict} 보완해 주세요.`, by: '가짜 AI', amount: 12000, approved: 15000, reviewedAt: '2026-12-18T00:30:00.000Z',
  checks: [{ level: 'fail', title: '금액', detail: '2,000원 차이' }, { level: 'pass', title: '기간', detail: '맞음' }], evidence: [{ id: 1, name: '영수증.pdf', where: '첨부', kind: '카드', desc: '시험식당 12/10', amount: 10000, currency: 'KRW', used: true, level: 'pass', note: '' }, { id: 2, name: 'invoice.pdf', where: '첨부', kind: '해외', desc: 'Cloud', amount: 12.5, currency: 'USD', used: false, level: 'warn', note: '원화 확인' }],
  claims: [{ no: '1-1-1', vendor: '시험식당', memo: '1210 식대(중식)', amount: 10000, how: 'same', howText: '금액 같음', ev: [1], meal: { kinds: ['중식'], people: 1, limit: 15000 } }, { no: '1-1-2', vendor: '김기안(임직원)', memo: '클라우드', amount: 2000, how: 'none', howText: '맞는 증빙 없음', ev: [], meal: null }], ...o });
const reviews = {}, comments = { 101: [{ name: '이회계', dept: '회계팀', at: '12.17 10:00', text: 'critical 보완해\n주세요.', parts: ['critical 보완해\n주세요.'] }], 102: [] };
let allowed = true, list = rows;
let rules = '기준 글';
module.exports = {
  jobs: { 'review-list': () => ({ allowed, rows: allowed ? list : [] }), 'review-run': { running: true } },
  api: { '/api/review/refresh': () => ({ allowed, rows: allowed ? list : [] }), '/api/review/data': () => ({ reviews, rules, ai: '가짜 AI' }), '/api/review/comments': b => { if (b.docId === '103') throw new Error('시험 오류'); return { list: comments[b.docId] || [] }; },
    '/api/review/comment': b => { const l = comments[b.docId]; l.push({ name: '나회계', dept: '회계팀', at: '12.18 10:00', text: b.parts.map(p => p.empName ? '@' + p.empName : p).join(''), parts: b.parts.map(p => p.empName || p) }); return { list: l }; },
    '/api/review/people': b => ({ list: ['1', '2'].map(n => ({ empName: '김기안', empSeq: n, dept: `시험${n}팀`, q: b.q })) }), '/api/review/rules': b => { if (b.rules === '권한 없음') throw new Error('검토 기준 목록을 볼 권한이 없어요. 회계팀 관리자에게 목록 공유(편집 권한)를 요청해 주세요.'); if (b.rules === '더 엄한 기준') for (const k of Object.keys(reviews)) delete reviews[k]; return { rules: rules = b.rules }; }, '/api/review/open': () => ({}) },
  run: async t => {
    await t.snap('회계팀이면 탭 보임');
    await t.confirms(false); await t.click('nav [data-tab=review]'); await t.snap('AI 로 보내기 거절');
    await t.click('#rvRun'); await t.settle();
    const step = (docId, state, review) => { if (review) reviews[docId] = review; t.emit('review-progress', { docId, state, review }); };
    step('101', 'run'); step('102', 'run'); await t.snap('두 문서 검토 중');
    step('101', 'done', ok('critical')); step('102', 'done', ok('warning', { confidence: null, amount: null })); step('103', 'run'); step('103', 'error', { error: '파일을 못 읽음' });
    t.job().state = 'done'; t.jobs['review-run'] = { running: true }; await t.snap('검토 끝, 하나 실패');
    await t.click('.rv-it[data-id="101"]'); await t.snap('문서 고름: 이미 올린 문구는 비움');
    await t.click('.rv-it[data-id="102"]'); await t.snap('다른 문서: 문구 채움');
    await t.click('#rvT2'); await t.snap('대사표'); await t.click('#rvT1');
    await t.set('#rvReq', '@'); await t.js(`document.querySelector('#rvReq').setSelectionRange(1, 1)`); await t.snap('부를 사람');
    await t.key('#rvReq', 'Enter'); await t.js(`(() => { const e = document.querySelector('#rvReq'); e.setRangeText('확인해 주세요 @아무개', e.value.length, e.value.length, 'end'); e.dispatchEvent(new Event('input', {bubbles: true})); })()`); await t.snap('멘션 글');
    await t.confirms(false); await t.click('#rvPost'); await t.snap('등록 취소'); await t.click('#rvPost'); await t.snap('등록');
    await t.click('.rv-it[data-id="103"]'); await t.snap('댓글을 못 읽은 문서');
    await t.click('.rv-it[data-id="104"]'); await t.snap('결의서가 아닌 문서');
    await t.click('#rvKpi [data-k=warning]'); await t.snap('카드로 거르기'); await t.click('#rvKpi [data-k=warning]');
    await t.set('#rvV', 'none'); await t.snap('검토 전만'); await t.set('#rvV', ''); await t.set('#rvQ', '소모품'); await t.snap('검색'); await t.set('#rvQ', 'cloud'); await t.snap('증빙으로 검색'); await t.set('#rvQ', '없는 말'); await t.snap('검색 결과 없음'); await t.set('#rvQ', '');
    await t.click('#rvFold'); await t.snap('리포트 접기'); await t.click('#rvFold');
    await t.click('#rvRules'); await t.snap('검토 기준'); await t.set('#rvRText', '권한 없음'); await t.click('#rvRSave'); await t.snap('목록 권한이 없으면 기준 창 위에 알림'); await t.click('#rvErrOk'); await t.set('#rvRText', '새 기준'); await t.click('#rvRSave'); await t.snap('기준 저장'); await t.click('#rvRules'); await t.snap('다시 열기'); await t.click('#rvRX');
    await t.click('.rv-it[data-id="103"]'); await t.click('#rvOne'); await t.snap('한 문서 다시 검토'); await t.click('.rv-it[data-id="101"]'); if (await t.js(`document.querySelector('#rvOne').disabled`)) throw new Error('검토 중이라고 다른 문서의 다시 검토가 막힘'); await t.click('.rv-it[data-id="103"]'); await t.click('#rvRun'); await t.snap('검토 중지');
    list = rows.filter(r => r.docId !== '103'); t.emit('review-changed', true); await t.settle(); await new Promise(r => setTimeout(r, 400)); await t.snap('처리한 문서가 빠지고 다음 문서');
    const read = t.jobs['review-list']; t.jobs['review-list'] = { running: true };
    const icon = async on => { if (await t.js(`!!document.querySelector('#rvReload .on')`) !== on) throw new Error(`새로고침 아이콘이 ${on ? '안 돎' : '안 멈춤'}`); };
    await icon(false); await t.click('#rvReload'); await t.snap('목록 다시 읽는 중: 작업 창은 안 뜸'); await icon(true);
    t.jobs['review-list'] = read; await t.reload(); await t.snap('읽는 중에 화면 새로고침: 작업 창은 안 뜸');
    t.job().state = 'done'; await new Promise(r => setTimeout(r, 2500)); await t.settle(); await icon(false);
    delete reviews['102']; await t.click('#rvReload'); await t.settle();
    const run = t.job().id; if (t.job().kind !== 'review-run') throw new Error('새 문서를 검토하지 않음');
    t.job().reviewing = { left: ['102'], total: 3 }; await t.reload(); await t.click('nav [data-tab=review]'); await t.snap('검토 중에 화면 새로고침: 이어서 보임');
    if (t.job().id !== run) throw new Error('새로고침이 돌던 검토를 끊음');
    reviews['102'] = ok('pass'); t.job().state = 'done'; await new Promise(r => setTimeout(r, 1000)); await t.settle(); await t.snap('이어 보던 검토가 끝남');
    await t.click('nav [data-tab=settings]'); t.emit('review-open', '104'); await t.settle(); await t.snap('새 결재 알림을 누르면 그 문서');
    await t.click('#rvRules'); await t.set('#rvRText', '더 엄한 기준'); t.jobs['review-run'] = { running: true }; await t.click('#rvRSave'); await t.settle(); await t.snap('기준이 바뀌면 전부 새로 검토');
    if (t.job().kind !== 'review-run' || t.job().state !== 'running') throw new Error('기준이 바뀌었는데 다시 검토하지 않음');
    t.emit('review-logout'); await t.settle(); await t.snap('자동 로그아웃'); await t.click('#rvLogin'); await t.settle(); await t.snap('다시 로그인하면 그 문서');
    await t.click('nav [data-tab=settings]'); await t.set('#s_rv_key', 'sk-ant-test'); await t.click('#btnRvSave'); await t.snap('회계팀은 결재 검토 키 칸이 보이고 저장됨');
    await t.click('nav [data-tab=review]'); await t.settle();
    allowed = false; await t.click('#rvReload'); await t.snap('회계팀이 아니면 숨김');
    await t.click('nav [data-tab=settings]'); await t.snap('회계팀이 아니면 결재 검토 키 칸도 없음');
  },
};
