import { get } from 'react-hook-form';
import { moneyText } from './format';

/**
 * react-hook-form 칸 묶음. 빠진 칸은 setError(이름, {type: 'need'}) → 주황색(need), 고치면 사라진다.
 *   f('reason')            <input {...f('reason')}>
 *   money('fare')          금액 칸: 치는 대로 1,234 꼴
 *   need('mode')           칸이 아닌 것(버튼 묶음)의 className
 * 옵션 {onChange(e): 사람이 고쳤을 때만, onCommit(): 다 고치고 칸을 떠날 때, className, …register 옵션}
 */
export function useFields(form) {
  const { register, setValue, clearErrors, getFieldState, formState: { errors } } = form;
  const need = (name, cls) => [cls, get(errors, name) && 'need'].filter(Boolean).join(' ') || undefined;
  const clear = name => { if (getFieldState(name).error) clearErrors(name); };
  const f = (name, { onChange, onCommit, className, ...opt } = {}) => {
    const r = register(name, { ...opt, onChange: e => { clear(name); onChange?.(e); } });
    return { ...r, className: need(name, className), ...(onCommit && { ref: el => { r.ref(el); if (el) el.onchange = onCommit; } }) };   // React 의 onChange 는 치는 대로 불림 → 다 고친 때는 DOM 의 change
  };
  const money = (name, { onChange, ...opt } = {}) => ({ ...f(name, { ...opt, onChange: e => { setValue(name, moneyText(e.target.value)); onChange?.(e); } }), inputMode: 'numeric' });
  return { f, money, need, clear };
}
/** 빠진 칸 표시: 앞 표시는 지우고 names 만 주황색으로 */
export function markNeed(form, names) { form.clearErrors(); names.forEach(n => form.setError(n, { type: 'need' })); }
let rid = 0;
/** 표의 줄마다 붙이는 번호 — 기다리는 사이 다른 줄이 지워져도 그 줄을 찾게 */
export const newRid = () => ++rid;
