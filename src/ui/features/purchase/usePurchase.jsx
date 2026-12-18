import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { rpc, saved } from '../../lib/api';
import { runJob, alertErr } from '../../lib/job';
import { confirmSubmit } from '../../lib/dialog';
import { blank, qtyNum, snum } from '../../lib/format';
import { useFields } from '../../lib/form';
import { focusNow, setFold, useReveal } from '../../lib/ui';
import { derive, fix, money, numText, retag, splitPj, toForm, toRow, withSummary } from './model';

const sourceOf = d => d?.link?.url || d?.file || '';
export function usePurchase() {
  const draft = useRef(saved.json('pu_draft')).current, started = !!draft?.items?.some(i => i.name);
  const form = useForm({ defaultValues: toForm(draft || {}) }), { getValues, setValue, reset } = form, v = useWatch({ control: form.control }), rows = useFieldArray({ control: form.control, name: 'items' }), view = useReveal(started);
  const read = useRef(started ? sourceOf(draft) : '');   // 마지막으로 읽은 파일·주소 (같은 걸 다시 읽지 않음)
  const [info, setInfo] = useState(''), [status, setStatus] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), x = derive(v);
  const put = o => Object.entries(o).forEach(([k, val]) => setValue(k, val)), now = () => derive(getValues());
  useEffect(() => { setErr(''); saved.set('pu_draft', JSON.stringify({ ...x.data, desc: v.desc, manual: v.manual })); }, [v]);
  useEffect(() => { if (x.online) put({ vat: true, ...(x.pj && { vatSel: 'incl' }) }); }, [x.online, x.pj, v.vat, v.vatSel]);   // 판매가가 부가세 포함이면 늘 '포함'

  /** 값을 바꿔 다시 채움. 제목 설명·직접 고친 제목 여부·납기는 그대로 */
  const fill = (d, more) => { const { desc, manual, due, url } = getValues(), f = toForm(d); reset({ ...f, desc, manual, due, url: f.url || url, ...more }); };
  function clear(src = 'file') { read.current = ''; setInfo(''); setStatus(''); view.fold(); reset({ ...toForm({ form: getValues('form') }), src }); }
  /** 전에 작성한 내용 불러오기: 그때 제목 그대로 */
  function restore(d) { reset({ ...toForm(d), desc: '', manual: !!d.title }); setInfo(''); read.current = sourceOf(d); view.reveal(); setStatus('전에 작성한 내용을 불러왔어요.'); }

  /* ---------- 발주서 파일 ↔ 제품 페이지: 둘은 다른 구매라 바꾸면 새로 작성 ---------- */
  async function switchSource() {
    const { src, file, link } = getValues(), d = now().data, to = src === 'url' ? 'file' : 'url';
    if ((file || link || d.items.length || d.vendor.name || d.reason || d.memo) && !await confirmSubmit({ title: to === 'url' ? '제품 페이지로 새로 작성할까요?' : '발주서로 새로 작성할까요?', yes: '새로 작성',
      body: <p className="sub">발주서 파일과 제품 페이지는 둘 중 하나만 쓸 수 있어요. 바꾸면 지금까지 입력한 내용이 모두 지워지고 새로 작성해요.</p> })) return;
    clear(to);
  }
  function useFile(path) {
    if (!path) return;
    if (!/\.(pdf|docx|xlsx|png|jpe?g|jfif|webp)$/i.test(path)) return alertErr('발주서는 PDF·워드(.docx)·엑셀(.xlsx)·이미지 파일이어야 해요.');
    read.current = ''; setInfo('[✦ 자동 작성]을 누르면 읽어요'); put({ file: path, priceVat: false, link: null, url: '' });
  }
  const dropFile = () => { setInfo(''); put({ file: '' }); }, dropLink = () => put({ link: null, url: '' });

  /** 발주서·견적서 읽기 → 거래처·품목 */
  function readFile(next) {
    const path = getValues('file');
    runJob('발주서 읽기', '/api/job/po-read', { path }, po => {
      read.current = path;
      const { pj, data: cur } = now(), cc = po.currency || 'KRW', fx = cc !== 'KRW', st = po.vat_state || (po.vat > 0 ? 'incl' : ''), due = getValues('due');
      // 부가세는 견적서에 적힌 대로. 표시가 없으면 외화는 미포함(합계에 부가세가 없음), 원화 과제는 사람이 고름
      const vatIn = st === 'incl' || (st === 'incl_price' && !fx) ? true : st === 'excl' || fx ? false : pj ? cur.vat_included : false;
      setInfo(`${po.vendor.name || '거래처 ?'} · 품목 ${po.items.length}건 · 합계 ${po.total === '' && po.supply === '' ? '?' : money(po.total || po.supply, cc)} (${{ incl: '부가세 포함', excl: '부가세 별도', incl_price: '부가세 포함가' }[st] || (fx ? '부가세 표시 없음 → VAT 미포함' : '부가세 표시 없음')})`);
      const summary = po.summary || [], got = Object.fromEntries(Object.entries(po.vendor).filter(([k, x]) => x && k !== 'address'));
      fill({ ...cur, file: path, vendor: { ...cur.vendor, ...got }, items: po.items.map(i => ({ ...i, due })), currency: po.currency, price_vat: st === 'incl_price' && !fx, vat_included: vatIn, summary, reason: withSummary(cur.reason, summary) });   // 문서의 납품 예정일은 업체 날짜 → 납기 요청일자는 사람이
      next();
    });
  }
  function readPage(next) {
    const url = getValues('url').trim();
    runJob('제품 페이지 읽기', '/api/job/url-read', { url }, r => {
      read.current = url;
      const { data: cur } = now(), cc = r.currency || 'KRW', due = getValues('due'), summary = r.summary || [], ven = r.vendor, c = cur.vendor;
      const link = { url: r.url, title: r.title, shot: r.shot, priceVat: r.price_vat, info: `${r.name || '제품 ?'} · ${r.unit_price === '' ? '가격 ?' : money(r.unit_price, cc, true)}${ven.name ? ' · ' + ven.name : ''}` };
      const item = { name: r.name, part_no: r.part_no, unit: r.unit, qty: r.qty, unit_price: r.unit_price, amount: r.unit_price === '' ? '' : fix(r.qty * r.unit_price, cc), due, note: r.note || '' };
      setInfo('');
      fill({ ...cur, currency: r.currency, file: '', link, items: [...cur.items.filter(i => i.name), item], vendor: { name: c.name || ven.name, contact: c.contact || ven.name, phone: c.phone || ven.phone, email: c.email || ven.email }, memo: cur.memo || r.note,
        vat_included: r.price_vat === 'excl' && cc === 'KRW' ? true : cur.vat_included, summary, reason: withSummary(cur.reason, summary) });   // 'VAT 별도' 가격 → 합계는 부가세를 더해서
      next();
    });
  }
  const reread = () => { read.current = ''; (getValues('link') ? readPage : readFile)(() => {}); };
  /** 한 줄 메모로 제목·사유 */
  async function write() {
    const { pj, tag, data: d } = now(); setStatus('사유 쓰는 중…'); setBusy(true);
    try {
      const r = await rpc('/api/purchase/draft', { memo: d.memo, purpose: d.purpose === '기타' ? d.purpose_etc : d.purpose, project: tag, form: d.form, vendor: d.vendor.name, items: d.items });
      if (r.desc) put({ desc: r.desc, manual: false }); if (r.reason) setValue('reason', withSummary(r.reason, getValues('summary')));
      const a = now(), left = pj ? (a.pjTag && a.data.vat_included !== null ? '' : ' 과제명·연차와 부가세 여부를 확인해 주세요.') : !d.purpose || !d.project ? ' 구매목적·프로젝트명은 직접 골라 주세요.' : '';
      setStatus(`제목과 구매 상세 사유를 썼어요${d.summary.length ? ' (아래에 구매 제품 내용)' : ''}. 읽어 보고 고치세요.${left}`);
      setFold('puFold', true);
    } catch (e) { setStatus(''); alertErr(e.message); } finally { setBusy(false); }
    view.reveal();
  }
  /** [✦ 자동 작성]: 아직 안 읽었으면 읽고 → 제목·사유 */
  function auto() {
    const { src, file, url, memo } = getValues(), page = src === 'url', from = page ? url.trim() : file, focus = sel => document.querySelector(sel)?.scrollIntoView({ block: 'center' });
    if (!from) { focus(page ? '#pu_url' : '#po_drop'); return alertErr(page ? '제품 페이지 주소를 넣어 주세요.' : '발주서·견적서 파일을 먼저 올려 주세요.'); }
    if (page && !/^https?:\/\//i.test(from)) return alertErr('주소는 http:// 또는 https:// 로 시작해야 해요.');
    if (blank(memo)) { focusNow('#pu_memo'); return alertErr('무엇에 쓰려고 사는지 한 줄 메모를 적어 주세요. 그걸로 사유를 써요.'); }
    if (read.current === from) return write();
    (page ? readPage : readFile)(write);
  }

  /* ---------- 칸끼리 맞추기 ---------- */
  /** 일반 ↔ 과제: 품목·거래처·사유는 그대로, 제목은 양식마다 달라 다시 만듦 */
  const onForm = () => { const { form: to, vat, vatSel } = getValues(); put({ manual: false, ...(to === 'project' ? { vatSel: vat ? 'incl' : '' } : { vat: vatSel === 'incl' }) }); };   // 과제의 '미포함'은 사람이 직접 고르게
  /** '휴머노이드 2차'로 적으면 과제명·연차로 나눠 담음. 방금 적은 쪽(k)이 우선 */
  const onProject = k => {
    const { pjName, pjYear } = getValues(), s = splitPj(pjName); put({ pjName: s.name, ...(s.year && (k === 'pjName' || blank(pjYear)) && { pjYear: s.year }) });
    const { pjTag } = now(); if (getValues('manual') && pjTag) setValue('title', retag(getValues('title'), pjTag));
  };
  /** 단가를 비워 두면 금액은 그대로 */
  const onPrice = i => { const { qty, price } = getValues(`items.${i}`), cur = getValues('cur'); if (!blank(price)) setValue(`items.${i}.amt`, numText(fix(qtyNum(qty) * snum(price), cur), cur)); };
  const onDueAll = e => getValues('items').forEach((_, i) => setValue(`items.${i}.due`, e.target.value));
  const addItem = () => rows.append(toRow({ due: getValues('due') }, getValues('cur')), { shouldFocus: false });
  return { form, v, x, rows, ...useFields(form), put, view, info, status, setStatus, err, setErr, busy, clear, restore, switchSource, useFile, dropFile, dropLink, reread, auto, onForm, onProject, onPrice, onDueAll, addItem };
}
