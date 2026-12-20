import { getMeta } from '../../lib/api';
import { blank, moneyText, num } from '../../lib/format';
import { newRid } from '../../lib/form';

/* 정산 경비 줄. 칸 값 {item, amount, pay, noVat, memo, people} + 딸린 값 {proofs, date·time·meal·kind: AI 가 영수증에서 읽은 것, touched: 사람이 손댐,
   nvAuto: 면세를 앱이 정함, paid: 한도로 깎기 전 영수증 금액, mealOk: 확인한 '끼니:인원:금액', ai: 방금 읽은 줄, rid} */

export const MEALS = [['조식', /조식|아침/], ['중식', /중식|점심/], ['석식', /석식|저녁/]];
const ANY_MEAL = /조식|중식|석식|아침|점심|저녁/, TIMES = '\\s*(\\d+)\\s*(?:회|끼|번)';
const rates = () => getMeta().config.rates || {};
/** 1인 한 끼 한도. 0원 한도도 한도 (엔진 capMealRows 와 같게), 없으면 null */
export const mealPer = kind => { const r = rates(), v = { 조식: r.breakfast, 중식: r.lunch, 석식: r.dinner }[kind]; return blank(v) ? null : Number(v); };
export const mealKind = r => r.meal || MEALS.find(([, re]) => re.test(r.memo))?.[0] || '';
export const mealPaid = r => Number(r.paid) || num(r.amount);
/** 적요에 적힌 끼니들의 1인 한도 합 ("아침 2회" 는 2번). 끼니가 없으면 null */
const mealSum = memo => { const ks = MEALS.filter(([, re]) => re.test(memo)); return ks.length ? ks.reduce((s, [k, re]) => s + (mealPer(k) || 0) * (Number(new RegExp(`(?:${re.source})${TIMES}`).exec(memo)?.[1]) || 1), 0) : null; };
/** 금액으로 짐작한 식대 인원: 적요의 끼니 한도, 없으면 세 끼 평균 */
export const guessPeople = (amount, memo = '') => { const r = rates(), per = mealSum(memo) ?? ((r.breakfast || 0) + (r.lunch || 0) + (r.dinner || 0)) / 3; return Math.max(1, Math.round((Number(amount) || 0) / (per || 12000))); };
/** 적요에 인원 넣기: "9/28 1인 석식" → "9/28 2인 석식" (없으면 날짜 뒤에) */
export const withPeople = (m, n) => /\d+\s*인/.test(m) ? m.replace(/\d+\s*인/, `${n}인`) : m.replace(/^(\d{1,2}\/\d{1,2})?\s*/, (_, d) => `${d ? d + ' ' : ''}${n}인 `).trim();
export const withMeal = (m, kind) => ANY_MEAL.test(m) ? m.replace(ANY_MEAL, kind) : `${m} ${kind}`.trim();

/** 부가세 공제가 안 되는 건인지: 영수증 종류를 알면 종류로, 모르면 적요로 */
export const guessNoVat = r => { const m = getMeta(); return r.item === 'airfare' || r.item === 'entertainment' || (r.kind ? (m.noVatKinds || []).includes(r.kind) : new RegExp(m.noVat || '$^', 'i').test(r.memo)); };

export function toRow(e = {}) {
  const r = { item: e.item || 'domestic_transport', amount: moneyText(e.amount), pay: e.pay || 'personal', memo: e.memo || '', people: e.people ? String(e.people) : '', proofs: [...(e.proofs || [])], date: e.date || '', meal: e.meal || '', kind: e.kind || '', time: e.time || '', touched: !!e.touched, paid: '', mealOk: '', ai: !!e.ai, rid: newRid() };
  return { ...r, nvAuto: typeof e.noVat !== 'boolean', noVat: typeof e.noVat === 'boolean' ? e.noVat : guessNoVat(r) };
}
/** 엔진에 보낼 모양. 금액 빈 줄은 amount: '' (빈 칸 ≠ 0원) */
export const fromRow = r => ({ item: r.item, amount: blank(r.amount) ? '' : num(r.amount), memo: r.memo.trim(), pay: r.pay, ...(r.pay === 'card' && { noVat: r.noVat }), ...(r.item === 'meal' && r.people && { people: Number(r.people) }), proofs: r.proofs,
  ...(r.date && { date: r.date }), ...(r.meal && { meal: r.meal }), ...(r.kind && { kind: r.kind }), ...(r.time && { time: r.time }), ...(r.touched && { touched: true }) });

const FUEL = /^출장 유류비 \(/;
export const isFuel = r => r.item === 'domestic_transport' && FUEL.test(r.memo.trim());
/** 정산에 들어가는 줄 = 영수증이 붙은 줄 (자차의 '출장 유류비' 줄만 예외). 엔진 rules.claimable 과 같은 규칙 */
export const claimable = (r, mode) => r.proofs.length > 0 || (mode === 'car' && isFuel(r));

/** 1인 한도를 넘어 확인이 필요한 식대 줄. 여러 끼를 적은 줄은 엔진이 끼니 한도의 합으로 깎으므로 뺌 */
export const overMeal = (r, mode) => {
  if (r.item !== 'meal' || !claimable(r, mode) || (!r.meal && (MEALS.filter(([, re]) => re.test(r.memo)).length > 1 || new RegExp(`(?:${ANY_MEAL.source})${TIMES}`).test(r.memo)))) return false;
  const kind = mealKind(r), per = mealPer(kind), n = Number(r.people) || 1, paid = mealPaid(r);
  return per !== null && paid > per * n && r.mealOk !== `${kind}:${n}:${paid}`;
};
/** 확인한 끼니·인원으로 맞춘 줄 */
export const capMeal = (r, kind, people) => { const n = Math.max(1, Number(people) || 1), paid = mealPaid(r); return { meal: kind, people: String(n), paid, mealOk: `${kind}:${n}:${paid}`, amount: Math.min(paid, mealPer(kind) * n).toLocaleString('ko-KR'), memo: withPeople(withMeal(r.memo, kind), n) }; };
