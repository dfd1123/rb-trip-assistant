import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { getMeta } from '../../lib/api';
import { Modal } from '../../lib/dialog';
import { won } from '../../lib/format';
import { Btn } from '../../components/bits';
import { MEALS, mealKind, mealPaid, mealPer } from './rows';

/** 한도를 넘은 식대 줄의 끼니·인원 확인 → [{kind, people}…]. 닫으면 undefined */
export function MealDialog({ rows, close }) {
  const { breakfast, lunch, dinner } = getMeta().config.rates || {};
  const { register, control, setValue, setFocus, getValues } = useForm({ defaultValues: { rows: rows.map(r => ({ kind: mealKind(r) || '중식', people: String(Number(r.people) || 1) })) } }), v = useWatch({ control, name: 'rows' });
  useEffect(() => setFocus('rows.0.people', { shouldSelect: true }), []);
  return <Modal id="mealModal" title="🍽 식대 규정 한도를 넘은 영수증이 있어요" width={680} xId="mealX" onX={() => close()}
    foot={<><span className="cf-note">한도를 넘는 금액은 정산에서 빠져요 (영수증은 그대로 첨부)</span><Btn primary id="mealOk" onClick={() => close(getValues('rows'))}>이대로 맞춰 넣기</Btn></>}>
    <p className="sub" id="mealRule" style={{ margin: '0 0 12px', lineHeight: 1.6 }}>회사 규정은 1인 한 끼 조식 {won(breakfast)} · 중식 {won(lunch)} · 석식 {won(dinner)}이에요. 끼니가 맞는지 보고, 여러 명이 같이 먹었으면 인원을 고쳐 주세요.</p>
    <div id="mealRows"><div className="mr hd"><span>영수증</span><span>끼니</span><span>인원(명)</span><span className="res">정산 금액</span></div>
      {rows.map((r, i) => { const paid = mealPaid(r), cap = mealPer(v[i].kind) * (Number(v[i].people) || 1), pay = Math.min(paid, cap); return <div className="mr" key={r.rid}>
        <div className="what"><b>{r.memo || '식대'}</b><span>영수증 {won(paid)}</span></div>
        <select className="k" aria-label="끼니" {...register(`rows.${i}.kind`)}>{MEALS.map(([k]) => <option key={k}>{k}</option>)}</select>
        <input className="p" inputMode="numeric" title="같이 먹은 인원 (본인 포함)" {...register(`rows.${i}.people`, { onChange: e => setValue(`rows.${i}.people`, e.target.value.replace(/[^\d]/g, '').slice(0, 2)) })} />
        <div className="res">한도 {won(cap)}<br />{pay < paid && <><s>{won(paid)}</s>{' → '}</>}<b className={pay < paid ? '' : 'ok'}>{won(pay)}</b></div></div>; })}</div>
  </Modal>;
}
