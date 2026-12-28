// ORRERY composition for the station Shipworks (design/frontend/ORRERY.md §6 Station, Shipworks): the
// hull on its stage with its systems called out as words on leaders (the refit's law: no label boxes,
// the amber Hand only on the chosen slot), the fleet on a rail with the Hand, the handling as scales
// of light, the circuit as a column of readings. It styles the shared stage's existing nodes in the
// dock host only (`.orr-station .sx-sw`; THE SHIP keeps its own sheet) and pins nothing.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { injectOrreryMobileScreens } from './mobileScreenLayouts.js';
import { SCROLL_EXTENT_CSS } from './scrollExtent.js';
import { arcD, polar, ticksD } from './svg.js';
import { round2 } from '../../core/math.js';

/**
 * The power circuit as one dial: the core's capacity is the arc, the continuous draw is lit along
 * it system by system with a notch between each, and the quarter ticks read the scale. The hull's
 * systems stand round the arc as engraved words on ticks -- bright where a module is fitted, dim
 * where the slot is empty -- so the dial says what the seven-row table used to.
 */
export function powerDialSvg({ cap = 0, draws = [], ghost = null, systems = [] } = {}) {
  const w = 232; const h = 150; const cx = 116; const cy = 86; const r = 58; const from = -128; const to = 128;
  const span = to - from;
  const capacity = Math.max(1, Number(cap) || 0);
  let at = from;
  let lit = '';
  let litBloom = '';
  let notches = '';
  for (const [, draw] of draws) {
    const d = Math.max(0, Number(draw) || 0);
    if (d <= 0) continue;
    const end = Math.min(to, at + span * (d / capacity));
    lit += `<path class="orr-power__lit" d="${arcD(cx, cy, r, at, end)}"/>`;
    litBloom += `<path class="orr-power__lit-bloom" d="${arcD(cx, cy, r, at, end)}"/>`;
    const [nx0, ny0] = polar(cx, cy, r - 5, end);
    const [nx1, ny1] = polar(cx, cy, r + 5, end);
    notches += `M ${round2(nx0)} ${round2(ny0)} L ${round2(nx1)} ${round2(ny1)} `;
    at = end;
  }
  const over = draws.reduce((s, [, d]) => s + Math.max(0, Number(d) || 0), 0) > capacity;
  let ghostArc = '';
  if (Array.isArray(ghost)) {
    const total = ghost.reduce((s, [, d]) => s + Math.max(0, Number(d) || 0), 0);
    const end = from + span * Math.min(1.08, total / capacity);
    if (total > 0) ghostArc = `<path class="orr-power__ghost${total > capacity ? ' is-over' : ''}" d="${arcD(cx, cy, r + 9, from, Math.min(to + 10, end))}"/>`;
  }
  // the systems round the arc: a segment each on an outer ring (lit when fitted, mid for a stock fit, faint when
  // empty), a tick on the scale, the word outside it
  let sys = '';
  const list = Array.isArray(systems) ? systems.filter(Boolean) : [];
  const n = list.length;
  list.forEach((s, i) => {
    const a0 = from + (span * i) / n + 2.5;
    const a1 = from + (span * (i + 1)) / n - 2.5;
    const segState = s.stock ? 'is-stock' : (s.fitted > 0 ? 'is-fitted' : 'is-empty');
    const segLit = s.selected ? ' is-lit' : '';
    if (a1 > a0) {
      if (segState !== 'is-empty') sys += `<path class="orr-power__seg-bloom ${segState}${segLit}" d="${arcD(cx, cy, r + 7, a0, a1)}"/>`;
      sys += `<path class="orr-power__seg ${segState}${segLit}" d="${arcD(cx, cy, r + 7, a0, a1)}"/>`;
    }
    const a = from + (span * (i + 0.5)) / n;
    const [tx0, ty0] = polar(cx, cy, r + 11, a);
    const [tx1, ty1] = polar(cx, cy, r + 14, a);
    const [lx, ly] = polar(cx, cy, r + 21, a);
    const cos = Math.cos(((a - 90) * Math.PI) / 180);
    const anchor = Math.abs(cos) < 0.34 ? 'middle' : (cos > 0 ? 'start' : 'end');
    const padX = Math.abs(cos) < 0.34 ? 0 : (cos > 0 ? 3 : -3);
    const state = s.stock ? 'is-stock' : (s.fitted > 0 ? 'is-fitted' : 'is-empty');
    const word = String(s.label || s.type || '').toUpperCase();
    const count = s.available > 1 ? ` ${s.fitted}/${s.available}` : '';
    sys += `<path class="orr-power__sys ${state}${segLit}" d="M ${round2(tx0)} ${round2(ty0)} L ${round2(tx1)} ${round2(ty1)}"/>`
      + `<text class="orr-power__syslabel ${state}" x="${round2(lx + padX)}" y="${round2(ly + 3)}" text-anchor="${anchor}">${escapeXml(word)}${escapeXml(count)}</text>`;
  });
  // the words ride outside the arc, so the ink box is wider than the drawing: the viewBox carries
  // their reach so side labels never clip or crowd radial ticks
  return `<svg class="orr-power${over ? ' is-over' : ''}" viewBox="-36 -2 ${w + 88} ${h + 6}" aria-hidden="true" focusable="false">`
    + `<path class="orr-power__band" d="${arcD(cx, cy, r, from, to)}"/>`
    + `<path class="orr-power__track" d="${arcD(cx, cy, r, from, to)}"/>`
    + `<path class="orr-power__ticks" d="${ticksD(cx, cy, r + 4, 4, { len: 5, from, to, inward: false })}"/>`
    + litBloom + lit + (notches ? `<path class="orr-power__notch" d="${notches}"/>` : '')
    + (at > from ? (() => { const [bx, by] = polar(cx, cy, r, at); return `<circle class="orr-power__bead-bloom" cx="${round2(bx)}" cy="${round2(by)}" r="7.5"/><circle class="orr-power__bead" cx="${round2(bx)}" cy="${round2(by)}" r="3.8"/>`; })() : '')
    + ghostArc + sys
    + `</svg>`;
}
const escapeXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Keep the rotating index and caption inside the stage. The widest socket word,
// THRUSTERS, starts 12px beyond the bezel on the 116° bearing.
export function portraitSaleDial(W, H) {
  const R = Math.min(W / 2 - 82, (H - 36) / 2);
  return { W, H, hx: W / 2, hy: H / 2 - 2, R, gutter: 0, portrait: true };
}

// The phone's offer grid uses the same left/right reading order as the rail.
// Up/down stay in the same column unless the last row has only one offer.
export function hullRailIndex(index, count, key, columns = 1) {
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowUp') return index < columns ? index : index - columns;
  if (key === 'ArrowDown') {
    if (Math.floor(index / columns) === Math.floor((count - 1) / columns)) return index;
    return Math.min(count - 1, index + columns);
  }
  if (key === 'ArrowLeft') return Math.max(0, index - 1);
  if (key === 'ArrowRight') return Math.min(count - 1, index + 1);
  return index;
}

const STYLE_ID = 'sf-orrery-shipworks';
const W = 'html body #screens > .sx-berth.orr-station .sx-sw';
export const PORTRAIT_SHIPYARD = '(orientation:portrait) and (max-width:700px)';
const SALE = `${W}.sx-sw--buying:not(.is-choosing)`;
const YARD = `${W}:not(.is-choosing)`;
const FLEET = `${YARD}:not(.sx-sw--buying)`;
const D = W.replace('html body', 'html:root:not([data-sf-mobile="1"]) body');
const BONE = '236 230 216';
const POOL = '7 8 10';
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;';
const HAND = 'clip-path:polygon(0 0, 100% 50%, 0 100%, 26% 50%) !important;';

const buildStyles = () => `
/* ---- the jig: where the hull has a drawing, the stage is the drawing in its dial ---------------- */
${W} .orr-sw-jig { position:absolute; inset:0 0 34px 0; z-index:3; }
@media (max-height:800px) {
  ${W} .orr-sw-jig { bottom:22px; }
  /* a short stage: the readings carry the proposed fit's changes as their ghosts; the separate line steps back */
  ${W}.orr-sw--jig .sx-sw__stage .sx-sw__delta.sx-sw__delta, ${W}.orr-sw--jig .sx-sw__stage .sx-sw__delta.sx-sw__delta:not([hidden]) { display:none !important; }
  ${W} .sx-chooser__kicker { white-space:normal !important; }
}
/* a drawing that cannot lay out stands down whole: its labels never fall into the flow */
${W} .orr-sw-jig:not(.orr-hull--on) .orr-sw-node { display:none !important; }
/* ...and takes no pointer: an unlaid jig is an empty box over the live hull, and at z3 it swallowed
   every click meant for the slot callouts, the camera words and the hull drag beneath it */
${W} .orr-sw-jig:not(.orr-hull--on) { pointer-events:none; }
${W} .orr-sw-jig .orr-hull__pool { -webkit-mask-image:linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent), linear-gradient(180deg, transparent, #000 10%, #000 90%, transparent);
  -webkit-mask-composite:source-in; mask-image:linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent), linear-gradient(180deg, transparent, #000 10%, #000 90%, transparent);
  mask-composite:intersect; }
${W} .orr-sw-jig[hidden] { display:none !important; }
${W} .sx-sw__stage:has(> .orr-sw-jig.orr-hull--on) > :is(.sx-sw__canvas, .sx-sw__poster, .sx-sw__baylines, .sx-sw__power, .sx-sw__scarfield, .sx-sw__focusline, .sx-sw__camera, .sx-sw__dragcue, .sx-sw__acquiring, .sx-sw__delta) { visibility:hidden !important; }
${W} .sx-sw__stage:has(> .orr-sw-jig.orr-hull--on) .sx-sw__slotfield .sx-hardpoint > * { display:none !important; }
${W} .sx-sw__stage:has(> .orr-sw-jig.orr-hull--on) .sx-sw__slotfield { pointer-events:none; }
${W} .sx-sw__stage:has(> .orr-sw-jig.orr-hull--on) > .sx-sw__nameplate { z-index:4; }
${W} .orr-sw-node { display:flex; align-items:baseline; gap:10px; padding:3px 0 5px; cursor:pointer; min-width:0; }
${W} .orr-sw-node.is-left { flex-direction:row-reverse; text-align:right; }
${W} .orr-sw-node__body { display:flex; flex-direction:column; gap:3px; min-width:0; }
${W} .orr-sw-node.is-left .orr-sw-node__body { align-items:flex-end; }
${W} .orr-sw-node__name { font-size:14px; font-weight:600; color:rgb(248 244 234); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
${W} .orr-sw-node.is-empty .orr-sw-node__name { color:rgb(${BONE} / .82); font-weight:560; }
${W} .orr-sw-node__state { ${LABEL} font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .66); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
${W} .orr-sw-node.is-empty .orr-sw-node__state { color:rgb(${BONE} / .55); }
${W} .orr-sw-node.is-lit .orr-sw-node__name { color:var(--dp-hand-hot, #ffd98c); }
${W} .orr-sw-node.is-stock .orr-sw-node__name { color:rgb(${BONE} / .9); font-weight:560; }
${W} .orr-sw-node.is-preview .orr-sw-node__name { color:var(--dp-ice, #8fcbff) !important; }
${W} .orr-sw-node.is-preview .orr-sw-node__state { color:var(--dp-ice, #8fcbff) !important; }
${W} .orr-sw-jig .orr-hull__fitted.is-lit { stroke:rgb(248 244 234) !important; }
${W} .orr-sw-jig .orr-hull__hand > path[fill], ${W} .orr-sw-jig .orr-hull__hand > path:nth-child(3) { display:none !important; }
/* the proposed fit's changes: one line of ice under the dial */
${W}.orr-sw--jig .sx-sw__stage .sx-sw__delta:not([hidden]) { visibility:visible !important; position:absolute !important; left:0 !important; right:0 !important; top:auto !important;
  bottom:8px !important; width:auto !important; height:auto !important; max-width:none !important; transform:none !important; z-index:6; margin:0 !important; padding:0 !important;
  display:flex !important; flex-wrap:nowrap !important; justify-content:center !important; align-items:baseline !important; gap:0 18px !important; ${PLAIN}
  font-size:12px !important; white-space:nowrap; color:var(--dp-ice, #8fcbff) !important; }
${W}.orr-sw--jig .sx-sw__delta > * { position:static !important; transform:none !important; margin:0 !important; }
${W}.orr-sw--jig .sx-sw__delta .sx-sw__delta-k { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .7) !important; }
${W}.orr-sw--jig .sx-sw__delta :is(.k-good, .k-bad, .is-gain, .is-loss) { color:var(--dp-ice, #8fcbff) !important; }
/* while choosing, the screen's own verbs and the instruction step back */
${W}.orr-sw--jig.is-choosing .sx-sw-verbs { visibility:hidden !important; }

/* the drawing takes the main column's height: the handling stands under the fleet in the left
   column, the screen's verbs under the ship's name, the six readings along the stage's foot */
${W}.orr-sw--jig .sx-sw__stats { position:absolute !important; left:0 !important; top:170px !important; bottom:auto !important; width:230px !important; max-height:calc(100% - 180px) !important;
  margin:0 !important; z-index:4 !important; overflow:hidden auto !important;
  background:linear-gradient(rgb(${BONE} / .03), rgb(${BONE} / .03)), rgb(${POOL} / .92) !important; }
${W}.orr-sw--jig.is-choosing .sx-sw__stats { visibility:hidden !important; }
${W}.orr-sw--jig .sx-sw__stats::before { inset:-30px -30px -20px -30px; }
${W}.orr-sw--jig .sx-sw-bands { display:grid !important; grid-template-columns:1fr 1fr; gap:14px 18px !important; }
${W}.orr-sw--jig .sx-sw-hero .k-hero__n { font-size:22px !important; white-space:nowrap; }
${W}.orr-sw--jig .sx-sw-bar { display:grid !important; grid-template-columns:74px minmax(0, 1fr) auto; align-items:center; column-gap:10px; }
${W}.orr-sw--jig .sx-sw-bar .k-row__name { min-width:0; font-size:12px !important; }
${W}.orr-sw--jig .sx-sw-bar__track { width:auto !important; }
${W}.orr-sw--jig .sx-sw-verbs { position:absolute !important; left:258px !important; top:92px !important; right:auto !important; bottom:auto !important; z-index:5;
  display:flex !important; flex-direction:column !important; align-items:flex-start !important; gap:6px !important; max-width:260px; }
${W}.orr-sw--jig .sx-sw__main { overflow:visible !important; }
${W}.orr-sw--jig .sx-sw__stage { flex:1 1 auto !important; min-height:0; }

/* ---- the fleet: words on a rail, the Hand at the ship on the stage ---------------------------- */
${W} .sx-sw__rail { ${PLAIN} }
${W} .sx-sw__rail .sx-seg { gap:0 22px !important; margin:0 0 14px !important; }
${W} .sx-sw__rail .sx-seg__btn { ${PLAIN} ${LABEL} min-height:0 !important; min-width:0 !important; height:auto !important; padding:4px 0 8px !important;
  font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .58) !important; }
${W} .sx-sw__rail .sx-seg__btn::before, ${W} .sx-sw__rail .sx-seg__btn::after { display:none !important; }
${W} .sx-sw__rail .sx-seg__btn.is-on { color:rgb(248 244 234) !important; background-image:linear-gradient(rgb(${BONE} / .9), rgb(${BONE} / .9)) !important;
  background-size:16px 2px !important; background-position:0 100% !important; background-repeat:no-repeat !important; }
${W} .sx-sw__rail .sx-seg__btn:is(:hover, :focus-visible) { color:rgb(${BONE} / .92) !important; outline:none !important; }
${W} .sx-sw__list { background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .22) 7px, rgb(${BONE} / .22) 8px, transparent 8px) !important; gap:2px !important; }
${W} .sx-sw-row { ${PLAIN} position:relative; padding:9px 4px 9px 28px !important; min-height:0 !important; height:auto !important; text-align:left; }
${W} .sx-sw-row::after { display:none !important; }
${W} .sx-sw-row::before { content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:50% !important; width:8px !important; height:1px !important;
  background:rgb(${BONE} / .38) !important; box-shadow:none !important; transform:none !important; clip-path:none !important; }
${W} .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true'])::before { left:2px !important; width:11px !important; height:14px !important;
  margin-top:-7px !important; ${HAND} background:var(--dp-hand, #f2b950) !important; filter:drop-shadow(0 0 5px rgb(242 185 80 / .55)); }
${W} .sx-sw__list:is(:focus-within, :hover) .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true'])::before { background:var(--dp-hand-hot, #ffd98c) !important;
  filter:drop-shadow(0 0 7px rgb(255 217 140 / .75)); }
${W} .sx-sw-row .k-row__name { font-size:14px !important; color:rgb(248 244 234) !important; }
${W} .sx-sw-row .k-row__sub { ${LABEL} font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-sw-row .sx-sw-row__flag { ${LABEL} font-size: 12px !important; letter-spacing:.18em !important; color:rgb(${BONE} / .8) !important; background:none !important; border:0 !important; }
${W} .sx-sw-row:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-row:is(:hover, :focus-visible) .k-row__name { color:rgb(255 250 240) !important; }

/* ---- the stage: the name, the systems called out as words on leaders -------------------------- */
${W} .sx-sw__name { color:rgb(248 244 234) !important; }
/* ui-polish-418: dock rename placeholder readable over lit stage */
${W} .sx-sw__nameEdit { ${PLAIN} display:block !important; width:min(340px, 100%) !important; margin-top:6px !important; padding:1px 0 5px !important;
  border-bottom:1px solid rgb(${BONE} / .3) !important; border-radius:0 !important;
  font-family:var(--dp-face-numeral, "Archivo") !important; font-size:14px !important; color:rgb(248 244 234) !important; caret-color:var(--dp-hand, #f2b950); }
${W} .sx-sw__nameEdit::placeholder { color:rgb(${BONE} / .72); text-shadow:0 1px 6px rgb(${POOL} / .7); opacity:1; }
${W} .sx-sw__nameEdit:hover { border-bottom-color:rgb(${BONE} / .62) !important; }
${W} .sx-sw__nameEdit:is(:focus, :focus-visible) { outline:none !important; border-bottom:2px solid var(--dp-hand, #f2b950) !important; padding-bottom:4px !important;
  background:linear-gradient(180deg, rgb(242 185 80 / .08), rgb(242 185 80 / 0) 7px) !important; }
${W} .sx-sw__nameEdit:is(:focus, :focus-visible)::placeholder { color:var(--dp-hand-dim, #8a6b3a); }
${W} .sx-sw__condition, ${W} .sx-sw__conditionVerb { ${LABEL} font-size: 12px !important; letter-spacing:.22em !important; color:rgb(${BONE} / .7) !important; }
${W} .sx-sw__blurb { color:rgb(${BONE} / .78) !important; }
${W} .sx-sw__camera .k-word { ${PLAIN} ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .55) !important; padding:3px 2px !important; min-height:0 !important; }
${W} .sx-sw__camera .k-word:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; }
${W} .sx-sw__dragcue { color:rgb(${BONE} / .5) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy { ${PLAIN} padding:0 !important; border-radius:0 !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy::before, ${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy::after { display:none !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy b { color:rgb(248 244 234) !important; font-size:12.5px !important; font-weight:600 !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy em { ${LABEL} font-style:normal !important; font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint.is-empty .sx-hardpoint__copy b { color:rgb(${BONE} / .78) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__reticle { ${PLAIN} width:9px !important; height:9px !important; border-radius:50% !important;
  border:1.5px solid rgb(248 244 234) !important; background:rgb(7 8 10 / .85) !important; box-shadow:0 0 0 2px rgb(7 8 10 / .6) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__leader path { stroke:rgb(${BONE} / .5) !important; stroke-width:1 !important; }
/* the Hand is on the chosen slot only */
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__copy b { color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__reticle { border-color:var(--dp-hand, #f2b950) !important;
  background:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__leader path { stroke:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw__slotfield .sx-hardpoint:focus-visible { outline:none !important; }
/* the six readings under the hull: a ledger line of caps and figures */
${W} .sx-sw__gauges { ${PLAIN} gap:0 26px !important; justify-content:center !important; flex-wrap:nowrap !important; white-space:nowrap; }
@media (max-width:1500px) {
  ${W} .sx-sw__gauges { gap:0 14px !important; }
  ${W} .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.14em !important; }
  ${W} .sx-sw-gauge .k-row__num { font-size:12px !important; }
  ${W}.orr-sw--jig .sx-sw__delta:not([hidden]) { font-size: 12px !important; gap:0 12px !important; }
}
${W} .sx-sw-rack .sx-sw-band__label > .k-38 { display:block; margin-top:3px; letter-spacing:.14em; }
${W} .sx-sw-band--presets .sx-sw-band__label > .k-38 { display:none !important; }
/* Keep the focused bid field's outline clear of its label on narrow station panes. */
${W} .sx-sw-lotdesk__bid label { display:inline-flex; align-items:center; gap:8px; }
${W} .sx-sw-lotdesk__bid input { width:120px; max-width:100%; }
${W} .sx-sw-gauge { ${PLAIN} padding:0 !important; min-height:0 !important; gap:8px !important; }
${W} .sx-sw-gauge .k-row__name { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-sw-gauge .k-row__num { font-size:13px !important; color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }

/* ---- the handling: a hairline card; the figures quieter; the bars as scales of light --------- */
/* ui-polish-404: the handling wears the promise-scale hairline card (1px bone ~18% / radius 10 /
   faint fill / padded), the grammar the flight sheet gave the same node in ui-polish-397 (#909) and
   the station series (#912-#915) gave the crown, dossier, factions and ledger readings. The dock
   shade-pool ::before stands down here, in this sheet only (stationTabsLayouts.js untouched).
   Densify radius 8 -> 6 and the padding on short / narrow bands. */
${W} .sx-sw__stats { ${PLAIN} position:relative; isolation:isolate; box-sizing:border-box;
  border:1px solid rgb(154 198 218 / .32) !important; border-radius:2px !important;
  background:
    linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .48) 28px 140px, rgb(158 220 233 / .14) 140px 100%) top left / 100% 2px no-repeat,
    repeating-linear-gradient(0deg, rgb(158 220 233 / .012) 0 1px, transparent 1px 3px),
    radial-gradient(120% 90% at 18% 0%, rgb(24 54 74 / .34), transparent 62%),
    linear-gradient(160deg, rgb(11 24 35 / .95) 0%, rgb(7 16 24 / .97) 100%) !important;
  box-shadow:inset 0 1px 0 rgb(208 238 250 / .14), inset 0 -2px 0 rgb(2 6 10 / .85), 0 12px 28px rgb(0 0 0 / .58) !important;
  padding:14px 16px; }
${W} .sx-sw__stats::before, ${W} .sx-sw__stats::after,
${W} .sx-sw__stats > .orr-extent:not(.orr-extent--foot),
${W} .sx-sw__stats > .orr-extent::before { content:none !important; display:none !important; }
@media (max-height:820px) { ${W} .sx-sw__stats { border-radius:2px !important; padding:12px 14px; } }
@media (max-width:820px) { ${W} .sx-sw__stats { border-radius:2px !important; } }
@media (max-width:760px) { ${W} .sx-sw__stats { border-radius:2px !important; } }
@media (max-height:600px) { ${W} .sx-sw__stats { padding:10px 12px; } }
@media (max-height:540px) { ${W} .sx-sw__stats { padding:9px 11px; } }
@media (max-height:460px) { ${W} .sx-sw__stats { border-radius:2px !important; padding:8px 10px; } }
@media (max-height:400px) { ${W} .sx-sw__stats { border-radius:2px !important; } }
@media (max-width:650px) { ${W} .sx-sw__stats { padding:12px 14px; } }
/* ---- the nameplate: recessed visor glass crest card hugging the hull's word ------------------ */
${W} .sx-sw__stage > .sx-sw__nameplate { isolation:isolate; box-sizing:border-box; width:fit-content; height:auto !important; bottom:auto !important; right:auto !important;
  border-image:none !important; clip-path:none !important;
  border:1px solid rgb(154 198 218 / .32) !important; border-radius:2px !important;
  background:
    linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .48) 28px 140px, rgb(158 220 233 / .14) 140px 100%) top left / 100% 2px no-repeat,
    linear-gradient(160deg, rgb(11 24 35 / .95) 0%, rgb(7 16 24 / .97) 100%) !important;
  box-shadow:inset 0 1px 0 rgb(208 238 250 / .14), 0 8px 22px rgb(0 0 0 / .55) !important;
  padding:11px 16px 7px !important; margin:6px 0 0 -17px !important; }
${W} .sx-sw__stage > .sx-sw__nameplate::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__stage > .sx-sw__nameplate { border-radius:2px !important; padding:10px 14px 6px !important; margin:6px 0 0 -15px !important; } }
@media (max-height:400px) { ${W} .sx-sw__stage > .sx-sw__nameplate { border-radius:2px !important; } }
@media (max-width:760px) { ${W} .sx-sw__stage > .sx-sw__nameplate { border-radius:2px !important; } }
@media (max-height:519px) { ${W} .sx-sw__stage > .sx-sw__nameplate { padding:8px 12px 5px !important; margin:4px 0 0 -13px !important; } }
@media (min-width:701px) and (max-width:1100px) and (max-height:800px) {
  ${W} .sx-sw__stage > .sx-sw__nameplate { border-radius:2px !important; padding:4px 8px 3px !important; margin:1px 0 0 -9px !important; }
}
${W} .sx-sw-bands { gap:0 clamp(28px, 3vw, 56px) !important; }
${W} .sx-sw-hero { ${PLAIN} padding:2px 0 8px !important; min-height:0 !important; text-align:left; }
${W} .sx-sw-hero::before, ${W} .sx-sw-hero::after { display:none !important; }
${W} .sx-sw-hero .k-hero__n { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 560 !important;
  font-weight:560 !important; font-size:clamp(24px, 2.6vh, 32px) !important; line-height:1 !important; letter-spacing:.01em !important; color:rgb(248 244 234) !important;
  text-transform:none !important; text-shadow:none !important; }
${W} .sx-sw-hero .k-hero__w { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; margin-top:6px; }
${W} .sx-sw-hero[data-band='condition'] { display:none !important; }
${W} .sx-sw-ghost { color:var(--dp-ice, #8fcbff) !important; }
${W} .sx-sw-hero:is(:hover, :focus-visible) .k-hero__n { color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw-hero:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-band__meta { color:rgb(${BONE} / .6) !important; }
${W} :is(.sx-sw-band__label, .sx-sw__stats .k-caps) { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-sw-bar { ${PLAIN} padding:6px 0 !important; min-height:0 !important; }
${W} .sx-sw-bar .k-row__name { font-size:12.5px !important; color:rgb(${BONE} / .8) !important; min-width:84px; }
${W} .sx-sw-bar .k-row__num { font-size:13px !important; color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }
${W} .sx-sw-bar__track { ${PLAIN} height:7px !important; width:200px !important;
  background:linear-gradient(rgb(${BONE} / .22), rgb(${BONE} / .22)) 0 50% / 100% 1px no-repeat,
    repeating-linear-gradient(90deg, rgb(${BONE} / .32) 0 1px, transparent 1px 20px) 0 50% / 100% 7px no-repeat !important; }
${W} .sx-sw-bar__track > .k-bar__fill { height:2px !important; top:50% !important; margin-top:-1px; background:rgb(248 244 234) !important; box-shadow:none !important; }
${W} :is(.sx-sw-preset, .sx-sw-chip) { ${PLAIN} ${LABEL} min-height:0 !important; height:auto !important; padding:4px 0 !important; font-size: 12px !important;
  letter-spacing:.18em !important; color:rgb(${BONE} / .8) !important; }
${W} :is(.sx-sw-preset, .sx-sw-chip)::after { display:none !important; }
${W} :is(.sx-sw-preset, .sx-sw-chip)::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} :is(.sx-sw-preset, .sx-sw-chip):is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
/* the screen's verbs: words with their notch; the one that commits rests in bone and lights amber */
${W} ~ .sx-sw-verbs, ${W} .sx-sw-verbs { ${PLAIN} gap:0 26px !important; }
${W} .sx-sw-verb { ${PLAIN} ${LABEL} min-height:0 !important; height:auto !important; padding:4px 0 !important; font-size: 12px !important; letter-spacing:.18em !important;
  color:rgb(${BONE} / .8) !important; }
${W} .sx-sw-verb::after { display:none !important; }
${W} .sx-sw-verb::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw-verb:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-sw-verb:disabled { color:rgb(${BONE} / .45) !important; }

/* ---- the chooser: hairline card; the compatible modules on the fleet's rail, the Hand at the one previewed ------ */
/* ui-polish-412: dock chooser wears the same hairline card as dock .sx-sw__stats / flight chooser
   (1px bone ~18% / radius 10 / padded). Settled pool under faint bone wash; foot feather mask
   stands down so bay glow no longer runs through the module list. Densify radius 8→6. Panel stays PLAIN. */
${W} .sx-sw__chooser { position:relative; isolation:isolate; box-sizing:border-box;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important;
  padding:12px 14px; }
${W} .sx-sw__chooser::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-height:519px) { ${W} .sx-sw__chooser { padding:10px 12px; } }
@media (max-width:560px) { ${W} .sx-sw__chooser { padding:12px 14px; } }
/* review261: on phones the dock panel is a ~262px scroller and the chooser (flex 0 1 auto, last child)
   shrank to a 26px sliver below the stage. v2: a sticky 240px chooser then sat over the lower half of
   the Tessera nameplate (the scroller cannot hold an 83px crest and a usable list at once). While
   choosing, the bay and its side plate stand down on phones and the chooser takes the whole scroller,
   its list scrolling inside; BACK (or a pick) brings the bay back. Nothing is drawn under the card. */
@media (max-width:560px) {
  ${W}.is-choosing > :is(.sx-sw__main, .sx-sw__side) { display:none !important; }
  ${W}.is-choosing > .sx-sw__chooser { position:relative; flex:1 1 auto; align-self:stretch; height:100%; min-height:0; max-height:none;
    overflow-y:auto; overscroll-behavior:contain;
    background:linear-gradient(rgb(236 230 216 / .025), rgb(236 230 216 / .025)), rgb(7 8 10) !important; }
}
/* ui-polish-412 fix: on short/mid desktops the dock chooser column is ~190px, so the 14px side pad
   clipped the "Remove <module>" verb; densify the side pad and let long verbs wrap inside the card. */
@media (min-width:561px) and (max-height:820px) { ${W} .sx-sw__chooser { padding-left:8px; padding-right:8px; } }
${W} .sx-sw__chooser .sx-chooser__unfit { white-space:normal !important; overflow-wrap:anywhere; text-align:left !important; max-width:100%; }
${W} .sx-chooser__panel { ${PLAIN} }
${W} .sx-chooser__head { margin:0 0 12px !important; padding:0 !important; }
${W} .sx-chooser__x { ${PLAIN} ${LABEL} min-height:0 !important; min-width:0 !important; height:auto !important; padding:3px 0 !important; font-size: 12px !important;
  letter-spacing:.06em !important; color:rgb(${BONE} / .75) !important; }
${W} .sx-chooser__x::after { display:none !important; }
${W} .sx-chooser__x::before { all:unset !important; content:"‹  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-chooser__x:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; }
${W} .sx-chooser__kicker { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; line-height:1.5 !important; color:rgb(${BONE} / .66) !important; margin:10px 0 2px !important; }
${W} .sx-chooser__head h3 { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(248 244 234) !important; }
${W} .sx-chooser__head h3 .k-38 { color:rgb(${BONE} / .6) !important; }
${W} .sx-chooser__unfit { ${PLAIN} ${LABEL} font-size: 12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important; padding:3px 0 !important; min-height:0 !important; }
${W} .sx-chooser__list { background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .22) 7px, rgb(${BONE} / .22) 8px, transparent 8px) !important; padding:0 !important; }
/* The phone station body is the scroller; the chooser list must not collapse inside it. */
@media (max-width:960px) {
  html:root[data-sf-mobile="1"] body #screens > .sx-berth.orr-station .sx-sw .sx-sw__chooser,
  html:root[data-sf-mobile="1"] body #screens > .sx-berth.orr-station .sx-sw .sx-chooser__panel,
  html:root[data-sf-mobile="1"] body #screens > .sx-berth.orr-station .sx-sw .sx-chooser__list {
    flex:none !important; height:auto !important; max-height:none !important; overflow:visible !important;
  }
  html:root[data-sf-mobile="1"] body #screens > .sx-berth.orr-station .sx-sw .sx-sw__chooser { padding-bottom:0 !important; -webkit-mask-image:none !important; mask-image:none !important; }
}
${W} .sx-modrow { ${PLAIN} display:block !important; position:relative; padding:9px 0 11px 26px !important; min-height:0 !important; height:auto !important; cursor:pointer; }
${W} .sx-modrow::after { display:none !important; }
${W} .sx-modrow::before { content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:17px !important; width:8px !important; height:1px !important;
  background:rgb(${BONE} / .38) !important; box-shadow:none !important; transform:none !important; clip-path:none !important; }
${W} .sx-modrow:is(:focus-within, :hover)::before { left:2px !important; top:11px !important; width:11px !important; height:14px !important;
  ${HAND} background:rgb(248 244 234) !important; }
${W} .sx-modrow:is(:focus-within, :hover)::before { background:var(--dp-hand, #f2b950) !important; }
${W} .sx-modrow:focus-visible { outline:none !important; }
${W} .sx-modrow .sx-modrow__body { display:flex !important; flex-direction:column; gap:4px; width:auto !important; min-width:0 !important; }
${W} .sx-modrow .sx-modrow__head { display:inline-flex !important; align-items:center !important; gap:10px; min-width:0; }
${W} .sx-modrow .sx-modrow__head > .sf-thumb, ${W} .sx-modrow .sx-modrow__head > .sf-paint-preview, ${W} .sx-modrow .sx-modrow__head > .sx-provmark { flex:none; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) { overflow-y:auto !important; padding-right:4px; scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .42) transparent; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) > .sx-chooser__list { flex:none !important; overflow:visible !important; height:auto !important; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) > .sx-chooser__kicker { margin-top:12px !important; }
${W} .sx-modrow :is(.sx-modrow__body, .sx-modrow__name, .sx-modrow__buy) { white-space:normal !important; overflow-wrap:anywhere; }
${W} .sx-modrow .sx-modrow__name { font-size:13.5px !important; font-weight:600; color:rgb(248 244 234) !important; }
${W} .sx-modrow .sx-modrow__name .sf-entity-link { text-decoration:none !important; background-image:none !important; color:inherit !important; }
${W} .sx-modrow :is(.k-good, .is-gain, .sx-modrow__chip.is-up) { color:var(--dp-ice, #8fcbff) !important; }
${W} .sx-modrow :is(.k-bad, .is-loss, .sx-modrow__chip.is-down) { color:rgb(143 203 255 / .7) !important; }
${W} .sx-modrow .sx-modrow__role { font-size: 12px !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-modrow .sx-modrow__metrics { font-size: 12px !important; color:rgb(${BONE} / .78) !important; }
${W} .sx-modrow .sx-modrow__meta { display:block !important; font-size: 12px !important; color:rgb(${BONE} / .7) !important; }
${W} .sx-modrow .sx-modrow__meta .sx-modrow__chip:first-of-type::before { content:"\\A"; white-space:pre; }
${W} .sx-modrow .k-38.sx-modrow__role { display:none !important; }
${W} .sx-modrow .sx-modrow__act { display:block !important; margin-top:5px; width:auto !important; }
${W} .sx-modrow .sx-modrow__buy { ${PLAIN} ${LABEL} display:inline-flex !important; align-items:baseline; gap:8px; min-height:0 !important; min-width:0 !important; height:auto !important;
  padding:2px 0 !important; font-size: 12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important; }
${W} .sx-modrow .sx-modrow__buy::after { display:none !important; }
${W} .sx-modrow .sx-modrow__buy::before { all:unset !important; content:"›" !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-modrow .sx-modrow__buy small { color:rgb(${BONE} / .7) !important; letter-spacing:.1em; }
${W} .sx-modrow .sx-modrow__buy:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-modrow .sx-modrow__buy:disabled { color:rgb(${BONE} / .45) !important; }
${W} .sx-modrow .sx-modrow__lock { font-size: 12px !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-modrow.is-locked .sx-modrow__name { color:rgb(${BONE} / .6) !important; }
${W} .sx-modrow.is-eq .sx-modrow__name::after { content:"  fitted"; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px;
  letter-spacing:.2em; text-transform:uppercase; color:rgb(${BONE} / .7); }

/* ---- the circuit: a hairline card; the core figure, the systems as readings ------------------ */
/* ui-polish-411: dock side wears the same hairline card as dock .sx-sw__stats / flight side
   (1px bone ~18% / radius 10 / padded). It sits over the stage foot and bay, so the card keeps a
   settled pool fill under the faint bone wash instead of the masked shade-pool, whose feathered
   edges let bay glow run through the circuit readings. Densify radius 8→6 on short/narrow,
   matching .sx-sw__stats. Existing padding stays (PLAIN does not reset it). */
${W} .sx-sw__side { ${PLAIN} position:relative; isolation:isolate; box-sizing:border-box;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important; }
${W} .sx-sw__side::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__side { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__side { border-radius:2px; } }
@media (max-width:820px) { ${W} .sx-sw__side { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__side { border-radius:2px; } }
${W} .sx-sw-circuit__identity { ${LABEL} font-size: 12px !important; letter-spacing:.22em !important; color:rgb(${BONE} / .72) !important; }
${W} .sx-sw-circuit__sub { color:rgb(${BONE} / .55) !important; text-transform:none; letter-spacing:.04em; }
/* the core borrows the side's padding: the dial's words ride past the drawing, so the box must be
   wider than the content column or the rail's clip eats the first and last letters */
${W} .sx-sw-circuit__core { position:relative; width:auto; height:118px; margin:6px -28px 10px !important; display:block !important; }
${W} .sx-sw-circuit__core .orr-power { position:absolute; inset:0; width:auto; height:auto; overflow:visible; }
${W} .orr-power path { fill:none; }
${W} .sx-sw-circuit__core .orr-power .orr-power__track { stroke:rgb(${BONE} / .2) !important; stroke-width:3; fill:none !important; }
${W} .orr-power__ticks { stroke:rgb(${BONE} / .42); stroke-width:1; }
${W} .orr-power__lit { stroke:rgb(248 244 234); stroke-width:3; }
${W} .orr-power__notch { stroke:rgb(7 8 10); stroke-width:2; }
${W} .orr-power.is-over .orr-power__lit { stroke:var(--dp-danger, #ff5038); }
${W} .orr-power__ghost { stroke:var(--dp-ice, #8fcbff); stroke-width:1.6; stroke-dasharray:4 3; }
${W} .orr-power__ghost.is-over { stroke:var(--dp-danger, #ff5038); }
/* the dial sits at 47.3% of the widened box (its viewBox pads left less than right): the number
   and the word centre on the dial, not the box */
${W} .sx-sw-circuit__core .k-hero__n { position:absolute; left:0; right:5.4%; top:44px; text-align:center; line-height:1 !important; }
${W} .sx-sw-circuit__core .k-hero__w { position:absolute; left:0; right:5.4%; top:88px; text-align:center; }
${W} .sx-sw-circuit__core .k-hero__n { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 500 !important;
  font-size:34px !important; color:rgb(248 244 234) !important; text-shadow:none !important; }
${W} .sx-sw-circuit__core .k-hero__w { ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; }
${W} :is(.sx-sw-flow, .sx-sw-rack__cell) { ${PLAIN} padding:5px 0 !important; min-height:0 !important; }
  /* the flow rows keep the Ladder's 26px left gutter: station.css draws the spine and the
     ::before tick inside it, and a flush-left row puts the name's first glyph under the tick. */
  ${W} .sx-sw-flow { padding-left:26px !important; }
${W} .sx-sw-flow { display:grid !important; grid-template-columns:minmax(0, 1fr) 84px 56px; align-items:baseline; column-gap:6px; }
${W} .sx-sw-flow .sx-sw-flow__copy { grid-column:1 / 3; display:flex !important; flex-direction:row !important; justify-content:space-between; align-items:baseline; gap:8px; min-width:0; }
${W} .sx-sw-flow .sx-sw-flow__copy > .k-row__sub { text-align:right; flex:none; font-variant-numeric:tabular-nums; white-space:nowrap !important; overflow:visible !important; text-overflow:clip !important; max-width:none !important; }
${W} .sx-sw-flow > .k-row__num { grid-column:3; text-align:right; }
${W} .sx-sw-rack { margin-top:16px !important; padding-top:12px !important; border-top:1px solid rgb(${BONE} / .14) !important; }
${W} .sx-sw-circuit__acts:has(.sx-sw-circuit__active) { display:none !important; }
${W} :is(.sx-sw-flow, .sx-sw-rack__cell) .k-row__name { font-size:13px !important; color:rgb(${BONE} / .85) !important; }
${W} :is(.sx-sw-flow, .sx-sw-rack__cell) .k-row__sub { font-size: 12px !important; color:rgb(${BONE} / .55) !important; }
${W} :is(.sx-sw-flow, .sx-sw-rack__cell) .k-row__num { color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }
${W} .sx-sw__side .k-t-fine, ${W} .sx-sw__side .k-sentence { color:rgb(${BONE} / .7) !important; }

/* ================================ ROUND 6 ==================================================== */
/* the ship's name: a word, never a link at rest */
${W} .sx-sw__name .sf-entity-link, ${W} .sx-sw-side__name .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; color:inherit !important; }
${W} :is(.sx-sw__name, .sx-sw-side__name) .sf-entity-link:is(:hover, :focus-visible) { text-decoration:underline 1px rgb(${BONE} / .45) !important; text-underline-offset:6px; outline:none !important; }
/* the hero numeral: top speed, thin and huge; the other figures stay readings */
${W} .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:clamp(44px, 5.4vh, 64px) !important; font-variation-settings:"wdth" 100, "wght" 300 !important; font-weight:300 !important;
  letter-spacing:-.01em !important; white-space:nowrap; }
${W}.orr-sw--jig .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:clamp(40px, 5vh, 58px) !important; }
${W} .sx-sw-hero[data-band='handling'] { grid-column:1 / -1; }
/* the screen's verbs: a footer row under the readings (the apron pins the rack after the stats);
   on the jig, where the readings stand in the left column, the verbs stand at that column's foot */
${W} .sx-sw-verbs { position:static !important; flex:0 0 auto !important; width:auto !important; display:flex !important; flex-direction:row !important; flex-wrap:wrap;
  gap:2px 18px !important; margin:8px 0 0 !important; max-width:none !important; }
${W}.orr-sw--jig .sx-sw-verbs { position:absolute !important; left:0 !important; top:auto !important; right:auto !important; bottom:24px !important; z-index:5; width:250px !important;
  flex-direction:column !important; align-items:flex-start !important; gap:6px !important; margin:0 !important; }
${W} .sx-sw-bands { display:flex !important; flex-wrap:wrap; gap:10px 28px !important; align-items:flex-end; }
${W}.orr-sw--jig .sx-sw-bands { display:grid !important; grid-template-columns:1fr 1fr; gap:10px 18px !important; align-items:end; }
${W}.orr-sw--jig .sx-sw__stats { width:250px !important; top:150px !important; max-height:calc(100% - 160px) !important; }
${W}.orr-sw--jig .sx-sw-bar { grid-template-columns:62px minmax(0, 1fr) auto; }
${W} .sx-sw-bar__track { height:9px !important; background:linear-gradient(rgb(${BONE} / .26), rgb(${BONE} / .26)) 0 50% / 100% 1px no-repeat,
  repeating-linear-gradient(90deg, rgb(${BONE} / .36) 0 1px, transparent 1px 10%) 0 50% / 100% 9px no-repeat !important; }
${W} .sx-sw-bar__track > .k-bar__fill { height:3px !important; margin-top:-1.5px; }
/* Keep the chooser's actions and description seated while the Hand moves between rows. */
${W} .sx-modrow { padding:7px 0 7px 26px !important; }
${W} .sx-modrow .sx-modrow__body { gap:2px; }
${W} .sx-modrow .sx-modrow__role:not(.k-38) { display:block !important; }
${W} .sx-modrow:is(:focus-within, :hover)::before { background:rgb(248 244 234) !important; }
${W} .sx-modrow .sx-modrow__meta .sx-modrow__chip:first-of-type::before { content:none !important; display:none !important; }
${W} .sx-modrow .sx-modrow__meta .sx-modrow__chips { display:block; margin-top:4px; }
${W} .sx-modrow .sx-modrow__meta .sx-modrow__chip { display:inline-block; margin-right:10px; }
${W} .sx-sw-verbs { align-self:flex-start !important; justify-content:flex-start !important; margin-left:0 !important; }
/* the live hull on the stage: its picture dissolves into the bay; no frame, no drag caption */
${W} .sx-sw__stage.is-live > .sx-sw__canvas { -webkit-mask-image:radial-gradient(ellipse 58% 60% at 50% 50%, #000 36%, transparent 74%); mask-image:radial-gradient(ellipse 58% 60% at 50% 50%, #000 36%, transparent 74%); }
${W} .sx-sw__stage > .sx-sw__dragcue { display:none !important; }
${W} .sx-sw__camera { gap:0 14px !important; }
${W} .sx-modrow .sx-modrow__buy.k-word--primary { color:var(--dp-hand, #f2b950) !important; font-size:12px !important; letter-spacing:.18em !important; }
${W} .sx-modrow .sx-modrow__buy.k-word--primary::before { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-modrow .sx-modrow__buy.k-word--primary small { color:rgb(255 217 140 / .85) !important; }
${W} .sx-modrow .sx-modrow__buy.k-word--primary:is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; text-shadow:0 0 18px rgb(255 217 140 / .45); }
${W} .sx-chooser__kicker { white-space:normal !important; max-width:100%; }
/* ui-polish-412: dock chooser foot feather stands down with the hairline card (mask + 48px pad removed). */
/* the picture on the stage: a rendered hull dissolves into the bay; no frame, no toolbar under it */
${W} .sx-sw__stage > .sx-sw__poster { -webkit-mask-image:radial-gradient(ellipse 60% 56% at 50% 52%, #000 38%, transparent 74%); mask-image:radial-gradient(ellipse 60% 56% at 50% 52%, #000 38%, transparent 74%); }
${W} .sx-sw__stage.has-poster:not(.is-live) > :is(.sx-sw__camera, .sx-sw__dragcue, .sx-sw__baylines) { display:none !important; }
/* For Sale: the reading is a ledger; the hull's name is the hero word, its price the figure */
${W} .sx-sw-side__name { display:block !important; margin:0 0 2px !important; font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125%; font-variation-settings:"wdth" 125, "wght" 800 !important;
  font-weight:800 !important; font-size:30px !important; letter-spacing:.005em !important; line-height:1 !important; text-transform:uppercase; color:rgb(248 244 234) !important; }
${W} .sx-sw-side__hero { ${PLAIN} padding:0 !important; margin:8px 0 14px !important; min-height:0 !important; text-align:left; display:block !important; }
${W} .sx-sw-side__hero::before, ${W} .sx-sw-side__hero::after { display:none !important; }
${W} .sx-sw-side__hero .k-hero__n { display:block; font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 300 !important;
  font-weight:300 !important; font-size:48px !important; line-height:1 !important; letter-spacing:-.01em !important; color:rgb(248 244 234) !important; text-transform:none !important; text-shadow:none !important; }
${W} .sx-sw-side__hero .k-hero__w { ${LABEL} display:block; font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; margin-top:6px; }
${W} .sx-spec { ${PLAIN} }
${W} .sx-spec > li { ${PLAIN} display:grid !important; grid-template-columns:96px minmax(0, 1fr); column-gap:14px; align-items:baseline; padding:6px 0 !important; min-height:0 !important; }
${W} .sx-spec > li > .k-row__name { ${LABEL} font-size: 12px !important; letter-spacing:.18em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-spec > li > .k-row__num { font-size:13px !important; color:rgb(248 244 234) !important; white-space:normal !important; text-align:left !important; justify-self:start; overflow:visible !important;
  text-overflow:clip !important; max-width:none !important; line-height:1.4; }
${W} .sx-buybar { ${PLAIN} margin-top:16px !important; }
${W} .sx-btn-ghost { ${PLAIN} ${LABEL} font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; padding:0 !important; }
/* the rack: two sockets on a short scale, a dashed ring where nothing is loaded */
${W} .sx-sw-rack { border-top:0 !important; margin-top:18px !important; padding-top:0 !important; }
${W} .sx-sw-rack__cells { display:flex !important; gap:0 22px !important; margin:6px 0 0 !important; }
${W} .sx-sw-rack__cell { ${PLAIN} display:flex !important; flex-direction:column; align-items:flex-start; gap:4px; padding:4px 0 !important; min-height:0 !important; cursor:pointer; width:auto !important; }
${W} .sx-sw-rack__cell::before { content:"" !important; display:block !important; position:static !important; width:16px !important; height:16px !important; border-radius:50% !important;
  border:1.4px dashed rgb(${BONE} / .6) !important; background:none !important; box-shadow:none !important; transform:none !important; clip-path:none !important; margin:0 !important; }
${W} .sx-sw-rack__cell.has-bomb::before { display:none !important; }
${W} .sx-sw-rack__cell.has-bomb { flex-direction:row !important; align-items:center !important; flex-wrap:wrap; gap:6px 8px; }
${W} .sx-sw-rack__cell.has-bomb .sx-sw-rack__copy { flex:1 1 auto; min-width:0; }
${W} .sx-sw-rack__cell:not(.is-empty)::before { border:5px solid rgb(248 244 234) !important; }
${W} .sx-sw-rack__cell::after { display:none !important; }
${W} .sx-sw-rack__cell .k-row__num { ${LABEL} order:-1; font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .55) !important; text-align:left; }
${W} .sx-sw-rack__cell .k-row__name { display:flex !important; flex-direction:column; font-size: 12px !important; }
${W} .sx-sw-rack__cell .k-row__sub { font-size: 12px !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible)::before { border-color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible) .k-row__name { color:var(--dp-hand-hot, #ffd98c) !important; }
/* the circuit: the dial says it all; the seven-row table and the instruction retire */
${W} .sx-sw-circuit__flows { display:none !important; }
${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:auto; height:150px; }
${W} .sx-sw-circuit__core .k-hero__n { top:60px; }
${W} .sx-sw-circuit__core .k-hero__w { top:104px; }
${W} .orr-power__sys { stroke:rgb(${BONE} / .42); stroke-width:1; }
${W} .orr-power__seg { fill:none; stroke:rgb(${BONE} / .2); stroke-width:2.5; }
${W} .orr-power__seg.is-fitted { stroke:rgb(248 244 234); }
${W} .orr-power__seg.is-stock { stroke:rgb(${BONE} / .7); }
${W} .orr-power__seg-bloom { fill:none; stroke:rgb(${BONE}); stroke-width:7; opacity:.18; }
${W} .orr-power__sys.is-fitted, ${W} .orr-power__sys.is-stock { stroke:rgb(248 244 234); stroke-width:1.4; }
${W} text.orr-power__syslabel { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px; letter-spacing:.06em; fill:rgb(${BONE} / .55); }
${W} text.orr-power__syslabel.is-fitted { fill:rgb(248 244 234); }
${W} text.orr-power__syslabel.is-stock { fill:rgb(${BONE} / .82); }
${W} .sx-sw-circuit__acts { margin-top:8px !important; }
@media (max-height:800px) {
  ${W}.orr-sw--jig .sx-sw__stats { top:132px !important; width:236px !important; max-height:calc(100% - 140px) !important; }
  /* a short screen: the verbs stand in a row at the stage's foot, left of the readings line */
  ${W}.orr-sw--jig .sx-sw-verbs { left:258px !important; bottom:40px !important; width:auto !important; flex-direction:row !important; gap:0 16px !important; }
  ${W}.orr-sw--jig .sx-sw__nameplate .sx-sw__blurb { display:none !important; }
  ${W}:not(.orr-sw--jig) .sx-sw__stage { flex:0 0 200px !important; min-height:200px !important; }
  ${W}:not(.orr-sw--jig) .sx-sw-verbs { margin-top:4px !important; }
  ${W} .sx-sw-band__meta, ${W} .sx-sw-band--presets { display:none !important; }
  ${W} .sx-sw-hero .k-hero__n { font-size:20px !important; }
  ${W} .sx-sw-hero[data-band='handling'] .k-hero__n, ${W}.orr-sw--jig .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:40px !important; }
  ${W} .sx-sw-bar { padding:3px 0 !important; }
  ${W} .sx-sw-hero { padding:0 0 4px !important; }
  ${W}.orr-sw--jig .sx-sw-bands { gap:6px 14px !important; }
  ${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:auto; height:130px; }
  ${W} .sx-sw-circuit__core .k-hero__n { top:50px; font-size:28px !important; }
  ${W} .sx-sw-circuit__core .k-hero__w { top:88px; }
  ${W} .sx-sw-side__name { font-size:24px !important; }
  ${W} .sx-sw-side__hero .k-hero__n { font-size:38px !important; }
  ${W} .sx-spec > li { padding:3px 0 !important; }
}

/* ================================ ROUND 7 ==================================================== */
/* the readouts: a ruled ladder in the right column, under the rack (one floor for every column) */
${W} .orr-sw-readouts.sx-sw__gauges { position:static !important; display:grid !important; grid-template-columns:1fr 1fr; gap:2px 22px !important; margin:18px 0 0 !important;
  padding:12px 0 0 !important; justify-content:start !important; white-space:normal; background:linear-gradient(90deg, rgb(${BONE} / .24), rgb(${BONE} / 0)) 0 0 / 100% 1px no-repeat !important; }
${W} .orr-sw-readouts .sx-sw-gauge { display:grid !important; grid-template-columns:1fr auto; column-gap:10px; padding:4px 0 !important; }
${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.14em !important; }
${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { font-size:13px !important; text-align:right; }
${W} .orr-sw-readouts .sx-sw-gauge .sx-sw-ghost { color:var(--dp-ice, #8fcbff) !important; }
/* the proposed fit reads on the readouts' ghosts and the dial; the separate line retires */
${W}.orr-sw--jig .sx-sw__stage .sx-sw__delta, ${W}.orr-sw--jig .sx-sw__stage .sx-sw__delta:not([hidden]) { display:none !important; }
${W} .orr-sw-jig { inset:0 !important; }
/* the core's word stands inside the dial's foot */
${W} .sx-sw-circuit__core .k-hero__w { top:98px; font-size: 12px !important; letter-spacing:.12em !important; }
/* the chooser: a scale with minor ticks; a bone tick (not a second Hand) on the row in hand */
${W} .sx-chooser__list > .sx-chooser__intent { padding-left:26px !important; margin:4px 0; color:rgb(${BONE} / .9) !important; }
${W} .sx-chooser__list { background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .24) 7px, rgb(${BONE} / .24) 8px, transparent 8px) 0 0 / 100% 100% no-repeat,
    repeating-linear-gradient(180deg, rgb(${BONE} / .2) 0 1px, transparent 1px 8px) 4px 0 / 4px 100% no-repeat !important; }
${W} .sx-modrow:is(:focus-within, :hover)::before { left:2px !important; top:16px !important; width:11px !important; height:2px !important; margin-top:0 !important; clip-path:none !important;
  background:rgb(248 244 234) !important; }
/* the Lamp Key on the primary verbs: the chooser's fit, and at rest the range */
${W} .sx-modrow .sx-modrow__buy.orr-lampkey { display:inline-flex !important; padding:0 22px 0 18px !important; min-height:38px !important; font-size:13px !important; letter-spacing:.14em !important;
  color:#1c1406 !important; background:none !important; background-image:none !important; text-shadow:none !important; margin-top:6px; }
/* the row's chevron rule resets the pseudo with all:unset, so the key's field is declared again here */
${W} .sx-modrow .sx-modrow__buy.orr-lampkey::before, ${W} .sx-sw-verb.orr-lampkey::before { all:unset !important; content:"" !important; display:block !important; position:absolute !important;
  inset:0 !important; z-index:-1 !important; background:var(--dp-hand, #f2b950) !important; clip-path:polygon(0 0, calc(100% - 13px) 0, 100% 13px, 100% 100%, 0 100%) !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey:not(:disabled):is(:hover, :focus-visible)::before, ${W} .sx-sw-verb.orr-lampkey:not(:disabled):is(:hover, :focus-visible)::before { background:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey:disabled::before, ${W} .sx-sw-verb.orr-lampkey:disabled::before { background:rgb(${BONE} / .3) !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey::after, ${W} .sx-sw-verb.orr-lampkey::after { display:block !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey > .orr-lampkey__word, ${W} .sx-sw-verb.orr-lampkey > .orr-lampkey__word { position:relative; z-index:1; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey small.k-38 { color:var(--dp-fin-lamp-ink, #1a1104) !important; opacity:1 !important; margin-left:6px; letter-spacing:0 !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey:is(:hover, :focus-visible) { color:var(--dp-fin-lamp-ink, #1a1104) !important; text-shadow:none !important; }
${W} .sx-sw-verb.orr-lampkey { display:inline-flex !important; padding:0 22px 0 18px !important; min-height:38px !important; font-size:12.5px !important; letter-spacing:.16em !important;
  color:#1c1406 !important; background:none !important; text-shadow:none !important; }
${W} .sx-sw-verb.orr-lampkey:is(:hover, :focus-visible) { color:#1c1406 !important; }
${W} .sx-sw-verb.orr-lampkey { position:relative !important; isolation:isolate; overflow:visible !important; }
${W} .sx-modrow .sx-modrow__buy.orr-lampkey { position:relative !important; isolation:isolate; overflow:visible !important; align-items:center !important; }
${W}.orr-sw--jig .sx-sw-verbs { gap:10px !important; }
/* a fit verb with nothing chosen says nothing: the nodes are the choice */
${W}.orr-sw--jig .sx-sw-verb[data-fit-action="fit-slot"]:disabled { display:none !important; }
${W}.sx-sw--buying .sx-sw-verb[data-fit-action="fit-slot"] { display:none !important; }
/* the hull spec lists one hardpoint per line */
${W} .sx-spec > li > .k-row__num { line-height:1.5; }
/* ui-polish-411: shade-pool deepen stands down with the hairline card (kept as a comment marker). */
${W} .sx-sw__side::before { content:none; display:none; }
@media (max-height:800px) {
  ${W} .orr-sw-readouts.sx-sw__gauges { grid-template-columns:1fr 1fr 1fr; gap:0 14px !important; margin-top:10px !important; padding-top:8px !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge { padding:2px 0 !important; }
  ${W} .sx-sw-verb.orr-lampkey { min-height:34px !important; font-size: 12px !important; }
}

/* ================================ ROUND 8 ==================================================== */
/* the readouts: one ruled ledger column (name left, figure right); a name never truncates */
${W} .orr-sw-readouts.sx-sw__gauges { grid-template-columns:1fr !important; gap:0 !important; width:100% !important; max-width:none !important; min-width:0 !important; }
${W} .orr-sw-readouts .sx-sw-gauge { grid-template-columns:auto minmax(0, 1fr) !important; column-gap:12px; padding:4px 0 !important; align-items:baseline !important; }
${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { overflow:visible !important; text-overflow:clip !important; white-space:nowrap !important; max-width:none !important; min-width:0; }
${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { justify-self:end; white-space:nowrap; }
/* For Sale: the hardpoints one per line; the rendered hull lit as an object on the jig, not a shadow in the bay */
${W} .sx-spec__hp { display:block; white-space:nowrap; }
${W} .sx-sw__stage > .sx-sw__poster { filter:brightness(1.32) contrast(1.06); }
${W} .sx-sw__stage.has-poster:not(.is-live)::before { content:""; position:absolute; left:14%; right:14%; top:14%; bottom:16%; z-index:0; pointer-events:none;
  background:radial-gradient(ellipse at 50% 56%, rgb(${BONE} / .15), rgb(${BONE} / .05) 42%, transparent 68%); }
@media (max-height:800px) {
  /* a 720-tall stage: six stacked cells in three columns; the dial and the rack close up to give them a floor */
  ${W} .orr-sw-readouts.sx-sw__gauges { grid-template-columns:1fr 1fr 1fr !important; gap:1px 10px !important; margin-top:8px !important; padding-top:5px !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge { grid-template-columns:1fr !important; padding:1px 0 !important; row-gap:0; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.12em !important; line-height:1.1; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { font-size:12px !important; justify-self:start; text-align:left; line-height:1.15; }
  ${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:auto; height:119px; }
  ${W} .sx-sw-circuit__core { margin:4px -28px !important; }
  ${W} .sx-sw-circuit__core .k-hero__n { top:45px; font-size:26px !important; }
  ${W} .sx-sw-circuit__core .k-hero__w { top:80px; }
  ${W} .sx-sw-rack { margin-top:8px !important; }
  ${W} .sx-sw-rack__cells { margin-top:4px !important; }
  ${W} .sx-sw-rack__cell.is-empty .k-row__sub { display:none !important; }
  /* For Sale at 720 tall: the hardpoints run inline and the handling closes up so the Buy key keeps its floor */
  ${W} .sx-spec__hp { display:inline; }
  ${W} .sx-spec__hp:not(:last-child)::after { content:" · "; color:rgb(${BONE} / .45); }
  ${W}.sx-sw--buying .sx-spec > li { padding:2px 0 !important; }
  ${W}.sx-sw--buying .sx-sw-bar { padding:2px 0 !important; }
  ${W}.sx-sw--buying .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:38px !important; }
  ${W}.sx-sw--buying .sx-sw-band__meta { display:none !important; }
}

/* ---- round 8b: the 720-tall readouts as two ledger columns (a ghost never pushes a column off the page) ---- */
@media (max-height:800px) {
  ${W} .orr-sw-readouts.sx-sw__gauges { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; gap:0 12px !important; padding-top:5px !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge { grid-template-columns:auto minmax(0, 1fr) !important; column-gap:8px; padding:2px 0 !important; align-items:baseline !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.12em !important; line-height:1.2; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { font-size: 12px !important; justify-self:end !important; text-align:right !important; line-height:1.2; white-space:nowrap; }
  ${W} .orr-sw-readouts .sx-sw-gauge .sx-sw-ghost { font-size: 12px !important; }
  /* a ghosted reading (18t → 20t) must still fit beside its name in a 114px cell */
  ${W} .orr-sw-readouts .sx-sw-gauge { column-gap:6px !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.1em !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { font-size: 12px !important; }
  /* the column's foot fade must not dim the last reading */
  ${W} .sx-sw__side { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 10px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 10px), transparent) !important; }
  /* For Sale at 720 tall: the price a little smaller, the spec tighter, the handling closes up under the render */
  ${W}.sx-sw--buying .sx-sw-side__hero .k-hero__n { font-size:32px !important; }
  ${W}.sx-sw--buying .sx-sw-side__hero { margin:6px 0 10px !important; }
  ${W}.sx-sw--buying .sx-spec > li > .k-row__num { line-height:1.3 !important; }
  ${W}.sx-sw--buying .sx-buybar { margin-top:8px !important; }
  ${W}.sx-sw--buying .sx-sw-bar { padding:0 !important; }
  ${W}.sx-sw--buying .sx-sw-hero { padding:0 0 4px !important; }
  ${W}.sx-sw--buying .sx-sw-bands { gap:6px 28px !important; }
}

${W} .orr-lampkey:disabled::after { display:block !important; }

/* ================================ ROUND 9 ==================================================== */
${SCROLL_EXTENT_CSS}
/* a fitted column wears no fold: the fade only stands over a list that overflows */
${W} .sx-sw__side, ${W} .sx-sw__stats { -webkit-mask-image:none !important; mask-image:none !important; }
/* The hull sheet column scrolls (≈590px of sheet in a ≈340px box at 900px tall) and said nothing about it: its
   last lines were simply cut. It now fades at the foot while more is below, and the fade closes as the scroll
   reaches the end, so the final line is never dimmed. Pure CSS (a scroll-driven animation of one length); a
   column that fits has no scroll timeline and keeps a fold of 0, and engines without the feature keep the cut. */
@property --sx-fold { syntax:"<length>"; inherits:false; initial-value:0px; }
@keyframes sx-fold-foot { 0%, 85% { --sx-fold:36px; } 100% { --sx-fold:0px; } }
@supports (animation-timeline: scroll()) {
  ${W} .sx-sw__stats { animation:sx-fold-foot linear both; animation-timeline:scroll(self block);
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - var(--sx-fold)), transparent) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - var(--sx-fold)), transparent) !important;
    /* the fold fades a foot of PADDING, never a sentence: at rest the last fact line used to dim
       mid-word and read as a cut (bench 2026-11-14), and the hairline scrollbar hid the fact that
       the column scrolls at all */
    padding-bottom:46px !important;
    scrollbar-color:rgb(${BONE} / .5) transparent; }
}
${W} .sx-sw__chooser[data-overflow="0"], ${W} .sx-sw__list[data-overflow="0"] { -webkit-mask-image:none !important; mask-image:none !important; }
/* For Sale: the price is the number; the stage's second title goes; the render sits on a contact shadow */
${W}.sx-sw--buying .sx-sw__stage > .sx-sw__nameplate { display:none !important; }
${W}.sx-sw--buying .sx-sw-side__hero .k-hero__n { font-size:clamp(56px, 7vh, 76px) !important; letter-spacing:-.02em !important; white-space:nowrap; }
${W}.sx-sw--buying .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:40px !important; }
${W} .sx-sw__stage.has-poster:not(.is-live)::after { content:""; position:absolute; left:26%; right:26%; bottom:20%; height:9%; z-index:0; pointer-events:none;
  background:radial-gradient(ellipse at 50% 50%, rgb(0 0 0 / .55), rgb(0 0 0 / .2) 55%, transparent 75%); }
/* one Lamp Key height; the price rides the Buy key as it rides Buy & Fit */
${W} .sx-buybar .orr-lampkey, ${W} .sx-buybar .sx-btn-primary.orr-lampkey { min-height:38px !important; padding:0 22px 0 18px !important; font-size:13px !important; letter-spacing:.14em !important; }
${W} .sx-buybar .orr-lampkey small { color:var(--dp-fin-lamp-ink, #1a1104) !important; margin-left:10px; font-size:12px; font-weight:650; }
/* an empty socket says nothing twice */
${W} .sx-sw-rack__cell.is-empty .k-row__sub { display:none !important; }
/* a name is ink; only a moving figure is ice */
${W} .orr-sw-node.is-preview .orr-sw-node__name { color:rgb(248 244 234) !important; }
${W} .orr-sw-node.is-preview .orr-sw-node__state { color:rgb(${BONE} / .62) !important; }
/* the hardpoint separator stays with its item, so a wrap starts on an item */
${W} .sx-spec__hp:not(:last-child)::after { content:none !important; }
@media (max-height:800px) {
  /* Save fit stays reachable at 720: the band folds to its verb */
  ${W} .sx-sw-band--presets { display:block !important; }
  ${W} .sx-sw-band--presets > .sx-sw-band__label, ${W} .sx-sw-band--presets .sx-sw-preset:not(.sx-sw-preset--save) { display:none !important; }
}

/* the readouts are a fitted column: no fold across the last row */
${W} .orr-sw-readouts { -webkit-mask-image:none !important; mask-image:none !important; }

/* ================================ ROUND 10 =================================================== */
/* the price fits its column against the widest catalogue price; never wider than the gutter */
${W}.sx-sw--buying .sx-sw-side__hero .k-hero__n { font-size:clamp(40px, 3.1vw, 60px) !important; }
/* the dial is bigger, its words at label size with the ticks; at 720 the ticks alone say it */
${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:240px; height:155px; }
${W} .sx-sw-circuit__core .k-hero__n { top:62px; }
${W} .sx-sw-circuit__core .k-hero__w { top:104px; }
/* the hardpoint list: inline with a separator only on a short screen; one per line otherwise, nothing dangling */
@media (max-height:800px) {
  ${W} .sx-spec__hp:not(:last-child)::after { content:"\\00a0\\b7 " !important; color:rgb(${BONE} / .45); }
  ${W} text.orr-power__syslabel { display:none; }
  ${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:184px; height:119px; }
  ${W} .sx-sw-circuit__core .k-hero__n { top:44px; }
  ${W} .sx-sw-circuit__core .k-hero__w { top:82px; }
}
/* an empty rack socket is its ring; the header already counts them */
${W} .sx-sw-rack__cell.is-empty .k-row__name { display:none !important; }
${W} .sx-sw-rack__cell.is-empty { flex-direction:row !important; align-items:center !important; gap:8px; }
/* a loss is dim bone with its sign; ice is the moving figure that gains */
${W} .sx-modrow :is(.k-bad, .is-loss, .sx-modrow__chip.is-down) { color:rgb(${BONE} / .62) !important; }
/* Focus highlights the value without changing the dimensions of adjacent controls. */
${W} .sx-modrow:focus-within .sx-modrow__metric:first-child b { color:rgb(248 244 234) !important; }
${W} .sx-modrow .sx-modrow__metric i { font-style:normal; }
/* the chooser's list runs to the rail on a short screen; the fold sits on its last visible row */
@media (max-height:800px) {
  /* The outer wrapper's 48px fade pad consumes this short viewport's list allocation. The list
     below is the real scroller and keeps its own fade/padding; reserve the full rail for it. */
  ${W} .sx-sw__chooser { height:100% !important; max-height:none !important; padding-bottom:0 !important; }
  ${W} .sx-chooser__list { flex:1 1 auto !important; min-height:0 !important; max-height:none !important; overflow:hidden auto !important; }
  /* The focused row can be much taller than the compact list while its Buy/lock action is in view.
     Keep the item name pinned in that list's own scrollport so nested action focus never loses the
     identity of the module being previewed. */
  ${W} .sx-modrow .sx-modrow__body { overflow:visible !important; }
  ${W} .sx-modrow__body > .sx-modrow__name { position:sticky !important; top:0 !important; z-index:2 !important;
    display:block !important; width:100% !important; box-sizing:border-box !important; padding:3px 0 4px !important;
    background:rgb(8 11 16 / .96) !important; }
  ${W} .sx-chooser__list[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important; }
  ${W} .sx-chooser__list[data-overflow="0"] { -webkit-mask-image:none !important; mask-image:none !important; }
  ${W} .sx-sw__chooser { -webkit-mask-image:none !important; mask-image:none !important; }
}
/* What you already own keeps its keys in view; the shop below takes what is left. */
${W} .sx-chooser__list--hold { flex:0 0 auto !important; max-height:46% !important; }
${W} .sx-chooser__list--hold .sx-modrow .sx-modrow__act { display:flex !important; flex-direction:row !important; gap:6px; width:100% !important; }
${W} .sx-chooser__list--hold .sx-modrow .sx-modrow__act .sx-modrow__buy { flex:1 0 auto !important; justify-content:center; width:auto !important; min-width:56px !important; min-height:30px !important; padding:0 6px !important; margin:0 !important; align-items:center !important; white-space:nowrap !important; }
/* For Sale: the stats stand under the render; at 720 the render fills the stage */
${W}.sx-sw--buying.orr-sw--jig .sx-sw__stats, ${W}.sx-sw--buying .sx-sw__stats { left:50% !important; right:auto !important; transform:translateX(-50%); top:auto !important; bottom:4% !important; width:min(520px, 80%) !important; max-height:none !important; }
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-sw__stage:not(.has-salering) > .sx-sw__poster { max-height:92% !important; height:92% !important; width:auto !important; max-width:none !important; }
  ${W}.sx-sw--buying .sx-sw__stats { bottom:2% !important; width:min(460px, 84%) !important; }
}
/* one width for the handling scales wherever they stand */
${W} .sx-sw-bands { display:grid !important; grid-template-columns:repeat(2, minmax(0, 200px)) !important; gap:10px 24px !important; align-items:end; }
${W} .sx-sw-bar { display:grid !important; grid-template-columns:62px minmax(0, 1fr) auto !important; align-items:center; column-gap:10px; }
/* the label floor at 720 is 11px: no tracked 8px caps */
@media (max-height:800px) {
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.08em !important; }
  ${W} .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.1em !important; }
  ${W} .sx-chooser__kicker { font-size: 12px !important; letter-spacing:.12em !important; }
  ${W} .sx-spec > li > .k-row__name { font-size: 12px !important; letter-spacing:.12em !important; }
  ${W} .sx-sw-side__hero .k-hero__w { font-size: 12px !important; letter-spacing:.14em !important; }
}

/* the dial's words stay inside the column: the dial sits a little left of its axis on a tall screen */
/* the side column takes the width the dial's words need on a tall screen; the dial sits near its axis */
@media (min-height:801px) { ${W} .sx-sw-circuit__core { margin-left:0 !important; } }
/* a short screen: the chosen module's sentence folds so its key stays above the fold */

/* ================================ ROUND 11 =================================================== */
/* the mode words carry no underline: weight says which is open */
${W} .sx-sw__mode .k-word::after, ${W} .sx-sw__modes .k-word::after, ${W} [data-sw-mode]::after, ${W} .sx-sw__hang > .k-words:first-child .k-word::after { display:none !important; }

/* ================================ ROUND 11b ================================================== */
/* the open mode word carries no bar under it: weight and light say which is open */
${W} .sx-sw__rail .sx-seg__btn.is-on { background-image:none !important; background:transparent !important; }
${W} .sx-sw__rail .sx-seg__btn { text-decoration:none !important; border-bottom:0 !important; }
/* For Sale at 720: the hardpoints run inline and WRAP; a clipped "1× I" is not a reading */
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-spec > li, ${W}.sx-sw--buying .sx-spec__hp { white-space:normal !important; }
  ${W}.sx-sw--buying .sx-spec > li { line-height:1.35 !important; }
}

@media (max-height:800px) { ${W}.sx-sw--buying .sx-sw-bar { display:none !important; } }

/* For Sale at 720: the hardpoints are inline blocks (they wrap between each other even with no spaces between them) */
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-spec__hp { display:inline-block !important; white-space:nowrap !important; margin:0 10px 2px 0 !important; }
  ${W}.sx-sw--buying .sx-spec__hp::after { content:none !important; }
  ${W}.sx-sw--buying .sx-spec > li > .k-row__num { white-space:normal !important; display:block !important; }
}

/* For Sale at 720: the hardpoints row takes the whole column — its label above, its values in two lines with dots */
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-spec > li:has(> .k-row__num > .sx-spec__hp) { display:block !important; padding:4px 0 2px !important; }
  ${W}.sx-sw--buying .sx-spec > li:has(> .k-row__num > .sx-spec__hp) > .k-row__name { display:block !important; margin-bottom:3px !important; }
  ${W}.sx-sw--buying .sx-spec > li:has(> .k-row__num > .sx-spec__hp) > .k-row__num { display:block !important; line-height:1.35 !important; }
  ${W}.sx-sw--buying .sx-spec__hp { display:inline !important; margin:0 !important; white-space:normal !important; }
  ${W}.sx-sw--buying .sx-spec__hp:not(:last-child)::after { content:"\\00a0\\00b7\\0020" !important; color:rgb(${BONE} / .45) !important; }
}

/* the value cell is a flex row under the kit: let it wrap, and let each hardpoint be its own item */
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-spec > li > .k-row__num { flex-wrap:wrap !important; row-gap:2px; column-gap:0; }
  ${W}.sx-sw--buying .sx-spec__hp { flex:none !important; }
}

/* the value cell took its text's natural width (441px in a 241px column): it is the column's width and wraps */
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-spec > li:has(> .k-row__num > .sx-spec__hp) > .k-row__num { width:auto !important; max-width:100% !important; min-width:0 !important; }
}

/* ================================ ROUND 12: one stage ring ==================================== */
${W} .sx-sw__stage > .sx-sw__salering { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:2; }
${W} .sx-sw__salering-ring { stroke:rgb(${BONE} / .32); }
${W} .sx-sw__salering-ticks { stroke:rgb(${BONE} / .22); }
${W} text.sx-sw__salering-cap { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-size: 12px; font-weight:650; letter-spacing:.22em; fill:rgb(${BONE} / .66); }
/* the glass under the hull for sale: the ship separates from the hangar; the old bone wash goes */
${W} .sx-sw__stage.has-salering.has-poster:not(.is-live)::before { left:0 !important; right:0 !important; top:0 !important; bottom:0 !important; z-index:1 !important;
  background:radial-gradient(circle at var(--sw-ring-x, 50%) var(--sw-ring-y, 50%), rgb(6 8 11 / .62) 0, rgb(6 8 11 / .58) calc(var(--sw-ring-r, 280px) - 30px), rgb(6 8 11 / 0) calc(var(--sw-ring-r, 280px) + 40px)) !important; }
${W} .sx-sw__stage.has-salering > .sx-sw__poster { z-index:1; -webkit-mask-image:none !important; mask-image:none !important; }
/* the view words are marks on the ring's upper arc; the current one lit */
${W} .sx-sw__stage.has-salering .sx-sw__camera { position:absolute !important; left:0 !important; top:0 !important; right:auto !important; bottom:auto !important; width:0; height:0; margin:0 !important; padding:0 !important; overflow:visible; display:block !important; z-index:3; }
${W} .sx-sw__stage.has-salering .sx-sw__camera > li { position:absolute; left:0; top:0; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { position:absolute; transform:translate(-50%, -50%); font-size: 12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .5) !important; white-space:nowrap; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera].is-current { color:rgb(248 244 234) !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera]::before { content:""; display:block; width:1.5px; height:8px; margin:0 auto 3px; background:rgb(${BONE} / .4); }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera].is-current::before { background:rgb(248 244 234); height:12px; }
/* the verbs' one home is seated by the screen under the ring; the rack carries no layout of its own there */
${W} .sx-sw-verbs { white-space:nowrap; }
/* the For Sale ladder folds its last rung when more hang below */
${W}.sx-sw--buying .sx-sw__list[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent) !important; }

/* a ghost for the worse is dim bone; ice is the gain's colour alone */
${W} .sx-sw-ghost.is-loss, ${W} .sx-sw-gauge .sx-sw-ghost.is-loss { color:rgb(146 143 135) !important; }

/* the glass under the hull for sale stands in every sale state, live render included */
${W} .sx-sw__stage.has-salering::before { content:""; position:absolute; left:0; right:0; top:0; bottom:0; z-index:1; pointer-events:none;
  background:radial-gradient(circle at var(--sw-ring-x, 50%) var(--sw-ring-y, 50%), rgb(6 8 11 / .62) 0, rgb(6 8 11 / .58) calc(var(--sw-ring-r, 280px) - 30px), rgb(6 8 11 / 0) calc(var(--sw-ring-r, 280px) + 40px)) !important; }
${W} .sx-sw__stage.has-salering > .sx-sw__canvas { z-index:1; }

/* For Sale: the stage stands full height (its readouts float over it), so the ring is the same dial the Fleet jig draws */
${W}.sx-sw--buying .sx-sw__stage { flex:1 1 auto !important; min-height:0 !important; height:auto !important; max-height:none !important; }

/* For Sale: the handling readouts float at the stage's lower left, clear of the ring, so the stage keeps its full height */
/* the For Sale readouts stand out of flow (so the stage keeps its full height); the screen seats them from the stage's box */
${W}.sx-sw--buying .sx-sw__stats { position:absolute !important; left:258px !important; right:auto !important; top:auto !important; bottom:14px !important; transform:none !important; width:220px !important; max-width:220px !important; z-index:3; }

${W} .sx-sw-side__hero .k-hero__n.orr-counter .orr-counter__digit { width:.56em; }

/* ================================ ROUND 13: the stage as instrument =========================== */
/* For Sale: the live hull alone on the ring's glass. The canvas is the dial's own square (the preview
   frames its hull to it), its black is lost in the glass under it, and its edge dissolves before the ring */
${W} .sx-sw__stage.has-salering > .sx-sw__canvas { inset:auto !important; left:calc(var(--sw-ring-x, 50%) - var(--sw-ring-r, 280px) * .93) !important; top:calc(var(--sw-ring-y, 50%) - var(--sw-ring-r, 280px) * .93) !important;
  width:calc(var(--sw-ring-r, 280px) * 1.86) !important; height:calc(var(--sw-ring-r, 280px) * 1.86) !important; mix-blend-mode:lighten;
  -webkit-mask-image:radial-gradient(circle closest-side, #000 calc(100% - 14px), transparent) !important; mask-image:radial-gradient(circle closest-side, #000 calc(100% - 14px), transparent) !important; }
/* the real-time hull is lit for a bay it no longer stands in: lifted to the render's exposure (the poster's own lift) */
${W} .sx-sw__stage.has-salering.is-live > .sx-sw__canvas { filter:brightness(1.6) contrast(1.04); }
/* the glass: full density out to the ring, gone 40px past it, in every sale state */
${W} .sx-sw__stage.has-salering::before, ${W} .sx-sw__stage.has-salering.has-poster:not(.is-live)::before {
  background:radial-gradient(circle at var(--sw-ring-x, 50%) var(--sw-ring-y, 50%), rgb(8 11 16 / .62) 0, rgb(8 11 16 / .62) var(--sw-ring-r, 280px), rgb(8 11 16 / 0) calc(var(--sw-ring-r, 280px) + 40px)) !important; }
/* the view marks: shown whenever a live hull exists or is on its way, the render still on the glass included */
${W} .sx-sw__stage.has-salering.has-viewmarks > .sx-sw__camera { display:block !important; visibility:visible !important; }
${W} .sx-sw__stage.has-salering:not(.has-viewmarks) > .sx-sw__camera { display:none !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { transform:none !important; translate:none !important; scale:none !important; line-height:1 !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera]::before { content:none !important; display:none !important; }
${W} .sx-sw__salering-mark { stroke:rgb(${BONE} / .5); }
${W} .sx-sw__salering-mark.is-current { stroke:rgb(248 244 234); }
/* the Fleet dial's caption where the jig could not engrave one */
${W} .sx-sw__stage > .sx-sw__fleetcap { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:2; }
${W} .sx-sw__fleetcap text.sx-sw__salering-cap, ${W} .sx-sw__salering text.sx-sw__salering-cap { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-size: 12px; font-weight:650; letter-spacing:.22em; fill:rgb(${BONE} / .66); }
@media (max-height:800px) {
  ${W} .sx-sw__fleetcap text.sx-sw__salering-cap, ${W} .sx-sw__salering text.sx-sw__salering-cap { font-size: 12px; letter-spacing:.18em; }
}
/* a short stage: the dial's foot, its caption and the verbs share 50px, so the jig's outer drifting ticks
   (which would cross the verb words) stand down there; the For Sale ring has none either */
@media (max-height:800px) { ${W} .orr-sw-jig .orr-drift { display:none !important; } }
/* one verb row in both modes: the words inline, centred on the dial by the screen */
${W}.orr-sw--jig .sx-sw-verbs, ${W}:not(.orr-sw--jig) .sx-sw-verbs { width:max-content !important; max-width:none !important; flex-direction:row !important; flex-wrap:nowrap !important;
  align-items:baseline !important; gap:0 18px !important; }
/* For Sale readouts: each pair on one line at the Fleet cell's size and width, their tops level */
${W}.sx-sw--buying .sx-sw-bands { grid-template-columns:96px 96px !important; column-gap:18px !important; align-items:start !important; }
${W}.sx-sw--buying .sx-sw-bands > .sx-sw-hero:not(:first-child) .k-hero__n { font-size:22px !important; line-height:1 !important; white-space:nowrap !important; }
${W}.sx-sw--buying .sx-sw-bands > .sx-sw-hero .k-hero__w { white-space:nowrap !important; }
@media (max-height:800px) {
  ${W}.sx-sw--buying .sx-sw__stats { padding-left:12px !important; padding-right:10px !important; }
  ${W}.sx-sw--buying .sx-sw-bands { grid-template-columns:max-content max-content !important; column-gap:16px !important; }
}
/* the handling scales end short of their values (the Fleet rule): the track fills its own column */
${W}.sx-sw--buying .sx-sw-bar__track { width:auto !important; min-width:0 !important; max-width:none !important; justify-self:stretch !important; }
/* the price stands once as the hero figure over the key: the key carries the verb alone */
${W} .sx-buybar .orr-lampkey small, ${W} .sx-buybar .sx-btn-primary small { display:none !important; }
/* the For Sale ladder's fold is one rung tall on a tall screen, so the last rung's title enters it */
@media (min-height:801px) {
  ${W}.sx-sw--buying .sx-sw__list[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 62px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 62px), transparent) !important; }
}

/* ================================ ROUND 14: a buying decision =================================== */
/* For Sale: the hull as readings against the one you fly. Each value carries yours as its ghost: ice where
   this hull gains, dim bone where it costs (the Weapon readouts' rule) */
${W} .sx-sw-side__class { ${LABEL} margin:5px 0 0 !important; font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-sw-read { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:14px 16px; margin:14px 0 0 !important; padding:0 !important; list-style:none !important; }
${W} .sx-sw-read__cell { display:flex; flex-direction:column; gap:4px; min-width:0; margin:0; padding:0; }
${W} .sx-sw-read__v { display:flex; align-items:baseline; gap:8px; white-space:nowrap; }
${W} .sx-sw-read__v b { font-family:var(--dp-face-display, "Archivo"); font-stretch:100%; font-variation-settings:"wdth" 100, "wght" 300; font-weight:300;
  font-size:24px; line-height:1; letter-spacing:-.005em; color:rgb(248 244 234); font-variant-numeric:tabular-nums; }
${W} .sx-sw-read__v b small { font-size:13px; margin-left:3px; color:rgb(${BONE} / .7); letter-spacing:.02em; }
${W} .sx-sw-read__ghost { font-style:normal; font-family:var(--dp-face-body, "Instrument Sans"); font-size:12.5px; letter-spacing:.02em; font-variant-numeric:tabular-nums; }
${W} .sx-sw-read__ghost.is-gain { color:var(--dp-ice, #8fcbff); }
${W} .sx-sw-read__ghost.is-loss { color:rgb(146 143 135); }
${W} .sx-sw-read__k { ${LABEL} font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-sw-read__vs { ${LABEL} margin:12px 0 0 !important; font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .56) !important; }
/* the hardpoints stand on the disc as sockets; their words stay here for a reader, and show where no disc is drawn */
${W} .sx-sw-read__hp { margin:12px 0 0 !important; font-size:12.5px; line-height:1.4; color:rgb(${BONE} / .8); }
${W} .sx-sw-read__hp .sx-spec__hp:not(:last-child)::after { content:"\\00a0\\00b7\\0020" !important; color:rgb(${BONE} / .45); }
${W}.sx-sw--buying:has(.sx-sw__stage.has-sockets) .sx-sw-read__hp { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; white-space:nowrap !important; margin:0 !important; }
@media (max-height:800px) {
  ${W} .sx-sw-read { gap:8px 14px; margin-top:10px !important; }
  ${W} .sx-sw-read__v b { font-size:20px; }
  ${W} .sx-sw-read__vs { margin-top:8px !important; }
}
/* the sockets on the disc: this hull's across the stroke, a socket your hull lacks in ice, yours as ghosts inside */
${W} .sx-sw__socket { stroke:rgb(${BONE} / .8); }
${W} .sx-sw__socket.is-gain { stroke:var(--dp-ice, #8fcbff); }
${W} .sx-sw__socket.is-ghost { stroke:rgb(${BONE} / .5); }
${W} text.sx-sw__socket-word { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-size: 12px; font-weight:650; letter-spacing:.2em; fill:rgb(${BONE} / .6); }
/* a Buy key that cannot be pressed: its own cut outline in bone, the verb dim inside, the reason under it */
${W} .sx-buybar [data-buyship]:disabled { position:relative !important; background:none !important; background-image:none !important; box-shadow:none !important; text-decoration:none !important;
  color:rgb(${BONE} / .55) !important; border-color:transparent !important; opacity:1 !important; filter:none !important; cursor:default; }
${W} .sx-buybar [data-buyship]:disabled::before, ${W} .sx-buybar [data-buyship]:disabled::after { content:none !important; display:none !important; }
${W} .sx-buybar [data-buyship] > .sx-buykey__rim { position:absolute; overflow:visible; pointer-events:none; }
${W} .sx-buybar [data-buyship] > .sx-buykey__rim path { fill:none; stroke:rgb(${BONE} / .42); stroke-width:1; vector-effect:non-scaling-stroke; }
${W} .sx-buybar.is-blocked { flex-direction:column !important; flex-wrap:nowrap !important; align-items:flex-start !important; gap:9px !important; }
${W} .sx-buybar__why { ${LABEL} list-style:none; margin:0 !important; padding:0 !important; font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .66) !important; }
${W} .sx-buybar__why::before, ${W} .sx-buybar__why::after { content:none !important; display:none !important; }
/* a scrolled ladder folds its head as its foot folds; the spine and its thumb stay lit */
${W}.sx-sw--buying .sx-sw__list[data-overflow="1"][data-fold-foot="0"][data-fold-head="0"] { -webkit-mask-image:none !important; mask-image:none !important; }
${W}.sx-sw--buying .sx-sw__list[data-overflow="1"][data-fold-head="1"][data-fold-foot="1"] {
  -webkit-mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent) !important;
  mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent) !important; }
${W}.sx-sw--buying .sx-sw__list[data-overflow="1"][data-fold-head="1"][data-fold-foot="0"] {
  -webkit-mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 40px) !important;
  mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 40px) !important; }
@media (min-height:801px) {
  ${W}.sx-sw--buying .sx-sw__list[data-overflow="1"][data-fold-head="1"][data-fold-foot="1"] {
    -webkit-mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 62px, #000 calc(100% - 62px), transparent) !important;
    mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 62px, #000 calc(100% - 62px), transparent) !important; }
  ${W}.sx-sw--buying .sx-sw__list[data-overflow="1"][data-fold-head="1"][data-fold-foot="0"] {
    -webkit-mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 62px) !important;
    mask-image:linear-gradient(90deg, #000 24px, transparent 24px), linear-gradient(180deg, transparent 0, #000 62px) !important; }
}
/* Fleet on a tall screen: the six figures as readings, each value over its word, two to a row */
@media (min-height:801px) {
  ${W} .orr-sw-readouts.sx-sw__gauges { grid-template-columns:repeat(2, minmax(0, 1fr)) !important; gap:14px 16px !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge { display:flex !important; flex-direction:column-reverse !important; align-items:flex-start !important; justify-content:flex-end !important; gap:4px !important; padding:0 !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__num { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100%; font-variation-settings:"wdth" 100, "wght" 300 !important; font-weight:300 !important;
    font-size:22px !important; line-height:1 !important; text-align:left !important; justify-self:start !important; color:rgb(248 244 234) !important; white-space:nowrap; }
  ${W} .orr-sw-readouts .sx-sw-gauge .k-row__name { font-size: 12px !important; letter-spacing:.16em !important; }
  ${W} .orr-sw-readouts .sx-sw-gauge .sx-sw-ghost { font-family:var(--dp-face-body, "Instrument Sans") !important; font-variation-settings:normal !important; font-weight:400 !important; font-size:12.5px !important; margin-left:7px; }
}

/* ================================ ROUND 15: weight, and the turn ================================= */
/* nothing on the stage is a wire: the rings are bands under an edge, the ticks carry weight, values are lit */
${W} .sx-sw__salering { --orr-w-band:7px; --orr-band-a:.09; --orr-edge-a:.5; }
${W} .sx-sw__salering .sx-sw__salering-ring { stroke:rgb(${BONE} / .5); stroke-width:1.5px; }
${W} .sx-sw__salering .sx-sw__socket { stroke:rgb(${BONE} / .85); }
${W} .sx-sw__salering .sx-sw__socket.is-ghost { stroke:rgb(${BONE} / .5); }
${W} .sx-sw__salering .sx-sw__socket.is-gain { stroke:var(--dp-ice, #8fcbff); }
/* the grip: the ring lifts under the pointer and while it turns */
${W} .sx-sw__stage > .sx-sw__turn { display:none; }
${W} .sx-sw__stage.has-salering > .sx-sw__turn { display:block; position:absolute; z-index:2; border-radius:50%; background:transparent; cursor:grab; touch-action:none;
  left:calc(var(--sw-ring-x, 50%) - var(--sw-ring-r, 280px) - 18px); top:calc(var(--sw-ring-y, 50%) - var(--sw-ring-r, 280px) - 18px);
  width:calc(var(--sw-ring-r, 280px) * 2 + 36px); height:calc(var(--sw-ring-r, 280px) * 2 + 36px); }
${W} .sx-sw__stage.is-turning > .sx-sw__turn { cursor:grabbing; }
${W} .sx-sw__stage:has(> .sx-sw__turn:hover) > .sx-sw__salering, ${W} .sx-sw__stage.is-turning > .sx-sw__salering { --orr-band-a:.17; --orr-edge-a:.7; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { transition:none !important; }
/* a view word is light alone: no underline, rule or box under it (the lit mark on the ring says which) */
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera]::after { content:none !important; display:none !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { text-decoration:none !important; border:0 !important; box-shadow:none !important; background:none !important; background-image:none !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera].is-current { color:rgb(252 249 240) !important; }
/* the live hull re-centres after a turn without a jump */
${W} .sx-sw__stage.has-salering > .sx-sw__canvas { transition:translate .26s cubic-bezier(.2, .8, .2, 1), opacity .6s linear; }
${W.replace('html body', 'html.sf-reduce-motion body')} .sx-sw__stage.has-salering > .sx-sw__canvas { transition:none; }
/* the Fleet jig: its ring stands on a band (drawn under it by the screen), its scale and leaders carry weight,
   each socket sits in a soft bone halo */
${W} .orr-sw-jig > .sx-sw__jigband { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; --orr-w-band:7px; --orr-band-a:.1; }
${W} .orr-sw-jig .orr-hull__dial > path.orr-rest { stroke:rgb(${BONE} / .52) !important; stroke-width:1.5px !important; }
${W} .orr-sw-jig .orr-hull__dial > path.orr-faint { stroke:rgb(${BONE} / .42) !important; stroke-width:1.5px !important; }
${W} .orr-sw-jig .orr-hull__dial .orr-drift path { stroke-width:1.5px !important; }
${W} .orr-sw-jig path.orr-hull__leader { stroke-width:1.5px !important; }
${W} .orr-sw-jig path.orr-hi:not(.orr-hull__leader) { stroke-width:2px !important; }
${W} .orr-sw-jig .orr-hull__node .orr-hull__ring { stroke-width:2px !important; }
${W} .orr-sw-jig .orr-hull__node:not(.is-lit) .orr-hull__glow { stroke:rgb(${BONE}) !important; opacity:.1 !important; }
/* the fit dial: band, edge, weighted scale, the draw lit with its bead */
${W} .orr-power__band { fill:none; stroke:rgb(${BONE} / .09); stroke-width:8px; }
${W} .sx-sw-circuit__core .orr-power .orr-power__track { stroke:rgb(${BONE} / .46) !important; stroke-width:1.5px !important; }
${W} .orr-power__ticks { stroke:rgb(${BONE} / .5) !important; stroke-width:1.5px !important; }
${W} .orr-power__lit { stroke-width:3.5px !important; }
${W} .orr-power__lit-bloom { fill:none; stroke:rgb(255 240 214 / .24); stroke-width:11px; }
${W} .orr-power.is-over .orr-power__lit-bloom { stroke:rgb(255 80 56 / .24); }
${W} .orr-power__bead { fill:rgb(252 249 240); } ${W} .orr-power__bead-bloom { fill:rgb(255 240 214 / .26); }
${W} .orr-power__sys { stroke-width:1.5px !important; }
/* the handling scales: a luminous band with an edge and weighted ticks; the value lit over its bloom, a bead at its end */
${W} .sx-sw-bar__track { position:relative !important; overflow:visible !important; height:9px !important; border-radius:2px !important;
  background:linear-gradient(rgb(${BONE} / .46), rgb(${BONE} / .46)) 0 50% / 100% 1.5px no-repeat,
    repeating-linear-gradient(90deg, rgb(${BONE} / .42) 0 1.5px, transparent 1.5px 10%) 0 50% / 100% 9px no-repeat,
    rgb(${BONE} / .085) !important; }
${W} .sx-sw-bar__track > .k-bar__fill { position:absolute !important; left:0 !important; top:50% !important; height:3.5px !important; margin-top:-1.75px !important; border-radius:2px;
  background:rgb(248 244 234) !important; overflow:visible !important; }
${W} .sx-sw-bar__track > .k-bar__fill::before { content:""; position:absolute; left:-2px; right:-2px; top:50%; height:11px; margin-top:-5.5px; border-radius:2px;
  background:rgb(255 240 214 / .24); translate:none; scale:none; pointer-events:none; }
${W} .sx-sw-bar__track > .k-bar__fill::after { content:""; position:absolute; right:-4px; top:50%; width:8px; height:8px; margin-top:-4px; border-radius:50%;
  background:rgb(252 249 240); box-shadow:0 0 0 4px rgb(255 240 214 / .26); translate:none; scale:none; pointer-events:none; }
/* the ladders: the spine is a band under an edge, each rung's tick carries weight */
${W} .sx-sw__list { background:linear-gradient(90deg, transparent 4px, rgb(${BONE} / .085) 4px, rgb(${BONE} / .085) 11px, transparent 11px),
  linear-gradient(90deg, transparent 6.75px, rgb(${BONE} / .46) 6.75px, rgb(${BONE} / .46) 8.25px, transparent 8.25px) !important; }
${W} .sx-sw-row:not(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true'])::before { height:1.5px !important; margin-top:-.75px !important; background:rgb(${BONE} / .52) !important; }
${W} .sx-chooser__list { background:linear-gradient(90deg, transparent 4px, rgb(${BONE} / .085) 4px, rgb(${BONE} / .085) 11px, transparent 11px) 0 0 / 100% 100% no-repeat,
  linear-gradient(90deg, transparent 6.75px, rgb(${BONE} / .46) 6.75px, rgb(${BONE} / .46) 8.25px, transparent 8.25px) 0 0 / 100% 100% no-repeat,
  repeating-linear-gradient(180deg, rgb(${BONE} / .3) 0 1.5px, transparent 1.5px 8px) 4px 0 / 4px 100% no-repeat !important; }
${W} .sx-modrow:not(:focus-within, :hover)::before { height:1.5px !important; background:rgb(${BONE} / .52) !important; }
/* the bomb rack's sockets: a 2px ring, not a hairline */
${W} .sx-sw-rack__cell.is-empty::before { border:2px dashed rgb(${BONE} / .62) !important; }
/* a disabled key's outline carries the weight of an edge */
${W} .sx-buybar [data-buyship] > .sx-buykey__rim path { stroke-width:1.5px !important; stroke:rgb(${BONE} / .5) !important; }
/* the readings need no rule over them */
@media (min-height:801px) { ${W} .orr-sw-readouts.sx-sw__gauges { background:none !important; } }
@media (max-height:800px) { ${W} .orr-sw-readouts.sx-sw__gauges { background:linear-gradient(90deg, rgb(${BONE} / .3), rgb(${BONE} / 0)) 0 0 / 100% 1.5px no-repeat !important; } }

/* ================================ ROUND 16: a bezel with a body ================================ */
/* the For Sale ring is a bezel you grip: a band with a body (lum ~70 at rest, ~100 under the pointer, ~130 while
   it turns), edged at both radii, its scale cut across it (dark notches, bright majors) */
${W} .sx-sw__salering { --bezel-a:.27; --bezel-edge-a:.58; }
${W} .sx-sw__stage:has(> .sx-sw__turn:hover) > .sx-sw__salering { --bezel-a:.40; --bezel-edge-a:.72; }
${W} .sx-sw__stage.is-turning > .sx-sw__salering { --bezel-a:.53; --bezel-edge-a:.82; }
${W} :is(.sx-sw__salering, .sx-sw__jigband) .sx-sw__bezel-band { fill:none; stroke:rgb(${BONE} / var(--bezel-a, .27)); stroke-linecap:butt; }
${W} :is(.sx-sw__salering, .sx-sw__jigband) .sx-sw__bezel-edge { fill:none; stroke:rgb(${BONE} / var(--bezel-edge-a, .58)); stroke-width:1.5px; }
${W} .sx-sw__salering .sx-sw__bezel-edge.sx-sw__salering-ring { stroke:rgb(${BONE} / var(--bezel-edge-a, .58)); stroke-width:1.5px; }
${W} .sx-sw__salering .sx-sw__bezel-notch { fill:none; stroke:rgb(4 6 9 / .8); stroke-width:1.5px; }
${W} .sx-sw__salering .sx-sw__bezel-major { fill:none; stroke:rgb(252 249 240 / .95); stroke-width:2px; }
${W} .sx-sw__salering .sx-sw__bezel-index { fill:none; stroke:rgb(240 236 226); stroke-width:2px; stroke-linecap:butt; }
${W} .sx-sw__salering .sx-sw__bezel-index.is-detent { stroke:rgb(255 252 244); stroke-width:3.5px; filter:drop-shadow(0 0 3px rgb(255 240 214 / .9)); }
/* the view words ride inside the band, turned along it (the current one is light, not a fill: see round 17) */
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { transform:var(--vw-rot, none) !important; translate:none !important; scale:none !important; transform-origin:50% 50% !important;
  font-size: 12px !important; font-weight:600 !important; font-variation-settings:"wdth" 112, "wght" 600 !important; letter-spacing:.16em !important; line-height:1 !important;
  padding:2px 3px !important; color:rgb(250 247 238 / .96) !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera]:is(:hover, :focus-visible):not(.is-current) { color:rgb(255 253 246) !important; }
@media (max-height:800px) {
  ${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { font-size: 12px !important; letter-spacing:.12em !important; padding:1px 2px !important; }
}
/* the jig's bearing numerals would sit under the bezel's inner edge: the band's own scale carries the bearing */
${W} .orr-sw-jig text.orr-hull__bearing { display:none !important; }
/* the hand-over: poster and live hull cross-fade in 180 ms, the live hull graded like the poster */
${W} .sx-sw__stage.has-salering > .sx-sw__canvas, ${W} .sx-sw__stage.has-salering > .sx-sw__poster { transition:opacity 180ms linear !important; }
${W.replace('html body', 'html.sf-reduce-motion body')} .sx-sw__stage.has-salering > .sx-sw__canvas, ${W.replace('html body', 'html.sf-reduce-motion body')} .sx-sw__stage.has-salering > .sx-sw__poster { transition:none !important; }
${W} .sx-sw__stage.has-salering > .sx-sw__poster { filter:brightness(1.14) contrast(1.04) !important; }
/* the fit dial's unlit capacity has a body too */
${W} .orr-power__band { stroke:rgb(${BONE} / .21) !important; }
/* the handling scales are readings, not sliders: a square band, the lit fill ending in a 2px bright head */
${W} .sx-sw-bar__track { border-radius:0 !important; }
${W} .sx-sw-bar__track > .k-bar__fill { border-radius:0 !important; background:rgb(236 230 216 / .78) !important; }
${W} .sx-sw-bar__track > .k-bar__fill::before { content:none !important; display:none !important; }
${W} .sx-sw-bar__track > .k-bar__fill::after { right:-1px !important; top:50% !important; width:2px !important; height:9px !important; margin-top:-4.5px !important; border-radius:0 !important;
  background:rgb(255 252 244) !important; box-shadow:none !important; }
/* ============================ ROUND 17: the current view is light, not a fill ============================ */
/* the other two words sit at the socket words' level, held to 4.5:1 on the band (lum ~180 on 69); the current
   word is lit on the band (~250); its stretch is closed by two lit end ticks and the index over it (~236) */
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera] { color:rgb(184 180 170) !important; }
${W} .sx-sw__stage.has-salering .sx-sw__camera [data-camera].is-current { color:rgb(252 249 240) !important; }
${W} .sx-sw__salering .sx-sw__bezel-end { fill:none; stroke:rgb(240 236 226); stroke-width:2px; stroke-linecap:butt; }
/* the fit dial's legend stands under the dial's foot: at the 12px floor it no longer fits between the WEAPON and
   THRUSTERS words at the arc's two ends (a short stage shows no words round the arc and keeps it inside) */
@media (min-height:801px) { ${W} .sx-sw-circuit__core .k-hero__w { top:auto; bottom:0; } }
/* Hull thumbnail, name/role copy, and price or active flag on the fleet rail. */
${W} .sx-sw-row { display:grid; grid-template-columns:30px minmax(0,1fr); column-gap:10px; row-gap:3px; align-items:center; }
${W} .sx-sw-row > .sx-sw-row__thumb { grid-column:1; grid-row:1 / span 2; align-self:center; }
${W} .sx-sw-row > .sx-sw-row__body { grid-column:2; grid-row:1; display:block; min-width:0; }
${W} .sx-sw-row .sx-sw-row__name, ${W} .sx-sw-row .sx-sw-row__sub { display:block; white-space:normal; overflow-wrap:anywhere; }
${W} .sx-sw-row > .k-row__num { grid-column:2; grid-row:2; justify-self:start; white-space:normal; overflow-wrap:anywhere; }
${W} .sx-sw-row .k-row__sub { letter-spacing:.1em !important; }
/* Fleet on a tall stage: both side columns stand on the same foot as the verb row under the dial. The hull's
   readings (left) and the rack and readouts (right) sit down on it; the roster and the fit dial keep the top line */
@media (min-height:960px) {
  ${W}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats { top:auto !important; bottom:22px !important; }
  ${W}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__side > .sx-sw-circuit { display:flex; flex-direction:column; min-height:100%; }
  ${W}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__side > .sx-sw-circuit > .sx-sw-rack { margin-top:auto !important; }
}

/* the exploded schematic: the module riding its leader out of the socket */
${W} .orr-sw-jig > .sx-sw__explode { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:6; }
/* round 17: the part itself, not a token: the module's own glyph (30 px) cut out of the schematic by a dark
   halo of its own strokes (no disc behind it), its name riding the leader beside it */
${W} .sx-sw__explode .sx-sw__module-halo, ${W} .sx-sw__explode .sx-sw__module-halo * { fill:none !important; stroke:rgb(4 6 9 / .94) !important; stroke-width:6px !important; opacity:1 !important; stroke-dasharray:none !important; }
${W} .sx-sw__explode .sx-sw__module-ink { color:rgb(236 232 222); }
${W} .sx-sw__explode .sx-sw__module-ink * { fill:none; stroke:currentColor; stroke-width:2px; }
${W} .sx-sw__explode .sx-sw__module-glyph * { vector-effect:non-scaling-stroke; }
${W} .sx-sw__explode.is-seated .sx-sw__module-ink { color:rgb(252 249 240); }
${W} .sx-sw__explode.is-empty .sx-sw__module-ink { color:rgb(206 202 192); }
${W} .sx-sw__explode.is-empty .sx-sw__module-ink * { stroke-dasharray:2 2.2; }
${W} .sx-sw__explode .sx-sw__module-name { font-family:var(--dp-face-label, "Archivo"); font-size:12px; font-weight:650; font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650;
  letter-spacing:.12em; fill:rgb(236 232 222); paint-order:stroke; stroke:rgb(4 6 9 / .94); stroke-width:4px; stroke-linejoin:round; opacity:var(--explode-out, 1); }

/* a berth under ~700px cannot host the pinned composition: the readouts column pinned over the
   stage and the verb rack fixed under the dial both need a wide stage — at phone widths they print
   on each other and reach off the frame (D112). Stack the instrument instead: the stage keeps a
   hero share, the readouts flow beneath it in document order, and the verb rack wraps on its own
   row. (The seatVerbs/seatSaleStats pins hand the seat back to these rules once the stage is too
   narrow to hold them — inline !important beats the sheet, so the bail lives in the JS.) */
@media (max-width:899px) {
  /* the stacked berth gives the panel a scrolling column and its rows size to content — but
     the jig's every child is absolute, so the min-height:0 flex seat collapses the stage to
     nothing and the slot callouts all pile at the origin (REV-D112: 701–899, worst at a short
     window where the crown leaves the panel ~150px). Give the stage the same floor the
     jig-less rules carry (orbital 380px); the panel scrolls the instrument whole. */
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage { min-height:380px !important; }
}
@media (max-width:700px) {
  ${W}.orr-sw--jig .sx-sw__main { overflow:auto !important; }
  /* the For Sale readouts pin absolute at left:258px in EVERY jig state (jig-less included),
     so the buying column joins the stack at phone widths whatever the hull mode */
  /* static would work for the stack, but the stats' ::before shade pool resolves its containing
     block against the nearest positioned ancestor — relative keeps the pool stats-sized instead
     of splashing a whole-tab glow (review). */
  ${W}.orr-sw--jig .sx-sw__stats, ${W}.sx-sw--buying .sx-sw__stats { position:relative !important; left:auto !important; top:auto !important; right:auto !important; bottom:auto !important;
    transform:none !important; width:auto !important; max-width:none !important; max-height:none !important; }
  ${W}.orr-sw--jig .sx-sw-verbs, ${W}:not(.orr-sw--jig) .sx-sw-verbs { position:static !important; width:auto !important; max-width:100% !important;
    flex-wrap:wrap !important; gap:6px 16px !important; justify-content:flex-start !important; padding:6px 0 12px !important; }
  /* Give the nameplate its own top band. At phone widths a 240px stage puts its description in
     the same space as the hull's system leaders; a taller scrollable stage keeps both readable. */
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage, ${W} .sx-sw__main > .sx-sw__stage {
    flex:0 0 420px !important; height:420px !important; min-height:420px !important; }
  ${W} .sx-sw__stage > .sx-sw__nameplate { position:relative !important; inset:auto !important; z-index:5 !important;
    width:100% !important; max-width:100% !important; margin:0 !important; padding:8px 10px 10px !important;
    box-sizing:border-box; background:rgb(5 7 10 / .88) !important; }
  ${W} .sx-sw__nameplate .sx-sw__blurb { max-height:44px !important; overflow:hidden auto !important; pointer-events:auto !important;
    font-size:12px !important; line-height:1.28 !important; }
}

/* the seat bail's own fallback — NOT media-gated. seatVerbs/seatSaleStats measure the STAGE and
   bail whenever it cannot host the pinned composition, which happens at any window width (a
   mid-width berth's rail + side plate can starve the stage below the phone stack's trigger).
   When they hand the seat back these rules do what the ≤700 block does: readouts in flow
   under the stage, verbs wrapped on their own row (REV-D112). */
/* relative, not static, for the same reason as the ≤700 reset: in-flow AND keeps the ::before
   shade pool's containing block stats-sized (review). */
${W} .sx-sw__stats.sx-sw__stats--unseated { position:relative !important; left:auto !important; top:auto !important; right:auto !important; bottom:auto !important;
  transform:none !important; width:auto !important; max-width:none !important; max-height:none !important; }
${W} .sx-sw-verbs.sx-sw-verbs--unseated { position:static !important; width:auto !important; max-width:100% !important;
  flex-wrap:wrap !important; gap:6px 16px !important; justify-content:flex-start !important; padding:6px 0 12px !important; }
${W}:is(.orr-sw--jig, .sx-sw--buying) .sx-sw__main:has(.sx-sw__stats--unseated),
${W}:is(.orr-sw--jig, .sx-sw--buying) .sx-sw__main:has(.sx-sw-verbs--unseated) { overflow:auto !important; }
/* A short desktop berth scrolls the Shipworks instrument inside its tab cell: keep the hull large
   enough for its authored callouts, then leave the readouts and every verb in the same scroll flow. */
@media (max-width:1100px) and (max-height:800px) {
  /* Keep the tab rail fixed beside the internal scroll area; its contents may exceed the cell. */
  ${W}.orr-sw--jig { position:relative !important; overflow:hidden !important; }
  ${W}.orr-sw--jig .sx-sw__main,
  ${W}.orr-sw--jig .sx-sw__main:has(.sx-sw-verbs--unseated),
  ${W}.orr-sw--jig .sx-sw__main:has(.sx-sw__stats--unseated) {
    overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain; min-height:0 !important; position:absolute !important;
    left:0 !important; right:0 !important; top:0 !important; bottom:0 !important;
    width:auto !important; height:auto !important; max-height:none !important; display:flex !important;
    flex-direction:column !important; align-items:stretch !important; gap:10px !important; }
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage { position:relative !important; inset:auto !important; flex:0 0 240px !important;
    height:240px !important; width:100% !important; min-height:240px !important; max-height:none !important; }
  ${W}.orr-sw--jig .sx-sw__stats { display:block !important; position:relative !important; inset:auto !important; transform:none !important;
    flex:0 0 auto !important; width:auto !important; max-width:100% !important; max-height:none !important; overflow:visible !important; }
  ${W}.orr-sw--jig .sx-sw-verbs.sx-sw-verbs--unseated { position:static !important; inset:auto !important; z-index:auto !important;
    flex:0 0 auto !important; width:auto !important; max-width:100% !important; margin:0 !important; padding:4px 4px 12px !important;
    flex-direction:row !important; flex-wrap:wrap !important; justify-content:flex-start !important; gap:4px 12px !important;
    background:none !important; }
  ${W} .sx-sw-verb { font-size:12px !important; letter-spacing:.1em !important; }
}
/* Once readings join the short desktop's normal flow, retire the absolute-seat offsets
   and height cap from station.css. A relative top:112px paints them over the following controls. */
@media (min-width:901px) and (max-width:1100px) and (max-height:800px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__main > .sx-sw__stats {
    top:auto !important; bottom:auto !important; height:auto !important;
    min-height:0 !important; max-height:none !important;
  }
}
@media (min-width:901px) and (max-width:1100px) and (max-height:640px) {
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage { flex-basis:340px !important; height:340px !important; min-height:340px !important; }
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__side { position:relative !important; inset:auto !important; transform:none !important;
    width:auto !important; max-width:none !important; max-height:none !important; height:auto !important; overflow:visible !important;
    flex:0 0 auto !important; pointer-events:auto !important; }
  ${W} .orr-sw-node__name { white-space:normal !important; overflow:visible !important; text-overflow:clip !important; }
}
/* ≤1100×≤640 desktop (960×540): the dock stage is ~162px tall and the left callout column shares
   it with the nameplate and the camera words, so long system names landed on "Name this hull" and
   on LEFT · CENTER · RIGHT. The condition word rides the title's line, the rename field is one
   compact line, and the camera words sit at the right end of the verb row under the stage. */
@media (max-width:1100px) and (max-height:640px) and (hover:hover) and (orientation:landscape) {
  ${W} .sx-sw__nameplate .sx-sw__crestLine { flex-wrap:nowrap !important; gap:0 10px !important; }
  ${W} .sx-sw__nameplate .sx-sw__nameEdit { font-size:12px !important; line-height:16px !important; padding:1px 0 2px !important; }
  ${W} .sx-sw__stage.is-live:not(.has-salering) > .sx-sw__camera { left:auto !important; right:0 !important; bottom:auto !important; top:calc(100% - 2px) !important; z-index:7 !important; }
  /* Starter / N systems fitted: station-orbital ≤1200 drops the side column so the plate wraps
     under the stage; orr-sw--jig { overflow:hidden } then clips it entirely at 960×540. Clear the
     phantom third track, keep the fleet rail stretched, pin a one-line identity beside DOCKED
     (clear of the hull callouts), and sleep the dial/rack. */
  ${W}.orr-sw--jig {
    grid-template-columns: 190px minmax(0, 1fr) !important;
    grid-template-areas: none !important;
  }
  ${W}.orr-sw--jig > .sx-sw__rail,
  ${W}.orr-sw--jig > .sx-sw__chooser {
    grid-row: 1 / -1 !important;
    align-self: stretch !important;
    height: 100% !important;
    max-height: none !important;
    min-height: 0 !important;
  }
  ${W}.orr-sw--jig > .sx-sw__side {
    position: absolute !important;
    left: 460px !important;
    right: auto !important;
    top: 6px !important;
    bottom: auto !important;
    width: auto !important;
    max-width: 220px !important;
    max-height: none !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    background: transparent !important;
    overflow: visible !important;
    z-index: 8 !important;
    grid-column: unset !important;
    grid-row: unset !important;
    grid-area: unset !important;
    pointer-events: none !important;
  }
  ${W}.orr-sw--jig > .sx-sw__side > .sx-sw-circuit > :not(.sx-sw-circuit__identity):not(.sx-sw-lotdesk) { display: none !important; }
  /* The desk is player action, not a readout. Keep it reachable in the compact low-height layout. */
  ${W}.orr-sw--jig > .sx-sw__side > .sx-sw-circuit > .sx-sw-lotdesk {
    display:block !important; pointer-events:auto !important;
  }
  ${W}.orr-sw--jig .sx-sw-lotdesk__verbs { flex-wrap:wrap !important; gap:3px 12px !important; }
  ${W}.orr-sw--jig > .sx-sw__side > .sx-sw-circuit { margin: 0 !important; padding: 0 !important; }
  ${W}.orr-sw--jig .sx-sw-circuit__identity {
    display: flex !important;
    flex-direction: row !important;
    flex-wrap: wrap !important;
    align-items: baseline !important;
    gap: 0 8px !important;
    margin: 0 !important;
    font-size: 12px !important;
    letter-spacing: .12em !important;
    line-height: 1.2 !important;
    color: rgb(${BONE} / .78) !important;
    text-shadow: 0 1px 2px rgb(7 8 10 / .92);
  }
  ${W}.orr-sw--jig .sx-sw-circuit__sub {
    font-size: 12px !important;
    letter-spacing: .06em !important;
    color: rgb(${BONE} / .62) !important;
  }
  /* Focused rename field: leave air under the ring before the left callout column. */
  ${W} .sx-sw__nameplate .sx-sw__nameEdit:is(:focus, :focus-visible) {
    padding-bottom: 4px !important;
    margin-bottom: 10px !important;
  }
}

/* ≤700 phone-band × short desktop (651×461): the block above pins STARTER · SKIRMISHER at
   left:460px / top:6px beside an absolute nameplate. At phone widths the nameplate is a
   full-width in-flow top band, so that pin lands ON the band (and on any hardpoint card the
   solver parks under its right edge). Park identity as a one-line kicker above the stage and
   drop the stage under it — same pattern as the ≤460 rule, gated to the phone-band width. */
@media (max-width:700px) and (max-height:640px) and (hover:hover) and (orientation:landscape) {
  ${W}.orr-sw--jig > .sx-sw__side {
    left: calc(190px + 8px) !important;
    right: 8px !important;
    top: 2px !important;
    max-width: none !important;
    width: auto !important;
  }
  ${W}.orr-sw--jig .sx-sw-circuit__identity {
    flex-wrap: nowrap !important;
    white-space: nowrap !important;
    font-size: 12px !important;
    gap: 0 8px !important;
    line-height: 1.15 !important;
    max-height: 16px !important;
    overflow: hidden !important;
  }
  /* One-line kicker only — the fitted-count sub wraps under STARTER and re-enters the band. */
  ${W}.orr-sw--jig .sx-sw-circuit__sub {
    display: none !important;
  }
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage {
    margin-top: 18px !important;
    /* review261: the dock column is only ~182px tall at 651×461; a fixed 260px stage ran past the
       column's clip (callouts cut off) and starved the dial. Fit the stage to the column instead. */
    flex: 0 0 calc(100% - 18px) !important;
    height: calc(100% - 18px) !important;
    min-height: 150px !important;
  }
  /* Tighter band so the short stage keeps air for callouts under the crest. */
  ${W} .sx-sw__stage > .sx-sw__nameplate {
    padding: 2px 10px 3px !important;
  }
  /* review261: one-row crest (name · condition · rename) so the short stage keeps its height for the dial */
  ${W}.orr-sw--jig .sx-sw__stage > .sx-sw__nameplate { display:flex !important; flex-wrap:nowrap !important; align-items:center !important; gap:0 10px !important; }
  ${W}.orr-sw--jig .sx-sw__nameplate .sx-sw__crestLine { flex:0 1 auto !important; min-width:0 !important; }
  ${W}.orr-sw--jig .sx-sw__nameplate .sx-sw__name { font-size:20px !important; line-height:1.1 !important; }
  ${W}.orr-sw--jig .sx-sw__nameplate .sx-sw__nameEdit { flex:0 1 130px !important; min-width:80px !important; width:auto !important; margin:0 !important; }
  /* review261: a 190px fleet rail left the stage 369px, and two ~150px label gutters left the hull a
     74px postage stamp. A 184px rail still sets FLEET · FOR SALE on one row and STARTER SCOUT whole,
     and hands the stage 6px; the label gutter (shipworks.js) narrows to the cards' own width. */
  ${W}.orr-sw--jig { grid-template-columns: 184px minmax(0, 1fr) !important; }
  ${W}.orr-sw--jig > .sx-sw__side { left: calc(184px + 8px) !important; }
  /* two-line callouts at 13px leading (~26px, was ~29px): four in a column fit under the crest */
  ${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy :is(b, em) { line-height:13px !important; }
}

/* a very short desktop (844×390): the berth scrolls and gives this tab a 230px cell; LEFT · CENTER ·
   RIGHT get their own line at the stage's foot instead of sharing the verb row with PAINT */
@media (min-width:651px) and (max-width:1100px) and (max-height:460px) and (hover:hover) {
  ${W} .sx-sw__stage.is-live:not(.has-salering) > .sx-sw__camera { top:calc(100% + 2px) !important; bottom:auto !important; right:0 !important; left:auto !important; }
  /* the identity (STARTER · 6/7 systems fitted · 17 t modules) sat at a fixed x beside the
     nameplate and ran into a live condition (SOUND 100%): it rides one line over the nameplate as a
     kicker and the stage starts under it, as at 651-800 */
  ${W}.orr-sw--jig .sx-sw__main > .sx-sw__stage { inset:22px 0 50px 0 !important; }
  ${W}.orr-sw--jig > .sx-sw__side { left:calc(190px + 52px) !important; top:4px !important; max-width:calc(100% - 250px) !important; }
  ${W}.orr-sw--jig .sx-sw-circuit__identity { flex-wrap:nowrap !important; white-space:nowrap !important; }
}
/* The compact desk uses the native top layer so station header and navigation stay in place. */
${W} .sx-sw-lot-open[hidden] { display:none !important; }
${W} .sx-sw-lot-dialog:not([open]) { display:none !important; }
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) and (hover:hover) {
  ${W} .sx-sw-lot-open {
    position:fixed; right:32px; bottom:76px; z-index:30; pointer-events:auto;
    padding:9px 16px; border:1px solid rgb(${BONE} / .55); background:rgb(10 12 16 / .96);
    color:var(--dp-ink, #e8e2d4); font-family:inherit; font-size:14px; line-height:1.2; font-weight:600; cursor:pointer;
  }
  ${W} .sx-sw-lot-dialog[open] {
    position:fixed; inset:0; margin:auto; width:min(560px, calc(100vw - 40px));
    max-height:calc(100vh - 40px); box-sizing:border-box; overflow:auto;
    padding:18px 22px; border:1px solid rgb(${BONE} / .5); background:rgb(10 12 16 / .98);
    color:var(--dp-ink, #e8e2d4); pointer-events:auto;
  }
  ${W} .sx-sw-lot-dialog::backdrop { background:rgb(0 0 0 / .7); }
  ${W} .sx-sw-lot-dialog__head { display:flex; justify-content:space-between; align-items:start; gap:20px; border-bottom:1px solid rgb(${BONE} / .25); padding-bottom:10px; margin-bottom:12px; }
  ${W} .sx-sw-lot-dialog__head h2 { margin:0; font-size:18px; line-height:1.25; }
  ${W} .sx-sw-lot-dialog__context { margin:4px 0 0; font-size:13px; line-height:1.4; }
  ${W} .sx-sw-lot-dialog__head button { padding:6px 10px; border:1px solid rgb(${BONE} / .45); color:inherit; background:transparent; font:inherit; cursor:pointer; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk { display:block !important; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk__who { font-size:13px; line-height:1.4; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk .k-sentence { font-size:14px; line-height:1.45; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk__verbs { display:flex; flex-wrap:wrap; gap:6px 18px; margin:12px 0; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk__verbs .k-word, ${W} .sx-sw-lot-dialog .sx-sw-lotdesk__bid button { min-height:32px; font-size:13px; }
  ${W} .sx-sw-lot-dialog .sx-sw-lotdesk__bid input { width:100px; min-height:30px; font-size:14px; }
}
/* Keep the short berth head scrollable and give Shipworks a real service cell. */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) and (hover:hover) {
html body #screens > .sx-berth.orr-station:has(#sx-panel > .sx-sw:not([hidden])) { grid-template-rows:max-content minmax(0,1fr) max-content !important; }
html body #screens > .sx-berth.orr-station:has(#sx-panel > .sx-sw:not([hidden])) .sxb-berth.dp-frame__head { min-height:0 !important; max-height:100px !important; overflow-y:auto !important; overflow-x:hidden !important; grid-template-rows:auto minmax(100px,auto) auto !important; }
html body #screens > .sx-berth.orr-station:has(#sx-panel > .sx-sw:not([hidden])) .sxb-crown { padding-bottom:20px !important; }
html body #screens > .sx-berth.orr-station:has(#sx-panel > .sx-sw:not([hidden])) .dp-frame__body--station { min-height:0 !important; height:auto !important; }
html body #screens > .sx-berth.orr-station:has(#sx-panel > .sx-sw:not([hidden])) #sx-panel > .sx-sw.sx-sw--buying { position:relative !important; height:100% !important; min-height:0 !important; grid-template-columns:190px minmax(0,1fr) 210px !important; grid-template-rows:minmax(0,1fr) !important; column-gap:12px !important; overflow:hidden !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying > .sx-sw__rail { grid-area:unset !important; grid-column:1 !important; grid-row:1 !important; min-height:0 !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying > .sx-sw__main { grid-area:unset !important; grid-column:2 !important; grid-row:1 !important; position:relative !important; display:block !important; height:100% !important; max-height:none !important; min-height:0 !important; overflow:auto !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying > .sx-sw__side { grid-area:unset !important; grid-column:3 !important; grid-row:1 !important; position:relative !important; inset:auto !important; width:auto !important; max-width:none !important; min-height:0 !important; height:100% !important; max-height:none !important; overflow:auto !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__main > .sx-sw__stage { position:relative !important; inset:auto !important; width:100% !important; height:145px !important; min-height:145px !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__canvas { position:absolute !important; inset:0 !important; width:100% !important; height:100% !important; transform:none !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__rail .sx-seg { display:flex !important; flex-wrap:nowrap !important; margin:0 0 4px !important; gap:0 15px !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__rail .sx-sw__carousel { flex:1 1 0 !important; min-height:0 !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__rail .sx-sw__list { min-height:0 !important; height:100% !important; max-height:none !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__side .sx-sw-side__name { font-size:16px !important; line-height:1.2 !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw__stats, html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw-verbs { position:relative !important; inset:auto !important; width:auto !important; transform:none !important; }
html body #screens > .sx-berth.orr-station .sx-sw.sx-sw--buying .sx-sw-side__hero .k-hero__n { font-size:24px !important; line-height:1.1 !important; }
html body #screens > .sx-berth.orr-station .sx-sw.orr-sw--jig .sx-sw__nameplate .sx-sw__name { font-size:16px !important; line-height:1.2 !important; white-space:nowrap !important; }
/* This is a relative flex item. A left inset on a full-width stage pushed the
   starboard labels outside the scroller. Reserve the plate in layout so the
   hull fitter and leader solver both measure the remaining space. */
${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__main > .sx-sw__stage {
  inset:auto !important; margin:30px 0 38px 120px !important; width:calc(100% - 120px) !important;
  height:clamp(156px, 44vh, 200px) !important; min-height:0 !important; flex:0 0 auto !important;
}
${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__nameplate { left:-120px !important; top:-28px !important; max-width:116px !important; }
${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__nameplate .sx-sw__crestLine { flex-wrap:wrap !important; }
${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__nameplate .sx-sw__name { white-space:normal !important; overflow-wrap:anywhere; }
html body #screens > .sx-berth.orr-station .sx-sw.orr-sw--jig > .sx-sw__side { left:400px !important; top:4px !important; max-width:calc(100% - 410px) !important; }
html body #screens > .sx-berth.orr-station .sx-sw.orr-sw--jig .sx-sw__rail .sx-seg { display:flex !important; flex-wrap:nowrap !important; margin:0 0 4px !important; gap:0 15px !important; }
html body #screens > .sx-berth.orr-station .sx-sw.orr-sw--jig .sx-sw__rail .sx-sw__carousel { flex:1 1 0 !important; min-height:0 !important; }
html body #screens > .sx-berth.orr-station .sx-sw.orr-sw--jig .sx-sw__rail .sx-sw__list { min-height:0 !important; height:100% !important; max-height:none !important; }
}
/* 801-1100 wide only: RECORD · PAINT ran past the right edge into UNDOCK (r≈922 on an 844 frame):
   keep the verb row inside the main and wrap TAKE THE HITCH onto its own line. Not at 651-800,
   where the verbs sit in flow under the stage beside LEFT · CENTER · RIGHT (block below) and a
   right-justified row would print on the camera words */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) and (hover:hover) {
  ${W}.orr-sw--jig .sx-sw-verbs.sx-sw-verbs,
  ${W} .sx-sw-verbs.sx-sw-verbs--unseated { left:8px !important; right:8px !important; width:auto !important; max-width:none !important;
    flex-wrap:wrap !important; justify-content:flex-end !important; gap:2px 12px !important; }
  /* the hull's callouts: a two-line card (name over OPEN / S) is ~29px, so the left column
     (Utility · Drive · Cargo) needed ~90px under the nameplate and Cargo's second line ran past the
     stage into the pinned foot's fade at 1024×440. Name and state share one line here (the solver
     measures the cards live), so each column stands in about half the height. */
  ${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy { display:flex !important; align-items:baseline !important; gap:0 8px !important;
    line-height:15px !important; padding-block:1px !important; }
  ${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy :is(b, em) { display:inline !important; line-height:15px !important; }
  /* chooser head: in the 190px rail, "COMPATIBLE MODULES 1" at .2em tracking wraps onto a 10.8px
     line-height under "CARGO · S", so the heading stacks three deep and reads crushed. Back keeps
     its row; the kicker and title share one wrap band as "CARGO · S / COMPATIBLE MODULES · N"
     with tracking that fits each part on its own line when the pair wraps. */
  ${W} .sx-chooser__head { display:flex !important; flex-wrap:wrap !important; align-items:baseline !important;
    column-gap:6px !important; row-gap:2px !important; margin:0 0 6px !important; }
  ${W} .sx-chooser__head > .k-words { flex:1 0 100% !important; margin:0 !important; }
  ${W} .sx-chooser__head .sx-chooser__kicker { margin:0 !important; display:inline !important;
    letter-spacing:.1em !important; line-height:1.3 !important; white-space:nowrap !important; }
  ${W} .sx-chooser__head .sx-chooser__kicker::after { content:" /" !important; letter-spacing:.08em !important;
    color:rgb(${BONE} / .45) !important; }
  ${W} .sx-chooser__head h3 { display:inline !important; margin:0 !important;
    letter-spacing:.03em !important; line-height:1.3 !important; white-space:nowrap !important; }
  /* a two-digit count ("COMPATIBLE MODULES 45", Utility / Weapon) still fits the 190px rail at .03em;
     past that the count drops under the title instead of clipping at the rail's edge */
  ${W} .sx-chooser__head h3:has(.k-38) { white-space:normal !important; }
  ${W} .sx-chooser__head h3 .k-38 { letter-spacing:0 !important; white-space:nowrap !important; }
}
/* …and at 651-800 wide (the identity rides over the nameplate as above). The stage is under
   160px here, so stageRingGeo() returns null and seatVerbs cannot run — the verbs keep their
   sheet seat (left:258px) and would print off the ~460px main's right edge. Seat them on the
   stage's 50px foot inside the main instead, as the unseated rack sits at 801-1100. */
@media (min-width:651px) and (max-width:800px) and (max-height:460px) and (hover:hover) {
  /* The berth gives this tab a ~200px cell and scrolls to the rest (the same trade the
     651-1100 band makes at 844x390). The main is the scroll host (the verbs are its
     children): the stage takes all but the 22px identity line, and the verb row rides
     just under the main's fold — a row below the fold of a scroller is reachable,
     not cut. */
  /* the :has() forms must be repeated — they outrank the plain selector above, and with a
     ~170px stage seatVerbs does add --unseated here */
  ${D}.orr-sw--jig .sx-sw__main,
  ${D}.orr-sw--jig .sx-sw__main:has(.sx-sw-verbs--unseated),
  ${D}.orr-sw--jig .sx-sw__main:has(.sx-sw__stats--unseated) { overflow-y:auto !important; overscroll-behavior:contain; }
  ${D}.orr-sw--jig .sx-sw__main > .sx-sw__stage { inset:22px 0 8px 0 !important; }
  ${D}.orr-sw--jig .sx-sw-verbs.sx-sw-verbs,
  ${D} .sx-sw-verbs.sx-sw-verbs--unseated { position:absolute !important; left:8px !important; right:8px !important;
    top:calc(100% + 4px) !important; bottom:auto !important; width:auto !important; max-width:none !important; margin:0 !important;
    flex-wrap:wrap !important; justify-content:flex-end !important; gap:2px 12px !important; }
  /* one-line callout cards (as at 801-1100): a two-line card is ~29px and the columns under
     the nameplate only stand ~60-90px here, so name and state share a line (the solver
     measures the cards live) */
  ${D} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy { display:flex !important; align-items:baseline !important; gap:0 8px !important;
    line-height:15px !important; padding-block:1px !important; }
  ${D} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy :is(b, em) { display:inline !important; line-height:15px !important; }
  /* the nameplate's ink is the solver's keep-out: it must stay ONE row (name · DOCKED ·
     rename ≈ 250px in a ~418px stage), because a wrapped crest doubles the zone's height and
     the shortened column then fails the solver's viability check — the obstacle is dropped
     whole and the first card lands on "Tessera". The blurb sleeps at this height. */
  ${D}.orr-sw--jig .sx-sw__nameplate .sx-sw__crestLine { flex-wrap:nowrap !important; }
  ${D}.orr-sw--jig .sx-sw__nameplate .sx-sw__blurb { display:none !important; }
  /* the camera words take the foot's left end under the stage, clear of the right-set verbs */
  ${D} .sx-sw__stage.is-live:not(.has-salering) > .sx-sw__camera { left:8px !important; right:auto !important; top:calc(100% + 2px) !important; bottom:auto !important; }
}
@media (min-width:651px) and (max-width:699px) and (max-height:460px) and (hover:hover) {
  ${W} .sx-sw__stage.is-live > .sx-sw__camera { column-gap:10px !important; }
}
/* Keep the narrow hull identity beside DOCKED, but wrap its fit reading before
   the drive callout. It must remain inside the stage rather than above its clip.
   min-width:701 — at ≤700 the nameplate is the phone top band, and this wrap-beside
   pin lands ON that band (651×461); the ≤700×≤640 kicker block above parks STARTER
   clear of it instead. */
@media (min-width:701px) and (max-width:800px) and (min-height:461px) and (max-height:640px) and (hover:hover) {
  ${W}.orr-sw--jig > .sx-sw__side { max-width:130px !important; }
  ${W}.orr-sw--jig .sx-sw-circuit__identity { flex-wrap:wrap !important; white-space:normal !important; }
}
/* Desktop: the hull caption belongs above the jig's shade pool (1024×768–1366×768, and at 801+ tall too:
   1101×801 and 1440×900 buried HITCH · 27.5 M under it). */
@media (min-width:901px) {
  ${D} .sx-sw__stage > .sx-sw__fleetcap { z-index:4; }
}
/* 1100–1280 wide × 801–1000 tall: the stage is too narrow for the hull's blurb beside the ring, so its lines
   ran under the left callouts (Weapon / Thrusters / Utility, EMPTY · S). It folds as it does under 801 tall. */
@media (min-width:901px) and (max-width:1280px) and (min-height:801px) and (max-height:1000px) {
  ${D}.orr-sw--jig .sx-sw__nameplate .sx-sw__blurb { display:none !important; }
}
/* 1024×768 desktop: keep the stage in its first grid row. Absolutely filling both
   rows put Starter / systems fitted and the operation dial underneath the hull pool. */
@media (min-width:901px) and (max-width:1100px) and (min-height:641px) and (max-height:800px) {
  ${D}.orr-sw--jig { grid-template-rows:minmax(300px, 1fr) minmax(0, 1fr) !important; row-gap:12px !important; }
  ${D}.orr-sw--jig .sx-sw__main { position:relative !important; }
  ${D}.orr-sw--jig .sx-sw__nameplate .sx-sw__crestLine { flex-wrap:nowrap !important; gap:0 10px !important; }
}
/* 960×540 / 1024×768 desktop: the local foot also applies before the first ring
   measurement, when the rack has not yet received its unseated class. */
@media (min-width:901px) and (max-width:1100px) and (min-height:641px) and (max-height:800px) {
  ${D}.orr-sw--jig .sx-sw-verbs {
    position:absolute !important; left:8px !important; right:8px !important; top:auto !important; bottom:4px !important;
    width:auto !important; max-width:none !important; margin:0 !important; padding:2px 4px !important;
    flex-wrap:wrap !important; gap:2px 12px !important; z-index:6;
  }
}
/* 960×540 desktop: the old 260px grid-row floor pushed Inspect Hitch below the
   clipped berth; let the fleet's own scroll column shrink with this shorter stage. */
@media (min-width:901px) and (max-width:1100px) and (max-height:640px) {
  ${D}.orr-sw--jig { grid-template-rows:minmax(0, 1fr) !important; }
}
/* 1001-1100 x 461-640 (1024×640): the identity (STARTER · 1/7 systems fitted · 0 t modules) wrapped in
   its 220px box and its second line sat on the hull drawing's top-right numeral (05, Mining). Keep it to
   one line beside DOCKED. Not at 960×540, where the hardpoint cards rise to the nameplate's line and the
   identity has to wrap clear of them. */
@media (min-width:1001px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) and (hover:hover) {
  ${W}.orr-sw--jig > .sx-sw__side { max-width:none !important; }
  ${W}.orr-sw--jig .sx-sw-circuit__identity { flex-wrap:nowrap !important; white-space:nowrap !important; }
}
/* Short desktop fleet: give the roster and the independently scrollable readings
   separate seats, and make the pinned Save Fit band cover readings passing behind it. */
@media (min-width:1101px) and (max-width:1366px) and (max-height:800px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-row { display:grid !important; grid-template-columns:30px minmax(0,1fr) !important; column-gap:8px; position:relative !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-row > .k-row__num { position:absolute !important; right:10px !important; top:6px !important; grid-column:auto; grid-row:auto; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-row .sx-sw-row__name { padding-right:60px !important; }
  /* Preserve the independently scrolling readings while reserving a larger gap below the hero. */
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats { top:112px !important; bottom:6px !important; min-height:0 !important; max-height:none !important; }

}
/* Short desktop readings and their save action share the existing scroll owner. */
@media (min-width:901px) and (max-width:1366px) and (max-height:800px) {
  /* The short reading window cannot fit a sticky action above every hero row. Keep the
     action in its existing scroll flow so every reading and Save Fit remain reachable. */
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats .sx-sw-band--presets {
    position:relative !important; inset:auto !important; margin-top:8px !important;
    background:rgb(8 10 13 / .98) !important; padding-top:2px !important; padding-bottom:2px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-preset--save { scroll-margin-block:12px !important; }
}
/* 1440×900 desktop (wider than the 1366 short-desktop bands, taller than their 800px ceilings):
   the readings column overflowed mid-button, so SAVE FIT sat half-sliced on the pane's bottom
   edge. The column tightens a little and scrolls with a 16px foot pad, and the save band pins
   to the foot of the scroll window — fully visible at every scroll position, covering readings
   passing behind it, exactly like the pinned treatment the narrow bands already use. */
@media (min-width:1367px) and (min-height:801px) and (max-height:1000px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats { padding-bottom:16px !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats .sx-sw-bands { gap:4px 14px !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats .sx-sw-hero { padding-bottom:2px !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats .sx-sw-band--presets {
    position:sticky !important; bottom:0 !important; z-index:3 !important; margin-top:8px !important;
    background:rgb(8 10 13 / .98) !important; padding-top:4px !important; padding-bottom:4px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-preset--save { scroll-margin-block:12px !important; }
}
/* The identity line must clear Save Fit throughout the short desktop range. Start at 1001px:
   the adjacent 1001–1100 layout uses the same jig but otherwise kept the old three-row hero. */
@media (min-width:1001px) and (max-width:1366px) and (min-height:641px) and (max-height:800px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-bands {
    display:grid !important; grid-template-columns:minmax(0,1fr) minmax(0,1fr) !important;
    gap:2px 14px !important; align-items:end !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero { padding-bottom:1px !important; min-width:0 !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='handling'] {
    grid-column:1 / -1 !important; order:0 !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='handling'] .k-hero__n {
    font-size:30px !important; line-height:1 !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='handling'] .k-hero__w { margin-top:1px !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='identity'] {
    grid-column:1 / -1 !important; order:1 !important; display:flex !important; flex-direction:row !important;
    align-items:baseline !important; gap:8px !important; padding:2px 0 3px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='identity'] .k-hero__n {
    font-size:14px !important; letter-spacing:.08em !important; white-space:nowrap !important; line-height:1.1 !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='identity'] .k-hero__w {
    margin-top:0 !important; font-size:12px !important; letter-spacing:.14em !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='power'] { order:2 !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='capability'] { order:3 !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero[data-band='condition'] { order:4 !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero:is([data-band='power'], [data-band='capability']) .k-hero__n {
    font-size:15px !important; line-height:1.05 !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero:is([data-band='power'], [data-band='capability']) .k-hero__w { margin-top:0 !important; }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw-hero:is([data-band='power'], [data-band='capability']) { padding-bottom:0 !important; }
}
/* 1280×720 / 1366×768 desktop: Range / Record / Paint own a foot inside the main
   column, leaving the schematic its own height above it instead of pinning to the viewport. */
@media (min-width:1101px) and (max-width:1366px) and (max-height:800px) {
  ${D}.orr-sw--jig .sx-sw__main { padding-bottom:40px !important; }
  ${D}.orr-sw--jig .sx-sw-verbs.sx-sw-verbs--unseated {
    position:absolute !important; left:258px !important; right:313px !important;
    top:auto !important; bottom:4px !important; width:auto !important; max-width:none !important;
    margin:0 !important; padding:2px 4px !important; justify-content:center !important;
    flex-wrap:wrap !important; gap:2px 12px !important; z-index:6;
  }
}
/* ui-polish-404: with the handling now a hairline card, its top edge has to seat under the fleet roster's
   active row and the roster rule instead of crossing them (the shade pool used to hide the overlap). On
   short laptop bands (<=800 tall) it clears the row text only, to keep the reading its height. Only the absolutely
   seated desktop reading moves; the stacked (unseated / <=1100 short) readings keep their flow. */
@media (min-width:1101px) and (max-height:959px) {
  ${W}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) { top:174px !important; max-height:calc(100% - 182px) !important; }
}
@media (min-width:1101px) and (min-height:960px) {
  ${W}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) { max-height:calc(100% - 200px) !important; }
}
@media (min-width:1101px) and (max-width:1366px) and (max-height:800px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) { top:140px !important; }
}
/* the narrower roster (1101-1200) wraps the active row's class onto a third line */
@media (min-width:1101px) and (max-width:1200px) and (max-height:800px) {
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) { top:154px !important; }
}
/* ui-polish-490: at 1280x720 / 1366x768 the power dial's 119px box carried ~50px of empty band around a ~67px arc,
   pushing the bomb rack's Third socket key under the side plate's foot. A 78px box seats the dial a touch smaller and keeps
   the whole rack inside the plate without a scroll. */
@media (min-width:1101px) and (max-width:1366px) and (max-height:800px) {
  ${D} .sx-sw-circuit__core, ${D} .sx-sw-circuit__core .orr-power { height:78px; }
}
/* ui-polish-404: the foot fold (ROUND 9 scroll-driven mask) also dissolved the card's hairline at the foot and
   up its sides. Keep the fade on the reading, and composite the border ring back in at full strength:
   fade (border-box) + [border-box minus padding-box]. */
@supports (animation-timeline: scroll()) {
  ${W} .sx-sw__stats {
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - var(--sx-fold)), transparent), linear-gradient(#000, #000), linear-gradient(#000, #000) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - var(--sx-fold)), transparent), linear-gradient(#000, #000), linear-gradient(#000, #000) !important;
    mask-clip:border-box, padding-box, border-box !important; mask-origin:border-box !important;
    mask-size:100% 100% !important; mask-repeat:no-repeat !important; mask-composite:add, exclude, add !important; }
}

/* ==== RUGGEDIZED METAL-AND-GLASS SHIPWORKS TERMINAL UPGRADE ================================= */
/* 1. Eliminate the scrollExtent vertical spine line inside .sx-sw__stats that sliced through text */
${W} .sx-sw__stats > .orr-extent:not(.orr-extent--foot),
${W} .sx-sw__stats > .orr-extent::before,
${W} .sx-sw__stats::before,
${W} .sx-sw__stats::after {
  content:none !important;
  display:none !important;
  width:0 !important;
  height:0 !important;
  background:none !important;
}

/* 2. Recessed Visor Glass Bays for Hull Telemetry (.sx-sw__stats), Chooser (.sx-sw__chooser), Side Inspector (.sx-sw__side) & Left Rail (.sx-sw__rail) */
${W} :is(.sx-sw__stats, .sx-sw__chooser, .sx-sw__side, .sx-sw__inspect) {
  border:1px solid rgb(154 198 218 / .32) !important;
  border-radius:2px !important;
  background:
    linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .48) 28px 140px, rgb(158 220 233 / .14) 140px 100%) top left / 100% 2px no-repeat,
    repeating-linear-gradient(0deg, rgb(158 220 233 / .012) 0 1px, transparent 1px 3px),
    radial-gradient(120% 90% at 18% 0%, rgb(24 54 74 / .34), transparent 62%),
    linear-gradient(160deg, rgb(11 24 35 / .95) 0%, rgb(7 16 24 / .97) 100%) !important;
  box-shadow:inset 0 1px 0 rgb(208 238 250 / .14), inset 0 -2px 0 rgb(2 6 10 / .85), 0 12px 28px rgb(0 0 0 / .58) !important;
}
@media (min-width:1101px) and (min-height:641px) {
  /* Restore .sx-sw as the containing block for .sx-sw__stats on desktop (syncScrollExtent sets inline
     position:relative on statsEl.parentElement (.sx-sw__main), which pulled .sx-sw__stats into Col 2
     over Weapon/Thrusters/Utility hardpoints and left Col 1 empty). Keep .sx-sw__main static so
     .sx-sw__stats docks cleanly in Column 1 directly beneath .sx-sw__rail. */
  ${D}.orr-sw--jig:not(.sx-sw--buying) > .sx-sw__main {
    position:static !important;
    overflow:visible !important;
  }
  ${D}.orr-sw--jig {
    grid-template-columns:236px minmax(0, 1fr) 285px !important;
    column-gap:14px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) {
    left:0 !important;
    width:236px !important;
  }
  ${W} .sx-sw__rail {
    box-sizing:border-box !important;
    border:1px solid rgb(154 198 218 / .32) !important;
    border-radius:2px !important;
    background:
      linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .48) 28px 140px, rgb(158 220 233 / .14) 140px 100%) top left / 100% 2px no-repeat,
      linear-gradient(160deg, rgb(11 24 35 / .95) 0%, rgb(7 16 24 / .97) 100%) !important;
    box-shadow:inset 0 1px 0 rgb(208 238 250 / .14), inset 0 -2px 0 rgb(2 6 10 / .85), 0 10px 24px rgb(0 0 0 / .52) !important;
    padding:8px 10px !important;
    height:max-content !important;
    max-height:134px !important;
  }
  ${W} .sx-sw__rail .sx-sw__carousel {
    margin-top:4px !important;
  }
  ${W}.sx-sw--buying .sx-sw__rail {
    max-height:none !important;
    height:100% !important;
  }
  /* Subtle recessed diagnostic visor-glass bay bezel around the interactive ship schematic stage */
  ${D}.orr-sw--jig .sx-sw__main > .sx-sw__stage {
    box-sizing:border-box !important;
    border:1px solid rgb(154 198 218 / .24) !important;
    border-radius:2px !important;
    background:
      linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .42) 28px 140px, rgb(158 220 233 / .12) 140px 100%) top left / 100% 2px no-repeat,
      radial-gradient(circle at 50% 48%, rgb(16 38 54 / .36), rgb(6 14 22 / .78) 76%) !important;
    box-shadow:inset 0 1px 0 rgb(208 238 250 / .12), inset 0 -2px 0 rgb(2 6 10 / .85), 0 12px 28px rgb(0 0 0 / .54) !important;
  }
  ${D}.orr-sw--jig .sx-sw__stage > .sx-sw__nameplate {
    margin:10px 0 0 12px !important;
  }
}
@media (min-width:1367px) and (min-height:641px) {
  ${D}.orr-sw--jig {
    grid-template-columns:252px minmax(0, 1fr) 295px !important;
    column-gap:16px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) {
    left:0 !important;
    width:252px !important;
  }
}
@media (min-width:1101px) and (min-height:801px) {
  ${W}:not(.sx-sw--buying) .sx-sw__rail {
    padding:10px 12px !important;
    max-height:164px !important;
  }
  /* Dock .sx-sw__stats cleanly beneath .sx-sw__rail across the full lower height of Column 1 */
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats:not(.sx-sw__stats--unseated) {
    top:174px !important;
    bottom:0 !important;
    max-height:none !important;
    height:auto !important;
    padding:12px 14px 14px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats[data-overflow="1"]:not(.sx-sw__stats--unseated) {
    padding-bottom:14px !important;
  }
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__stats + .orr-extent--foot,
  ${D}.orr-sw--jig:not(.sx-sw--buying) .sx-sw__main > .orr-extent--foot {
    display:none !important;
  }
}
/* Clean machined ship rows inside .sx-sw__rail (remove legacy ruler spine & free horizontal room for T0) */
${W} .sx-sw__rail .sx-sw__list {
  background:none !important;
  background-image:none !important;
}
${W} .sx-sw__rail .sx-sw-row {
  padding:7px 8px !important;
  border-bottom:1px solid rgb(154 198 218 / .12) !important;
  border-radius:2px !important;
}
${W} .sx-sw__rail .sx-sw-row::before,
${W} .sx-sw__rail .sx-sw-row::after {
  content:none !important;
  display:none !important;
}
${W} .sx-sw__rail .sx-sw-row:is(:hover, :focus-visible) {
  background:rgb(158 220 233 / .08) !important;
  box-shadow:inset 2px 0 0 rgb(158 220 233 / .68) !important;
}
${W} .sx-sw__rail .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true']) {
  background:linear-gradient(90deg, rgb(224 181 94 / .22) 0%, rgb(224 181 94 / .07) 65%, rgb(14 29 42 / .92) 100%) !important;
  box-shadow:inset 3px 0 0 #e6ca8f, inset 0 1px 0 rgb(255 241 207 / .20) !important;
}
${W} .sx-sw__rail .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true']) .k-row__name {
  color:#fff1cf !important;
}
${W} .sx-sw__rail .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true']) .sx-sw-row__flag {
  color:#f3d178 !important;
}

/* Segmented metallic tabs in .sx-sw__rail (FLEET / FOR SALE) */
${W} .sx-sw__rail .sx-seg {
  gap:0 6px !important;
  margin:0 0 8px !important;
}
${W} .sx-sw__rail .sx-seg__btn {
  padding:4px 10px !important;
  border:1px solid rgb(154 198 218 / .28) !important;
  border-radius:2px !important;
  background:linear-gradient(180deg, rgb(22 36 48 / .92), rgb(12 21 30 / .96)) !important;
  color:rgb(${BONE} / .82) !important;
  letter-spacing:.08em !important;
}
${W} .sx-sw__rail .sx-seg__btn.is-on {
  border-color:rgb(230 202 143 / .82) !important;
  background:linear-gradient(180deg, rgb(224 181 94 / .26) 0%, rgb(224 181 94 / .10) 100%) !important;
  box-shadow:inset 0 2px 0 #e6ca8f !important;
  color:#fff1cf !important;
}

/* 3. Hull Telemetry Card (.sx-sw__stats / .sfs) header separation & skewed segmented cyan/gold visor bars */
${W} .sx-sw__stats .sfs__head {
  margin:0 0 6px !important;
  padding-bottom:6px !important;
  border-bottom:1px solid rgb(158 220 233 / .22) !important;
}
${W} .sx-sw__stats .sfs__role,
${W} .sx-sw__stats .sfs__class {
  color:#9edce9 !important;
  font-weight:700 !important;
  letter-spacing:.10em !important;
}
${W} .sx-sw__stats .sfs__word {
  color:#f4f9fc !important;
}
${W} .sx-sw__stats .sfs__blurb,
${W} .sx-sw__stats .sfs__line {
  color:rgb(218 236 244 / .84) !important;
  margin-top:3px !important;
  line-height:1.35 !important;
}
${W} .sx-sw__stats .sfs__stat {
  padding:3px 0 4px !important;
  border-bottom:1px solid rgb(154 198 218 / .12) !important;
}
${W} .sx-sw__stats .sfs__stat-k,
${W} .sx-sw__stats .sfs__name {
  color:rgb(198 228 240 / .92) !important;
  font-weight:700 !important;
  letter-spacing:.07em !important;
}
${W} .sx-sw__stats .sfs__num {
  color:#f4f9fc !important;
  font-size:15px !important;
}
${W} .sx-sw__stats .sfs__pips {
  gap:3px !important;
  height:9px !important;
  margin-top:3px !important;
}
${W} .sx-sw__stats .sfs__pip {
  height:6px !important;
  border-radius:1px !important;
  transform:skewX(-16deg) !important;
  background:rgb(158 220 233 / .14) !important;
  border:1px solid rgb(158 220 233 / .22) !important;
}
${W} .sx-sw__stats .sfs__pip.is-lit {
  background:linear-gradient(180deg, #b8eefc 0%, #73c7de 100%) !important;
  border-color:#9edce9 !important;
  box-shadow:0 0 6px rgb(146 217 235 / .32) !important;
}
${W} .sx-sw__stats .sfs__pip.is-gain,
${W} .sx-sw__stats .sfs__pip.is-ghost-gain {
  background:linear-gradient(180deg, #ffe5a3 0%, #e5b04a 100%) !important;
  border-color:#f3d178 !important;
  box-shadow:0 0 8px rgb(242 185 80 / .45) !important;
}
${W} .sx-sw__stats .sfs__pip.is-loss,
${W} .sx-sw__stats .sfs__pip.is-ghost-loss {
  background:rgb(255 113 89 / .38) !important;
  border-color:rgb(255 113 89 / .65) !important;
}
${W} .sx-sw__stats .sfs__meaning,
${W} .sx-sw__stats .sfs__note {
  margin:5px 0 0 !important;
  min-height:0 !important;
  line-height:1.35 !important;
  color:rgb(218 236 244 / .84) !important;
}
${W} .sx-sw__stats .sfs__details {
  margin-top:6px !important;
  color:#9edce9 !important;
  font-weight:700 !important;
}
${W} .sx-sw-stat__bar, ${W} .sx-sw-bar__track {
  border:1px solid rgb(158 220 233 / .30) !important;
  border-radius:1px !important;
  background:
    repeating-linear-gradient(90deg, transparent 0 9px, rgb(6 14 22 / .86) 9px 11px),
    rgb(7 17 26 / .92) !important;
}
${W} .sx-sw-stat__fill, ${W} .sx-sw-bar__track > .k-bar__fill {
  background:
    repeating-linear-gradient(90deg, transparent 0 9px, rgb(6 14 22 / .78) 9px 11px),
    linear-gradient(90deg, #64b8d0, #a8e8f9) !important;
  box-shadow:0 0 8px rgb(146 217 235 / .32) !important;
}

/* 4. Hardpoint Callout Chips (.orr-sw-node) around the interactive ship schematic */
${W} .orr-sw-node {
  box-sizing:border-box !important;
  border:1px solid rgb(154 198 218 / .30) !important;
  border-radius:2px !important;
  background:linear-gradient(160deg, rgb(12 25 36 / .92), rgb(8 17 26 / .95)) !important;
  box-shadow:inset 0 1px 0 rgb(208 238 250 / .12), 0 4px 12px rgb(0 0 0 / .48) !important;
  padding:4px 10px 5px !important;
  transition:border-color 120ms ease, background 120ms ease, box-shadow 120ms ease;
}
${W} .orr-sw-node:is(.is-lit, .is-selected, :hover, :focus-visible) {
  border-color:rgb(230 202 143 / .82) !important;
  background:linear-gradient(90deg, rgb(224 181 94 / .22) 0%, rgb(224 181 94 / .07) 65%, rgb(14 29 42 / .94) 100%) !important;
  box-shadow:inset 3px 0 0 #e6ca8f, inset 0 1px 0 rgb(255 241 207 / .22), 0 4px 14px rgb(0 0 0 / .52) !important;
}
${W} .orr-sw-node.is-left:is(.is-lit, .is-selected, :hover, :focus-visible) {
  box-shadow:inset -3px 0 0 #e6ca8f, inset 0 1px 0 rgb(255 241 207 / .22), 0 4px 14px rgb(0 0 0 / .52) !important;
}
${W} .orr-sw-node:is(.is-lit, .is-selected, :hover, :focus-visible) .orr-sw-node__name {
  color:#fff1cf !important;
}

/* 5. Center Blueprint Action Bar (.sx-sw-verbs) & Chamfered Hardware Command Buttons */
@media (min-width:901px) {
  ${W} .sx-sw-verbs {
    border:1px solid rgb(154 198 218 / .32) !important;
    border-radius:2px !important;
    background:linear-gradient(180deg, rgb(22 34 45 / .95), rgb(12 20 28 / .98)) !important;
    box-shadow:inset 0 1px 0 rgb(215 238 248 / .18), 0 8px 22px rgb(0 0 0 / .58) !important;
    padding:5px 12px !important;
    align-items:center !important;
  }
}
${W} .sx-sw-verb:not(.orr-lampkey) {
  padding:4px 10px !important;
  border:1px solid rgb(154 198 218 / .28) !important;
  border-radius:2px !important;
  background:linear-gradient(180deg, rgb(24 38 50 / .92), rgb(13 22 31 / .96)) !important;
  color:rgb(${BONE} / .92) !important;
  letter-spacing:.1em !important;
}
${W} .sx-sw-verb:not(.orr-lampkey)::before {
  content:none !important;
  display:none !important;
}
${W} .sx-sw-verb:not(.orr-lampkey):is(:hover, :focus-visible) {
  border-color:#e6ca8f !important;
  background:linear-gradient(180deg, rgb(224 181 94 / .26), rgb(224 181 94 / .10)) !important;
  color:#fff1cf !important;
}
${W} :is(.sx-sw-verb.orr-lampkey, .sx-modrow .sx-modrow__buy.orr-lampkey, .sx-buybar .orr-lampkey) {
  color:#fff1cf !important;
  letter-spacing:.1em !important;
  font-weight:700 !important;
}
${W} :is(.sx-sw-verb.orr-lampkey, .sx-buybar .orr-lampkey) small {
  color:#f3d178 !important;
}
${W} :is(.sx-sw-verb.orr-lampkey, .sx-modrow .sx-modrow__buy.orr-lampkey, .sx-buybar .orr-lampkey)::before {
  clip-path:polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 8px 100%, 0 calc(100% - 8px)) !important;
  border:1px solid #e6ca8f !important;
  background:linear-gradient(180deg, rgb(224 181 94 / .32) 0%, rgb(224 181 94 / .14) 100%) !important;
  box-shadow:inset 0 1px 0 rgb(255 241 207 / .26) !important;
}
${W} :is(.sx-sw-verb.orr-lampkey, .sx-modrow .sx-modrow__buy.orr-lampkey, .sx-buybar .orr-lampkey):not(:disabled):is(:hover, :focus-visible)::before {
  border-color:#fff1cf !important;
  background:linear-gradient(180deg, rgb(224 181 94 / .46) 0%, rgb(224 181 94 / .22) 100%) !important;
}

/* A phone-width berth (including a resized window) keeps the hull, offer and controls
   together. Flatten only the stage wrapper, so the full comparison follows the offer.
   Keep the existing screen scroller and dock navigation on both touch and desktop. */
@layer shipyard-portrait {
@media ${PORTRAIT_SHIPYARD} {
  ${YARD} { display:flex !important; flex-direction:column !important; gap:6px !important; }
  ${D}:not(.is-choosing) { overflow:hidden auto !important; }
  ${YARD} .sx-sw__main { display:contents !important; }
  ${YARD} .sx-sw__rail {
    order:-3 !important; padding:0 4px !important; gap:4px !important; flex:none !important;
    height:auto !important; width:100% !important; box-sizing:border-box !important;
  }
  ${YARD} .sx-seg { margin:0 !important; gap:6px !important; }
  ${YARD} .sx-seg li { flex:1 !important; }
  ${YARD} .sx-seg__btn { width:100% !important; min-height:44px !important; }
  /* A short desktop can pin its stage over the whole tab. On a narrow portrait
     berth the stage must follow the Fleet / For sale keys in normal flow. */
  ${FLEET} .sx-sw__stage {
    order:1 !important; position:relative !important; inset:auto !important; margin:0 !important;
    flex:none !important; width:100% !important; height:330px !important; min-height:0 !important;
  }
  ${FLEET} .sx-sw__side { order:2 !important; padding:10px 12px !important; }
  ${FLEET} .sx-sw__list { padding-bottom:0 !important; }
  ${FLEET} .sx-sw-verbs { order:3 !important; flex-wrap:wrap !important; }
  ${FLEET} .sx-sw__stats { order:4 !important; }
  ${SALE} .sx-sw__list {
    display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important;
    gap:4px !important; padding:0 6px 0 0 !important; margin:0 !important; flex:none !important;
    max-height:112px !important; overflow:hidden auto !important; mask-image:none !important;
  }
  ${SALE} .sx-sw__list > .orr-extent { grid-column:1 / -1 !important; }
  ${SALE} .sx-sw__list > .orr-extent::before { left:auto !important; right:-5px !important; }
  ${SALE} .sx-sw-row {
    display:grid !important; grid-template-columns:30px minmax(0,1fr) !important;
    gap:2px 6px !important; padding:5px 6px !important; min-height:52px !important;
    min-width:0 !important; margin:0 !important;
  }
  ${SALE} .sx-sw-row__sub { display:none !important; }
  ${SALE} .sx-sw-row__name { font-size:14px !important; }
  ${SALE} .sx-sw-row__price { font-size:13px !important; }
  @media (max-height:780px) {
    ${SALE} .sx-sw__list { max-height:96px !important; }
    ${SALE} .sx-sw-row { min-height:44px !important; padding-block:2px !important; }
  }
  @media (max-height:720px) {
    ${SALE} .sx-sw__list { max-height:48px !important; }
  }
  /* Touch moves the Fleet nameplate out of the stage. The sale price panel
     already names the selected ship in either DOM position. */
  ${SALE} .sx-sw__nameplate { display:none !important; }
  ${SALE} .sx-sw__stage {
    order:1 !important; position:relative !important; inset:auto !important; overflow:hidden !important;
    width:100% !important; height:clamp(174px,calc(40dvh - 118px),256px) !important; min-height:0 !important; flex:none !important;
  }
  /* Keep the rotating words thin on the bezel, with a finger-sized hit area. */
  ${SALE} .sx-sw__camera [data-camera] {
    min-width:44px !important; min-height:44px !important; background:none !important;
    border:0 !important; box-shadow:none !important; color:#f1eee6 !important;
  }
  ${SALE} .sx-sw__camera [data-camera]::before {
    content:"" !important; display:block !important; position:absolute !important; inset:50% 0 auto !important;
    transform:translateY(-50%) !important; width:100% !important; height:18px !important; margin:0 !important;
    z-index:-1 !important; background:#202124 !important; border:1px solid #595959 !important;
  }
  ${SALE} .sx-sw__camera [data-camera].is-current::before {
    background:#352a16 !important; border-color:#f2b950 !important;
  }
  ${SALE} :is(.sx-sw__socket-word, .sx-sw__salering-cap) {
    font-size:12px !important; font-stretch:normal !important; font-variation-settings:"wdth" 100,"wght" 650 !important;
    letter-spacing:0 !important;
  }
  ${YARD} :is(.sx-sw__side, .sx-sw__stats, .sx-sw-verbs) {
    position:relative !important; inset:auto !important; width:100% !important; max-width:100% !important;
    height:auto !important; max-height:none !important; min-width:0 !important; flex:none !important;
    overflow:visible !important; mask-image:none !important; box-sizing:border-box !important;
  }
  ${SALE} .sx-sw__side {
    order:2 !important; display:grid !important; grid-template-columns:minmax(0,1fr) auto !important;
    gap:4px 8px !important; padding:8px 12px !important;
  }
  ${SALE} .sx-sw__side > * { grid-column:1 / -1 !important; margin:0 !important; min-width:0 !important; }
  ${SALE} .sx-sw__side > .sx-sw-side__name {
    grid-area:1 / 1 !important; font-size:21px !important; line-height:1.1 !important; overflow-wrap:anywhere !important;
  }
  ${SALE} .sx-sw__side > .sx-sw-side__class { grid-area:2 / 1 !important; }
  ${SALE} .sx-sw__side > .sx-sw-side__hero { grid-area:1 / 2 / 3 !important; text-align:right !important; }
  ${SALE} .sx-sw-side__hero .k-hero__n { font-size:23px !important; line-height:1.1 !important; }
  ${SALE} .sx-sw-side__hero .k-hero__w { display:block !important; font-size:12px !important; }
  ${SALE} .sx-sw__side > .sx-buybar { grid-row:3 !important; gap:8px !important; flex-wrap:wrap !important; }
  ${SALE} .sx-sw__side > .sx-sw-side__details { grid-row:4 !important; }
  ${SALE} .sx-sw-side__details > summary { min-height:44px !important; line-height:44px !important; }
  ${SALE} .sx-sw-verbs { order:3 !important; flex-wrap:wrap !important; margin:0 !important; }
  ${SALE} .sx-sw__stats { order:4 !important; padding-bottom:12px !important; }
  ${SALE} :is(.sx-buybar, .sx-sw-verbs) button { min-height:44px !important; }
}
}
`;

export function injectOrreryShipworks(doc = globalThis.document) {
  injectOrreryMobileScreens(doc);
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
