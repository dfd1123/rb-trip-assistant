import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { rpc, saved } from '../../lib/api';
import { ConfirmDialog, Modal } from '../../lib/dialog';
import { baseName, moneyText, num, won } from '../../lib/format';
import { focusNow } from '../../lib/ui';
import { useFields } from '../../lib/form';
import { Btn, DropZone } from '../../components/bits';
import { ItemSelect } from './budget';

const add = ls => ls.reduce((s, l) => s + l.amount, 0);

/** 개인 AI 도구 ① 지원 한도 → 금액 | 0(한도 없음) | null(취소). 앱이 정하지 않고 묻고, 지난번 값은 미리 채움 */
export function AiLimit({ total, close }) {
  const form = useForm({ defaultValues: { limit: moneyText(saved.get('pq_limit')) } }), { money } = useFields(form), [err, setErr] = useState(''), v = num(useWatch({ control: form.control, name: 'limit' }));
  useEffect(() => { const t = setTimeout(() => form.setFocus('limit'), 50); return () => clearTimeout(t); }, []);
  const done = x => { saved.set('pq_limit', x ? String(x) : ''); close(x); }, ok = () => v ? done(v) : setErr('한도 금액을 넣거나 [한도 없음]을 누르세요.');
  return <Modal id="aiLimitModal" title="💰 지원 한도가 있나요?" width={480} xId="alX" onX={() => close(null)} onEnter={ok}
    foot={<><Btn id="alNone" style={{ marginRight: 'auto' }} onClick={() => done(0)}>한도 없음</Btn><Btn id="alCancel" onClick={() => close(null)}>취소</Btn><Btn primary glow id="alOk" onClick={ok}>다음</Btn></>}>
    <p style={{ margin: '0 0 10px' }}>AI 도구 비용 지원에 한도가 있으면 금액을 넣어 주세요. 청구 합계가 넘으면 <b>한도까지만</b> 품의해요.</p>
    <div className="row"><label htmlFor="al_limit">지원 한도</label><input id="al_limit" placeholder="예: 50,000" {...money('limit', { onChange: () => setErr('') })} /></div>
    <p className="sub" id="al_sum" style={{ margin: '4px 0 0' }}>청구 합계 {won(total)}{v > 0 && (total > v ? ` → ${won(v)}으로 품의해요` : ' — 한도 안이에요')}</p><div className="err" id="al_err" role="alert">{err}</div></Modal>;
}

/** ② 동의서 → 파일 경로 | ''(건너뛰기) | null(취소). 개인용인지 팀용인지 앱은 모르므로 물음. 올린 파일은 이 PC에 기억 */
export function AiConsent({ close }) {
  const [file, setFile] = useState(saved.get('pq_consent')), [err, setErr] = useState('');
  const keep = f => { setErr(''); setFile(f); if (f) saved.set('pq_consent', f); else saved.del('pq_consent'); };
  const take = f => { if (f) /\.(pdf|png|jpe?g|webp)$/i.test(f) ? keep(f) : setErr('동의서는 PDF·이미지 파일이어야 해요.'); };
  return <Modal id="aiConsentModal" title="개인 AI 도구 이용 품의인가요?" xId="acX" onX={() => close(null)}
    foot={<><Btn id="acSkip" style={{ marginRight: 'auto' }} onClick={() => close('')}>건너뛰기</Btn><Btn id="acCancel" onClick={() => close(null)}>취소</Btn><Btn primary glow id="acOk" onClick={() => file ? close(file) : setErr('동의서를 올려 주세요. 팀에서 같이 쓰는 도구면 [건너뛰기]를 누르세요.')}>확인</Btn></>}>
    <p style={{ margin: '0 0 10px' }}><b>개인용</b>이면 <b>AI 도구 이용 지원 및 비용 환수에 관한 동의서</b>를 첨부해요. <b>팀용</b>이면 [건너뛰기].</p>
    <div className="ac-steps">{['기안서 작성', 'Flex 서명 요청 옴', 'Flex에서 서명', '내 프로필 › 계약서 탭에서 다운로드'].flatMap((t, i) => [i > 0 && <em key={`e${i}`}>→</em>, <span key={i}><i>{i + 1}</i>{t}</span>])}</div>
    <DropZone id="ac_drop" className={`drop${file ? ' has' : ''}`} onFiles={([f]) => take(f)}>{file
      ? <div className="pofile" id="ac_card"><span className="ico">✍️</span><div className="meta"><b id="ac_name" title={file}>{baseName(file)}</b><small>그룹웨어 품의에 첨부돼요</small></div><span className="acts"><Btn small id="btnAcClear" title="동의서 빼기" aria-label="동의서 빼기" onClick={() => keep('')}>✕</Btn></span></div>
      : <div className="empty"><b>동의서를 여기에 끌어다 놓기</b><span>PDF · 이미지 1개</span><Btn small id="btnAcPick" onClick={async () => take((await rpc('/api/pick-po', { what: 'consent' })).path)}>파일 고르기</Btn></div>}</DropZone>
    <div className="err" id="ac_err" role="alert">{err}</div></Modal>;
}

/** 보낼 내용 확인 → {codes: 줄마다 고른 예산과목, day: 매달 알림 받을 날 | 0} | false */
export function PuiConfirm({ data, aiTool, close }) {
  const { register, control, setValue } = useForm({ defaultValues: { codes: data.lines.map(l => l.code), repeat: false, day: '' } }), v = useWatch({ control }), day = Number(v.day), dayOk = Number.isInteger(day) && day >= 1 && day <= 31;
  let left = data.limit || 0; const lines = data.limit ? data.lines.map(l => { const amount = Math.min(l.amount, Math.max(0, left)); left -= amount; return { ...l, amount, cut: amount !== l.amount }; }) : data.lines, total = add(data.lines);   // 엔진 R.capTotal 과 같은 규칙 (실제로 깎는 건 엔진)
  return <ConfirmDialog title="이대로 지출 품의를 올릴까요?" note="결재양식 '품의서입력(복수)지출'로 본문까지 채워 [보관]해요. 결재선 지정과 [상신]은 직접." locked={v.repeat && !dayOk} onYes={() => close({ codes: v.codes, day: v.repeat ? day : 0 })} close={close} body={<>
    <div className="cf-title">{data.title || data.memo}</div>
    <dl className="cf-grid"><dt>적요</dt><dd>{data.memo}</dd><dt>청구서 및 견적서</dt><dd>{data.files.map((f, i) => <span key={f}>{i > 0 && <br />}{baseName(f)}</span>)}</dd>{data.rate && <><dt>환율</dt><dd>USD {won(data.rate.rate)} ({data.rate.date} 매매기준율, 조회 결과 첨부)</dd></>}<dt>품의목적</dt><dd>{data.purpose}</dd>
      {lines.flatMap((l, i) => [<dt key={i}>예산과목</dt>, <dd key={`${i}v`}><ItemSelect className="cf-item" style={{ width: '100%' }} value={v.codes[i]} label={l.label} onChange={e => setValue(`codes.${i}`, e.target.value)} /><br />{won(l.amount)}{l.cut && ' (한도로 깎음)'} · {l.memo}</dd>])}
      <dt>합계</dt><dd><b>{won(add(lines))}</b></dd>
      {aiTool && <><dt>지원 한도</dt><dd>{data.limit ? <><b>{won(data.limit)}</b>{total > data.limit ? ` — 청구 ${won(total)}에서 넘는 만큼 깎음` : ' — 청구 합계가 한도 안'}</> : '없음'}</dd></>}{data.ai_tool && <><dt>동의서</dt><dd>{baseName(data.consent)}</dd></>}</dl>
    <div className={`cf-repeat${v.repeat ? ' on' : ''}`}><label className="cf-repeat-head"><input type="checkbox" id="cf_repeat" {...register('repeat', { onChange: e => { if (e.target.checked) focusNow('#cf_day'); } })} /><b>🔔 매달 알림 받기</b></label>
      <div className="cf-repeat-day">다음 달부터 매달 <input type="number" id="cf_day" min="1" max="31" placeholder="일" aria-label="알림 받을 날" {...register('day')} disabled={!v.repeat} /> 일에 알려 줘요 — 그때 새 청구서만 넣고 바로 올리면 돼요 <span className="err" id="cf_day_err">{v.repeat && !dayOk && (v.day ? '1~31 사이로 넣어 주세요' : '며칠에 알릴지 넣어 주세요')}</span></div></div></>} />;
}
