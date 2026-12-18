import { Fragment } from 'react';
import { rpc, saved, useMeta } from '../../lib/api';
import { runJob } from '../../lib/job';
import { confirmSubmit } from '../../lib/dialog';
import { baseName, dropHead, fileIcon } from '../../lib/format';
import { focusNow } from '../../lib/ui';
import { go, useShown, useSub } from '../../lib/router';
import { useSentList } from '../../lib/useSentList';
import { Btn, CountTo, DropZone, Fold, GuideBtn, Link, Pill, Ready, RefreshIcon, Row, Seg, TypingArea, ViewTabs } from '../../components/bits';
import { options } from '../../components/options';
import { projectNames } from '../../components/MetaDialog';
import { usePurchase } from './usePurchase';
import { CURRENCIES, DETAIL_REQ, missing, money, numText, pjClean, readyItems } from './model';

const EXAMPLES = ['양팔로봇 시험 장비 제어용 모션 컨트롤러, 디스플레이 2차 과제에 씀', 'KAI 납품 로봇 정비용 감속기 교체 부품', '모바일로봇 배터리 팩 소모품, 생산 운영'];

export default function Purchase() {
  const shown = useShown('purchase'), list = useSub('purchase') === 'list', pu = usePurchase();
  return <section id="tab-purchase" className={[pu.x.pj && 'pj', !shown && 'hidden'].filter(Boolean).join(' ')}>
    <ViewTabs id="pu_view_seg" name="pu_view" value={list ? 'list' : 'new'} items={[['new', '✍️ 새 구매의뢰'], ['list', '📋 신청한 구매의뢰']]} onPick={v => go('purchase', v === 'list' ? v : '')} />
    <div id="puNew" className={[pu.view.cls, list && 'hidden'].filter(Boolean).join(' ')}>
      <Hero pu={pu} />
      <div className="result"><Info pu={pu} /><Submit pu={pu} /></div>
      <Fold id="puFold" sub="AI가 채운 품목·거래처·사유예요. 고칠 게 있을 때만 펼치세요"><Items pu={pu} /><Vendor pu={pu} />
        <div className="card"><h2>구매 상세 사유</h2><textarea id="pu_reason" aria-label="구매 상세 사유" placeholder="[✦ 자동 작성]을 누르면 메모로 써 드려요" {...pu.f('reason')} /></div></Fold>
    </div>
    <History onRestore={d => { go('purchase'); pu.restore(d); }} />
  </section>;
}

function Hero({ pu }) {
  const { v, x, f } = pu, { url } = x;
  return <div className="card quick hero">
    <div className="h2row"><h2><span className="spark">✦</span> <span id="pu_hero_t">{url ? '제품 주소 넣고, 한 줄 쓰면 구매의뢰서 끝' : '발주서 올리고, 한 줄 쓰면 구매의뢰서 끝'}</span></h2><span className="inline" style={{ gap: 6 }}><GuideBtn k="purchase" /><Btn small id="btnNewPurchase" title="입력 중인 내용을 모두 비움" onClick={() => pu.clear(v.src)}>새로 작성</Btn></span></div>
    <p className="sub" id="pu_hero_s">{url ? '제품 페이지 주소를 넣으면 화면을 캡처하고 품목·가격·판매처 정보를 읽어 채워요.' : '발주서·견적서를 올리면 거래처·품목·금액을 읽어 채워요.'} 무엇에 쓰려고 사는지 한 줄 쓰면 제목·사유를 써 드려요.</p>
    <div className="pu-pick"><span className="pu-pick-l">결재 양식</span><Seg id="pu_form_seg" items={[['normal', '일반 구매'], ['project', '과제 구매']]} reg={f('form', { onChange: pu.onForm })} />{x.pj && <span className="sub">국가연구개발과제 · 「구매의뢰서(과제)」 양식으로 올려요</span>}</div>
    {url ? <div id="pu_urlbox"><div className="qrow"><input id="pu_url" placeholder="① 제품 페이지 주소 (예: https://www.rfmart.co.kr/...) — [✦ 자동 작성]을 누르면 읽어요" autoComplete="off" {...f('url')} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); focusNow('#pu_memo'); } }} /></div>{v.link && <PageCard link={v.link} onClear={pu.dropLink} />}</div>
      : <DropZone id="po_drop" className={`drop${v.file ? ' has' : ''}`} onFiles={([p]) => pu.useFile(p)}>{v.file ? <FileCard pu={pu} /> : <div className="empty"><b>① 발주서를 여기에 끌어다 놓기</b><span>PDF · 워드(.docx) · 엑셀(.xlsx) · 이미지 1개</span><PickBtn pu={pu} id="btnPoPick">파일 고르기</PickBtn></div>}</DropZone>}
    <Link className="pre-skip pu-src-link" id="pu_src_link" onClick={pu.switchSource}>{url ? '📄 발주서·견적서 파일로 작성 ›' : '🔗 발주서 없이 제품 페이지 주소로 작성 ›'}</Link>
    <div className="qrow cmd"><TypingArea id="pu_memo" examples={EXAMPLES} head="② 예: " reg={f('memo')} /><Btn primary glow id="btnPuDraft" disabled={pu.busy} onClick={pu.auto}>✦ 자동 작성</Btn></div>
    <div className="qstatus" id="pu_status" role="status">{pu.status}</div>
    <Link className="pre-skip" id="puManual" onClick={pu.view.reveal}>직접 하나씩 입력할게요 ›</Link>
  </div>;
}
const PickBtn = ({ pu, ...p }) => <Btn small onClick={async () => pu.useFile((await rpc('/api/pick-po')).path)} {...p} />;
const FileCard = ({ pu }) => <div className="pofile" id="po_card"><span className="ico" id="po_ico">{fileIcon(pu.v.file)}</span><div className="meta"><b id="po_name" title={pu.v.file}>{baseName(pu.v.file)}</b><small id="po_info">{pu.info || '그룹웨어 결재에 첨부돼요'}</small></div>
  <span className="acts"><PickBtn pu={pu} id="btnPoChange">바꾸기</PickBtn><Btn small id="btnPoClear" title="발주서 빼기" aria-label="발주서 빼기" onClick={pu.dropFile}>✕</Btn></span></div>;
const fileUrl = p => p ? 'file:///' + String(p).replace(/\\/g, '/').replace(/^\/+/, '') : undefined;
const PageCard = ({ link, onClear }) => <div className="pofile" id="url_card" style={{ margin: '8px 0 2px' }}><img id="url_thumb" className="thumb" alt="" src={fileUrl(link.shot)} /><div className="meta"><b id="url_name" title={link.url}>{link.title || link.url}</b><small id="url_info">{link.info || '캡처가 사유 칸과 첨부에 들어가요'}</small></div>
  <span className="acts"><Btn small id="btnUrlClear" title="빼기" aria-label="제품 페이지 빼기" onClick={onClear}>✕</Btn></span></div>;

/** 사람이 고르는 것들 */
function Info({ pu }) {
  const { v, x, f } = pu, { purchase = { purposes: [], projects: [] }, config } = useMeta(), { data: d, sums } = x;
  const all = projectNames(config), gov = all.filter(n => /^\s*\[정\]/.test(n)), pick = items => options([['', '고르세요'], ...items.map(i => [i])]);   // 과제 후보는 예산 부서 중 정부과제만 (없으면 전부)
  return <div className="card pu-info" id="puInfo">
    <div className="h2row"><h2>구매 정보</h2><span className="sub">직접 고르세요 — 사람이 정하는 게 정확해요</span></div>
    <div className="pu-form">
      {x.pj ? <Fragment key="pj">
        <Row label="과제명"><div className="inline"><input id="pu_pj_name" placeholder="예: 휴머노이드 (제목에 들어가요)" list="pu_pj_list" autoComplete="off" {...f('pjName', { onCommit: () => pu.onProject('pjName') })} /><datalist id="pu_pj_list">{(gov.length ? gov : all).map(n => <option key={n} value={pjClean(n)} />)}</datalist><input id="pu_pj_year" inputMode="numeric" maxLength={3} placeholder="2" title="해당 연차" style={{ width: 56, flex: 'none' }} {...f('pjYear', { onCommit: () => pu.onProject('pjYear') })} /><span className="sub" style={{ flex: 'none' }}>차</span></div></Row>
        <Row label="부가세 여부"><Seg id="pu_vat_seg" items={[['incl', 'VAT 포함'], ['excl', 'VAT 미포함']]} disabled={x.online && x.url} reg={f('vatSel', { onChange: e => { if (e.target.value !== 'incl') pu.put({ priceVat: false }); } })} /></Row>
      </Fragment> : <Fragment key="normal">
        <Row label="구매목적"><div className="inline"><select id="pu_purpose" {...f('purpose')}>{pick(purchase.purposes)}</select>{v.purpose === '기타' && <input id="pu_purpose_etc" placeholder="기타 내용" {...f('purposeEtc')} />}</div></Row>
        <Row label="프로젝트명"><div className="inline"><select id="pu_project" {...f('project')}>{pick(purchase.projects)}</select>{v.project && <input id="pu_project_etc" placeholder={`세부 프로젝트명 (${DETAIL_REQ.includes(v.project) ? '필수' : '선택'} — 제목에 들어가요)`} {...f('projectEtc')} />}</div></Row></Fragment>}
      <Row label="긴급도"><Seg id="pu_urgency_seg" items={[['일반', '일반'], ['긴급', '긴급']]} reg={f('urgency')} /></Row>
      {!x.pj && <Row label="대체 가능 여부"><Seg items={[['no', '대체 불가'], ['yes', '대체 가능']]} reg={f('sub')} /></Row>}
      <Row label="납기 요청일자"><div className="inline"><input type="date" id="pu_due_all" style={{ width: 'auto' }} {...f('due', { onChange: pu.onDueAll })} /><span className="sub">전체 품목에 넣어요. 품목마다 다르면 세부 내용의 표에서 고치세요.</span></div></Row>
    </div>
    <div className="pu-sum"><span id="ppVendor">{d.vendor.name ? `${d.vendor.name} · 품목 ${d.items.length}건${x.vatIn ? ' · 부가세 포함' : ''}` : '거래처 —'}</span>{x.cur === 'KRW' ? <CountTo id="ppTotal" value={sums.total} /> : <b id="ppTotal">{money(sums.total, x.cur)}</b>}</div>
  </div>;
}

function Submit({ pu }) {
  const { v, x, form } = pu;
  const onTitle = e => { const t = e.target.value; form.setValue('title', t); form.setValue('manual', !!t.trim()); };   // 제목을 비우면 다시 자동 제목
  return <Ready p="pu" id="puReady" items={readyItems(v, x)} btnId="btnPurchase" label="그룹웨어에 입력하기" btnStyle={{ marginTop: 8 }} onSubmit={() => send(pu)} errId="pu_err" err={pu.err}
    title={<input id="pu_title" aria-label="결재 문서 제목" placeholder={x.pj ? '자동 작성하면 채워져요 — [과제명 0차] 무엇을 구매의 건' : '자동 작성하면 채워져요 — [구매의뢰서 - 프로젝트] 무엇을 구매 요청의 건'} value={v.manual ? v.title : x.title} onChange={onTitle} />}>
    <p className="sub" style={{ marginTop: 8 }}>{x.pj ? <>결재작성 › 구매의뢰서(과제) 창을 열어 본문을 채우고 발주서(또는 페이지 캡처)를 첨부해요. 합의·수신및참조·시행자는 양식이 자동으로 지정하니 <b>맞는지 확인</b>하고, <b>결재라인은 직접 선택</b>한 뒤 [상신]을 누르세요.</>
      : <>결재작성 › 구매의뢰서 창을 열어 본문을 채우고 발주서(또는 페이지 캡처)를 첨부해요. 수신및참조엔 구매팀·경영지원부(전자결재용)·연구지원팀·작성 부서를 넣어요. <b>시행자·결재라인은 직접 선택</b>하고 [상신]을 누르세요.</>}</p></Ready>;
}

/** 빠진 것 확인 → 보낼 내용 확인 → 그룹웨어 작성 창에 입력 */
async function send(pu) {
  const { v, x } = pu, { pj, cur, tag, sums, hint, data: d } = x, need = missing(v, x); if (need.length) return pu.setErr('빠진 것: ' + need.join(', '));
  const lines = [['거래처', [...new Set([d.vendor.name, d.vendor.contact].filter(Boolean))].join(' / ')],
    ...(pj ? [['양식', '구매의뢰서(과제)'], ['과제', tag], ['공급가액·부가세', `${money(sums.supply, cur)} · ${money(sums.vat, cur)}`], ...(d.lump && d.items.length > 1 ? [['품목 표기', '대표 품목 외 ○건 한 줄']] : []), ['긴급도', d.urgency]]
      : [['구매목적', d.purpose === '기타' ? d.purpose_etc : d.purpose], ['프로젝트', tag], ['긴급도', `${d.urgency} · ${d.substitutable ? '대체 가능' : '대체 불가'}`]]),
    ['첨부', [d.file && baseName(d.file), v.link && '제품 페이지 캡처'].filter(Boolean).join(', ') || '없음']];
  const amount = (i, n) => sums.rows ? sums.rows[n].amt : i.amount === '' ? i.qty * i.unit_price : i.amount;
  const body = <>
    <div className="cf-title">{d.title}</div><dl className="cf-grid">{lines.flatMap(([k, t]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{t}</dd>])}</dl>
    <table className="cf-tbl pu-cf"><colgroup><col /><col style={{ width: 64 }} /><col style={{ width: 110 }} /><col style={{ width: 92 }} /></colgroup><thead><tr><th>품명</th><th>수량</th><th className="n">공급가액</th><th>납기</th></tr></thead>
      <tbody>{d.items.map((i, n) => <tr key={n}><td>{i.name}</td><td>{i.qty}{i.unit}</td><td className="n">{money(amount(i, n), cur)}</td><td>{i.due || '-'}</td></tr>)}</tbody>
      <tfoot><tr><td colSpan="2">합계 ({d.vat_included ? 'VAT 포함' : 'VAT 미포함'})</td><td className="n">{money(sums.total, cur)}</td><td /></tr></tfoot></table>
    {hint ? <div className="cf-warn">⚠️ 견적서 금액은 <b>{hint}</b> 로 보이는데 <b>원(KRW)</b>으로 입력돼요. 맞는지 확인해 주세요.</div> : cur !== 'KRW' && <div className="cf-warn">💱 외화({cur}) 견적이라 원으로 바꾸지 않고 <b>{money(sums.total, cur)}</b> 그대로 입력해요.</div>}
    <div className="cf-warn">{pj ? <>⚠️ 합의·수신및참조·시행자는 양식이 자동으로 지정해요. 작성 창에서 <b>맞는지 확인</b>하고, <b>결재라인은 직접 선택</b>한 뒤 [상신]을 눌러 주세요.</> : <>⚠️ <b>시행자와 결재라인은 앱이 넣지 않아요.</b> 작성 창이 뜨면 이 결재 건에 맞게 <b>꼭 직접 선택</b>한 뒤 [상신]을 눌러 주세요.</>}</div></>;
  if (!await confirmSubmit({ title: '이대로 그룹웨어에 입력할까요?', body, note: pj ? '본문과 첨부를 채워요. 결재라인 선택과 [상신]은 직접.' : '본문·첨부·수신및참조까지 채워요. 시행자·결재라인 선택과 [상신]은 직접.' })) return;
  runJob('구매의뢰서 입력', '/api/job/purchase', { data: d }, () => { pu.clear(); saved.del('pu_draft'); pu.setStatus('그룹웨어 작성 창에 채웠어요. 결재선을 확인하고 [상신]을 눌러 주세요.'); });   // 비우지 않으면 다음에 그대로 또 보내짐
}

function Items({ pu }) {
  const { v, x, f, rows } = pu, { pj, url, online, cur, sums: { supply, vat, total, rows: split } } = x, m = n => money(n, cur);
  const sum = pj ? ` (공급가액 ${m(supply)}${x.vatIn ? ` + 부가세 ${m(vat)}` : vat ? ` · 부가세 ${m(vat)} 별도` : ' · 부가세 없음'})` : online ? (url ? ' (온라인 판매가 · 부가세 포함)' : ' (견적 금액 · 부가세 포함)') : x.vat ? ` (공급가액 ${m(supply)} + 부가세)` : '';
  const cell = (i, k, p, o) => <td><input {...p} {...f(`items.${i}.${k}`, { className: k, ...o })} /></td>, n = { inputMode: 'numeric' };
  return <div className="card">
    <div className="h2row"><h2>구매 요청 내역</h2><span className="inline" style={{ gap: 14, flex: 'none' }}>
      {pj ? <label key="lump" className="inline sub" style={{ gap: 6 }}><input type="checkbox" id="pu_lump" style={{ width: 'auto' }} {...f('lump')} /> 대표 품목 외 ○건 한 줄로</label>
        : <label key="vat" className="inline sub" style={{ gap: 6 }}><input type="checkbox" id="pu_vat" style={{ width: 'auto' }} {...f('vat', { onChange: e => { if (!e.target.checked) pu.put({ priceVat: false }); } })} disabled={online && url} /> 부가세 포함</label>}
      <label className="inline sub" style={{ gap: 6 }} title="견적서 통화 그대로 — 외화는 원으로 바꾸지 않고 USD 4,380.00 처럼 올라가요">통화 <select id="pu_cur" style={{ width: 'auto', padding: '4px 8px' }} {...f('cur')}>{options(CURRENCIES.some(([c]) => c === cur) ? CURRENCIES : [...CURRENCIES, [cur]])}</select></label></span></div>
    <table className="ed" id="pu_items" style={{ tableLayout: 'fixed' }}><thead><tr><th style={{ width: '28%' }} title="모델명·규격은 품명 뒤 괄호로 (결재 문서의 품번 칸은 1, 2, 3 순서)">품명</th><th style={{ width: '6%' }}>단위</th><th style={{ width: '7%' }}>수량</th><th style={{ width: '11%' }}>단가</th><th style={{ width: '11%' }} id="pu_amt_h">{pj && online ? (url ? '판매가' : 'VAT 포함 금액') : '공급가액'}</th>{pj && <th style={{ width: '9%' }} title="비워 두면 자동 계산. 면세면 0">부가세</th>}<th style={{ width: '15%' }}>납기 요청일</th><th style={{ width: '17%' }} title="결재 문서 비고 칸에 납기와 함께 들어가요">비고</th><th style={{ width: '5%' }} /></tr></thead>
      <tbody>{rows.fields.map((r, i) => v.items[i] && <tr key={r.id}>{cell(i, 'name')}{cell(i, 'unit')}{cell(i, 'qty', n, { onChange: () => pu.onPrice(i) })}{cell(i, 'price', n, { onChange: () => pu.onPrice(i) })}{cell(i, 'amt', n)}{pj && cell(i, 'vat', { ...n, placeholder: split[i] && numText(split[i].vat, cur) })}{cell(i, 'due', { type: 'date' })}{cell(i, 'note', { placeholder: '예: 옵션 1.0M' })}<td><Btn small className="del" aria-label="이 품목 지우기" onClick={() => rows.remove(i)}>✕</Btn></td></tr>)}</tbody></table>
    <div className="inline" style={{ justifyContent: 'space-between', marginTop: 8 }}><Btn small id="btnPuAddItem" onClick={pu.addItem}>+ 품목 추가</Btn><b id="pu_total">합계 {m(total)}{sum}</b></div>
    {x.hint && <div className="cf-warn" id="pu_cur_warn" style={{ marginTop: 8 }}><span>⚠️ 견적서 금액은 {x.hint} 로 보이는데 지금은 원(KRW)으로 올라가요. 견적서를 다시 읽거나, 통화를 {x.hint} 로 바꾸고 단가·금액을 견적서와 맞춰 주세요.</span> {(v.file || v.link) && <Btn small id="btnPuReread" onClick={pu.reread}>견적서 다시 읽기</Btn>}</div>}
  </div>;
}
const Vendor = ({ pu: { f } }) => <div className="card"><h2>거래처 정보</h2>{[['vendor', '거래처'], ['contact', '담당자', '담당자 이름 (사이트면 회사명)'], ['phone', '연락처', '발주서에 없으면 비워 두세요'], ['email', '이메일']].map(([k, t, ph]) => <Row key={k} label={t}><input id={`pu_${k}`} placeholder={ph} {...f(k)} /></Row>)}</div>;

/** 그룹웨어에 올라간 구매의뢰서와 결재 상태 */
function History({ onRestore }) {
  const { on, rows, load, reading } = useSentList('purchase', '구매의뢰 목록', '/api/job/purchase-list');
  return <div id="puHistory" className={on ? undefined : 'hidden'}><div className="card">
    <div className="h2row"><div><h2 style={{ margin: 0 }}>신청한 구매의뢰</h2><p className="sub" style={{ margin: '2px 0 0' }}>그룹웨어에 올라간 구매의뢰서와 결재 상태예요 (최근 3개월). 아직 상신 안 한 건 '상신 전'으로 보여요.</p></div><Btn small id="btnPuList" onClick={load}><RefreshIcon on={reading} size={14} /> 새로고침</Btn></div>
    <div id="puList" className="list">{!rows ? <p className="sub">아직 안 읽었어요.</p> : !rows.length ? <p className="sub">최근 3개월에 올린 구매의뢰서가 없어요.</p> : rows.map(({ title, date, docNo, status = '', local }) => <div className="item" key={docNo || local?.created || title}>
      <div><b>{/^\[구매의뢰서/.test(title) ? dropHead(title) : title}</b>{docNo ? <Pill label="결재" st={status} tip={`${status} · ${docNo}`} /> : <span className="pill">상신 전</span>}<div className="sub" style={{ margin: '2px 0 0' }}>{[date || '', docNo, local && '이 PC에서 작성'].filter((t, i) => !i || t).join(' · ')}</div></div>
      <div className="inline">{local?.data && <Btn small title="그때 입력한 내용을 아래 칸에 다시 채워요" onClick={() => onRestore(local.data)}>다시 불러오기</Btn>}{local && !docNo && <Btn small danger onClick={async () => { await rpc('/api/purchase/forget', { created: local.created }); load(); }}>기록 삭제</Btn>}</div></div>)}</div>
  </div></div>;
}
