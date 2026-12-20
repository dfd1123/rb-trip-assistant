import { useState } from 'react';
import { rpc, useMeta, getMeta, setGw } from '../../lib/api';
import { runJob } from '../../lib/job';
import { confirmSubmit } from '../../lib/dialog';
import { baseName, blank, itemName, moneyText, num, won } from '../../lib/format';
import { act, focusNow } from '../../lib/ui';
import { go } from '../../lib/router';
import { useTitle } from '../../lib/useTitle';
import { Btn, CountTo, DropZone, FileChip, Fold, GuideBtn, Link, Ready, Row, TypingArea } from '../../components/bits';
import { AiChat } from '../../components/extras';
import { options } from '../../components/options';
import { askMeta } from '../../components/MetaDialog';
import { MEALS, claimable, guessNoVat, guessPeople, toRow, withPeople } from './rows';

const EXAMPLES = ['구미 AMR 배터리·통신 조치, 16일은 대전에서 모터 교체', 'SDK 래핑 완료, 실기에서 제어·상태조회 검증 통과. 그리퍼 토크 이슈는 다음주 재검증 예정', 'KAI 로봇 정비 완료, 감속기 교체 후 정상 동작 확인', '고객사 데모 진행, 추가 요구사항 3건 받아옴'];
const PAY = { personal: '개인', card: '법인카드' };

/** [그룹웨어에 정산 입력하기]: 빈 칸 → 증빙 → 인원·적요 채우기 → 식대 한도 → 출장구분·자금과목 → 보낼 내용 확인 → 작업 시작 */
async function submit(rp, title, setFilling) {
  const { form, setErr, needAt } = rp, { getValues, setError, setValue } = form, stop = (msg, name) => { if (name) setError(name, { type: 'need' }); setErr(msg); };
  setErr('');
  let d = rp.data(); const x = getValues(), rows = () => getValues('exps').map((r, i) => ({ r, i })), pays = () => rows().filter(({ r }) => claimable(r, rp.mode));
  for (const [k, label] of [['destination', '출장지'], ['period', '출장일시']]) if (!d[k]) return stop(`${label}을(를) 넣어 주세요.`, k);
  if (!d.report) return stop('담당업무 및 보고사항을 입력해 주세요.', 'report');
  x.sched.forEach((s, i) => { if (blank(s.detail)) setError(`sched.${i}.detail`, { type: 'need' }); });
  if (!x.sched.length || x.sched.some(s => blank(s.detail))) return stop('출장일정의 세부 활동 내용을 날짜마다 적어 주세요.');
  const noAmt = rows().filter(({ r }) => blank(r.amount));   // 빈 칸은 0원이 아님
  if (noAmt.length) { noAmt.forEach(({ i }) => needAt(i, 'amount')); return stop(`금액이 빈 경비 ${noAmt.length}줄이 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`); }
  const out = x.exps.length - pays().length;
  if (out && !confirm(`영수증이 없는 경비 ${out}줄은 정산에서 빠져요 (흐린 줄). 이대로 진행할까요?`)) return;
  if (!pays().length && !confirm('정산할 경비가 없어요. 신청한 금액을 전부 환원하고 보고서만 올릴까요?')) return;
  const noPpl = pays().filter(({ r }) => r.item === 'meal' && !r.people && !blank(r.memo)), noMemo = pays().filter(({ r }) => blank(r.memo));   // 빠지는 줄은 안 채워도 됨
  noPpl.forEach(({ r, i }) => { const said = /(\d+)\s*인/.exec(r.memo)?.[1], n = said ? Number(said) : guessPeople(num(r.amount), r.memo); setValue(`exps.${i}.people`, String(n)); setValue(`exps.${i}.memo`, withPeople(r.memo, n)); needAt(i, 'people'); });
  if (noMemo.length) {
    setFilling(true); setErr(`적요가 빈 ${noMemo.length}줄을 영수증으로 채우는 중…`);
    try { await Promise.all(noMemo.map(({ r }) => rp.fillMemo(r.rid))); } finally { setFilling(false); }
    const still = pays().filter(({ r }) => blank(r.memo)); still.forEach(({ i }) => needAt(i, 'memo'));
    return setErr(still.length ? '적요를 못 채운 줄이 있어요. 날짜·내용을 적어 주세요 (예: 9/28 1인 석식).' : '적요를 영수증으로 채웠어요. 확인 후 다시 눌러 주세요.');
  }
  if (noPpl.length) return setErr(`식대 ${noPpl.length}줄의 인원을 금액으로 짐작해 넣었어요(주황색). 맞는지 보고 다시 눌러 주세요.`);
  if (!await rp.confirmMeals()) return stop('식대 한도 확인을 닫았어요. 금액·인원을 확인하고 다시 눌러 주세요.');

  const meta = await askMeta(d, { cats: ['로봇', '천문', '생산', '기타', '정부과제'], projCat: '정부과제', etcCat: '기타', fund: true }); if (!meta) return;
  Object.entries(meta).forEach(([k, val]) => setValue(k, val));
  d = rp.data();   // 식대 확인 창에서 맞춘 금액·인원 반영
  let pre, item; try { const p = await rpc('/api/report-preview', { data: d }); pre = p.lines; item = p.budgetItem; } catch (e) { return setErr(e.message); }
  const name = e => itemName(getMeta(), e.item), ok = await confirmSubmit({ title: '출장보고서·정산, 이대로 보낼까요?', note: <>보내면 결의서전송(채주·첨부·환원) → <b>[전송]까지 앱이 해요</b> → 결재상신 → 본문까지 채우고 작성 창을 띄워요. <b>상신은 직접</b>. 품의 한도를 넘는 금액은 한도까지만 청구돼요.</>, body: <>
    <div className="cf-title">{title}</div>
    <dl className="cf-grid"><dt>출장일시</dt><dd>{d.period}</dd><dt>출장지</dt><dd>{d.destination}{d.visit_org && d.visit_org !== d.destination ? ` · ${d.visit_org}` : ''}</dd>
      <dt>출장구분</dt><dd>{d.category}{d.project ? ` · ${d.project}` : ''}</dd><dt>자금과목</dt><dd>{d.fund}</dd>
      <dt>보고사항</dt><dd>{d.report}</dd><dt>일정</dt><dd>{d.schedule.map((s, i) => <span key={i}>{i > 0 && <br />}{s.date}{s.est && <em className="est">추정</em>} {s.place} — {s.detail}</span>)}</dd></dl>
    <div className="cf-sec">채주로 들어갈 내용{pre.some(e => e.dup) && <span className="sub"> (같은 날 식대는 한 줄로)</span>}</div>
    {pre.length ? <table className="cf-tbl"><thead><tr><th>예산과목</th><th>거래처비고</th><th>결제</th><th>증빙</th><th style={{ textAlign: 'right' }}>금액</th></tr></thead>
      <tbody>{pre.map((e, i) => <tr key={i}><td>{item ? <>{item}<br /><span className="sub">{name(e)}</span></> : name(e)}</td><td>{e.memo}</td><td>{PAY[e.pay] || '개인'}{e.pay === 'card' && (e.noVat ? ' · 면세' : ` · 부가세 ${won(Math.floor(e.amount / 11))}`)}</td><td>{e.proofs ? <span className="cf-ok">✓{e.proofs > 1 && ` ${e.proofs}`}</span> : <span className="cf-no">없음</span>}</td><td className="n">{won(e.amount)}</td></tr>)}</tbody>
      <tfoot><tr><td colSpan="4">합계</td><td className="n">{won(pre.reduce((a, e) => a + e.amount, 0))}</td></tr></tfoot></table> : <p className="sub">정산할 경비가 없어요 — 신청 금액 전액을 환원해요.</p>}</> });
  if (ok) runJob('출장보고서 입력', '/api/job/report', { data: d }, () => { setGw(null); act('trips.load'); act('trips.check'); });   // 옛 상태는 버리고 바로 다시 읽음
}

/** 영수증 → 한 줄 → 자동 작성 단계 표시 */
function Steps({ v }) {
  const st = [v.files.length > 0, !blank(v.memo), !blank(v.report)], skip = st[1] || st[2], now = st.findIndex(x => !x), done = i => st[i] || (i === 0 && skip);   // 영수증은 선택이라 다음 단계를 했으면 지나간 것
  return <div className="stepper" id="rSteps">{[<>영수증 넣기<small>선택</small></>, '한 일 한 줄', '자동 작성'].flatMap((t, i) => [i > 0 && <div key={`l${i}`} className={`st-line${done(i - 1) ? ' done' : ''}`} />,
    <div key={i} className={`st${done(i) ? ' done' : ''}${i === now && !done(i) ? ' now' : ''}`} data-s={i + 1}><i>{i + 1}</i><span>{t}</span></div>])}</div>;
}

function Receipt({ rows, out }) {
  const meta = useMeta(), by = {};
  rows.forEach(r => { const o = by[itemName(meta, r.item)] ||= { sum: 0, n: 0, proof: 0 }; o.sum += num(r.amount); o.n++; o.proof += r.proofs.length ? 1 : 0; });
  return <div className="receipt" id="rReceipt">
    <div className="rc-head"><b>정산 영수증</b><span id="rcCount">영수증 {rows.filter(r => r.proofs.length).length}장{out > 0 && ` · 영수증 없는 ${out}줄 제외`}</span></div>
    <div className="rc-rows" id="rcRows">{rows.length ? Object.entries(by).map(([k, o]) => <div key={k} className="rc-row"><div className="t"><b>{k}</b><span>{won(o.sum)}</span></div><div className="cap">{o.n}건 · 증빙 {o.proof}/{o.n}</div></div>) : <div className="rc-empty">아직 정산할 경비가 없어요<br />영수증을 넣으면 여기에 쌓여요</div>}</div>
    <div className="rc-cut" />
    <div className="rc-total"><small>정산 합계</small><CountTo id="rcTotal" value={rows.reduce((s, r) => s + num(r.amount), 0)} /></div>
  </div>;
}

export function Report({ rp, shown }) {
  const { v, f, form, view, open, doc } = rp, title = useTitle(doc?.draft.reason)?.report || '', [filling, setFilling] = useState(false);
  const filled = v.exps.filter(r => !blank(r.amount)), pays = filled.filter(r => claimable(r, rp.mode)), out = filled.length - pays.length, ok = x => !blank(x);
  const items = [{ label: '보고사항', ok: ok(v.report), focus: '#r_report' }, { label: '일정 세부 내용', ok: v.sched.length > 0 && v.sched.every(s => ok(s.detail)), focus: '#r_sched textarea' }, { label: '출장일시', ok: ok(v.period), focus: '#r_period' }, { label: '출장지', ok: ok(v.destination), focus: '#r_destination' }, { label: '증빙 첨부', ok: pays.length > 0 && !out, optional: true, focus: '#r_exp' }];
  const back = () => go('trips');
  return <div id="reportView" onInput={() => rp.setErr('')} className={[view.cls, !open && 'hidden'].filter(Boolean).join(' ')}>
    <div className="card quick hero" id="reportHero">
      <div className="h2row"><h2><span className="spark">✦</span> 영수증 던지고, 한 줄 쓰면 보고서 끝</h2><span className="inline" style={{ gap: 6 }}><Btn small id="btnBackTop" title="출장 목록으로 돌아가요 (쓰던 내용은 남아요)" onClick={back}>← 목록</Btn><GuideBtn k="report" /><Btn small id="btnNewReport" title="영수증·메모·경비 등 입력 중인 보고서 내용을 모두 비우고 신청 내용으로 다시 시작" onClick={rp.restart}>새로 작성</Btn></span></div>
      <Steps v={v} />
      <DropZone id="r_drop" onFiles={rp.addFiles}><b>① 영수증·증빙을 여기에 끌어다 놓기 (선택)</b><span>이미지·PDF 여러 개 한꺼번에 — 정산할 게 없으면 비워 두세요</span><Btn small id="btnPickReceipts" onClick={async () => rp.addFiles((await rpc('/api/pick-proofs', { many: true })).paths || [])}>파일 고르기</Btn></DropZone>
      <div className="chips" id="rq_files" style={{ margin: '0 0 10px' }}>{v.files.map((p, i) => <span key={p} className="chip"><span className="nm" title={p}>{baseName(p)}</span><button type="button" title="빼기" onClick={() => rp.setFiles(v.files.filter((_, k) => k !== i))}>×</button></span>)}</div>
      <div className="qrow"><TypingArea id="rq_memo" examples={EXAMPLES} head="② 예: " reg={f('memo', { onChange: rp.sync })} title="한 줄이면 돼요. 작업일지나 카톡을 그대로 붙여 넣으면 더 자세히 써요" /><Btn primary glow id="btnRQuick" disabled={blank(v.memo) || rp.busy} onClick={rp.quick}>✦ 자동 작성</Btn></div>
      <div className="qstatus" id="rq_status" role="status">{rp.status}</div>
      <Link className="pre-skip" id="rManual" onClick={rp.start}>직접 하나씩 입력할게요 ›</Link>
    </div>
    <div className="result">
      <Receipt rows={pays} out={out} />
      <Ready p="r" items={items} btnId="btnReport" label="그룹웨어에 정산 입력하기" busy={filling} onSubmit={() => submit(rp, title, setFilling)} title={<div className="title-preview" id="r_title">{title}</div>} errId="r_err" err={rp.err}>
        <p className="sub" style={{ margin: '10px 0 0' }}>승인된 신청 품의로 품의서승인 → 결의서전송 창에서 지출 결의서·채주내역(영수증마다)·환원까지 채우고 멈춰요. <b>[전송]은 직접</b> 확인하고 누르세요.</p>
        <Btn id="btnBack" style={{ width: '100%', marginTop: 8 }} onClick={back}>목록으로</Btn></Ready>
    </div>
    <Fold id="rFold" sub="보고서 본문·출장일정·정산 경비예요. 고칠 게 있을 때만 펼치세요">
      <div className="card">
        <h2 id="r_heading">{doc?.draft.reason}</h2><p className="sub" id="r_trip">{doc?.sub}</p>
        {[['period', '출장일시'], ['destination', '출장지'], ['visit_org', '방문기관'], ['companions', '동행자']].map(([k, t]) => <Row key={k} label={t}><input id={`r_${k}`} {...f(k)} /></Row>)}
        <Row label="출장목적" top><textarea id="r_purpose" {...f('purpose')} /></Row>
        <Row label="담당업무 및 보고사항" top><textarea id="r_report" style={{ minHeight: 140 }} placeholder="수행 내용, 결과, 이슈, 후속 조치" {...f('report')} /></Row>
      </div>
      <div className="card"><h2>출장일정</h2>
        {v.sched.some(s => s.est) && <p className="sub" id="r_est"><em className="est">추정</em> 은 지도 소요시간이나 기본 근무시간으로 넣은 시각이에요. 실제와 다르면 고쳐 주세요. 그룹웨어에는 시각만 들어가요.</p>}
        <table className="ed" id="r_sched"><thead><tr><th style={{ width: '27%' }}>일자·시각</th><th style={{ width: '22%' }}>장소</th><th>세부 활동 내용</th><th /></tr></thead><tbody>{rp.sched.fields.map((r, i) => <tr key={r.id} className={v.sched[i]?.est ? 'est' : undefined}><td><div className="when"><input {...f(`sched.${i}.date`, { onChange: () => form.setValue(`sched.${i}.est`, false) })} />{v.sched[i]?.est && <em className="est">추정</em>}</div></td><td><input {...f(`sched.${i}.place`)} /></td><td><textarea rows={1} style={{ minHeight: 38 }} {...f(`sched.${i}.detail`)} /></td><td><Btn small aria-label="이 줄 지우기" onClick={() => rp.sched.remove(i)}>✕</Btn></td></tr>)}</tbody></table>
        <Btn small id="btnAddDay" style={{ marginTop: 6 }} onClick={() => rp.sched.append({ date: '', place: '', detail: '', est: false }, { shouldFocus: false })}>+ 일정 추가</Btn></div>
      <Expenses rp={rp} total={pays.reduce((s, r) => s + num(r.amount), 0)} out={v.exps.filter(r => !claimable(r, rp.mode)).length} />
      <AiChat key={doc?.id} ids={{ prompt: 'btnRPrompt', copied: 'rcopied', paste: 'rPaste', fill: 'btnRFill', err: 'rErr' }} steps={['위 "한 줄 메모" 칸에 출장에서 한 일 쓰기', '[프롬프트 복사] → AI에 붙여 넣고 보내기', '답변 전체를 아래에 붙여 넣기']}
        missing={'위 "한 줄 메모" 칸에 한 일을 먼저 써 주세요.'} copiedText="메모까지 포함해 복사됨" getPrompt={() => { if (!blank(v.memo)) return doc.prompt + v.memo.trim() + '\n'; focusNow('#rq_memo'); return null; }} onFill={d => rp.fill({ ...rp.data(true), ...d })} />
    </Fold>
  </div>;
}

const HINT = { car: w => ` 자차 유류대는 [🚗 유류대 조회]로 네이버 지도(${w}) 캡처를 증빙으로 넣어요. 통행료·하이패스는 영수증을 [+ 경비 추가]로 따로 올리세요.`, corporate: () => ' 법인차량은 주유소 영수증을 증빙으로 넣어 주세요.', transit: () => ' 대중교통은 승차권·영수증을 증빙으로 넣어 주세요.', '': () => ' 신청서에서 교통편을 못 읽었어요. 자차였으면 [🚗 유류대 조회], 대중교통이면 승차권 영수증을 넣어 주세요.' };
function Expenses({ rp, total, out }) {
  const { config } = useMeta(), { mode, exps, v } = rp;
  return <div className="card">
    <div className="h2row"><h2>정산 경비</h2>{(!mode || mode === 'car') && <Btn small id="btnFuel" title="네이버 지도 자동차 길찾기를 내 차 연료·연비 8km/L 로 조회해 금액과 캡처(증빙)를 넣어요" onClick={rp.lookupFuel}>🚗 유류대 조회</Btn>}</div>
    <p className="sub">실제 쓴 금액으로 고쳐 주세요. 영수증은 위 [자동 작성]에 넣으면 AI 가 읽어서 채워요.<span id="r_fuel_hint">{(HINT[mode] || HINT[''])(config.carFuel === 'electric' ? '내 차 기준 (전기차, 네이버 기본 전비)' : '내 차 연료·연비 8km/L')}</span></p>
    <table className="ed" id="r_exp" style={{ tableLayout: 'fixed' }}><thead><tr><th style={{ width: '16%' }}>예산과목</th><th style={{ width: '13%' }}>금액(원)</th><th style={{ width: '11%' }}>결제</th><th style={{ width: '30%' }}>인원 · 적요 <span style={{ fontWeight: 400 }}>(= 거래처비고)</span></th><th>증빙 <span style={{ fontWeight: 400 }}>(이미지·PDF)</span></th><th style={{ width: 52 }} /></tr></thead>
      <tbody>{exps.fields.map((x, i) => v.exps[i] && <ExpenseRow key={x.id} rp={rp} i={i} r={v.exps[i]} />)}</tbody></table>
    <Btn small id="btnAddRExp" style={{ marginTop: 6 }} onClick={() => exps.append(toRow({ touched: true }), { shouldFocus: false })}>+ 경비 추가</Btn>
    <div className="total"><span>정산 합계</span><span id="r_total">{won(total)}{out > 0 && ` (영수증 없는 ${out}줄 제외)`}</span></div>
    <p className="sub" id="r_attach" style={{ margin: '10px 0 0' }}>{v.attachments.length > 0 && `첨부: ${v.attachments.map(baseName).join(', ')}`}</p>
  </div>;
}

function ExpenseRow({ rp, i, r }) {
  const meta = useMeta(), { f, money, form } = rp, ok = claimable(r, rp.mode), at = k => `exps.${i}.${k}`, now = () => form.getValues(`exps.${i}`);
  /** 사람이 고친 줄로 표시하고, 딸린 값을 맞춤 */
  const set = p => rp.patch(r.rid, { touched: true, ...p }), novat = () => { const x = now(); return x.nvAuto ? { noVat: guessNoVat(x) } : {}; };
  const onMemo = () => {   // 적요의 날짜·끼니가 AI 가 읽은 값과 다르면 사람 것이 기준
    const x = now(), md = /^\s*(\d{1,2})\/(\d{1,2})/.exec(x.memo), kind = MEALS.find(([, re]) => re.test(x.memo))?.[0];
    set({ ...novat(), ...(md && x.date && (+md[1] !== +x.date.slice(5, 7) || +md[2] !== +x.date.slice(8, 10)) && { date: '' }), ...(kind && x.meal && kind !== x.meal && { meal: '' }) });
  };
  const onPeople = e => {
    const n = e.target.value.replace(/[^\d]/g, '').slice(0, 2), x = now();
    set({ people: n, ...(n && { memo: withPeople(x.memo, Number(n)) }), ...(x.paid && { amount: moneyText(x.paid), paid: '', mealOk: '' }) });   // 한도로 깎은 뒤 인원을 늘리면 영수증 금액에서 다시
  };
  return <tr className={r.ai ? 'fromai' : undefined} style={ok ? undefined : { opacity: .5 }} title={ok ? undefined : '영수증이 없어 정산에서 빠져요'}>
    <td><select {...f(at('item'), { className: 'item', onChange: () => set(novat()) })}>{options(Object.keys(meta.items).map(k => [k, itemName(meta, k)]))}</select></td>
    <td><input {...money(at('amount'), { className: 'amt', onChange: () => set({ paid: '', mealOk: '' }) })} /></td>
    <td><select {...f(at('pay'), { className: 'pay', onChange: () => set({}) })}>{options(Object.entries(PAY))}</select>{r.pay === 'card' && <label className="novat" title="항공권·주유비 등 부가세 공제가 안 되는 건: 부가세 0, 공급가액 = 결제 금액"><input type="checkbox" {...f(at('noVat'), { className: 'nv', onChange: () => set({ nvAuto: false }) })} /> 면세</label>}</td>
    <td><div className="memo-wrap">{r.item === 'meal' && <span className="ppl-box"><input inputMode="numeric" title="몇 명이 먹었는지 (설정의 식대 기준과 가격으로 짐작해 넣어요)" {...f(at('people'), { className: 'ppl', onChange: onPeople })} />명</span>}<input placeholder={rp.reading.includes(r.rid) ? 'AI 가 영수증 읽는 중…' : '날짜·내용 (예: 9/28 1인 석식)'} {...f(at('memo'), { className: 'memo', onChange: onMemo })} /></div></td>
    <td className="proof"><Btn small className="add" onClick={() => rp.addProofs(r.rid)}>{r.proofs.length ? '+ 더 첨부' : '+ 증빙 첨부'}</Btn><div className="files">{r.proofs.length ? r.proofs.map(p => <FileChip key={p} path={p} onRemove={() => rp.patch(r.rid, { proofs: r.proofs.filter(x => x !== p) })} />) : <div className="empty">영수증 사진이나 PDF (없으면 정산에서 빠져요)</div>}</div></td>
    <td><Btn small className="del" aria-label="이 줄 지우기" onClick={() => rp.exps.remove(i)}>✕</Btn></td></tr>;
}
