import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { getMeta, useMeta } from '../lib/api';
import { Modal, openDialog } from '../lib/dialog';
import { blank, list, moneyText, num, won } from '../lib/format';
import { useFields } from '../lib/form';
import { focusNow } from '../lib/ui';
import { loadProfile } from '../app/session';
import { Btn, Row } from './bits';

/** 연구과제 과제명 = 그룹웨어 사업코드도움 목록에서 내 부서를 뺀 것 (참여연구원으로 등록된 과제만 나옴). keep: 목록에 없어도 남길 값 */
export const projectNames = (c, keep) => [...new Set([...(c.budgetDepts || []).filter(n => n !== c.budgetDept), keep].filter(Boolean))];
/** 검색 단어가 모두 든 이름만 (띄어쓰기·대소문자 무시) */
export const matchNames = (names, q) => { const ws = String(q || '').toLowerCase().split(/\s+/).filter(Boolean); return names.filter(n => { const t = n.replace(/\s/g, '').toLowerCase(); return ws.every(w => t.includes(w)); }); };
/** 과제 목록이 비었으면 그룹웨어에서 다시 받는다 → [불러오는 중, 받기] */
export function useProjectLoad() {
  const [loading, setLoading] = useState(false);
  return [loading, () => { if (projectNames(getMeta().config).length || loading) return; setLoading(true); loadProfile(false, () => setLoading(false)); }];
}
export const projEmpty = loading => loading ? '과제 목록을 불러오는 중…' : '고를 수 있는 과제가 없어요 (참여연구원 등록 확인)';

const Pick = ({ on, ...p }) => <Btn className={on ? 'sel' : ''} {...p} />;

/**
 * 보내기 전에 묻는 창: ① 출장 구분 (projCat 이면 과제를 목록에서, etcCat 이면 내용을 적음) ② fund 면 자금과목, 아니면 동행자 ③ ent 면 접대비.
 * → {category, project, fund | companions, companion_purpose, entertainment(원, 안 하면 null)}. 취소하면 undefined
 */
export const askMeta = (d, opt) => openDialog(MetaDialog, { d, ...opt });

function MetaDialog({ d, cats, projCat, etcCat = '', fund = false, ent = false, close }) {
  const { config, entMax } = useMeta(), [step, setStep] = useState(1), [err, setErr] = useState(''), [loading, load] = useProjectLoad();
  const ents = (d.expenses || []).filter(e => e.item === 'entertainment'), last = ent ? 3 : 2;   // 이미 접대비 줄이 있으면 그 금액으로
  const form = useForm({ defaultValues: { cat: d.category || '', etc: etcCat && d.category === etcCat ? d.project || '' : '', project: d.category === projCat ? d.project || '' : '', q: '', comp: d.companions?.length ? 'with' : '', companions: (d.companions || []).join(', '), purpose: d.companion_purpose || '', fund: d.fund || '', ent: ents.length ? 'yes' : '', amount: moneyText(ents.length ? ents.reduce((a, e) => a + e.amount, 0) : entMax) } });
  const { f, money } = useFields(form), v = useWatch({ control: form.control });
  const [first] = useState(v.project), names = projectNames(config, v.project || first), hits = matchNames(names, v.q);
  const pick = (name, value, focus) => { form.setValue(name, value); setErr(''); if (focus) focusNow(focus); };
  const ok = () => {
    const x = form.getValues(), isProj = x.cat === projCat, isEtc = !!etcCat && x.cat === etcCat;
    if (step === 1) {
      if (!x.cat) return setErr(`${cats.join('·')} 중 하나를 골라 주세요.`);
      if (isProj && !x.project && hits.length === 1) form.setValue('project', hits[0]);   // 검색해서 하나만 남으면 Enter 로 바로
      else if (isProj && !x.project.trim()) return setErr('목록에서 과제를 골라 주세요.');
      if (isEtc && !x.etc.trim()) return setErr(`${etcCat} 내용을 적어 주세요.`);
      setErr(''); return setStep(2);
    }
    const base = { category: x.cat, project: isProj ? x.project.trim() : isEtc ? x.etc.trim() : '' };
    if (fund) return x.fund ? close({ ...base, fund: x.fund }) : setErr('일반경비·제조경비 중 하나를 골라 주세요.');
    const people = x.comp === 'with' ? list(x.companions) : [];
    if (!x.comp) return setErr('없음·있음 중 하나를 골라 주세요.');
    if (x.comp === 'with' && !people.length) return setErr('동행자 이름을 넣어 주세요.');
    if (people.length && !x.purpose.trim()) return setErr('동행목적을 넣어 주세요.');
    if (step < last) { setErr(''); return setStep(3); }
    if (ent && !x.ent) return setErr('안 해요·추가할게요 중 하나를 골라 주세요.');
    if (x.ent === 'yes' && blank(x.amount)) return setErr('접대비 금액을 넣어 주세요 (0원이면 0).');
    if (x.ent === 'yes' && num(x.amount) > entMax) return setErr(`접대비는 최대 ${won(entMax)}까지예요.`);
    close({ ...base, companions: people, companion_purpose: people.length ? x.purpose.trim() : '', ...(ent ? { entertainment: x.ent === 'yes' ? num(x.amount) : null } : {}) });
  };
  const title = step === 1 ? '출장 구분을 골라 주세요' : step === 3 ? '접대비를 추가해드릴까요?' : fund ? '자금과목을 골라 주세요' : '동행자가 있나요?';
  return <Modal id="preModal" title={title} titleId="pm_title" width={480} xId="pmX" onX={() => close()} onEnter={ok}
    foot={<><Btn id="pmCancel" onClick={() => close()}>취소</Btn><Btn primary glow id="pmOk" onClick={ok}>{step < last ? '다음' : '확인'}</Btn></>}>
    {step === 1 && <div id="pm_cat">
      <div className="pm-pick" id="pm_cats">{cats.map(c => <Pick key={c} data-cat={c} on={v.cat === c} onClick={() => { pick('cat', c, c === etcCat ? '#pm_etc' : c === projCat ? '#pm_project_q' : ''); if (c === projCat) load(); }}>{c}</Pick>)}</div>
      {v.cat === projCat && <div id="pm_proj_row" style={{ marginTop: 16 }}><div className="pm-proj-head"><b>과제</b><span id="pm_proj_info">{v.project ? `선택: ${v.project}` : names.length ? `${hits.length === names.length ? '' : hits.length + ' / '}${names.length}개` : ''}</span></div>
        <input id="pm_project_q" className="pm-search" placeholder="과제 이름으로 검색 (예: 소방, 휴머노이드)" autoComplete="off" {...form.register('q')} />
        <div id="pm_project_list" className="pm-list">{hits.length ? hits.map(n => <div key={n} className={n === v.project ? 'sel' : ''} data-v={n} onClick={() => pick('project', n)}>{n}</div>) : <p>{names.length ? '검색 결과가 없어요' : projEmpty(loading)}</p>}</div></div>}
      {etcCat && v.cat === etcCat && <div id="pm_etc_row" style={{ marginTop: 16 }}><input id="pm_etc" placeholder="기타 내용 (예: 고객사 데모 지원)" autoComplete="off" {...f('etc')} /></div>}
    </div>}
    {step === 2 && !fund && <div id="pm_comp">
      <div className="pm-pick"><Pick id="pmAlone" on={v.comp === 'alone'} onClick={() => pick('comp', 'alone')}>없음 (혼자)</Pick><Pick id="pmWith" on={v.comp === 'with'} onClick={() => pick('comp', 'with', '#pm_companions')}>있음</Pick></div>
      {v.comp === 'with' && <div id="pm_comp_rows" style={{ marginTop: 12 }}>
        <Row label="동행자"><input id="pm_companions" placeholder="쉼표로 구분 (예: 홍길동, 김철수)" {...f('companions')} /></Row>
        <Row label="동행목적"><input id="pm_companion_purpose" placeholder="예: 셋업 지원" {...f('purpose')} /></Row></div>}
    </div>}
    {step === 2 && fund && <div id="pm_fund"><div className="pm-pick">{['일반경비', '제조경비'].map(x => <Pick key={x} data-fund={x} on={v.fund === x} onClick={() => pick('fund', x)}>{x}</Pick>)}</div></div>}
    {step === 3 && <div id="pm_ent">
      <div className="pm-pick"><Pick id="pmEntNo" on={v.ent === 'no'} onClick={() => pick('ent', 'no')}>안 해요</Pick><Pick id="pmEntYes" on={v.ent === 'yes'} onClick={() => { pick('ent', 'yes'); setTimeout(() => form.setFocus('amount', { shouldSelect: true }), 0); }}>추가할게요</Pick></div>
      {v.ent === 'yes' && <div id="pm_ent_rows" style={{ marginTop: 12 }}>
        <Row label="접대비 (원)"><input id="pm_ent_amt" {...money('amount')} /></Row>
        <p className="sub" style={{ margin: '6px 0 0' }}>최대 <b id="pm_ent_max">{won(entMax)}</b>. 예산과목 접대비(카드)로 품의에 한 줄 넣어요.</p></div>}
    </div>}
    <div className="err" id="pm_err" role="alert">{err}</div>
  </Modal>;
}
