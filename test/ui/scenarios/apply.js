'use strict';
// 출장 신청: 한 줄 자동 작성 → 교통비 → 날짜·경비 고치기 → 빈 칸 막기 → 구분·동행자·접대비 창 → 확인 창 → 입력. 해외 출장, AI 채팅, 장소 자동완성
const Q = require('../../../src/engine/quick'), { config } = { config: { rates: { fareMargin: 10000, uberUsdPerDay: 30 } } };
const place = { name: '시험 지사', address: '경기 성남시 분당구 시험로 12', lng: 127.1, lat: 37.4 };
module.exports = {
  config: { placesOn: true, rates: { ...Q.DEFAULT_RATES, ...config.rates } },
  api: {
    '/api/quick': ({ memo }) => { const b = Q.quickApply(memo, { name: '홍길동', rates: { ...Q.DEFAULT_RATES }, places: [], today: new Date('2026-12-18T10:00:00') }); return { source: 'template', data: b.data, missing: b.missing, meals: b.meals, fare: null }; },
    '/api/places': ({ q }) => ({ items: /없는/.test(q) ? [] : [place, { name: '시험 공장', address: '', category: '공장' }] }),
    '/api/fx/rate': () => ({ rate: 1433.25, date: '2026-12-18', screenshot: '/fake/rate.png' }), '/api/prompt': b => ({ text: '지시문\n' + b.memo }),
  },
  jobs: { fare: b => ({ mode: b.mode, total: b.mode === 'car' ? 45200 : 0, describe: b.mode === 'car' ? '자차 왕복 45,200원' : '버스 왕복 0원', screenshot: '/fake/fare.png', source: b.force ? 'map' : 'cache', place }), apply: {} },
  run: async t => {
    const row = (n, c) => `#a_exp tbody tr:nth-child(${n}) ${c}`;
    await t.snap('처음'); await t.click('#btnQuick'); await t.snap('빈 메모는 아무 일 없음');
    await t.set('#q_memo', '다음주 화~목 판교 연동 검증, 자차, 김동행이랑 같이'); await t.click('#btnQuick'); await t.snap('자동 작성 + 교통비');
    await t.click('#aFold .fold-head'); await t.snap('세부 내용');
    await t.set('#a_end', '2026-12-25'); await t.snap('날짜를 늘리면 다시 계산');
    await t.set(row(2, '.amt'), '９9,000원'); await t.set('#a_start_time', '13:00'); await t.snap('고친 금액은 그대로');
    await t.click('#btnAddExp'); await t.snap('경비 추가');
    await t.click('#btnApply'); await t.snap('금액 빈 줄 막기');
    await t.set('#a_exp tbody tr:last-child .amt', '0'); await t.set('#a_exp tbody tr:last-child .item', 'travel_etc'); await t.set('#a_exp tbody tr:last-child .memo', '주차'); await t.snap('0원도 값');
    await t.click('#tkModes [data-m=transit]'); await t.snap('대중교통 0원');
    await t.click('#tkModes [data-m=corporate]'); await t.set('#a_corporate_car', 'QM6'); await t.snap('법인차량');
    await t.click('#a_mode_seg input[value=car]'); await t.snap('다시 자차');
    await t.set('#a_destination', '부산 시험'); await t.snap('출장지를 고치면 교통비 새로');
    await t.set('#a_fare', '12000'); await t.snap('교통비 직접 입력'); await t.set('#a_from', '다른 출발지'); await t.snap('출발지를 고침'); await t.click('#btnFare'); await t.snap('지도 조회');
    await t.set('#a_reason', ''); await t.set('#a_purpose', ''); await t.set('#a_fare', ''); await t.click('#btnApply'); await t.snap('빈 칸 안내');
    await t.set('#a_reason', '판교 연동 검증'); await t.set('#a_purpose', '연동 시험을 해요.'); await t.set('#a_fare', '30000'); await t.click('#btnApply'); await t.snap('구분 묻기');
    await t.click('#pmOk'); await t.snap('구분 안 고름'); await t.press('연구과제', '#pm_cats'); await t.click('#pmOk'); await t.snap('과제 안 고름');
    await t.set('#pm_project_q', '없는 과제'); await t.snap('과제 검색 없음'); await t.set('#pm_project_q', '소방'); await t.click('#pmOk'); await t.snap('하나 남으면 그걸로, 동행자 묻기');
    await t.set('#pm_companions', ''); await t.click('#pmOk'); await t.snap('동행자 빔'); await t.set('#pm_companions', '김동행, 이동행'); await t.set('#pm_companion_purpose', ''); await t.click('#pmOk'); await t.snap('동행목적 빔'); await t.set('#pm_companion_purpose', '셋업 지원'); await t.click('#pmOk'); await t.snap('접대비 묻기');
    await t.click('#pmOk'); await t.snap('접대비 안 고름'); await t.click('#pmEntYes'); await t.set('#pm_ent_amt', '99999999'); await t.click('#pmOk'); await t.snap('접대비 한도'); await t.set('#pm_ent_amt', '50000'); await t.click('#pmOk'); await t.snap('참여연구원 확인');
    await t.click('#cfYes'); await t.snap('보낼 내용'); await t.click('#cfNo'); await t.snap('고칠게요');
    await t.click('#btnApply'); await t.snap('다시 누르면 고른 값 그대로'); await t.press('일반', '#pm_cats'); await t.key('#pm_cats', 'Enter'); await t.click('#pmAlone'); await t.click('#pmOk'); await t.click('#pmEntNo'); await t.click('#pmOk'); await t.snap('일반·혼자·접대비 없음');
    await t.click('#cfYes'); await t.snap('입력 끝, 새 신청서');
    await t.click('#aManual'); await t.click('#aFold .fold-head'); await t.snap('직접 입력'); await t.set('#a_start', '2026-12-28'); await t.snap('날짜만');
    await t.set('#a_destination', '없는 곳'); await t.snap('장소 없음'); await t.set('#a_destination', '시험'); await t.settle(); await t.key('#a_destination', 'ArrowDown'); await t.key('#a_destination', 'Enter'); await t.snap('장소 고름');
    await t.click('#a_scope_seg input[value=해외]'); await t.snap('해외로 바꿀지'); await t.click('#cfNo'); await t.snap('국내 그대로'); await t.click('#a_scope_seg input[value=해외]'); await t.settle(); await t.click('#cfYes'); await t.snap('해외 신청서');
    await t.click('#aManual'); await t.set('#a_reason', '전시 참관'); await t.set('#a_destination', '라스베가스'); await t.set('#a_purpose', '전시를 봐요.'); await t.set('#a_start', '2027-01-06'); await t.set('#a_end', '2027-01-12'); await t.click('#btnApply'); await t.snap('해외 빈 칸');
    await t.click('#tkGrades [data-g=가]'); await t.snap('등급 고름'); await t.set('#a_air', '1800000'); await t.set('#a_ins', '12000'); await t.set('#a_roam', '0'); await t.snap('견적');
    await t.set('#a_hotel', '900000'); await t.set('#a_uber', '20'); await t.click('#btnApply'); await t.snap('해외 구분'); await t.press('일반', '#pm_cats'); await t.click('#pmOk'); await t.click('#pmAlone'); await t.click('#pmOk'); await t.click('#pmEntNo'); await t.click('#pmOk'); await t.snap('해외 확인'); await t.click('#cfX');
    await t.click('#btnNewApply'); await t.snap('새로 작성'); await t.set('#q_hist', '다음주 화~목 판교 연동 검증, 자차, 김동행이랑 같이'); await t.snap('이전 문장'); await t.set('#q_memo', ''); await t.click('#aManual');
    await t.js(`document.querySelectorAll('#tab-apply details').forEach(d => d.open = true)`); await t.click('#btnPrompt'); await t.snap('메모 없이 프롬프트'); await t.set('#q_memo', '메모'); await t.click('#btnPrompt'); await t.snap('프롬프트 복사');
    await t.set('#aiPaste', '엉뚱한 답'); await t.click('#btnFill'); await t.snap('못 읽는 답');
    await t.set('#aiPaste', '```yaml\nreason: 부산 데모\ndestination: 부산\ndates: {start: 2026-12-21, end: 2026-12-22}\ntransport: {mode: corporate, corporate_car: QM6}\npurpose: 데모\nexpenses:\n  - {item: meal, amount: 10000}\n```'); await t.click('#btnFill'); await t.snap('AI 답 채우기');
  },
};
