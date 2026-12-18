import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { saved } from '../lib/api';
import { jobUi } from '../lib/job';
import { dialogs } from '../lib/dialog';
import { useAction, useLatest } from '../lib/ui';
import { currentTab } from '../lib/router';
import { Btn } from '../components/bits';
import { GUIDES } from './guides';

const seen = k => saved.get('guide_' + k) === '1';
const has = (sel, cls) => !!document.querySelector(sel)?.classList.contains(cls);
const visible = sel => [...document.querySelectorAll(sel)].find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
const BOX = { report: '#reportView', apply: '#tab-apply', purchase: '#puNew', visitor: '#vsNew' };

/** 지금 화면의 가이드 이름. 펼치기 전 = 기본, 펼친 뒤 = 기본을 봤으면 …Result */
function current() {
  const tab = currentTab(), of = k => has(BOX[k], 'pre') || !seen(k) ? k : k + 'Result';
  if (tab === 'apply') return of('apply');
  if (tab === 'trips') return has('#reportView', 'hidden') ? 'trips' : of('report');
  if (tab === 'purchase') return has('#puNew', 'hidden') ? '' : of('purchase');
  if (tab === 'visitor') return has('#vsHistory', 'hidden') ? of('visitor') : document.querySelector('#vsList .item') ? 'visitorList' : '';   // 빈 목록이면 아껴 둠
  return '';
}

/** 처음 들어온 화면을 하나씩 짚어 준다. 본 화면은 기억하고, [❓ 가이드]로 다시 본다 */
export function Guide() {
  const [gd, setGd] = useState(null), [pos, setPos] = useState(null), card = useRef(null), live = useLatest(gd);
  const { key } = useLocation();
  const start = (key, force) => { if (GUIDES[key] && (force || !seen(key)) && !live.current) go({ key, steps: GUIDES[key], i: 0 }, 1); };
  const end = g => { if (g) saved.set('guide_' + g.key, '1'); setGd(null); };
  /** 안 보이는 칸은 건너뛰며 그 단계로 */
  const go = (g, dir) => { let { i } = g; while (i >= 0 && i < g.steps.length && !visible(g.steps[i][0])) i += dir; if (i < 0 || i >= g.steps.length) end(g); else setGd({ ...g, i }); };
  const move = dir => gd && go({ ...gd, i: gd.i + dir }, dir);
  const maybe = () => setTimeout(() => { if (!jobUi.get().dim && !jobUi.get().text && !dialogs.get().list.length) start(current()); }, 600);
  useAction('guide', maybe);
  useAction('guide.start', k => start(BOX[k] && !has(BOX[k], 'pre') ? k + 'All' : k, true));
  useEffect(() => { maybe(); }, [key]);

  const place = () => {
    if (!gd) return;
    const el = visible(gd.steps[gd.i][0]); if (!el) return;
    const tall = el.getBoundingClientRect().height > innerHeight * .55;   // 화면보다 큰 칸은 윗부분만
    el.scrollIntoView({ block: tall ? 'start' : 'center' }); if (tall) scrollBy(0, -90);
    requestAnimationFrame(() => {
      const b = el.getBoundingClientRect(), h = tall ? Math.min(b.height, 220) : b.height, bottom = b.top + h, pad = 6, ch = card.current?.offsetHeight || 160, cw = card.current?.offsetWidth || 340;
      setPos({ hole: { top: b.top - pad, left: b.left - pad, width: b.width + pad * 2, height: h + pad * 2 }, card: { top: Math.max(12, bottom + 14 + ch < innerHeight ? bottom + 14 : b.top - ch - 14), left: Math.min(innerWidth - cw - 16, Math.max(16, b.left)) } });
    });
  };
  useLayoutEffect(place, [gd]);
  const keys = useLatest({ place, key: e => {
    if (!gd) return;
    const act = { Escape: () => end(gd), ArrowRight: () => move(1), Enter: () => move(1), ArrowLeft: () => move(-1) }[e.key];
    if (act) { e.preventDefault(); act(); }   // [다음]에 포커스가 있으면 Enter 가 두 번 눌림
  } });
  useEffect(() => { const k = e => keys.current.key(e), r = () => keys.current.place(); addEventListener('keydown', k); addEventListener('resize', r); return () => { removeEventListener('keydown', k); removeEventListener('resize', r); }; }, []);
  if (!gd) return null;
  const [, title, text] = gd.steps[gd.i];
  return <div id="guide"><div className="gd-hole" id="gdHole" style={pos?.hole} /><div className="gd-card" id="gdCard" ref={card} style={pos?.card} role="dialog" aria-label="가이드"><div className="gd-step" id="gdStep">{gd.i + 1} / {gd.steps.length}</div><b id="gdTitle">{title}</b><p id="gdText">{text}</p>
    <div className="gd-foot"><Btn small id="gdSkip" onClick={() => end(gd)}>건너뛰기</Btn><span className="inline" style={{ gap: 6 }}><Btn small id="gdPrev" disabled={gd.i === 0} onClick={() => move(-1)}>이전</Btn><button className="btn small primary" type="button" id="gdNext" onClick={() => move(1)}>{gd.i === gd.steps.length - 1 ? '시작하기 ✦' : '다음'}</button></span></div></div></div>;
}
