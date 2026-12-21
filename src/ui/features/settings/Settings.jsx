import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { rpc, useMeta, getMeta, refreshMeta, saveConfig } from '../../lib/api';
import { num, blank } from '../../lib/format';
import { ui, act, useAction } from '../../lib/ui';
import { useShown, useTabEnter } from '../../lib/router';
import { Btn, RefreshIcon, Row } from '../../components/bits';
import { FUELS, CAR_TYPES, options } from '../../components/options';
import { loadProfile, openLogin, logout, directLogin } from '../../app/session';

const UL = { margin: '4px 0 12px', paddingLeft: 18, lineHeight: 1.7 };
const Foot = ({ id, msg, children }) => <div className="inline" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}><span className="fare" id={id} role="status">{msg}</span>{children}</div>;

const deptsOf = c => [...new Set([c.budgetDept, ...(c.budgetDepts || [])].filter(Boolean))];
const profileOf = c => ({ name: c.name, budgetDept: c.budgetDept || '', defaultOrigin: c.defaultOrigin });
function Profile() {
  const { config: c } = useMeta(), [msg, setMsg] = useState(''), form = useForm({ defaultValues: profileOf(c) }), { register } = form;
  const [depts, setDepts] = useState(() => deptsOf(c));
  useAction('settings.profile', text => { const now = getMeta().config; setDepts(deptsOf(now)); form.reset(profileOf(now)); if (text !== undefined) setMsg(text); });
  useAction('settings.msg', setMsg);
  const save = async v => { await saveConfig({ name: v.name.trim(), budgetDept: v.budgetDept.trim(), defaultOrigin: v.defaultOrigin.trim() }); setMsg('저장됨'); };
  return <div className="card">
    <div className="h2row"><h2>내 설정</h2><Btn small id="btnProfile" title="그룹웨어에서 이름·품의부서·사업코드 목록을 다시 받아와요" onClick={() => loadProfile(true)}><RefreshIcon size={14} /> 그룹웨어에서 불러오기</Btn></div>
    <p className="sub">이 PC에만 저장돼요. 이름과 예산 부서는 그룹웨어에서 받아와요 (바뀌었으면 [그룹웨어에서 불러오기]). 예산 부서는 고를 수 있는 게 여러 개일 때만 바꿀 수 있어요.</p>
    <Row label="이름"><input id="s_name" readOnly placeholder="그룹웨어에 로그인하면 채워져요" {...register('name')} /></Row>
    <Row label="예산 부서">{depts.length > 1 ? <select id="s_dept" {...register('budgetDept')}>{options(depts.map(d => [d]))}</select> : <input id="s_dept_text" readOnly placeholder="그룹웨어에 로그인하면 품의부서로 채워져요" {...register('budgetDept')} />}</Row>
    <Row label="기본 출발지"><input id="s_origin" placeholder="교통비 조회 출발지 (예: 집 주소나 회사 주소)" {...register('defaultOrigin')} /></Row>
    <Foot id="s_msg" msg={msg}><Btn primary id="btnSave" onClick={form.handleSubmit(save)}>저장</Btn></Foot>
  </div>;
}

function Account() {
  const { config: c } = useMeta(), gw = ui.use(s => s.gw), last = useRef(gw);
  if (gw) last.current = gw;   // 확인하는 동안엔 버튼이 그대로
  const on = last.current === 'ok', off = last.current === 'bad';
  return <div className="card">
    <h2>그룹웨어 계정</h2>
    <p className="sub">저장해 두면 앱을 켤 때·입력할 때 로그인이 풀려 있으면 알아서 로그인해요. 비밀번호는 이 PC의 OS 보안 저장소(macOS 키체인 등)로 암호화돼 저장되고 밖으로 나가지 않아요.</p>
    <p className="sub" style={{ marginTop: 6 }}>📮 작업이 실패하거나 자동화가 막혀 직접 손봐야 할 때는 고치는 데 쓰려고 <b>작업 기록·그룹웨어 화면 캡처·화면 HTML</b>이 개발자 슬랙으로 자동 전송돼요 (비밀번호 칸 값은 빼고). 신청·보고·구매의뢰·방문 신청 입력이 잘 끝났을 때도 알려요 — 이때는 작업 이름, 이름·부서·계정, 걸린 시간만 보내요.</p>
    <div className="inline" style={{ gap: 8 }}><span id="s_gw" style={{ flex: 1, color: 'var(--muted)' }}>{c.gwSaved ? `저장된 계정: ${c.gwId} (자동 로그인)` : '저장된 계정 없음'}</span>
      {!on && <Btn id="btnGwLogin" onClick={() => openLogin()}>계정 입력 / 로그인</Btn>}
      {c.gwSaved && <Btn id="btnGwForget" onClick={async () => { await rpc('/api/gw/forget'); refreshMeta(); }}>저장된 계정 삭제</Btn>}
      {!off && <Btn danger id="btnGwLogout" onClick={logout}>로그아웃</Btn>}
      {!on && <Btn id="btnLogin" onClick={directLogin}>그룹웨어 창에서 직접 로그인</Btn>}</div>
  </div>;
}

const modelOf = (c, ai) => c.aiModelFor && c.aiModelFor === ai ? c.aiModel || '' : '';   // 모델은 그 AI 에 저장한 것만
const aiOf = c => { const ai = c.aiProvider || (c.aiBuiltin ? 'gemini' : 'none'); return { ai, model: modelOf(c, ai), paid: c.aiPaid === true }; };
function keyHint(c, ai) {
  const own = c.aiKeySet && !c.aiBuiltin;
  if (own && c.aiProvider && ai !== c.aiProvider && ai !== 'none') return '이 회사의 API 키를 넣어 주세요 (예전 회사 키는 이 회사에 쓰지 않아요)';
  return own ? '저장됨 (바꾸려면 새 키 입력)' : ai === 'gemini' && c.aiBuiltin ? '팀 공용 Gemini 키 사용 중 (개인 키를 넣으면 그게 우선)' : ai === 'none' ? '' : 'API 키 붙여넣기 (필수)';
}
function Ai() {
  const { config: c, providers } = useMeta(), [msg, setMsg] = useState(''), form = useForm({ defaultValues: { ...aiOf(c), key: '' } }), { register, setValue } = form;
  const ai = form.watch('ai'), cli = ai === 'claude_cli';   // Claude Code 는 키 없이 그 PC 로그인으로
  useAction('settings.ai', clear => { form.reset({ ...aiOf(getMeta().config), key: form.getValues('key') }); if (clear) setMsg(''); });   // 치던 키는 남김
  const saveAi = async (patch, text) => { const m = await saveConfig(patch); form.reset({ ...aiOf(m.config), key: '' }); setMsg(text); };
  const save = v => saveAi({ aiProvider: v.ai, aiModel: v.model.trim(), aiPaid: v.ai === 'gemini' && v.paid, ...(v.key.trim() ? { aiKey: v.key.trim() } : {}) }, '저장됨');
  const test = form.handleSubmit(async v => { await save(v); setMsg('확인 중…'); try { setMsg(`연결됨: "${(await rpc('/api/ai/test')).reply}"`); } catch (e) { setMsg(e.message); } });   // 저장 후 테스트: 화면에 고른 AI 로
  return <div className="card">
    <h2>AI 문장 작성 (선택)</h2>
    <p className="sub">한 줄 메모로 사유·목적·보고사항을 써요. <span id="s_ai_note">{c.aiTeamKey ? 'Gemini는 키를 비워 두면 팀 공용 키를 쓰고, Claude·ChatGPT는 개인 키가 있어야 해요.' : '이 실행에는 팀 공용 Gemini 키가 들어 있지 않아요 (설치본에만 내장). Gemini·Claude·ChatGPT 모두 개인 키가 있어야 해요.'}</span></p>
    <ul className="sub" style={UL}>
      <li><b>사용 안 함 (템플릿)</b>: 메모에서 날짜·장소·사유를 골라 정해진 문장에 끼워 넣어요. 바로 되지만 문장이 딱딱하고, 메모가 길면 사유가 어색하게 잘릴 수 있어요.</li>
      <li><b>AI (Gemini 등)</b>: 메모 전체를 읽고 자연스럽게 써요. 몇 초 걸리고, 메모 내용이 AI 회사로 보내져요.</li>
      <li>날짜·경비·교통비 계산은 어느 쪽이든 똑같아요.</li>
    </ul>
    <Row label="AI"><select id="s_ai" {...register('ai', { onChange: e => { setValue('key', ''); setValue('model', modelOf(c, e.target.value)); } })}>{options([['none', '사용 안 함 (템플릿)'], ...Object.entries(providers).map(([k, v]) => [k, v.label])])}</select></Row>
    {!cli && <Row label="API 키"><input id="s_key" type="password" autoComplete="off" placeholder={keyHint(c, ai)} {...register('key')} /></Row>}
    {ai === 'gemini' && (form.watch('key') || (c.aiKeySet && !c.aiBuiltin)) && <Row label="유료 키"><label className="inline" style={{ fontSize: 13, color: 'var(--muted)' }} title="무료 키는 분당 15회라 5초 간격으로 보내요. 팀 공용 키는 늘 무료 기준"><input id="s_ai_paid" type="checkbox" style={{ width: 'auto', margin: 0 }} {...register('paid')} /> 결제를 연결한 키 (요청을 간격 없이 보냄)</label></Row>}
    <Row label="모델"><input id="s_model" placeholder={providers[ai] ? `기본: ${providers[ai].model}` : '비우면 기본 모델'} {...register('model')} /></Row>
    <Foot id="s_ai_msg" msg={msg}>
      {!cli && c.aiKeySet && !c.aiBuiltin && <Btn id="btnAiClear" onClick={() => saveAi({ clearAiKey: true }, '키 삭제됨')}>키 삭제</Btn>}
      <Btn id="btnAiTest" onClick={test}>연결 테스트</Btn>
      <Btn primary id="btnAiSave" onClick={form.handleSubmit(save)}>저장</Btn></Foot>
  </div>;
}

/** 결재 검토 전용 키: 회계 자료는 회사가 결제한 Claude·Gemini API 계정으로만 보냄. 회계팀에게만 보임 */
const RV_AI = { anthropic: ['Claude', 'Claude Console 의 API 키 (sk-ant-…)'], gemini: ['Gemini (결제한 키)', '결제를 연결한 Google AI Studio API 키'], openai: ['ChatGPT', 'OpenAI Platform 의 API 키 (sk-…)'] };
const rvOf = c => ({ key: '', provider: RV_AI[c.reviewProvider] ? c.reviewProvider : 'anthropic', model: c.reviewModel || '' });
function ReviewAi() {
  const { config: c } = useMeta(), on = ui.use(s => s.review), [msg, setMsg] = useState(''), form = useForm({ defaultValues: rvOf(c) }), { register, setValue } = form, pv = form.watch('provider');
  if (!on) return null;
  const save = async v => { const m = await saveConfig({ reviewProvider: v.provider, reviewModel: v.model.trim(), ...(v.key.trim() ? { reviewKey: v.key.trim() } : {}) }); form.reset(rvOf(m.config)); setMsg('저장됨'); };
  const test = form.handleSubmit(async v => { await save(v); setMsg('확인 중…'); try { setMsg(`연결됨: "${(await rpc('/api/review/ai-test')).reply}"`); } catch (e) { setMsg(e.message); } });
  return <div className="card">
    <h2>결재 검토 AI</h2>
    <p className="sub">AI 결재 검토는 위의 문장 작성 AI 와 따로, 회사가 결제한 Claude·Gemini·ChatGPT API 키로만 해요. 회계 자료를 팀 공용 무료 키나 개인 구독 계정으로 보내지 않아요 (Gemini 무료 등급은 보낸 내용을 Google 이 학습에 쓸 수 있어요).</p>
    <Row label="AI"><select id="s_rv_ai" {...register('provider', { onChange: () => { setValue('key', ''); setValue('model', ''); } })}>{options(Object.entries(RV_AI).map(([k, [label]]) => [k, label]))}</select></Row>
    <Row label="API 키"><input id="s_rv_key" type="password" autoComplete="off" placeholder={c.reviewKeySet && pv === rvOf(c).provider ? '저장됨 (바꾸려면 새 키 입력)' : RV_AI[pv][1]} {...register('key')} /></Row>
    <Row label="모델"><input id="s_rv_model" placeholder={`기본: ${(c.reviewModels || {})[pv] || ''}`} {...register('model')} /></Row>
    <Foot id="s_rv_msg" msg={msg}>
      {c.reviewKeySet && <Btn id="btnRvClear" onClick={async () => { await saveConfig({ clearReviewKey: true }); setMsg('키 삭제됨'); }}>키 삭제</Btn>}
      <Btn id="btnRvTest" onClick={test}>연결 테스트</Btn>
      <Btn primary id="btnRvSave" onClick={form.handleSubmit(save)}>저장</Btn></Foot>
  </div>;
}

const RATES = ['lodgingPerNight', 'fareMargin', 'breakfast', 'lunch', 'dinner'];
const ratesOf = c => ({ ...Object.fromEntries(RATES.map(k => [k, String(c.rates[k] ?? 20000)])), rank: c.rank || 'staff', carFuel: c.carFuel || 'gasoline', carType: c.carType || '1', hasCar: c.hasCar === false ? 'no' : 'yes' });
function Rates() {
  const { config: c } = useMeta(), [msg, setMsg] = useState(''), form = useForm({ defaultValues: ratesOf(c) }), { register } = form, carTouched = useRef(false);
  useAction('settings.rates', clear => { form.reset(ratesOf(getMeta().config)); carTouched.current = false; if (clear) setMsg(''); });
  const save = async ({ rank, carFuel, carType, hasCar, ...r }) => {
    const rates = { ...c.rates }; RATES.forEach(k => { if (!blank(r[k])) rates[k] = num(r[k]); });   // 비운 칸은 그대로, 0 은 넣은 값
    await saveConfig({ rates, rank, carFuel, carType, ...(c.hasCar != null || carTouched.current ? { hasCar: hasCar === 'yes' } : {}) });   // 자차를 아직 안 물어봤으면 저장이 대신 답하지 않게
    setMsg('저장됨');
  };
  const money = (id, k, title) => <input id={id} inputMode="numeric" title={title} {...register(k)} />;
  return <div className="card">
    <h2>출장비 규정 (국내)</h2>
    <p className="sub">신청서 경비를 자동으로 계산할 때 쓰는 금액이에요.</p>
    <ul className="sub" style={UL}>
      <li><b>숙박비</b> = 1박 금액 × 잔 날 수. 예) 10/20~10/22 출장이면 2박</li>
      <li><b>교통비</b> = 네이버 지도 왕복 + 여유분 (자차·대중교통 신청 때만, 보고서는 실제 금액). 자차 유류대는 내 차 연료·연비 8km/L 로 조회한 지도 캡처가 증빙 (전기차는 네이버 기본 연비)</li>
      <li><b>식대</b> (출장여비지급규정) — 당일: 점심만, 7시 이전(정각 포함) 출발이면 아침, 20시 넘어 복귀면 저녁, 13시 넘어 출발이면 점심 빼요</li>
      <li>1박 이상: 첫날 점심·저녁 (13시 넘어 출발이면 저녁만), 중간 날 아침·점심·저녁, 마지막 날 아침·점심 (20시 넘어 복귀면 저녁도)</li>
      <li><b>임원</b>은 숙박 1박 350,000원 한도, 해외는 일비 없이 실비예요</li>
    </ul>
    <div className="rates">
      <div><label>직급</label><select id="s_rank" {...register('rank')}>{options([['staff', '부장 이하'], ['exec', '임원']])}</select></div>
      <div><label>자차</label><select id="s_has_car" title="자차가 없으면 출장 신청에서 자차를 못 고르고 대중교통이 기본이에요" {...register('hasCar', { onChange: () => { carTouched.current = true; } })}>{options([['yes', '있음'], ['no', '없음']])}</select></div>
      <div><label>내 차 연료 (자차)</label><select id="s_car_fuel" title="자차 유류대를 네이버 지도에서 이 연료로 조회해요 (휘발유·경유·LPG 는 연비 8km/L, 전기는 네이버 기본 전비)" {...register('carFuel')}>{options(FUELS)}</select></div>
      <div><label>내 차 차종</label><select id="s_car_type" {...register('carType')}>{options(CAR_TYPES)}</select></div>
      <div><label>숙박 1박</label>{money('s_lodging', 'lodgingPerNight')}</div>
      <div><label>교통비 여유분</label>{money('s_fare_margin', 'fareMargin', '자차·대중교통 신청 때 네이버 지도 왕복 금액에 더해요')}</div>
      <div><label>아침</label>{money('s_breakfast', 'breakfast')}</div>
      <div><label>점심</label>{money('s_lunch', 'lunch')}</div>
      <div><label>저녁</label>{money('s_dinner', 'dinner')}</div>
    </div>
    <Foot id="s_rate_msg" msg={msg}><Btn primary id="btnRateSave" onClick={form.handleSubmit(save)}>저장</Btn></Foot>
  </div>;
}

export default function Settings() {
  const shown = useShown('settings');
  const render = (text, clear) => { act('settings.profile', text); act('settings.ai', clear); act('settings.rates', clear); };
  useAction('settings.render', render);
  useTabEnter('settings', async () => { render('', true); await refreshMeta(); render(); });
  return <section id="tab-settings" className={shown ? undefined : 'hidden'}><Profile /><Account /><Ai /><ReviewAi /><Rates /></section>;
}
