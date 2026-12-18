'use strict';
// 방문 신청: 메모 → 빠진·확인할 칸 하나씩 묻기 → 확인 → 입력. 직접 입력·제목·긴급·쓰던 값 되살리기·신청한 방문 목록
module.exports = {
  config: { name: '김시험', budgetDept: '시험팀' }, storage: { vs_hist: JSON.stringify(['지난번 문장']) },
  api: { '/api/visitor/urgent': b => ({ urgent: b.date <= '2026-12-21' }), '/api/visitor/print-doc': b => ({ clicked: b.docId !== 'd1' }), '/api/visitor/pledge': () => { throw new Error('서약서 양식 없음'); },
    '/api/visitor/draft': b => { if (/실패/.test(b.memo)) throw new Error('AI 없음'); return { name: '박방문', org: '시험상사', position: '부장', phone: '', car: '', date: '2026-12-21', date_end: '', time: /시각/.test(b.memo) ? '오후 2시~4시' : '', type: 'C', count: 3, purpose: '협업 회의', dept: '', host: '', areas: [{ area: '5층', detail: '연구실' }], shoot: [], shoot_etc: '', shoot_purpose: '', shoot_scope: '', urgent_reason: '' }; } },
  jobs: { visitor: {}, 'visitor-list': () => ({ rows: [{ docId: 'd1', formId: 'f', title: '외부 방문객 내부 공간 출입 승인 요청의 건 (12/21 시험상사 박방문)', status: '종결', docNo: '방문-1', date: '2026-12-18', pledge: true, count: 3 }, { docId: 'd2', formId: 'f', title: '다른 제목', status: '진행', docNo: '방문-2', date: '2026-12-17' }] }) },
  run: async t => {
    const next = () => t.click('#vsAskNext');
    await t.click('nav [data-tab=visitor]'); await t.snap('처음'); await t.click('#btnVsSend'); await t.snap('메모 없음'); await t.set('#vs_hist', '지난번 문장'); await t.snap('이전 문장');
    await t.set('#vs_memo', '시험상사 박방문 외 2명 시험'); await t.click('#btnVsSend'); await t.snap('유형 확인'); await next(); await t.snap('일정 확인'); await next(); await t.snap('시간 빔'); await next(); await t.snap('채워야 넘어감');
    await t.set('#vs_t1', '14:00'); await t.snap('시작을 고르면 끝'); await next(); await t.snap('구역 확인'); await t.click('#vs_areas input[type=checkbox]'); await next(); await t.snap('촬영'); await t.click('#vs_shoot label:last-child input'); await t.snap('촬영 항목'); await next(); await t.snap('촬영 더 적기');
    await t.js(`[...document.querySelectorAll('#vs_shoot input')].find(x => x.value === '해당없음').click()`); await t.snap('해당없음'); await next(); await t.snap('긴급 사유'); await t.set('#vs_urgent', '급한 시험'); await t.key('#vs_urgent', 'Enter'); await t.snap('보낼 내용'); await t.click('#cfNo'); await t.snap('고칠게요');
    await t.click('#vsManual'); await t.snap('펼침'); await t.set('#vs_date', '2026-12-28'); await t.snap('긴급 아님'); await t.set('#vs_title', '직접 쓴 제목'); await t.set('#vs_org', '다른상사'); await t.snap('제목 직접'); await t.set('#vs_title', ''); await t.snap('제목 비움');
    await t.reload(); await t.click('nav [data-tab=visitor]'); await t.snap('다시 켜도 그대로'); await t.set('#vs_memo', '시각 있는 새 방문'); await t.click('#btnVsSend'); await t.snap('새 메모'); await t.key('#vsAskModal', 'Escape'); await t.snap('그만'); await t.set('#vs_memo', '실패하는 메모'); await t.click('#btnVsSend'); await t.snap('AI 실패');
    await t.click('#vs_type_seg label input'); await next(); await t.snap('A 는 성명부터'); await t.set('#vs_name', '이손님'); await t.set('#vs_org', '손님사'); await next(); await t.set('#vs_date', '2026-12-30'); await next(); await t.set('#vs_t1', '09:30'); await t.set('#vs_t2', '10:00'); await next(); await t.set('#vs_purpose', '견학'); await next(); await t.snap('A 보낼 내용'); await t.click('#cfYes'); await t.snap('입력 끝');
    await t.click('#vs_view_seg input[value=list]'); await t.snap('목록'); await t.press('🖨 신청서', '#vsList'); await t.snap('인쇄 창'); await t.press('🖨 보안서약서', '#vsList'); await t.snap('서약서 실패'); await t.click('nav [data-tab=apply]'); await t.click('nav [data-tab=visitor]'); await t.snap('돌아와도 목록'); await t.click('#vs_view_seg input[value=new]'); await t.snap('새 신청으로');
  },
};
