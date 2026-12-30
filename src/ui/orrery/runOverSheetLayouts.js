// The verdict and actions own the edges. Only the middle can scroll on a short phone.
import { fitUnits, roomScale } from './houseParts.js';

const R = '.sf-runover[data-plate]:not(.is-replaying)';
const P = '.sf-runover > .sf-runover__plate';
const C = `${P} .sf-cabinet-entry`;

const CSS = `
@layer base {
/* Bent tube on bare steel. It catches once when the sheet arrives, then burns. */
${P} > .sf-runover__flight {
  /* Allow 19em for the stencil line inside both ends of the key, including a focus edge. */
  --inset:clamp(6px, 1vw, 16px);
  box-sizing:border-box !important; width:100% !important; min-height:44px; text-align:left; cursor:pointer;
  background:none !important; border:0 !important; box-shadow:none !important; padding:4px var(--inset) !important;
  color:#d9fff3; font:400 min(5.6vh, calc((var(--sheet) - 2 * var(--inset)) / 19))/1 var(--dp-face-stencil) !important; letter-spacing:.01em !important; white-space:nowrap;
  text-shadow:0 0 3px #6dffcf, 0 0 14px #31ffc6, 0 0 38px rgb(49 255 198 / .6);
}
${P} > .sf-runover__flight:is(:hover,:focus-visible) { color:#fff; text-shadow:0 0 4px #8fffdc, 0 0 22px #31ffc6, 0 0 62px #31ffc6; }
html:not(.sf-reduce-motion) ${P} > .sf-runover__flight { animation:sf-tube-catch 1.15s linear 1 backwards; }
@keyframes sf-tube-catch { 0%,38%,46%,63%,68% { opacity:.12; } 40%,44%,65% { opacity:.9; } 74%,100% { opacity:1; } }

.sf-runover.is-replaying[data-k-stage="live"] > .sf-place { display:none !important; }
${P} {
  --sheet:min(48vw, 740px);
  --air:clamp(8px, 1.4vh, 18px);
  position:absolute; z-index:2; inset:4vh auto 3vh 4.4vw; width:var(--sheet); box-sizing:border-box;
  display:flex !important; flex-direction:column; justify-content:space-between; gap:var(--air);
  padding:0 !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important;
  font-family:var(--dp-face-read, "Instrument Sans"), sans-serif; color:#f6f1e4;
}
${P} > * { flex:none; min-width:0; }
${P} > .sf-runover__head { position:relative; order:-2; }
${P} .sf-mark--death { position:absolute !important; top:0; right:0; margin:0 !important; --sf-mark-size:clamp(66px, 8vw, 125px) !important; --sf-mark-tilt:11deg !important; animation-duration:.26s; }
${P} .sf-runover__title {
  margin:0; font:400 min(10.7vh, calc(var(--sheet) * .78 / var(--ro-em, 6.2)))/1 var(--dp-face-stencil) !important;
  letter-spacing:-.01em !important; text-transform:uppercase !important; color:#f6f1e4; white-space:nowrap;
  text-shadow:0 2px 2px rgb(9 9 10 / .35);
}
${P} .sf-runover__kiln { display:block; margin:5px 0 0; }
${P} .sf-runover__quote { display:block; font:600 clamp(18px, 2.65vh, 26px)/1.18 var(--dp-face-read), sans-serif !important; color:#ffbf47; }
${P} .sf-runover__chain, ${P} .sf-runover__best { display:inline-block; margin:4px 14px 0 0; font:500 clamp(14px, 1.9vh, 16px)/1.2 var(--dp-face-read), sans-serif; color:#ddd9ce; }
${P} .sf-runover__note { margin:4px 0 0; }
${P} > .sf-runover__figures {
  order:-1; display:flex; gap:0; margin:0; padding:var(--air) 0; border-block:1px solid #ece6d844;
}
${P} .sf-runover__figure { margin:0; display:grid; gap:4px; padding-inline:1.65vw; border-left:1px solid #ece6d844; }
${P} .sf-runover__figure:first-child { padding-left:0; border:0; }
${P} .sf-runover__fig-head { display:flex; align-items:start; gap:6px; white-space:nowrap; }
${P} .sf-runover__n { font:400 min(7.6vh, calc((var(--sheet) - 11vw - 86px) / var(--ro-em, 5)))/.96 var(--dp-face-stencil) !important; letter-spacing:0 !important; }
${P} .sf-runover__w, ${P} .sf-runover__label, ${C} .sf-cabinet-board__label {
  margin:0; font:400 clamp(14px, 1.85vh, 16px)/1.2 var(--dp-face-stencil) !important;
  letter-spacing:.025em !important; text-transform:uppercase !important; color:#c8c6be;
}
${P} > .sf-runover__facts {
  flex:1 1 0; min-height:0; display:grid; align-content:start; container:receipt / size; grid-template-columns:repeat(2, minmax(0,1fr)); gap:var(--air) 2vw;
  overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; padding:3px; margin:-3px;
}
${P} .sf-runover__rows { min-width:0; overflow-wrap:anywhere; display:flex; flex-direction:column; gap:var(--air); }
${P} .sf-runover__rows:empty { display:none; }
${P} .sf-runover__rows:empty + .sf-runover__loadout { grid-column:1 / -1; }
/* A rookie has no build column. Give their killer and best moment equal billing. */
${P} .sf-runover__rows:first-child:not(:empty):has(+ .sf-runover__loadout:empty) {
  grid-column:1 / -1; display:grid; grid-template-columns:subgrid; gap:var(--air) 2vw;
}
.sf-runover[data-plate="defeat"] .sf-runover__rows:first-child .sf-runover__row:first-child .sf-runover__label { color:#ff8069 !important; }
${P} .sf-runover__main { margin:2px 0 0; font:700 clamp(16px, 2.8vh, 30px)/1.18 var(--dp-face-read), sans-serif !important; color:white; }
${P} .sf-runover__detail, ${P} .sf-runover__next { margin:3px 0 0; font:500 clamp(14px, 2.15vh, 22px)/1.25 var(--dp-face-read), sans-serif !important; color:#e2e1d9; }
@container receipt (max-height:200px) {
  ${P} .sf-runover__rows { gap:7px; }
  ${P} .sf-runover__main { font-size:16px !important; }
  ${P} :is(.sf-runover__detail,.sf-runover__next,.sf-runover__feats) { font-size:14px !important; line-height:1.17 !important; }
}
${P} .sf-runover__new {
  grid-column:1 / -1; display:flex; align-items:center; gap:.55em; margin:0; color:#ffcf5c; overflow-wrap:anywhere;
  padding-top:var(--air); border-top:1px solid #ece6d844;
}
${P} .sf-runover__new::before {
  content:""; flex:none; width:1.18em; height:.92em; transform:skewX(-24deg); margin-left:.21em;
  background:repeating-linear-gradient(90deg,currentColor 0 21%,transparent 21% 39%);
}
/* A separate tear-off slip. Pin marks a destination, it does not grant a rig. */
${P} .sf-runover__route {
  grid-column:1 / -1; display:grid; grid-template-columns:minmax(0,1fr) 39%; align-items:center;
  gap:var(--air); padding:clamp(8px, 4cqh, 20px) clamp(10px, 3cqw, 24px);
  background:linear-gradient(110deg,#233133eb,#172224de); border-block:1px dashed #95b8af99;
  clip-path:polygon(0 0,calc(100% - 9px) 0,100% 9px,100% 100%,9px 100%,0 calc(100% - 9px));
}
${P} .sf-runover__rig-lead { margin:0; overflow-wrap:anywhere; }
${P} .sf-runover__offer { display:block; margin-bottom:.2em; font-size:1.2em; color:#fff9e7; }
${P} .sf-runover__seller { text-wrap:pretty; color:#c7dbd6; }
${P} .sf-runover__route .sf-runover__bridge {
  display:flex !important; align-items:center; gap:.65em; cursor:pointer; min-height:44px; margin:0;
  background:#101b1c !important; border:1px solid currentColor !important; border-radius:0 !important;
  color:#a6f2dd !important; padding:.48em .65em !important; font-weight:700 !important;
  white-space:normal !important; text-wrap:balance; text-align:left; overflow-wrap:anywhere; letter-spacing:0 !important;
}
${P} .sf-runover__bridge::before {
  content:""; width:.82em; height:1.24em; background:currentColor; flex:none;
  clip-path:polygon(0 0,100% 0,100% 100%,50% 74%,0 100%);
}
${P} .sf-runover__route .sf-runover__bridge:is(:hover,[aria-pressed=true]) { color:#142220 !important; background:#a6f2dd !important; }
${P} .sf-runover__bridge:focus-visible { outline:2px solid white !important; outline-offset:2px !important; }
@container receipt (max-width:440px) {
  ${P} .sf-runover__route { grid-template-columns:1fr; }
}
${P}.is-sharing > :is(.sf-cabinet-entry,.sf-runover__facts,.sf-runover__figures,.sf-upg) { display:none !important; }
${P} > .sf-runover__share { flex:1; }
${C}, ${C} .sf-cabinet-board, ${C} label, ${C} .k-words {
  display:flex; flex-wrap:nowrap; align-items:center; gap:10px; padding:0; margin:0;
  background:none !important; border:0 !important; box-shadow:none !important; white-space:nowrap;
  font:600 clamp(14px, 1.8vh, 17px)/1.15 var(--dp-face-read), sans-serif !important;
}
${C} { position:relative; padding-top:16px; border-top:1px solid #ece6d844 !important; }
${C} .sf-cabinet-board { margin-left:auto; gap:1vw; }
${C} .sf-cabinet-board__score { font-variant-numeric:tabular-nums; }
${C} .k-word { padding:0 4px; min-height:36px; color:#ffcf5c !important; background:none !important; box-shadow:none !important; border:0 !important; font:600 clamp(14px, 1.8vh, 17px)/1 var(--dp-face-read), sans-serif !important; }
${C} .k-word.sf-cabinet-entry__skip { color:#ece6d8 !important; }
${C} [role="status"]:not(:empty) { position:absolute; top:0; left:0; margin:0; color:#ffcf5c; font-size:14px; }
${C}.is-pad-entry label { display:none; }
${C} .sf-cabinet-entry__cells { flex:none; }
${P} > .sf-runover__foot { order:5; display:flex; flex-wrap:wrap; gap:6px 2vw; align-items:center; margin:0; }
${P} .sf-runover__again {
  position:relative; flex:0 0 100% !important; height:clamp(58px, 8.6vh, 84px) !important; box-sizing:border-box;
  display:grid !important; grid-template-columns:1fr auto; align-content:center; justify-items:start; gap:2px 8px;
  padding:0 22px 0 40px !important; border-radius:0 !important; background:#ffcf5c !important; color:#15120d !important;
  clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px)) !important;
}
${P} .sf-runover__again::before { content:""; position:absolute; inset:0 auto 0 0; width:22px; background:repeating-linear-gradient(-45deg,#15120d 0 7px,transparent 7px 14px); }
${P} .sf-runover__again-word { grid-column:1; font:400 clamp(24px, 3.4vh, 36px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; }
${P} .sf-runover__again-readback { grid-column:1; font:650 clamp(14px, 1.72vh, 16px)/1.1 var(--dp-face-read), sans-serif !important; letter-spacing:0 !important; text-transform:none !important; }
${P} .sf-runover__key { grid-column:2; grid-row:1 / span 2; align-self:center; }
${P} .sf-runover__again:hover { background:#ffe091 !important; }
${P} .sf-runover__again:focus-visible { outline:3px solid white !important; outline-offset:-6px !important; }
${P} .sf-runover__quiet { cursor:pointer; height:clamp(32px, 4.6vh, 44px); padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; color:#f3ead6; font:400 clamp(14px, 1.92vh, 18px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; }
${P} .sf-runover__quiet:is(:hover,:focus-visible) { color:#ffcf5c; }
.sf-runover.is-replaying[data-k-stage="live"] > .sf-runover__plate { justify-content:end; }
@media (max-height:640px), (max-width:1100px) {
  ${P} { --sheet:55vw; --air:6px; inset:2.6vh auto 2vh max(3vw,env(safe-area-inset-left)); }
  ${P} .sf-runover__quote { display:inline; font-size:15px !important; margin-right:10px; }
  ${P} .sf-mark--death { --sf-mark-size:50px !important; }
  ${P} .sf-runover__kiln { margin:0; }
  ${P} .sf-runover__figure { display:flex; gap:6px; align-items:baseline; }
  ${P} .sf-runover__w { font-size:14px !important; }
  ${P} .sf-runover__n { font-size:clamp(16px, calc((var(--sheet) - 296px) / var(--ro-em, 5)), 6.4vh) !important; }
  ${P} .sf-runover__main { font-size:16px !important; }
  ${P} .sf-runover__detail, ${P} .sf-runover__next { font-size:14px !important; line-height:1.18 !important; }
  ${P} .sf-runover__key { display:none !important; }
  ${P} .sf-runover__again { height:46px !important; grid-template-columns:auto minmax(0,1fr); }
  ${P} .sf-runover__again-readback { grid-column:2; justify-self:end; }
  ${P} .sf-runover__foot { gap:0 2vw; }
  ${P} .sf-runover__quiet { height:44px; font-size:14px !important; }
  ${C}, ${C} .k-words, ${C} .sf-cabinet-board { gap:6px; font-size:14px !important; }
  ${C} .k-word { min-height:44px; }
  ${C} { padding-top:4px; }
  ${C}:has([role="status"]:not(:empty)) { padding-top:16px; }
  ${C}.is-pad-entry .sf-cabinet-board__label { display:none; }
  ${C} .sf-cabinet-entry__cells { gap:3px; }
  ${C} .sf-cabinet-entry__cell { width:32px !important; }
  ${C} input { min-height:40px; }
}
/* A phone on its side has room for the killer or the initials beside the upgrades, not both. */
@media (max-height:440px) {
  ${P}:has(> .sf-cabinet-entry):has(> .sf-upg) > .sf-runover__facts { display:none; }
  /* Without the initials, the tip about the killer takes the heckle's line. */
  ${P}:not(:has(> .sf-cabinet-entry)):has(> .sf-upg) .sf-runover__kiln { display:none; }
}
@media (max-width:920px) {
  ${C} label { font-size:0 !important; gap:0; }
}
/* The lift already shows where the last hit landed. */
@media (max-height:640px) and (min-width:761px) {
  ${P} .sf-runover__rows:first-child > .sf-runover__row:first-child .sf-runover__detail:not(.sf-runover__answer) { display:none !important; }
  ${P}:has(> .sf-runover__flight) .sf-runover__rows:first-child > .sf-runover__row:nth-child(n+2) { display:none; }
}
@media (max-width:760px) {
  ${P} { --sheet:92vw; left:4vw; text-shadow:0 1px 4px black; }
  ${R} > .sf-place { filter:brightness(.42); }
  ${P} .sf-runover__figure { display:grid; }
  ${P} .sf-runover__n { font-size:clamp(16px, calc((var(--sheet) - 120px) / var(--ro-em, 5)), 38px) !important; }
  ${P} .sf-runover__facts { grid-template-columns:1fr; }
  ${P} .sf-runover__again-readback { display:none !important; }
  ${C} { flex-wrap:wrap; }
  ${C} .sf-cabinet-board { margin-inline:auto; }
  ${P} .sf-runover__foot { justify-content:space-between; }
}
}
@media (min-width:1100px) and (min-height:640px) {
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__title { animation:sf-ro-slam 300ms cubic-bezier(.2, 1.5, .4, 1) 120ms backwards; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__quote { animation:sf-ro-in 260ms ease-out 330ms backwards; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__figure { animation:sf-ro-punch 260ms cubic-bezier(.2, 1.6, .4, 1) backwards; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__figure:nth-child(1) { animation-delay:360ms; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__figure:nth-child(2) { animation-delay:470ms; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__figure:nth-child(3) { animation-delay:580ms; }
  html:not(.sf-reduce-motion) ${R}.sf-screen--arriving .sf-runover__again { animation:sf-ro-in 280ms cubic-bezier(.2, 1.2, .3, 1) 240ms backwards; }
}
@keyframes sf-ro-slam { from { scale:1.42; opacity:0; } to { scale:1; } }
@keyframes sf-ro-punch { from { translate:0 26px; opacity:0; } to { translate:0 0; } }
@keyframes sf-ro-in { from { translate:-24px 0; opacity:0; } to { translate:0 0; } }

`;

export const RUN_OVER_SHEET = fitUnits(CSS) + roomScale(P, 1);
