import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { rpc } from '../../lib/api';
import { runJob } from '../../lib/job';
import { confirmNoProof } from '../../lib/dialog';
import { blank, DONE, dropHead, monthsAgo, num, REJECTED, ymd } from '../../lib/format';
import { useFields } from '../../lib/form';
import { useSentList } from '../../lib/useSentList';
import { Btn, DateRange, FileChip, Pill, RefreshIcon, Row, Seg } from '../../components/bits';

const nameOf = x => dropHead(x.docTitle || x.memo);
const toRow = fund => ({ amt: '', memo: '', fund, plan: '', file: '' }), EMPTY = { pui: null, purpose: '', fund: '일반경비', rows: [toRow('일반경비')] };   // pui: 결의서를 쓸 승인된 품의 {ym, day, seq, name}
const recent = m => ({ from: ymd(monthsAgo(new Date(), m)), to: ymd(new Date()) });

/** 지출 결의: 올린 지출 품의 목록 → 승인된 품의로 결의서 작성 */
export function Resolve({ hidden }) {
  const form = useForm({ defaultValues: EMPTY }), [open, setOpen] = useState(false), [err, setErr] = useState('');
  function write(x) {
    const { pui, purpose } = form.getValues(), same = pui && pui.ym === x.ym && pui.day === x.day && pui.seq === x.seq;
    form.setValue('pui', { ym: x.ym, day: x.day, seq: x.seq, name: nameOf(x) }); if ((pui && !same) || blank(purpose)) form.setValue('purpose', x.memo || '');   // 다른 품의면 집행용도도 그 품의 것으로
    setErr(''); setOpen(true); setTimeout(() => document.querySelector('#stForm')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }
  return <div id="stNew" className={hidden ? 'hidden' : undefined}><Approvals onWrite={write} />{open && <Form form={form} err={err} setErr={setErr} />}</div>;
}

function Approvals({ onWrite }) {
  const { register, getValues, reset } = useForm({ defaultValues: recent(3) }), [months, setMonths] = useState(3);
  const { rows, load, reading } = useSentList('settle', '지출 품의 목록', '/api/job/settle-approvals', { view: 'resolve', userAction: true, body: () => ({ all: true, ...getValues() }), onDone: ({ from, to }) => { const now = getValues(); reset({ from: from || now.from, to: to || now.to }); } });
  const onDate = { onChange: () => { setMonths(0); load(); } };
  const remove = x => { if (confirm(`그룹웨어에서 이 품의를 삭제할까요? 되돌릴 수 없어요.\n\n${nameOf(x)} (${x.total}원)`)) runJob('품의 삭제', '/api/job/gw-delete', { keys: [x.key] }, load, { userAction: true }); };
  return <div className="card list" id="stList">
    <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}><div><h2 style={{ margin: 0 }}>올린 지출 품의</h2><p className="sub" style={{ margin: '2px 0 0' }}>품의마다 지금 상태와 다음에 할 일만 보여 줘요. 승인된 품의는 [지출 결의서 작성]을 누르세요.</p></div><Btn small id="btnStList" title="그룹웨어에서 다시 읽기" onClick={load}><RefreshIcon on={reading} size={14} /> 새로고침</Btn></div>
    <DateRange id="stRange" className="gwrange" title="조회 기간" months={months} onMonths={m => { setMonths(m); reset(recent(m)); load(); }} from={{ id: 'stFrom', ...register('from', onDate) }} to={{ id: 'stTo', ...register('to', onDate) }} />
    <div id="stRows" style={{ marginTop: 8 }}>{!rows ? <div className="none">그룹웨어에서 읽는 중이에요…</div> : !rows.length ? <div className="none">📭<b>이 기간에 올린 지출 품의가 없어요</b><span>조회 기간을 넓히거나 [✍️ 지출 품의]에서 올리세요.</span></div> : rows.map(x => { const bad = REJECTED.test(x.status); return <div key={x.key} className={`item${bad ? ' rejected' : ''}`}>
      <div><b>{nameOf(x)}</b><Pill label="품의" st={x.status} tip={[x.status, x.docNo].filter(Boolean).join(' · ')} /><div className="sub" style={{ margin: '2px 0 0' }}>{Number(x.ym.slice(5, 7))}월 {x.day}일 품의 · {x.total}원</div>{bad && <div className="err" style={{ marginTop: 4 }}>품의가 반려됐어요. 사유를 그룹웨어에서 확인하고 [✍️ 지출 품의]에서 다시 올리세요.</div>}</div>
      <div className="inline">{!x.locked && <Btn small danger className="del" onClick={() => remove(x)}>삭제</Btn>}{DONE.test(x.status) && <Btn primary className="go" onClick={() => onWrite(x)}>지출 결의서 작성</Btn>}</div></div>; })}</div>
  </div>;
}

function Form({ form, err, setErr }) {
  const { f, money } = useFields(form), v = useWatch({ control: form.control }), rows = useFieldArray({ control: form.control, name: 'rows' });
  const fresh = () => { if (confirm('입력 중인 지출 결의 내용을 모두 비울까요?')) { form.reset({ ...EMPTY, pui: v.pui, fund: v.fund, rows: [toRow(v.fund)] }); setErr(''); } };
  const pick = async i => { const { paths } = await rpc('/api/pick-proofs', {}); if (paths?.[0]) form.setValue(`rows.${i}.file`, paths[0]); };
  function send() {
    const { pui, purpose, fund, rows: all } = form.getValues(), on = all.map((r, i) => ({ ...r, i, memo: r.memo.trim() })).filter(r => !blank(r.amt) || r.memo || r.file), noAmt = on.filter(r => blank(r.amt)), paid = on.filter(r => num(r.amt) > 0);   // 완전히 빈 줄만 뺌
    noAmt.forEach(r => form.setError(`rows.${r.i}.amt`, { type: 'need' }));
    const bad = !pui ? '위 목록에서 승인된 품의의 [지출 결의서 작성]을 눌러 주세요.' : blank(purpose) ? '집행용도(적요)를 적어 주세요.' : !on.length ? '지출 줄을 한 줄 이상 넣어 주세요.' : noAmt.length ? `금액이 빈 줄 ${noAmt.length}개가 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`
      : on.some(r => !r.memo) ? '모든 줄에 비용 세부내역(거래처비고)을 적어 주세요.' : !paid.length ? '지출 금액을 한 줄 이상 넣어 주세요 (지금은 전부 0원이에요).' : '';
    setErr(bad); if (bad || (paid.some(r => !r.file) && !confirmNoProof('영수증'))) return;
    const { ym, day, seq } = pui, data = { pui: { ym, day, seq }, purpose: purpose.trim(), fund, expenses: on.map(r => ({ amount: num(r.amt), memo: r.memo, fund: r.fund, planDate: r.plan, file: r.file })) };
    runJob('지출 결의서 작성', '/api/job/settle', { data }, r => {
      if (!r?.resolutionNo) return;   // [전송] 전에 멈췄으면 쓰던 내용 그대로
      form.reset({ ...EMPTY, fund, rows: [toRow(fund)] }); setErr('결의서를 전송하고 결의서 작성 창을 띄웠어요. 본문·결재선 확인하고 [상신]은 직접 하세요.');
    }, { userAction: true });
  }
  return <div id="stForm">
    <div className="card quick hero"><div className="h2row"><h2><span className="spark">✦</span> 지출 결의서 — <span id="st_pui_name">{v.pui?.name}</span></h2><span className="inline" style={{ gap: 6 }}><Btn small id="btnNewSettle" title="입력 중인 내용을 모두 비움" onClick={fresh}>새로 작성</Btn></span></div>
      <p className="sub">개인카드·개인지출 영수증을 줄로 넣으면 출장 보고와 같은 길로 올려요: 결의서전송(채주·환원·[전송]) → 결의서입력 → 결재상신 → 결의서 작성 창. <b>결재선·[상신]은 직접</b>. (세금계산서·법인카드는 아직 준비 중)</p></div>
    <div className="card pu-form"><Row label="집행용도(적요)"><input id="st_purpose" placeholder="사용에 따른 적요 (예: 10월 사무용품 구매)" {...f('purpose')} /></Row>
      <Row label="기본 자금과목"><Seg id="st_fund_seg" items={[['일반경비', '일반경비', "계정과목 '판관'"], ['제조경비', '제조경비', "계정과목 '제조'"]]} reg={f('fund')} /></Row></div>
    <div className="card"><div className="h2row"><h2>지출 줄</h2><Btn small id="btnStAdd" title="지출 줄을 하나 더 추가" onClick={() => rows.append(toRow(v.fund), { shouldFocus: false })}>+ 줄 추가</Btn></div>
      <table className="exp" id="st_exp"><thead><tr><th style={{ width: 120 }}>금액(총액)</th><th>비용 세부내역 (거래처비고)</th><th style={{ width: 110 }}>자금과목</th><th style={{ width: 150 }}>자금계획일</th><th style={{ width: 130 }}>영수증</th><th style={{ width: 34 }} /></tr></thead>
        <tbody>{rows.fields.map((r, i) => v.rows[i] && <tr key={r.id}><td><input placeholder="0" {...money(`rows.${i}.amt`, { className: 'amt' })} /></td><td><input placeholder="예: 10/2 사무용품 구매" {...f(`rows.${i}.memo`, { className: 'memo' })} /></td><td><select {...f(`rows.${i}.fund`, { className: 'fund' })}><option>일반경비</option><option>제조경비</option></select></td>
          <td><input type="date" title="비우면 다음 정기자금일(10·20·25일)로 넣어요" {...f(`rows.${i}.plan`, { className: 'plan' })} /></td><td><Btn small className="add" onClick={() => pick(i)}>{v.rows[i].file ? '영수증 바꾸기' : '+ 영수증'}</Btn><div className="files">{v.rows[i].file && <FileChip path={v.rows[i].file} onRemove={() => form.setValue(`rows.${i}.file`, '')} />}</div></td><td><button className="del" type="button" title="줄 삭제" onClick={() => rows.remove(i)}>✕</button></td></tr>)}</tbody></table>
      <p className="sub" style={{ marginTop: 8 }}>개인카드·개인지출은 공급가액에 <b>총액</b>, 부가세는 0원으로 들어가요. 자금계획일을 비우면 다음 정기자금일(10·20·25일)로 넣어요.</p></div>
    <div className="card ready"><div className="err" id="st_err" role="alert">{err}</div><Btn primary id="btnSettle" style={{ width: '100%' }} onClick={send}>그룹웨어에 지출 결의서 올리기</Btn>
      <p className="sub" style={{ marginTop: 8 }}>품의서승인 → 결의서전송(채주·환원·[전송]) → 결의서입력 → [결재상신]까지 하고 결의서 작성 창을 띄워요. 본문·결재선 확인하고 <b>[상신]은 직접</b>.</p></div>
  </div>;
}
