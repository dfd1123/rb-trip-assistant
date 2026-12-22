import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '../../lib/api';
import { Btn } from '../../components/bits';
import { AutoInput } from '../../components/AutoInput';
import { rv, VERDICT, LEVEL, runReview, addToReview, commentsQuery, postComment, setDraft, setPicks, splitMentions } from './model';

/** 오른쪽 칸: AI 판정 + 보완 요청 문구 + 댓글 */
export function Report({ doc, r }) {
  const when = r.reviewedAt && new Date(r.reviewedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return <div className="card rv-pane rv-rep"><div className="rv-h">AI 회계검토 리포트 <small id="rvSrc">{when && `${r.by} · ${when}`}</small></div><div className="rv-scroll rv-pad" id="rvRep">
    <div id="rvTop">{!doc ? <div className="rv-none">문서를 고르면 판정이 보여요.</div> : !doc.review ? <div className="rv-none">지출결의서가 아니라서 AI 검토 대상이 아니에요.</div> : <Verdict doc={doc} r={r} />}</div>
    {doc && <Talk key={doc.docId} doc={doc} request={r.request} />}
  </div></div>;
}

function Verdict({ doc, r }) {
  const { running, job } = rv.use(), run = running.includes(doc.docId);
  const again = <Btn small id="rvOne" disabled={run} onClick={() => job ? addToReview([doc.docId]) : runReview([doc.docId])}>{run ? '검토 중…' : r.verdict || r.error ? '다시 검토' : '이 문서 검토'}</Btn>;
  return <>
    {r.error && <div className="rv-sum"><div className="rv-sh"><span className="rv-v warn">검토 실패</span>{again}</div><p>{r.error}</p></div>}
    {r.verdict ? <><div className="rv-sum"><div className="rv-sh"><span className={`rv-v ${r.verdict}`}>{VERDICT[r.verdict]}</span><span className="sub" style={{ margin: '0 auto 0 8px' }}>{r.confidence != null && `신뢰도 ${Math.round(r.confidence * 100)}%`}</span>{!r.error && again}</div><p>{r.summary}</p></div>
      <h3>항목별 검증 <span className="sub" style={{ margin: 0 }}>{r.checks.filter(c => c.level !== 'pass').length}건 확인 · {r.checks.length}개 항목</span></h3>
      {r.checks.map((c, i) => <div key={i} className="rv-ck"><span className={`rv-v ${c.level}`}>{LEVEL[c.level]}</span><b>{c.title}</b><p>{c.detail}</p></div>)}</>
      : !r.error && <div className="rv-none">{run ? 'AI 가 검토하는 중이에요…' : job ? '차례를 기다리는 중이에요.' : '아직 AI 가 검토하지 않았어요.'}<br /><br />{again}</div>}
  </>;
}

const flat = t => String(t || '').replace(/\s+/g, '');
function Talk({ doc, request }) {
  const id = doc.docId, { data: list, error } = useQuery(commentsQuery(id)), [copied, setCopied] = useState(false);
  const posting = rv.use(s => s.posting), draft = rv.use(s => s.drafts[id]);
  // AI 문구는 댓글을 읽은 뒤에 채움: 같은 댓글이 이미 있으면 비워 둠 (두 번 올리지 않게)
  const text = draft ?? ((error || (list && !list.some(c => flat(c.text) === flat(request)))) && request || '');
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return <div id="rvTalk">
    <h3>보완 요청 문구 <Btn small id="rvCopy" onClick={copy}>{copied ? '복사했어요' : '복사'}</Btn></h3>
    <MentionArea doc={doc} text={text} disabled={posting === id} />
    <Btn small id="rvPost" disabled={!!posting || !text.trim()} onClick={() => postComment(text.trim())}>{posting === id ? '등록하는 중…' : '댓글 등록'}</Btn>
    <h3>댓글</h3><div id="rvCms">{error ? <div className="rv-none">댓글을 못 읽었어요: {error.message}</div> : !list ? <div className="rv-none">댓글을 불러오는 중이에요…</div> : !list.length ? <div className="rv-none">댓글이 없어요.</div> : list.map((c, i) => <Comment key={i} c={c} />)}</div>
  </div>;
}
/** parts 의 홀수 번째가 멘션 */
const Mentions = ({ parts, at = '' }) => parts.map((s, i) => i % 2 ? <span key={i} className="tag">{at}{s}</span> : s);
const Comment = ({ c }) => <div className={`rv-cm${c.reply ? ' re' : ''}`}>{c.pic ? <img className="av" src={c.pic} alt="" /> : <span className="av" aria-hidden="true">{[...c.name][0] || '?'}</span>}<b>{c.name}</b><small>{[c.dept, c.at].filter(Boolean).join(' · ')}</small><p><Mentions parts={c.parts} />{c.file && '\n📎 첨부 있음 (그룹웨어에서 열어 보세요)'}</p></div>;

/** @ 뒤에 이름을 치면 이 문서에서 부를 수 있는 사람을 찾음. @ 만 치면 기안자부터 */
function MentionArea({ doc, text, disabled }) {
  const id = doc.docId, picked = rv.use(s => s.picks[id]), mark = useRef(null);
  const sync = () => { mark.current.scrollTop = document.querySelector('#rvReq').scrollTop; };
  useLayoutEffect(sync, [text]);
  const query = t => { const m = /(?:^|[\s(])@([^\s@]{0,20})$/.exec(t.value.slice(0, t.selectionStart)); return !m || /[ㄱ-ㅎㅏ-ㅣ]/.test(m[1]) ? '' : m[1] || doc.user || ''; };
  const find = async q => { try { return (await rpc('/api/review/people', { docId: id, q })).list; } catch (e) { return [{ error: e.message }]; } };
  const pick = p => {
    if (p.error) return;
    const t = document.querySelector('#rvReq'), at = t.selectionStart, picks = rv.get().picks[id] || {}, same = picks[p.empName];
    const tag = same && same.empSeq !== p.empSeq ? `${p.empName}(${p.dept || p.empSeq})` : p.empName;   // 이름이 같은 다른 사람도 부르면 부서로 구분
    setPicks(id, { ...picks, [tag]: p });
    t.setRangeText(`@${tag} `, t.value.slice(0, at).lastIndexOf('@'), at, 'end'); t.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return <AutoInput as="textarea" id="rvReq" acId="rvAc" aria-label="보완 요청 문구" placeholder="기안자에게 남길 말을 적으세요. @ 를 치면 사람을 부를 수 있어요." first query={query} find={find} row={p => p.error ? [p.error, ''] : [p.empName, p.dept]} onPick={pick}
    reg={{ value: text, onChange: e => setDraft(id, e.target.value) }} disabled={disabled} onScroll={sync}
    after={<div id="rvMark" aria-hidden="true" ref={mark}><Mentions parts={splitMentions(text, picked)} at="@" />{'\n'}</div>} />;   // textarea 는 글자 일부만 색칠할 수 없어, 같은 글을 겹쳐 놓고 멘션만 보이게 함
}
