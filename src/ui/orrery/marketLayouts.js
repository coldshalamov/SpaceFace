// The station Market (design/frontend/ORRERY.md, section 6): its quantity dial, and the one stylesheet
// that dresses the tab on desktop and phone.
//
// Every Market rule is written here and nowhere else, and every one weighs the same: the scope below plus
// a :where(), so a later rule wins over an earlier one and nothing needs to be repeated or forced. Add a
// rule after the ones it should beat. The kit and the station's flat sheet still draw what the tabs
// share (keys, plates, focus rings), and they win where they speak; the few !important left here answer
// an !important of theirs or an inline style.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { arcD, polar } from './svg.js';
import { round2 } from '../../core/math.js';

const STYLE_ID = 'sf-orrery-market';

// The dial: 270 degrees open at the foot, a tick every 5 degrees (majors every 45), the fill as a
// unit-length dash, the Hand (a bead on a short needle) turning about the centre to the amount.
// Widths are dial units (150 across 200px, so 1.5 units read as 2px): the track is an 8px band at
// bone .28 under a 2px edge, minors 1.5px, majors 2px, the fill a 3px lit core over a 10px bloom.
const QD = { size: 150, c: 75, r: 60, from: -135, to: 135 };
const clampFrac = (qty, limit) => {
  const q = Math.max(0, Number(qty) || 0);
  const l = Math.max(0, Number(limit) || 0);
  return l > 0 ? Math.min(1, q / l) : 0;
};

/** The dial's ticks as two paths, so minors (1.5px) and majors (2px) carry their own weight. */
function qdialTickPaths() {
  const { c, r, from, to } = QD;
  const minor = [];
  const major = [];
  const steps = Math.round((to - from) / 5);
  for (let i = 0; i <= steps; i += 1) {
    const a = from + i * 5;
    const isMajor = i % 9 === 0;
    const len = isMajor ? 7 : 3;
    const [x0, y0] = polar(c, c, r + 5, a);
    const [x1, y1] = polar(c, c, r + 5 + len, a);
    (isMajor ? major : minor).push(`M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`);
  }
  return { minor: minor.join(' '), major: major.join(' ') };
}

export function qtyDialSvg({ qty = 0, limit = 0 } = {}) {
  const { size, c, r, from, to } = QD;
  const v = clampFrac(qty, limit);
  const d = arcD(c, c, r, from, to);
  const ticks = qdialTickPaths();
  const [x0, y0] = polar(c, c, r + 17, from);
  const [x1, y1] = polar(c, c, r + 17, to);
  const lim = Math.max(0, Math.floor(Number(limit) || 0));
  return `<svg class="orr-qdial" viewBox="0 0 ${size} ${size}" aria-hidden="true" focusable="false">`
    + `<path class="orr-qdial__band" d="${d}"/>`
    + `<path class="orr-qdial__track" d="${d}"/>`
    + `<path class="orr-qdial__ticks-min" d="${ticks.minor}"/>`
    + `<path class="orr-qdial__ticks-maj" d="${ticks.major}"/>`
    + `<path class="orr-qdial__fillbloom" d="${d}" pathLength="1" stroke-dasharray="${round2(v)} 1"/>`
    + `<path class="orr-qdial__fill" d="${d}" pathLength="1" stroke-dasharray="${round2(v)} 1"/>`
    + `<g class="orr-qdial__hand" style="transform:rotate(${round2(from + (to - from) * v)}deg)">`
    + `<path class="orr-qdial__needle" d="M ${c} ${c - r + 7} L ${c} ${c - r - 9}"/>`
    + `<circle class="orr-qdial__bead" cx="${c}" cy="${c - r}" r="3"/></g>`
    + `<text class="orr-qdial__end" x="${round2(x0)}" y="${round2(y0 + 3)}" text-anchor="middle">0</text>`
    + `<text class="orr-qdial__end orr-qdial__end--max" x="${round2(x1)}" y="${round2(y1 + 3)}" text-anchor="middle">${lim}</text>`
    + `</svg>`;
}

/** Turn an existing dial to a new amount in place (fill, bloom and Hand glide together). */
export function setQtyDial(root, qty, limit) {
  const svgEl = root && root.querySelector ? root.querySelector('.orr-qdial') : null;
  if (!svgEl) return false;
  const v = clampFrac(qty, limit);
  const fill = svgEl.querySelector('.orr-qdial__fill');
  const bloom = svgEl.querySelector('.orr-qdial__fillbloom');
  const hand = svgEl.querySelector('.orr-qdial__hand');
  if (fill) fill.style.strokeDasharray = `${round2(v)} 1`;
  if (bloom) bloom.style.strokeDasharray = `${round2(v)} 1`;
  if (hand) hand.style.transform = `rotate(${round2(QD.from + (QD.to - QD.from) * v)}deg)`;
  const max = svgEl.querySelector('.orr-qdial__end--max');
  const lim = String(Math.max(0, Math.floor(Number(limit) || 0)));
  if (max && max.textContent !== lim) max.textContent = lim;
  return true;
}

/** Where on the dial a pointer is, as an amount: straight up is half, the foot's ends are 0 and all. */
export function qtyFromDialPoint(svgEl, clientX, clientY, limit) {
  if (!svgEl || typeof svgEl.getBoundingClientRect !== 'function') return null;
  const box = svgEl.getBoundingClientRect();
  if (!box.width) return null;
  const dx = clientX - (box.left + box.width / 2);
  const dy = clientY - (box.top + box.height / 2);
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI; // 0 = up, clockwise
  deg = Math.max(QD.from, Math.min(QD.to, deg));
  const lim = Math.max(0, Math.floor(Number(limit) || 0));
  return Math.round(lim * ((deg - QD.from) / (QD.to - QD.from)));
}

// one scope for the tab, and the same scope on a desktop or a phone only
const M = '#screens .orr-station .sx-mkt.orr-market';
const D = `:where(html:not([data-sf-mobile="1"])) ${M}`;
const P = `:where(html[data-sf-mobile="1"]) ${M}`;

const MARKET = `
@keyframes sx-mkt-fam-edges { 0% { --sx-mkt-fam-fl:0px; --sx-mkt-fam-fr:40px; } 12% { --sx-mkt-fam-fl:40px; } 88% { --sx-mkt-fam-fr:40px; } 100% { --sx-mkt-fam-fl:40px; --sx-mkt-fam-fr:0px; } }
@keyframes sf-mkt-row-in { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
@keyframes sf-mkt-quote-in { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:none; } }
@property --sx-mkt-fam-fl { syntax:"<length>"; inherits:false; initial-value:0px; }
@property --sx-mkt-fam-fr { syntax:"<length>"; inherits:false; initial-value:0px; }
/* the frame: register beside stage */
${M} { min-height:0; height:100%; gap:calc(28px * var(--k-s)); grid-template-columns:minmax(520px, 36%) minmax(0, 1fr); }
@media (max-width: 1280px) {
  ${M} { grid-template-columns:minmax(420px, 42%) minmax(0, 1fr); }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} { grid-template-columns:minmax(0, 40fr) minmax(0, 60fr); column-gap:clamp(14px, calc(1.4 * var(--rvw, 1vw)), 28px); }
}
@media (min-width:1500px) {
  ${M} { grid-template-columns:minmax(0, 540px) minmax(0, 1fr); }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} { column-gap:14px; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:460px) {
  ${D} { grid-template-rows:minmax(0, 1fr) 0; row-gap:0; }
}
@media (max-width:900px) {
  ${M} { grid-template-areas:'hang' 'stage'; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} { column-gap:12px; grid-template-columns:minmax(0, 1fr) 150px; grid-template-rows:minmax(0, 1fr) 0; row-gap:0; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} { column-gap:8px; overflow:hidden; grid-template-columns:minmax(0, 1.25fr) minmax(0, 1fr); grid-template-rows:minmax(0, 1fr) 0; row-gap:0; }
}
@media (max-width:600px) {
  ${M} { grid-template-columns:minmax(0, 1fr); grid-template-rows:minmax(0, 1fr) auto; row-gap:8px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} { display:flex; grid-template-columns:none; gap:18px; height:auto; padding:6px 16px 18px; flex-direction:column; overflow:visible; }
}
/* the panels */
${M} :where(.sx-mkt__list) { padding:22px 20px 0; overflow:hidden; }
${M} :where(.sx-mkt__routes:empty) { display:none; }
${M} :where(.sx-mkt__routes) { font-size:12px; }
${M} :where(.sx-mkt__stage) {
  flex-direction:column; overflow:hidden auto; gap:0; padding:0; column-gap:clamp(28px, 3vw, 56px);
  grid-template-columns:minmax(0, 520px) minmax(0, 1fr); grid-template-rows:minmax(0, 1fr) auto; display:grid;
}
${M} :where(.sx-mkt__analysis) {
  flex:1 1 0; padding:4px 6px 28px 0; overscroll-behavior:contain; scrollbar-gutter:stable; overflow:auto; border:0; grid-column:1 / -1; grid-row:1;
  min-height:0;
}
${M} :where(.sx-mkt__quote) { display:grid; grid-template-columns:minmax(0, 1fr) auto; row-gap:0; column-gap:32px; padding:0; }
${D} :where(.sx-mkt__list) { padding:12px 14px 8px; }
${D} :where(.sx-mkt__stage) { padding:14px 18px; }
${M} :where(.sx-mkt__trade) { background:none; border:0; border-image:none; padding:0; }
${M} :where(.sx-mkt__console)::before { display:none; }
${M} :where(.sx-mkt__console)::after { display:none; }
${M} :where(.sx-mkt__decision:empty) { display:none; }
${M} :where(.sx-mkt__decision) { margin:0; grid-column:2; grid-row:2; align-self:center; flex:0 0 auto; }
@media (min-width: 601px) {
  ${M} :where(.sx-mkt__stage) { height:auto; max-height:100% !important; align-self:start; align-items:start; }
}
@media (min-width:1101px) {
  ${M} :where(.sx-mkt__decision) { align-self:start; padding-top:11px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt__quote) {
    width:auto; max-width:none; margin-right:0; grid-template-columns:clamp(84px, calc(8 * var(--rvw, 1vw)), 132px) minmax(0, 1fr) auto;
    column-gap:20px;
  }
}
@media (min-height:881px) {
  ${M} :where(.sx-mkt__stage) { align-self:stretch; }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__stage) { column-gap:28px; grid-template-columns:minmax(0, 1fr) 244px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} > :where(.sx-mkt__stage) { margin:0; gap:clamp(9px, calc(1.45 * var(--rvh, 1vh)), 22px); }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__analysis) { grid-column:1; mask-image:linear-gradient(180deg, #000 calc(100% - 22px), transparent); }
  ${M} :where(.sx-mkt__decision) { align-self:start; margin-top:8px; grid-column:1; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt__console) { min-width:0; max-width:100%; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__stage) { row-gap:0; grid-template-rows:minmax(0, 1fr); column-gap:4px; grid-template-columns:minmax(0, 1fr) 146px; }
  ${M} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty))) { grid-template-rows:minmax(0, max-content) minmax(auto, 1fr); }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-mkt__stage) { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-mkt__stage) { overflow:hidden; row-gap:10px; grid-template-columns:minmax(0, 1fr); grid-template-rows:minmax(0, 1fr) max-content max-content; }
}
@media (max-width:900px) {
  ${M} :where(.sx-mkt__list) { max-height:345px; height:345px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__quote) { grid-template-columns:minmax(0, 1fr) max-content; column-gap:8px; align-items:start; }
}
@media (min-width:901px) {
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen)) { grid-template-columns:76px minmax(0, 1fr) auto; column-gap:18px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__console) { min-height:0; scrollbar-width:none; align-self:start; justify-self:center; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage) { padding:4px; max-height:100%; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__stage) { column-gap:4px; scrollbar-width:none; mask-image:linear-gradient(180deg, #000 calc(100% - 20px), transparent); }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-mkt__stage) { mask-image:linear-gradient(180deg, #000 calc(100% - 8px), transparent); }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage) {
    row-gap:4px; align-content:start; grid-template-columns:minmax(0, 1fr); grid-template-rows:max-content max-content max-content;
  }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage) {
    padding:4px; row-gap:8px; align-content:start; grid-template-columns:minmax(0, 1fr); grid-template-rows:max-content max-content max-content;
  }
  ${D} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty))) { row-gap:10px; }
}
@media (max-width:600px) {
  ${M} > :where(.sx-mkt__list) { grid-row:1; grid-column:1; width:auto; }
  ${M} > :where(.sx-mkt__stage) {
    overflow:visible; column-gap:12px; grid-row:2; grid-column:1; width:auto; height:auto; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows:auto; align-items:start;
  }
}
@media (max-width:580px) {
  ${M} :where(.sx-mkt__list) { max-height:315px; height:315px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:460px) {
  ${D} > :where(.sx-mkt__list) { max-height:100%; height:auto; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} > :where(.sx-mkt__list) { max-height:100%; height:auto; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__list) { overflow-y:auto; height:100%; }
  ${D} > :where(.sx-mkt__list) { max-height:100%; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(.sx-mkt__stage) { order:1; }
  ${P} > :where(.sx-mkt__list) { order:2; padding:0; }
  ${P} :where(.sx-mkt__stage) { row-gap:10px; column-gap:12px; grid-template-rows:none; grid-auto-rows:auto; grid-template-columns:minmax(0,1fr) auto; }
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen)) { grid-template-columns:56px minmax(0,1fr) auto; }
  ${P} :where(.sx-mkt__trade) { display:block; min-height:0; overflow:visible; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen)) { grid-template-columns:56px minmax(0,1fr) minmax(0,1.2fr) auto; }
  ${P} :where(.sx-mkt__stage:not(:has(.sx-mkt__specimen))) { grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto; }
}
}
/* the register: families and search */
${M} :where(.sx-mkt-filter) { --sx-ring-offset:-2px; }
${M} :where(.sx-mkt-browser) { flex-direction:column; height:100%; min-height:0; display:flex; gap:13px; }
${M} :where(.sx-mkt-browser__mode) {
  justify-content:space-between; min-height:30px; align-items:flex-end; display:flex; padding-right:min(46%, 230px); font-stretch:112%;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px;
}
${M} :where(.sx-mkt-search) {
  flex:0 0 auto; caret-color:var(--dp-hand, #f2b950); position:static; display:block; margin:0; min-height:0; color:rgb(248 244 234); width:100%;
  height:auto; font-size:13px !important; padding:7px 0 7px 10px;
}
${M} :where(.sx-mkt-browser__empty) { font:400 14px/1.6 var(--so-face); color:var(--so-muted); padding:22px 8px; }
${M} :where(.sx-mkt-browser > * + *) { margin-top:calc(16px * var(--k-s)); }
${M} :where(.sx-mkt-browser__rail) {
  max-height:none; flex:1; min-height:0; padding:0 8px; margin:0 -8px; overscroll-behavior:contain; overflow:auto; background:none; border:0;
  border-image:none;
}
${D} :where(.sx-mkt-browser__filters > li)::before { content:none; display:none; }
${D} :where(.sx-mkt-browser__filters > li)::after { content:none; display:none; }
${D} :where(.sx-mkt-filter)::before { content:none; }
${M} :where(.sx-seller) { display:flex; align-items:center; gap:16px; font:600 clamp(16px,calc(1.5 * var(--rvw, 1vw)),24px)/1.25 var(--dp-face-read); color:#f6f1e4; }
${M} :where(.sx-seller img) { width:clamp(68px,calc(9 * var(--rvw, 1vw)),154px); aspect-ratio:1; object-fit:cover; border-left:3px solid #f7b83d; }
${M} :where(.sx-seller p) { margin:6px 0; }
${M} :where(.sx-mkt-browser__count) { color:rgb(236 230 216 / .5); font-weight:600; white-space:nowrap; }
${M} :where(.sx-mkt-browser__filters) {
  scrollbar-width:none; position:relative; overflow-x:visible; padding:0 0 6px 0; gap:8px 20px; background:none; margin:10px 0 12px;
}
${M} :where(.sx-mkt-browser__filters)::-webkit-scrollbar { display:none; }
${M} :where(.sx-mkt-filter) {
  font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650; font-family:var(--dp-face-label, "Archivo"); font-weight:650; height:auto;
  min-height:0; padding:4px 0 2px; font-size:12px;
}
${M} :where(.sx-mkt-filter)::before { display:none; }
${M} :where(.sx-mkt-filter)::after {
  translate:none; padding:0; border:0; scale:none; rotate:none; width:2px; top:100%; margin:5px 0 0 -1px; background:rgb(236 230 216 / .55);
  box-shadow:none; height:8px; display:block;
}
${D} :where(.sx-mkt-filter)::after { content:none; display:none; }
${M} :where(.sx-mkt-filter:is(:hover, :focus-visible)) { outline:none; }
${M} :where(.sx-mkt-search)::placeholder { color:rgb(236 230 216 / .48); }
${M} :where(.sx-mkt-browser__rail[data-overflow="1"]) {
  mask-image:linear-gradient(180deg, #000 calc(100% - 48px), rgb(0 0 0 / .22) calc(100% - 28px), transparent calc(100% - 8px)); padding-bottom:48px;
}
${M} :where(.sx-mkt-cat-inline) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-size:12px; font-weight:650;
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt-browser) { inset:auto; padding:0; }
  ${D} :where(.sx-mkt-browser__filters) { border:0; }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt-browser__filters) { margin:6px 0 6px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-browser__mode) { grid-column:1 / -1; grid-row:1; min-height:24px; padding-right:min(50%, 190px); }
}
${D} :where(.sx-mkt-browser__mode) { align-items:baseline; gap:8px; border-bottom:1px solid rgb(158 220 233 / .24); margin:0 0 10px; padding:4px 0 8px; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-search) { font-size:12px !important; padding:2px 0 2px 9px; }
}
${D} :where(.sx-mkt-search) {
  color:rgb(236 230 216); font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-size:13px !important; padding:0 10px;
  height:32px; letter-spacing:0;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-browser__filters) {
    align-self:start; grid-column:1; grid-row:2; z-index:1; flex-direction:column; overflow:visible; width:max-content; max-width:none;
    min-width:max-content; margin:0; padding:0 4px 0 9px; gap:0;
    background:linear-gradient(rgb(236 230 216 / .3), rgb(236 230 216 / .3)) 0 4px / 1px calc(100% - 8px) no-repeat; align-items:flex-start;
  }
}
${D} :where(.sx-mkt-browser__filters) { margin:0 0 10px; padding:0; gap:6px; background:none; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-filter)::after { left:-9px; top:50%; height:1.5px; width:5px; margin:-.75px 0 0; }
}
${M} :where(.sx-mkt-filter.is-on)::after { background:rgb(250 247 238); box-shadow:0 0 6px 1px rgb(248 244 234 / .5); height:10px; margin-top:3px; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-filter.is-on)::after { height:2px; width:8px; margin:-1px 0 0; }
  ${M} :where(.sx-mkt-browser__rail) { grid-column:2; grid-row:2; }
  ${M} :where(.sx-mkt-browser__empty) { grid-column:2; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-mkt-browser > .sx-mkt-browser__mode) { display:none; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-browser__filters) { flex-direction:row; width:auto; min-width:0; }
  ${D} :where(.sx-mkt-browser__rail, .sx-mkt-browser__empty) { grid-column:1; grid-row:3; }
  ${D} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { white-space:nowrap; grid-row:1; }
}
@media (min-width:651px) and (max-width:760px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { line-height:14px; white-space:normal; }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-browser__filters > li) { max-width:100%; }
  ${D} :where(.sx-mkt-filter) { min-width:max-content; max-width:none; }
  ${D} :where(.sx-mkt-browser__empty) { grid-row:4; min-height:0; overflow-x:hidden; overflow-y:auto; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-browser__filters) { align-self:start; z-index:1; }
  ${D} :where(.sx-mkt-browser__filters li) { display:flex; justify-content:flex-start; }
  ${D} :where(.sx-mkt-filter)::after { left:-9px; top:50%; height:1.5px; width:5px; margin:-.75px 0 0; }
  ${D} :where(.sx-mkt-filter.is-on)::after { height:2px; width:8px; margin:-1px 0 0; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__mode) { line-height:24px; white-space:nowrap; grid-column:1; position:static; min-width:0; height:24px; overflow:hidden; }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-browser__mode) { line-height:16px; margin:0; padding:0; grid-column:1; grid-row:1; min-height:16px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-browser__mode) { align-self:center; margin:0; padding:6px 0; grid-column:1; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.orr-mkt-find .sx-mkt-search) { min-height:22px; min-width:0; line-height:18px; }
  ${D} :where(.sx-mkt-browser__rail) { min-height:34px; min-width:0; height:100%; grid-column:1 / -1; grid-row:3; }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-browser__rail) { grid-row:4; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-browser__rail) { grid-column:1 / -1; grid-row:3; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__filters) {
    flex-direction:row; overflow-x:auto; overflow-y:hidden; width:auto; max-width:100%; min-width:0; position:static; grid-column:1 / -1; z-index:auto;
    height:20px; min-height:20px; max-height:20px;
  }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-browser__filters) {
    scrollbar-width:thin; margin:0; padding:0 0 2px; gap:0 10px; align-items:center; grid-column:1; grid-row:3; width:100%; max-width:100%;
    overflow-x:auto; overflow-y:hidden;
  }
}
${M} :where(ul.sx-mkt-browser__filters) { row-gap:12px; }
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-browser__filters) {
    margin:0; padding-right:24px; flex-direction:row; grid-column:1 / -1; width:auto; min-width:0; height:auto; overflow-x:auto; overflow-y:hidden;
  }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(ul.sx-mkt-browser__filters) {
    mask-image:linear-gradient(to right, #000 calc(100% - 24px), transparent); row-gap:0; flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden;
  }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-table :is(th, td):first-child) { width:auto; }
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-row__price, .sx-mkt-browser__rail .sx-mkt-row__none) { line-height:14px; }
}
@supports (animation-timeline: scroll()) {
@media (max-width:650px) and (min-height:601px), (max-width:650px) and (max-height:400px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px), (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-browser__filters) {
    animation:sx-mkt-fam-edges linear both; animation-timeline:scroll(self inline);
    mask-image:linear-gradient(90deg, transparent calc(var(--sx-mkt-fam-fl) / 4), #000 var(--sx-mkt-fam-fl), #000 calc(100% - var(--sx-mkt-fam-fr)), transparent calc(100% - var(--sx-mkt-fam-fr) / 4));
  }
}
}
@media (max-width:580px) {
  ${M} :where(.sx-mkt-browser) { gap:9px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-browser) { display:grid; row-gap:6px; grid-template-rows:auto minmax(0, 1fr); grid-template-columns:max-content minmax(0, 1fr); column-gap:24px; }
}
@media (max-width:1100px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-browser) { column-gap:10px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-browser) { row-gap:4px; grid-template-columns:minmax(0, 1fr); grid-template-rows:auto auto minmax(0, 1fr); }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser) {
    row-gap:1px; grid-template-rows:24px 20px minmax(34px, 1fr); min-width:0; grid-template-columns:minmax(0, 1fr) minmax(0, min(48%, 150px));
  }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-browser) { display:grid; row-gap:2px; grid-template-rows:auto auto auto minmax(0, 1fr); }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-browser) { column-gap:12px; grid-template-columns:minmax(0, 1fr) minmax(0, 200px); grid-template-rows:auto auto minmax(0, 1fr); }
}
@media (max-width:600px) {
  ${M} :where(.sx-mkt-browser) { grid-template-columns:minmax(0, 1fr); width:auto; }
}
@media (max-width:480px) and (min-height:601px) {
  ${D} :where(.sx-mkt-browser__mode) { white-space:nowrap; flex-wrap:wrap; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { grid-row:1; }
  ${P} :where(.sx-mkt-browser) {
    display:block; height:auto; padding:0; padding-top:12px; max-height:none; overflow:visible; border-top:1px solid rgb(236 230 216 / .16);
  }
  ${P} :where(.sx-mkt-browser__mode) { margin:0 0 6px; padding:0; min-height:0; }
  ${P} :where(.sx-mkt-browser__filters) {
    margin:0; padding:0; flex-direction:row; gap:0 8px; flex-wrap:nowrap; align-items:center; width:auto; min-width:0; max-width:100%; overflow-x:auto;
    overflow-y:hidden; background:none; padding-right:28px;
  }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@supports (animation-timeline: scroll()) {
  ${P} :where(.sx-mkt-browser__filters) {
    animation:sx-mkt-fam-edges linear both; animation-timeline:scroll(self inline);
    mask-image:linear-gradient(90deg, transparent calc(var(--sx-mkt-fam-fl) / 4), #000 var(--sx-mkt-fam-fl), #000 calc(100% - var(--sx-mkt-fam-fr)), transparent calc(100% - var(--sx-mkt-fam-fr) / 4));
  }
}
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-browser__rail) { overflow:visible; position:relative; inset:auto; height:auto; }
}
/* the register: rows */
${M} :where(.sx-mkt-table) {
  font-size:12px; display:table; border:0; border-image:none; table-layout:fixed; border-collapse:separate; background:none; border-spacing:0;
}
/* the register: families and search */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-table) { table-layout:auto; }
}
/* the register: rows */
${M} :where(.sx-mkt-table thead) { top:0; z-index:1; display:table-header-group; position:static; background:none; }
${M} :where(.sx-mkt-row__name) { max-width:220px; min-width:130px; }
${M} :where(.sx-mkt-table tbody) {
  display:table-row-group;
  background:linear-gradient(90deg, transparent 7px, rgb(236 230 216 / 0.55) 7px, rgb(236 230 216 / 0.55) 9px, transparent 9px) 0 0 / 100% 100% no-repeat, linear-gradient(90deg, transparent 4.5px, rgb(236 230 216 / 0.27) 4.5px, rgb(236 230 216 / 0.27) 11.5px, transparent 11.5px) 0 0 / 100% 100% no-repeat, repeating-linear-gradient(180deg, rgb(236 230 216 / .34) 0 1.5px, transparent 1.5px 8px) 4px 0 / 6px 100% no-repeat;
}
${M} :where(.sx-mkt-table tr) { padding:0; margin:0; border:0; display:table-row; }
${M} :where(.sx-mkt-table :is(td,th)) { display:table-cell; vertical-align:middle; }
${M} :where(.sx-mkt-table :is(td,th):first-child) { text-align:left; }
${M} :where(.sx-mkt-row__held) { text-align:right; white-space:nowrap; }
${M} :where(.sx-mkt-row__profit) { display:inline-block; padding:1px 6px 0; vertical-align:2px; border-radius:3px; opacity:0.92; white-space:nowrap; }
${M} :where(.sx-mkt-row .sx-mkt-row__name)::before {
  content:none; display:none; position:absolute; left:4px; top:50%; width:8px; height:2px; margin-top:-1px; background:rgb(236 230 216 / .55);
}
${M} :where(.sx-mkt-row .sx-mkt-row__name)::after { content:none; display:none; }
${D} :where(.k-table-wrap) { overflow-x:hidden; padding:0; margin:0; max-width:100%; border:0; }
/* the register: families and search */
${D} :where(.sx-mkt-browser__rail[data-overflow="1"]) { padding-bottom:28px; }
/* the register: rows */
${D} :where(.sx-mkt-table) { border-collapse:collapse; }
${D} :where(.sx-mkt-table tbody) { background:none; }
${M} :where(.sx-mkt-row td:nth-child(2), .sx-mkt-table thead th:nth-child(2)) { width:76px; }
${D} :where(.sx-mkt-table th:nth-child(2)) { width:78px; }
${M} :where(.sx-mkt-row td:nth-child(3), .sx-mkt-table thead th:nth-child(3)) { width:64px; }
${D} :where(.sx-mkt-table th:nth-child(3)) { width:78px; }
${M} :where(.sx-mkt-table thead .sx-mkt-unit) { font-weight:500; text-transform:none; color:rgb(236 230 216 / .38); }
${M} :where(.sx-mkt-table thead tr) { position:static; background:none; }
${M} :where(.sx-mkt-row td) {
  border:0; border-image:none; block-size:auto; font-variant-numeric:tabular-nums; font-size:13px; padding:8px 8px; color:rgb(236 230 216 / .62);
  background:transparent;
}
${M} :where(.sx-mkt-row) { border-image:none; background:none; min-height:0; outline:none; block-size:auto; }
${M} :where(.sx-mkt-row)::before { display:none; }
${M} :where(.sx-mkt-row)::after { display:none; }
${M} :where(.sx-mkt-row .sx-mkt-row__name) { position:relative; font-weight:560; color:rgb(236 230 216 / .86); padding-left:46px; }
${M} :where(.sx-mkt-row.is-active .sx-mkt-row__name)::before {
  left:31px; width:5px; height:5px; margin-top:-2.5px; background:var(--dp-hand-hot, #ffd98c); border-radius:50%;
  box-shadow:0 0 6px 1px rgb(255 217 140 / .7);
}
${M} :where(.sx-mkt-row:not(.is-active):is(:hover, :focus-visible) .sx-mkt-row__name)::before {
  left:2px; width:11px; background:rgb(248 244 234); box-shadow:0 0 8px rgb(236 230 216 / .45);
}
${M} :where(.sx-mkt-row:active:not(.is-active) .sx-mkt-row__name)::before { background:var(--dp-hand, #f2b950); box-shadow:0 0 8px rgb(242 185 80 / .55); }
${M} :where(.sx-mkt-row.is-active .sx-mkt-row__name)::after {
  position:absolute; left:7px; top:50%; width:26px; height:2px; margin-top:-1px; box-shadow:0 0 5px 1px rgb(242 185 80 / .45); pointer-events:none;
  background:linear-gradient(90deg, var(--dp-hand-hot, #ffd98c) 0 3px, var(--dp-hand, #f2b950) 3px);
}
${M} :where(.sx-mkt-table tbody:is(:focus-within, :hover) .sx-mkt-row.is-active .sx-mkt-row__name)::after { background:var(--dp-hand-hot, #ffd98c); }
${M} :where(.sx-mkt-row .sx-mkt-row__thumb) { --sf-thumb-size:28px; width:28px; height:28px; }
${M} :where(.sx-mkt-row .sx-mkt-row__commodity > .sx-mkt-row__thumb) { margin-right:0; }
${M} :where(.sx-mkt-row .sx-mkt-row__price) { font-weight:620; overflow:visible; text-overflow:clip; color:rgb(248 244 234); }
${M} :where(.sx-mkt-row.is-active td) { color:rgb(236 230 216 / .9); background:rgb(242 185 80 / .14); }
${M} :where(.sx-mkt-row:hover td) { color:rgb(236 230 216 / .88); }
${M} :where(.sx-mkt-row:is(:hover, :focus-visible) .sx-mkt-row__name) { color:rgb(255 250 240); }
${M} :where(.sx-mkt-row.is-active .sx-mkt-row__name) { color:rgb(250 247 238); }
${D} :where(.sx-mkt-row) { animation:sf-mkt-row-in .3s var(--dp-ease-out, ease-out) backwards; animation-delay:calc(min(var(--sf-i, 0), 12) * 20ms); }
${D} :where(.sx-mkt-row .sx-mkt-row__thumb) { --sf-thumb-size:24px; width:24px; height:24px; }
${D} :where(.sx-mkt-row:is(.is-active, .is-selected, [aria-selected="true"])) { box-shadow:inset 3px 0 0 #e6ca8f, inset 0 1px 0 rgb(255 241 207 / .20); }
${M} :where(.sx-mkt-row.is-active td:first-child) { box-shadow:inset 2px 0 0 #f2b950; }
@media (forced-colors:active) {
  ${M} :where(.sx-mkt-table .is-active) { outline-offset:-2px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt-table .sx-mkt-row__commodity) { white-space:nowrap; }
  ${D} :where(.sx-mkt-table tbody tr:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"]) :is(td, td *)) { color:#110f0a; }
}
${D} :where(.sx-mkt-row td.sx-mkt-row__price) { font-weight:600; color:#e8f6fb; }
${D} :where(.sx-mkt-row td.sx-mkt-row__sell) { overflow:visible; text-overflow:clip; color:rgb(236 230 216 / .82); }
${M} :where(.sx-mkt-row .sx-mkt-row__commodity) {
  align-items:center; display:inline-flex; width:auto; height:auto; vertical-align:middle; color:rgb(236 230 216 / .8) !important; margin-right:8px;
}
${M} :where(.sx-mkt-row.is-active .sx-mkt-row__commodity) { color:rgb(250 247 238) !important; }
${M} :where(.sx-mkt-row .sx-mkt-row__held) { color:rgb(236 230 216 / .7); }
${M} :where(.sx-mkt-row :is(.sx-mkt-row__flag, .sx-mkt-row__profit)) { border:0; background:none; color:rgb(248 244 234); }
${M} :where(.sx-mkt-row .sx-mkt-row__profit) {
  margin-left:8px; font-stretch:112%; text-transform:uppercase; font-size:12px; font-weight:650; letter-spacing:.14em; color:rgb(236 230 216 / .8);
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt-row td) { padding-top:5px; padding-bottom:5px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-table) { table-layout:auto; }
}
@media (max-width:1100px) and (min-height:641px) and (max-height:800px) {
  ${M} :where(.sx-mkt-table thead .sx-mkt-unit) { display:none; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-table thead th:nth-child(2)) { width:64px; }
  ${M} :where(.sx-mkt-table thead th:nth-child(3)) { width:38px; }
  ${M} :where(.sx-mkt-table :is(th, td):first-child) { padding-left:30px; }
  ${M} :where(.sx-mkt-row td) { padding-top:3px; padding-bottom:3px; font-size:12px; }
}
@media (max-width:1100px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-table thead th:nth-child(2)) { width:60px; }
  ${D} :where(.sx-mkt-table thead th:nth-child(3)) { width:36px; }
  ${D} :where(.sx-mkt-row .sx-mkt-row__name *) { text-indent:0; }
  ${D} :where(.sx-mkt-row :is(.sx-mkt-row__commodity, .sx-mkt-row__name > .of-commodity-icon)) { margin-right:6px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-mkt-table thead .sx-mkt-unit) { display:none; }
}
@media (max-width:700px) {
  ${M} :where(.sx-mkt-table thead .sx-mkt-unit) { display:none; }
}
@media (min-width:481px) and (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-table) { table-layout:auto; }
}
@media (max-width:650px) and (max-height:600px) and (orientation:landscape), (min-width:651px) and (max-width:1100px) and (max-height:800px) {
  ${D} :where(.sx-mkt-table thead th:nth-child(3)) { width:44px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-table :is(th, td):is(:nth-child(2), :nth-child(3), :nth-child(4))) { width:1%; }
}
@media (min-width:481px) and (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-table :is(th, td):is(:nth-child(2), :nth-child(3), :nth-child(4))) { width:1%; }
}
@media (max-width:580px) {
  ${M} :where(.sx-mkt-row__name) { min-width:112px; }
}
/* the register: families and search */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-row > td.sx-mkt-row__name) { min-width:0; max-width:none; }
}
/* the register: rows */
@media (min-width:481px) and (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-table .sx-mkt-row__name) { min-width:0; max-width:none; }
}
@media (max-width:480px) and (min-height:601px) {
  ${D} :where(.sx-mkt-table) { table-layout:auto; display:block; }
  ${D} :where(.sx-mkt-table > :is(thead, tbody)) { display:block; width:100%; table-layout:auto; }
  ${D} :where(.sx-mkt-table tr) { display:grid; width:100%; grid-template-columns:minmax(0, 1fr) 52px 52px; column-gap:8px; row-gap:0; align-items:center; }
  ${D} :where(.sx-mkt-table :is(th, td):nth-child(1)) { grid-column:1; }
  ${D} :where(.sx-mkt-table :is(th, td):nth-child(2)) { grid-column:2; overflow:visible; text-overflow:clip; }
  ${D} :where(.sx-mkt-table :is(th, td):nth-child(3)) { grid-column:3; }
  ${D} :where(.sx-mkt-table .sx-mkt-row) { padding:6px 0; align-content:center; }
  ${D} :where(.sx-mkt-table .sx-mkt-row :is(.sx-mkt-row__commodity, .sx-mkt-row__thumb)) { display:none; }
  ${D} :where(.sx-mkt-table .sx-mkt-row + .sx-mkt-row) { border-top:1px solid rgb(236 230 216 / .08); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-table tr.sx-mkt-row) { height:44px; }
}
/* the reading: portrait, name, price */
${M} :where(.sx-mkt-title) { grid-row:2; max-width:none; text-decoration:none; border-bottom:0; }
${M} :where(.sx-mkt__hero .k-hero__w) {
  font:400 12px/1.4 var(--so-face); max-width:none; font-stretch:112%; margin-top:8px; font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px;
}
${M} :where(.sx-mkt__quote > .sx-mkt__hero) { grid-row:1 / span 2; }
${M} :where(.sx-mkt__hero .k-hero__n .sx-mkt__hero-na) {
  display:inline-block; font:650 15px/1.15 var(--dp-face-label, "Archivo"); color:rgb(236 230 216 / .62);
  font-variation-settings:"wdth" 100, "wght" 650; letter-spacing:.22em; text-transform:uppercase;
}
${M} :where(.sx-mkt-title .sf-entity-link) { background-image:none; text-decoration:none; }
${M} :where(.sx-mkt-title .sf-entity-link:is(:hover, :focus-visible)) {
  text-underline-offset:6px; text-decoration:underline 1px rgb(236 230 216 / .45); outline:none !important;
}
${M} :where(.sx-mkt-tracked) { color:rgb(236 230 216 / .85); }
${D} :where(.sx-mkt__specimen) { border:1px solid rgb(154 198 218 / .34); }
${D} :where(.sx-mkt-title) { letter-spacing:.02em; color:#f4f9fc; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt__specimen) { width:clamp(84px, calc(8 * var(--rvw, 1vw)), 132px); height:clamp(84px, calc(8 * var(--rvw, 1vw)), 132px); }
  ${D} :where(.sx-mkt__specimen .sf-thumb) { width:clamp(84px, calc(8 * var(--rvw, 1vw)), 132px); height:clamp(84px, calc(8 * var(--rvw, 1vw)), 132px); display:grid; }
  ${D} :where(.sx-mkt__specimen .sf-thumb__img) { width:88%; height:88%; }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__hero .k-hero__w) { display:none; }
}
@media (max-width:900px) {
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen) > .sx-mkt__specimen) { display:none; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__hero .k-hero__w) { line-height:1.25; display:block; white-space:normal; }
}
@media (max-width:580px) {
  ${M} :where(.sx-mkt__hero .k-hero__w) { max-width:90px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__hero .k-hero__w) { max-width:72px; line-height:1.25; margin-top:2px; display:block; white-space:normal; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__hero .k-hero__w) { flex:0 1 auto; min-width:0; margin:0; max-width:none; text-align:left; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__quote > :is(.sx-mkt-cause, .sx-mkt-instrument, .sx-mkt-chart-key, .orr-mkt-subkey, .orr-mkt-tape, .sx-mkt-drivers, .sx-mkt-chain, .sx-mkt-readouts, .sx-mkt-sale, .sx-mkt-disposition)) {
    max-width:100%; position:relative; inset:auto; width:100%; min-width:0; height:auto; max-height:none;
  }
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__specimen .sf-thumb) { width:56px; height:56px; }
  ${P} :where(.sx-mkt__hero .k-hero__w) { display:none; }
  ${P} :where(.sx-mkt__quote > .sx-mkt-disposition) { grid-row:3; }
}
/* the decision */
${D} :where(.sx-decision__opt)::after { content:none; display:none; }
${M} :where(.sx-decision) {
  margin:0; background:none; border:0; border-image:none; padding:0; flex-wrap:nowrap; align-items:flex-start; min-height:0; height:auto; gap:8px;
}
${M} :where(.sx-decision > .k-sentence) { max-width:52ch; font-size:13.5px; color:rgb(236 230 216 / .8); margin:0 0 4px; }
${M} :where(.sx-decision__opt) {
  width:auto; flex:none; align-items:baseline; gap:10px; flex-direction:row; background:none; border:0; border-image:none; margin:0; height:auto;
  display:inline-flex; padding:2px 0;
}
${M} :where(.sx-decision__opt)::before { color:rgb(236 230 216 / .55); background:none; width:auto; height:auto; position:static; content:"›"; display:inline; }
${D} :where(.sx-decision__opt)::before { content:none; display:none; }
${M} :where(.sx-decision__opt .k-row__name) {
  flex:none; font-stretch:112%; text-transform:uppercase; white-space:nowrap; color:rgb(248 244 234); font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px; letter-spacing:.16em;
}
${M} :where(.sx-decision__opt .k-row__sub) { color:rgb(236 230 216 / .7); font-size:12px; }
${M} :where(.sx-decision__opt:is(:hover, :focus-visible) .k-row__name) { color:var(--dp-hand, #f2b950); }
${D} :where(.sx-decision__opt .k-row__name) { color:rgb(236 230 216); white-space:normal; display:block; font-size:14px; font-weight:600; }
${M} :where(.sx-decision__opt:is(:hover, :focus-visible)) { outline:none; }
${D} :where(.sx-mkt__decision.is-arriving > *) { animation:sf-mkt-quote-in .34s var(--dp-ease-out, ease-out) backwards; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt__stage > .sx-mkt__decision) { order:-1; padding:0; }
}
/* the panels */
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__decision:not(:empty)) {
    border-top:1px solid rgb(236 230 216 / .16); min-width:0; margin:0; display:block; padding:5px 0 0 8px; min-height:0; overflow:auto;
    max-height:100%;
  }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-mkt__decision:not(:empty)) { max-height:none; overflow:visible; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__decision:not(:empty)) {
    border-top:1px solid rgb(236 230 216 / .16); align-self:start; margin:0; display:block; padding:5px 0 0 8px; min-height:0; overflow:visible;
  }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__decision) { display:block; padding:12px 0 2px; border-top:1px solid rgb(236 230 216 / .16); }
  ${P} :where(.sx-mkt__decision:empty) { display:none; }
}
/* the decision */
@media (max-height:880px) {
  ${M} :where(.sx-decision__opt) { gap:1px; flex-direction:column; position:relative; align-items:flex-start; padding-left:16px; }
  ${M} :where(.sx-decision__opt)::before { left:0; top:1px; position:absolute; }
  ${M} :where(.sx-decision) { gap:4px; }
  ${M} :where(.sx-decision > .k-sentence) { max-width:none; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__decision .sx-decision) { gap:0; }
  ${M} :where(.sx-mkt__decision .sx-decision > .k-sentence) {
    max-width:100%; white-space:nowrap; line-height:15px; overflow:hidden; text-overflow:ellipsis; font-size:12px; color:rgb(236 230 216 / .72);
    margin:0 0 1px;
  }
  ${M} :where(.sx-mkt__decision .sx-decision__opt) { min-width:0; max-width:100%; align-items:baseline; gap:10px; flex-direction:row; padding:2px 0 2px 12px; }
}
${D} :where(.sx-decision__opt) {
  cursor:pointer; background:linear-gradient(180deg, rgb(18 33 46 / .90), rgb(11 21 31 / .95)); border:1px solid rgb(154 198 218 / .30);
  padding:9px 12px; display:block; margin:0 0 8px; box-shadow:inset 0 1px 0 rgb(208 238 250 / .12);
}
${D} :where(.sx-decision__opt:is(:hover, :focus-visible)) { border-color:#e6ca8f; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__decision .sx-decision__opt)::before { top:2px; }
  ${M} :where(.sx-mkt__decision .sx-decision__opt .k-row__name) { letter-spacing:.14em; }
  ${M} :where(.sx-mkt__decision .sx-decision__opt .k-row__sub) { min-width:0; }
}
@media (max-width:1100px) and (min-height:641px) and (max-height:800px) {
  ${M} :where(.sx-mkt__decision .sx-decision__opt .k-row__sub) { overflow:visible; text-overflow:clip; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${M} :where(.sx-mkt__decision .sx-decision) { display:grid; column-gap:12px; grid-template-columns:repeat(2, minmax(0, 1fr)); }
  ${M} :where(.sx-mkt__decision .sx-decision > .k-sentence) { grid-column:1 / -1; }
  ${M} :where(.sx-mkt__decision .sx-decision__opt) { align-items:flex-start; gap:1px; flex-direction:column; }
  ${M} :where(.sx-mkt__decision .sx-decision__opt .k-row__sub) { overflow:visible; text-overflow:clip; line-height:13px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:460px) {
  ${D} :where(.sx-mkt__decision .sx-decision__opt) { scroll-margin-bottom:88px; }
}
@media (min-width:651px) and (max-width:720px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__decision .sx-decision) { display:flex; gap:2px; grid-template-columns:none; }
  ${D} :where(.sx-mkt__decision .sx-decision > .k-sentence) { font-size:12px; margin:0 0 2px; line-height:14px; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt) { align-items:flex-start; gap:0; flex-direction:column; width:100%; min-width:0; max-width:100%; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt .k-row__name) { line-height:12px; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt .k-row__sub) { max-width:100%; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt:not(:last-child)) { scroll-margin-bottom:144px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__decision:not(:empty)) { min-width:0; max-height:none; grid-column:1; }
  ${D} :where(.sx-mkt__decision .sx-decision > .k-sentence) { max-width:100%; color:rgb(236 230 216 / .72); white-space:normal; overflow:visible; text-overflow:clip; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt)::before { top:2px; }
  ${D} :where(.sx-mkt__decision .sx-decision__opt .k-row__sub) { min-width:0; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__decision:not(:empty)) { max-height:none; }
}
@media (max-width:600px) {
  ${M} :where(.sx-mkt__stage > .sx-mkt__decision) { grid-column:1 / -1; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage > .sx-mkt__decision) { grid-row:5; }
  ${P} :where(.sx-decision) { gap:2px; align-items:stretch; }
  ${P} :where(.sx-decision > .k-sentence) { font-size:13px; max-width:none; margin:0 0 4px; }
  ${P} :where(.sx-decision__opt) {
    padding:6px 0 6px 16px; display:flex; align-items:flex-start; gap:2px; flex-direction:column; justify-content:center; width:100%;
    position:relative;
  }
  ${P} :where(.sx-decision__opt)::before { position:absolute; left:2px; top:50%; transform:translateY(-50%); }
  ${P} :where(.sx-decision__opt .k-row__name) { white-space:normal; }
  ${P} :where(.sx-decision__opt .k-row__sub) { line-height:1.35; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage > .sx-mkt__decision) { padding:0 0 0 14px; border-top:0; border-left:1px solid rgb(236 230 216 / .16); }
}
}
/* the price history */
${M} :where(.sx-mkt-chain) { line-height:1.4; grid-column:1/-1; gap:6px 14px; flex-wrap:wrap; display:flex; margin-top:12px; padding:0; border:0; }
${M} :where(.sx-mkt-cone-read) { font-size:12px; grid-column:1/-1; }
${M} :where(.sx-mkt-chart) { grid-column:1/-1; }
${M} :where(.sx-mkt-chart-key) {
  grid-column:1/-1; justify-content:space-between; margin:7px 0 0 44px; font-family:var(--dp-face-etch); font-size:12px; text-transform:uppercase;
  letter-spacing:.14em; position:relative; padding-top:10px;
  background:repeating-linear-gradient(90deg, rgb(236 230 216 / .34) 0 1.5px, transparent 1.5px 8px) 0 0 / 100% 5px no-repeat, linear-gradient(rgb(236 230 216 / .55), rgb(236 230 216 / .55)) 0 0 / 100% 2px no-repeat, linear-gradient(rgb(236 230 216 / .27), rgb(236 230 216 / .27)) 0 0 / 100% 7px no-repeat;
  color:rgb(236 230 216 / .7);
}
${M} :where(.sx-mkt-sale) { font-size:12px; grid-column:1/-1; color:rgb(236 230 216 / .75); }
${M} :where(.sx-mkt-chart :is(path,line,circle)) { vector-effect:non-scaling-stroke; }
${M} :where(.sx-mkt-drivers) {
  flex-wrap:wrap; gap:10px clamp(20px, 2.4vw, 44px); margin:22px 0 0; padding:14px 0 0; list-style:none;
  border-top:1px solid var(--dp-rule, rgb(232 226 212 / .10)); display:none;
}
${M} :where(.sx-mkt-drivers__item) { display:flex; flex-direction:column; gap:5px; min-width:0; }
${M} :where(.sx-mkt-drivers__k) {
  font-family:var(--dp-face-etch); font-variation-settings:"wght" 700, "wdth" 70; font-size:12px; letter-spacing:.18em; text-transform:uppercase;
  color:#c2cfdb;
}
${M} :where(.sx-mkt-drivers__v) { white-space:nowrap; color:var(--dp-ink, #e8e2d4); font-family:var(--dp-face-read); font-weight:600; font-size:16px; }
${M} :where(.sx-mkt-drivers__item[data-dir="up"] .sx-mkt-drivers__v) { color:var(--dp-lamp-hot, #ffd98c); }
${M} :where(.sx-mkt-drivers__item[data-dir="down"] .sx-mkt-drivers__v) { color:var(--dp-phos, #dfeeff); }
${M} :where(.sx-mkt-essay) {
  white-space:nowrap; width:1px; height:1px; padding:0; overflow:hidden; clip:rect(0 0 0 0); clip-path:inset(50%); border:0; position:absolute;
}
${M} :where(.sx-mkt-chain__flow) { color:var(--dp-ink-dim, #b7b4a6); }
${M} :where(.sx-mkt-instrument) { position:relative; margin:26px 0 0; padding:0 0 0 44px; min-width:0; grid-column:1; overflow:visible; }
${M} :where(.sx-mkt-instrument__plot) { position:relative; cursor:crosshair; border-bottom:0; overflow:visible; }
${M} :where(.sx-mkt-instrument .sx-mkt-chart) { display:block; width:100%; height:100%; margin:0; overflow:visible; border:0; background:none; }
${M} :where(.sx-mkt-chart .of-chart-area) { fill:rgb(150 210 255 / .06); display:none; }
${M} :where(.sx-mkt-chart .sx-mkt-avg) { opacity:.8; stroke:rgb(236 230 216 / .46); stroke-width:1; }
${M} :where(.sx-mkt-instrument__y) {
  position:absolute; left:-44px; width:38px; text-align:right; font-variant-numeric:tabular-nums; font-family:var(--dp-face-read); font-size:12px;
  color:rgb(236 230 216 / .6);
}
${M} :where(.sx-mkt-instrument__y--max) { top:0; transform:translateY(-50%); }
${M} :where(.sx-mkt-instrument__y--min) { bottom:0; transform:translateY(50%); }
${M} :where(.sx-mkt-instrument__avg) {
  position:absolute; left:8px; transform:translateY(-130%); font-family:var(--dp-face-etch); font-size:12px; letter-spacing:.12em;
  text-transform:uppercase; color:rgb(236 230 216 / .6);
}
${M} :where(.sx-mkt-instrument__tick) {
  position:absolute; flex-direction:row-reverse; align-items:center; gap:7px; color:var(--dp-lamp-hot, #ffd98c); white-space:nowrap;
  font-family:var(--dp-face-etch); text-transform:uppercase;
}
${M} :where(.sx-mkt-instrument__dot) {
  position:absolute; width:8px; height:8px; margin:-4px 0 0 -4px; border-radius:50%; background:rgb(248 244 234);
  box-shadow:0 0 0 3px rgb(7 8 10 / .8);
}
${M} :where(.sx-mkt-instrument__cursor) { position:absolute; inset:0; pointer-events:none; }
${M} :where(.sx-mkt-instrument__cursor)::after {
  content:""; position:absolute; left:var(--cx, 0%); top:var(--cy, 50%); width:30px; height:30px; margin:-15px 0 0 -15px; border-radius:50%;
  background:transparent; box-shadow:0 0 10px rgb(248 244 234 / .25), inset 0 0 8px rgb(248 244 234 / .12); border:2px solid rgb(248 244 234 / .85);
}
${M} :where(.sx-mkt-readouts__item) { margin:0; min-width:0; }
${M} :where(.sx-mkt-readouts dt) {
  display:flex; align-items:center; gap:8px; margin:0; font-family:var(--dp-face-etch); font-variation-settings:"wght" 700, "wdth" 70; font-size:12px;
}
${M} :where(.sx-mkt-readouts__sub) { color:#c2cfdb; letter-spacing:.08em; text-transform:none; font-family:var(--dp-face-read); }
${M} :where(.sx-mkt-readouts__mark) { display:inline-block; width:16px; height:2px; flex:0 0 auto; }
${M} :where(.sx-mkt-readouts__item--demand .sx-mkt-readouts__mark) { display:none; }
${M} :where(.sx-mkt-readouts dd) {
  margin:8px 0 0; font-family:var(--dp-face-read); font-weight:600; font-size:24px; line-height:1; font-variant-numeric:tabular-nums;
  color:var(--dp-phos, #dfeeff);
}
:where(html.sf-reduce-motion) ${M} :where(.sx-mkt-instrument__cursor) { transition:none; }
${M} :where(.sx-mkt-instrument__live) {
  position:absolute; width:1px; height:1px; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); clip-path:inset(50%); white-space:nowrap;
}
${D} :where(.sx-mkt-drivers__v) { font-size:14px; }
${M} :where(:is(.sx-mkt-chart-key, .orr-mkt-subkey, .orr-mkt-spread, .sx-mkt-cone-read, .so-trade-breakdown, [data-ad-board], .orr-mkt-demand-key)) { display:none; }
${M} :where(.sx-mkt-cause) { color:rgb(236 230 216 / .78); font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); }
${M} :where(.sx-market-history:not([open]) > :not(summary)) { display:none; }
${M} :where(.sx-mkt-readouts) {
  grid-template-columns:repeat(4, minmax(0, 1fr)); align-items:flex-end; display:flex; gap:0 clamp(16px, 2vw, 40px); margin:18px 0 0; padding:0;
}
${M} :where(.orr-mkt-subkey) { flex-wrap:wrap; gap:6px 22px; padding:0; margin:10px 0 0 44px; }
${M} :where(.orr-mkt-subkey__bit) {
  white-space:nowrap; font-stretch:112%; text-transform:uppercase; font-weight:650; color:rgb(236 230 216 / .55); font-size:12px;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; letter-spacing:.14em;
}
${M} :where(.sx-mkt-instrument__plot)::before {
  content:""; position:absolute; right:0; top:0; bottom:0; width:9px; pointer-events:none;
  background:repeating-linear-gradient(180deg, rgb(236 230 216 / .4) 0 1.5px, transparent 1.5px 8px) 100% 0 / 5px 100% no-repeat, linear-gradient(rgb(236 230 216 / .6), rgb(236 230 216 / .6)) 100% 0 / 2px 100% no-repeat, linear-gradient(rgb(236 230 216 / .27), rgb(236 230 216 / .27)) 100% 0 / 7px 100% no-repeat;
}
${M} :where(.sx-mkt-chart .sx-mkt-band) { fill:none; stroke:rgb(236 230 216 / .26); stroke-width:6; stroke-linejoin:round; stroke-linecap:round; }
${M} :where(.sx-mkt-chart .sx-mkt-line) { stroke:rgb(248 244 234); stroke-width:2; }
${M} :where(.sx-mkt-chart .sx-mkt-ghost) { fill:none; stroke:rgb(236 230 216 / .8); stroke-width:3; stroke-dasharray:5 3; stroke-linecap:round; }
${M} :where(.sx-mkt-chart .sx-mkt-ghostbead) { fill:rgb(236 230 216 / .85); stroke:none; }
${M} :where(.sx-mkt-chart .sx-mkt-now) { stroke:rgb(236 230 216 / .46); stroke-width:1; }
${M} :where(.sx-mkt-chart .sx-mkt-cone) { fill:rgb(236 230 216 / .12); }
${M} :where(.sx-mkt-chart .sx-mkt-forecast) { stroke:rgb(248 244 234 / .72); stroke-width:1.5; }
${M} :where(:is(.sx-mkt-instrument__tick--buy, .sx-mkt-instrument__tick--sell)) { right:1px; display:block; font-size:0; transform:translateY(-50%); letter-spacing:0; }
${M} :where(.sx-mkt-instrument__tick i) {
  display:block; width:7px; height:7px; background:rgb(248 244 234); box-shadow:0 0 8px 1px rgb(248 244 234 / .5); border-radius:50%;
}
${M} :where(.sx-mkt-instrument__tick--sell i) { background:rgb(236 230 216 / .6); box-shadow:0 0 6px 1px rgb(236 230 216 / .3); }
${M} :where(.sx-mkt-instrument__cursor i) { position:absolute; top:0; bottom:0; left:var(--cx, 0%); width:1.5px; background:rgb(236 230 216 / .55); margin-left:-.75px; }
${M} :where(.sx-mkt-instrument__cursor i)::after {
  content:""; position:absolute; top:var(--cy, 50%); left:50%; width:34px; height:1.5px; margin:-.75px 0 0 -17px; background:rgb(236 230 216 / .55);
}
${M} :where(.sx-mkt-readouts__item:is(.sx-mkt-readouts__item--buy, .sx-mkt-readouts__item--sell, .sx-mkt-readouts__item--avg, .sx-mkt-readouts__item--margin)) {
  position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0);
}
${M} :where(.sx-mkt-readouts__item--demand dt) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650;
}
${M} :where(.sx-mkt-readouts__item--demand dd) { margin:6px 0 0; }
${M} :where(.sx-mkt-chart-key [data-history-key]) { color:rgb(236 230 216 / .7); }
${M} :where(.sx-mkt-chain__dock) { color:rgb(236 230 216 / .72); }
${D} :where(.orr-mkt-demand-key) { align-items:center; gap:10px; margin-left:24px; }
@media (max-width: 1280px) {
  ${M} :where(.sx-mkt-readouts) { grid-template-columns:repeat(2, minmax(0, 1fr)); }
}
@media (forced-colors: active) {
  ${M} :where(.sx-mkt-readouts__mark) { background:CanvasText; }
}
${M} :where(.sx-mkt-readouts__item--buy .sx-mkt-readouts__mark, .sx-mkt-readouts__item--sell .sx-mkt-readouts__mark) { background:var(--dp-lamp, #f2b950); }
${M} :where(.sx-mkt-readouts__item--avg .sx-mkt-readouts__mark) {
  height:1px; background:repeating-linear-gradient(90deg, var(--dp-phos-dim, #9fb4c8) 0 3px, transparent 3px 7px);
}
@media (pointer:coarse) {
  ${M} :where(.sx-mkt__quote > .sx-market-history) { grid-row:6; }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt-instrument__plot) { height:80px; }
  ${M} :where(.sx-mkt-chart-key) { margin-top:4px; margin-left:12px; flex-wrap:wrap; gap:2px 10px; max-width:100%; letter-spacing:.06em; }
  ${M} :where(.sx-mkt-chart-key > span) { white-space:nowrap; flex:none; }
  ${M} :where(.orr-mkt-subkey) { margin-left:20px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-instrument__plot) { height:56px; }
}
${D} :where(.sx-mkt-instrument__plot) {
  height:clamp(84px, 10.5vh, 142px); border:1px solid rgb(154 198 218 / .26); border-radius:2px;
  background:repeating-linear-gradient(0deg, rgb(158 220 233 / .028) 0 1px, transparent 1px 18px), repeating-linear-gradient(90deg, rgb(158 220 233 / .028) 0 1px, transparent 1px 36px), linear-gradient(180deg, rgb(6 14 22 / .92), rgb(10 21 31 / .96));
  box-shadow:inset 0 1px 5px rgb(0 0 0 / .68); padding:6px 10px;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.orr-mkt-subkey) { grid-template-columns:repeat(2, max-content); gap:3px 20px; margin:4px 0 0 2px; }
  ${M} :where(.orr-mkt-subkey__bit) { letter-spacing:.08em; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${M} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty)) .sx-mkt-instrument__plot) { height:48px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-mkt-instrument__avg) { line-height:14px; transform:translateY(calc(-100% - 3px)); }
  ${D} :where(.sx-mkt-instrument__avg--upper) { transform:translateY(3px); }
}
@media (min-width:651px) and (max-width:760px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-mkt-subkey__bit) { line-height:14px; white-space:normal; }
  ${D} :where(.orr-mkt-subkey__bit b) { white-space:nowrap; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-mkt-subkey) { gap:3px 20px; margin:4px 0 0 2px; }
}
@media (min-width:651px) and (max-width:760px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-mkt-subkey) { row-gap:2px; grid-template-columns:minmax(0, 1fr); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-instrument) { padding:6px 0 0; display:block; }
  ${P} :where(.sx-mkt-instrument__plot) { height:96px; width:auto; margin:0 44px 0 40px; }
}
@media (min-height:881px) {
  ${M} :where(.sx-mkt-instrument__plot) { height:clamp(96px, calc(100vh - 790px), 300px); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-chart-key) { margin:0; flex-wrap:wrap; gap:2px 12px; }
  ${P} :where(.orr-mkt-subkey) { grid-template-columns:repeat(2, minmax(0, 1fr)); gap:4px 12px; margin:0; }
  ${P} :where(.orr-mkt-subkey__bit) { letter-spacing:.06em; white-space:normal; overflow-wrap:anywhere; }
}
/* the figures */
${M} :where(.sx-mkt-stats) { margin:4px 0 0; grid-column:1/-1; display:grid; gap:0; grid-template-columns:repeat(4,minmax(0,1fr)); max-width:none; }
${M} :where(.sx-mkt-stats .sx-stat) { display:flex; align-items:flex-start; gap:4px; min-height:0; padding:9px 12px; flex-direction:column; }
${M} :where(.sx-mkt-stats .sx-stat:first-child) { padding-left:0; border:0; }
${M} :where(.sx-stat__k) { font-size:12px; color:var(--so-muted); }
${M} :where(.sx-stat__k .k-row__sub) { display:none; }
/* the decision */
${D} :where(.sx-decision__opt .k-row__sub) {
  font-size:13px; color:rgb(236 230 216 / .78); line-height:1.35; display:block; margin:2px 0 0; overflow:visible; text-overflow:clip;
}
/* the figures */
${M} :where(.sx-stat__v) { font-size:15px; }
@media (max-width:580px) {
  ${M} :where(.sx-mkt-stats) { grid-template-columns:repeat(2,minmax(0,1fr)); row-gap:8px; }
}
/* the quantity dial */
${M} :where(.sx-qty__k) { flex-basis:100%; }
${M} :where(.sx-qty) { min-width:0; flex-wrap:wrap; }
${M} :where(.sx-trade > .sx-qty) {
  margin:0; grid-template-columns:auto auto; grid-template-rows:auto auto; align-items:center; gap:6px 14px; grid-area:dial; position:relative;
  width:212px; height:236px; background:none; border:0; border-image:none; display:block; padding:0;
}
${M} :where(.sx-trade > .sx-qty .sx-qty__k) { grid-column:1 / -1; }
${M} :where(.sx-trade .sx-qty__in) { min-width:0; touch-action:none; font-weight:600; }
${M} :where(.sx-mkt__console.is-scrubbing .sx-qty__in) { outline:0; user-select:none; }
${M} :where(.sx-trade .sx-qty__words) { flex-wrap:nowrap; }
${D} :where(.sx-qty .orr-qdial) { display:none; }
${D} :where(.sx-qty__words) { display:contents; }
${D} :where(.sx-qty__words > li:nth-child(1) > button) { order:1; }
${D} :where(.sx-qty__words > li:nth-child(2) > button) { order:3; }
${D} :where(.sx-qty__words > li:nth-child(3) > button) { order:4; }
${M} :where(.sx-qty .orr-qdial) { overflow:visible; cursor:grab; touch-action:none; position:absolute; top:0; left:6px; width:200px; height:200px; }
${M} :where(.sx-qty.is-turning .orr-qdial) { cursor:grabbing; }
${M} :where(.orr-qdial path) { fill:none; }
${M} :where(.orr-qdial__band) { stroke:rgb(236 230 216 / .28); stroke-width:6; }
${M} :where(.orr-qdial__track) { stroke:rgb(236 230 216 / .6); stroke-width:1.5; }
${M} :where(.orr-qdial__ticks-min) { stroke:rgb(236 230 216 / .4); stroke-width:1.1; }
${M} :where(.orr-qdial__ticks-maj) { stroke:rgb(236 230 216 / .65); stroke-width:1.5; }
${M} :where(.orr-qdial__fillbloom) { stroke:rgb(248 244 234 / .22); stroke-width:7.5; transition:stroke-dasharray .1s var(--dp-ease-out, ease-out); }
${M} :where(.orr-qdial__fill) { stroke:rgb(248 244 234); stroke-width:2.4; transition:stroke-dasharray .1s var(--dp-ease-out, ease-out); }
${M} :where(.orr-qdial__hand) { transform-box:view-box; transform-origin:75px 75px; transition:transform .1s var(--dp-ease-out, ease-out); }
${M} :where(.orr-qdial__needle) { stroke:rgb(248 244 234); stroke-width:1.5; }
${M} :where(.orr-qdial circle.orr-qdial__bead) { fill:rgb(248 244 234); }
${M} :where(.sx-qty:is(:focus-within, :hover, .is-turning) :is(.orr-qdial__needle)) { stroke:rgb(250 247 238); }
${M} :where(.sx-qty:is(:focus-within, :hover, .is-turning) circle.orr-qdial__bead) { fill:rgb(250 247 238); }
${M} :where(.sx-qty:is(:focus-within, :hover, .is-turning) .orr-qdial__fill) { stroke:rgb(250 247 238); }
${M} :where(.sx-qty:is(:focus-within, :hover, .is-turning) .orr-qdial__fillbloom) { stroke:rgb(248 244 234 / .3); }
${M} :where(.sx-qty.is-turning :is(.orr-qdial__fill, .orr-qdial__fillbloom, .orr-qdial__hand)) { transition:none; }
${M} :where(.orr-qdial__end) {
  font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; letter-spacing:.08em; fill:rgb(236 230 216 / .55); font-size:12px;
}
${M} :where(.sx-qty .sx-qty__k) {
  pointer-events:none; left:6px; top:60px; font-stretch:112%; position:absolute; text-align:center; width:200px; padding:0; background:none;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px;
}
${M} :where(.sx-qty .sx-qty__in) {
  cursor:ew-resize; font-stretch:100%; caret-color:var(--dp-hand, #f2b950); left:46px; top:76px; text-align:center; margin:0;
  font-family:var(--dp-face-display, "Archivo"); color:rgb(248 244 234); padding:0; position:absolute; font-variation-settings:"wdth" 100, "wght" 560;
  font-size:44px; width:120px; height:54px; line-height:54px;
}
${M} :where(.sx-qty .sx-qty__in:focus) { color:rgb(255 244 222); }
${M} :where(.sx-qty .sx-qty__words) { left:0; right:0; top:208px; position:absolute; gap:0; justify-content:space-between; }
${M} :where(.sx-qty .sx-qty__words li) { margin:0; }
${M} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max)) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; height:auto;
  min-height:0; padding:3px 2px; font-size:12px;
}
${M} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max))::after { display:none; }
${M} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max))::before { display:none; }
${M} :where(.sx-qty .sx-qty__b[data-q="-1"])::before { display:inline; margin-right:6px; position:static; width:auto; height:auto; background:none; content:"‹"; }
${M} :where(.sx-qty .sx-qty__b[data-q="1"])::after {
  position:static; height:auto; width:auto; background:none; transform:none; display:inline; margin-left:6px; content:"›"; animation-name:none;
}
${M} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max):is(:hover, :focus-visible)) { outline:none; }
${M} :where(.orr-mkt-holdarc) { align-items:center; gap:10px; display:flex; margin-top:8px; }
${M} :where(.orr-mkt-holdarc__t) {
  font-stretch:112%; text-transform:uppercase; font-weight:650; font-size:12px; color:rgb(236 230 216 / .6);
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; letter-spacing:.14em;
}
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty__words > li:nth-child(1) > .sx-qty__b) { order:2; }
  ${D} :where(.sx-qty__words > li:nth-child(2) > .sx-qty__b) { order:4; }
  ${D} :where(.sx-qty)::after { content:""; order:1; flex:0 0 100%; height:0; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade > .sx-qty) { grid-row:1; grid-column:1; align-self:end; }
}
@media (max-height:880px) {
  ${M} :where(.sx-trade > .sx-qty) { width:210px; height:204px; }
  ${M} :where(.sx-qty .orr-qdial) { left:20px; width:170px; height:170px; filter:drop-shadow(0 0 6px rgb(7 8 10 / .9)); }
  ${M} :where(.sx-qty .sx-qty__k) { left:20px; top:50px; width:170px; }
  ${M} :where(.sx-qty .sx-qty__in) { left:55px; top:64px; font-size:36px; width:100px; height:44px; line-height:44px; }
  ${M} :where(.sx-qty .sx-qty__words) { left:4px; right:4px; top:176px; }
  ${M} :where(.orr-mkt-holdarc) { grid-column:1 / -1; margin-top:0; justify-content:center; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.so-trade-total > .orr-mkt-holdarc) { grid-column:3; grid-row:1 / -1; align-self:end; justify-self:end; font-size:15px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.sx-trade > .sx-qty) { justify-self:start; }
  ${D} :where(.orr-mkt-holdarc) { justify-content:flex-start; margin-top:2px; }
  ${D} :where(.orr-mkt-holdarc__t) { white-space:nowrap; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__k) { display:none; }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-trade > .sx-qty) { max-width:100%; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-trade > .sx-qty) { height:106px; width:146px; }
}
${D} :where(.sx-qty) { gap:6px; min-height:0; display:flex; width:276px; height:auto; }
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty) { row-gap:4px; width:auto; max-width:276px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-qty) { width:100%; max-width:100%; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-qty .orr-qdial) { width:96px; height:96px; left:25px; }
  ${M} :where(.orr-qdial__end) { font-size:18.75px; }
  ${M} :where(.sx-qty .sx-qty__in) { top:31px; font-size:24px; width:56px; height:26px; line-height:26px; left:38px; }
}
${D} :where(.sx-qty__in) { order:2; color:#fff1cf; font-size:20px; width:68px; height:36px; position:static; line-height:36px; }
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty > .sx-qty__in) { order:3; flex:0 0 68px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-qty .sx-qty__k) { top:58px; width:96px; overflow-wrap:anywhere; line-height:1.15; white-space:normal; left:25px; }
  ${M} :where(.sx-qty .sx-qty__words) { left:0; right:0; top:89px; gap:0 4px; }
  ${M} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max)) { padding:1px 0; line-height:1.2; }
}
${D} :where(:is(.sx-qty__b, .sx-qty__max)) {
  cursor:pointer; align-items:center; justify-content:center; display:inline-flex; font-weight:600; padding:0 11px; font-size:13px; min-height:36px;
  height:36px; width:auto;
}
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty__words > li:nth-child(3) > .sx-qty__max) { order:0; padding:0 10px; font-size:12px; min-height:24px; height:24px; flex:none; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.orr-mkt-holdarc) { display:none; }
  ${M} :where(.sx-qty .sx-qty__b[data-q])::after { content:none; }
  ${M} :where(.sx-qty .sx-qty__b[data-q])::before { content:none; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty .sx-qty__in) { top:24px; }
  ${D} :where(.sx-qty .sx-qty__k) { top:53px; line-height:13px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__in) { top:19px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-qty .sx-qty__in) { top:18px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-qty) { width:100%; max-width:100%; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade > .sx-qty) {
    display:grid; gap:4px; grid-template-columns:repeat(2, minmax(0, 1fr)); width:100%; grid-template-areas:"label label" "value max" "fewer more";
    max-width:100%;
  }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-trade > .sx-qty) { gap:2px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty .sx-qty__in) { width:100%; height:40px; line-height:40px; grid-area:value; left:38px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.sx-qty .sx-qty__in) { left:19px; top:47px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__in) { left:14px; top:28px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-qty__in) { font-size:18px; min-height:28px; height:28px; line-height:28px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty__words > li:nth-child(1) > button) { grid-area:fewer; }
  ${D} :where(.sx-qty__words > li:nth-child(2) > button) { grid-area:more; }
  ${D} :where(.sx-qty__words > li:nth-child(3) > button) { grid-area:max; }
  ${D} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max)) { padding:0 4px; font-size:12px; min-height:40px; height:40px; width:100%; line-height:1.2; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(:is(.sx-qty__b, .sx-qty__max)) { padding:0 6px; font-size:12px; min-height:28px; height:28px; }
}
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty__words > li:not(:nth-child(3)) > .sx-qty__b) { padding:0 8px; flex:1 1 0; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max))::after { content:none; display:none; }
  ${D} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max))::before { content:none; display:none; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty) { display:block; width:80px; height:110px; max-width:80px; overflow:visible; }
  ${D} :where(.sx-qty__words button) { padding:2px; font-size:12px; min-height:24px; line-height:16px; height:auto; width:100%; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty .orr-qdial) { width:96px; height:96px; left:25px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .orr-qdial) { left:31px; width:84px; height:84px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-qty .orr-qdial) { left:33px; width:80px; height:80px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.sx-qty .orr-qdial) { left:0; width:108px; height:108px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .orr-qdial) { width:88px; height:88px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-qdial__end) { font-size:18.75px; }
  ${D} :where(.sx-qty .sx-qty__words) { left:0; right:0; top:89px; gap:0 4px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-qty__words) { gap:6px; flex-wrap:wrap; justify-content:flex-start; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__words) { top:76px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-qty .sx-qty__words) { top:78px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.sx-qty .sx-qty__words) { left:0; right:auto; width:216px; top:113px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__words) { top:88px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-qty__words) { gap:6px; flex-wrap:wrap; justify-content:flex-start; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-mkt-holdarc) { display:none; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-qty .orr-qdial) { left:31px; width:84px; height:84px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty .orr-qdial) { display:block; left:0; width:80px; height:80px; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-qty .sx-qty__in) { top:19px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty__in) { font-size:18px; width:40px; height:26px; position:absolute; line-height:26px; left:20px; top:18px; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-qty .sx-qty__words) { top:72px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty__words) { display:flex; gap:2px; flex-wrap:wrap; align-content:start; top:82px; width:80px; }
  ${D} :where(.sx-trade > .sx-qty) { align-self:start; }
}
@media (min-height:881px) {
  ${M} :where(.sx-trade > .sx-qty) { align-self:center; }
}
@media (max-width:580px) {
  ${M} :where(.sx-qty__k) { flex-basis:auto; }
}
${D} :where(.sx-qty__k) { flex:0 0 100%; margin:0 0 4px; position:static; text-align:left; width:auto; }
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-qty > .sx-qty__k) { order:0; margin:0; flex:1 1 auto; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-trade > .sx-qty) { width:128px; height:154px; }
  ${P} :where(.sx-qty .orr-qdial) { left:8px; width:112px; height:112px; }
  ${P} :where(.orr-qdial__end) { font-size:16.1px; transform:translateY(7px); }
  ${P} :where(.sx-qty .sx-qty__k) { left:8px; width:112px; top:62px; }
  ${P} :where(.sx-qty .sx-qty__in) { font-size:28px !important; width:60px; height:44px; left:34px; top:14px; line-height:44px; }
  ${P} :where(.sx-qty .sx-qty__words) { top:110px; left:0; right:0; }
  ${P} :where(.sx-qty :is(.sx-qty__b, .sx-qty__max)) { padding:0; min-width:44px; display:inline-flex; align-items:center; justify-content:center; text-align:center; }
  ${P} :where(.sx-qty .sx-qty__b) { font-size:0; }
  ${P} :where(.sx-qty .sx-qty__b[data-q="-1"])::before { font-size:18px; line-height:1; content:"−"; }
  ${P} :where(.sx-qty .sx-qty__b[data-q="1"])::after { font-size:18px; line-height:1; content:"+"; }
  ${P} :where(.orr-mkt-holdarc) { display:none; }
}
/* the ticket: total and verbs */
${M} :where(.sx-trade__rows) { grid-column:1/-1; display:grid; gap:0 16px; grid-template-columns:repeat(2,minmax(0,1fr)); max-width:none; }
${M} :where(.sx-trade__rows .k-row) { gap:8px; padding:5px 0; min-height:26px; font-size:12px; }
${M} :where(.sx-trade__rows .k-row__num) { font-size:12px; }
${M} :where(.so-trade-total) {
  color:var(--so-muted); font-size:12px; justify-content:space-between; grid-area:total; flex-direction:column; gap:6px; background:none; border:0;
  border-image:none; padding:0; display:flex;
}
${M} :where(.so-trade-total strong) { font:500 23px/1.2 var(--so-display); }
${M} :where(.so-trade-breakdown) { position:relative; grid-area:breakdown; border:0; background:none; border-image:none; padding:0; }
${M} :where(.so-trade-breakdown summary) { padding:8px 0; }
${M} :where(.so-trade-breakdown summary span) { float:right; font-size:12px; }
${M} :where(.so-trade-breakdown .sx-trade__rows .k-row) { justify-content:space-between; }
:where(.sf-high-contrast) ${M} :where(:is(.sx-mkt__analysis, .sx-mkt__console)) { background-color:#061018; }
/* the panels */
${M} :where(.sx-mkt__console) {
  gap:16px; grid-template-columns:minmax(0,1fr); display:block; margin:0; flex:0 0 auto; padding:0; background:none; border:0; border-image:none;
  grid-column:1; grid-row:2;
}
${D} :where(.sx-mkt__console) { padding-top:10px; border-top:1px solid rgb(158 220 233 / .26); }
@media (min-width:1800px) {
  ${M} :where(.sx-mkt__console) { grid-template-columns:minmax(0,1.7fr) minmax(0,1fr); }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__console) { grid-column:2; grid-row:1 / span 2; align-self:start; }
}
@media (max-width:900px) {
  ${M} :where(.sx-mkt__console) { grid-template-columns:1fr; }
}
/* the ticket: total and verbs */
${M} :where(.sx-mkt__console > * + *) { margin-top:calc(16px * var(--k-s)); }
${M} :where(.sx-trade > .so-trade-total) { margin:0; align-items:flex-start; }
${M} :where(.sx-trade > .so-trade-total strong) { font-weight:600; }
${M} :where(.sx-trade > .sx-trade__note) { align-self:end; }
${M} :where(.sx-trade > .so-trade-breakdown) { margin:0; }
${D} :where(.sx-trade__words > li > .sx-trade__go:not(:disabled):is(:hover, :focus-visible)) { outline:none; }
${M} :where(.sx-trade__go[data-go])::before {
  z-index:-1; transition:background-color 140ms linear; border-radius:2px; position:absolute; inset:0; width:auto; height:auto; margin:0;
  background:var(--dp-fin-lamp-face); box-shadow:var(--dp-fin-lamp);
}
${M} :where(.sx-trade__go[data-go]:disabled) { opacity:1; }
${M} :where(.sx-trade__go[data-go]:disabled)::before { background:rgb(18 20 24 / .88); box-shadow:var(--dp-fin-well); }
${M} :where(.sx-trade__go[data-go]:not(:disabled):is(:hover, :focus-visible))::before { background:var(--dp-fin-lamp-face-hot); box-shadow:var(--dp-fin-lamp-hot); }
${M} :where(.sx-trade__go[data-go]:not(:disabled):active)::before { box-shadow:var(--dp-fin-lamp-down); }
${M} :where(.sx-trade__go[data-go]:disabled)::after { animation:none; inset:1px; background:none; background-size:auto; }
${M} :where(.sx-trade)::before { display:none; }
${M} :where(.sx-trade)::after { display:none; }
${M} :where(.sx-trade__prices) { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; margin:0 0 10px; }
${M} :where(.sx-trade__prices .sx-mkt-brief__cell) { padding:12px 13px; }
${M} :where(.sx-trade__prices .sx-mkt-brief__cell dd) { font-size:14px; }
${M} :where([data-trade-total] .orr-mkt-totalsuf) { color:rgb(236 230 216 / .7); }
${M} :where(.sx-trade__note) {
  overflow-wrap:anywhere; grid-area:note; min-width:0; max-width:240px; font-size:12.5px; color:rgb(236 230 216 / .8); white-space:normal; margin:0;
}
${M} :where(.so-trade-breakdown > summary)::-webkit-details-marker { display:none; }
${M} :where(.so-trade-breakdown > summary)::before { content:"› "; }
${M} :where(.so-trade-breakdown > summary span) { display:none; }
${M} :where(.sx-trade__words li) { margin:0; }
${M} :where(.sx-trade__words li:has([data-go])) { order:-1; }
/* the quantity dial */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-qty .sx-qty__words li:has(.sx-qty__max)) { order:1; }
  ${P} :where(.sx-qty .sx-qty__words li:has([data-q="1"])) { order:2; }
}
/* the ticket: total and verbs */
${M} :where(.sx-trade__go:not([data-go]))::before { all:unset; color:inherit; display:none; }
${M} :where(.sx-trade__go:not([data-go]))::after { all:unset; color:inherit; display:inline; content:" ›"; }
${D} :where(.sx-trade__words > li > .sx-trade__go:not([data-go]))::after { content:none; display:none; }
${M} :where(.sx-trade__go:not([data-go]):is(:hover, :focus-visible)) { outline:none; }
${M} :where(.so-trade-breakdown[open] .sx-trade__rows > li > .k-row__num) { font-size:13px; white-space:normal; flex:1 1 auto; min-width:0; overflow-wrap:normal; }
${M} :where(.sx-trade__prices dt) { color:rgb(242 240 234 / .64); }
${M} :where(.sx-trade__prices dd) { color:var(--dp-flat-ink); }
${M} :where(.sx-trade__prices > .is-live dt) { color:#ffd98c; }
${M} :where(.sx-trade__prices > .is-live dd) { color:#fff1d6; }
@media (pointer:coarse) {
  ${M} :where(.sx-trade .sx-trade__prices) { display:none; }
  ${M} :where(.sx-trade .sx-trade__words button) { min-width:44px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt__stage > .sx-mkt__console) { margin:auto 0 0; order:3; overflow:visible; }
}
/* the panels */
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__console) { scrollbar-width:none; min-height:0; max-height:100%; overflow-x:hidden; overflow-y:auto; grid-row:1; width:146px; }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-mkt__console) { grid-column:1; grid-row:3; width:auto; max-height:none; overflow:visible; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-mkt__console) { width:auto; min-width:0; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt__console) { min-width:0; max-width:100%; overflow-x:hidden; overflow-y:auto; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-mkt__console) { scrollbar-width:thin; overscroll-behavior:contain; scroll-padding-block:8px; padding:4px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__console) { min-height:0; overflow:visible; }
}
/* the ticket: total and verbs */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.so-trade-total > strong *) { font:inherit; }
  ${D} :where(.sx-trade__prices > *) { min-height:58px; }
  ${D} :where(.sx-trade__words .k-word) { font:400 clamp(22px, calc(1.9 * var(--rvw, 1vw)), 32px)/1 var(--dp-face-stencil); width:100%; }
  ${D} :where(.sx-trade__words) { gap:18px; background:none; border:0; }
}
${M} :where(.sx-trade__words) { align-self:end; min-width:0; flex:0 0 auto; flex-wrap:nowrap; grid-area:verb; justify-content:flex-start; margin:4px 0 0; gap:26px; }
@media (max-height:880px) {
  ${M} :where(.so-trade-total > .sx-trade__prices) { grid-column:1 / -1; width:100%; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.so-trade-total > .sx-trade__prices) { grid-column:1; grid-row:1 / -1; align-self:end; gap:0; grid-template-columns:auto auto; }
}
@media (max-height:880px) {
  ${M} :where(.so-trade-total > span) { grid-column:1 / -1; text-align:center; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.so-trade-total > span) { grid-column:2; grid-row:1; }
}
@media (max-height:880px) {
  ${M} :where(.so-trade-total > strong) { grid-column:1; white-space:nowrap; }
  ${M} :where(.sx-trade__words) { margin-top:0; justify-content:center; }
  ${M} :where(.sx-trade__note) { text-align:center; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.so-trade-total > span) { text-align:left; white-space:nowrap; }
}
@media (max-width:1200px) {
  ${M} :where(.sx-trade__rows) { grid-template-columns:1fr; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty)) .sx-mkt__console) { grid-row:1 / -1; }
  ${M} :where(.so-trade-total > span) { display:none; }
  ${M} :where(.sx-trade__note:not([hidden])) { text-align:left; width:138px; display:block; line-height:1.3; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-trade__note) { line-height:14px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.so-trade-breakdown) { justify-self:stretch; text-align:center; }
  ${M} :where(.so-trade-breakdown[open]) { text-align:left; }
  ${M} :where(.so-trade-breakdown .sx-trade__rows) { overflow-wrap:anywhere; margin:4px 0 0; font-size:12px; line-height:1.2; white-space:normal; }
}
${M} :where(.so-trade-breakdown[open] .sx-trade__rows) {
  z-index:7; bottom:100%; margin:6px 0 4px; padding:4px 0; display:block; position:static; width:auto; max-height:none; overflow:visible;
  background:none; border:0; border-top:1px solid rgb(236 230 216 / .12); border-radius:0; text-align:left;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-trade__words) { gap:2px 8px; width:146px; }
}
${D} :where(.sx-trade__words) { margin:8px 0 0; gap:10px; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade > .sx-trade__words) { grid-row:3; grid-column:1 / -1; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); width:100%; }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-trade__words) { width:auto; max-width:100%; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-total) { align-content:center; height:17px; line-height:16px; }
}
@media (max-width:900px) {
  ${M} :where(.sx-trade__rows) { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(:is(.sx-trade__go, .so-trade-breakdown > summary)) { scroll-margin-block:8px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__console) { width:100%; max-width:100%; min-width:0; max-height:none; overflow:visible; grid-column:1; grid-row:1; }
  ${D} :where(.so-trade-total) { height:17px; min-height:17px; line-height:16px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.so-trade-total) { height:15px; line-height:14px; min-height:15px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-trade-breakdown) { word-break:normal; overflow-wrap:normal; hyphens:none; justify-self:stretch; text-align:center; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage > .sx-mkt__console) { max-width:100%; width:100%; overflow-y:visible; min-width:0; }
  ${D} :where(.so-trade-breakdown) { min-width:0; max-width:100%; justify-self:start; text-align:left; }
  ${D} :where(.so-trade-total) { min-width:0; max-width:100%; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-trade-total > span) { display:none; }
  ${D} :where(.sx-trade__note:not([hidden])) { text-align:left; width:138px; display:block; line-height:1.3; }
  ${D} :where(.so-trade-breakdown[open]) { text-align:left; }
  ${D} :where(.so-trade-breakdown .sx-trade__rows) { margin:4px 0 0; font-size:12px; line-height:1.2; white-space:normal; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.so-trade-total) { align-content:center; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__console) { max-height:none; grid-column:1; grid-row:1; }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty)) .sx-mkt__console) { overflow:visible; grid-row:3; }
}
@media (max-width:600px) {
  ${M} :where(.sx-mkt__stage > .sx-mkt__console) { min-width:0; grid-column:2; grid-row:1; }
}
/* the decision */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage > :is(.sx-mkt__console, .sx-mkt__decision)) {
    margin:0; position:relative; inset:auto; width:100%; max-width:100%; min-width:0; height:auto; max-height:none; grid-column:1 / -1;
  }
}
/* the ticket: total and verbs */
@media (max-width:580px) {
  ${M} :where(.sx-trade__rows) { grid-template-columns:1fr; }
  ${M} :where(.sx-trade__words>li) { flex:1; }
}
/* the register: families and search */
${M} :where(.sx-mkt-browser__filters li) {
  position:relative; flex:none; padding-bottom:16px;
  background:repeating-linear-gradient(90deg, rgb(236 230 216 / .34) 0 1.5px, transparent 1.5px 8px) 0 100% / 100% 5px no-repeat, linear-gradient(rgb(236 230 216 / .55), rgb(236 230 216 / .55)) 0 100% / 100% 2px no-repeat, linear-gradient(rgb(236 230 216 / .27), rgb(236 230 216 / .27)) 0 100% / 100% 7px no-repeat;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-browser__filters li) { display:flex; justify-content:flex-start; background:none; padding:0; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-mkt-browser__filters > *) { flex:0 0 auto; }
}
/* the quantity dial */
${D} :where(.sx-qty__words > li) { display:contents; }
/* the ticket: total and verbs */
${D} :where(.sx-trade__words > li) { display:block; }
${M} :where(.so-trade-breakdown[open] .sx-trade__rows > li) {
  align-items:baseline; row-gap:0; column-gap:12px; padding:4px 0; border-bottom:1px solid rgb(236 230 216 / .07); flex-wrap:wrap; margin:0;
}
/* the register: families and search */
${D} :where(.sx-mkt-browser__filters > li) { padding:0; margin:0; background:none; }
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-browser__filters li) { margin:0; padding:0; }
}
/* the ticket: total and verbs */
${M} :where(.so-trade-breakdown[open] .sx-trade__rows > li:last-child) { border-bottom:0; }
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade__words > li) { flex:1 1 0; min-width:0; }
}
/* the quantity dial */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty__words > li) { display:block; flex:1 1 34px; min-width:0; }
}
/* the ticket: total and verbs */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-trade__words > li) { flex:1 1 46px; min-width:0; }
}
@media (max-width:580px) {
  ${M} :where(.sx-trade__words button) { width:100%; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage > .sx-mkt__console) { grid-row:4; }
  ${P} :where(.sx-trade__note) { font-size:12px; text-align:left; line-height:1.35; }
  ${P} :where(.sx-trade__words) { margin:2px 0 0; gap:16px; justify-content:flex-start; width:auto; }
  ${P} :where(.so-trade-breakdown) { justify-self:stretch; text-align:left; }
  ${P} :where(.so-trade-breakdown .sx-trade__rows) { margin:4px 0 0; font-size:12px; }
}
/* routes and offers */
${M} :where(.so-route-disclosure summary) { padding:8px 0; }
${M} :where(.sx-route-row__body) { display:flex; flex-direction:column; min-width:0; }
${D} :where(.sx-adboard *) { font-size:13px; color:rgb(236 230 216 / .88); font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); }
${M} :where(.so-route-disclosure:has(> .sx-mkt__pulse)) { display:none; }
${M} :where(.so-route-disclosure) { border-top:0; border-bottom:0; padding-top:0; margin-top:22px; }
${M} :where(.so-route-disclosure > summary)::-webkit-details-marker { display:none; }
${M} :where(.so-route-disclosure > summary)::before { content:"› "; }
/* the ticket: total and verbs */
${M} :where(.so-trade-breakdown[open] > summary, .so-route-disclosure[open] > summary)::before { content:"‹ "; }
/* routes and offers */
${D} :where(.so-route-disclosure) {
  margin-top:6px; border:1px solid rgb(154 198 218 / .24); padding:6px 10px; border-radius:2px;
  background:linear-gradient(180deg, rgb(14 28 40 / .88), rgb(9 18 27 / .94)); box-shadow:inset 0 1px 0 rgb(208 238 250 / .08);
}
@media (min-width:651px) and (max-width:760px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-route-disclosure > summary) { line-height:14px; white-space:normal; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__analysis > :is(.so-route-disclosure, .sx-adboard)) {
    margin:0; position:relative; inset:auto; width:100%; max-width:100%; min-width:0; height:auto; max-height:none; grid-column:1 / -1;
  }
}
/* small parts */
${M} :where(#sx-market-driver-summary) { font-size:12px; grid-column:1/-1; grid-row:4; }
${M} :where(.sx-kv > span) { color:var(--k-bone-62); }
/* the ticket: total and verbs */
${M} :where(.sx-trade > .so-trade-breakdown summary span) { color:#c2cfdb; }
${M} :where(.so-trade-total > span) {
  text-transform:uppercase; font-stretch:112%; font-size:12px; color:rgb(236 230 216 / .65); font-weight:650;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; letter-spacing:.22em;
}
${M} :where(.so-trade-breakdown[open] .sx-trade__rows > li > span) { color:rgb(236 230 216 / .72); flex:none; white-space:nowrap; overflow-wrap:normal; font-size:12px; }
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.so-trade-total > span) { letter-spacing:.18em; display:block; }
}
/* small parts */
${M} :where(.sx-mkt__quote > *) { grid-column:1 / -1; margin:0; }
/* the register: families and search */
${M} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { grid-column:1; }
/* the reading: portrait, name, price */
${M} :where(.sx-mkt__hero) { display:block; grid-column:2; text-align:right; padding:0 0 0 24px; align-self:center; }
${M} :where(.sx-mkt__quote > .sx-mkt-title) { line-height:1; grid-column:1; margin-top:6px; font-size:clamp(30px, 2.4vw, 44px); }
/* the register: families and search */
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title, .sx-mkt-cause)) { grid-column:1 / -1; }
}
/* the reading: portrait, name, price */
${M} :where(.sx-mkt__quote > .sx-mkt-tracked) {
  margin-top:16px; border:0; padding:4px 0 4px 12px; background:linear-gradient(90deg, var(--dp-lamp, #f2b950) 2px, transparent 0); order:20;
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt-title) { font:400 clamp(32px, calc(3.3 * var(--rvw, 1vw)), 56px)/.92 var(--dp-face-stencil); text-transform:uppercase; }
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__hero) { padding-left:12px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__hero) { padding-left:8px; }
  ${M} :where(.sx-mkt__quote > .sx-mkt-title) { margin-top:0; font-size:20px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__quote > .sx-mkt-title) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.25; font-size:19px; }
  ${D} :where(.sx-mkt__quote > .sx-mkt__hero) {
    display:flex; flex-direction:row; gap:10px; grid-column:1 / -1; grid-row:4; text-align:left; margin:4px 0 0; padding:0; align-items:center;
    justify-self:start;
  }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__quote > .sx-mkt-title) { margin-top:0; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__quote > .sx-mkt-title) { line-height:1.05; margin:0; font-size:26px; width:auto; }
  ${P} :where(.sx-mkt__quote > .sx-mkt__hero) { padding:0; align-self:end; position:relative; inset:auto; }
}
/* the price history */
${M} :where(.sx-market-history) { grid-column:1/-1; }
/* the ticket: total and verbs */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade__prices > * + *) { margin-left:-2px; }
}
/* small parts */
${M} :where(.sx-mkt-brief__cell) {
  min-width:0; border:1px solid rgb(255 255 255 / .13); border-radius:2px; background:#0c0d10; background-image:none; box-shadow:var(--dp-fin-well);
}
/* the ticket: total and verbs */
${M} :where(.sx-trade__prices > .is-live) { border-color:#f2b950; background:rgb(242 185 80 / .14); box-shadow:none; }
/* small parts */
${M} :where(.sx-mkt-brief__cell dt) {
  white-space:nowrap; margin:0; font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-size:12px; font-weight:700;
}
${M} :where(.sx-mkt-brief__cell dd) {
  white-space:nowrap; margin:3px 0 0; font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-weight:600;
  font-variant-numeric:tabular-nums;
}
${M} :where(.sf-entity-link) { padding-block:var(--sx-hit-grow); display:inline-block; margin-block:calc(-1 * var(--sx-hit-grow)); }
/* the reading: portrait, name, price */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt-title .sf-entity-link) { color:inherit; padding:0; }
}
/* small parts */
${M} :where([data-course]) {
  font-stretch:112%; padding:3px 0; min-height:0; font-weight:650; height:auto; font-size:12px; font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650; position:static; top:auto; right:auto; bottom:auto; left:auto; transform:none !important; opacity:1;
  pointer-events:auto; visibility:visible; flex:none;
}
${M} :where([data-course])::after { display:none; }
${M} :where([data-course])::before { all:unset; content:"› "; color:rgb(236 230 216 / .55); }
${M} :where([data-course]:is(:hover, :focus-visible)) { outline:none; }
${D} :where(.orr-extent:not(.orr-extent--foot), .orr-mkt-find__cursor) { display:none; }
${M} :where(.sx-mkt__quote > p.k-empty) { display:none; }
${M} :where(.orr-mkt-find) {
  top:0; right:0; display:block;
  background:repeating-linear-gradient(90deg, rgb(236 230 216 / .34) 0 1.5px, transparent 1.5px 8px) 0 100% / 100% 5px no-repeat, linear-gradient(rgb(236 230 216 / .55), rgb(236 230 216 / .55)) 0 100% / 100% 2px no-repeat, linear-gradient(rgb(236 230 216 / .27), rgb(236 230 216 / .27)) 0 100% / 100% 7px no-repeat;
  margin:0; position:absolute; width:min(44%, 220px); padding:0 0 12px;
}
${M} :where(.orr-mkt-find__cursor) { position:absolute; left:0; width:2px; background:rgb(236 230 216 / .5); pointer-events:none; bottom:13px; height:14px; }
${M} :where(.orr-mkt-find:focus-within .orr-mkt-find__cursor) { background:rgb(248 244 234); box-shadow:0 0 6px 1px rgb(248 244 234 / .5); }
${M} :where(.orr-mkt-spread) { pointer-events:none; position:absolute; right:14px; width:110px; }
${M} :where(.orr-mkt-spread)::before { content:""; position:absolute; right:0; top:0; bottom:0; width:2px; background:rgb(236 230 216 / .6); }
${M} :where(.orr-mkt-spread)::after {
  content:""; position:absolute; right:0; top:0; bottom:0; width:8px;
  background:linear-gradient(rgb(236 230 216 / .6), rgb(236 230 216 / .6)) 100% 0 / 8px 2px no-repeat, linear-gradient(rgb(236 230 216 / .6), rgb(236 230 216 / .6)) 100% 100% / 8px 2px no-repeat;
}
${M} :where(.orr-mkt-spread__v) {
  position:absolute; right:12px; top:0; transform:translateY(-100%); text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap;
  padding-bottom:3px; font-stretch:100%; font-weight:520; line-height:1.15; color:rgb(248 244 234); font-size:15px;
  font-family:var(--dp-face-numeral, "Archivo");
}
${M} :where(.orr-mkt-spread__k) {
  display:block; font-stretch:112%; text-transform:uppercase; font-weight:650; color:rgb(236 230 216 / .6); font-size:12px;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; letter-spacing:.14em;
}
${M} :where(.orr-mkt-demand) { display:inline-flex; align-items:center; gap:10px; }
${M} :where(.orr-mkt-demand svg) { overflow:visible; width:64px; height:40px; display:block; }
/* the quantity dial */
${M} :where(.orr-mkt-holdarc svg) { overflow:visible; width:104px; height:60px; display:block; }
${D} :where(.orr-mkt-holdarc svg) { display:none; }
@media (max-height:880px) {
  ${M} :where(.orr-mkt-holdarc svg) { width:84px; height:48px; }
}
/* the price history */
${D} :where(.orr-mkt-demand-key .orr-mkt-demand svg) { width:56px; height:34px; }
/* small parts */
${D} :where(.orr-mkt-demand svg) { display:none; }
${M} :where(.orr-mkt-demand__w) { font-weight:520; font-size:15px; color:rgb(248 244 234); }
${D} :where(.sx-mkt__quote.is-arriving > *) { animation:sf-mkt-quote-in .34s var(--dp-ease-out, ease-out) backwards; }
${D} :where(.sx-mkt__quote.is-arriving > :nth-child(2)) { animation-delay:36ms; }
${D} :where(.sx-mkt__quote.is-arriving > :nth-child(3)) { animation-delay:60ms; }
${D} :where(.sx-mkt__quote.is-arriving > :nth-child(n+4)) { animation-delay:84ms; }
@media (min-width:1101px) {
  ${M} :where(.sx-mkt-brief__cell) { width:auto; }
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${M} :where([data-course])::before { font-size:12px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(:is(.k-caps:not(th, label, .sx-bar__keys, .sx-talk__keys, .sx-qty__k), .sx-sw-band__label)) { font:400 15px/1.2 var(--dp-face-stencil); border:0; }
  ${D} :where(.sx-mkt__list .orr-extent) { display:none; }
  ${D} :where(.sx-mkt__stage > .sx-mkt__analysis) { flex:none; padding:0; width:100%; max-width:none; overflow:visible; }
}
/* the panels */
${D} :where(.sx-mkt__analysis) { padding-bottom:10px; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__analysis) { overflow:auto; }
}
@media (min-width:651px) and (max-width:1279px) and (min-height:641px) and (max-height:800px) {
  ${D} :where(.sx-mkt__analysis) { overflow:hidden auto; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__analysis) { padding-top:8px; border-top:1px solid rgb(236 230 216 / .16); mask-image:none; }
}
/* small parts */
@media (min-width:901px) {
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen) > *) { grid-column:1 / -1; }
}
/* the register: families and search */
@media (min-width:901px) {
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen) > .sx-mkt-cat-inline) { grid-column:2; grid-row:1; align-self:end; }
}
/* the reading: portrait, name, price */
@media (min-width:901px) {
  ${D} :where(.sx-mkt__quote > .sx-mkt__specimen) { grid-column:1; grid-row:1 / span 2; align-self:center; }
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen) > .sx-mkt-title) { grid-column:2; align-self:start; }
  ${D} :where(.sx-mkt__quote:has(> .sx-mkt__specimen) > .sx-mkt__hero) { grid-column:3; }
}
/* small parts */
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.orr-mkt-find) { width:min(48%, 180px); padding:0 0 6px; }
}
${D} :where(.orr-mkt-find) { margin:0 0 10px; position:static; width:100%; padding:0; background:none; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.orr-mkt-find__cursor) { bottom:9px; height:11px; }
  ${M} :where(.orr-mkt-spread__v) { padding-bottom:2px; font-size:13px; }
  ${M} :where(.orr-mkt-spread__k) { margin-left:5px; display:inline; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${M} :where(.sx-mkt__stage:has(.sx-mkt__decision:not(:empty)) .sx-mkt__analysis) { mask-image:none; }
}
/* the panels */
@media (min-height:881px) {
  ${M} :where(.sx-mkt__analysis) { mask-image:linear-gradient(180deg, #000 calc(100% - 18px), transparent); }
}
/* small parts */
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__analysis) { overflow:visible; grid-column:1; grid-row:3; min-width:0; }
  ${D} :where(.orr-mkt-find__cursor) { bottom:9px; height:11px; }
  ${D} :where(.orr-mkt-spread__v) { padding-bottom:2px; font-size:13px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.orr-mkt-spread__v) { padding-bottom:1px; line-height:13px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.orr-mkt-spread__k) { margin-left:5px; display:inline; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.orr-mkt-find) { grid-column:2; grid-row:1; justify-self:stretch; align-self:center; min-width:0; height:24px; min-height:24px; line-height:22px; }
}
@media (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.orr-mkt-find) { margin:0; grid-column:1; grid-row:2; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.orr-mkt-find) { align-self:center; margin:0; grid-column:2; grid-row:1; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt__stage.dp-work__stage > .sx-mkt__analysis) { overflow:visible; grid-row:3; }
}
@media (max-width:600px) {
  ${M} :where(.sx-mkt__stage > .sx-mkt__analysis) { grid-column:1; grid-row:1; min-width:0; }
  ${M} :where(.sx-mkt__list .orr-extent--foot) { display:none; }
}
@media (max-width:480px) and (min-height:601px) {
  ${D} :where(.orr-mkt-find) { top:auto; right:auto; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(*) { height:auto; flex:0 0 auto; position:relative; inset:auto; width:100%; max-width:100%; margin:0; grid-area:auto; }
  ${P} :where(:is(.sx-mkt__analysis, .sx-mkt__quote)) { display:contents; }
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) > *) { grid-column:1 / -1; }
}
/* the decision */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) > .sx-mkt__decision) { grid-column:3 / -1; grid-row:4; }
  ${P} :where(.sx-mkt__stage:not(:has(.sx-mkt__specimen)) > .sx-mkt__decision) { grid-column:2 / -1; grid-row:4; }
}
}
/* the ticket: total and verbs */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) > .sx-mkt__console) { grid-column:1 / 3; }
  ${P} :where(.sx-mkt__stage:not(:has(.sx-mkt__specimen)) > .sx-mkt__console) { grid-column:1; }
}
}
/* small parts */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) :is(.sx-mkt__analysis, .sx-mkt__quote) > *) { grid-column:1 / -1; }
}
/* the register: families and search */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title)) { grid-column:2; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title)) { grid-column:2 / 4; }
}
}
/* the reading: portrait, name, price */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__specimen) {
    grid-column:1; grid-row:1 / span 2; align-self:center; width:56px; height:56px; padding:0; border:0;
  }
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__hero) { grid-column:3; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
  ${P} :where(.sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__hero) { grid-column:4; }
}
}
/* small parts */
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.orr-mkt-spread) { position:relative; right:auto; left:auto; width:auto; margin:8px 0 0; }
  ${P} :where(.orr-mkt-find) { margin:4px 0 6px; position:relative; inset:auto; width:100%; padding:0; }
}
/* the register: families and search */
${D} :where(.sx-mkt-filter) {
  cursor:pointer; align-items:center; justify-content:center; font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  min-height:28px; display:inline-flex; font-weight:700; width:auto;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-filter) { min-width:max-content; justify-content:flex-start; text-align:left; line-height:13px; padding:2px 0; }
}
${D} :where(.sx-mkt-filter) { padding:0 10px; }
@media (min-width:651px) and (max-width:900px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-filter) { line-height:12px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-filter) { justify-content:flex-start; text-align:left; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-filter) { line-height:14px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-filter) { padding:0 10px; }
}
${M} :where(.sx-seller b) { color:#f7b83d; text-transform:uppercase; }
/* the reading: portrait, name, price */
${M} :where(.sx-mkt-tracked b) { color:rgb(248 244 234); }
/* the price history */
${M} :where(.sx-mkt-instrument__cursor b) {
  position:absolute; left:calc(var(--cx, 0%) + 12px); top:calc(var(--cy, 50%) - 30px); padding:3px 8px; font-family:var(--dp-face-read);
  font-weight:600; font-size:13px; font-variant-numeric:tabular-nums; white-space:nowrap; background:none; color:rgb(248 244 234);
}
${M} :where(.sx-mkt-instrument__cursor.is-left b) { left:auto; right:calc(100% - var(--cx, 0%) + 12px); }
/* the register: families and search */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-table :is(th, td):nth-child(n+2)) { width:1%; overflow:visible; text-overflow:clip; }
  ${D} :where(.sx-mkt-browser__rail thead th) { height:auto; }
}
/* the register: rows */
${M} :where(.sx-mkt-table thead th) { font:550 12px/1.4 var(--so-face); white-space:nowrap; font-stretch:112%; padding:0 8px 8px; border:0; border-image:none; }
${M} :where(.sx-mkt-table thead th:first-child) { padding-left:46px; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt-table th) { font:600 14px/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif; }
}
/* the register: families and search */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail thead th) { line-height:14px; }
}
/* the register: rows */
${M} :where(.sx-mkt-table thead th) { font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px; }
@media (max-height:880px) {
  ${M} :where(.sx-mkt-table thead th) { padding-bottom:4px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt-table :is(th, td):nth-child(n+2)) { padding-right:0; }
}
${D} :where(.sx-mkt-table th) { padding:7px 8px; border:0; }
${D} :where(.sx-mkt-row td) {
  height:30px; padding:0 8px; border:0; border-bottom:1px solid rgb(154 198 218 / .14); letter-spacing:0; font-size:13px;
  font-family:var(--dp-face-num, "Spline Sans Mono", ui-monospace, Consolas, monospace);
}
/* the register: families and search */
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-mkt-browser__rail .sx-mkt-table :is(th, td):nth-child(n+2)) { padding-right:4px; padding-left:4px; }
}
/* the register: rows */
${M} :where(.sx-mkt-table th) { background:transparent; border-bottom:1px solid rgb(255 255 255 / .13); }
@media (max-width:480px) and (min-height:601px) {
  ${D} :where(.sx-mkt-table :is(th, td)) { padding:0 2px; display:block; width:auto; min-width:0; block-size:auto; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-mkt-table :is(th, td)) { padding-right:6px; padding-left:6px; }
}
@media (max-width:1100px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-mkt-table .sx-mkt-row > .sx-mkt-row__name:first-child) { text-indent:-22px; padding-right:4px; line-height:14px; }
}
@media (min-width:481px) and (max-width:650px) and (min-height:601px), (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-mkt-table :is(th, td)) { padding-right:4px; padding-left:4px; }
}
${D} :where(.sx-mkt-table th:first-child) { width:auto; padding-left:10px; }
${D} :where(.sx-mkt-row td.sx-mkt-row__name) {
  font-weight:600; white-space:normal; overflow:visible; text-overflow:clip; color:rgb(236 230 216); font-size:14px;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); padding-left:10px;
}
@media (max-width:480px) and (min-height:601px) {
  ${D} :where(.sx-mkt-table thead th) { line-height:14px; }
  ${D} :where(.sx-mkt-table .sx-mkt-row > .sx-mkt-row__name:first-child) { padding-right:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  ${D} :where(.sx-mkt-table .sx-mkt-row td) { line-height:18px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt-table :is(td, th)) { padding-right:4px; padding-left:4px; }
  ${P} :where(.sx-mkt-table :is(th, td):first-child) { padding-left:0; }
}
@media (max-width: 600px) {
  ${M} :where(.sx-mkt-table .sx-mkt-row > .sx-mkt-row__name:first-child) { padding-left:8px; text-indent:0; }
}
/* the reading: portrait, name, price */
${M} :where(.sx-mkt__hero .k-hero__n) {
  font:500 56px/1 var(--so-display); font-stretch:100%; font-variant-numeric:tabular-nums; letter-spacing:-.02em; color:rgb(248 244 234);
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-mkt__hero .k-hero__n) { font:400 clamp(44px, calc(5 * var(--rvw, 1vw)), 88px)/.86 var(--dp-face-stencil); justify-content:flex-end; }
}
${M} :where(.sx-mkt__hero .k-hero__n) {
  font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 250; font-weight:250; line-height:.95;
  font-size:clamp(56px, 9vh, 96px);
}
@media (max-height:880px) {
  ${M} :where(.sx-mkt__hero .k-hero__n) { font-size:44px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-mkt__hero .k-hero__n) { font-size:30px; }
}
${D} :where(.sx-mkt__hero .k-hero__n) { line-height:1; font-size:46px; font-weight:600; color:#f3d178; }
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-mkt__hero .k-hero__n) { line-height:1; font-size:34px; }
}
${D} :where(.sx-mkt__stage :is(.k-hero__n, .orr-counter, .orr-counter *, .orr-mkt-totalsuf, .sx-qty__in, .orr-mkt-holdarc__t b, .sx-mkt-instrument__y, .sx-mkt-instrument__avg, .k-row__num)) {
  font-variation-settings:normal;
}
/* the price history */
${D} :where(:is(.k-caps, .fh-legend, .sx-mkt-drivers__k)) {
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-variation-settings:normal; font-size:12px; font-weight:700;
  font-stretch:100%; color:#9edce9;
}
/* the reading: portrait, name, price */
${D} :where(.sx-mkt__hero .k-hero__w) { font-size:13px; }
/* the price history */
${M} :where(.sx-market-history summary) { cursor:pointer; padding:10px 0; color:#f3ead6; }
${M} :where(.orr-mkt-subkey__bit b) { color:rgb(248 244 234); }
/* the quantity dial */
${D} :where(:is(.sx-qty__b, .sx-qty__max, .sx-trade__go):disabled) { opacity:.46; }
${M} :where(.orr-mkt-holdarc__t b) {
  display:block; font-stretch:100%; font-variant-numeric:tabular-nums; margin-top:3px; color:rgb(248 244 234); letter-spacing:0; text-transform:none;
}
/* the register: families and search */
${M} :where(.sx-seller b) { font:400 15px/1.2 var(--dp-face-stencil); }
/* the price history */
${M} :where(.orr-mkt-subkey__bit b) { font-weight:650; }
/* the quantity dial */
${M} :where(.orr-mkt-holdarc__t b) { font-size:15px; font-weight:520; font-family:var(--dp-face-numeral, "Archivo"); }
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.orr-mkt-holdarc__t b) { margin-left:6px; display:inline; }
  ${D} :where(.sx-qty .sx-qty__k) { line-height:13px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-qty .sx-qty__k) { line-height:16px; margin:0; grid-area:label; overflow-wrap:anywhere; left:25px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.sx-qty .sx-qty__k) { left:31px; top:46px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-qty .sx-qty__k) { top:43px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.sx-qty .sx-qty__k) { left:0; top:33px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-qty__k) { line-height:12px; margin:0 0 1px; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-qty .sx-qty__k) { left:31px; top:46px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-qty__k) { line-height:16px; margin:0; position:absolute; text-align:center; width:80px; left:0; top:46px; }
}
/* the ticket: total and verbs */
${M} :where(.sx-trade) {
  position:relative; grid-template-rows:1fr auto auto auto auto 1fr; row-gap:6px;
  grid-template-areas:"dial ." "dial total" "dial note" "dial verb" "dial breakdown" "dial ."; align-items:center;
  grid-template-columns:212px minmax(0, 1fr); border:1px solid transparent; display:grid; padding:12px 14px;
}
@media (max-height:880px) {
  ${M} :where(.sx-trade) {
    row-gap:4px; justify-items:center; padding:12px; grid-template-areas:"dial" "total" "note" "verb" "breakdown";
    grid-template-columns:minmax(0, 1fr);
  }
}
${D} :where(.sx-trade) { grid-template-columns:max-content minmax(0, 1fr); align-items:start; }
@media (min-width:1101px) and (min-height:641px) {
  ${D} :where(.sx-trade) { grid-template-columns:minmax(0, max-content) minmax(0, 1fr); }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade) { gap:clamp(10px, calc(1.7 * var(--rvh, 1vh)), 18px) clamp(18px, calc(2 * var(--rvw, 1vw)), 34px); grid-template-rows:auto; }
}
${M} :where(.sx-trade) { column-gap:16px; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-trade) { row-gap:3px; grid-template-areas:"dial" "total" "note" "breakdown" "verb"; grid-template-rows:none; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:430px) {
  ${D} :where(.sx-trade) { row-gap:1px; grid-template-areas:"dial" "total" "verb" "breakdown"; }
}
${D} :where(.sx-trade__words > li > .sx-trade__go) { cursor:pointer; isolation:isolate; align-items:center; justify-content:center; display:inline-flex; }
/* the quantity dial */
${D} :where(:is(.sx-qty__b, .sx-qty__max, .sx-trade__go):disabled) { cursor:not-allowed; }
/* the ticket: total and verbs */
${D} :where(.so-trade-breakdown > summary) { text-decoration:underline; text-underline-offset:3px; padding:2px 0; border:0; background:none; min-height:24px; }
${M} :where(.sx-trade__go[data-go]) {
  gap:0; margin:0; font-synthesis:none; align-items:center; isolation:isolate; overflow:visible; line-height:1;
  font-family:var(--dp-face-display, "Archivo"); font-variation-settings:"wdth" 125, "wght" 800; display:inline-flex; font-weight:800; height:auto;
  padding:0 26px 0 20px; font-size:16px; min-height:46px;
}
${M} :where(.sx-trade__go:not([data-go])) {
  font-stretch:112%; min-width:0; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650;
  height:auto; min-height:0; padding:4px 2px; font-size:12px;
}
${M} :where(.sx-trade__go[data-go]) { font-stretch:125%; }
${D} :where(.sx-trade__go[data-go]) { --sx-key-track:.01em; }
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.sx-trade__go[data-go]) { line-height:1.2; min-width:0; white-space:normal; width:auto; padding:0 14px 0 9px; font-size:12px; min-height:26px; }
  ${M} :where(.sx-trade__go:not([data-go])) { line-height:1.2; white-space:normal; padding:2px 0; }
}
${D} :where(.sx-trade__words > li > .sx-trade__go) { font-weight:700; padding:0 20px; font-size:15px; min-height:38px; height:38px; }
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade__go[data-go]) { min-width:0; line-height:1.2; }
  ${D} :where(.sx-trade__go:not([data-go])) { line-height:1.2; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-trade__go[data-go]) { white-space:nowrap; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-trade__go[data-go]) { padding:0 20px 0 14px; font-size:14px; white-space:nowrap; }
  ${P} :where(.sx-trade__go:not([data-go])) { padding:0 12px; font-size:14px; }
}
${M} :where(.so-trade-total > strong) { font-variant-numeric:tabular-nums; font-stretch:100%; color:rgb(248 244 234); }
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.so-trade-total > strong) {
    font:400 clamp(26px, calc(2.3 * var(--rvw, 1vw)), 38px)/1 var(--dp-face-stencil); grid-column:2; grid-row:2; white-space:nowrap;
  }
}
${M} :where(.so-trade-total > strong) {
  line-height:1; font-family:var(--dp-face-display, "Archivo"); font-variation-settings:"wdth" 100, "wght" 560; font-size:clamp(28px, 3.2vh, 40px);
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.so-trade-total > strong) { font-size:16px; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-total > strong) { line-height:16px; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-trade-total > strong) { font-size:16px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-total > strong) { font-size:24px; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.so-trade-total > strong) { line-height:16px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.so-trade-total > strong) { font-size:26px; white-space:nowrap; }
}
${M} :where(.so-trade-breakdown > summary) {
  list-style:none; cursor:pointer; font-stretch:112%; text-transform:uppercase; color:rgb(236 230 216 / .62); letter-spacing:.18em;
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${M} :where(.sx-trade) { justify-content:stretch; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade > .so-trade-total) { grid-row:1; grid-column:2 / -1; grid-template-rows:auto auto; grid-template-columns:auto minmax(0, 1fr) minmax(0, 1fr); }
}
@media (max-height:880px) {
  ${M} :where(.so-trade-total) { justify-content:center; align-items:center; column-gap:14px; display:grid; grid-template-columns:auto auto; width:100%; }
}
@media (pointer:coarse) {
  ${M} :where(.sx-trade .so-trade-total) { align-items:start; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-trade > .so-trade-total) { align-items:end; gap:2px clamp(18px, calc(2 * var(--rvw, 1vw)), 34px); }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.so-trade-total) { justify-self:start; display:flex; align-items:flex-start; gap:2px; padding-top:12px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-total) { padding-top:2px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.so-trade-total) { display:flex; gap:3px; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-trade) { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto auto auto auto; }
  ${D} :where(.sx-trade__words) { gap:6px; }
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.so-trade-breakdown > summary) { overflow-wrap:anywhere; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-trade-breakdown *) { word-break:normal; overflow-wrap:normal; hyphens:none; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-breakdown > summary) { margin:0; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-trade) { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto auto auto auto; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${M} :where(.sx-trade) { grid-template-columns:minmax(0, 1fr); }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-trade__words) { gap:6px; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-trade__words) { margin:0; }
  ${D} :where(.sx-trade__words > li > .sx-trade__go) { overflow-wrap:anywhere; font-size:12px; line-height:1.25; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade__words > li > .sx-trade__go) {
    padding:0 6px; min-height:36px; white-space:nowrap; width:100%; height:36px; word-break:normal; overflow-wrap:normal; hyphens:none;
  }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-trade__words > li > .sx-trade__go) { padding:6px 8px; min-height:44px; height:auto; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-trade__words .sx-trade__go) { padding:3px 2px; font-size:12px; min-height:28px; width:100%; height:auto; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade) {
    row-gap:6px; grid-template-areas:"dial" "total" "verb" "note" "breakdown"; grid-template-rows:auto auto auto auto auto;
    grid-template-columns:minmax(0, 1fr); min-width:0;
  }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-trade) { row-gap:4px; grid-template-areas:"dial" "total" "note" "verb" "breakdown"; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-trade) { grid-template-areas:"dial" "total" "note" "verb" "breakdown"; row-gap:4px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${M} :where(.sx-trade) { row-gap:6px; grid-template-rows:none; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-trade) { row-gap:1px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-trade) {
    grid-template-columns:80px minmax(0,1fr); row-gap:4px; grid-template-areas:"dial total" "dial verb" "dial note" "dial breakdown"; min-width:0;
    width:100%; grid-template-rows:max-content max-content max-content max-content; justify-items:start;
  }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade) { justify-items:stretch; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${M} :where(.sx-trade) { justify-items:start; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-trade) {
    grid-template-columns:128px minmax(0,1fr); row-gap:6px; grid-template-areas:"dial total" "dial verb" "dial note" "dial breakdown";
    grid-template-rows:auto auto auto auto; align-content:center; justify-items:start; width:100%;
  }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade__words) { margin:0; gap:6px; width:100%; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:480px) {
  ${D} :where(.sx-trade__words) { gap:0 4px; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(.sx-trade__words) { margin:0; gap:3px; width:100%; justify-content:flex-start; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.sx-trade__words) { justify-content:space-between; }
}
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} :where(.sx-trade__words) { justify-content:flex-start; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${D} :where(.sx-trade__words) { justify-content:flex-start; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.so-trade-breakdown > summary) { margin:0; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.so-trade-breakdown > summary) { min-height:32px; display:flex; align-items:center; white-space:nowrap; }
}
/* the price history */
${M} :where(.sx-market-history summary) { display:list-item; }
/* the ticket: total and verbs */
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.so-trade-breakdown > summary) { white-space:normal; }
}
/* the quantity dial */
@media (min-width:651px) and (max-width:1100px) and (max-height:800px), (max-width:650px) and (min-height:601px) {
  ${D} :where(:is(.sx-qty .sx-qty__k, .so-trade-breakdown > summary)) { white-space:nowrap; }
}
@media (max-width:650px) and (max-height:400px) {
  ${D} :where(:is(.sx-qty .sx-qty__k, .so-trade-breakdown > summary)) { white-space:nowrap; }
}
/* routes and offers */
${M} :where(.so-route-disclosure > summary) {
  cursor:pointer; list-style:none; font-stretch:112%; text-transform:uppercase; color:rgb(236 230 216 / .62); letter-spacing:.18em;
}
/* the price history */
${M} :where(.sx-market-history summary) { font:700 15px/1.2 var(--dp-face-read); }
/* the ticket: total and verbs */
${M} :where(.so-trade-breakdown > summary) {
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px;
}
@media (max-width:1100px) and (max-height:800px) {
  ${M} :where(.so-trade-breakdown > summary) { line-height:1.2; letter-spacing:.08em; }
}
@media (max-width:650px) and (min-height:601px) {
  ${D} :where(.so-trade-breakdown > summary) { line-height:1.2; }
}
@media (min-width:651px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} :where(.so-trade-breakdown > summary) { line-height:15px; }
}
@media (min-width:1101px) and (min-height:461px) and (max-height:719px) {
  ${D} :where(.so-trade-breakdown > summary) { line-height:16px; }
}
@media (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.so-trade-breakdown > summary) { line-height:15px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.so-trade-breakdown > summary) { letter-spacing:.14em; }
}
/* routes and offers */
${M} :where(.so-route-disclosure > summary) {
  font-size:12px; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650;
}
${M} :where(.so-route-disclosure > summary:is(:hover, :focus-visible)) { outline:none; color:rgb(248 244 234); }
${D} :where(.so-route-disclosure > summary) { color:#9edce9; font-weight:700; }
/* the ticket: total and verbs */
${D} :where(.so-trade-breakdown > summary) { color:#9edce9; font-size:13px; font-weight:600; }
/* small parts */
${D} :where(.sx-mkt__stage :is(span, label, p, summary, small, li, button, div, strong, b)) { text-transform:none; letter-spacing:.01em; }
/* the price history */
${D} :where(:is(.k-caps, .fh-legend, .sx-mkt-drivers__k)) { letter-spacing:.06em; text-transform:uppercase; }
/* small parts */
${D} :where(.sx-mkt__stage :is(span, label, summary, small, button)) {
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-stretch:100%; font-variation-settings:normal;
}
/* the reading: portrait, name, price */
${D} :where(.sx-mkt__stage :is(.k-hero__n, .orr-counter, .orr-counter *, .orr-mkt-totalsuf, .sx-qty__in, .orr-mkt-holdarc__t b, .sx-mkt-instrument__y, .sx-mkt-instrument__avg, .k-row__num)) {
  letter-spacing:0; font-family:var(--dp-face-num, "Spline Sans Mono", ui-monospace, Consolas, monospace);
}
/* the quantity dial */
${M} :where(.orr-mkt-holdarc[hidden]) { display:none; }
`;

// The shell round the tab while the Market is open: the receipt's lane and the phone berth's scroll. These
// answer the shell's own sheets (stationLayouts.js, stationStandard.js), so they keep that weight.
const B = 'html body #screens > .sx-berth.orr-station';
const BD = 'html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:has(.sx-mkt.orr-market)';
const BP = 'html:root[data-sf-mobile="1"] body #screens#screens#screens > .screen.orr-station:has(.sx-mkt.orr-market)';
const SHELL = `
${B} .orr-mkt-stroke { position:absolute; z-index:5; height:2px; margin:0; pointer-events:none; background:var(--dp-hand-hot, #ffd98c); transform-origin:0 50%; }
${B} .sx-comms__count:not([hidden]) {
  font-size:0 !important; width:6px; height:6px; padding:0 !important; margin-left:2px; border-radius:50% !important;
  background:rgb(248 244 234) !important; display:inline-block !important; vertical-align:middle;
}
${B} .sx-receipt__delta { color:var(--dp-ice, #8fcbff) !important; }
@media (max-height:800px) {
  ${BD} .sxb-ops .sx-receipt {
    left:auto !important; right:calc(100% + 24px) !important; bottom:calc(100% - 4px) !important; padding:0 !important; width:max-content !important;
    max-width:min(58vw, calc(100vw - 414px), 720px) !important; white-space:normal !important;
  }
}
@media (max-height:460px) {
  ${BD} .sxb-ops .sx-receipt { bottom:calc(100% + 2px) !important; }
}
@media (min-width:651px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  ${BD} .sxb-ops .sx-receipt {
    flex-wrap:wrap !important; white-space:normal !important; width:max-content !important; max-width:calc(100vw - 414px) !important;
    row-gap:2px !important;
  }
  ${BD} .sxb-ops .sx-receipt > * { white-space:nowrap; }
  ${BD} .sxb-ops .sx-receipt::before {
    left:-16px !important; right:-16px !important; top:-16px !important; bottom:-3px !important;
    background:linear-gradient(to bottom, rgb(7 8 10 / 0), rgb(7 8 10 / .86) 14px, rgb(7 8 10 / .86) calc(100% - 3px), rgb(7 8 10 / 0)) !important;
    -webkit-mask-image:linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 16px), transparent);
    mask-image:linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 16px), transparent);
  }
}
@media (min-width:651px) and (max-width:800px) and (max-height:460px) {
  ${BD} .sxb-ops .sx-receipt {
    left:calc(100% + 24px) !important; right:auto !important; top:-2px !important; bottom:auto !important; flex-wrap:wrap !important;
    white-space:normal !important; width:max-content !important; max-width:calc(100vw - 350px) !important; row-gap:2px !important;
  }
  ${BD} .sxb-ops .sx-receipt > * { white-space:nowrap; }
}
@media (min-width:901px) and (min-height:461px) and (max-height:800px) {
  ${BD} .sxb-ops .sx-receipt {
    position:static !important; left:auto !important; right:auto !important; top:auto !important; bottom:auto !important; max-width:100% !important;
    z-index:4 !important;
  }
  ${BD} .sxb-ops:has(> .sx-comms > .sx-receipt:not([hidden])) { flex-wrap:wrap !important; }
  ${BD} .sxb-ops:has(> .sx-comms > .sx-receipt:not([hidden])) > .sx-comms { display:contents !important; }
  ${BD} .sxb-ops > .sx-comms > .sx-receipt:not([hidden]) {
    order:-1 !important; flex:1 0 100% !important; width:100% !important; box-sizing:border-box; flex-wrap:wrap !important;
    white-space:normal !important; gap:2px 10px !important;
  }
  ${BD} .sxb-ops > .sx-comms > .sx-receipt:not([hidden]) > * { min-width:0; overflow-wrap:anywhere; }
}
@media (max-width:600px) and (min-height:561px) and (max-height:800px) {
  ${BP} { overflow-x:hidden !important; overflow-y:auto !important; padding-bottom:0 !important; scroll-padding-bottom:0 !important; }
  ${BP} .dp-frame__body--station, ${BP} .dp-frame__body--station > .sx-screen__body { flex:none !important; overflow:visible !important; }
  ${BP} footer.sxb-ops { position:sticky !important; bottom:0 !important; z-index:2; background:rgb(5 7 10) !important; }
  ${BP} #sx-panel * { scroll-margin-bottom:80px; }
}
@media (min-width:1501px) and (min-height:801px) {
  ${BD} .sxb-ops .sx-receipt {
    top:auto !important; bottom:calc(100% + 22px) !important; left:calc(100% + 40px) !important; right:auto !important; white-space:normal !important;
    flex-wrap:wrap !important; max-width:min(560px, 36vw) !important;
  }
}
`;

export function injectOrreryMarket(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, () => MARKET + SHELL);
}
