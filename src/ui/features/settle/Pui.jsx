import { rpc } from '../../lib/api';
import { alertErr } from '../../lib/job';
import { baseName, fileIcon, won, ymd } from '../../lib/format';
import { focusNow } from '../../lib/ui';
import { useShown, useTabEnter } from '../../lib/router';
import { Btn, DropZone, HistSelect, Link, Row } from '../../components/bits';
import { ItemSelect, loadItems } from './budget';
import { reloadRepeats, usePui, useRepeats } from './usePui';

/** 지출 품의 (지출 결의 앞 단계) */
export function Pui({ hidden }) {
  const pq = usePui(), { v, f, form, rows, view } = pq;
  useTabEnter('settle', loadItems);
  const pick = async () => pq.addFiles((await rpc('/api/pick-po', { what: 'invoice', many: true })).paths), fresh = () => { if (confirm('입력 중인 지출 품의 내용을 모두 비울까요?')) pq.clear(); };
  return <div id="pqNew" className={[view.cls, hidden && 'hidden'].filter(Boolean).join(' ')}>
    <div className="card quick hero">
      <div className="h2row"><h2><span className="spark">✦</span> 청구서 및 견적서 올리고, 한 줄 쓰면 지출 품의 끝</h2><Btn small id="btnNewPui" title="입력 중인 내용을 모두 비움" onClick={fresh}>새로 작성</Btn></div>
      <p className="sub">청구서 및 견적서를 올리고 무엇에 쓰는지 한 줄 쓰면, 금액을 읽고 비슷한 이전 지출 품의의 예산과목으로 채워 [보관]까지 해요. 청구서 및 견적서는 품의에 첨부돼요. <b>결재선·[상신]은 직접</b>.</p>
      <DropZone id="pq_drop" className={`drop${v.files.length ? ' has' : ''}`} onFiles={pq.addFiles}>{v.files.length
        ? <div id="pq_card"><div id="pq_files" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{v.files.map(p => <div key={p} className="pofile"><span className="ico">{fileIcon(p)}</span><div className="meta"><b title={p}>{baseName(p)}</b></div><span className="acts"><Btn small title="빼기" aria-label={`${baseName(p)} 빼기`} onClick={() => pq.setFiles(v.files.filter(x => x !== p))}>✕</Btn></span></div>)}</div>
          <div className="inline" style={{ justifyContent: 'space-between', marginTop: 8 }}><small id="pq_info" className={pq.reading ? 'busy' : undefined} style={{ color: 'var(--muted)' }}>{pq.reading ? `청구서 및 견적서 ${v.files.length}개 읽는 중` : pq.info || `${v.files.length}개 · 그룹웨어 품의에 모두 첨부돼요`}</small><Btn small id="btnPqMore" onClick={pick}>+ 더 넣기</Btn></div></div>
        : <div className="empty"><b>① 청구서 및 견적서를 여기에 끌어다 놓기</b><span>PDF · 워드(.docx) · 엑셀(.xlsx) · 이미지 — 여러 개 가능</span><Btn small id="btnPqPick" onClick={pick}>파일 고르기</Btn></div>}</DropZone>
      <div className="qrow cmd"><textarea id="pq_cmd" placeholder="② 예: 개발 2팀 11월 사무용품 구매" {...f('cmd')} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) pq.send(); }} /><Btn primary glow id="btnPqSend" onClick={pq.send}>✦ 그룹웨어에 보내기</Btn></div>
      <HistSelect storeKey="pq_hist" onPick={m => { form.setValue('cmd', m); focusNow('#pq_cmd'); }} />
      <div className="qstatus" id="pq_status" role="status">{pq.status}</div>
      <Link className="pre-skip" id="pqManual" onClick={view.reveal}>직접 하나씩 입력할게요 ›</Link>
    </div>
    <Repeats onGo={pq.remind} />
    <div className="result">
      <div className="card pu-form"><div className="h2row"><h2>품의 내용</h2></div>
        <Row label="품의 적요"><input id="pq_memo" placeholder="품의 목록에 보이는 적요 (예: 11월 사무용품 구매)" {...f('memo')} /></Row><Row label="제목"><input id="pq_title" placeholder="비우면 품의 적요로" {...f('title')} /></Row>
        <Row label="품의목적"><textarea id="pq_purpose" rows={5} placeholder="본문 '1. 품의목적'" {...f('purpose')} /></Row><Row label="지출 세부내역"><textarea id="pq_detail" rows={2} placeholder="본문 '2. 지출 세부내역' — 비우면 예산 줄로 만들어요" {...f('detail')} /></Row></div>
      <div className="card"><div className="h2row"><h2>예산 줄</h2><Btn small id="btnPqAdd" title="예산 줄을 하나 더 추가" onClick={pq.addRow}>+ 줄 추가</Btn></div>
        <table className="ed" id="pq_lines"><thead><tr><th style={{ width: 230 }}>예산과목</th><th style={{ width: 100 }}>코드</th><th style={{ width: 130 }}>품의금액(원)</th><th>적요</th><th style={{ width: 34 }} /></tr></thead>
          <tbody>{rows.fields.map((r, i) => v.lines[i] && <tr key={r.id}><td><ItemSelect className="item" value={v.lines[i].code} label={v.lines[i].label} onChange={e => pq.pickItem(i, e.target.value)} /></td><td><input className="code" readOnly tabIndex={-1} placeholder="자동" aria-label="예산과목 코드" value={v.lines[i].code} /></td>
            <td><input placeholder="원" {...pq.money(`lines.${i}.amt`, { className: 'amt', onChange: () => form.setValue(`lines.${i}.usd`, '') })} /></td><td><input placeholder="예: Claude Pro 구독료 (10/22~11/22)" {...f(`lines.${i}.memo`, { className: 'memo' })} /></td><td><button className="del" type="button" title="줄 삭제" onClick={() => rows.remove(i)}>✕</button></td></tr>)}</tbody></table>
        <p className="sub" style={{ marginTop: 8 }}>예산과목은 그룹웨어 예산과목 목록에서 골라요 (AI 가 먼저 골라 두고, 올리기 전 확인창에서도 바꿀 수 있어요). 외화 청구서는 수출입은행 매매기준율로 원화로 바꿔 넣어요.</p></div>
      <div className="card ready"><div className="err" id="pq_err" role="alert">{pq.err}</div><Btn primary id="btnPui" style={{ width: '100%' }} onClick={pq.submit}>그룹웨어에 지출 품의 올리기</Btn></div>
    </div>
  </div>;
}

/** 🔔 매달 알림 목록 */
function Repeats({ onGo }) {
  const list = useRepeats(useShown('settle')), month = ymd(new Date()).slice(0, 7); if (!list.length) return null;
  const change = async (path, body) => { await rpc(path, body); reloadRepeats(); };
  return <div className="card list" id="pqRepeats">
    <div className="h2row"><h2 style={{ margin: 0 }}>🔔 매달 알림</h2><Btn small id="btnPqNotifyTest" title="알림이 어떻게 오는지 한 번 띄워 봐요 (처음이면 OS 가 알림 허용을 물어요)" onClick={() => rpc('/api/pui/notify-test').catch(e => alertErr(e.message))}>🔔 알림 시험</Btn></div>
    <p className="sub" style={{ margin: '2px 0 4px' }}>그날이 되면 알림이 와요. 누르거나 [지금 올리기]를 누르고 새로 받은 청구서 및 견적서만 넣으면 지난번 예산과목·문구로 바로 올려요. 켜 두면 창을 닫아도 트레이에서 알려 주고, 앱을 완전히 끄면 멈춰요.</p>
    <div id="pqRepeatRows">{list.map(r => { const due = r.on && r.last > (r.done || ''); return <div className="item" key={r.id}>{/* due: 알림 온 달을 아직 안 올림 */}
      <div><b>{r.data.memo}</b>{due ? <> <span className="pill bad">이번 달 올릴 차례</span></> : r.done === month && <> <span className="pill ok">이번 달 올림</span></>}<div className="sub" style={{ margin: '2px 0 0' }}>매달 {r.day}일 알림{r.data.limit ? ` · 지원 한도 ${won(r.data.limit)}` : ''} · 예산과목 {r.data.lines.map(l => l.label || l.code).filter(Boolean).join(', ') || '-'}</div></div>
      <div className="inline" style={{ gap: 10 }}><Btn primary={due} small={!due} className="go" onClick={() => onGo(r.id)}>지금 올리기</Btn><label className="inline" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" className="on" style={{ width: 'auto' }} checked={!!r.on} onChange={e => change('/api/pui/repeat-set', { id: r.id, on: e.target.checked })} /> 켜짐</label><Btn small danger className="del" onClick={() => { if (confirm(`'${r.data.memo}' 매달 알림을 지울까요?`)) change('/api/pui/repeat-del', { id: r.id }); }}>삭제</Btn></div></div>; })}</div>
  </div>;
}
