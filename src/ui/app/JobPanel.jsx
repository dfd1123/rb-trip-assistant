import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { rpc } from '../lib/api';
import { jobUi, useJobPolling, answer, cancelJob, closePanel, jobState, isBusy } from '../lib/job';
import { Modal } from '../lib/dialog';
import { num } from '../lib/format';
import { Btn } from '../components/bits';
import { PlaceInput } from '../components/AutoInput';

/** 작업 중 화면 가리기 */
export function Dim() {
  const { dim, what, step, pen } = jobUi.use();
  return <div id="dim" className={dim ? 'on' : undefined}><div className="wani">
    <div className="desk"><div className="paper"><i /><i /><i /><i /><i /><i /></div><div className="pen">{pen}</div><div className="face" /></div>
    <b><span id="dimWhat">{what}</span><span className="dots" /></b><div className="step" id="dimStep">{step}</div>
  </div></div>;
}

/** 오른쪽 아래 작업 창: 기록·질문·취소 */
export function JobPanel() {
  useJobPolling();
  const { panel, title, log, spin, cancel, show, ask, text } = jobUi.use(), pre = useRef(null);
  useLayoutEffect(() => { pre.current.scrollTop = 1e9; }, [log]);
  const close = async () => {
    if (!cancel) return closePanel();   // 이 창의 작업은 끝났음 (뒤에서 도는 다른 작업은 안 건드림)
    if (isBusy(await jobState()) && !confirm('진행 중인 작업을 취소할까요?\n만들던 그룹웨어 품의도 지워요. (작업을 계속하려면 [취소])')) return;
    cancelJob(); closePanel();
  };
  return <>
    <div id="jobPanel" style={{ display: panel ? 'block' : 'none' }}>
      <header><span className="inline"><b id="jobTitle">{title}</b><span id="jobSpin" className={spin ? 'on' : undefined} /></span><span className="inline">
        {show && <Btn small id="jobShow" title="뒤에서 작업 중인 창을 띄워서 직접 확인·수정" onClick={() => rpc(show.hide ? '/api/gw/hide' : '/api/gw/show')}>{show.label}</Btn>}
        {cancel && <Btn small id="jobCancel" onClick={cancelJob}>취소</Btn>}
        <Btn small id="jobClose" onClick={close}>닫기</Btn></span></header>
      <pre id="jobLog" ref={pre}>{log}</pre>
      {ask && <Ask key={ask.text} q={ask} />}
    </div>
    {text && <AskModal key={text.text} q={text} job={text.job} />}
  </>;
}

function Ask({ q }) {
  const [v, setV] = useState(''), [bad, setBad] = useState(false), int = q.type === 'int', yesNo = q.type === 'confirm';
  const yes = () => { if (!int) return answer(true); if (!/^\s*\d[\d,]*\s*원?\s*$/.test(v.normalize('NFKC'))) return setBad(true); answer(num(v)); };   // '3만' 같은 글은 안 받음
  return <div id="jobAsk" style={{ display: 'block' }}><p id="jobQ">{q.text}</p><p className="sub" style={{ margin: '-4px 0 8px' }}>작업은 뒤에서 진행 중이에요. 직접 손봐야 하면 위 [작업 중인 창 열기]로 뜬 창에서 하세요. 따로 연 브라우저에서 고치면 도우미가 못 봐요.</p>
    <div className="inline">{int && <input id="jobInput" inputMode="numeric" className={bad ? 'need' : undefined} placeholder="숫자 입력" value={v} onChange={e => { setV(e.target.value); setBad(false); }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); yes(); } }} />}
      {yesNo && <Btn id="jobNo" onClick={() => answer(false)}>아니오</Btn>}<button className="btn primary" type="button" id="jobYes" onClick={yes}>{yesNo ? '예' : int ? '입력' : '계속'}</button></div></div>;
}

/** 작업이 글이나 고르기로 묻는 창 (출장지 다시 찾기, 거래처 고르기 …) */
function AskModal({ q, job }) {
  const { register, getValues, setFocus } = useForm({ defaultValues: { v: q.def || '' } });
  const choice = q.type === 'choice', fare = !job || job.kind === 'fare' || /네이버 지도/.test(q.text || '');
  useEffect(() => { if (!choice) setFocus('v', { shouldSelect: true }); }, []);
  const go = () => { const v = getValues('v').trim(); if (v) answer(v); else setFocus('v'); };
  const title = (fare ? '📍 ' : '') + (job?.title ? `${job.title} — ` : '') + (!fare ? '골라 주세요' : choice ? '어디로 가나요?' : '출장지를 다시 알려 주세요');
  // 지도가 아닌 고르기는 '다시 찾기'가 없어 작업 취소
  return <Modal id="askModal" title={title} titleId="askTitle" width={520} footStyle={{ justifyContent: 'flex-end' }} foot={<>
    <Btn id="askSkip" onClick={() => { if (fare) return answer(''); jobUi.set({ text: null }); cancelJob(); }}>{!fare ? '작업 취소' : choice ? '다른 이름으로 다시 찾기' : '금액 직접 입력'}</Btn>
    {!choice && <button className="btn primary" type="button" id="askGo" onClick={go}>다시 조회</button>}</>}>
    <p id="askQ" style={{ whiteSpace: 'pre-line', margin: '0 0 12px', lineHeight: 1.6 }}>{q.text}</p>
    {choice ? <div id="askChoices">{(q.def || []).map((label, i) => { const [name, addr] = String(label).split(' — '); return <button key={i} type="button" onClick={() => answer(i)}>{name}{addr && <small>{addr}</small>}</button>; })}</div>
      : <PlaceInput id="askInput" acId="askAc" reg={register('v')} onPick={pl => answer(pl.name)} onEnter={go} />}
  </Modal>;
}
