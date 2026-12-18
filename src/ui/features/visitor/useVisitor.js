import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { rpc, getMeta, queryClient, saved } from '../../lib/api';
import { alertErr } from '../../lib/job';
import { ymd } from '../../lib/format';
import { useFields } from '../../lib/form';
import { focusNow, saveHist, useReveal } from '../../lib/ui';
import { fromForm, readyItems, toForm } from './model';

/** 방문 전 영업일·당일이면 긴급 방문 사유가 필수 */
const urgentQuery = date => ({ queryKey: ['visitor-urgent', date, ymd(new Date())], queryFn: () => rpc('/api/visitor/urgent', { date }).then(r => r.urgent, () => false), enabled: !!date, staleTime: Infinity });

export function useVisitor() {
  const draft = useRef(saved.json('vs_draft')).current;   // 쓰던 값은 되살리되 폼은 접은 채 (보낼 때 하나씩 물음)
  const form = useForm({ defaultValues: toForm(draft || {}) }), { getValues, setValue, reset } = form, v = useWatch({ control: form.control }), view = useReveal();
  const drafted = useRef(draft?.drafted || ''), confirmed = useRef(new Set());   // drafted: AI 로 채운 메모 (같으면 다시 안 채움) · confirmed: 사람이 확인한 항목
  const [status, setStatus] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState(null), [askErr, setAskErr] = useState('');
  const d = fromForm(v), urgent = !!useQuery(urgentQuery(v.date)).data, items = readyItems(d, { urgent, t1: v.t1 });
  const keep = () => saved.set('vs_draft', JSON.stringify({ ...d, manual: v.manual, drafted: drafted.current }));
  useEffect(keep, [v]);

  /** 비어 있는 부서·담당자는 설정에서 */
  const mine = () => { const c = getMeta().config; if (!getValues('dept')) setValue('dept', c.budgetDept || ''); if (!getValues('host')) setValue('host', c.name || ''); };
  function clear(msg = '') { view.fold(); drafted.current = ''; confirmed.current.clear(); reset(toForm()); mine(); setStatus(msg); }
  /** 시작을 고르면 끝이 비었거나 시작보다 이르면 1시간 뒤로 */
  const onStart = () => { const { t1, t2 } = getValues(), [h, m] = t1.split(':'); if (t1 && (!t2 || t2 <= t1)) setValue('t2', `${String(Math.min(Number(h) + 1, 23)).padStart(2, '0')}:${m}`); };
  /** '해당없음'과 다른 항목은 같이 못 고름 */
  const onShoot = e => { const { value, checked } = e.target; if (checked) setValue('shoot', value === '해당없음' ? [value] : getValues('shoot').filter(x => x !== '해당없음')); };

  /** 메모로 칸 채우기. 폼은 펼치지 않음 — 빠진 칸은 보낼 때 하나씩 물음 */
  async function fillByMemo(memo) {
    saveHist('vs_hist', memo); setStatus('메모로 칸을 채우는 중…');
    // 접힌 채면 새로 채움: 이전 신청 값(날짜·구역)이 남아 안 묻고 넘어가면 안 됨. 펼쳐서 고치던 중이면 그 값 위에
    const now = getValues(), cur = view.isPre() ? { dept: now.dept.trim(), host: now.host.trim(), memo } : { ...fromForm(now), manual: now.manual };
    let r = {}, msg = '';
    try { r = await rpc('/api/visitor/draft', { memo }); } catch (e) { msg = `메모로 못 채웠어요 (${e.message}) — 칸을 하나씩 물어볼게요.`; }   // AI 가 없어도 다 물으면 됨
    const got = Object.fromEntries(Object.entries(r).filter(([, x]) => Array.isArray(x) ? x.length : x !== '' && x != null && x !== 0));   // AI 가 모르는 칸은 지금 값 그대로
    drafted.current = memo; confirmed.current.clear(); reset(toForm({ ...cur, ...got, memo, title: cur.manual ? cur.title : '' }));
    setStatus(msg);
  }

  /* ---------- 빠졌거나 사람이 볼 칸을 하나씩 묻기: 폼의 그 칸이 창으로 옮겨 감 ---------- */
  const pending = async () => { const x = getValues(), u = x.date ? await queryClient.ensureQueryData(urgentQuery(x.date)) : false; return readyItems(fromForm(x), { urgent: u, t1: x.t1 }).filter(i => !i.ok || (i.confirm && !confirmed.current.has(i.label))); };
  const asking = useRef(null), nexting = useRef(false);
  const show = list => { setAskErr(''); setAsk(list[0] ? { item: list[0], left: list.length } : null); };
  const askAll = async () => { const list = await pending(); if (!list.length) return true; show(list); return new Promise(res => { asking.current = res; }); };
  const endAsk = ok => { setAsk(null); asking.current?.(ok); asking.current = null; };
  async function next() {
    if (nexting.current) return; nexting.current = true;   // 확인 중 두 번 누르면 안 본 항목이 확인됨
    try {
      let list = await pending(); if (!asking.current) return;
      const it = list.find(x => x.label === ask.item.label); if (it && !it.ok) return setAskErr('이 칸을 채워야 넘어가요.');
      confirmed.current.add(ask.item.label); list = await pending();
      if (list.length) show(list); else endAsk(true);
    } finally { nexting.current = false; }
  }
  /** 메모로 채우고 빠진 칸을 물은 뒤 → 보낼 내용 (그만두면 null) */
  async function prepare() {
    const memo = getValues('memo').trim();
    if (!memo && view.isPre()) { focusNow('#vs_memo'); return alertErr('누가·언제·어디로·왜 오는지 한 줄 적어 주세요.'); }
    setBusy(true);
    try { if (memo && memo !== drafted.current) await fillByMemo(memo); return await askAll() ? fromForm(getValues()) : null; } finally { setBusy(false); }
  }
  return { form, v, d, urgent, items, view, status, busy, ...useFields(form), mine, clear, onStart, onShoot, prepare, ask, askErr, next, endAsk };
}
