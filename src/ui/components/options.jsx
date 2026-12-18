export const options = list => list.map(([v, t = v]) => <option key={v} value={v}>{t}</option>);
export const FUELS = [['gasoline', '휘발유'], ['diesel', '경유'], ['lpg', 'LPG'], ['electric', '전기']];
export const CAR_TYPES = [['6', '1종(경차) · 경차'], ['1', '1종 · 승용차, 소형승합차, 소형화물차'], ['2', '2종 · 중형승합차, 중형화물차'], ['3', '3종 · 대형승합차, 2축 대형화물차'], ['4', '4종 · 3축 대형화물차'], ['5', '5종 · 4축이상 특수화물차'], ['9', '이륜차']];
export const CORPORATE_CARS = ['스타렉스', '스포티지(2550)', '스포티지(5717)', '스포티지(5718)', '캐스퍼', 'QM6', '스포티지(4241)'];   // 엔진 rules.CORPORATE_CARS 와 같게 (rules.test.js 가 확인)
