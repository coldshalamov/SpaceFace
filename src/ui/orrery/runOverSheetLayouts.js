// Run Over, desktop: the charge sheet, painted straight on the service lift's deck.
//
// The numbers are the headline, so they stand under the verdict at poster size; the receipt (killer, best
// moment, build) is two plain columns below them, and Play again is the same hazard-striped slab as the
// Swarm door's Launch. No panel: the painting leaves this side dark for exactly this.
// Phones and short windows keep crucibleResultsLayouts.js. `@layer base`: see pitDoorLayouts.js.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, roomScale } from './houseParts.js';

const R = '.sf-runover[data-plate]:not(.is-replaying)';
const P = `${R} > .sf-runover__plate`;
const WIDE = '@media (min-width:1100px) and (min-height:640px)';

const CSS = `
@layer base {
${P} > .sf-runover__flight {
  align-self:flex-start; background:#091c1cde; border:1px solid #70ffcf; border-inline-width:5px;
  padding:7px 17px; min-height:38px; color:#8fffdc; cursor:pointer; letter-spacing:.06em;
  font:400 clamp(15px,2.45vh,24px)/1.1 var(--dp-face-stencil) !important;
  box-shadow:inset 0 0 15px #33efaf25, 0 0 14px #31ffc61c;
}
${P} > .sf-runover__flight:is(:hover,:focus-visible) { color:#041616; background:#8fffdc; }

.sf-runover.is-replaying[data-k-stage="live"] > .sf-place { display:none !important; }
${WIDE} {
  ${P} { left:clamp(36px, 4.4vw, 96px) !important; width:min(660px, 45.5vw) !important; box-sizing:border-box !important; padding:4px 0 4px 6px !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; clip-path:none !important; filter:none !important;
    display:grid !important; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; gap:0 28px !important; align-content:center !important; overflow:hidden auto !important; }
  ${P}::before, ${P}::after { display:none !important; }
  ${P} > * { grid-column:1 / -1 !important; order:5 !important; }

  ${P} > .sf-runover__head { order:1 !important; position:relative !important; display:block !important; margin:0 !important; padding:0 !important; min-height:clamp(172px, 24vh, 232px) !important; }
  ${P} .sf-runover__title { font:400 min(clamp(66px, 7vw, 100px), calc((min(660px, 45.5vw) - 16px) / var(--ro-em, 6.2)))/.88 var(--dp-face-stencil) !important; letter-spacing:-.01em !important; text-transform:uppercase !important; color:#f6f1e4 !important; text-shadow:none !important; white-space:nowrap !important; }
  .sf-runover[data-plate="win"]:not(.is-replaying) > .sf-runover__plate .sf-runover__title { font-size:clamp(56px, 5.9vw, 96px) !important; white-space:normal !important; }
  .sf-runover[data-plate="win"]:not(.is-replaying) > .sf-runover__plate .sf-mark--death { top:clamp(48px, 7vh, 76px) !important; }
  ${P} .sf-runover__head .sf-mark--death { position:absolute !important; right:4px !important; top:clamp(62px, 9.6vh, 104px) !important; margin:0 !important; --sf-mark-size:clamp(108px, 14.5vh, 148px); --sf-mark-tilt:11deg; }
  ${P} .sf-runover__kiln { margin:clamp(10px, 1.8vh, 20px) 0 0 !important; max-width:calc(100% - 172px) !important; }
  ${P} .sf-runover__quote { display:block !important; font:600 clamp(21px, 1.75vw, 28px)/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:#f7b83d !important; }
  ${P} :is(.sf-runover__chain, .sf-runover__best) { display:inline-block !important; margin:6px 14px 0 0 !important; font-size:15px !important; color:rgb(236 230 216 / .78) !important; }

  /* the sentence: three numbers you can read from the sofa */
  ${P} > .sf-runover__figures { order:2 !important; display:flex !important; flex-wrap:nowrap !important; gap:0 !important; margin:0 !important; padding:clamp(12px, 2vh, 20px) 0 !important; border-top:2px solid rgb(236 230 216 / .22) !important; border-bottom:2px solid rgb(236 230 216 / .22) !important; }
  ${P} .sf-runover__figure { flex:0 0 auto !important; display:flex !important; flex-direction:column !important; gap:6px !important; margin:0 !important; padding:0 clamp(16px, 2vw, 30px) !important; background:none !important; border:0 !important; border-left:2px solid rgb(236 230 216 / .22) !important; border-radius:0 !important; box-shadow:none !important; }
  ${P} .sf-runover__figure:first-child { padding-left:0 !important; border-left:0 !important; }
  ${P} .sf-runover__fig-head { container-type:normal !important; flex-direction:row !important; align-items:flex-start !important; gap:10px !important; }
  ${P} .sf-runover__figure .sf-runover__n { font:400 min(clamp(52px, 5.1vw, 92px), calc((min(660px, 45.5vw) - 250px) / var(--ro-em, 4)))/.86 var(--dp-face-stencil) !important; letter-spacing:-.01em !important; color:#f6f1e4 !important; }
  ${P} .sf-runover__delta { margin-top:4px !important; font:700 15px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; }
  ${P} .sf-runover__w { font:400 16px/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:rgb(236 230 216 / .72) !important; }

  /* the receipt */
  ${P} > .sf-runover__rows { order:3 !important; grid-column:1 !important; margin:clamp(14px, 2.4vh, 24px) 0 0 !important; gap:clamp(12px, 1.8vh, 18px) !important; align-self:start !important; }
  ${P} > .sf-runover__row.sf-runover__row--build { order:3 !important; grid-column:2 !important; margin:clamp(14px, 2.4vh, 24px) 0 0 !important; align-self:start !important; }
  ${P}:not(:has(> .sf-runover__rows > :not([hidden]))) > .sf-runover__row.sf-runover__row--build { grid-column:1 !important; }
  /* what was left of the ship: the word and its share stay on one line on a small screen too */
  .sf-runover:not(.is-replaying) .sf-runover__vital-top { display:flex !important; flex-wrap:nowrap !important; justify-content:space-between !important; gap:4px !important; font-size:clamp(12px, .95vw, 14px) !important; letter-spacing:0 !important; white-space:nowrap !important; }
  .sf-runover:not(.is-replaying) .sf-runover__vital-top > * { font-size:inherit !important; letter-spacing:0 !important; }
  ${P} > .sf-held-ranks { order:4 !important; margin:12px 0 0 !important; }
  ${P} .sf-runover__row { display:block !important; padding:0 !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${P} > .sf-runover__row:not(.sf-runover__row--build) { order:4 !important; margin-top:12px !important; }
  ${P} .sf-runover__label { margin:0 0 4px !important; font:400 15px/1.2 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:rgb(236 230 216 / .66) !important; }
  .sf-runover[data-plate="defeat"]:not(.is-replaying) .sf-runover__rows > .sf-runover__row.sf-runover__row:first-child .sf-runover__label { color:#ff7a62 !important; }
  ${P} .sf-runover__body { text-align:left !important; }
  ${P} .sf-runover__main { font:700 20px/1.25 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:#fff !important; }
  ${P} .sf-runover__detail { margin-top:3px !important; font-size:15px !important; line-height:1.35 !important; color:rgb(236 230 216 / .78) !important; }

  /* the ways out */
  ${P} > .sf-runover__foot { order:9 !important; position:static !important; display:flex !important; flex-wrap:wrap !important; align-items:center !important; gap:clamp(10px, 1.8vh, 18px) 34px !important; margin:clamp(18px, 3.2vh, 34px) 0 0 !important; padding:0 !important; background:none !important; border:0 !important; }
  ${P} .sf-runover__again { flex:0 0 100% !important; box-sizing:border-box !important; height:clamp(68px, 9.6vh, 96px) !important; display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; align-content:center !important; align-items:center !important; justify-items:start !important; gap:2px 16px !important; padding:0 22px 0 44px !important; border:0 !important;
    clip-path:polygon(0 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 18px 100%, 0 calc(100% - 18px)) !important; }
  ${P} .sf-runover__again-word { grid-column:1 !important; grid-row:1 !important; font:400 clamp(27px, 2.4vw, 42px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; }
  ${P} .sf-runover__again-readback { grid-column:1 !important; grid-row:2 !important; order:0 !important; width:auto !important; font-size:15px !important; font-weight:700 !important; color:#1a1408 !important; text-align:left !important; }
  ${P} .sf-runover__key { grid-column:2 !important; grid-row:1 / -1 !important; height:30px !important; font-size:14px !important; }
  ${P} .sf-runover__again:focus-visible { outline:3px solid #fff !important; outline-offset:-7px !important; }
  ${P} .sf-runover__quiet { height:38px !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; font:400 18px/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f3ead6 !important; }
  ${P} .sf-runover__quiet:is(:hover, :focus-visible) { color:#ffcf5c !important; }
}
}
${WIDE} {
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

export function injectRunOverSheetLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-run-over-sheet-style', fitUnits(CSS) + roomScale(P, 1)); }
