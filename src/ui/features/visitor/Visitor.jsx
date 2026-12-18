import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { rpc } from '../../lib/api';
import { runJob, alertErr } from '../../lib/job';
import { Modal, confirmSubmit } from '../../lib/dialog';
import { DONE } from '../../lib/format';
import { focusNow } from '../../lib/ui';
import { go, useShown, useSub, useTabEnter } from '../../lib/router';
import { Btn, GuideBtn, HistSelect, Link, Pill, Ready, RefreshIcon, Row, Seg, TimePicker, TypingArea, ViewTabs } from '../../components/bits';
import { useSentList } from '../../lib/useSentList';
import { useVisitor } from './useVisitor';
import { isBC, shooting, shortTitle, vis } from './model';

const EXAMPLES = ['11/5 14~16시 현대자동차 김철수 부장 외 2명, 7층 외부회의실에서 AMR 협업 미팅, 촬영 없음', '다음주 화 10시 KAIST 이영희 교수 1층 쇼룸 견학', '11/12~13 두산로보틱스 3명 5층 연구실 공동 시험, 시연 영상 촬영 필요'];
const TYPES = [['A', 'A 일반 견학', '1층 로비·쇼룸 견학만'], ['B', 'B 층별 투어', '각 층 복도·공용 라운지·외부 회의실'], ['C', 'C 내부 공간', '사무실·연구 공간 내부 (방문 사무실 부서장 결재 필요)']];

export default function Visitor() {
  const shown = useShown('visitor'), list = useSub('visitor') === 'list', vs = useVisitor();
  useTabEnter('visitor', vs.mine);
  return <section id="tab-visitor" className={shown ? undefined : 'hidden'}>
    <ViewTabs id="vs_view_seg" name="vs_view" value={list ? 'list' : 'new'} items={[['new', '✍️ 새 방문 신청'], ['list', '📋 신청한 방문']]} onPick={v => go('visitor', v === 'list' ? v : '')} />
    <NewVisit vs={vs} hidden={list} /><History />
  </section>;
}

/** 보낼 내용 확인 → 그룹웨어 작성 창에 입력 */
async function send(vs) {
  const d = await vs.prepare(); if (!d) return;
  const steps = vis().lines?.[d.type] || [], rows = [['유형', d.type], ['방문자', `${[d.org, d.name, d.position].filter(Boolean).join(' ')} · ${d.count}명`], ['일정', `${[d.date, d.date_end].filter(Boolean).join(' ~ ')} ${d.time}`], ['목적', d.purpose],
    ['구역', d.areas.map(a => a.area + (a.detail ? ` (${a.detail})` : '')).join(', ')], ['촬영/녹음', d.shoot.join(', ')], ['긴급 사유', d.urgent_reason]].filter(([k, x], i) => i < 4 || x);
  const ok = await confirmSubmit({ title: '이대로 그룹웨어에 입력할까요?', note: '본문·수신및참조(경영지원부)까지 채워요. 결재선 지정과 [상신]은 직접.', body: <>
    <div className="cf-line"><h4>⚠️ 결재선은 직접 지정해요 — 유형 {d.type}</h4><div className="flow">{steps.flatMap((x, i) => [i > 0 && <span key={`s${i}`}>→</span>, <b key={i}>{x}</b>])}</div>
      <p>작성 창이 뜨면 이 순서로 결재선을 지정한 뒤 [상신]을 눌러 주세요.{d.type === 'C' && <> <b>방문 사무실 사업부서장</b>을 꼭 추가해요.</>}{d.type !== 'A' && ` 결재가 끝나면 '신청한 방문'에서 신청서와 보안 준수 서약서(${d.count}부)를 인쇄해요. 신청서는 경영지원부에 내고, 서약서는 방문객 각자에게 서명을 받아 출입증을 반납할 때 내요.`}</p></div>
    <div className="cf-title">{d.title}</div>
    <dl className="cf-grid">{rows.flatMap(([k, x]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{x}</dd>])}</dl></> });
  if (ok) runJob('방문객 신청서 입력', '/api/job/visitor', { data: d }, () => vs.clear('그룹웨어 작성 창에 채웠어요. 결재선을 지정하고 [상신]을 눌러 주세요.'));   // 비우지 않으면 다음에 같은 방문이 또 신청됨
}

/** 칸 묶음들 (이름 → 줄). 폼과 [하나씩 묻기] 창이 같은 칸을 나눠 씀 */
function rowsOf(vs) {
  const { v, d, f, form } = vs, more = shooting(d), text = (k, label, p) => <Row key={k} label={label}><input id={`vs_${k}`} {...p} {...f(k)} /></Row>;
  return {
    type: <Row key="type" label="방문 유형"><Seg id="vs_type_seg" items={TYPES} reg={f('type')} /></Row>,
    name: text('name', '방문자 성명', { placeholder: '대표 방문자' }), org: text('org', '소속(회사명)'), position: text('position', '직위'), phone: text('phone', '연락처'),
    count: <Row key="count" label="방문 인원"><div className="inline"><input id="vs_count" type="number" min="1" style={{ width: 90 }} {...f('count')} />명</div></Row>,
    car: text('car', '방문 차량', { placeholder: '있는 경우 (차량번호·차종)' }),
    date: <Row key="date" label="방문 일정"><div className="inline"><input type="date" id="vs_date" style={{ width: 'auto' }} {...f('date')} />~<input type="date" id="vs_date_end" style={{ width: 'auto' }} title="하루면 비워 두세요" {...f('date_end')} /></div></Row>,
    time: <Row key="time" label="방문 시간"><div className="inline" style={{ gap: 6 }}><TimePicker form={form} name="t1" id="vs_t1" title="시작" style={{ flex: 1 }} onPick={vs.onStart} /><span>~</span><TimePicker form={form} name="t2" id="vs_t2" title="끝 (시작을 고르면 1시간 뒤로 채워져요)" style={{ flex: 1 }} /></div></Row>,
    purpose: text('purpose', '방문 목적'), dept: text('dept', '요청 부서'), host: text('host', '담당자'),
    areas: isBC(d) && <Row key="areas" label="출입 요청 구역"><div id="vs_areas">{v.areas.map(({ area }, i) => <div key={area} className="inline" style={{ marginBottom: 4 }}><label className="inline" style={{ gap: 4, minWidth: 110 }}><input type="checkbox" style={{ width: 'auto' }} {...f(`areas.${i}.on`, { className: 'vs-area' })} />{area}</label>
      {area === '1층' || area === '7층 대회의실' ? <span className="sub">{area === '1층' && '로비/쇼룸/회의실 등 출입 게이트 내'}</span> : <input data-area={area} placeholder="세부 장소 (예: 외부회의실)" {...f(`areas.${i}.detail`, { className: 'vs-detail' })} />}</div>)}</div></Row>,
    shoot: isBC(d) && <Row key="shoot" label="촬영/녹음"><div className="seg" id="vs_shoot">{vis().shoots.map(o => <label key={o}><input type="checkbox" value={o} {...f('shoot', { className: 'vs-shoot', onChange: vs.onShoot })} />{o}</label>)}</div></Row>,
    shootMore: isBC(d) && more && <div key="shootMore" id="vs_shoot_more">
      {d.shoot.includes('기타') && <Row id="vs_shoot_etc_row" label="기타 내용"><input id="vs_shoot_etc" {...f('shoot_etc')} /></Row>}
      <Row label="촬영/녹음 목적"><input id="vs_shoot_purpose" {...f('shoot_purpose')} /></Row>
      <Row label="허용 범위"><Seg items={[['지정 구역 내', '지정 구역 내'], ['별도협의', '별도협의']]} reg={f('scope')} /></Row></div>,
    urgent: <Row key="urgent" id="vs_urgent_row" className={vs.urgent && !d.urgent_reason ? 'warn' : ''} label="긴급 방문 사유"><input id="vs_urgent" placeholder={vs.urgent ? '필수 — 방문 전 영업일·당일에 올리는 이유' : '방문 전 영업일·당일에 올리는 경우'} {...f('urgent')} /></Row>,
  };
}

function NewVisit({ vs, hidden }) {
  const { v, d, f, form, view } = vs, rows = rowsOf(vs), inAsk = vs.ask?.item.rows || [], go = () => send(vs);
  const onTitle = e => { const t = e.target.value; form.setValue('title', t); form.setValue('manual', !!t.trim()); };   // 제목을 비우면 다시 자동 제목
  return <div id="vsNew" className={[view.cls, hidden && 'hidden'].filter(Boolean).join(' ')}>
    <div className="card quick hero">
      <div className="h2row"><h2><span className="spark">✦</span> 한 줄 쓰면 외부 방문객 출입 신청서 끝</h2><span className="inline" style={{ gap: 6 }}><GuideBtn k="visitor" /><Btn small id="btnNewVisitor" title="입력 중인 내용을 모두 비움" onClick={() => vs.clear()}>새로 작성</Btn></span></div>
      <p className="sub">누가·언제·어디로·왜 오는지 적고 [그룹웨어에 보내기]를 누르세요. AI가 칸을 채우고, 빠졌거나 꼭 확인할 칸만 하나씩 물어봐요.</p>
      <div className="qrow cmd"><TypingArea id="vs_memo" examples={EXAMPLES} reg={f('memo')} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); }} /><Btn primary glow id="btnVsSend" disabled={vs.busy} onClick={go}>✦ 그룹웨어에 보내기</Btn></div>
      <HistSelect storeKey="vs_hist" onPick={m => { form.setValue('memo', m); focusNow('#vs_memo'); }} />
      <div className="qstatus" id="vs_status" role="status">{vs.status}</div>
      <Link className="pre-skip" id="vsManual" onClick={view.reveal}>전체 칸을 펼쳐서 직접 입력할게요 ›</Link>
    </div>
    <div className="result">
      <div className="card pu-form"><div className="h2row"><h2>방문 정보</h2></div>{Object.entries(rows).map(([k, row]) => !inAsk.includes(k) && row)}</div>
      <Ready p="vs" items={vs.items} btnId="btnVisitor" label="그룹웨어에 입력하기" busy={vs.busy} btnStyle={{ marginTop: 8 }} onSubmit={go} errId="vs_err" title={<input id="vs_title" aria-label="결재 문서 제목" value={v.manual ? v.title : d.title} onChange={onTitle} />}>
        <p className="sub" style={{ marginTop: 8 }}>결재작성 › 외부 방문객 내부 공간 출입 승인 요청의 건 창을 열어 본문을 채우고 수신및참조에 경영지원부(전자결재용)를 넣어요. <b>결재선은 직접 선택</b>하고 [상신]을 누르세요.<br />A: 기안자 → 담당자 · B: 기안자 → 기안부서 사업부서장 · C: 기안자 → 기안부서 사업부서장 → 방문 사무실 사업부서장. 방문 전 영업일보다 먼저 상신 (전 영업일·당일이면 긴급 방문 사유 필수).</p></Ready>
    </div>
    {vs.ask && createPortal(<AskDialog vs={vs}>{inAsk.map(k => rows[k])}</AskDialog>, document.body)}
  </div>;
}

/** 빠졌거나 확인할 칸을 한 항목씩 */
function AskDialog({ vs, children }) {
  const { item, left } = vs.ask;
  useEffect(() => { const t = setTimeout(() => ((!item.ok && document.querySelector('#vsAskRows input:not([type=checkbox]):not([type=radio])')) || document.querySelector('#vsAskNext')).focus(), 50); return () => clearTimeout(t); }, [item.label]);
  return <Modal id="vsAskModal" title={item.label} titleId="vsAskTitle" width={640} xId="vsAskX" onX={() => vs.endAsk(false)} onEnter={vs.next} head={<span className="sub" id="vsAskLeft" style={{ margin: '0 12px 0 auto' }}>{left}개 남음</span>}
    foot={<><span className="cf-note err" id="vsAskErr" role="alert">{vs.askErr}</span><Btn primary id="vsAskNext" onClick={vs.next}>{left > 1 ? '다음' : '확인 ✦'}</Btn></>}>
    <p className="sub" id="vsAskHint" style={{ margin: '0 0 12px' }}>{item.ok ? '메모로 채운 값이에요. 맞는지 보고 다르면 고쳐 주세요.' : '메모에 없어서 비어 있어요. 채워 주세요.'}</p><div id="vsAskRows" className="pu-form">{children}</div></Modal>;
}

/** 그룹웨어에 올라간 신청서와 결재 상태 */
function History() {
  const { on, rows, load, reading } = useSentList('visitor', '방문 신청 목록', '/api/job/visitor-list');
  return <div id="vsHistory" className={on ? undefined : 'hidden'}><div className="card">
    <div className="h2row"><div><h2 style={{ margin: 0 }}>신청한 방문</h2><p className="sub" style={{ margin: '2px 0 0' }}>그룹웨어에 올라간 방문객 신청서와 결재 상태예요 (최근 3개월). 유형 B·C는 결재가 끝나면 신청서를 인쇄해 경영지원부에 내고 방문증을 받아요. 보안 준수 서약서는 방문객 각자에게 서명을 받아 출입증을 반납할 때 내요.</p></div><span className="inline" style={{ gap: 6, flex: 'none' }}><GuideBtn k="visitorList" /><Btn small id="btnVsList" onClick={load}><RefreshIcon on={reading} size={14} /> 새로고침</Btn></span></div>
    <div id="vsList" className="list">{!rows ? <p className="sub">아직 안 읽었어요.</p> : rows.length ? rows.map(x => <Visit key={x.docId || x.docNo} x={x} />) : <p className="sub">최근 3개월에 올린 방문객 신청서가 없어요. [✍️ 새 방문 신청]에서 올리면 여기에 결재 상태와 인쇄 버튼이 생겨요.</p>}</div>
  </div></div>;
}
function Visit({ x }) {
  const [busy, setBusy] = useState(false);
  async function print() {
    setBusy(true);
    try { const r = await rpc('/api/visitor/print-doc', { docId: x.docId, formId: x.formId }); if (!r.clicked) alertErr('그룹웨어 문서 창을 열었어요. 창 위의 [인쇄 › 결재문서]를 눌러 주세요.'); } catch (e) { alertErr(e.message); } finally { setBusy(false); }
  }
  const pledge = () => rpc('/api/visitor/pledge', { copies: x.count || 1 }).catch(e => alertErr(e.message));   // 유형 B·C: 방문객 각자 서명받아 출입증 반납할 때 낼 서약서
  return <div className="item"><div><b>{shortTitle(x.title)}</b><Pill label="결재" st={x.status || ''} tip={`${x.status || ''} · ${x.docNo}`} /><div className="sub" style={{ margin: '2px 0 0' }}>{[x.date, x.docNo].filter(Boolean).join(' · ')}</div></div>
    <div className="inline"><Btn small disabled={busy} title="그룹웨어 문서 창을 열어 [인쇄 › 결재문서]를 눌러요 — 결재란까지 그룹웨어 인쇄 그대로" onClick={print}>🖨 신청서</Btn>{DONE.test(x.status) && x.pledge && <Btn small title="인쇄 창을 띄워요 — 파일로 받으려면 인쇄 창에서 PDF로 저장" onClick={pledge}>🖨 보안서약서</Btn>}</div></div>;
}
