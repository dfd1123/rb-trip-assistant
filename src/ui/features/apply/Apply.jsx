import { useEffect } from 'react';
import { rpc, useMeta, getMeta, refreshMeta, setGw } from '../../lib/api';
import { runJob } from '../../lib/job';
import { confirmSubmit } from '../../lib/dialog';
import { blank, itemName, won } from '../../lib/format';
import { act, focusNow, useAction } from '../../lib/ui';
import { useShown, useTabEnter } from '../../lib/router';
import { useTitle } from '../../lib/useTitle';
import { Btn, Fold, GuideBtn, HistSelect, Link, Ready, Row, Seg, TimePicker, TypingArea } from '../../components/bits';
import { PlaceInput } from '../../components/AutoInput';
import { AiChat, CfTable, TripTabs } from '../../components/extras';
import { CORPORATE_CARS, options } from '../../components/options';
import { askMeta } from '../../components/MetaDialog';
import { useApply, fareParts, isOv } from './useApply';
import { Ticket, applyTotal, readyItems } from './Ticket';

const EXAMPLES = ['다음주 화~목 판교 RBY1 Muscat 연동 검증, 자차, 홍길동이랑 같이', '10/23 KAI 사천 로봇 정비 당일치기, 대중교통', '1월 6일~12일 라스베가스 CES 전시 참관', '11월 첫째주 월~수 부산 고객사 데모, 법인차량 스타렉스'];
const MODE_KO = { car: '🚗 자차', transit: '🚆 대중교통', corporate: '🚐 법인차량', overseas: '✈️ 해외' };

/** [그룹웨어에 입력하기]: 빈 칸 확인 → 구분·동행자·접대비 → 보낼 내용 확인 → 작업 시작 */
async function submit(ap) {
  const { form, setErr } = ap; setErr(''); await ap.flushRecalc();   // 방금 바꾼 날짜·견적의 계산이 끝난 뒤 읽음
  let data = ap.data(); const t = data.transport, need = [], add = (bad, name) => { if (bad) need.push(name); };
  add(!data.reason, '사유'); add(!data.destination, '출장지'); add(!data.purpose, '출장목적');
  add(!data.dates.start || !form.getValues('end') || data.dates.end < data.dates.start, '날짜');
  if (data.scope === '해외') { add(!data.grade, '국가 등급'); add(!(data.rate > 0) || !data.rate_shot, '환율'); add(!data.expenses.some(e => e.item === 'airfare'), '항공권'); }
  else if (!t.mode) need.push('교통편');
  else add(t.mode !== 'corporate' && t.total === undefined, '교통비');
  if (need.length) { ap.need(need); return setErr(`${need.join(', ')}을(를) 넣어 주세요.`); }
  const noAmt = form.getValues('exps').flatMap((r, i) => blank(r.amount) ? [i] : []);   // 빈 칸 ≠ 0원
  if (noAmt.length) { noAmt.forEach(i => form.setError(`exps.${i}.amount`, { type: 'need' })); return setErr(`금액이 빈 경비 ${noAmt.length}줄이 있어요. 금액을 넣거나 그 줄을 지워 주세요 (0원이면 0).`); }

  const { entertainment, ...meta } = await askMeta(data, { cats: ['일반', '연구과제'], projCat: '연구과제', ent: true }) || {}; if (!meta.category) return;
  ap.put({ category: meta.category, project: meta.project, companions: meta.companions.join(', '), companionPurpose: meta.companion_purpose });
  const all = form.getValues('exps'), old = all.filter(r => r.item === 'entertainment'), rest = all.filter(r => r.item !== 'entertainment');   // 접대비는 창에서 고른 대로 한 줄
  ap.rows.replace(entertainment === null ? rest : [...rest, { item: 'entertainment', amount: entertainment.toLocaleString('ko-KR'), memo: old[0]?.memo || '', user: 'added' }]);
  data = { ...ap.data(), ...meta };
  const research = data.category === '연구과제';   // 사업 = 그 과제로 품의 → 참여연구원이어야 사업코드도움에 나오고 결재가 남
  if (research && !await confirmSubmit({ title: '잠깐! 과제의 참여연구원이 맞으시죠?', yes: '네, 맞아요', note: "참여연구원이 아니면 [취소] 후 출장구분을 '일반'으로 바꿔 주세요.", body: <><div className="cf-title">{data.project}</div>
    <p>연구과제 출장은 품의의 <b>사업을 이 과제</b>로, 예산과목을 <b>선급과제비(연구활동비)</b>로 올려요.</p>
    <p>이 과제에 <b>참여연구원으로 등록</b>돼 있어야 해요. 아니면 경영지원부에 먼저 확인해 주세요.</p></> })) return;
  let plan; try { plan = await rpc('/api/plan', data); } catch (e) { return setErr(e.message); }

  const { fare, margin } = fareParts(form.getValues()), tr = data.transport;
  let rows = [...(tr.mode !== 'corporate' && tr.total != null ? [['교통비', margin ? `왕복 ${won(fare)} + 여유 ${won(margin)}` : '왕복', fare + margin]] : []), ...plan.expenses.map(e => [itemName(getMeta(), e.item), e.memo || '', e.amount])];
  if (research) rows = rows.map(([item, memo, n]) => ['선급과제비(연구활동비)', `${item}${memo ? ' · ' + memo : ''}`, n]);   // 엔진과 같게: 과제 출장은 예산과목이 하나
  const ok = await confirmSubmit({ title: '출장신청, 이대로 올릴까요?', note: <>보내면 품의서입력 → 결재상신 → 본문까지 채우고 작성 창을 띄워요. <b>보관·상신은 직접</b> 눌러요.</>, body: <>
    <div className="cf-title">{plan.title}</div>
    <dl className="cf-grid"><dt>출장지</dt><dd>{data.destination}</dd><dt>기간</dt><dd>{data.dates.start} {data.dates.start_time} ~ {data.dates.end} {data.dates.end_time}</dd>
      <dt>교통편</dt><dd>{MODE_KO[tr.mode] || '-'}{tr.corporate_car ? ` · ${tr.corporate_car}` : ''}{data.scope === '해외' ? ` · ${data.grade} 등급 · USD ${Math.round(data.rate).toLocaleString('en-US')}원 (한국수출입은행, ${data.rate_date} 캡처 첨부)` : ''}</dd>
      <dt>구분</dt><dd>{data.category}{data.project ? ` · ${data.project}` : ''}</dd>
      {data.companions.length > 0 && <><dt>동행자</dt><dd>{data.companions.join(', ')} · {data.companion_purpose}</dd></>}
      <dt>출장목적</dt><dd>{data.purpose}</dd></dl>
    <div className="cf-sec">경비 (품의)</div><CfTable head={['예산과목', '적요']} rows={rows} total={rows.reduce((a, r) => a + r[2], 0)} /></> });
  if (ok) runJob('출장신청서 입력', '/api/job/apply', { data }, () => { act('trips.load'); ap.reset(); setGw(null); });   // 상태는 다음에 목록을 열 때 다시 읽음
}

function Info({ ap }) {
  const { f, form } = ap, date = name => f(name, { onChange: ap.recalcSoon, onCommit: ap.defaultTimes }), time = (name, id, title) => <TimePicker form={form} name={name} id={id} title={title} onPick={ap.recalcSoon} />;
  return <div className="card">
    <h2>출장 정보</h2>
    <p className="sub">자동으로 채운 내용을 확인하고 필요하면 고치세요.</p>
    <Row label="출장 사유"><input id="a_reason" placeholder="예: 판교 AI 사무소 RBY1-Muscat 연동 검증" {...f('reason')} /></Row>
    <Row label="출장지"><PlaceInput id="a_destination" acId="a_dest_ac" placeholder="예: 레인보우로보틱스 판교 AI 사무소" reg={f('destination', { onChange: () => ap.dropFare({ place: null, to: '' }), onCommit: ap.refare })} skip={ap.placeValid} onPick={ap.pickPlace} /></Row>
    <Row label="출발"><div className="two"><input type="date" id="a_start" {...date('start')} />{time('startTime', 'a_start_time', '출발 시각')}</div></Row>
    <Row label="복귀"><div className="two"><input type="date" id="a_end" {...date('end')} />{time('endTime', 'a_end_time', '복귀 시각')}</div></Row>
    <Row label="출장목적" top><textarea id="a_purpose" placeholder="무엇을, 왜 하러 가는지 2~4문장" {...f('purpose')} /></Row>
  </div>;
}

function Overseas({ ap }) {
  const { f, money, v } = ap, quote = { onChange: ap.recalcSoon };
  return <div className="card" id="a_ovCard">
    <h2>✈️ 해외 경비</h2>
    <p className="sub">출장여비지급규정(부장 이하): 가 등급 일비 $90·숙박 한도 $200, 나 등급 일비 $50·숙박 한도 $150. 일비·우버는 신청일 환율(한국수출입은행 USD 매매기준율)로 계산해요. 환율은 자동으로 불러오고, 조회 결과 이미지를 결재 문서에 첨부해요.</p>
    <Row label="국가 등급"><Seg id="a_grade_seg" items={[['가', '가 (미국·유럽·캐나다·싱가포르)'], ['나', '나 (그 외)']]} reg={f('grade', { onChange: ap.recalc })} /></Row>
    <Row label="환율 (USD)"><div className="inline"><input id="a_rate" readOnly placeholder="[환율 불러오기]를 누르면 오늘 1달러가 몇 원인지 채워져요" value={v.rate} /><Btn id="btnRate" className={ap.needCls('rate') || ''} onClick={ap.lookupRate}>환율 불러오기</Btn></div></Row>
    <Row label=""><div className="fare" id="a_rate_desc">{ap.rating ? '환율 불러오는 중…' : v.rate && <>한국수출입은행 매매기준율{v.rateDate && ` (${v.rateDate} 고시)`} · 계산은 {Math.round(Number(v.rate.replace(/,/g, ''))).toLocaleString('en-US')}원{v.rateShot && <Link onClick={() => rpc('/api/open', { path: v.rateShot })}> · 조회 결과 보기 (결재 문서에 첨부)</Link>}</>}</div></Row>
    <Row label="항공권 (원)"><input id="a_air" placeholder="여행사 견적 금액 (필수)" {...money('air', quote)} /></Row>
    <Row label="숙박 (원)"><input id="a_hotel" placeholder="여행사 견적 금액 — 비우면 규정 한도로 계산" {...money('hotel', quote)} /></Row>
    <Row label="우버 ($/일)"><input id="a_uber" inputMode="decimal" placeholder="1일 예상 사용액 (USD)" {...f('uber', quote)} /></Row>
    <Row label="로밍 (원)"><input id="a_roam" placeholder="없으면 비워 두기" {...money('roam', quote)} /></Row>
    <Row label="여행자 보험 (원)"><input id="a_ins" placeholder="없으면 비워 두기" {...money('ins', quote)} /></Row>
  </div>;
}

function Expenses({ ap }) {
  const meta = useMeta(), { v, f, money, rows, form } = ap, ov = isOv(v), noCar = meta.config.hasCar === false, { margin } = fareParts(v);
  const items = Object.keys(meta.items).filter(k => k !== 'domestic_transport').map(k => [k, itemName(meta, k)]);
  const touch = i => () => { const u = form.getValues(`exps.${i}.user`); if (!u || u === 'kept') form.setValue(`exps.${i}.user`, 'edited'); };
  return <div className="card" id="a_trCard">
    <div className="h2row"><h2>교통 · 경비</h2>{!ov && <Btn small id="btnRecalc" onClick={ap.recalc}>규정대로 다시 계산</Btn>}</div>
    <p className="sub">교통비는 네이버 지도 금액 왕복 (자차: 연료비+통행료, 대중교통: 버스 포함 총 요금)</p>
    {!ov && <Row label="교통편"><div className={ap.needCls('mode', 'seg')} id="a_mode_seg">{[['car', '자차'], ['transit', '대중교통'], ['corporate', '법인차량']].map(([m, t]) => { const off = m === 'car' && noCar; return <label key={m} className={off ? 'disabled' : undefined} title={off ? '설정에서 자차 없음으로 되어 있어요' : undefined}><input type="radio" value={m} checked={v.mode === m} disabled={off} onChange={() => ap.pickMode(m)} />{t}</label>; })}</div></Row>}
    {!ov && v.mode === 'corporate' && <Row label="법인차량" id="a_car_row"><select id="a_corporate_car" {...f('car')}>{options([['', '선택'], ...CORPORATE_CARS.map(c => [c])])}</select></Row>}
    {!ov && v.mode && v.mode !== 'corporate' && <div id="a_route">
      <Row label="출발지"><input id="a_from" {...f('from', { onChange: () => ap.dropFare(), onCommit: ap.refare })} /></Row>
      <Row label="지도 검색어"><input id="a_to" placeholder="비우면 출장지 이름으로 네이버 지도 검색 (안 잡히면 주소 입력)" {...f('to', { onChange: () => ap.dropFare({ place: null }), onCommit: ap.refare })} /></Row>
      <Row label="교통비 (왕복)"><div className="inline"><input id="a_fare" placeholder="조회하거나 직접 입력" {...money('fare', { onChange: () => ap.put({ fareShot: '', fareDesc: '직접 입력' }) })} /><Btn id="btnFare" onClick={() => ap.lookupFare(true)}>네이버 지도 조회</Btn></div></Row>
      <Row label=""><div className="fare" id="a_fare_desc">{v.fareDesc?.text ? <><b>{v.fareDesc.text}</b> <span>{v.fareDesc.label}</span> <Link onClick={() => rpc('/api/open', { path: v.fareShot })}>캡처 보기</Link></> : v.fareDesc}</div></Row></div>}
    <table className="ed" id="a_exp"><thead><tr><th style={{ width: '38%' }}>예산과목</th><th style={{ width: '22%' }}>금액(원)</th><th>적요</th><th /></tr></thead><tbody>{rows.fields.map((r, i) => <tr key={r.id}>
      <td><select {...f(`exps.${i}.item`, { className: 'item' })}>{options(items)}</select></td><td><input {...money(`exps.${i}.amount`, { className: 'amt', onChange: touch(i) })} /></td><td><input placeholder="비우면 자동" {...f(`exps.${i}.memo`, { className: 'memo' })} /></td>
      <td><Btn small className="del" aria-label="이 줄 지우기" onClick={() => rows.remove(i)}>✕</Btn></td></tr>)}</tbody></table>
    <div className="fare" id="a_meal_plan" style={{ margin: '6px 4px 0' }}>{v.mealPlan}</div>
    <Btn small id="btnAddExp" style={{ marginTop: 6 }} onClick={() => rows.append({ item: 'domestic_lodging', amount: '', memo: '', user: 'added' }, { shouldFocus: false })}>+ 경비 추가</Btn>
    <div className="total"><span>품의 합계</span><span id="a_total">{won(applyTotal(v))}{!ov && v.mode !== 'corporate' && !v.fare ? ' + 교통비' : margin ? ` (교통비 여유 ${won(margin)} 포함)` : ''}</span></div>
  </div>;
}

export default function Apply() {
  const shown = useShown('apply'), ap = useApply(), { v, f, form, view } = ap, { config } = useMeta(), title = useTitle(v.reason);
  useAction('apply.repeat', ap.repeat); useAction('apply.fare', ap.setFare);
  useEffect(() => { ap.syncOrigin(); ap.carRule(); }, [config.defaultOrigin, config.hasCar]);
  useTabEnter('apply', async () => { await refreshMeta(); ap.syncOrigin(); ap.carRule(); });
  useEffect(() => { if (shown) focusNow('#q_memo'); }, []);
  const fresh = () => { ap.reset(); focusNow('#q_memo'); };
  const prompt = async () => { const memo = v.q.trim(); if (memo) return (await rpc('/api/prompt', { memo })).text; form.setError('q', { type: 'need' }); focusNow('#q_memo'); return null; };
  return <section id="tab-apply" className={[view.cls, !shown && 'hidden'].filter(Boolean).join(' ')}>
    <TripTabs on="apply" />
    <div className="card quick hero" id="applyHero">
      <div className="h2row"><h2><span className="spark">✦</span> 한 줄이면 끝</h2><span className="inline" style={{ gap: 6 }}><GuideBtn k="apply" /><Btn small id="btnNewApply" title="입력 중인 신청서 내용을 모두 비움" onClick={fresh}>새로 작성</Btn></span></div>
      <p className="sub">언제 · 어디 · 무슨 일인지만 쓰세요! 알아서 작성해드릴게요!</p>
      <div className="scope" id="a_scope_seg">{[['국내', '🇰🇷 국내 출장'], ['해외', '✈️ 해외 출장']].map(([s, t]) => <label key={s}><input type="radio" value={s} {...f('scope', { onChange: ap.onScope })} /><span>{t}</span></label>)}</div>
      <div className="qrow cmd"><TypingArea id="q_memo" examples={EXAMPLES} reg={f('q')} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ap.quick(); }} />
        <Btn primary glow id="btnQuick" disabled={ap.busy} onClick={ap.quick}>✦ 자동 작성</Btn></div>
      <HistSelect storeKey="q_hist" onPick={m => { form.setValue('q', m); focusNow('#q_memo'); }} />
      <div className="qstatus" id="q_status" role="status">{ap.status}</div>
      <Link className="pre-skip" id="aManual" onClick={view.reveal}>직접 하나씩 입력할게요 ›</Link>
    </div>
    <div className="result">
      <Ticket ap={ap} />
      <Ready p="a" items={readyItems(v)} btnId="btnApply" label="그룹웨어에 입력하기" onSubmit={() => submit(ap)} title={<div className="title-preview" id="a_title">{title?.apply || '사유를 입력하면 표시됩니다'}</div>} errId="a_err" err={ap.err}>
        <p className="sub" style={{ margin: '10px 0 0' }}>뒤에서 품의서입력 → 결재상신 → 본문 작성까지 채우고 작성 창을 띄워요. <b>보관·상신은 직접</b> 확인하고 누르세요.</p></Ready>
    </div>
    <Fold id="aFold" sub="AI가 채운 출장 정보·교통·경비예요. 고칠 게 있을 때만 펼치세요">
      <Info ap={ap} />{isOv(v) && <Overseas ap={ap} />}<Expenses ap={ap} />
      <AiChat ids={{ prompt: 'btnPrompt', copied: 'copied', paste: 'aiPaste', fill: 'btnFill', err: 'aiErr' }} steps={['위 "한 줄로 신청" 칸에 출장 메모 쓰기', '[프롬프트 복사] → 쓰는 AI(ChatGPT, Gemini, Claude…)에 붙여 넣고 보내기', 'AI 답변 전체를 아래에 붙여 넣기']}
        missing={'위 "한 줄로 신청" 칸에 출장 메모를 먼저 써 주세요.'} copiedText="메모까지 포함해 복사됨. AI 채팅에 붙여 넣고 보내세요." getPrompt={prompt} onFill={d => { ap.quickSeq.current++; ap.fill(d); }} />
    </Fold>
  </section>;
}
