import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { rpc, getMeta } from '../../lib/api';
import { runJob, alertErr } from '../../lib/job';
import { confirmSubmit } from '../../lib/dialog';
import { markNeed, useFields } from '../../lib/form';
import { blank, list, moneyText, num } from '../../lib/format';
import { goTab } from '../../lib/router';
import { focusNow, setFold, saveHist, sparkle, useReveal } from '../../lib/ui';

const OV = { air: '', hotel: '', uber: '', roam: '', ins: '' }, RATE = { rate: '', rateDate: '', rateShot: '' }, FARE = { fare: '', fareShot: '', fareDesc: null };
const EMPTY = { scope: '국내', reason: '', destination: '', start: '', startTime: '', end: '', endTime: '', category: '', project: '', companions: '', companionPurpose: '', purpose: '', grade: '', mode: '', car: '', from: '', to: '', place: null, mealPlan: '', exps: [], ...OV, ...RATE, ...FARE };
const NEED = { 교통편: ['mode'], '국가 등급': ['grade'], 환율: ['rate'], 항공권: ['air'], 날짜: ['start', 'end'], '출발 시각': ['startTime'], '복귀 시각': ['endTime'], 출장지: ['destination'], 사유: ['reason'], 교통비: ['fare'], 과제명: ['project'], 동행목적: ['companionPurpose'], 출장목적: ['purpose'] };
const LOCAL_RULED = ['domestic_lodging', 'meal'], OV_RULED = ['airfare', 'overseas_per_diem', 'overseas_lodging', 'overseas_transport', 'travel_etc', ...LOCAL_RULED];

export const isOv = v => v.scope === '해외';
const rateOf = v => Number(String(v.rate).replace(/,/g, '')) || 0;
const uberDefault = () => String(getMeta().config.rates?.uberUsdPerDay || '');
/** 경비 줄 → 화면 값. user: added 직접 추가 · edited 금액을 고침 · kept 반려된 신청에서 불러옴 (모두 규정 재계산이 덮지 않음) */
const toRow = (e, user = '') => ({ item: e.item || 'domestic_lodging', amount: moneyText(e.amount), memo: e.memo || '', user });
export const readRows = rows => rows.filter(r => !blank(r.amount)).map(r => ({ item: r.item, amount: num(r.amount), memo: r.memo.trim() }));   // 금액을 비운 줄만 뺌. 0원은 넣은 값
/** 신청 교통비 = 지도 왕복(자차·대중교통만) + 여유분(교통비가 있을 때만 — 엔진 runApply 와 같은 규칙) */
export function fareParts(v) { const fare = !isOv(v) && (v.mode === 'car' || v.mode === 'transit') ? num(v.fare) : 0; return { fare, margin: fare ? getMeta().config.rates.fareMargin || 0 : 0 }; }
/** 로밍·보험은 같은 과목이라 적요로 나눔 */
const kindOf = r => r.item === 'travel_etc' ? `${r.item}:${/보험/.test(r.memo) ? 'ins' : 'roam'}` : r.item;

/** 출장 신청서 상태와 동작 */
export function useApply() {
  const form = useForm({ defaultValues: { ...EMPTY, q: '', from: getMeta().config.defaultOrigin || '' } }), { getValues, setValue } = form;
  const v = useWatch({ control: form.control }), rows = useFieldArray({ control: form.control, name: 'exps' }), fields = useFields(form), view = useReveal();
  const [status, setStatus] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const quickSeq = useRef(0), timer = useRef(null), lastOrigin = useRef(getMeta().config.defaultOrigin || '');   // quickSeq: AI 가 늦게 답하는 사이 새로 쓰기 시작하면 늦은 답을 버림
  const put = o => Object.entries(o).forEach(([k, x]) => setValue(k, x));
  useEffect(() => setErr(''), [v]);   // 무엇이든 고치면 지난 오류 글은 지움

  /* ---------- 교통비 ---------- */
  const placeValid = () => { const { place, destination } = getValues(); return !!(place?.lng && destination.includes(place.name)); };   // 출장지 글자를 바꾸면 무효
  const byMap = () => { const x = getValues(); return !isOv(x) && (x.mode === 'car' || x.mode === 'transit'); };
  const route = () => { const x = getValues(); return { mode: isOv(x) ? 'overseas' : x.mode || undefined, to: x.to.trim() || x.destination.trim(), from: x.from.trim(), place: placeValid() ? x.place : null }; };
  function setFare(r, label = '') {
    if (!r || r.total == null || r.total === '') return;
    if (r.mode && r.mode !== getValues('mode')) return;   // 조회하는 동안 교통편을 바꿈
    if (r.query && r.query !== route().to) put({ to: r.query, destination: r.query });   // 조회 중에 출장지를 고쳐 줌
    setDestination(r.place);
    if (r.place?.lng) setValue('place', r.place);
    put({ fare: moneyText(r.total), fareShot: r.screenshot || '', fareDesc: { text: r.describe, label } });
  }
  /** 지도에서 찾은 도착지로 출장지 칸 채우기: 검색어 그대로면 '정식 이름 (주소)', 주소가 없으면 뒤에 (주소) */
  function setDestination(place) {
    if (!place?.address) return;
    const cur = getValues('destination').trim(), term = getValues('to').trim() || cur;
    if (/\d/.test(cur) && /(시|군|구|로|길)\s/.test(cur)) return;   // 이미 주소가 들어 있음
    if (!getValues('to').trim() && term) setValue('to', term);   // 찾힌 검색어를 남김 — 다음 조회가 '이름 (주소)' 로 찾다 못 찾았음
    setValue('destination', !cur || cur === term ? `${place.name} (${place.address})` : `${cur} (${place.address})`); fields.clear('destination');
  }
  function lookupFare(force) {
    const { mode, to, from, place } = route();
    if (mode === 'corporate' || !to) return;
    runJob('교통비 조회 (네이버 지도)', '/api/job/fare', { mode, to, from, place, force }, r => setFare(r, r?.source === 'cache' ? '(최근 30일 내 조회값)' : ''));
  }
  const dropFare = more => put({ ...FARE, ...more });   // 경로가 바뀌면 옛 교통비·캡처는 무효
  const refare = () => { if (byMap()) lookupFare(false); };
  const onMode = () => { dropFare(); lookupFare(false); };
  const pickMode = mode => { if (getValues('mode') === mode) return; setValue('mode', mode); fields.clear('mode'); onMode(); };
  const pickPlace = pl => { put({ place: pl, destination: pl.address ? `${pl.name} (${pl.address})` : pl.name, to: pl.name }); fields.clear('destination'); if (byMap()) lookupFare(true); };
  /** 자차가 없으면 자차는 못 고르고 대중교통이 기본 */
  const carRule = () => { const x = getValues(); if (getMeta().config.hasCar === false && !isOv(x) && (!x.mode || x.mode === 'car')) pickMode('transit'); };
  /** 출발지가 비었거나 예전 기본값 그대로면 새 기본 출발지로 */
  const syncOrigin = () => { const now = getMeta().config.defaultOrigin || '', cur = getValues('from').trim(); if ((!cur || cur === lastOrigin.current) && cur !== now) { setValue('from', now); if (cur) dropFare(); } lastOrigin.current = now; };

  /* ---------- 경비 (규정 계산) ---------- */
  /** 규정으로 계산한 줄만 새 값으로. 사람이 고친 과목은 규정 줄을 다시 넣지 않음 */
  function replaceRuled(ruled, expenses) {
    const old = getValues('exps'), edited = new Set(old.filter(r => r.user === 'edited' || r.user === 'kept').map(kindOf));
    rows.replace([...expenses.map(e => toRow(e)).filter(r => !edited.has(kindOf(r))), ...old.filter(r => r.user || !ruled.includes(r.item))]);
  }
  const showMeals = m => setValue('mealPlan', m?.summary ? `식대 내역: ${m.summary}${m.timed ? '' : '  (출발·복귀 시각을 넣으면 첫날·마지막 날 끼니를 정확히 계산해요)'}` : '');
  async function recalc() {
    const x = getValues(), { start } = x, end = x.end || start;
    if (isOv(x)) {
      const rate = rateOf(x); if (!start || !x.grade || !(rate > 0)) return;
      const t = k => blank(x[k]) ? '' : x[k];
      const r = await rpc('/api/overseas-expenses', { start, end, grade: x.grade, rate, airfare: t('air'), lodging: t('hotel'), uber: t('uber'), roaming: t('roam'), insurance: t('ins') });
      replaceRuled(OV_RULED, r.expenses);
      setValue('mealPlan', `해외 ${r.nights}박 ${r.days}일 · ${x.grade} 등급 ${r.perDiem ? `일비 $${r.perDiem}/일` : '일비 없음(식대 실비)'}${blank(x.hotel) ? ` · 숙박은 한도 $${r.lodgingCap}/박으로 계산 (견적이 있으면 숙박 칸에 넣으세요)` : ''}`);
      return;
    }
    if (!start) return;
    const r = await rpc('/api/expenses', { start, end, start_time: x.startTime, end_time: x.endTime, reason: x.reason.trim() });
    replaceRuled([...LOCAL_RULED, ...r.expenses.map(e => e.item)], r.expenses); showMeals(r);
  }
  /** 날짜·시각·견적을 고치면 잠깐 뒤 다시 계산. 불러온 숙박·식대 줄도 규정대로 돌아감 */
  function recalcSoon() {
    getValues('exps').forEach((r, i) => { if (r.user === 'kept' && OV_RULED.includes(r.item)) setValue(`exps.${i}.user`, ''); });
    clearTimeout(timer.current); timer.current = setTimeout(() => { timer.current = null; recalc(); }, 300);
  }
  const flushRecalc = async () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; await recalc(); } };
  /** 날짜만 넣고 시각을 비우면 9시 출발·18시 복귀 (엔진 rules.DEFAULT_TIMES 와 같게) */
  const defaultTimes = () => { const x = getValues(); if (x.start && !x.startTime) setValue('startTime', '09:00'); if ((x.end || x.start) && !x.endTime) setValue('endTime', '18:00'); };

  /* ---------- 환율: 한국수출입은행 → 값 + 결재 첨부용 조회 결과 이미지 ---------- */
  const setRate = r => put({ rate: r.rate ? Number(r.rate).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '', rateDate: r.date || '', rateShot: r.screenshot || '' });
  const [rating, setRating] = useState(false);
  async function lookupRate() {
    if (!getMeta().config.fxKeySet) return alertErr('환율 API 키가 들어 있지 않은 버전이에요. 관리자에게 알려 주세요.');
    setRating(true);
    try { setRate(await rpc('/api/fx/rate')); fields.clear('rate'); recalc(); } catch (e) { alertErr(e.message); } finally { setRating(false); }
  }

  /* ---------- 채우기·비우기 ---------- */
  function fill(d) {
    const dt = d.dates || d, t = d.transport || {}, ov = d.scope === '해외' || t.mode === 'overseas';
    sparkle('#tab-apply', () => form.reset({ ...EMPTY, q: getValues('q'), reason: d.reason || '', destination: d.destination || '', start: dt.start || '', end: dt.end || '', startTime: dt.start_time || '', endTime: dt.end_time || '',
      category: d.category || '', project: d.project || '', companions: (d.companions || []).join(', '), companionPurpose: d.companion_purpose || '', purpose: d.purpose || '', scope: ov ? '해외' : '국내', grade: d.grade || d.overseas?.grade || '',
      mode: t.mode && t.mode !== 'overseas' ? t.mode : '', car: t.corporate_car || '', to: t.to || '', from: t.from || getMeta().config.defaultOrigin || '', place: t.place?.lng ? t.place : null, fare: moneyText(t.total), fareShot: t.screenshot || '', uber: ov ? uberDefault() : '',
      exps: (d.expenses || []).filter(e => e.item !== 'domestic_transport').map(e => toRow(e)) }));
    defaultTimes();
    if (d.rate) setRate({ rate: d.rate, date: d.rate_date, screenshot: d.rate_shot });
    if (ov) { recalc(); if (!d.rate && getMeta().config.fxKeySet) lookupRate(); }   // 환율은 신청일 것이라 없으면 새로 조회
    carRule();
    if (d.reason || d.destination || dt.start) view.reveal();
  }
  function reset(scope = '국내') {
    quickSeq.current++; setFold('aFold', false); fill({});
    put({ q: '', scope }); form.clearErrors(); setStatus(null); setErr(''); view.fold();
  }
  const need = missing => markNeed(form, missing.flatMap(m => NEED[m] || []));

  /** 국내 ↔ 해외 = 다른 신청서. 쓰던 게 있으면 묻고 새로 작성 */
  async function onScope() {
    const x = getValues(), now = x.scope;
    if ([x.q, x.reason, x.destination, x.start, x.purpose, x.companions].some(s => !blank(s)) || x.exps.length) {
      if (!await confirmSubmit({ title: `${now} 출장으로 새로 작성할까요?`, body: <p className="sub">국내 출장과 해외 출장은 신청서가 달라요. 바꾸면 지금까지 입력한 내용이 모두 지워지고 {now} 출장으로 새로 작성해요.</p>, yes: '새로 작성' })) return setValue('scope', now === '해외' ? '국내' : '해외');
      reset(now);
    }
    if (now === '해외') { if (!getValues('uber')) setValue('uber', uberDefault()); if (!getValues('rate') && getMeta().config.fxKeySet) lookupRate(); }
  }

  /* ---------- 한 줄 자동 작성 ---------- */
  async function quick() {
    const memo = getValues('q').trim(), seq = ++quickSeq.current;
    if (!memo) return focusNow('#q_memo');
    saveHist('q_hist', memo); setBusy(true); setStatus('작성 중…');
    try {
      const r = await rpc('/api/quick', { memo }); if (seq !== quickSeq.current) return;
      fill(r.data); need(r.missing); showMeals(r.meals);
      setStatus(<><b>{r.source === 'template' ? '템플릿으로 작성' : `${r.source}로 작성`}</b>{r.missing.length ? ` · 확인 필요: ${r.missing.join(', ')} (주황색 칸)` : ' · 내용 확인 후 [그룹웨어에 입력하기]를 누르세요'}{r.note ? ` · ${r.note}` : ''}{r.source === 'template' && !getMeta().config.aiKeySet ? ' · 설정에서 AI 키를 넣으면 문장이 더 자연스러워져요' : ''}</>);
      if (r.fare) setFare(r.fare, '(최근 30일 내 조회값)');
      else if (['car', 'transit'].includes(r.data.transport.mode) && r.data.transport.to && !r.missing.includes('출장지')) lookupFare(false);
    } catch (e) { setStatus(e.message); } finally { setBusy(false); }
  }
  /** 지난 신청 불러오기. keep: 반려된 신청을 그대로 고쳐 올림 */
  async function repeat(id, keep) {
    const { data } = await rpc('/api/repeat', { id, keep });
    goTab('apply'); quickSeq.current++; fill(data); need(keep ? [] : ['날짜']);
    if (keep) {
      if (isOv(getValues())) getValues('exps').forEach(({ item, memo, amount }) => {   // 저장된 견적 줄을 입력칸으로 되살림
        if (item === 'airfare') setValue('air', amount); else if (item === 'overseas_lodging' && !/한도/.test(memo)) setValue('hotel', amount);
        else if (item === 'travel_etc') setValue(/보험/.test(memo) ? 'ins' : 'roam', amount); else if (item === 'overseas_transport') { const u = /\$([\d.]+)\s*x/.exec(memo); if (u) setValue('uber', u[1]); }
      });
      rows.replace(getValues('exps').map(r => ({ ...r, user: 'kept' }))); recalc();
    }
    setStatus(keep ? '반려된 신청을 그대로 불러왔어요. 반려 사유대로 고친 뒤 [그룹웨어에 입력하기]를 누르세요. 반려된 품의는 목록에서 [삭제]로 지울 수 있어요.' : '지난 출장 내용을 불러왔어요. 날짜만 고르면 경비는 규정대로 다시 계산돼요.');
    focusNow('#a_start'); lookupFare(false);
  }

  /** 엔진에 보낼 신청 내용 */
  function data() {
    const x = getValues(), ov = isOv(x), { mode, to, from, place } = route(), map = mode === 'car' || mode === 'transit';
    return {
      reason: x.reason.trim(), destination: x.destination.trim(), dates: { start: x.start, end: x.end || x.start, start_time: x.startTime, end_time: x.endTime },
      scope: x.scope, grade: ov ? x.grade : '', rate: ov ? rateOf(x) : 0, rate_date: ov ? x.rateDate : '', rate_shot: ov ? x.rateShot : '', category: x.category || undefined, project: x.project.trim(),
      transport: { mode, ...(mode === 'corporate' ? x.car && { corporate_car: x.car } : !ov && { to, from, ...(place && { place }) }), ...(map && x.fare && { total: num(x.fare) }), ...(map && x.fareShot && { screenshot: x.fareShot }) },
      companions: list(x.companions), companion_purpose: x.companionPurpose.trim(), purpose: x.purpose.trim(), expenses: readRows(x.exps),
    };
  }
  return { form, v, rows, ...fields, needCls: fields.need, view, status, err, setErr, busy, rating, quick, quickSeq, reset, fill, repeat, data, need, put, setFare, lookupFare, dropFare, refare, onMode, pickMode, pickPlace, placeValid, carRule, syncOrigin, recalc, recalcSoon, flushRecalc, defaultTimes, lookupRate, onScope };
}
