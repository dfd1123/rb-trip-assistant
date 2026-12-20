import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { rpc } from '../../lib/api';
import { runJob, alertErr } from '../../lib/job';
import { confirmNoProof, openDialog } from '../../lib/dialog';
import { baseName, blank, list, num } from '../../lib/format';
import { useFields } from '../../lib/form';
import { setFold, sparkle, useReveal } from '../../lib/ui';
import { go, useShown, useSub } from '../../lib/router';
import { MealDialog } from './MealDialog';
import { capMeal, claimable, fromRow, guessNoVat, guessPeople, isFuel, overMeal, toRow, withPeople } from './rows';
import { loadTrips } from './list';

const FIELDS = ['period', 'destination', 'visit_org', 'purpose', 'report'];
const EMPTY = { memo: '', files: [], category: '', project: '', fund: '', period: '', destination: '', visit_org: '', companions: '', purpose: '', report: '', sched: [], exps: [], attachments: [], transport: null };
const PROOF = /\.(png|jpe?g|jfif|gif|webp|bmp|tiff?|pdf)$/i;   // 엔진 rules.PROOF_EXT 와 같게

/** 출장보고서 상태와 동작. 주소 #/trips/<출장> 의 보고서를 연다 */
export function useReport() {
  const form = useForm({ defaultValues: EMPTY }), { getValues, setValue, setError } = form, v = useWatch({ control: form.control });
  const exps = useFieldArray({ control: form.control, name: 'exps' }), sched = useFieldArray({ control: form.control, name: 'sched' }), fields = useFields(form), view = useReveal();
  const [doc, setDoc] = useState(null), [status, setStatus] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const cur = useRef(null), want = useSub('trips'), wanted = useRef(''), shown = useShown('trips');   // cur: 화면에 채운 출장 {id, draft, prompt, sub}
  const open = !!doc && doc.id === want, mode = () => getValues('transport')?.mode, is = id => cur.current?.id === id;

  /* ---------- 열기·저장 ---------- */
  useEffect(() => { wanted.current = want; if (want) load(want).catch(e => { alertErr(e.message); go('trips', '', { replace: true }); }); }, [want]);
  async function load(id) {
    const still = () => wanted.current === id, t = (await loadTrips()).find(x => x.id === id);   // still: 기다리는 사이 다른 출장을 열지 않았는지
    if (t?.gwReport && !t.report) return runJob('보고서 불러오기', '/api/job/report-load', { id }, async res => {   // 이 PC 엔 내용이 없고 그룹웨어에 보고 품의가 있음 → 경비를 그룹웨어에서
      const r = await rpc('/api/draft', { id }); if (still()) show(id, { ...r, draft: res.draft }, res.fromGw ? ` · 그룹웨어 보고 품의에서 경비 ${res.fromGw}줄을 불러왔어요. 증빙과 보고사항은 다시 넣어 주세요` : '');
    }, { quiet: true, userAction: true, onSkip: () => go('trips', '', { replace: true }) });
    const r = await rpc('/api/draft', { id }); if (still()) show(id, r);
  }
  function show(id, { draft, prompt, resumed }, extra = '') {
    setFold('rFold', false);
    if (!is(id)) { form.reset(EMPTY); setErr(''); }   // 다른 출장이면 앞 출장의 영수증·메모를 비움
    cur.current = { id, draft, prompt, sub: `신청 ID ${id}${resumed ? ' · 전에 작성하던 보고서를 불러왔어요' : ''}${extra}` };
    fill(draft); sync(); setDoc(cur.current); view.fold();
    if (resumed) { view.reveal(); maybeFuel(); }   // 처음 쓰는 보고서는 영수증·한 줄 칸만
  }
  function fill(d) {
    sparkle('#reportView', () => {
      form.reset({ ...EMPTY, memo: getValues('memo'), files: getValues('files'), category: d.category || '', project: d.project || '', fund: d.fund || '', ...Object.fromEntries(FIELDS.map(k => [k, d[k] || ''])), companions: (d.companions || []).join(', '),
        sched: (d.schedule || []).map(r => ({ date: r.date || '', place: r.place || '', detail: r.detail || '', est: !!r.est })), exps: (d.expenses || []).map(toRow), attachments: d.attachments || [], transport: d.transport || null });
    });
  }
  /** 엔진에 보낼 보고서. all: 금액을 비운 줄도 (화면을 다시 채우거나 저장할 때 — 못 읽은 영수증 줄과 증빙이 남게) */
  function data(all = false) {
    const x = getValues();
    return { ...cur.current.draft, category: x.category, fund: x.fund, project: x.project, ...Object.fromEntries(FIELDS.map(k => [k, x[k].trim()])), companions: list(x.companions),
      schedule: x.sched.map(({ date, place, detail, est }) => ({ date: date.trim(), place: place.trim(), detail: detail.trim(), ...(est && { est }) })), expenses: x.exps.map(fromRow).filter(e => all || e.amount !== ''), attachments: x.attachments, transport: x.transport };
  }
  /** 쓰던 보고서 저장. 자동 작성 전(한 줄 칸만 보임)은 저장 안 함 — 다시 열 때 빈 보고서가 '작성하던 것'으로 펼쳐짐 */
  const keep = () => { if (cur.current && !view.isPre()) rpc('/api/report/keep', { id: cur.current.id, data: data(true) }).catch(() => {}); };
  const visible = open && shown;
  useEffect(() => { if (!visible) return; window.addEventListener('beforeunload', keep); return () => { window.removeEventListener('beforeunload', keep); keep(); }; }, [visible, doc?.id]);   // 화면을 떠날 때
  async function restart() {
    if (!confirm('작성 중인 보고서 내용(영수증·메모·경비·보고사항)을 모두 비우고 새로 시작할까요?')) return;
    const { id } = cur.current; form.reset(EMPTY); setErr('');
    await rpc('/api/report/keep', { id, data: null });   // 저장해 둔 것도 지움 (다시 열 때 돌아오지 않게)
    show(id, await rpc('/api/draft', { id, fresh: true }));
  }

  /* ---------- 경비 줄 ---------- */
  const rowAt = rid => getValues('exps').findIndex(r => r.rid === rid);
  const patch = (rid, p) => { const i = rowAt(rid); if (i >= 0) Object.entries(p).forEach(([k, x]) => setValue(`exps.${i}.${k}`, x)); };
  const needAt = (i, ...names) => names.forEach(n => setError(`exps.${i}.${n}`, { type: 'need' }));
  async function addProofs(rid) {
    const { paths } = await rpc('/api/pick-proofs', { many: true }), r = getValues('exps')[rowAt(rid)], add = (paths || []).filter(p => !r?.proofs.includes(p));
    if (r && add.length) { patch(rid, { proofs: [...r.proofs, ...add] }); fillMemo(rid); }
  }
  /** 적요가 비었고 증빙이 있으면 AI 가 영수증에서 날짜·내용을 읽음 ("9/28 1인 석식"). 적요는 그대로 채주 거래처비고가 된다 */
  const [reading, setReading] = useState([]);
  async function fillMemo(rid) {
    const row = () => getValues('exps')[rowAt(rid)], { memo, proofs, item } = row(), meal = item === 'meal'; if (!blank(memo) || !proofs[0]) return;
    setReading(s => [...s, rid]);
    let r = {}; try { r = await rpc('/api/receipt-memo', { path: proofs[0], item, period: getValues('period') }); } catch { /* AI 없음·실패 → 인원만 금액으로, 적요는 직접 */ }
    setReading(s => s.filter(x => x !== rid));
    const now = row(); if (!now) return;
    const p = {}; if (meal && !now.people) p.people = String(r.people || guessPeople(num(now.amount), r.memo || now.memo));
    const n = p.people || now.people, text = r.memo && (meal && n ? withPeople(r.memo, Number(n)) : r.memo);
    if (text && blank(now.memo)) Object.assign(p, { memo: text, ...(r.date && { date: r.date }), ...(r.meal && { meal: r.meal }) });   // 읽는 동안 사람이 적요를 썼으면 덮지 않음
    if (now.nvAuto) p.noVat = guessNoVat({ ...now, ...p });
    patch(rid, p);
  }
  /** 한도를 넘은 식대 줄이 있으면 창으로 끼니·인원 확인. 닫으면 false */
  async function confirmMeals() {
    const rows = getValues('exps').filter(r => overMeal(r, mode())); if (!rows.length) return true;
    const got = await openDialog(MealDialog, { rows }); if (!got) return false;
    rows.forEach((r, k) => { const i = rowAt(r.rid); if (i < 0) return; patch(r.rid, capMeal(r, got[k].kind, got[k].people)); form.clearErrors([`exps.${i}.amount`, `exps.${i}.memo`, `exps.${i}.people`]); });
    return true;
  }
  /** 읽은 영수증을 경비 줄로 (같은 날 식대는 엔진이 이미 묶음). 신청 때 예상 금액 줄은 실제 영수증으로 바뀌고, 사람이 손댄 줄은 그대로 */
  function applyReceipts(got) {
    const items = new Set(got.map(g => g.item).filter(Boolean)), kept = getValues('exps').filter(r => r.proofs.length || r.touched || !(items.has(r.item) || !claimable(r, mode())));
    const bad = [], rows = got.map((g, k) => {
      const item = g.item || 'meal'; if (g.failed) { bad.push(k); return toRow({ item, proofs: g.proofs, ai: true }); }
      const foreign = g.currency && g.currency !== 'KRW', odd = g.refund ? '(취소·환불)' : foreign ? `(${g.currency} ${g.amount} — 원화로)` : '';   // 외화·취소는 금액을 비워 사람이 넣게
      const noAmt = !!odd || blank(g.amount) || isNaN(Number(g.amount)), people = item === 'meal' ? g.people || guessPeople(g.amount, g.memo || '') : 0; if (!g.item || noAmt) bad.push(k);
      const memo = [g.date && g.date.slice(5).split('-').map(Number).join('/'), g.memo || g.vendor, odd].filter(Boolean).join(' ');   // 거래처비고 형식 "10/2 1인 조식"
      return toRow({ item, amount: noAmt ? '' : g.amount, memo: people ? withPeople(memo, people) : memo, people, proofs: g.proofs, date: g.date, time: g.time, meal: g.meal, kind: g.kind, ai: true });
    });
    exps.replace([...kept, ...rows]); bad.forEach(k => needAt(kept.length + k, 'item', 'amount', 'pay', 'memo', 'people'));
    confirmMeals();
    setErr(bad.length ? `영수증 ${bad.length}개는 제대로 못 읽었어요 (주황색 칸). 과목·금액을 확인해 주세요.` : ''); setTimeout(() => document.querySelector('#r_exp')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  /* ---------- 유류대 (자차): 네이버 지도 캡처가 증빙 ---------- */
  function lookupFuel() {
    // 도착지: 신청 때 지도 검색어 → 없으면 보고서의 출장지. '이름 (주소)' 꼴이면 주소로 찾는 게 정확
    const t = getValues('transport') || {}, dest = getValues('destination').trim(), addr = /\(([^)]*)\)\s*$/.exec(dest)?.[1], to = t.to || (/\d/.test(addr || '') ? addr : dest);
    if (!to) return alertErr('출장지를 먼저 적어 주세요. 그 이름으로 네이버 지도에서 찾아요.');
    const { id } = cur.current;
    runJob('유류대 조회 (네이버 지도)', '/api/job/fare', { mode: 'car', to, from: t.from, place: t.place || null, force: true, fuelOnly: true }, r => {
      if (r?.fuel == null || !is(id)) return;   // 0원도 값
      const old = x => x.item === 'domestic_transport' && (/^교통비_car/.test(baseName(x.proofs[0])) || (!x.proofs.length && (blank(x.memo) || /^출장 유류비/.test(x.memo.trim()))));   // 앞 지도 캡처 줄·예상 유류비 줄만 새 값으로
      exps.replace([...getValues('exps').filter(x => !old(x)), toRow({ item: 'domestic_transport', amount: (Number(r.fuel) || 0) * 2, memo: `출장 유류비 (왕복, ${r.basis || '연비 8km/L'} 네이버 지도 기준)`, proofs: r.screenshot ? [r.screenshot] : [] })]);
    });
  }
  const maybeFuel = () => { if (mode() === 'car' && !getValues('exps').some(r => isFuel(r) || (r.item === 'domestic_transport' && r.proofs.some(p => /^교통비_car/.test(baseName(p)))))) lookupFuel(); };

  /* ---------- 영수증 + 한 줄로 자동 작성 ---------- */
  const hasProofs = () => getValues('exps').some(r => r.proofs.length);
  const sync = () => setStatus(blank(getValues('memo')) ? '② 한 줄 메모를 넣으면 [자동 작성]을 누를 수 있어요.' : getValues('files').length || hasProofs() ? '' : '영수증 없이도 작성할 수 있어요 (정산할 게 없으면).');
  const setFiles = files => { setValue('files', files); sync(); };
  function addFiles(paths) {
    const on = new Set(getValues('exps').flatMap(r => r.proofs)), got = paths.filter(Boolean), ok = got.filter(p => PROOF.test(p)), again = ok.filter(p => on.has(p)), bad = got.filter(p => !PROOF.test(p));   // 이미 붙은 영수증을 또 읽으면 두 번 청구됨
    setFiles([...new Set([...getValues('files'), ...ok.filter(p => !on.has(p))])]);
    if (again.length) setStatus(`이미 경비 줄에 붙은 영수증 ${again.length}개는 다시 읽지 않아요.`);
    if (bad.length) setStatus(`${bad.some(b => /\.hei[cf]$/i.test(b)) ? 'HEIC 사진은 받지 않아요. JPG·PNG로 바꿔서 넣어 주세요' : '이미지·PDF만 넣을 수 있어요'} (뺀 파일: ${bad.map(baseName).join(', ')})`);
  }
  // 출장일시는 사람이 안 고쳤으면 일정의 첫·끝 시각으로 맞춤 (표와 어긋나면 결재에서 걸림)
  const lastPeriod = useRef(''), periodAuto = () => [cur.current.draft.period, lastPeriod.current].includes(getValues('period'));
  const setPeriod = p => { lastPeriod.current = p; setValue('period', p); };
  /** 영수증 읽기. 실패·취소해도 보고서는 쓰도록 null 로 끝남 */
  const readFiles = files => new Promise(res => runJob(`영수증 ${files.length}개 읽기`, '/api/job/receipts', { paths: files, period: data().period }, r => res(r.rows || []), { onEnd: () => res(null) }));
  async function quick() {
    const { memo, files } = getValues(), { id } = cur.current;
    if (!files.length && !hasProofs() && !confirmNoProof()) return;
    setBusy(true);
    let got = null, ok = false;
    try {
      if (files.length) { setStatus('영수증 읽는 중…'); got = await readFiles(files); if (!is(id)) return; }   // 통행료 시각이 일정에 들어가서 영수증이 먼저
      setStatus('보고사항·일정 작성 중…');
      const tolls = [...getValues('exps'), ...(got || [])].filter(r => r.kind === '통행료' && r.date && r.time).map(({ date, time }) => ({ date, time }));
      const r = await rpc('/api/report-quick', { id, memo, period: periodAuto() ? '' : data().period, tolls }); if (!is(id)) return;
      const now = data(true), auto = periodAuto(), has = x => Array.isArray(x) ? x.length : !blank(x), mine = ['period', 'destination', 'visit_org', 'companions', 'project', 'category', 'fund', 'purpose'].filter(k => has(now[k]) && !(k === 'period' && auto) && !(k === 'visit_org' && now[k] === cur.current.draft[k]));   // 화면에서 고친 값은 그대로
      fill({ ...r.data, ...Object.fromEntries(mine.map(k => [k, now[k]])), report: r.data.report || now.report, schedule: r.data.schedule?.length ? r.data.schedule : now.schedule, expenses: now.expenses.some(e => e.amount !== '' || e.proofs.length) ? now.expenses : r.data.expenses, attachments: now.attachments });
      if (auto) setPeriod(r.data.period); ok = true;
      view.reveal();
      const how = (r.source === 'template' ? '템플릿으로 작성' : `${r.source}로 작성`) + (r.note ? ` · ${r.note}` : '');
      setStatus(how + (got ? ` · 영수증 ${files.length}개 반영` : files.length ? ' · 영수증은 못 읽었어요. [자동 작성]을 다시 누르면 또 읽어요' : ' · 영수증 없이 작성') + (r.data.schedule?.some(s => s.est) ? ' · 일정의 추정 시각만 훑어보고' : ' · 확인 후') + ' [그룹웨어에 정산 입력하기]');
      if (r.plan) fixTimes(id, r.plan);
    } catch (e) { setStatus(e.message); } finally {
      setBusy(false);
      if (is(id)) { if (got) { applyReceipts(got); setValue('files', []); keep(); } if (ok) maybeFuel(); }   // 읽는 동안 다른 메뉴로 갔어도 남게
    }
  }
  /** 이동 소요시간을 지도에서 찾아 도착 시각을 고침 (뒤에서 조용히). 그사이 사람이 일정을 고쳤으면 그대로 둠 */
  async function fixTimes(id, plan) {
    const before = JSON.stringify(data(true).schedule);
    const r = await rpc('/api/report-times', { id, plan }).catch(() => null);
    if (!r || !is(id) || JSON.stringify(data(true).schedule) !== before) return;
    const auto = periodAuto();
    sched.replace(r.schedule.map(s => ({ ...s, est: !!s.est }))); if (auto) setPeriod(r.period);
    keep();
  }
  const start = () => { view.reveal(); maybeFuel(); };
  return { form, v, exps, sched, ...fields, needCls: fields.need, view, doc, open, status, err, setErr, busy, reading, mode: v.transport?.mode, data, fill, restart, start, quick, sync, setFiles, addFiles, patch, needAt, addProofs, fillMemo, confirmMeals, lookupFuel };
}
