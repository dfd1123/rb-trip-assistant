import { useState } from 'react';
import { rpc } from '../lib/api';
import { goTab } from '../lib/router';
import { won } from '../lib/format';
import { Btn } from './bits';

/** 출장 안의 두 화면 (신청 / 보고) */
export const TripTabs = ({ on }) => <div className="scope trip-view">{[['apply', '✍️ 출장 신청'], ['trips', '📋 출장 보고']].map(([k, t]) => <label key={k} data-go={k} className={k === on ? 'on' : undefined} onClick={() => goTab(k)}><span>{t}</span></label>)}</div>;

/** 확인 창의 금액 표. 마지막 칸이 금액 */
export const CfTable = ({ head, rows, total }) => <table className="cf-tbl"><thead><tr>{head.map(h => <th key={h}>{h}</th>)}<th style={{ textAlign: 'right' }}>금액</th></tr></thead>
  <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => j === r.length - 1 ? <td key={j} className="n">{won(c)}</td> : <td key={j}>{c}</td>)}</tr>)}</tbody>
  <tfoot><tr><td colSpan={head.length}>합계</td><td className="n">{won(total)}</td></tr></tfoot></table>;

/** 다른 AI 채팅으로 쓰기. getPrompt(): 복사할 글 (메모가 비었으면 null) · onFill(붙여 넣은 답을 읽은 내용) */
export function AiChat({ ids, steps, missing, copiedText, getPrompt, onFill }) {
  const [copied, setCopied] = useState(''), [paste, setPaste] = useState(''), [err, setErr] = useState('');
  const copy = async () => { const text = await getPrompt(); if (text === null) return setCopied(missing); await rpc('/api/copy', { text }); setCopied(copiedText); };
  const fill = async () => { setErr(''); try { onFill((await rpc('/api/parse', { text: paste })).data); } catch (e) { setErr(e.message); } };
  return <details className="card ai more"><summary>다른 AI 채팅(ChatGPT 등)으로 작성하기</summary>
    <h2 style={{ marginTop: 10 }}>AI 채팅으로 작성</h2>
    <ol className="steps">{steps.map(s => <li key={s}>{s}</li>)}</ol>
    <div className="inline" style={{ margin: '10px 0' }}><Btn id={ids.prompt} onClick={copy}>프롬프트 복사</Btn><span className="fare" id={ids.copied}>{copied}</span></div>
    <textarea id={ids.paste} placeholder="AI 답변을 여기에 붙여 넣기" value={paste} onChange={e => setPaste(e.target.value)} />
    <Btn id={ids.fill} style={{ marginTop: 8, width: '100%' }} onClick={fill}>양식에 채우기</Btn>
    <div className="err" id={ids.err}>{err}</div>
  </details>;
}
