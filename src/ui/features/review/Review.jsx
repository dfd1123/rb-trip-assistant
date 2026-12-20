import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { rpc } from '../../lib/api';
import { jobUi, alertErr } from '../../lib/job';
import { dialogs, openDialog, Modal } from '../../lib/dialog';
import { ui, useAction } from '../../lib/ui';
import { useShown, useSub, useTabEnter } from '../../lib/router';
import { Btn, RefreshIcon } from '../../components/bits';
import { checkGw } from '../../app/session';
import { options } from '../../components/options';
import { rv, useData, getData, reviewOf, todo, VERDICT, LEVEL, loadReview, resetReview, pickDoc, runReview, stopReview, listenReview, saveRules } from './model';
import { Report } from './Report';

const won = n => n == null ? '—' : Number(n).toLocaleString('ko-KR') + '원';
const COLOR = { critical: 'var(--err)', warning: 'var(--warn)', pass: 'var(--ok)' };

function Kpi({ rows, data, card, onPick }) {
  const targets = rows.filter(d => d.review), n = v => targets.filter(d => reviewOf(data, d).verdict === v).length, others = rows.length - targets.length;
  const cards = [['', '전체 결의서', targets.length, others ? `그 밖의 문서 ${others}건` : ''], ['open', 'AI 검토 대기', todo(rows, data).length, '아직 분류 전'], ['critical', '반려 권고', n('critical'), '규정 위반·금액 불일치'], ['warning', '확인 필요', n('warning'), '일정·분류·귀속 점검'], ['pass', '정상', n('pass'), '증빙·계정 일치']];
  return <div className="rv-kpi" id="rvKpi">{cards.map(([k, t, count, sub]) => <button key={k} type="button" data-k={k} aria-pressed={card === k} onClick={() => onPick(k === card ? '' : k)}><span className="t">{t}</span><b style={COLOR[k] && { color: COLOR[k] }}>{count}</b><span>{sub}</span></button>)}</div>;
}

const Badge = ({ d, r, running }) => running.includes(d.docId) ? <span className="rv-v run">AI 검토 중</span> : r.error ? <span className="rv-v warn">검토 실패</span> : r.verdict ? <span className={`rv-v ${r.verdict}`}>{VERDICT[r.verdict]}</span> : <span className="rv-v">{d.review ? '검토 전' : d.form}</span>;
function Queue({ rows, total, data, open }) {
  const { sel, running, known, job, paused, loading } = rv.use();
  // 검토는 목록을 읽으면 저절로 하므로, 멈출 때와 저절로 안 되는 때(멈춤·실패)만 버튼을 보임
  const canRun = open.length > 0 && data.ai && (paused || open.some(d => reviewOf(data, d).error));
  const msg = job ? `AI 검토 중 ${job.done}/${job.total}` : open.length && known && !data.ai ? '설정에서 AI 를 고르면 자동으로 분류해요' : '';
  return <div className="card rv-pane"><div className="rv-h"><span>검토 대기열 <small id="rvCount">{rows.length}건</small></span><button type="button" id="rvReload" title="새로고침" aria-label="새로고침" aria-busy={loading} disabled={loading} onClick={() => loadReview(true)}><RefreshIcon on={loading} /></button></div>
    <div className={msg || canRun ? 'rv-run' : undefined}><span id="rvMsg" aria-live="polite">{msg}</span>
      {(job || canRun) && <Btn small id="rvRun" onClick={() => job ? stopReview() : runReview(open.map(d => d.docId))}>{job ? '검토 중지' : `남은 문서 검토 (${open.length})`}</Btn>}</div>
    <div className="rv-scroll" id="rvList">
    {rows.map(d => { const r = reviewOf(data, d); return <button key={d.docId} type="button" className="rv-it" data-id={d.docId} aria-current={d.docId === sel} onClick={() => d.docId !== sel && pickDoc(d.docId)}>
      <small><span>{d.docNo}</span><span>{d.date.replace(/\D/g, '').replace(/^\d{4}(\d{2})(\d{2}).*/, '$1/$2')}</span></small><b>{d.title}</b>
      <small><span>{[d.dept, d.user].filter(Boolean).join(' · ')}</span><span>{r.amount == null ? '' : won(r.amount)}</span></small><small style={{ marginTop: 4 }}><Badge d={d} r={r} running={running} /></small></button>; })}
    {!rows.length && <div className="rv-none">{total ? '조건에 맞는 문서가 없어요.' : known ? '결재할 문서가 없어요.' : '불러오는 중이에요…'}</div>}
  </div></div>;
}

function Evidence({ r }) {
  const ev = r.evidence || [];
  if (!r.verdict) return <div className="rv-none">AI 검토를 하면 증빙을 읽어 표로 보여 줘요.</div>;
  if (!ev.length) return <div className="rv-none">읽은 증빙이 없어요.</div>;
  return <><p className="sub">합계에 넣은 증빙 {ev.filter(e => e.counted).length}건 {won(r.evidenceSum)} · 결의 금액 {r.amount == null ? '확인 안 됨' : won(r.amount)}</p>
    <table><thead><tr><th>증빙</th><th>사용처 · 일시</th><th className="n">금액</th><th>대사</th></tr></thead><tbody>{ev.map((e, i) => <tr key={i}>
      <td><b>{e.name}</b><br /><span className="sub">{e.where} · {e.kind}</span></td><td>{e.desc}</td>
      <td className="n">{e.amount == null ? '못 읽음' : e.currency === 'KRW' ? won(e.amount) : `${e.amount.toLocaleString('ko-KR')} ${e.currency}`}{!e.counted && <><br /><span className="sub">합계 제외</span></>}</td>
      <td><span className={`rv-v ${e.level}`}>{LEVEL[e.level]}</span>{e.note && <><br /><span className="sub">{e.note}</span></>}</td></tr>)}</tbody></table></>;
}

/** 결재 원본 자리. 그룹웨어 화면은 늘 앱 화면 위에 그려지므로 자리를 따라가게 하고, 안내 창이 뜨면 숨긴다 */
function DocHost({ hidden }) {
  const host = useRef(null), last = useRef(''), { sel, hint, opened, expired } = rv.use();
  const shown = useShown('review'), covered = dialogs.use(s => s.list.length > 0), busy = jobUi.use(s => s.dim || s.panel || !!s.text);
  const on = !!sel && shown && !hidden && !covered && !busy;
  useLayoutEffect(() => { last.current = ''; }, [opened]);
  useLayoutEffect(() => {
    const place = () => {
      const r = on ? host.current.getBoundingClientRect() : null, bounds = r && { x: r.x, y: r.y, width: r.width, height: r.height }, key = JSON.stringify(bounds);
      if (key === last.current) return;
      last.current = key; rpc('/api/review/place', { bounds }).catch(() => { /* 문서가 닫힘 */ });
    };
    place(); const ro = new ResizeObserver(place); ro.observe(host.current); return () => ro.disconnect();
  }, [on, opened]);
  return <div id="rvHost" ref={host} className={hidden ? 'hidden' : undefined}><p id="rvHint">{hint}</p>{expired && <Btn primary id="rvLogin" onClick={() => checkGw()}>다시 로그인</Btn>}</div>;
}

function RulesDialog({ close }) {
  const { register, handleSubmit } = useForm({ defaultValues: { rules: getData().rules } });
  return <Modal id="rvRulesModal" title="검토 기준" width={720} xId="rvRX" onX={() => close()} footStyle={{ justifyContent: 'flex-end' }}
    foot={<Btn primary id="rvRSave" onClick={handleSubmit(v => saveRules(v.rules).then(() => close(), e => alertErr(e.message)))}>기준 저장</Btn>}>
    <p className="sub" style={{ margin: '0 0 10px' }}>AI 가 이 기준으로 결의서를 봐요. 식대 한도와 증빙 합계는 앱이 따로 계산해요. 비우고 저장하면 처음 기준으로 돌아가요. 기준을 바꾸면 미결 결의서를 모두 새로 검토하고, 바꾼 사람과 내용을 개발자에게 슬랙으로 알려요.</p><textarea id="rvRText" aria-label="검토 기준" {...register('rules')} /></Modal>;
}

export default function Review() {
  const shown = useShown('review'), data = useData(), { rows, sel, known, expired } = rv.use(), gw = ui.use(s => s.gw);
  const [card, setCard] = useState(''), [ev, setEv] = useState(false), [fold, setFold] = useState(false);
  const { register, control } = useForm({ defaultValues: { q: '', v: '' } }), [q, v] = useWatch({ control, name: ['q', 'v'] });
  const want = useSub('review');
  useEffect(listenReview, []);
  useEffect(() => { if (expired && gw === 'ok') pickDoc(sel); }, [expired, gw]);
  useEffect(() => { if (want && want !== sel && rows.some(d => d.docId === want)) pickDoc(want); }, [want, rows]);   // 주소의 문서 열기 (새로고침 뒤 포함)
  useTabEnter('review', () => loadReview());
  useAction('review.load', () => loadReview()); useAction('refresh.review', () => { loadReview(); return true; }); useAction('review.ensure', () => { if (!known) loadReview(); }); useAction('review.reset', resetReview);

  const open = todo(rows, data), key = q.trim().toLowerCase();
  const hits = rows.filter(d => {
    const r = reviewOf(data, d);
    if (card === 'open' ? !open.includes(d) : card && r.verdict !== card) return false;
    if (v && (v === 'none' ? !d.review || r.verdict : r.verdict !== v)) return false;
    return !key || [d.docNo, d.title, d.user, d.dept, d.form, ...(r.evidence || []).map(e => e.desc)].join(' ').toLowerCase().includes(key);
  });
  const doc = rows.find(d => d.docId === sel), r = reviewOf(data, doc);
  return <section id="tab-review" className={shown ? undefined : 'hidden'}>
    <Kpi rows={rows} data={data} card={card} onPick={setCard} />
    <div className="rv-bar">
      <input id="rvQ" type="search" placeholder="문서번호, 제목, 기안자, 거래처 검색" aria-label="미결문서 검색" {...register('q')} />
      <select id="rvV" aria-label="AI 판정" {...register('v')}>{options([['', 'AI 판정: 전체'], ...Object.entries(VERDICT), ['none', '검토 전']])}</select>
      <Btn small id="rvRules" onClick={() => openDialog(RulesDialog)}>검토 기준</Btn>
    </div>
    <div className={`rv${fold ? ' fold' : ''}`}>
      <Queue rows={hits} total={rows.length} data={data} open={open} />
      <div className="card rv-pane"><div className="rv-h rv-tabs"><span role="tablist"><button role="tab" type="button" id="rvT1" aria-selected={!ev} onClick={() => setEv(false)}>결재 원본</button><button role="tab" type="button" id="rvT2" aria-selected={ev} onClick={() => setEv(true)}>AI 증빙 대사표{r.verdict ? ` (${(r.evidence || []).length})` : ''}</button></span>
        <button id="rvFold" type="button" aria-expanded={!fold} style={{ marginLeft: 'auto' }} onClick={() => setFold(!fold)}>{fold ? '‹ 리포트 보기' : '리포트 접기 ›'}</button></div>
        <DocHost hidden={ev} />{ev && <div className="rv-scroll rv-pad" id="rvEv"><Evidence r={r} /></div>}</div>
      <Report doc={doc} r={r} />
    </div>
  </section>;
}
