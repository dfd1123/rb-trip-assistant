import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { rpc, getMeta, refreshMeta, saveConfig, setGw } from '../lib/api';
import { jobUi, runJob, whenGwFree, alertErr } from '../lib/job';
import { dialogs, openDialog, Modal } from '../lib/dialog';
import { ui, act } from '../lib/ui';
import { currentTab } from '../lib/router';
import { Btn, Row } from '../components/bits';
import { FUELS, CAR_TYPES, options } from '../components/options';

/* ---------- 그룹웨어 로그인 ---------- */
let checkedAt = 0, typedId = '';
export const loginStale = () => Date.now() - checkedAt > 20 * 60 * 1000;
export const loginShown = () => dialogs.get().list.some(d => d.View === LoginDialog);

/** 그룹웨어에서 이름·품의부서·사업코드 목록. onEnd: 성공·실패 상관없이 끝나면 */
export const loadProfile = (force, onEnd = null) => runJob('내 정보 불러오기', '/api/job/gw-profile', { force }, async () => { await refreshMeta(); act('settings.render', '그룹웨어에서 불러왔어요'); }, { quiet: true, onEnd });

export async function checkGw(openIfNeeded = true) {
  ui.set({ gw: '' });
  const mine = !jobUi.get().dim;   // 작업이 가리는 중이면 그쪽이 관리
  if (mine) jobUi.set({ dim: true, what: '그룹웨어 로그인 상태를 확인 중이에요', step: '잠시만 기다려 주세요', pen: '🔍' });
  const st = await rpc('/api/gw/status').catch(e => ({ loggedIn: false, error: e.message }));
  if (mine) jobUi.set({ dim: false });
  checkedAt = Date.now();
  setLogin(st.loggedIn);
  const c = getMeta().config;
  if (st.loggedIn && (!c.name || !c.budgetDept || !(c.budgetDepts || []).length)) setTimeout(() => loadProfile(false), 300);   // 처음 깐 PC
  if (!st.loggedIn && openIfNeeded) openLogin(st.failed ? '저장된 계정으로 로그인하지 못했어요. 비밀번호가 바뀌었다면 다시 입력해 주세요.' : '');
  return st;
}
function setLogin(ok, again) { ui.set({ gw: ok ? 'ok' : 'bad' }); if (ok) afterLogin(again); }

let firstLoginDone = false, loginNo = 0;   // loginNo: 로그아웃하면 하던 afterLogin 을 그만둠
/** 로그인되면 한 번만. again: 방금 로그인함 → 보고 있는 목록도 다시 읽음 */
async function afterLogin(again) {
  if (firstLoginDone) return;
  firstLoginDone = true;
  const no = ++loginNo;
  await whenGwFree(); if (no !== loginNo) return;
  const c = (await refreshMeta()).config, who = c.lastLoginId || c.gwId, other = !!(who && c.profileOf && who.toLowerCase() !== String(c.profileOf).toLowerCase());
  if (!c.name || !c.budgetDept || other) await new Promise(done => runJob('내 정보 불러오기', '/api/job/gw-profile', { force: other }, async () => { await refreshMeta(); act('settings.render'); }, { quiet: true, onEnd: done }));
  if (no !== loginNo) return;
  if (getMeta().config.hasCar == null) openDialog(CarDialog);
  if (again && currentTab() !== 'review') { await whenGwFree(); if (no !== loginNo) return; act('refresh.' + currentTab()); }   // 내 정보 다음에 — 같이 시작하면 하나가 건너뛰어짐
  await whenGwFree(); if (no === loginNo) act('review.load');
}

export const directLogin = () => runJob('로그인 확인', '/api/job/login', {}, () => checkGw(false));
export function openLogin(msg = '') { if (!loginShown()) openDialog(LoginDialog, { msg }); }
export async function logout() {
  if (!confirm('그룹웨어에서 로그아웃할까요?\n\n로그인 정보와 저장된 비밀번호, 내 정보(이름·예산 부서)가 지워져요. 다시 로그인하면 그룹웨어에서 새로 받아와요.')) return;
  loginNo++; act('review.reset');   // 먼저 비움: 멈춘 AI 검토·하던 불러오기가 로그아웃 도중 다시 시작하지 않게
  try { await rpc('/api/gw/logout'); } catch (e) { act('review.load'); return alertErr(e.message); }
  setGw(null); await refreshMeta(); setLogin(false);
  firstLoginDone = false;
  act('settings.render', '로그아웃했어요');
  openLogin('로그아웃했어요. 다시 로그인해 주세요.');
}

function LoginDialog({ msg, close }) {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm({ defaultValues: { id: typedId || getMeta().config.gwId || '', pw: '', save: true } });
  const [err, setErr] = useState(msg), hasId = !!(typedId || getMeta().config.gwId);
  const submit = async v => {
    setErr(''); typedId = v.id;
    try {
      const r = await rpc('/api/gw/login', v);
      if (!r.loggedIn) return setErr(r.error);
      close(); firstLoginDone = false; act('review.reset'); setLogin(true, true);   // 다른 계정일 수 있어 내 정보 확인을 다시
      await refreshMeta(); if (r.note) alertErr(r.note);
    } catch (e) { setErr(e.message); }
  };
  return <div id="loginModal" className="on" role="dialog" aria-modal="true"><form className="box" id="loginForm" autoComplete="off" onSubmit={handleSubmit(submit)}>
    <h2>그룹웨어 로그인</h2>
    <p className="sub" id="lg_sub" style={{ margin: 0 }}>아마란스 로그인이 필요해요. 입력하면 앱이 대신 로그인해요.</p>
    <input id="lg_id" placeholder="아이디" autoComplete="username" autoFocus={!hasId} {...register('id')} />
    <input id="lg_pw" type="password" placeholder="비밀번호" autoComplete="current-password" autoFocus={hasId} {...register('pw')} />
    <label className="inline" style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--muted)' }}><input type="checkbox" id="lg_save" style={{ width: 'auto', margin: 0 }} {...register('save')} /> 이 PC에 저장해서 다음부터 자동 로그인 (암호화)</label>
    <div className="err" id="lg_err" role="alert">{err}</div>
    <Btn primary type="submit" id="lg_ok" style={{ width: '100%', marginTop: 12 }} disabled={isSubmitting}>{isSubmitting ? '로그인 중…' : '로그인'}</Btn>
    <div className="inline" style={{ justifyContent: 'space-between', marginTop: 8 }}>
      <Btn small id="lg_manual" onClick={() => { close(); directLogin(); }}>그룹웨어 창에서 직접 로그인</Btn>
      <Btn small id="lg_close" onClick={() => close()}>나중에</Btn></div>
  </form></div>;
}

/* ---------- 자차가 있나요? (첫 로그인 때 한 번) ---------- */
function CarDialog({ close }) {
  const c = getMeta().config, [pick, setPick] = useState(false);
  const { register, getValues } = useForm({ defaultValues: { carFuel: c.carFuel || 'gasoline', carType: c.carType || '1' } });
  const save = async patch => { close(); await saveConfig(patch); act('settings.render'); };
  return <Modal id="carModal" title="🚗 자차가 있나요?" width={520} footStyle={{ justifyContent: 'flex-end' }} foot={<>
    <Btn id="carNo" onClick={() => save({ hasCar: false })}>{pick ? '자차 없어요' : '없어요'}</Btn>
    <Btn primary id="carYes" onClick={() => pick ? save({ hasCar: true, ...getValues() }) : setPick(true)}>{pick ? '저장' : '있어요'}</Btn></>}>
    <p className="sub" style={{ margin: '0 0 12px' }}>자차로 출장 가면 네이버 지도에서 내 차 기준(휘발유·경유·LPG 는 연비 8km/L, 전기는 네이버 기본 전비)으로 유류대를 조회해 증빙으로 써요. 나중에 설정에서 바꿀 수 있어요.</p>
    <div id="carPick" className={pick ? undefined : 'hidden'}>
      <Row label="연료"><select id="car_fuel" {...register('carFuel')}>{options(FUELS)}</select></Row>
      <Row label="차종"><select id="car_type" {...register('carType')}>{options(CAR_TYPES)}</select></Row>
    </div>
  </Modal>;
}
