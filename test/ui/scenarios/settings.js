'use strict';
// 설정: 저장값 표시 → 고쳐 저장 → AI 키·연결 시험 → 규정 저장(빈 칸은 그대로, 0 은 넣은 값) → 로그아웃·로그인
module.exports = {
  config: { hasCar: true, aiBuiltin: false, aiKeySet: true, aiProvider: 'openai', aiModel: 'm1', aiModelFor: 'openai' },
  api: { '/api/ai/test': () => ({ reply: '준비됐어' }), '/api/gw/login': b => b.pw === 'ok' ? { loggedIn: true, note: '알림 글' } : { loggedIn: false, error: '비밀번호가 달라요' }, '/api/gw/logout': () => ({}), '/api/gw/forget': () => ({}) },
  jobs: { 'gw-profile': {}, 'gw-list': { rows: [], docs: [] } },
  run: async t => {
    await t.click('nav [data-tab=settings]'); await t.snap('설정 열기');
    await t.set('#s_origin', '새 출발지'); await t.set('#s_dept', '소방 로봇 과제'); await t.click('#btnSave'); await t.snap('내 설정 저장');
    await t.set('#s_ai', 'claude_cli'); await t.snap('Claude Code 는 키 칸 없음');
    await t.set('#s_ai', 'anthropic'); await t.set('#s_key', 'test-key'); await t.snap('다른 AI 면 모델 비움');
    await t.click('#btnAiSave'); await t.snap('AI 저장');
    await t.click('#btnAiTest'); await t.snap('연결 시험');
    await t.click('#btnAiClear'); await t.snap('키 삭제');
    await t.set('#s_lunch', '0'); await t.set('#s_dinner', ''); await t.set('#s_fare_margin', '１５,000원'); await t.set('#s_rank', 'exec'); await t.set('#s_car_fuel', 'electric'); await t.set('#s_has_car', 'no'); await t.click('#btnRateSave'); await t.snap('규정 저장');
    await t.click('nav [data-tab=apply]'); await t.click('#aManual'); await t.snap('자차 없음이 신청에 반영');
    await t.click('nav [data-tab=settings]'); await t.snap('다시 열면 저장값');
    await t.click('#btnProfile'); await t.snap('그룹웨어에서 불러오기');
    await t.click('#btnGwForget'); await t.snap('저장된 계정 삭제');
    await t.confirms(false); await t.click('#btnGwLogout'); await t.snap('로그아웃 취소');
    await t.click('#btnGwLogout'); await t.snap('로그아웃');
    await t.set('#lg_id', 'hong'); await t.set('#lg_pw', 'x'); await t.click('#lg_ok'); await t.snap('로그인 실패');
    await t.set('#lg_pw', 'ok'); await t.click('#lg_ok'); await t.snap('로그인');
    await t.click('#btnGwLogout'); await t.click('nav [data-tab=apply]'); await t.click('.trip-view [data-go=trips]'); await t.snap('로그아웃한 채 출장 목록'); await t.set('#lg_id', 'hong'); await t.set('#lg_pw', 'ok'); await t.click('#lg_ok'); await t.snap('로그인하면 보던 목록도 다시 읽음');
  },
};
