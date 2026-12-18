import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { rpc, queryClient } from '../../lib/api';
import { runJob, alertErr } from '../../lib/job';
import { openDialog } from '../../lib/dialog';
import { blank, moneyText, num, won } from '../../lib/format';
import { useFields } from '../../lib/form';
import { focusNow, saveHist, useLatest, useReveal } from '../../lib/ui';
import { go } from '../../lib/router';
import { AiConsent, AiLimit, PuiConfirm } from './PuiDialogs';
import { nameOf, setItems } from './budget';

const toRow = (l = {}) => ({ code: l.code || '', label: l.label || '', amt: moneyText(l.amount), memo: l.memo || '', usd: String(l.usd ?? '') });   // usd: 외화 줄 — 자동 반복 때 그달 환율로 다시 계산
const EMPTY = { cmd: '', memo: '', title: '', purpose: '', detail: '', lines: [toRow()], files: [] };
const scrollTo = sel => document.querySelector(sel)?.scrollIntoView({ block: 'center' });
const REPEATS = { queryKey: ['pui-repeats'], queryFn: () => rpc('/api/pui/repeats') };
/** 🔔 매달 알림 목록 */
export const useRepeats = on => useQuery({ ...REPEATS, enabled: on }).data || [];
export const reloadRepeats = () => queryClient.invalidateQueries(REPEATS);

/** 지출 품의 상태와 동작 */
export function usePui() {
  const form = useForm({ defaultValues: EMPTY }), { getValues, setValue, reset } = form, v = useWatch({ control: form.control }), rows = useFieldArray({ control: form.control, name: 'lines' }), view = useReveal();
  const [info, setInfo] = useState(''), [reading, setReading] = useState(false), [status, setStatus] = useState(''), [err, setErr] = useState('');
  const ai = useRef({}), from = useRef(null);   // ai: 초안 결과 {key: 읽은 파일+메모, fx: 환율, tool: 개인 AI 도구} · from: 알림으로 다시 쓰는 지난 품의
  const filesKey = () => getValues('files').join('|'), draftKey = () => `${filesKey()}\n${getValues('cmd').trim()}`;
  const setFiles = files => { setValue('files', files); setInfo(''); ai.current = { key: ai.current.key }; };   // 청구서가 바뀌면 환율·AI 도구 판단은 다시
  function addFiles(list) {
    const ok = (list || []).filter(Boolean); if (!ok.length) return;
    if (ok.some(f => !/\.(pdf|docx|xlsx|png|jpe?g|jfif|webp)$/i.test(f))) return alertErr('청구서 및 견적서는 PDF·워드(.docx)·엑셀(.xlsx)·이미지 파일이어야 해요.');
    setFiles([...new Set([...getValues('files'), ...ok])]);
  }
  function clear(msg = '') { reset(EMPTY); setInfo(''); setErr(''); setStatus(msg); ai.current = {}; from.current = null; view.fold(); }

  /** [그룹웨어에 보내기]: 청구서를 읽어 채우고 → 확인 → 올림. 이미 채웠으면 바로 확인 */
  function send() {
    const { files, cmd } = getValues(), memo = cmd.trim(), key = draftKey();
    if (!files.length) { scrollTo('#pq_drop'); return alertErr('청구서 및 견적서 파일을 먼저 올려 주세요. 품의에 첨부돼요.'); }
    if (!memo && view.isPre()) { focusNow('#pq_cmd'); return alertErr('무엇에 쓰려고 사는지 한 줄 적어 주세요.'); }
    if (!memo || ai.current.key === key) return submit();
    saveHist('pq_hist', memo); setStatus(''); setReading(true);
    runJob('지출 품의 초안', '/api/job/pui-draft', { memo, paths: files, tpl: from.current }, r => {
      ai.current = { key, fx: r.fx || null, tool: !!r.aiTool }; setItems(r.items);
      reset({ ...getValues(), memo: r.memo || '', title: r.title || '', purpose: r.purpose || '', detail: '', lines: (r.lines.length ? r.lines : [{}]).map(toRow) });
      setInfo(`품의금액 ${won(r.lines.reduce((s, l) => s + (Number(l.amount) || 0), 0))}${r.fx ? ` (USD × ${won(r.fx.rate)})` : ''} · 그룹웨어 품의에 첨부돼요`);
      setStatus([r.from && `이전 품의를 틀로 썼어요: ${r.from}`, r.lines.some(l => !l.code) && '예산과목을 못 고른 줄이 있어요 — 칸에서 골라 주세요.'].filter(Boolean).join(' · '));
      submit();
    }, { quiet: true, userAction: true, onEnd: () => setReading(false) });
  }
  function read() {
    const x = getValues(), memo = x.memo.trim(), purpose = x.purpose.trim(), { fx } = ai.current;
    const lines = x.lines.map(l => ({ code: l.code, label: nameOf(l.code) || (l.code ? l.label : ''), amount: blank(l.amt) ? '' : num(l.amt), memo: l.memo.trim(), usd: l.usd })).filter(l => l.code || l.amount !== '' || l.memo);   // 완전히 빈 줄만 뺌 (0원은 넣은 값)
    const bad = !x.files.length ? '청구서 및 견적서 파일을 올려 주세요. 품의에 첨부돼요.' : !memo ? '품의 적요를 적어 주세요.' : !purpose ? '품의목적을 적어 주세요.' : !lines.length ? '예산 줄을 한 줄 이상 넣어 주세요.' : lines.some(l => l.amount === '') ? '모든 줄에 품의금액을 넣어 주세요 (0원도 돼요).'
      : lines.some(l => !l.memo) ? '모든 줄에 적요를 적어 주세요.' : !lines.some(l => l.amount > 0) ? '품의 금액을 한 줄 이상 넣어 주세요 (지금은 전부 0원이에요).' : '';
    return { bad, data: { memo, title: x.title.trim(), purpose, detail: x.detail.trim(), lines, files: x.files, proofs: fx ? [fx.shot] : [], fx: fx && lines.some(l => l.usd !== '') ? { rate: fx.rate, date: fx.date } : null } };
  }
  /** 빈 칸 → (개인 AI 도구면 지원 한도·동의서) → 확인 → 올림 */
  async function submit() {
    const { key, fx, tool } = ai.current, { bad, data } = read();
    if (key && key.split('\n')[0] !== filesKey()) return setErr('청구서 및 견적서를 바꿨어요. [✦ 자동 작성]으로 다시 채운 뒤 올려 주세요.');   // 그대로 올리면 환율 증빙·지원 한도가 빠짐
    setErr(bad);
    if (bad && !data.files.length) { scrollTo('#pq_drop'); return alertErr(bad); }
    if (bad) { view.reveal(); return setTimeout(scrollTo, 0, '#pq_err'); }
    if (tool) {
      const limit = await openDialog(AiLimit, { total: data.lines.reduce((s, l) => s + l.amount, 0) }); if (limit === null) return;
      const consent = await openDialog(AiConsent); if (consent === null) return;
      Object.assign(data, { consent, ai_tool: !!consent, limit });
    }
    const got = await openDialog(PuiConfirm, { data: { ...data, rate: fx }, aiTool: tool }); if (!got) return;
    const at = getValues('lines').flatMap((l, i) => l.code || !blank(l.amt) || !blank(l.memo) ? [i] : []);   // 확인 창에서 바꾼 예산과목을 표에도
    data.lines = data.lines.map((l, i) => { const code = got.codes[i], label = nameOf(code) || (code ? l.label : ''); pickItem(at[i], code, label); return { ...l, code, label }; });
    if (data.lines.some(l => !l.code)) return alertErr('예산과목을 모든 줄에 골라 주세요.');
    const tpl = from.current, cmd = getValues('cmd').trim();
    runJob('지출 품의 올리기', '/api/job/pui', { data }, async () => {
      clear('지출 품의를 보관했어요. 작성 창에서 결재선을 지정하고 직접 [상신]하세요. 승인되면 [📋 지출 결의]에서 지출 결의서를 써요.');   // 비우지 않으면 같은 품의가 또 올라감
      if (tpl) await rpc('/api/pui/repeat-done', { id: tpl.id }).catch(() => {});
      if (got.day) await rpc('/api/pui/repeat-add', { data: { ...data, cmd }, day: got.day }).catch(e => alertErr(`매달 알림을 저장하지 못했어요: ${e.message}`));
      if (tpl || got.day) reloadRepeats();
    }, { userAction: true });
  }
  const pickItem = (i, code, label = nameOf(code)) => { setValue(`lines.${i}.code`, code); setValue(`lines.${i}.label`, label); };

  /** 알림(또는 [지금 올리기]) → 지난 품의를 틀로, 새 청구서만 받게 */
  async function remind(id) {
    const r = (await queryClient.fetchQuery({ ...REPEATS, staleTime: 0 }).catch(() => [])).find(x => x.id === id); if (!r) return;
    go('settle'); setFiles([]); ai.current = {}; from.current = { id: r.id, title: r.data.title, memo: r.data.memo, lines: r.data.lines }; setValue('cmd', r.data.cmd || r.data.memo); view.fold();
    setStatus(`🔔 '${r.data.memo}' — 새로 받은 청구서 및 견적서만 넣고 [그룹웨어에 보내기]를 누르세요. 예산과목은 지난번 그대로 써요.`);
    scrollTo('#pq_drop');
  }
  const latest = useLatest(remind); useEffect(() => { window.api.onPuiRemind?.(id => latest.current(id)); }, []);
  return { form, v, rows, addRow: () => rows.append(toRow(), { shouldFocus: false }), ...useFields(form), view, info, reading, status, err, setFiles, addFiles, clear, send, submit, pickItem, remind };
}
