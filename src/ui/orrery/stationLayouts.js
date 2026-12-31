// ORRERY composition for the station's shell (design/frontend/ORRERY.md §6 Station): the berth's
// name, the purse, the four ship vitals as small dials of light, the destination rail with the Hand,
// and Undock as the one primary verb. It styles the shell's existing nodes (the station checks read
// their classes, roles and widths) and pins nothing: every rule is scoped to `.orr-station`.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { injectOrreryMobileScreens } from './mobileScreenLayouts.js';
import { arcD, polar, ticksD } from './svg.js';
import { round2 } from '../../core/math.js';

const STYLE_ID = 'sf-orrery-station';

// One dial: a 260-degree arc open at the foot, quarter ticks outside it, the fill as a unit-length
// dash with a bead at its live end. Returned as markup because the vitals row is rebuilt as a string.
const DIAL = { w: 76, h: 50, cx: 38, cy: 30, r: 23, from: -130, to: 130 };

export function vitalDialSvg({ frac = 0, bare = false } = {}) {
  const { w, h, cx, cy, r, from, to } = DIAL;
  const v = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  const d = arcD(cx, cy, r, from, to);
  const ticks = ticksD(cx, cy, r + 2.5, 4, { len: 3, from, to, inward: false });
  // the bead rides a hand that turns about the dial's centre, so it and the arc glide together
  const fill = bare ? ''
    : `<path class="orr-vdial__bloom" d="${d}" pathLength="1" stroke-dasharray="${round2(v)} 1"/>`
      + `<path class="orr-vdial__fill" d="${d}" pathLength="1" stroke-dasharray="${round2(v)} 1"/>`
      + `<g class="orr-vdial__hand" style="transform:rotate(${round2(from + (to - from) * v)}deg)"${v > 0.004 ? '' : ' opacity="0"'}>`
      + `<circle class="orr-vdial__bead" cx="${cx}" cy="${cy - r}" r="2.3"/></g>`;
  return `<svg class="orr-vdial" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" focusable="false">`
    + `<path class="orr-vdial__track${bare ? ' is-bare' : ''}" d="${d}"/>`
    + `<path class="orr-vdial__ticks" d="${ticks}"/>${fill}</svg>`;
}

/** Move an existing dial to a new value in place (the arc and the bead glide; nothing is rebuilt). */
export function setVitalDial(svgEl, frac) {
  if (!svgEl || typeof svgEl.querySelector !== 'function') return false;
  const fill = svgEl.querySelector('.orr-vdial__fill');
  const hand = svgEl.querySelector('.orr-vdial__hand');
  if (!fill || !hand) return false;
  const { from, to } = DIAL;
  const v = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  fill.style.strokeDasharray = `${round2(v)} 1`;
  const bloom = svgEl.querySelector('.orr-vdial__bloom');
  if (bloom) bloom.style.strokeDasharray = `${round2(v)} 1`;
  hand.style.transform = `rotate(${round2(from + (to - from) * v)}deg)`;
  if (v > 0.004) hand.removeAttribute('opacity'); else hand.setAttribute('opacity', '0');
  return true;
}

/** "86 / 100" → a numeral and its denominator (same text, so every reader still sees "86 / 100").
 *  Some locales group thousands with a space: "12 345 / 20 000". */
export function vitalValueHtml(value, escape) {
  const text = String(value == null ? '' : value);
  const m = /^\s*([-+]?\d[\d\s,.]*?)(\s*\/\s*.+)$/.exec(text);
  if (!m) return `<b class="orr-vnum is-word">${escape(text)}</b>`;
  return `<b class="orr-vnum">${escape(m[1])}</b><span class="orr-vden">${escape(m[2])}</span>`;
}

const S = 'html body #screens > .sx-berth.orr-station';
const D = 'html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station';
const BONE = '236 230 216';

const buildStyles = () => `

/* Two interlocking plates split at the door seam. Keep both halves in the
   same clock so either animationend can retire the whole print. */
@layer base {
  /* The backdrop normally seats every sibling in the station grid. */
  ${S} > .sx-shutter {
    position:absolute !important; inset:0 !important; z-index:35 !important; pointer-events:none !important;
    overflow:clip; contain:strict; --travel:245ms; --lip:clamp(10px, 2vh, 24px);
  }
}
${S} > .sx-shutter[data-back] { scale:-1 1; --travel:190ms; }
${S} > .sx-shutter::before, ${S} > .sx-shutter::after {
  content:""; position:absolute; inset:-8% -3% 49.7%; pointer-events:none;
  background:
    linear-gradient(90deg, #fff3d7 0 8%, transparent 8% 90%, #ff6146 90%) bottom / 100% 3px no-repeat,
    repeating-linear-gradient(115deg, #0b1015 0 8px, #f7b83d 8px 17px) bottom / 100% var(--lip) no-repeat,
    linear-gradient(102deg, transparent 19%, #f7b83d 19% 19.4%, #121d26 19.4% 21%, #34424c 21% 21.2%, transparent 21.2% 76%, #0c1015 76% 86%, transparent 86%),
    radial-gradient(#273643 25%, transparent 26%) 0 0 / 9px 9px, #0c1219;
  transform-origin:50% 100%; transform:skewY(-2.8deg);
  animation:sx-split var(--travel) cubic-bezier(.34,.05,.21,1) both;
}
${S} > .sx-shutter::after { inset:49.7% -3% -8%; transform-origin:50% 50%; transform:rotate(180deg) skewY(-2.8deg); --out:110%; }
@keyframes sx-split { to { translate:0 var(--out,-110%); } }
html:is(.sf-reduce-motion,.sf-reduce-flash) .sx-shutter { display:none; }

${S} :is(.sx-dh__door,.sx-cc__name) { transform-origin:left center; }
@media (forced-colors:none) {
  /* The ink follows the length of the actual door name, clear of its badge. */
  ${S} .sx-cc-door__title > span { position:relative; isolation:isolate; }
  ${S} .sx-cc-door__title > span::before {
    content:""; position:absolute; z-index:-1; pointer-events:none; inset:-.04em -.23em -.07em;
    background:#f7b83d; transform-origin:left; scale:0 1;
    clip-path:polygon(2% 5%,97% 0,94% 13%,100% 16%,97% 68%,100% 81%,95% 82%,97% 96%,0 100%,3% 68%,0 67%);
  }
  ${S} .sx-cc-door:is(:hover,:focus-visible,:active) .sx-cc-door__title > span::before { scale:1; }
  @layer base {
    ${S} .sx-cc-door:is(:hover,:focus-visible,:active) .sx-cc-door__title > span {
      color:#110f0a !important; text-shadow:none !important;
    }
  }
}
${S}[data-so-motion="on"] {
  & .sx-cc-door__title > span::before { transition:scale 155ms cubic-bezier(.15,.9,.3,1.12); }
  & :is(.sx-cc-door__key,.sx-cc-door__title,.sx-tile__key,.sx-tile__label,.sx-dock__back-label,.sxb-launch__label,
        .sx-cc-svc__item-label,.sx-cc-svc__primary-label,.sx-ct-row__type,.sx-bar-row__mark,.sx-ind-row__body) {
    transition:translate 165ms cubic-bezier(.18,1.38,.36,1),scale 155ms ease-out,rotate 175ms ease-out; }
  & .sx-cc-door:is(:hover,:focus-visible) .sx-cc-door__key { rotate:-7deg; scale:1.12; }
  & .sx-cc-door:is(:hover,:focus-visible) .sx-cc-door__title { translate:3px -2px; }
  & .sx-cc-door:active .sx-cc-door__title { scale:.95 .86; transition-duration:55ms; }
  & .sx-tile:is(:hover,:focus-visible) .sx-tile__key { translate:0 -2px; rotate:-5deg; }
  & .sx-tile[aria-selected="true"] .sx-tile__label { animation:sx-key-stamp 215ms ease-out; }
  & .sx-dock__back:is(:hover,:focus-visible) .sx-dock__back-label { translate:-4px 0; }
  & button:is(:hover,:focus-visible):not(:disabled,[aria-disabled="true"])
    :is(.sxb-launch__label,.sx-cc-svc__item-label,.sx-cc-svc__primary-label,.sx-ct-row__type,.sx-ind-row__body) { translate:3px 0; }
  & button:active:not(:disabled,[aria-disabled="true"])
    :is(.sx-tile__label,.sxb-launch__label,.sx-cc-svc__item-label,.sx-cc-svc__primary-label) { scale:.94 .88; transition-duration:55ms; }
  & .sx-bar-row:is(:hover,:focus-visible) .sx-bar-row__mark { scale:1.28; rotate:45deg; }
  & .sx-mkt-row .sx-mkt-row__commodity { transition:translate 155ms ease-out; }
  & .sx-mkt-row:is(:hover,:focus-visible) .sx-mkt-row__commodity { translate:4px 0; }
  & .sx-mkt-row[aria-selected="true"] .sx-mkt-row__commodity { animation:sx-key-stamp 215ms ease-out; }
  & :is(.sx-qty__b,.sx-qty__max,.sx-rig-fit__open,.sx-mkt-filter,.sx-sw-verb):active:not(:disabled,[aria-disabled="true"]) { scale:.97 .93; }
}
@keyframes sx-key-stamp { from { scale:.87 1.1; } 62% { scale:1.045 .94; } to { scale:1; } }

/* ---- the head: one title size on every tab, a bone rule, the finder as a word ---------------- */
${S} .sxb-berth__name, ${S} .sxb-berth__name.k-t-hero, ${S} .sxb-berth__name.k-t-title,
${S} .sxb-berth__name.fh-hero, ${S} .sxb-berth__name.fh-title {
  font-size:clamp(30px, 2.35vw, 46px) !important; line-height:1 !important; letter-spacing:.01em; }
${S} .so-station-title { width:max-content !important; max-width:100%; }
${S} .sxb-berth__lamp { display:none !important; }
${S} .sxb-signs:empty { display:none !important; }
${S} .sxb-berth__name, ${S} .sxb-berth__ident .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; }
${S} .sxb-berth__ident .sf-entity-link { font:inherit !important; letter-spacing:inherit !important; text-transform:inherit !important; color:inherit !important; }
${S} :is(.sxb-berth__name, .sxb-berth__ident .sf-entity-link):is(:hover, :focus-visible) { text-decoration:underline 1px rgb(${BONE} / .45) !important;
  text-underline-offset:4px; outline:none !important; }
${S} .sxb-berth__ident { color:rgb(${BONE} / .72) !important; }
${S} .sxb-berth__ident::before { background:rgb(${BONE} / .7) !important; box-shadow:none !important; }
${S} .sxb-next__t { color:rgb(248 244 234) !important; }
${S} .sxb-next__w { color:rgb(${BONE} / .78) !important; }
${S} .sxb-event__badge { color:rgb(248 244 234) !important; background:none !important; border:0 !important; }
${S} :is(.sxb-event__badge, .sxb-event__title, .sxb-next__t) { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important;
  font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; font-size: 12px !important; letter-spacing:.06em !important; text-transform:uppercase; }
${S} .sxb-next { color:rgb(${BONE} / .78) !important; }
${S} .sxb-next:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; }
${S} .sxb-next__bead { background:rgb(${BONE} / .85) !important; color:rgb(${BONE} / .85) !important; box-shadow:none !important; }
${S} :is(.sxb-next__n, .sxb-next__x) { color:rgb(${BONE} / .7) !important; }
${S} .sxb-next__x:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; }
${S} .so-command-trigger > .so-icon { display:none !important; }
${S} .dp-title__rule { background:linear-gradient(90deg, rgb(${BONE} / .6), rgb(${BONE} / 0)) !important; height:2px !important; box-shadow:none !important; }
${S} .so-command-trigger { background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;
  min-height:0 !important; height:auto !important; padding:4px 0 !important; gap:9px !important; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%;
  font-weight:650; font-size: 12px !important; letter-spacing:.22em; text-transform:uppercase; color:rgb(${BONE} / .72) !important; }
${S} .so-command-trigger * { color:inherit !important; }
${S} .so-command-trigger::before, ${S} .so-command-trigger::after { display:none !important; }
${S} .so-command-trigger .so-icon { width:14px; height:14px; }
/* the key hint is a word after a dot, never a drawn key cap */
${S} .so-command-trigger .dp-kbd { background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important;
  padding:0 !important; font:inherit !important; font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .5) !important;
  display:inline-block !important; white-space:nowrap !important; }
${S} .so-command-trigger .dp-kbd::before { content:"· "; color:rgb(${BONE} / .4); }
${S} .so-command-trigger:is(:hover, :focus-visible) { color:rgb(246 241 230) !important; outline:none !important; }
${S} .so-command-trigger:focus-visible { color:var(--dp-hand, #f2b950) !important; }

/* ---- the crown: the purse is the one numeral; the vitals are dials of light under it ----------- */
/* ui-polish-400: crown readings wear the promise-scale hairline card (1px bone ~18% / radius 10 /
   faint fill / padded); shade-pool ::before stands down. Densify radius 8→6 on short/narrow. */
${S} .sxb-crown { position:relative !important; isolation:isolate; box-sizing:border-box !important;
  background:rgb(${BONE} / .025) !important; border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  box-shadow:none !important; padding:16px 18px !important; }
${S} .sxb-crown::before { content:none; display:none; }
@media (max-height:820px) { ${S} .sxb-crown { border-radius:2px; } }
@media (max-height:460px) { ${S} .sxb-crown { border-radius:2px; } }
@media (max-height:400px) { ${S} .sxb-crown { border-radius:2px; } }
@media (max-width:760px) { ${S} .sxb-crown { border-radius:2px; } }
@media (max-width:820px) { ${S} .sxb-crown { border-radius:2px; } }
@media (max-width:1100px) { ${S} .sxb-crown { padding:12px 10px !important; } }
@media (max-height:600px) { ${S} .sxb-crown { padding:10px 10px !important; } }
@media (max-height:540px) { ${S} .sxb-crown { padding:4px 6px !important; } }
@media (max-height:460px) { ${S} .sxb-crown { padding:4px 6px !important; } }
@media (max-width:560px) { ${S} .sxb-crown { padding:14px 16px !important; } }
${S} .sxb-purse__value { color:rgb(248 244 234) !important; text-shadow:0 0 22px rgb(0 0 0 / .55) !important;
  font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 500 !important;
  font-weight:500 !important; font-size:40px !important; line-height:1 !important; letter-spacing:.01em !important; font-variant-numeric:tabular-nums; }
${S} .sxb-purse__label { color:rgb(${BONE} / .6) !important; }
${S} .sxb-vitals { display:flex !important; flex-wrap:nowrap !important; justify-content:flex-end; align-items:flex-start; gap:6px 6px !important;
  list-style:none; margin:10px 0 0 !important; padding:0 !important; background:none !important; border:0 !important; }
${S} .sxb-vital { display:flex !important; flex-direction:column; align-items:center; position:relative; min-width:132px !important; width:auto !important; flex:none !important;
  margin:0 !important; padding:0 !important; gap:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
${S} .sxb-vital::before, ${S} .sxb-vital::after { display:none !important; }
/* The authored narrow-frame wrap (station.css ≤1280px, two gauges per row inside the crown
   column) is defeated by this sheet's !important nowrap — 4×132px readings then overflow the
   326px column leftward and print over the news tape. Restoring wrap at the same breakpoint
   keeps the one-row strip at real widths and stacks it 2×2 when the frame narrows. */
@media (max-width:1280px) { ${S} .sxb-vitals { flex-wrap:wrap !important; } }
@media (min-width:900px) { ${S} .sxb-berth > .sxb-handoff { max-width:max(320px, calc(100vw - 816px)) !important; }
  /* the next step's title is one line (OPEN YOUR HOLD, not OPEN YOUR / HOLD); its sentence wraps instead */
  ${S} .sxb-next__t { white-space:nowrap !important; flex:none !important; } }
${S} .sxb-vital__head { display:flex !important; flex-direction:column; align-items:center; gap:1px; background:none !important; border:0 !important;
  box-shadow:none !important; padding:0 !important; min-height:0 !important; width:auto !important; color:inherit; cursor:default; }
${S} button.sxb-vital__head { cursor:pointer; }
${S} .sxb-vital__head > .so-icon { display:none !important; }
${S} .sxb-vital__track { order:-1; display:block !important; position:relative; width:92px !important; height:60px !important; margin:0 !important;
  background:none !important; border:0 !important; box-shadow:none !important; overflow:visible !important; }
${S} .sxb-vital__track > .sxb-vital__fill { display:none !important; }
${S} .sxb-vital > .orr-vdial-bare { display:block; width:92px; height:60px; }
${S} .orr-vdial { display:block; width:92px; height:60px; overflow:visible; }
${S} .orr-vdial path { fill:none; stroke-linecap:butt; }
${S} .orr-vdial__track { stroke:rgb(${BONE} / .4); stroke-width:3; }
${S} .orr-vdial__track.is-bare { stroke-dasharray:1.5 3.2; stroke:rgb(${BONE} / .32); stroke-width:3; }
${S} .orr-vdial__ticks { stroke:rgb(${BONE} / .46); stroke-width:1.5px; vector-effect:non-scaling-stroke; }
${S} .orr-vdial__fill { stroke:rgb(${BONE} / .86); stroke-width:3; transition:stroke-dasharray .6s cubic-bezier(.3, 1.2, .5, 1); }
${S} .orr-vdial__bloom { stroke:rgb(255 240 214 / .2); stroke-width:8; transition:stroke-dasharray .6s cubic-bezier(.3, 1.2, .5, 1); }
${S} .orr-vdial__bead { fill:rgb(246 241 230); }
${S} .orr-vdial__hand { transform-box:view-box; transform-origin:38px 30px; transition:transform .6s cubic-bezier(.3, 1.2, .5, 1); }
${S} .sxb-vital[data-tone='warn'] .orr-vdial__fill { stroke:rgb(250 247 238); }
${S} .sxb-vital[data-tone='warn'] .orr-vdial__track { stroke:rgb(${BONE} / .5); stroke-dasharray:2 2.4; }
${S} .sxb-vital[data-tone='warn'] [data-vital-act] { color:rgb(250 247 238) !important; }
${S} .sxb-vital[data-tone='warn'] [data-vital-act] .orr-act__cost { color:rgb(${BONE} / .85); }
${S} .sxb-vital[data-tone='bad'] .orr-vdial__fill { stroke:var(--dp-danger, #ff5038); }
${S} .sxb-vital[data-tone='bad'] .orr-vdial__bloom { stroke:rgb(255 80 56 / .22); }
${S} .sxb-vital[data-tone='bad'] .orr-vdial__bead { fill:var(--dp-danger, #ff5038); }
${S} .sxb-vital__value { position:absolute !important; left:0; right:0; top:21px; margin:0 !important; padding:0 !important; text-align:center; pointer-events:none;
  display:flex; flex-direction:column; align-items:center; line-height:1 !important; background:none !important; color:rgb(246 241 230) !important; }
${S} .sxb-vital__value .orr-vnum { font-family:var(--dp-face-display, "Archivo"); font-stretch:100%; font-weight:600; font-size:18px; letter-spacing:0;
  font-variant-numeric:tabular-nums; }
${S} .sxb-vital__value .orr-vnum.is-word { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:700; font-size: 12px; letter-spacing:.18em;
  text-transform:uppercase; margin-top:5px; }
${S} .sxb-vital__value .orr-vden { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:600; font-size: 12px; letter-spacing:.1em;
  margin-top:2px; font-size: 12px !important; color:rgb(${BONE} / .7); white-space:nowrap; }
${S} .sxb-vital[data-tone='bad'] .sxb-vital__value { color:var(--dp-danger, #ff5038) !important; }
${S} .sxb-vital__label { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size: 12px !important;
  letter-spacing:.22em !important; text-transform:uppercase; color:rgb(${BONE} / .72) !important; margin-top:0; }
${S} button.sxb-vital__head:is(:hover, :focus-visible) .sxb-vital__label { color:rgb(246 241 230) !important; }
${S} button.sxb-vital__head:focus-visible { outline:none !important; }
${S} button.sxb-vital__head:focus-visible .sxb-vital__label { color:var(--dp-hand, #f2b950) !important; }
${S} .sxb-vital__acts { display:flex !important; flex-direction:column; align-items:center; gap:3px; margin-top:5px !important; min-height:0 !important; }
${S} .sxb-vital__acts:empty { display:none !important; }
${S} .sxb-vital [data-vital-act] { display:inline-flex !important; align-items:baseline; gap:6px; white-space:nowrap;
  background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;
  min-height:0 !important; min-width:0 !important; height:auto !important; padding:2px 0 !important; margin:0 !important;
  font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size: 12px !important; letter-spacing:.12em !important;
  text-transform:uppercase; color:rgb(${BONE} / .88) !important; }
${S} .sxb-vital [data-vital-act]::after { display:none !important; }
/* the verb's notch: a small chevron in bone; it lights with the verb */
${S} .sxb-vital [data-vital-act]::before { content:"\u203A" !important; display:inline !important; position:static !important; inset:auto !important;
  width:auto !important; height:auto !important; background:none !important; border:0 !important; box-shadow:none !important; transform:none !important;
  font-size:12px; letter-spacing:0; color:rgb(${BONE} / .55); }
${S} .sxb-vital [data-vital-act] .orr-act__sep { display:none; }
${S} .sxb-vital [data-vital-act] .orr-act__detail { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
${S} .sxb-vital [data-vital-act] .orr-act__cost { letter-spacing:.1em; color:rgb(${BONE} / .7); }
${S} .sxb-vital [data-vital-act]:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${S} .sxb-vital [data-vital-act]:is(:hover, :focus-visible)::before { color:var(--dp-hand, #f2b950); }
${S} .sxb-vital [data-vital-act]:is(:hover, :focus-visible) .orr-act__cost { color:rgb(255 217 140 / .8); }
${S} .sxb-vital [data-vital-act]:is(.is-disabled, [aria-disabled='true'], :disabled) { color:rgb(${BONE} / .6) !important; }
${S} :is(.sxb-vital__ok, .sxb-crown .sxb-vital__ok) { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip:rect(0 0 0 0); white-space:nowrap; color:rgb(${BONE} / .6) !important; }
/* a reading that is a word (CREDIT LINE OPEN) is wider than any ring: it stands on the numerals' line
   and the empty ring under it steps aside, so the word never crosses a scale */
${S} .sxb-vital:has(.sxb-vital__value .orr-vnum.is-word) > .orr-vdial-bare { visibility:hidden; }
${S} .sxb-vital--industry .sxb-vital__value { position:static !important; margin-top:2px !important; pointer-events:auto; }
${S} .sxb-vital--industry .sxb-vital__value .orr-vnum.is-word { margin-top:0; letter-spacing:.12em; }

/* ---- the law desk: a fine on the counter is a head reading with its three answers ----------------- */
/* lawFineDesk.js mounts into the crown and brought no station grammar with it: the panel sat at the
   crown's alignment edge as a line of body text with three unmarked words. It speaks in the label
   face and the station's own word-verbs, and (>=1101, where the crown is a card) shares the top row
   with the credits, so the readings keep their row and the tab loses no height to it. */
${S} .sxb-law-fine { font-family:var(--dp-face-label, "Archivo") !important; text-align:left !important; }
${S} .sxb-law-fine > [role='status'] { flex:1 1 100% !important; font-stretch:112%; font-weight:650; font-size:12px !important;
  letter-spacing:.12em !important; text-transform:uppercase; color:rgb(${BONE} / .72) !important; }
${S} .sxb-law-fine > button { display:inline-flex !important; align-items:center; gap:5px; min-height:0 !important; height:auto !important;
  padding:1px 0 !important; border:0 !important; background:none !important; box-shadow:none !important; clip-path:none !important;
  font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size:12px !important;
  letter-spacing:.1em !important; text-transform:uppercase; color:rgb(${BONE} / .88) !important; }
${S} .sxb-law-fine > button::before { content:"\u203A"; display:inline !important; font-size:12px; letter-spacing:0; color:rgb(${BONE} / .55); }
${S} .sxb-law-fine > button::after { display:none !important; }
${S} .sxb-law-fine > button:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; }
${S} .sxb-law-fine > button:focus-visible { outline:2px solid var(--dp-hand, #f2b950) !important; outline-offset:2px !important; }
${S} .sxb-law-fine > button:disabled { color:rgb(${BONE} / .5) !important; cursor:default; }
/* >=1101 the crown is a card and the credits hold its top-right: the desk takes the empty top-left
   as a seated notice. Absolute, so it contributes nothing to the card's width or height — a desk in
   flow grew the crown column and cut "SOLAR CONCORD NAVY" off the title at 1280 (bench 2026-11-15). */
@media (min-width:1101px) {
  ${D} .sxb-crown > .sxb-law-fine { position:absolute !important; left:18px; top:16px; width:auto !important;
    max-width:min(560px, 55%) !important; }
}

/* ---- the foot: destinations as words on a ruled line with the Hand; comms and help as words ---- */
${S} .sxb-ops, ${S} .sxb-ops .of-facility-rail { align-items:flex-start !important; }
${S} .sxb-ops { flex-wrap:nowrap !important; column-gap:clamp(16px, 2vw, 40px) !important; }
${S} .sxb-ops .of-facility-rail { flex:0 1 auto !important; min-width:0 !important; max-width:58vw !important; }
${S} .sxb-ops .sx-comms { margin-left:48px !important; flex:none !important; }
${S} .sxb-ops .sxb-launch-seat { margin-left:auto !important; }
${S} .sxb-ops .sxb-launch-seat { flex:none !important; }
${S} .sxb-ops .sx-tile__seat { display:none !important; }
${S} :is(.sxb-ops .so-berth-status, .sx-comms__toggle, .sxb-help) > .so-icon { display:none !important; }
${S} .sxb-ops .orr-stationrow__beam { display:none !important; }
/* weight, not wire: the tab rail is a luminous band under a 2px line, 1.5px fine ticks, 2px station ticks; the needle has body */
${S} .sxb-ops .orr-stationrow__rule { background:linear-gradient(90deg, rgb(${BONE} / 0), rgb(${BONE} / .3) 40px, rgb(${BONE} / .3) calc(100% - 40px), rgb(${BONE} / 0)) 0 6.5px / 100% 7px no-repeat; }
${S} .sxb-ops .orr-stationrow:is(:hover, :focus-within) .orr-stationrow__rule { background:linear-gradient(90deg, rgb(${BONE} / 0), rgb(${BONE} / .38) 40px, rgb(${BONE} / .38) calc(100% - 40px), rgb(${BONE} / 0)) 0 6.5px / 100% 7px no-repeat; }
${S} .sxb-ops .orr-stationrow__rule path.orr-rest { stroke:rgb(${BONE} / .62); stroke-width:2px; }
${S} .sxb-ops .orr-stationrow__rule path.orr-faint { stroke:rgb(${BONE} / .26); stroke-width:1.5px; }
${S} .sxb-ops .orr-stationrow__rule path.orr-stationrow__tick { stroke-width:2px; }
${S} .sxb-ops .orr-stationrow__blade { stroke:rgb(246 241 230 / .9); stroke-width:1.4px; stroke-linejoin:round; }
${S} .sxb-ops .orr-stationrow__glow { opacity:.16; }
${S} .sxb-ops .orr-stationrow__bead { r:3.6px; }
/* the old etched hairline under the group retires: the rail of light is the one rule the tabs stand on */
${S} .sxb-ops .sx-dock__group--nav::after { display:none !important; }
${S} .sxb-ops .so-berth-status { align-self:flex-start !important; height:auto !important; min-height:0 !important; padding:13px 0 0 !important; gap:8px;
  margin-left:clamp(28px, 3vw, 56px) !important; flex:none !important; }
${S} .sxb-ops .so-berth-status { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip:rect(0 0 0 0) !important;
  padding:0 !important; margin:0 !important; }
${S} .sxb-ops .sx-comms { align-self:flex-start !important; margin-top:9px !important; }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { display:inline-flex !important; align-items:center; }
${S} .sxb-ops .sxb-launch-seat { align-self:flex-start !important; margin-top:-8px !important; }
${S} .sxb-ops .sx-dock__group--nav { gap:0 clamp(28px, 2.2vw, 44px) !important; padding-left:6px !important; flex-wrap:nowrap !important; }
@media (max-width:1500px) {
  ${S} .sxb-vital { width:112px !important; }
  ${S} .sxb-vital [data-vital-act] { font-size: 12px !important; letter-spacing:.08em !important; }
  ${S} .sxb-ops .sx-dock__group--nav { gap:0 16px !important; }
  ${S} .sxb-ops .sx-tile__label { letter-spacing:.16em !important; }
  ${S} .sxb-ops .of-facility-rail { max-width:64vw !important; }
}
@media (max-width:900px) {
  /* the crown's vital row is nowrap at berth width — once the berth stacks single-column the
     crown only has the panel's width, and the row's overhang walks its leftmost dials (Hull,
     Repair, Insure) off the left edge of the glass or clips them inside the crown (D112, and
     the same collision at 701–900 — REV-D112). Let the readings wrap, anchored left where the
     player's eye starts. */
  ${S} .sxb-vitals { flex-wrap:wrap !important; justify-content:flex-start !important; gap:8px 10px !important; }
  ${S} .sxb-vital { width:auto !important; min-width:96px !important; }
}
${S} .sxb-ops .sx-tile { background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;
  color:rgb(${BONE} / .58) !important; padding:6px 2px !important; }
${S} .sxb-ops .sx-tile::before, ${S} .sxb-ops .sx-tile::after { display:none !important; }
/* the lamp bar survives the strip above for the two states that must read at a glance: the keyboard's
   focus and CURRENT; the ink stays bone — the rail's cursor is bone, the tab row owns the one amber Hand */
${S} .sxb-ops .sx-tile:focus-visible::after { display:block !important; content:""; position:absolute; left:50%; bottom:0; translate:-50% 0;
  width:100%; height:2px; background:rgb(${BONE} / .85); box-shadow:none; }
${S} .sxb-ops .sx-tile.is-active::after { display:block !important; content:""; position:absolute; left:50%; bottom:0; translate:-50% 0;
  width:100%; height:2px; background:rgb(248 244 234); box-shadow:0 0 8px rgb(248 244 234 / .4); }
/* the kit's legend keys widen their face on hover; a destination's hitbox never moves, so the face is pinned */
${S} .sxb-ops .sx-tile, ${S} .sxb-ops .sx-tile:is(:hover, :focus, :focus-visible, .is-active) { font-variation-settings:"wdth" 100, "wght" 560 !important; }
${S} .sxb-ops .sx-tile .sx-tile__label, ${S} .sxb-ops .sx-tile:is(:hover, :focus, :focus-visible, .is-active) .sx-tile__label {
  font-variation-settings:"wdth" 112, "wght" 650 !important; }
${S} .sxb-ops .sx-tile__label { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size: 12px !important;
  letter-spacing:.22em !important; text-transform:uppercase; color:inherit !important; }
${S} .sxb-ops .sx-tile__seat { color:inherit !important; background:none !important; border:0 !important; box-shadow:none !important; }
${S} .sxb-ops .sx-tile__seat::before, ${S} .sxb-ops .sx-tile__seat::after { display:none !important; }
${S} .sxb-ops .sx-tile__seat .so-icon { stroke:currentColor; }
${S} .sxb-ops .sx-tile:is(:hover, :focus-visible) { color:rgb(${BONE} / .9) !important; outline:none !important; }
${S} .sxb-ops .sx-tile.is-active { color:rgb(248 244 234) !important; }
${S} .sxb-ops .sx-tile.is-active .sx-tile__label { text-shadow:0 0 14px rgb(0 0 0 / .7); }
${S} .sxb-ops .sx-tile__badge { order:3 !important; display:inline-flex; align-items:center; justify-content:center; min-width:16px; height:16px;
  padding:0 5px !important; margin:0 0 0 7px !important; border:0 !important; border-radius:999px !important; background:rgb(240 163 58) !important;
  color:rgb(16 17 20) !important; font-weight:800 !important; font-size: 12px !important; line-height:16px !important; letter-spacing:0 !important; }
${S} .sxb-ops .sx-tile.is-attention .sx-tile__seat::before { display:none !important; }
${S} .sxb-ops .so-berth-status { color:rgb(${BONE} / .7) !important; font-size: 12px !important; letter-spacing:.24em !important; font-weight:650;
  background:none !important; border:0 !important; }
${S} .sxb-ops .so-berth-status .so-icon { color:rgb(${BONE} / .5); }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important;
  clip-path:none !important; min-height:0 !important; min-width:0 !important; height:auto !important; padding:6px 2px !important; gap:8px !important;
  font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size: 12px !important;
  letter-spacing:.22em !important; text-transform:uppercase; color:rgb(${BONE} / .75) !important; }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help)::before, ${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help)::after { display:none !important; }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help) .so-icon { width:14px; height:14px; }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help):is(:hover, :focus-visible, [aria-expanded='true']) { color:rgb(246 241 230) !important; outline:none !important; }
${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help):focus-visible { color:var(--dp-hand, #f2b950) !important; }
${S} .sxb-ops .sx-comms__count { background:none !important; border:0 !important; color:rgb(248 244 234) !important; font-weight:700; }
/* the receipt is a line of light over the foot, not a card: the arrow, what cleared, the sum.
   It grows LEFTWARD from the comms words (D265: at <=1500 the old rightward box ran past the
   viewport edge and pushed its delta offscreen), and a long sentence - a PA line, a berth note -
   wraps inside the bound instead of overflowing as one unbreakable run. */
/* The receipt is a live player line: it takes its OWN row at the head of the foot and nothing
   floats over a choice. The old corner-seat floats covered this tab's verbs (bench 2026-11-14:
   3 verb hits on shipworks) and ran off-glass at <=1500; the flow lane is the one the narrow
   band and the Market already proved — nothing covered, nothing off-glass, whatever wraps. */
${S} .sxb-ops .sx-receipt { position:static !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important;
  order:-1 !important; flex:1 0 100% !important; width:100% !important; max-width:100% !important; box-sizing:border-box;
  top:auto !important; left:auto !important; right:auto !important; bottom:auto !important; padding:4px 0 !important;
  flex-wrap:wrap !important; gap:2px 12px !important; white-space:normal !important; isolation:isolate; }
${S} .sxb-ops:has(> .sx-comms > .sx-receipt:not([hidden])) { flex-wrap:wrap !important; }
${S} .sxb-ops:has(> .sx-comms > .sx-receipt:not([hidden])) > .sx-comms { display:contents !important; }
${S} .sxb-ops .sx-receipt::before { content:""; position:absolute; z-index:-1; left:-16px; right:-16px; top:-10px; bottom:-8px; pointer-events:none;
  background:radial-gradient(closest-side, rgb(7 8 10 / .85), rgb(7 8 10 / 0)); }
${S} .sxb-ops .sx-receipt .so-transfer { width:40px; color:rgb(${BONE} / .7); }
${S} .sxb-ops .sx-receipt__kind { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650; font-size: 12px !important;
  letter-spacing:.22em !important; color:rgb(${BONE} / .7) !important; }
${S} .sxb-ops .sx-receipt__title { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size:13px !important;
  letter-spacing:.06em; text-transform:none; line-height:1.4; min-width:0; flex:0 1 auto; white-space:normal; overflow-wrap:break-word;
  color:rgb(248 244 234) !important; }
${S} .sxb-ops .sx-receipt__delta { margin-left:6px !important; font-variant-numeric:tabular-nums; color:rgb(${BONE} / .85) !important; white-space:nowrap !important; }

/* ---- Undock: the one primary verb. Bone at rest; amber where the player reaches; red at risk --- */
${S} .sxb-launch-seat { background:none !important; border:0 !important; box-shadow:none !important; clip-path:none !important; }
${S} .sxb-launch-seat::before, ${S} .sxb-launch-seat::after { display:none !important; }
${S} .sxb-launch { position:relative; display:inline-flex !important; align-items:center; gap:14px !important; overflow:visible !important;
  background:none !important; border:0 !important; border-image:none !important; border-radius:0 !important; box-shadow:none !important; clip-path:none !important;
  min-width:0 !important; min-height:0 !important; height:auto !important; padding:8px 4px 12px !important; color:rgb(246 241 230) !important;
  background-image:none !important; background-size:100% 2px !important;
  background-position:0 100% !important; background-repeat:no-repeat !important; text-shadow:0 0 16px rgb(0 0 0 / .6); }
${S} .sxb-launch::before, ${S} .sxb-launch::after { display:none !important; }
${S} .sxb-launch__light { display:none !important; }
${S} .sxb-launch__copy { display:flex !important; flex-direction:column; align-items:flex-start; gap:4px; }
${S} .sxb-launch__label { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125%; font-variation-settings:"wght" 800, "wdth" 125;
  font-size:20px !important; letter-spacing:.12em !important; text-transform:uppercase; line-height:1 !important; color:inherit !important; }
${S} .sxb-launch__state { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-weight:650 !important; font-size: 12px !important;
  letter-spacing:.24em !important; text-transform:uppercase; line-height:1 !important; color:rgb(${BONE} / .72) !important; }
${S} .sxb-launch > .so-icon { width:22px; height:22px; color:rgb(${BONE} / .7); }
${S} .sxb-launch:is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; outline:none !important; text-shadow:0 0 24px rgb(255 217 140 / .45);
  background-image:linear-gradient(90deg, var(--dp-hand, #f2b950), rgb(242 185 80 / 0)) !important; }
${S} .sxb-launch:is(:hover, :focus-visible) > .so-icon { color:var(--dp-hand, #f2b950); }
${S} .sxb-launch:is(:hover, :focus-visible) .sxb-launch__state { color:rgb(255 217 140 / .75) !important; }
${S} .sxb-launch[data-state='check'] .sxb-launch__state { color:rgb(250 247 238) !important; }
${S} .sxb-launch[data-state='risk'] { background-image:linear-gradient(90deg, var(--dp-danger, #ff5038), rgb(255 80 56 / 0)) !important; }
${S} .sxb-launch[data-state='risk'] .sxb-launch__state { color:var(--dp-danger, #ff5038) !important; }
html.sf-reduce-motion ${S} :is(.orr-vdial__fill, .orr-vdial__hand) { transition:none; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${S} .sxb-tape .sxb-berth__ledger { display:none !important; }
  ${S} .sxb-purse__value { font-size:30px !important; }
  ${S} .sxb-vitals { margin-top:2px !important; gap:4px 12px !important; }
  /* 80px, not 72: at 72 the denominator ("/ 100") was wider than the ring's open foot and sat on its ends */
  ${S} :is(.sxb-vital__track, .sxb-vital > .orr-vdial-bare, .orr-vdial) { width:80px !important; height:53px !important; }
  ${S} .sxb-vital__value { top:13px; }
  ${S} .sxb-vital__value .orr-vden { letter-spacing:.02em !important; }
  ${S} .sxb-vital__value .orr-vnum { font-size:16px; }
  ${S} .sxb-vital__value .orr-vden { font-size: 12px !important; }
  ${S} .sxb-vital__acts { margin-top:2px !important; gap:0 !important; }
}
/* a short screen: the receipt keeps its flow row — the base lane covers every viewport, and a
   floated corner box re-covered verbs and ran off-glass here (bench 2026-11-14). */
/* station.css reserves a 292px (228px under 900) right gutter for the legacy corner crown; the ORRERY
   crown sits in the head grid, so that gutter was a dead third of a 960 screen. Give it back. */
@media (min-width:651px) and (max-width:1100px) {
  ${S} { padding-right:calc(32px * var(--k-s)); }
}
/* …and under 1280 station.css caps the vitals strip at two gauges' width (326px) while keeping it on
   one nowrap line, so at 901-1100 the strip spilled left over the mechanic's note and its last verb
   hung across its neighbour's. Here the note column is a fixed measure and the strip owns the rest. */
@media (min-width:901px) and (max-width:1100px) {
  /* 280px clipped Helios Station's ident to "SOLAR CONCOR" and left the 30px name ~42px short of
     its ink at 960×540 (scroll 322 vs client 280). 360 clears the nameplate + full eyebrow
     ("Trade Hub · Class L · Solar Concord Navy") while the crown still owns the rest. */
  ${S} .sxb-berth.dp-frame__head { grid-template-columns:minmax(0, 360px) minmax(0, 1fr) !important; }
  ${S} .sxb-berth .sxb-crown { width:auto !important; justify-self:stretch !important; left:0 !important; right:auto !important; }
  ${S} .sxb-crown .sxb-vitals { max-width:none !important; gap:6px !important; justify-content:space-between !important; }
  /* a blocked verb ("REPAIR  NO YARD", ~14px wider than a price) left the row 5px too wide for the 6px
     gaps, so MUNITIONS wrapped down over the bay screen; with one on the row the dials close up instead */
  ${S} .sxb-crown .sxb-vitals:has(> .sxb-vital [data-vital-act][aria-disabled="true"]) { column-gap:2px !important; }
  ${S} .sxb-vital { min-width:max-content !important; width:auto !important; }
  ${S} .sxb-crown .sxb-vitals > .sxb-vital:last-child .sxb-vital__acts { position:static !important; width:auto !important; }
  /* LEDGER's word reading (CREDIT LINE OPEN) ran ~70px past its cell over MUNITIONS' numerals: it sets on two
     short lines inside its own cell, as it does at 651–699 */
  ${S} .sxb-crown .sxb-vital--note .sxb-vital__value { white-space:normal !important; max-width:100% !important; box-sizing:border-box !important; }
  ${S} .sxb-crown .sxb-vital--note .orr-vnum.is-word { white-space:normal !important; line-height:1.25 !important; letter-spacing:.12em !important; }
  ${S} .sxb-berth > :is(.sxb-tape, .sxb-handoff) { min-width:0 !important; max-width:100% !important; }
  ${S} .sxb-tape .sxb-event { width:auto !important; max-width:100% !important; min-width:0 !important; }
  /* the next-step card: its title on one line with its count, the sentence under it */
  ${S} .sxb-next { flex-wrap:wrap !important; align-items:baseline !important; row-gap:4px !important; }
  ${S} .sxb-next__t { white-space:nowrap !important; flex:0 1 auto !important; }
  ${S} .sxb-next__n { margin-left:auto !important; }
  ${S} .sxb-next__w { order:3; flex:1 0 100% !important; padding-left:17px !important; }
  /* the foot: seven destinations, comms and Undock on one line — the words close up rather than clip */
  ${S} .sxb-ops .of-facility-rail { max-width:none !important; flex:1 1 auto !important; }
  ${S} .sxb-ops .sx-dock__group--nav { gap:0 9px !important; padding-left:2px !important; }
  ${S} .sxb-ops .sx-tile__label { letter-spacing:.07em !important; }
  ${S} .sxb-ops .sx-comms { margin-left:0 !important; }
  ${S} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { letter-spacing:.14em !important; }
  ${S} .sxb-ops { column-gap:10px !important; }
  ${S} .sxb-launch { gap:10px !important; }
  ${S} .sxb-launch__label { letter-spacing:.08em !important; }
}
/* a short narrow desktop (800×600-class): station.css stacks the head one item per row under 900 and
   caps the vitals at two gauges' width, so the five dials wrapped into three rows and the head ran
   ~500px down over every tab's body. Here the head is three bands: the name with the purse at its
   right, the five dials on one row across the full width, then the mechanic's note and the next step.
   Taller narrow windows (760×900, 768×1024) take it too: their dials stacked into a ~500px tower that
   pushed every tab's body below the foot (ui-polish-185). */
@media (min-width:651px) and (max-width:900px) {
  ${D} .sxb-berth.dp-frame__head { grid-template-columns:minmax(0, 1fr) auto !important;
    grid-template-areas:"title trigger" "crown crown" "tape tape" "handoff handoff" !important; grid-template-rows:auto auto auto auto !important;
    max-height:none !important; }
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { justify-self:end !important; }
  ${D} .sxb-berth .sxb-crown { width:auto !important; justify-self:stretch !important; left:0 !important; right:auto !important; top:0 !important; margin-top:8px !important; }
  ${D} .sxb-crown .sxb-purse { position:absolute !important; right:0; bottom:calc(100% + 6px); }
  ${D} .sxb-crown .sxb-vitals { max-width:none !important; width:100%; flex-wrap:nowrap !important; justify-content:space-between !important; gap:6px !important; margin-top:0 !important; }
  ${D} .sxb-vital { min-width:max-content !important; width:auto !important; }
  /* station.css pins each head item's grid-column to auto; the bands span both columns */
  ${D} .sxb-berth.dp-frame__head > :is(.sxb-crown, .sxb-tape, .sxb-handoff) { grid-column:1 / -1 !important; }
  /* the note and the next step sit under the crown's shade pool now: they stand above it, not dimmed by it */
  ${D} .sxb-berth > :is(.sxb-tape, .sxb-handoff) { min-width:0 !important; max-width:100% !important; position:relative; z-index:1; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { margin-top:8px !important; }
}
/* …and the two station signs (bay screen, station wire) stacked as full-width rows under the next
   step, ~144px of an 800×600 head, so the tab body kept ~66px: the Missions list showed one cut
   row and the dossier only its title. Above 460 tall they stand side by side on one band. */
@media (min-width:651px) and (max-width:900px) and (min-height:461px) {
  ${D} .sxb-berth.dp-frame__head > .sxb-signs { grid-column:1 / -1 !important; display:flex !important; gap:0 24px !important; align-items:flex-start !important; min-width:0 !important; }
  ${D} .sxb-signs > .sx-adboard { flex:1 1 0 !important; min-width:0 !important; margin:0 !important; padding-top:8px !important; }
  ${D} .sxb-signs .sx-adboard__text { margin:2px 0 0 !important; }
}
/* …and from 901 wide on a short window (1100×700, 1280×720, 960×540) the two signs stacked in the
   left column under the next step while the right column under the dials stood empty, so the tab body
   kept ~150-250px and the Market's BUY fell below the destination rail. The next step tucks under the
   mechanic's note beside the dials (title, count and DISMISS on one line, its sentence under), and the
   signs share one full-width band under the head, label and notice run on as one paragraph.
   The same head serves 1101+ wide at 801–1140 tall (1920×1080, 1600×900): stacked, the signs took four
   lines of the left column and the Missions dossier ran under its ACCEPT band. */
@media (min-width:901px) and (min-height:461px) and (max-height:800px), (min-width:1101px) and (min-height:801px) and (max-height:1140px) {
  ${D} .sxb-berth.dp-frame__head { grid-template-areas:"title trigger" "title crown" "tape crown" "handoff crown" "signs signs" !important;
    grid-template-rows:auto auto auto 1fr auto !important; row-gap:6px !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { grid-area:tape !important; grid-column:auto !important; align-self:start !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-area:handoff !important; grid-column:auto !important; align-self:start !important;
    margin:0 !important; padding:0 !important; display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important;
    align-items:baseline !important; column-gap:12px !important; }
  ${D} .sxb-handoff > .sxb-next { grid-column:1 / -1; grid-row:1; flex-wrap:wrap !important; align-items:baseline !important; row-gap:2px !important;
    padding-block:0 !important; padding-right:60px !important; min-width:0 !important; }
  ${D} .sxb-handoff > .sxb-next__x { grid-column:2; grid-row:1; position:relative; z-index:1; margin:0 !important; padding:0 !important; }
  ${D} .sxb-next__n { margin-left:10px !important; white-space:nowrap !important; }
  ${D} .sxb-next__w { order:3; flex:1 0 calc(100% + 60px) !important; margin-right:-60px; white-space:normal !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-signs { grid-area:signs !important; grid-column:1 / -1 !important; display:flex !important; gap:0 32px !important;
    align-items:flex-start !important; min-width:0 !important; }
  ${D} .sxb-signs > .sx-adboard { flex:1 1 0 !important; min-width:0 !important; margin:0 !important; padding-top:4px !important;
    display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden !important; }
  ${D} .sxb-signs .sx-adboard__text { display:inline !important; margin:0 0 0 8px !important; }
}
/* At 960×540 with a live contract and full station copy, a 44vh head left the Market register
   only 22px of scrollport, so the last good remained clipped even after scrolling. Give the
   scrollable head 32vh and reserve 200px for the tab body so the register keeps a useful viewport. */
@media (min-width:901px) and (max-width:1100px) and (min-height:461px) and (max-height:640px) {
  ${D} { grid-template-rows:minmax(0, 32vh) minmax(200px, 1fr) max-content !important; }
  ${D} .sxb-berth.dp-frame__head { min-height:0 !important; max-height:32vh !important; overflow-y:auto !important; overflow-x:hidden !important; }
}
/* …and at 1101–1280 the crown column was the strip's 326px cap, so the five dials wrapped 2·2·1 into a
   ~330px tower: CREDIT LINE OPEN ran off the right edge and, at 540 tall, LEDGER's DRAW and the
   Munitions dial printed over the station wire. The note column takes what the strip leaves and the
   five dials stand on one row, as they do from 1281 up. The same at 801–1140 tall, where the head is the
   same one-band head (1101×801: the tower ran down over the station wire and REARM). */
@media (min-width:1101px) and (max-width:1280px) and (min-height:461px) and (max-height:1140px) {
  ${D} .sxb-berth.dp-frame__head { grid-template-columns:minmax(0, 1fr) max-content !important; }
  ${D} .sxb-berth .sxb-crown { width:auto !important; justify-self:end !important; left:0 !important; right:auto !important; }
  ${D} .sxb-crown .sxb-vitals { max-width:none !important; flex-wrap:nowrap !important; gap:6px !important; justify-content:flex-end !important; }
}
/* …and its foot at 1101–1200 wide (ui-polish-124): the rail's 64vw cap (~705px at 1101) is narrower than the
   seven words at .16em tracking with 16px gaps, so LEDGER ran into COMMS. A little less tracking and gap
   puts the whole rail inside its cap with clear air before COMMS. */
@media (min-width:1101px) and (max-width:1200px) {
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 14px !important; }
  ${D} .sxb-ops .sx-tile__label { letter-spacing:.12em !important; }
}
/* …and its foot: the seven destination words (~715px at full tracking) were capped at 64vw, so at
   651–800 wide only MARKET and SHIPWORKS showed and INDUSTRY ran under COMMS. Now the words own the
   row's left side, closed up at the 12px floor, and the right side stacks UNDOCK over COMMS · HELP,
   so every word stands on the rail inside the foot's old height. Taller windows (760×900, 768×1024,
   860×1000) get the same foot: there the rail ran under COMMS, HELP and UNDOCK (ui-polish-185). */
@media (min-width:651px) and (max-width:800px) and (min-height:461px), (min-width:801px) and (max-width:900px) and (min-height:801px) {
  ${D} .sxb-ops { display:grid !important; grid-template-columns:minmax(0, 1fr) max-content !important;
    grid-template-areas:"rail launch" "rail comms" !important; column-gap:12px !important; row-gap:0 !important; align-items:start !important; }
  ${D} .sxb-ops > .of-facility-rail { grid-area:rail !important; max-width:none !important; min-width:0 !important; }
  ${D} .sxb-ops > .sxb-launch-seat { grid-area:launch !important; margin:-8px 0 0 !important; justify-self:end !important; }
  ${D} .sxb-ops > .sx-comms { grid-area:comms !important; margin:0 !important; justify-self:end !important; display:flex !important; gap:14px !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { letter-spacing:.1em !important; min-height:0 !important; padding-block:0 !important; line-height:18px !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 clamp(4px, calc((100vw - 640px) / 12), 12px) !important; padding-left:0 !important; }
  ${D} .sxb-ops .sx-tile { padding:4px 0 !important; }
  ${D} .sxb-ops .sx-tile__label { letter-spacing:0 !important; font-size:12px !important; }
  /* the unread pip rides COMMS's top corner instead of widening it: inline, its 16px squeezed the rail
     the moment a receipt landed and the dock's scroller cut LEDGER's last letter at 651 */
  ${D} .sxb-ops .sx-comms__toggle { position:relative !important; }
  ${D} .sxb-ops .sx-comms__count:not([hidden]) { position:absolute !important; top:-3px; right:-3px; margin:0 !important; }
  /* COMMS now stands in the foot's lower right, so what hung off it (the receipt, the session log)
     hangs off the foot instead: on its old anchor the receipt landed over UNDOCK and off the right
     edge, and on the Market over the destination words. Clear of both, above the foot. */
  ${D} .sxb-ops { position:relative !important; }
  ${D} .sxb-ops > .sx-comms { position:static !important; }
  ${D} .sxb-ops > .sx-comms > .sx-receipt { top:auto !important; left:auto !important; right:0 !important; bottom:calc(100% + 14px) !important; max-width:100% !important; }
  ${D}:has(.sx-mkt.orr-market) .sxb-ops > .sx-comms > .sx-receipt { right:auto !important; left:0 !important; bottom:calc(100% + 4px) !important; }
  ${D} .sxb-ops > .sx-comms > .sx-comms__history { left:auto !important; right:0 !important; bottom:calc(100% + 14px) !important; transform:none !important; max-width:100% !important; }
  ${D} .sxb-launch > .so-icon { display:none !important; }
  ${D} .sxb-launch__label { font-size:18px !important; letter-spacing:.08em !important; }
}
@media (min-width:780px) and (max-width:800px) and (min-height:461px) {
  ${D} .sxb-ops .sx-tile__label { letter-spacing:.04em !important; font-size:12px !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 8px !important; }
}
@media (min-width:651px) and (max-width:699px) and (min-height:461px) {
  ${D} .sxb-ops { column-gap:6px !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 4px !important; }
  ${D} .sxb-ops > .sx-comms { gap:4px !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { letter-spacing:0 !important; padding-inline:0 !important; }
  ${D} .sxb-ops > .sxb-launch-seat { padding-left:0 !important; }
  ${D} .sxb-launch { padding-inline:0 !important; }
  ${D} .sxb-launch__label { font-size:15px !important; letter-spacing:.06em !important; }
}
/* a very short desktop window (844×390-class): the head alone ran ~196px of a 390px window in the
   live game (~260px with the bench's longer fixture) and left every tab a sliver — Shipworks showed
   no hull at all. Head heights below are .dp-frame__head measured live (?dev=screen:station). */
@media (min-width:651px) and (max-width:1100px) and (max-height:460px), (max-width:650px) and (max-height:600px) {
  /* the berth scrolls: each tab keeps a 230px cell (960×540 has ~210) and the destination rail
     stays pinned to the bottom edge */
  ${D} { grid-template-rows:max-content minmax(230px, 1fr) max-content !important; overflow-x:hidden !important; overflow-y:auto !important;
    overscroll-behavior:contain; padding-bottom:0 !important; }
  /* the pinned foot is solid ink edge to edge with a short fade above it, so the hull's lower
     callouts pass under the destination words instead of printing through them */
  ${D} .sxb-ops.dp-frame__foot { position:sticky !important; bottom:0; z-index:9; margin-inline:-32px !important; padding:6px 32px 12px !important;
    background:rgb(7 8 10) !important; box-shadow:0 -12px 10px -4px rgb(7 8 10 / .85) !important; }
  /* the foot: every destination word on the rail, closed up rather than scrolled */
  ${D} .sxb-ops { column-gap:12px !important; }
  ${D} .sxb-ops .of-facility-rail { max-width:none !important; flex:1 1 auto !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 5px !important; padding-left:2px !important; }
  ${D} .sxb-ops .sx-tile { min-height:0 !important; padding:4px 1px !important; }
  ${D} .sxb-ops .sx-tile__label { letter-spacing:0 !important; }
  ${D} .sxb-ops .sx-comms { margin-left:0 !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { letter-spacing:.06em !important; }
  ${D} .sxb-launch > .so-icon { display:none !important; }
  ${D} .sxb-launch { gap:10px !important; }
  ${D} .sxb-launch__label { font-size:18px !important; letter-spacing:.08em !important; }
}
/* …and from 801px wide the head is two columns: name, mechanic's note and next step stacked left;
   purse and the five dials right (141px live at 801–900, 132px at 901–1100; 162px on the bench) */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) {
  ${D} .sxb-berth.dp-frame__head { position:relative; grid-template-columns:minmax(0, 212px) minmax(0, 1fr) !important;
    grid-template-areas:"title crown" "tape crown" "handoff crown" !important; grid-template-rows:auto auto 1fr !important;
    column-gap:16px !important; row-gap:6px !important; max-height:none !important; min-height:max-content !important; padding-bottom:4px !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { grid-area:crown !important; grid-column:auto !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { grid-area:tape !important; grid-column:auto !important; margin-top:0 !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-area:handoff !important; grid-column:auto !important; }
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { position:absolute !important; top:0; right:0; }
  ${D} .sxb-berth .so-station-title .dp-title__name { font-size:24px !important; line-height:1.05 !important; }
  ${D} .sxb-berth .so-station-title .dp-title__rule { margin-top:4px !important; }
  ${D} .sxb-berth .sxb-crown { display:flex !important; flex-direction:column !important; align-items:stretch !important; width:auto !important;
    justify-self:stretch !important; left:0 !important; right:auto !important; top:0 !important; margin-top:0 !important; }
  ${D} .sxb-crown .sxb-purse { position:static !important; display:flex !important; align-items:baseline !important; justify-content:flex-end !important;
    gap:10px !important; margin:0 84px 2px 0 !important; }
  ${D} .sxb-crown .sxb-purse__value { font-size:24px !important; line-height:1 !important; }
  ${D} .sxb-crown .sxb-vitals { max-width:none !important; width:100%; flex-wrap:nowrap !important; justify-content:space-between !important; gap:2px !important; margin-top:0 !important; }
  ${D} .sxb-vital { min-width:max-content !important; width:auto !important; }
  ${D} .sxb-vital__label { letter-spacing:.12em !important; }
  ${D} .sxb-vital__acts { margin-top:0 !important; gap:0 !important; line-height:1.15 !important; }
  ${D} .sxb-vital__act { min-height:0 !important; padding-block:1px !important; letter-spacing:.02em !important; }
  /* the credit line is a sentence, not a number: it wraps to two short lines over LEDGER instead of
     pushing Munitions off the right edge */
  ${D} .sxb-vital--note { min-width:96px !important; }
  ${D} .sxb-vital--note .sxb-vital__value { top:8px; white-space:normal !important; }
  ${D} .sxb-vital--note .orr-vnum.is-word { white-space:normal !important; letter-spacing:.12em !important; line-height:1.25 !important; }
  ${D} .sxb-berth > :is(.sxb-tape, .sxb-handoff) { min-width:0 !important; max-width:100% !important; position:relative; z-index:1; }
  /* the mechanic's note: title and sentence run on as one paragraph, two lines at most */
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { padding-left:0 !important; margin-left:0 !important; }
  ${D} .sxb-tape .sxb-event:not([hidden]) { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden !important;
    width:auto !important; max-width:100% !important; min-width:0 !important; margin:0 !important; padding:0 !important; line-height:16px !important; }
  ${D} .sxb-tape .sxb-event :is(.sxb-event__badge, .sxb-event__title, .sxb-event__body) { display:inline !important; margin:0 8px 0 0 !important; }
  /* the next step: title, count and DISMISS on one line, its sentence ellipsized under (the full
     sentence stays in data-why and the button's label) */
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { margin-left:0 !important; padding-left:0 !important; }
  ${D} .sxb-handoff { display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; grid-template-rows:auto auto !important;
    align-items:end !important; column-gap:10px !important; }
  ${D} .sxb-handoff > .sxb-next { grid-column:1 / -1; grid-row:1 / 3; }
  ${D} .sxb-handoff > .sxb-next__x { grid-column:2; grid-row:2; position:relative; z-index:1; }
  ${D} .sxb-next { flex-wrap:wrap !important; align-items:baseline !important; row-gap:2px !important; padding-block:0 !important; min-width:0 !important; }
  ${D} .sxb-next__t { white-space:nowrap !important; flex:0 1 auto !important; }
  ${D} .sxb-next__n { margin-left:auto !important; }
  ${D} .sxb-next__w { order:3; flex:0 0 calc(100% - 76px) !important; min-width:0 !important; padding-left:17px !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; }
  ${D} .sxb-next__x { margin:0 !important; padding:0 !important; }
}
/* …from 901 wide the search key shows its "Find a service" word (station-orbital.css drops it at
   ≤900), so the key is ~196px rather than ~70px and CREDITS 5,000 printed over it: the purse stands
   clear of the key's full width (rest, hover and focus are the same width) */
@media (min-width:901px) and (max-width:1100px) and (max-height:460px) {
  ${D} .sxb-crown .sxb-purse { margin-right:220px !important; }
}
/* …at 801-900 wide the right column is ~510-610px and the five dials with their one-line verbs need
   ~565px (live prices run "REARM 1,200 CR", "DRAW +7,240 CR"), so Munitions ran off the right edge:
   the Ledger and Munitions verbs stand over their price on two lines (Hull already has two), and
   COMMS · HELP stack so LEDGER stays on the rail */
@media (min-width:801px) and (max-width:900px) and (max-height:460px) {
  ${D} .sxb-vital:is(.sxb-vital--note, .sxb-vital--muni) [data-vital-act] { flex-wrap:wrap !important; justify-content:center !important;
    width:min-content !important; row-gap:0 !important; }
  ${D} .sxb-vital:is(.sxb-vital--note, .sxb-vital--muni) [data-vital-act] .orr-act__cost { flex:1 0 100%; text-align:center; }
  ${D} .sxb-ops .sx-comms { display:flex !important; flex-direction:column !important; align-items:flex-start !important; align-self:center !important; gap:0 !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { min-height:0 !important; padding-block:0 !important; line-height:18px !important; }
}
/* …and the whole 801-1100 × ≤460 band: the head drew 162px of a 390px window and the berth
   scrolled, so every tab's first rows sat under the pinned destination rail and the tab's own list
   scrolled inside a page that scrolled too. The head closes up (purse straight over the dials, the
   next step tucked under the mechanic's note, Munitions' verb on one line over its price) and the
   tab takes the rest of the window: one scroll per tab, nothing printed under the rail. */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) {
  ${D} { padding-top:12px !important; grid-template-rows:max-content minmax(160px, 1fr) max-content !important; }
  ${D} .sxb-berth.dp-frame__head { grid-template-rows:auto auto auto !important; align-content:start !important; row-gap:4px !important; padding-bottom:0 !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { margin-top:0 !important; padding-top:0 !important; }
  ${D} .sxb-berth .sxb-crown { gap:0 !important; }
  ${D} .sxb-crown .sxb-purse { margin-bottom:0 !important; }
  ${D} .sxb-vital.sxb-vital--muni [data-vital-act] { width:auto !important; }
  ${D} .sxb-ops.dp-frame__foot { padding:4px 32px 6px !important; }
}
/* …and in that band the 212px left column could not hold both notes: the mechanic's note was clamped
   mid-sentence ("Tessera. Clean plate. Nothing on this hull to…") and the next step's sentence ran on
   under DISMISS and the Hull dial's INSURE. The next step takes its own full-width line under the
   head (title, count, sentence, DISMISS: one row, nothing ellipsized at 844) and the mechanic's note
   gets the third line the crown's height already leaves free. */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) {
  ${D} .sxb-berth.dp-frame__head { grid-template-areas:"title crown" "tape crown" "handoff handoff" !important; grid-template-rows:auto 1fr auto !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-column:1 / -1 !important; max-width:none !important; }
  ${D} .sxb-tape .sxb-event:not([hidden]) { -webkit-line-clamp:3; }
  ${D} .sxb-handoff { grid-template-rows:auto !important; align-items:baseline !important; }
  ${D} .sxb-handoff > .sxb-next { grid-column:1; grid-row:1; flex-wrap:nowrap !important; }
  ${D} .sxb-handoff > .sxb-next__x { grid-column:2; grid-row:1; }
  ${D} .sxb-next__n { margin-left:8px !important; }
  ${D} .sxb-next__w { flex:0 1 auto !important; padding-left:16px !important; }
}
/* …and at 651-800 wide, where a four-band head leaves no working tab, the crown shares the right
   column with the title, tape and handoff. The existing 12px readings stay intact; the body is allowed
   to take the remaining height and its station-specific scroll hosts keep every tab reachable. */
@media (min-width:651px) and (max-width:800px) and (max-height:460px), (max-width:650px) and (max-height:600px) {
  ${D} { grid-template-rows:max-content minmax(0, 1fr) max-content !important; }
  ${D} .sxb-berth.dp-frame__head { position:relative; grid-template-columns:minmax(0, 212px) minmax(0, 1fr) !important;
    grid-template-areas:"title crown" "tape crown" "handoff crown" !important; grid-template-rows:auto auto 1fr !important;
    column-gap:12px !important; row-gap:4px !important; max-height:none !important; min-height:max-content !important; padding-bottom:4px !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { grid-area:crown !important; grid-column:auto !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { grid-area:tape !important; grid-column:auto !important; margin-top:0 !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-area:handoff !important; grid-column:auto !important; }
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { position:absolute !important; top:0; right:0; }
  ${D} .sxb-berth .so-station-title .dp-title__name { font-size:24px !important; line-height:1.05 !important; }
  ${D} .sxb-berth .so-station-title .dp-title__rule { margin-top:4px !important; }
  ${D} .sxb-berth .sxb-crown { display:flex !important; flex-direction:column !important; align-items:stretch !important; width:auto !important;
    justify-self:stretch !important; left:0 !important; right:auto !important; top:0 !important; margin-top:0 !important; }
  ${D} .sxb-crown .sxb-purse { position:static !important; display:flex !important; align-items:baseline !important; justify-content:flex-end !important;
    gap:10px !important; margin:0 84px 2px 0 !important; }
  ${D} .sxb-crown .sxb-purse__value { font-size:24px !important; line-height:1 !important; }
  ${D} .sxb-berth .sxb-crown { min-width:0 !important; max-width:100% !important; }
  /* Five conditional readings share the crown's real width. Intrinsic max-content bases made the
     note and munitions columns push the final action past the 700px pane. */
  ${D} .sxb-crown .sxb-vitals { min-width:0 !important; max-width:none !important; width:100%; flex:1 1 auto !important;
    flex-wrap:nowrap !important; justify-content:space-between !important; gap:2px !important; margin-top:0 !important; }
  ${D} .sxb-vital { flex:1 1 0 !important; min-width:0 !important; width:auto !important; max-width:none !important; box-sizing:border-box; }
  ${D} .sxb-vital__head, ${D} .sxb-vital__value, ${D} .sxb-vital__acts { width:100% !important; min-width:0 !important; max-width:100% !important; }
  ${D} .sxb-vital__head { white-space:normal !important; }
  ${D} .sxb-vital__label { min-width:0 !important; max-width:100% !important; white-space:normal !important; overflow-wrap:anywhere;
    text-align:center !important; line-height:1.15 !important; }
  ${D} .sxb-vital--note { display:grid !important; grid-template-columns:minmax(0, 1fr); grid-template-rows:auto auto auto; justify-items:center; }
  ${D} .sxb-vital--note > .orr-vdial-bare { grid-area:1 / 1; align-self:start; }
  ${D} .sxb-vital--note .sxb-vital__value { grid-area:1 / 1; position:relative !important; top:0; align-self:start; white-space:normal !important; overflow-wrap:anywhere; }
  ${D} .sxb-vital--note .sxb-vital__head { grid-area:2 / 1; }
  ${D} .sxb-vital--note .sxb-vital__acts { grid-area:3 / 1; }
  ${D} .sxb-vital--note .orr-vnum.is-word { display:block; width:100%; min-width:0; max-width:100%; white-space:normal !important;
    overflow-wrap:anywhere; text-align:center; letter-spacing:.12em !important; line-height:1.25 !important; }
  ${D} .sxb-vital__acts { align-items:stretch !important; }
  ${D} .sxb-vital [data-vital-act], ${D} .sxb-vital__ok { width:100% !important; min-width:0 !important; max-width:100% !important; box-sizing:border-box !important;
    white-space:normal !important; overflow-wrap:anywhere; text-align:center; }
  ${D} .sxb-vital [data-vital-act] { flex-wrap:wrap !important; justify-content:center !important; gap:0 3px !important; line-height:1.15 !important; }
  ${D} .sxb-vital [data-vital-act] :is(.orr-act__verb, .orr-act__cost) { min-width:0; max-width:100%; overflow-wrap:anywhere; }
  ${D} .sxb-vital__label { letter-spacing:.12em !important; }
  ${D} :is(.sxb-vital__track, .sxb-vital > .orr-vdial-bare, .orr-vdial) { width:64px !important; height:42px !important; }
  /* the 64px ring's open foot is narrower: the reading steps down the way the phone crown's does */
  ${D} .sxb-vital__value { top:9px; }
  ${D} .sxb-vital__value .orr-vnum { font-size:14px; }
  ${D} .sxb-vital__value .orr-vden { font-size:12px !important; }
  ${D} .sxb-vital__acts { margin-top:0 !important; gap:0 !important; line-height:1.15 !important; }
  ${D} .sxb-vital__act { min-height:0 !important; padding-block:1px !important; }
  ${D} .sxb-berth > :is(.sxb-tape, .sxb-handoff) { min-width:0 !important; max-width:100% !important; position:relative; z-index:1; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { padding-left:0 !important; margin-left:0 !important; margin-top:4px !important; }
  ${D} .sxb-tape .sxb-event:not([hidden]) { white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; padding-block:0 !important; }
  ${D} .sxb-handoff { display:grid !important; grid-template-columns:minmax(0, 1fr) auto; align-items:start !important; gap:2px 4px !important; padding-block:2px 0 !important; }
  ${D} .sxb-next { flex-wrap:wrap !important; padding-block:0 !important; min-width:0 !important; gap:2px 4px !important; }
  ${D} .sxb-next__t { white-space:normal !important; flex:1 1 100% !important; min-width:0; }
  ${D} .sxb-next__w { flex:1 1 auto !important; min-width:0 !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; }
  ${D} .sxb-ops { column-gap:6px !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 4px !important; }
  ${D} .sxb-ops .sx-tile__label { font-size:12px !important; }
  ${D} .sxb-ops .sx-comms { display:flex !important; flex-direction:column !important; align-items:flex-start !important; align-self:center !important; gap:0 !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { min-height:0 !important; padding-block:0 !important; line-height:18px !important; }
  ${D} .sxb-launch__label { font-size:16px !important; }
  ${D} .sxb-ops { flex-wrap:wrap !important; row-gap:4px !important; align-items:flex-start !important; }
  ${D} .sxb-ops .of-facility-rail { flex:1 1 100% !important; width:100% !important; min-width:0 !important; max-width:100% !important; }
  ${D} .sxb-ops__dock, ${D} .sxb-ops .sx-dock__group--nav { width:100% !important; }
  ${D} .sxb-ops .sx-dock__group--nav { flex-wrap:wrap !important; gap:0 6px !important; }
  ${D} .sxb-ops .sx-comms { order:2 !important; margin:0 !important; align-self:flex-start !important; }
  ${D} .sxb-ops > .sxb-launch-seat { order:3 !important; margin:0 0 0 auto !important; align-self:flex-start !important; }
}
/* …below 700 wide, down to 651: the rail words and UNDOCK close up once more so LEDGER stays on, and
   CREDIT LINE OPEN wraps to two short lines instead of running into the HOLD dial */
@media (min-width:651px) and (max-width:699px) and (max-height:460px), (max-width:650px) and (max-height:600px) {
  ${D} .sxb-ops { column-gap:6px !important; }
  ${D} .sxb-ops .sx-dock__group--nav { gap:0 3px !important; }
  ${D} .sxb-ops .sx-tile__label { font-size:12px !important; }
  ${D} .sxb-ops > .sxb-launch-seat { padding-left:0 !important; }
  ${D} .sxb-launch { padding-inline:0 !important; }
  ${D} .sxb-launch__label { font-size:15px !important; letter-spacing:.06em !important; }
  ${D} .sxb-vital--note { min-width:0 !important; }
  ${D} .sxb-vital--note .sxb-vital__value { top:0; white-space:normal !important; }
  ${D} .sxb-vital--note .orr-vnum.is-word { white-space:normal !important; letter-spacing:.12em !important; line-height:1.25 !important; }
}
/* 700x460, 760x420 and 844x390: the full berth head left BUY/SELL and the quantity
   steps underneath the pinned foot. Keep its services in a scrollable head and give the
   Market the remaining height; the destination words and UNDOCK retain their own row. */
@media (min-width:651px) and (max-width:1100px) and (max-height:460px), (max-width:650px) and (max-height:600px) {
  ${D}:has(.sx-mkt.orr-market) { grid-template-rows:max-content minmax(0, 1fr) max-content !important; }
  ${D}:has(.sx-mkt.orr-market) .sxb-berth.dp-frame__head { min-height:0 !important; max-height:100px !important; overflow-y:auto !important; overflow-x:hidden !important; }
}
/* …and the same cap for every other tab at 651–800, which a ~208px head starves outright:
   Shipworks' stage collapsed to 0px (its callouts piled at the origin), the Missions dossier was
   left ~0px of reading column, and Industry, Factions, the Bar and the Ledger drew nothing at all
   between the head and the destination rail. The head scrolls its services; the tab takes the rest. Shipworks'
   stage also needs a real floor — seven one-line callout cards under the nameplate want
   ~150px that a 420px window cannot show at once — so its cell keeps 200px and the berth
   scrolls to the verb row below the fold, as the 651-1100 band above does at 230px. */
@media (min-width:651px) and (max-width:800px) and (max-height:460px), (max-width:650px) and (max-height:600px) {
  ${D} .sxb-berth.dp-frame__head { min-height:0 !important; max-height:100px !important; overflow-y:auto !important; overflow-x:hidden !important; }
  /* the capped head fades out over its last 16px, so the dials' verbs read as scrolling on
     rather than sliced through by the tab's top edge */
  ${D} .sxb-berth.dp-frame__head { overscroll-behavior:contain; padding-bottom:12px !important;
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 16px), transparent) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - 16px), transparent) !important; }
  ${D}:has(.sx-sw) { grid-template-rows:max-content minmax(200px,1fr) max-content !important; }
}
/* …and a narrow, short desktop window (≤650 × ≤600, e.g. 580×540 or 568×320) takes that short head too: with no block of
   its own the head kept its full desktop grid in a 500px frame, the tab body got a 70px column and the rail glosses stood
   as seven columns of text. Five dials share ~290px here, so the labels close up and the credit line breaks between words. */
@media (max-width:650px) and (max-height:600px) {
  ${D} .sxb-berth.dp-frame__head { grid-template-columns:minmax(0, 184px) minmax(0, 1fr) !important; }
  ${D} .sxb-berth .so-station-title .dp-title__name { font-size:22px !important; }
  ${D} .sxb-vital__label { letter-spacing:.02em !important; font-stretch:100% !important; white-space:nowrap !important; overflow-wrap:normal !important; }
  ${D} .sxb-vital--note .orr-vnum.is-word { letter-spacing:.04em !important; overflow-wrap:normal !important; }
}
/* …and a phone-landscape window (≤650 × ≤400, e.g. 568×320 or 640×360): the ≤600 head above still drew 100px and the
   foot 130px (rail, its rule, then COMMS and a two-line UNDOCK), so a 320px window left the tab a 78px strip and the dials'
   verbs sat under the mechanic's note. The name and credits share one line, the five dials take the full width with their
   verbs on one line (Draw and Rearm put the price under the verb), the notes and the ad boards scroll under them,
   and the foot is two short rows: the tab gets 122px at 568×320 and 162px at 640×360. */
@media (max-width:650px) and (max-height:400px) {
  ${D} { padding-top:8px !important; }
  ${D} .sxb-berth.dp-frame__head, ${D}:has(.sx-mkt.orr-market) .sxb-berth.dp-frame__head {
    grid-template-columns:minmax(0, 1fr) auto !important;
    grid-template-areas:"title purse" "vitals vitals" "tape tape" "handoff handoff" "signs signs" "trig trig" !important;
    grid-template-rows:auto auto auto auto auto auto !important;
    max-height:136px !important; row-gap:4px !important; column-gap:12px !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { display:contents !important; }
  ${D} .sxb-crown > .sxb-purse { grid-area:purse !important; align-self:end !important; margin:0 !important; }
  ${D} .sxb-crown > .sxb-vitals { grid-area:vitals !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { grid-area:tape !important; grid-column:1 / -1 !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-area:handoff !important; grid-column:1 / -1 !important; }
  /* the Bay screen and the Station wire stay in the head's scroll, under the handoff, as two short signs side by side */
  ${D} .sxb-berth.dp-frame__head > .sxb-signs { grid-area:signs !important; grid-column:1 / -1 !important; display:flex !important; gap:0 20px !important;
    align-items:flex-start !important; min-width:0 !important; }
  ${D} .sxb-signs > .sx-adboard { flex:1 1 0 !important; min-width:0 !important; margin:0 !important; padding:2px 0 0 !important;
    display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden !important; line-height:16px !important; }
  ${D} .sxb-signs .sx-adboard > * { display:inline !important; margin:0 !important; }
  ${D} .sxb-signs .sx-adboard__k { font-size:12px !important; letter-spacing:.14em !important; text-transform:uppercase; opacity:.74; }
  ${D} .sxb-signs .sx-adboard__sponsor { font-weight:600 !important; }
  ${D} .sxb-signs .sx-adboard__sponsor::after { content:"."; }
  ${D} .sxb-signs .sx-adboard__text::before { content:" "; }
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { grid-area:trig !important; position:static !important; justify-self:end !important; }
  ${D} .sxb-berth .so-station-title .dp-title__name { font-size:20px !important; }
  ${D} .sxb-berth .so-station-title .dp-title__rule { display:none !important; }
  ${D} .sxb-crown .sxb-purse__value { font-size:20px !important; }
  ${D} .sxb-vital [data-vital-act] { flex-wrap:nowrap !important; white-space:nowrap !important; justify-content:center !important; gap:0 6px !important; letter-spacing:.02em !important; }
  ${D} .sxb-vital:is(.sxb-vital--note, .sxb-vital--muni) [data-vital-act] { flex-wrap:wrap !important; row-gap:0 !important; }
  ${D} .sxb-vital [data-vital-act] > :is(.orr-act__verb, .orr-act__cost) { flex-shrink:0 !important; }
  ${D} .sxb-vital:is(.sxb-vital--note, .sxb-vital--muni) [data-vital-act] .orr-act__cost { flex:1 0 100%; text-align:center; }
  /* every priced verb puts its price under the word (max-content ran DRAW 21px into the munitions box, and the hull's REPAIR and
     INSURE shrank to 16px-tall text lines stacked under the gauge). The hull's two verbs sit side by side at Draw's 30px height,
     in a column widened by the dials that carry no verb (fuel, hold). */
  ${D} .sxb-vital [data-vital-act]:is(.sxb-vital__act, .sxb-vital__act--ghost) { width:auto !important; max-width:100% !important; min-height:24px !important; }
  ${D} .sxb-vital:not(.sxb-vital--note, .sxb-vital--muni) [data-vital-act]:is(.sxb-vital__act, .sxb-vital__act--ghost) { flex-wrap:wrap !important; row-gap:0 !important; width:auto !important; min-width:0 !important; }
  ${D} .sxb-vital:not(.sxb-vital--note, .sxb-vital--muni) [data-vital-act] .orr-act__cost { flex:1 0 100%; text-align:center; }
  ${D} .sxb-vital:not(.sxb-vital--note, .sxb-vital--muni) .sxb-vital__acts { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important; justify-items:center !important; width:100% !important; gap:0 8px !important; }
  ${D} .sxb-vitals > .sxb-vital:not(:has([data-vital-act])) { flex:.85 1 0 !important; }
  ${D} .sxb-vitals > .sxb-vital:has([data-vital-act]):not(.sxb-vital--note, .sxb-vital--muni) { flex:1.3 1 0 !important; }
  ${D} .sxb-vital [data-vital-act] :is(.orr-act__verb, .orr-act__cost) { letter-spacing:.02em !important; }
  ${D} .sxb-vital--note .orr-vnum.is-word { font-size:12px !important; line-height:1.15 !important; letter-spacing:.04em !important; }
  /* the foot closes to two short rows: the destination words (their rule and indicator step aside), then COMMS,
     the open destination's line and UNDOCK · READY on one line */
  ${D} .sxb-ops.dp-frame__foot { padding:2px 32px 6px !important; row-gap:0 !important; align-items:center !important; }
  ${D} .sxb-ops .sx-dock__group--nav { position:relative !important; padding:0 0 0 2px !important; min-height:0 !important; height:auto !important; }
  ${D} .sxb-ops :is(.sxb-ops__dock, .sx-dock) { min-height:0 !important; height:auto !important; padding-bottom:0 !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li:not(:has(> .sx-tile)), ${D} .sxb-ops .so-dock-indicator, ${D} .sxb-ops .orr-stationrow__rule { display:none !important; }
  ${D} .sxb-ops .sx-tile { min-height:0 !important; padding:4px 1px !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li:not(:has(> .sx-tile:is(.is-active, :focus-visible))) > .sx-tile__gloss { display:none !important; }
  /* review261: the station's quiet arrival focus (data-sx-quiet-focus) stays on the tile it parked on when a
     tap opens another destination without moving focus (Safari / iOS buttons), and the old sibling rule
     only hid lines AFTER a focused tile, so the open line and the focused one printed over each other.
     One line at a time: a quiet focus never speaks for a tile that is not open, and a player's own focus
     ring speaks alone. */
  ${D} .sxb-ops .sx-dock__group--nav > li:has(> .sx-tile[data-sx-quiet-focus]:not(.is-active)) > .sx-tile__gloss { display:none !important; }
  ${D} .sxb-ops .sx-dock__group--nav:has(> li > .sx-tile:focus-visible:not([data-sx-quiet-focus])) > li:not(:has(> .sx-tile:focus-visible:not([data-sx-quiet-focus]))) > .sx-tile__gloss { display:none !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li > .sx-tile__gloss { display:block; position:absolute !important; top:calc(100% + 4px) !important; bottom:auto !important; left:76px !important; right:104px !important;
    width:auto !important; max-width:none !important; margin:0 !important; padding:0 !important; transform:none !important; text-align:center !important;
    white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; line-height:18px !important; }
  ${D} .sxb-ops .sx-comms { flex-direction:row !important; align-self:center !important; gap:0 10px !important; }
  /* The narrow station sheet hides Help's label while ORRERY hides its icon, leaving an
     empty, unclickable button. Restore the word and keep both foot controls at their width. */
  ${D} .sxb-ops .sxb-help span { display:inline !important; }
  ${D} .sxb-ops :is(.sx-comms__toggle, .sxb-help) { flex:0 0 auto !important; }
  ${D} .sxb-ops > .sxb-launch-seat { align-self:center !important; }
  ${D} .sxb-launch { min-height:0 !important; padding-block:2px !important; }
  ${D} .sxb-launch__copy { display:flex !important; flex-direction:row !important; align-items:baseline !important; gap:8px !important; }
}
/* A narrow, tall desktop window (≤650 wide, 801+ tall, e.g. 600×844): the head stacked five dials one under another
   with both ad boards below them, 607px of a 844px frame, so the tab body got 0px and the Missions dossier's ACCEPT
   could not be reached; the foot's destination words sat in a 182px side-scroller with their glosses printed under them.
   Here the dials share one row, the ad boards and the shift note step aside, and the destinations wrap above COMMS / UNDOCK. */
@media (max-width:650px) and (min-height:601px) {
  ${D} { grid-template-rows:max-content minmax(0, 1fr) max-content !important; }
  ${D} .sxb-berth.dp-frame__head { grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:none !important;
    grid-template-areas:"trigger" "title" "crown" "handoff" "tape" "signs" !important; row-gap:6px !important; padding-bottom:6px !important; }
  /* a fine on the counter takes the row under the dials (the crown is display:contents here, so the
     desk is a head item): the head scrolls its tape and signs, and a debt must not hide at the bottom */
  ${D} .sxb-berth.dp-frame__head:has(> .sxb-crown > .sxb-law-fine:not([hidden])) {
    grid-template-areas:"trigger" "title" "crown" "law" "handoff" "tape" "signs" !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown > .sxb-law-fine { grid-area:law !important; align-self:stretch !important; margin-inline:12px !important; }
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { grid-area:trigger !important; justify-self:end !important; position:static !important; }
  ${D} .sxb-berth.dp-frame__head > .so-station-title { grid-area:title !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { grid-area:crown !important; position:relative !important; inset:auto !important; width:100% !important; margin:0 !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-handoff { grid-area:handoff !important; max-width:none !important; margin:0 !important; padding:0 !important;
    display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; align-items:baseline !important; column-gap:12px !important; }
  ${D} .sxb-handoff > .sxb-next { grid-column:1 / -1; grid-row:1; flex-wrap:wrap !important; align-items:baseline !important; row-gap:2px !important;
    padding-block:0 !important; padding-right:72px !important; min-width:0 !important; }
  ${D} .sxb-handoff > .sxb-next__x { grid-column:2; grid-row:1; position:relative; z-index:1; margin:0 !important; padding:0 !important; }
  ${D} .sxb-next__n { order:2; margin-left:10px !important; white-space:nowrap !important; }
  ${D} .sxb-next__w { order:3; flex:1 0 calc(100% + 72px) !important; margin-right:-72px; white-space:normal !important; }
  /* the mechanic's note, berth and station news stay, under the next step, two lines at most */
  ${D} .sxb-berth.dp-frame__head > .sxb-tape { grid-area:tape !important; grid-column:auto !important; min-width:0 !important; max-width:100% !important;
    margin:0 !important; padding-left:0 !important; }
  ${D} .sxb-tape .sxb-event:not([hidden]) { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden !important;
    width:auto !important; max-width:100% !important; min-width:0 !important; margin:0 !important; padding:0 !important; line-height:16px !important; }
  ${D} .sxb-tape .sxb-event :is(.sxb-event__badge, .sxb-event__title, .sxb-event__body) { display:inline !important; margin:0 8px 0 0 !important; }
  /* the Bay screen and the Station wire run as one-line signs side by side */
  ${D} .sxb-berth.dp-frame__head > .sxb-signs { grid-area:signs !important; grid-column:auto !important; display:flex !important; gap:0 20px !important;
    align-items:flex-start !important; min-width:0 !important; }
  ${D} .sxb-signs > .sx-adboard { flex:1 1 0 !important; min-width:0 !important; margin:0 !important; padding:2px 0 !important;
    white-space:nowrap !important; overflow-x:auto !important; overflow-y:hidden !important; scrollbar-width:none; overscroll-behavior-x:contain;
    -webkit-mask-image:linear-gradient(90deg, #000 calc(100% - 24px), transparent) !important; mask-image:linear-gradient(90deg, #000 calc(100% - 24px), transparent) !important; }
  ${D} .sxb-signs > .sx-adboard::-webkit-scrollbar { display:none; }
  ${D} .sxb-signs .sx-adboard__text { display:inline !important; margin:0 0 0 8px !important; }
  ${D} .sxb-purse { justify-content:flex-start !important; }
  ${D} .sxb-vitals { display:flex !important; flex-wrap:nowrap !important; justify-content:space-between !important; gap:0 4px !important; max-width:none !important; width:100% !important; }
  ${D} .sxb-vital { min-width:0 !important; width:auto !important; flex:1 1 0 !important; }
  ${D} .sxb-vital [data-vital-act] { white-space:normal !important; flex-wrap:wrap !important; justify-content:center !important; column-gap:5px !important; letter-spacing:.04em !important; text-align:center; }
  ${D} .sxb-vital [data-vital-act]::before { display:none !important; }
  ${D} .sxb-vital [data-vital-act] .orr-act__cost { letter-spacing:.04em !important; }
  ${D} .sxb-vital:has(.orr-vnum.is-word) .sxb-vital__value { top:4px !important; }
  ${D} .sxb-next__t { white-space:nowrap !important; flex:none !important; }
  ${D} .sxb-vital .orr-vnum.is-word { white-space:normal !important; text-align:center; letter-spacing:.1em !important; line-height:1.25 !important; }
  ${D} .sxb-ops { flex-wrap:wrap !important; row-gap:6px !important; column-gap:12px !important; padding-top:4px !important; }
  ${D} .sxb-ops .of-facility-rail { flex:1 1 100% !important; max-width:none !important; width:100% !important; }
  ${D} .sxb-ops :is(.sxb-ops__dock, .sx-dock) { width:100% !important; overflow:visible !important; }
  ${D} .sxb-ops .sx-dock__group--nav { flex-wrap:wrap !important; gap:0 18px !important; padding-left:0 !important; width:100% !important; transform:none !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li { flex:none !important; }
  ${D} .sxb-ops :is(.sxb-ops__dock, .sx-dock, .sx-dock__group--nav) { min-height:0 !important; height:auto !important; padding-bottom:0 !important; margin-bottom:0 !important; }
  /* only the open destination keeps its line, under the words: two lines' lane so the help sentence reads whole
     instead of ellipsizing mid-word at 390–430 wide (it clamps at two on narrower phones) */
  ${D} .sxb-ops .sx-dock__group--nav { position:relative !important; padding-bottom:34px !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li:not(:has(> .sx-tile:is(.is-active, :focus-visible))) > .sx-tile__gloss { display:none !important; }
  /* review261: the station's quiet arrival focus (data-sx-quiet-focus) stays on the tile it parked on when a
     tap opens another destination without moving focus (Safari / iOS buttons), and the old sibling rule
     only hid lines AFTER a focused tile, so the open line and the focused one printed over each other.
     One line at a time: a quiet focus never speaks for a tile that is not open, and a player's own focus
     ring speaks alone. */
  ${D} .sxb-ops .sx-dock__group--nav > li:has(> .sx-tile[data-sx-quiet-focus]:not(.is-active)) > .sx-tile__gloss { display:none !important; }
  ${D} .sxb-ops .sx-dock__group--nav:has(> li > .sx-tile:focus-visible:not([data-sx-quiet-focus])) > li:not(:has(> .sx-tile:focus-visible:not([data-sx-quiet-focus]))) > .sx-tile__gloss { display:none !important; }
  ${D} .sxb-ops .sx-dock__group--nav > li > .sx-tile__gloss { position:absolute !important; left:0 !important; right:0 !important; bottom:0 !important; top:auto !important;
    width:auto !important; max-width:none !important; margin:0 !important; padding:0 !important; transform:none !important; text-align:left !important;
    white-space:normal !important; overflow:hidden !important; line-height:16px !important; max-height:32px !important;
    display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow-wrap:normal !important; text-wrap:pretty; }
  ${D} .sxb-ops .sx-tile { min-height:36px !important; }
  ${D} .sxb-ops .orr-stationrow__rule, ${D} .sxb-ops .so-dock-indicator { display:none !important; }
  ${D} .sxb-ops .sx-comms { margin:0 !important; align-self:center !important; }
  ${D} .sxb-ops .sxb-launch-seat { margin:0 0 0 auto !important; align-self:center !important; }
  /* A live receipt needs its own measured row: anchoring it above COMMS put it across the
     destination's explanation. Flow allocates its wrapped height without covering a choice. */
  ${D} .sxb-ops:has(> .sx-comms > .sx-receipt:not([hidden])) > .sx-comms { display:contents !important; }
  ${D} .sxb-ops > .sx-comms > .sx-receipt:not([hidden]) { position:static !important; order:-1 !important;
    flex:1 0 100% !important; width:100% !important; max-width:100% !important; box-sizing:border-box;
    flex-wrap:wrap !important; white-space:normal !important; gap:2px 10px !important; }
  ${D} .sxb-ops > .sx-comms > .sx-receipt:not([hidden]) > * { min-width:0; overflow-wrap:anywhere; }
}
/* …and 481–650 wide but only 601–800 tall (e.g. 640×700) that stacked head still took 385px, leaving the Market's table
   ~130px: the palette key sits beside the station name, and the credits rise into the name's row on the right */
@media (min-width:481px) and (max-width:650px) and (min-height:601px) and (max-height:800px) {
  ${D} .sxb-berth.dp-frame__head > .so-command-trigger { grid-area:title !important; align-self:start !important; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { margin-top:-44px !important; pointer-events:none; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown > * { pointer-events:auto; }
}
/* at 720 tall or less the two ad boards step aside too, as they do in the other short heads */
@media (min-width:481px) and (max-width:650px) and (min-height:601px) and (max-height:720px) {
  ${D} .sxb-berth.dp-frame__head > .sxb-signs { display:none !important; }
}
/* …and under 481 wide the five dials' verbs wrap to two lines each, so the head scrolls its services past 40% of the frame
   and the next step keeps its title, not its sentence, leaving the tab a real body */
@media (max-width:480px) and (min-height:601px) {
  ${D} .sxb-berth.dp-frame__head { max-height:40vh !important; overflow-y:auto !important; overflow-x:hidden !important; overscroll-behavior:contain; }
  ${D} .sxb-crown::before { content:none !important; }
  /* five dials share ~68px each: MUNITIONS and CREDIT LINE OPEN keep inside their dial instead of running off the frame */
  ${D} .sxb-vital__label { letter-spacing:.02em !important; font-stretch:100% !important; white-space:nowrap !important; }
  ${D} .sxb-vital .orr-vnum.is-word { letter-spacing:.04em !important; }
  /* the hull stacks two priced verbs (Repair, Insure) at 45px each, so the crown ran 35px past the 40% head at 420x700 and
     INSURE sat half under the job board: each verb sits flush over its price, and the dials close up under the credits */
  ${D} .sxb-crown .sxb-vital__acts { margin-top:2px !important; gap:2px !important; }
  ${D} .sxb-crown .sxb-vital__acts .k-word { min-height:0 !important; padding:1px 0 !important; gap:0 !important; line-height:14px !important; }
  ${D} .sxb-crown .sxb-vital__acts .k-word > :is(.orr-act__verb, .orr-act__cost) { line-height:14px !important; margin:0 !important; }
  ${D} .sxb-crown .sxb-vitals { margin-top:-4px !important; }
  /* the services under the crown scroll inside the head: their last visible line fades out instead of being sliced
     by the job board, and the head's end can scroll clear of the fade */
  ${D} .sxb-berth.dp-frame__head { -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 22px), transparent) !important;
    mask-image:linear-gradient(to bottom, #000 calc(100% - 22px), transparent) !important; padding-bottom:22px !important; }
  /* the credits took a row of their own above the dials, so the mechanic's note scrolled under the fade: as on the phone, the
     purse stacks its label over a smaller figure at the name's right end, and the name wraps short of it */
  ${D} .so-station-title > .sxb-berth__name { padding-right:104px !important; box-sizing:border-box; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown { margin-top:-46px !important; pointer-events:none; }
  ${D} .sxb-berth.dp-frame__head > .sxb-crown > * { pointer-events:auto; }
  ${D} .sxb-crown .sxb-purse { flex-direction:column !important; align-items:flex-end !important; gap:2px !important; margin:0 !important; text-align:right; }
  ${D} .sxb-crown .sxb-purse__label { line-height:14px !important; margin:0 !important; }
  ${D} .sxb-crown .sxb-purse__value { font-size:28px !important; line-height:1.05 !important; }
}
/* a 1440p screen shows the 1080p composition at 1.25 (the kit scale is folded into the zoom, so nothing scales twice) */
@media (min-width:2200px) and (min-height:1200px) {
  ${S} { zoom:1.25; --k-s:1; }
}
@media (min-width:3400px) and (min-height:1900px) {
  ${S} { zoom:1.85; --k-s:1; }
}
/* the tab rail's cursor and its attention dot are bone: every composed tab owns the one amber Hand */
${S} .sx-tile::after, ${S} .sx-dock .sx-tile::after, ${S} .sx-tile[aria-current]::after, ${S} .sx-tile.is-active::after { background:rgb(248 244 234) !important; box-shadow:0 0 8px rgb(248 244 234 / .4) !important; }
${S} .sx-tile::before, ${S} .sx-dock .sx-tile::before, ${S} .sx-tile[aria-current]::before, ${S} .sx-tile.is-active::before { background:rgb(248 244 234) !important; background-image:none !important; background-color:rgb(248 244 234) !important; box-shadow:0 0 8px rgb(248 244 234 / .55) !important; border-color:rgb(248 244 234) !important; }

/* the deckplate's legend-key lamp outranks a plain selector: six classes beat its five */
${S} .sxb-ops .sx-dock .sx-tile.k-word.fh-key::before, ${S} .sxb-ops .sx-dock .sx-tile.k-word.fh-key[aria-selected='true']::before, ${S} .sx-dock .sx-tile.k-word.fh-key.fh-key--legend::before { background:rgb(248 244 234) !important; background-image:none !important; box-shadow:0 0 8px rgb(248 244 234 / .55) !important; }
${S} .sxb-ops .sx-dock .sx-tile.k-word.fh-key::after, ${S} .sxb-ops .sx-dock .sx-tile.k-word.fh-key[aria-selected='true']::after, ${S} .sx-dock .sx-tile.k-word.fh-key.fh-key--legend::after { background:rgb(248 244 234) !important; background-image:none !important; box-shadow:0 0 8px rgb(248 244 234 / .4) !important; }

/* the rail's needle stays bone even while the rail holds focus (attend focuses the current tile at arrival): the tab's instrument owns the Hand */
${S} .sxb-ops .orr-stationrow:is(:focus-within, :hover) .orr-stationrow__blade { fill:rgb(246 241 230) !important; }
${S} .sxb-ops .orr-stationrow:is(:focus-within, :hover) .orr-stationrow__bead { fill:rgb(255 250 240) !important; }
${S} .sxb-ops .orr-stationrow:is(:focus-within, :hover) path.orr-stationrow__tick.is-chosen { stroke:rgb(246 241 230) !important; }
${S} .sxb-ops .orr-stationrow:is(:focus-within, :hover) .orr-stationrow__glow { fill:rgb(236 230 216) !important; opacity:.16 !important; }

`;

export function injectOrreryStation(doc = globalThis.document) {
  injectOrreryMobileScreens(doc);
  if (!doc?.head || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
