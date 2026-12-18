export const won = n => (Number(n) || 0).toLocaleString('ko-KR') + '원';
/** 금액 칸: 전각 숫자(１２０００)·쉼표·원·₩ 정리, 소수점은 반올림 (12,000.00 → 12000). 그래도 숫자 꼴이 아니면 숫자만 모음 */
export const num = s => { const t = String(s ?? '').normalize('NFKC').replace(/[,\s원₩]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? Math.round(Math.abs(+t)) : Number(t.replace(/[^\d]/g, '')) || 0; };
/** 칸에 보일 금액 글자. 빈 칸은 빈 칸 그대로 (0 은 넣은 값) */
export const moneyText = v => v === '' || v == null ? '' : num(v).toLocaleString('ko-KR');
export const blank = v => String(v ?? '').trim() === '';
export const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
export const baseName = p => String(p || '').split(/[\\/]/).pop();
export const extOf = p => baseName(p).split('.').pop().toLowerCase();
export const fileIcon = p => ({ pdf: '📄', docx: '📝', xlsx: '📊' })[extOf(p)] || '🖼️';
export const pad2 = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** m달 전 같은 날 (없는 날이면 그달 말일 — setMonth 는 5/31 의 3달 전을 3/3 으로 넘김) */
export const monthsAgo = (t, m) => { const d = new Date(t.getFullYear(), t.getMonth() - m, 1); d.setDate(Math.min(t.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d; };
/** 문서 제목 앞의 [양식] 을 뗌 */
export const dropHead = s => String(s || '').replace(/^\[[^\]]*\]\s*/, '');

// 그룹웨어 결재상태
export const DONE = /완료|종결/;   // 결재 끝남 (출장보고서 결재 문서는 '종결'로 옴)
export const REJECTED = /반려|문서삭제/;   // 결재반려·반려취소, 또는 결재 문서가 지워져 품의만 남은 상태
export const stWord = st => DONE.test(st) ? '승인' : REJECTED.test(st) ? '반려' : /상신대기|미상신|보관|임시|^$/.test(st || '') ? '상신 전' : '결재 중';
/** '여비교통비(판)_식대' → '식대' */
export const itemName = (meta, k) => (meta.items[k] || k).split('_').pop();

/** 구매 금액: 부호(할인 -5,000)와 소수점(12,000.00) 그대로 */
export const snum = s => { const t = String(s ?? '').normalize('NFKC').replace(/[,\s원₩$€£¥]/g, ''); return t === '' ? 0 : Number.isFinite(+t) ? +t : (/^-/.test(t) ? -1 : 1) * num(t); };
/** 수량은 소수 가능(1.5m). 빈 수량 = 1 (엔진 parsePurchase 와 같게) */
export const qtyNum = s => blank(s) ? 1 : Number(String(s).replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')) || 0;
