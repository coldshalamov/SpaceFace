// One sheet for the crane, the short landscape hand and the portrait rack.
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { fitUnits, roomScale } from './orrery/houseParts.js';
import { HAND_MOTION, COMPACT_HAND } from './pilotCardsHang.js';

const steel = name => runtimeAssetUrl(`assets/ui/generated/places/${name}.webp`, import.meta.url);
export const PILOT_CARDS_STYLE_ID = 'sf-pilot-cards-css';
export const PILOT_CARDS_CSS = fitUnits(`
.pc-screen { flex:1 1 auto; align-self:stretch; width:100%; height:100%; }
.pc.pc--screen {
  --beam:clamp(74px,13vh,142px); --drop:clamp(22px,3.8vh,46px);
  --space:clamp(8px,1.5vh,18px);
  position:relative; width:100%; height:100%; box-sizing:border-box; overflow:hidden;
  align-items:center; gap:var(--space); padding:0 18px var(--space);
  background:radial-gradient(ellipse at center, rgb(7 9 13 / .45), rgb(4 5 8 / .8));
  color:#f6f1e4; font:600 14px/1.25 var(--dp-face-read, "Instrument Sans", sans-serif);
  font-synthesis:none; font-variant-numeric:tabular-nums;
}
.pc.pc--screen::before { content:""; position:absolute; z-index:3; inset:0 0 auto; height:var(--beam);
  background:url("${steel('crane-beam')}") 50% 100% / auto 116% repeat-x;
  filter:drop-shadow(0 8px 8px #0009); pointer-events:none; }
.pc .pc__head { z-index:4; flex:none; flex-direction:row; align-items:center; gap:18px;
  margin-top:calc(var(--beam) * .03); height:calc(var(--beam) * .56); padding:0 28px;
  background:radial-gradient(circle 4px at 11px 50%, #5d6672 96%, transparent),
    radial-gradient(circle 4px at calc(100% - 11px) 50%, #5d6672 96%, transparent), #0c0f13;
  border:2px solid #39414c; }
.pc__title { margin:0; font:400 clamp(26px,5vh,56px)/1 var(--dp-face-stencil);
  text-transform:uppercase; white-space:nowrap; }
.pc__kicker { order:1; color:#ffbf44; font:400 clamp(16px,2.4vh,24px)/1 var(--dp-face-stencil); text-transform:uppercase; }
.pc__sub { order:2; margin:0; color:#d5d1c7; }
.pc__kicker, .pc__sub { white-space:nowrap; }
.pc__sub:empty, .pc__status:empty, .pc__kiln[hidden] { display:none; }

.pc .pc__hand {
  --width:min(29vw, 46vh, 500px);
  flex:1 1 auto; min-height:0; max-height:calc(var(--width) + 242px); z-index:2;
  width:100%; justify-content:center; margin:calc(var(--beam) * .41 + var(--drop) - var(--space)) auto auto;
  grid-template-columns:repeat(var(--pc-count,3), var(--width)); grid-template-rows:minmax(0,1fr);
  gap:clamp(16px,2vw,36px);
}
.pc__hand[data-count="1"] { --pc-count:1; }
.pc__hand[data-count="2"] { --pc-count:2; }
.pc__card { --pc-flood:var(--pc); }
button.pc__card { position:relative; min-width:0; min-height:0; padding:0; border:0; background:none;
  text-align:left; cursor:pointer; font:600 clamp(18px,2vh,22px)/1.25 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:#f6f1e4; font-synthesis:none; }
.pc__plate { display:grid; grid-template-rows:36px minmax(0,1fr) auto 44px; height:100%;
  container-type:inline-size; position:relative; background:#0c0f13; outline:3px solid #343c45; box-shadow:0 20px 34px #0009; }
.pc__card:is([data-frame="legendary"],[data-frame="evolution"],[data-frame="weapon"]) .pc__plate { outline-color:#ffcf5c; }
.pc__plate::before { content:""; position:absolute; inset:auto 0 100%; height:110vh; pointer-events:none;
  background:url("${steel('crane-chain')}") 30px 100% / 17px auto repeat-y,
    url("${steel('crane-chain')}") calc(100% - 30px) 100% / 17px auto repeat-y; }
.pc__plate::after { content:""; position:absolute; inset:-12px 22px auto; height:12px; pointer-events:none;
  --pin:radial-gradient(circle,#9da3a5 0 2px,#1c2127 3px 4px,transparent 4.5px);
  --steel:linear-gradient(#acb3b7 0 1px,#636c73 2px,#2b333b 72%,#12171b 73%);
  background:var(--pin) left / 33px 100% no-repeat, var(--pin) right / 33px 100% no-repeat,
    var(--steel) left / 33px 100% no-repeat, var(--steel) right / 33px 100% no-repeat; }
.pc__top, .pc__foot { display:flex; align-items:center; padding:0 16px; gap:10px; }
.pc__top { color:#110f0a; background:var(--pc-flood); box-shadow:inset 0 -1px #0a0f1750;
  font:800 16px/1 var(--dp-face-display, "Archivo", sans-serif); }
.pc__branch { text-transform:uppercase; letter-spacing:.045em; }
.pc__stamp { display:inline-flex; width:22px; justify-content:center; flex:none; }
.pc__stamp svg { display:block; color:inherit; }
.pc__stamp .dp-icon .accent { fill:currentColor; }
.pc__pips { display:inline-flex; gap:4px; }
.pc__top .pc__pips { margin-left:auto; flex:none; align-items:center; }
.pc__pips[data-rank]::before { content:attr(data-rank); font:760 14px/1 var(--dp-face-code,monospace); padding-right:3px; }
.pc__pip { box-sizing:border-box; width:16px; height:11px; border:2px solid currentColor; }
.pc__top .pc__pip { transform:skewX(-14deg); }
.pc__pip[data-held="1"] { background:currentColor; }
.pc__pip[data-next="1"] { background:repeating-linear-gradient(115deg,currentColor 0 2px,transparent 2px 4px); }
.sx-rig-card .pc__pips { color:var(--pc); }
.pc__art { position:relative; display:block; overflow:hidden; min-height:0; background:var(--pc-flood); }
.pc__underprint { position:absolute; inset:0; display:grid; place-items:center; color:#12161a;
  background:linear-gradient(144deg,transparent 27%,currentColor 27% 29%,#ffe9b8 29% 65%,currentColor 65% 68%,transparent 68%),
    radial-gradient(#1a171ac7 18%,transparent 22%) 0 0 / 11px 11px; }
.pc__underprint svg { width:65%; height:65%; transform:rotate(-13deg); }
.pc__underprint .dp-icon .accent { fill:currentColor; }
.pc__poster { position:relative; display:block; width:100%; height:100%; object-fit:cover; user-select:none; }
.pc__body { display:flex; flex-direction:column; gap:6px; padding:13px 16px; min-height:130px; box-sizing:border-box;
  background:linear-gradient(115deg,#1b232b,#10151c 52%,#0b0e13); box-shadow:inset 0 2px #05080a; }
.pc__name { color:#f6f1e4; font:400 7.4cqi/1.05 var(--dp-face-stencil); text-transform:uppercase; }
.pc__text { text-wrap:pretty; }
.pc__action { font-size:.9em; color:#d7e6f0; text-wrap:pretty; }
.pc__action:empty { display:none; }
.pc__composes { font-size:.84em; line-height:1.2; color:var(--pc); padding-left:9px; border-left:3px solid; }
.pc__pair { font-weight:850; color:#fff4ce; letter-spacing:.035em; }
.pc__foot { background:#1b2027; font:400 19px/1 var(--dp-face-stencil); text-transform:uppercase;
  box-shadow:inset 0 1px #e3e8ee42, inset 0 -3px #04070a4d; }
.pc__foot:not(:has(.pc__volley, .pc__change))::after {
  content:""; width:35px; height:17px; margin-left:auto; transform:skewX(-27deg);
  background:repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 10px); opacity:.4;
}
.pc__volley { display:inline-flex; gap:8px; align-items:center; margin-left:auto; }
.pc__change { margin-left:auto; text-align:right; text-transform:none;
  font:700 clamp(12px, 5cqi, 16px)/1 var(--dp-face-display, "Archivo", sans-serif); font-variant-numeric:tabular-nums; }
.pc__change > span { white-space:nowrap; }
.pc__bank { display:inline-flex; gap:3px; }
.pc__bank:first-child { opacity:.62; }
.pc__bank:last-child { order:2; }
.pc__volley::after { content:""; width:14px; height:13px; background:currentColor;
  clip-path:polygon(0 39%,50% 39%,50% 0,100% 50%,50% 100%,50% 61%,0 61%); }
.pc__dart { width:6px; height:21px; background:currentColor;
  clip-path:polygon(50% 0,100% 30%,100% 87%,65% 100%,35% 100%,0 87%,0 30%); }
.pc__key, .pc__key2 kbd { padding:4px 7px; border:1px solid; font:700 14px/1 var(--dp-face-code,monospace); }
html.sf-gamepad-focus .pc__hand .pc__card:focus .pc__foot,
.pc__hand .pc__card:is(:hover,:focus-visible,[data-chosen]) .pc__foot { background:var(--pc-flood); color:#110f0a; }
.pc__hand .pc__card:is(:hover,:focus-visible,[data-chosen]) .pc__foot::after { opacity:1; }
html:not(.sf-reduce-motion, .sf-reduce-flash) .pc__hand .pc__card:is(:hover,:focus-visible) .pc__foot::after {
  animation:pc-engage 170ms ease-out both;
}
@keyframes pc-engage { from { translate:-9px 0; } 65% { translate:2px 0; } to { translate:0; } }
@container (max-width:305px) {
  .pc__top { gap:6px; }
  .pc__top .pc__pip { width:12px; }
  .pc__pips[data-rank]::before { display:none; }
}
@container (max-width:230px) {
  .pc__stamp { display:none; }
  .pc__foot:has(.pc__change) { gap:5px; }
  .pc__dart { height:16px; width:4px; }
  .pc__volley { gap:5px; }
}
/* The touch cap and two percentages otherwise widen the entire plate into its neighbour. */
@container (max-width:210px) {
  .pc__foot:has(.pc__change) { padding-inline:6px; gap:3px; }
  .pc__foot:has(.pc__change) .pc__key { padding-inline:3px; }
  .pc__foot:has(.pc__change) .pc__take { font-size:12px; }
}
html.sf-gamepad-focus .pc__hand .pc__card:focus .pc__plate,
.pc__hand .pc__card:focus-visible .pc__plate { outline:5px solid white; }
html.sf-gamepad-focus .pc .pc__key2:focus, .pc .pc__key2:focus-visible { outline:3px solid white; outline-offset:2px; }

.pc > .sf-held-ranks, .pc > .pc__status { flex:none; }
.pc > .sf-held-ranks { --dp-ink:#cbc7bd; padding:4px 10px; background:#0c0f13; }
.pc .pc__bar, .pc__kiln { flex:none; display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:10px; }
.pc__kiln, .pc__bar, .pc__status { padding:0 8px; background:#0c0f13; }
.pc__key2 { display:inline-flex; align-items:center; gap:8px; padding:0 12px; min-height:var(--k-touch);
  font:inherit; border:1px solid #464d58; background:#191e24; color:#eee9df; cursor:pointer; }
.pc__key2 kbd { font-size:12px; border-color:#606570; }
.pc__key2:hover { background:#303943; }
.pc__key2[aria-disabled="true"] { color:#b7bac1; cursor:not-allowed; }
.pc__price { color:#ffbf44; }
.pc__purse { color:#b7bac1; }
.pc__status { margin:0; color:#ff9988; }
@media ${COMPACT_HAND} {
  .pc.pc--screen { --space:7px; padding:7px 12px; }
  .pc.pc--screen::before, .pc__plate::before, .pc__plate::after { display:none; }
  .pc .pc__head { margin:0; padding:0 10px; height:26px; border:0; background:#0c0f13; gap:12px; }
  .pc__title { font-size:22px; }
  .pc__kicker { font-size:15px; }
  .pc .pc__hand { --width:31.3%; gap:12px; margin:0 auto; max-height:none; }
  .pc__plate { grid-template-rows:26px minmax(0,1fr) auto 32px; outline-width:2px; }
  .pc__top, .pc__foot { padding:0 10px; font-size:14px; }
  .pc__key { padding:2px 5px; font-size:12px; }
  .pc__body { padding:8px 10px; gap:4px; min-height:0; font-size:15px; line-height:1.16; }
  .pc__composes { font-size:13px; }
  .pc__key2 { padding:0 7px; gap:5px; }
  .pc .pc__bar { gap:6px; padding:0; }
}
@media (orientation:landscape) and (max-height:520px) {
  .pc .pc__head { align-self:flex-start; }
  .pc__body { min-height:95px; }
  .pc > .sf-held-ranks { position:absolute; right:12px; top:7px; max-width:55%; flex-wrap:nowrap; overflow:auto; justify-content:start; }
}
@media (max-width:760px) and (orientation:portrait), (max-width:620px) {
  .pc .pc__hand { grid-template-columns:1fr; grid-template-rows:none; grid-auto-rows:minmax(min-content,1fr);
    align-content:start; overflow-y:auto; padding:6px; max-width:540px; }
  .pc .pc__head { gap:8px; }
  .pc__plate { grid-template-columns:38% minmax(0,1fr); grid-template-rows:30px 1fr 34px; }
  .pc__top, .pc__foot { grid-column:1 / -1; }
  .pc__poster { position:absolute; }
  .pc__body { padding:10px; font-size:16px; justify-content:center; }
  .pc__name { font-size:22px; }
  .pc__composes { font-size:14px; }
}
@media (forced-colors:active) {
  .pc__card:focus .pc__plate { outline-color:Highlight; }
  .pc__pip[data-held] { forced-color-adjust:none; background:Highlight; }
  .pc__dart, .pc__volley::after { forced-color-adjust:none; background:ButtonText; }
}
${HAND_MOTION}
`) + roomScale('.pc.pc--screen, .pc__exits', 1);
