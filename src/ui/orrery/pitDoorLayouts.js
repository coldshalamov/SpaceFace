// The Swarm door, desktop: the launch bay of the Pit.
//
// One painting fills the screen (placeBackdrop.js 'pit-bay'). The pilot's ship stands on the painted
// cradle, the furnace and the ball of dead ships wait through the doors, and the words are painted on
// the bare wall at the left. There is no panel: the wall is the panel. The numbers sit on the dark deck
// along the bottom edge. Phones keep the scrolling column in crucible-doorLayouts.js.
//
// The rules sit in `@layer base` and are !important: ui.css declares base ahead of every screen layer,
// and among !important rules the earliest layer wins, so this sheet needs no specificity to hold.
import { ensureStyle } from '../kit/style.js';
import { placeSeatCss } from '../placeBackdrop.js';
import { PLATE, QUIET, STENCIL, WIDE as HOUSE_WIDE } from './houseParts.js';

// Preparation stamps "bay" even when the mobile root seats the ship inside the scroll panel.
const F = '.sf-play[data-stage="bay"]:where(html:not([data-sf-mobile="1"]) *)';
const WIDE = '@media (min-width:1000px) and (min-height:600px)';

const CSS = `
@layer base {
${WIDE} {
  ${F} { container-type:size !important; background:#07090c !important; ${placeSeatCss('pit-bay')}
    --bay-x:calc(var(--px) + .661 * var(--pw)); --bay-col:clamp(330px, 32.4cqw, 640px); --bay-gutter:clamp(36px, 4.4cqw, 96px); --bay-foot:clamp(18px, 2.4cqh, 30px); }
  ${F} > :is(.sf-play__art, .sf-play__shade) { display:none !important; }

  /* ── the wall: everything a pilot decides, painted straight on the plate ── */
  ${F} > .sf-play__panel { left:0 !important; top:0 !important; bottom:0 !important; box-sizing:border-box !important;
    width:calc(var(--bay-gutter) + var(--bay-col)) !important; padding:clamp(20px, 5cqh, 64px) 0 clamp(20px, 4cqh, 48px) var(--bay-gutter) !important;
    background:none !important; border:0 !important; box-shadow:none !important; justify-content:center !important; overflow:visible !important; z-index:4 !important; }
  ${F} .sf-play__kicker { margin:0 0 clamp(6px, 1.2cqh, 12px) !important; font:400 clamp(16px, 1.32cqw, 24px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#f7b83d !important; }
  ${F} .sf-play__title { font:400 clamp(76px, 7.35cqw, 148px)/.86 var(--dp-face-stencil) !important; letter-spacing:-.01em !important; color:#f3ead6 !important; text-transform:uppercase !important; }
  ${F} .sf-play__pitch { margin:clamp(12px, 2cqh, 22px) 0 clamp(14px, 3cqh, 34px) !important; font-size:clamp(17px, 1.3cqw, 22px) !important; line-height:1.35 !important; color:rgb(236 230 216 / .86) !important; }

  ${F} .sf-play__picks { gap:0 !important; }
  ${F} .sf-play-pick { grid-template-columns:minmax(0, 1fr) 40px 40px !important; grid-template-areas:"label label label" "face prev next" "line line line" !important;
    column-gap:6px !important; row-gap:2px !important; padding:clamp(8px, 1.5cqh, 16px) 0 !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important;
    border-top:2px solid rgb(236 230 216 / .16) !important; position:relative !important; }
  ${F} .sf-play-pick:last-child { border-bottom:2px solid rgb(236 230 216 / .16) !important; }
  /* the chosen row is chalked: one amber bar at the margin */
  ${F} .sf-play-pick::before { content:"" !important; position:absolute !important; left:-18px !important; top:12px !important; bottom:12px !important; width:6px !important; background:#f7b83d !important;
    scale:1 0 !important; transform-origin:50% 100% !important; transition:scale 200ms cubic-bezier(.2, 1.3, .4, 1) !important; }
  ${F} .sf-play-pick:is(:hover, :focus-within)::before { scale:1 1 !important; }
  ${F} .sf-play-pick__label { font-size:clamp(14px, 0.92cqw, 19px) !important; font-weight:600 !important; color:rgb(236 230 216 / .66) !important; }
  ${F} .sf-play-pick__opt { min-height:32px !important; padding:0 !important; font:800 clamp(20px, 1.62cqw, 28px)/1.15 var(--dp-face-display, "Archivo"), sans-serif !important; letter-spacing:-.01em !important; color:#f6f1e4 !important; }
  ${F} .sf-play-pick__opt:is(:hover, :focus-visible) { color:#ffcf5c !important; }
  ${F} .sf-play-pick__line { padding:0 !important; font-size:clamp(15px, 0.98cqw, 20px) !important; line-height:1.35 !important; color:rgb(236 230 216 / .72) !important; }
  ${F} .sf-play-pick__step { width:40px !important; height:40px !important; background:rgb(8 10 13 / .55) !important; border:2px solid rgb(236 230 216 / .3) !important; border-radius:0 !important; box-shadow:none !important; color:#f3ead6 !important; }
  ${F} .sf-play-pick__step:hover { background:#f7b83d !important; border-color:#f7b83d !important; color:#110f0a !important; }

  /* the one thing to press */
  ${F} .sf-play__go { height:clamp(66px, 9cqh, 96px) !important; margin:clamp(16px, 2.8cqh, 32px) 0 0 !important; justify-content:flex-start !important; gap:16px !important; padding:0 20px 0 40px !important;
    border-radius:0 !important; clip-path:polygon(0 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 18px 100%, 0 calc(100% - 18px)) !important; }
  ${F} .sf-play__go-word { flex:1 1 auto !important; text-align:left !important; font:400 clamp(22px, 2.02cqw, 42px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; white-space:nowrap !important; }
  ${F} .sf-play__go .sf-play__key { flex:none !important; height:30px !important; font-size:clamp(14px, 0.92cqw, 19px) !important; }
  ${F} .sf-play__go:focus-visible { outline:3px solid #f3ead6 !important; outline-offset:-7px !important; }
  ${F} .sf-door-goal { margin:12px 0 0 !important; }
  ${F} .sf-door-goal__line { font-size:clamp(15px, 0.98cqw, 20px) !important; color:rgb(236 230 216 / .78) !important; }
  ${F} .sf-play__alt { margin-top:clamp(10px, 1.8cqh, 20px) !important; gap:26px !important; }
  ${F} .sf-play__quiet { height:36px !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; font:800 clamp(17px, 1.11cqw, 23px)/1 var(--dp-face-display, "Archivo"), sans-serif !important; color:#f3ead6 !important; }
  ${F} .sf-play__quiet:is(:hover, :focus-visible) { color:#ffcf5c !important; }
  ${F} .sf-play__quiet-sub { font:500 clamp(14px, 0.92cqw, 19px)/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:rgb(236 230 216 / .66) !important; }
  ${F} .sf-play__back { margin-left:0 !important; }

  /* ── the cradle: the ship stands in the painting, in the painting's own coordinates ── */
  ${F} > .sf-play-ship { inset:0 !important; left:0 !important; right:0 !important; top:0 !important; bottom:0 !important; display:block !important; z-index:2 !important; }
  ${F} .sf-play-ship__head { display:none !important; }
  ${F} .sf-play-ship__yard { position:absolute !important; inset:0 !important; top:0 !important; height:auto !important; }
  ${F} .sf-play-ship__hero { left:calc(var(--bay-x) - .2 * var(--pw)) !important; width:calc(.4 * var(--pw)) !important; height:calc(.4 * var(--ph)) !important; top:calc(var(--py) + .378 * var(--ph) - 44px) !important; bottom:auto !important; }
  ${F} .sf-play-ship .orr-yard .orr-svg, ${F} .sf-play-ship .orr-yard__back { display:none !important; }
  ${F} .sf-play-ship .orr-yard__model.is-rear { opacity:0 !important; }
  ${F} .sf-play-ship .orr-yard__model > img { filter:brightness(.94) contrast(1.06) saturate(.92) drop-shadow(0 26px 14px rgb(4 6 9 / .62)) !important; }
  /* its shadow on the deck, squashed flat and lit from the doors behind */
  ${F} .sf-play-ship__yard::before { content:"" !important; position:absolute !important; left:calc(var(--bay-x) - .17 * var(--pw)) !important; width:calc(.34 * var(--pw)) !important;
    top:calc(var(--py) + .635 * var(--ph)) !important; height:calc(.12 * var(--ph)) !important; background:radial-gradient(closest-side, rgb(3 5 8 / .82), rgb(3 5 8 / .45) 55%, transparent) !important; }

  /* the three hulls are stencilled on the cradle's front plate, and in a short window stand clear of the gauges */
  ${F} .sf-play-ship .orr-turntable__row { position:absolute !important; inset:auto !important; left:var(--bay-x) !important; top:min(calc(var(--py) + .795 * var(--ph)), calc(100cqh - var(--bay-foot) - 156px)) !important; bottom:auto !important; right:auto !important;
    width:max-content !important; height:auto !important; translate:-50% 0 !important; transform:none !important; display:flex !important; gap:4px !important; padding:0 !important; margin:0 !important; z-index:6 !important; pointer-events:auto !important; }
  ${F} .sf-play-ship .orr-turntable__row > li { position:static !important; transform:none !important; opacity:1 !important; pointer-events:auto !important; text-align:center !important; }
  ${F} .sf-play-ship .k-word { min-width:clamp(116px, 9.4cqw, 176px) !important; padding:9px 16px 10px !important; background:rgb(8 10 13 / .84) !important; border:0 !important; border-radius:0 !important; color:rgb(243 234 214 / .72) !important;
    font:400 clamp(18px, 1.5cqw, 27px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; text-shadow:none !important; box-shadow:inset 0 -3px 0 rgb(236 230 216 / .22) !important; transition:background-color 140ms ease-out, color 140ms ease-out, translate 160ms cubic-bezier(.2, 1.4, .4, 1) !important; }
  ${F} .sf-play-ship .k-word:is(:hover, :focus-visible) { color:#fff !important; translate:0 -3px !important; }
  ${F} .sf-play-ship .k-word[aria-pressed="true"] { background:#f7b83d !important; color:#110f0a !important; box-shadow:none !important; }
  ${F} .sf-play-ship .k-word__label { font:inherit !important; text-transform:uppercase !important; }
  ${F} .sf-play-ship .k-word-sub { margin-top:5px !important; font:600 clamp(14px, 0.92cqw, 19px)/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(243 234 214 / .7) !important; }
  ${F} .sf-play-ship .k-word[aria-pressed="true"] .k-word-sub { color:rgb(17 15 10 / .86) !important; }

  /* ── the deck: six gauges and the keys, on the dark plate along the bottom ── */
  ${F} .sf-play-ship__sheet { position:static !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; pointer-events:none !important; }
  ${F} .sf-play-ship__sheet-body { position:absolute !important; left:calc(var(--bay-gutter) + var(--bay-col) + 4.6cqw) !important; right:clamp(24px, 3cqw, 64px) !important; bottom:calc(var(--bay-foot) + 50px) !important; }
  ${F} .sf-play-ship__sheet-body > :is(.sf-play-ship__hull, .sf-play-ship__role, .sf-play-ship__blurb) { display:none !important; }
  ${F} .sf-play-ship__sheet .sfs { margin:0 !important; padding:0 !important; }
  ${F} .sf-play-ship__sheet .sfs > :not(.sfs__stats) { display:none !important; }
  ${F} .sf-play-ship__sheet .sfs__stats { display:grid !important; grid-template-columns:repeat(6, minmax(0, 1fr)) !important; gap:0 clamp(12px, 1.5cqw, 28px) !important; margin:0 !important; }
  ${F} .sf-play-ship__sheet .sfs__stat { padding:0 !important; border:0 !important; }
  ${F} .sf-play-ship__sheet .sfs__name { font-size:clamp(14px, 0.92cqw, 19px) !important; color:rgb(243 234 214 / .78) !important; }
  ${F} .sf-play-ship__sheet .sfs__num { font:800 20px/1 var(--dp-face-display, "Archivo"), sans-serif !important; color:#f6f1e4 !important; }
  ${F} .sf-play-ship__sheet .sfs__pip { height:8px !important; }
  ${F} .sf-play-ship__exotic { display:none !important; }

  ${F} > .sf-play__powers { left:calc(var(--bay-gutter) + var(--bay-col) + 4.6cqw) !important; right:clamp(24px, 3cqw, 64px) !important; bottom:var(--bay-foot) !important; top:auto !important; max-height:none !important; overflow:visible !important;
    padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; z-index:5 !important; }
  ${F} .sf-play__powers-title { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; }
  ${F} .sf-play__powers-list { display:flex !important; flex-wrap:nowrap !important; justify-content:space-between !important; gap:clamp(8px, 1.1cqw, 22px) !important; }
  ${F} .sf-play__power { display:flex !important; align-items:center !important; gap:8px !important; }
  ${F} .sf-play__power-line { display:none !important; }
  ${F} .sf-play__power-key { min-width:30px !important; height:30px !important; padding:0 7px !important; font-size:clamp(14px, 0.92cqw, 19px) !important; background:rgb(8 10 13 / .8) !important; border:2px solid rgb(236 230 216 / .34) !important; border-radius:0 !important; box-shadow:none !important; }
  ${F} .sf-play__power-name { font:700 clamp(15px, 0.98cqw, 20px)/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:#f3ead6 !important; white-space:nowrap !important; }
  ${F} .sf-play__explain { position:relative !important; display:flex !important; align-items:center !important; gap:8px !important; margin:0 !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
  /* telekinesis explains itself on a plate above its key: on hover, on focus and when pressed */
  ${F} .sf-play__explain > :is(.sf-play__grab, .sf-play__release, .sf-play__details) { position:absolute !important; left:0 !important; width:290px !important; box-sizing:border-box !important; padding:0 16px !important; background:#0b0e12 !important; color:#f3ead6 !important;
    font:500 clamp(15px, 0.98cqw, 20px)/1.4 var(--dp-face-read, "Instrument Sans"), sans-serif !important; text-align:left !important; white-space:normal !important; opacity:0 !important; visibility:hidden !important; translate:0 6px !important; transition:opacity 140ms ease-out, translate 180ms ease-out !important; pointer-events:none !important; }
  ${F} .sf-play__explain > .sf-play__grab { bottom:64px !important; padding-top:12px !important; border-top:4px solid #f7b83d !important; }
  ${F} .sf-play__explain > .sf-play__release { bottom:42px !important; height:23px !important; padding-bottom:12px !important; }
  ${F} .sf-play__explain:is(:hover, :focus-visible, [aria-expanded="true"]) > :is(.sf-play__grab, .sf-play__release) { opacity:1 !important; visibility:visible !important; translate:0 0 !important; }
  ${F} .sf-play__explain[aria-expanded="true"] > .sf-play__details { opacity:1 !important; visibility:visible !important; translate:0 0 !important; bottom:102px !important; padding-top:12px !important; }

  /* the Arena row already names the room, and a painting needs no ruler along its top edge */
  ${F} > .sf-play__room { display:none !important; }
  .sf-crucible-door[data-door-view="play"]:has(> ${F})::after { display:none !important; }
}
@media (min-width:1000px) and (min-height:600px) and (max-height:760px) {
  ${F} .sf-play-pick__line { display:none !important; }
  ${F} .sf-play-pick { padding:6px 0 !important; }
}
}

/* ── motion: unlayered and never !important ── */
${WIDE} {
  html:not(.sf-reduce-motion) ${F} .sf-play-ship .orr-yard__model { animation:sf-bay-hover 5.6s ease-in-out infinite; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-ship .orr-yard { animation:sf-bay-drop 780ms cubic-bezier(.2, 1.25, .36, 1) 160ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play__title { animation:sf-bay-stamp 340ms cubic-bezier(.2, 1.5, .4, 1) 240ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} :is(.sf-play__kicker, .sf-play__pitch) { animation:sf-bay-in 300ms ease-out 340ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick { animation:sf-bay-in 320ms cubic-bezier(.2, .9, .3, 1) backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(1) { animation-delay:380ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(2) { animation-delay:440ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(3) { animation-delay:500ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play__go { animation:sf-bay-in 340ms cubic-bezier(.2, 1.2, .3, 1) 580ms backwards; }
  /* Launch: the clamps let go, the ship goes down the rails and the wall slides away. The run is already
     loading behind it; nothing waits for this. */
  html:not(.sf-reduce-motion) ${F}.is-launching .sf-play-ship .orr-yard { animation:sf-bay-launch 620ms cubic-bezier(.6, 0, .9, .5) forwards; transform-origin:var(--bay-x) calc(var(--py) + .6 * var(--ph)); }
  html:not(.sf-reduce-motion) ${F}.is-launching > :is(.sf-play__panel, .sf-play__powers, .sf-play__room) { animation:sf-bay-away 260ms ease-in forwards; }
  html:not(.sf-reduce-motion) ${F}.is-launching .sf-play-ship :is(.orr-turntable__row, .sf-play-ship__sheet-body) { opacity:0; }
}
@keyframes sf-bay-hover { 0%, 100% { translate:0 0; } 50% { translate:0 -7px; } }
@keyframes sf-bay-drop { 0% { translate:0 -150px; opacity:0; } 30% { opacity:1; } 100% { translate:0 0; } }
@keyframes sf-bay-stamp { from { scale:1.28; opacity:0; } to { scale:1; } }
@keyframes sf-bay-in { from { translate:-26px 0; opacity:0; } to { translate:0 0; } }
@keyframes sf-bay-away { to { translate:-60px 0; opacity:0; } }
@keyframes sf-bay-launch { 18% { translate:-1cqw 2cqh; } 100% { translate:12.2cqw -34cqh; scale:.1; opacity:.2; } }
`;

// More: the pilot steps up to the bay's bare wall. Same painting, same plates as the door; no box is drawn
// round anything. The arena's own picture (step 1) and the ship on its jig (step 2) stand at the right.
const M = '.sf-crucible-door.orr-preparation[data-door-view="more"]:where(html:not([data-sf-mobile="1"]) *)';
const SLAB = 'background:rgb(8 10 13 / .86) !important; border:0 !important; border-radius:0 !important; box-shadow:inset 0 -3px 0 rgb(236 230 216 / .2) !important; clip-path:none !important;';
const RULE = 'border:0 !important; border-top:2px solid rgb(236 230 216 / .16) !important; border-radius:0 !important; background:none !important; box-shadow:none !important;';
const READ = 'var(--dp-face-read, "Instrument Sans"), sans-serif';

const MORE_CSS = `
@layer base {
${HOUSE_WIDE} {
  ${M} { grid-template-columns:minmax(0, 1.12fr) minmax(0, 1fr) !important; gap:clamp(8px, 1.5vh, 20px) clamp(24px, 2.6vw, 56px) !important; padding:clamp(14px, 3vh, 44px) clamp(36px, 4.4vw, 96px) clamp(12px, 2.4vh, 30px) !important; background:#07090c !important; }
  ${M} > .sf-place { grid-area:auto !important; }
  ${M} > .sf-place .sf-place__shade { background:linear-gradient(90deg, rgb(6 8 11 / .9), rgb(6 8 11 / .84) 47%, rgb(6 8 11 / .3) 62%, rgb(6 8 11 / .34)), linear-gradient(0deg, rgb(6 8 11 / .9), transparent 24%) !important; }
  ${M} > :not(.sf-place) { z-index:1 !important; }
  ${M} > .k-world--plate { display:none !important; } /* the screen manager's own backdrop, only there in the running game */
  ${M}::after { display:none !important; }

  ${M} > .k-title { display:flex !important; align-items:flex-end !important; gap:clamp(18px, 2vw, 40px) !important; padding:0 !important; border:0 !important; background:none !important; box-shadow:none !important; }
  ${M} > .k-title h1 { ${STENCIL} font-size:clamp(48px, 5vw, 104px) !important; line-height:.86 !important; color:#f3ead6 !important; }
  ${M} .sf-crd-sub { margin:0 0 .3em !important; font:600 clamp(15px, 1.2vw, 21px)/1.25 ${READ} !important; color:#f7b83d !important; }

  /* the steps are stencilled on one strip of plate; the one you stand on is lit */
  ${M} .orr-prep-nav { gap:4px !important; padding:0 !important; border:0 !important; background:none !important; box-shadow:none !important; }
  ${M} .orr-prep-tabs { gap:4px !important; }
  ${M} :is(.orr-prep-tab, .orr-prep-nextstep) { ${SLAB} ${STENCIL} min-height:clamp(38px, 5vh, 56px) !important; margin:0 !important; padding:0 clamp(14px, 1.3vw, 26px) !important; font-size:clamp(16px, 1.25vw, 23px) !important; line-height:1 !important; color:rgb(243 234 214 / .74) !important; transition:background-color 140ms ease-out, color 140ms ease-out !important; }
  ${M} .orr-prep-tab > span, ${M} .orr-prep-nextstep > span { font:inherit !important; color:inherit !important; letter-spacing:0 !important; text-transform:inherit !important; }
  ${M} .orr-prep-step { padding:0 !important; border:0 !important; background:none !important; opacity:.62 !important; }
  ${M} .orr-prep-tab:is(:hover, :focus-visible) { color:#fff !important; }
  ${M} .orr-prep-tab[aria-selected="true"] { background:#f7b83d !important; box-shadow:none !important; color:#110f0a !important; }
  ${M} .orr-prep-tab:focus-visible { outline:3px solid #f3ead6 !important; outline-offset:-6px !important; }
  ${M} .orr-prep-summary { padding:.62em .9em !important; border:0 !important; border-radius:0 !important; background:rgb(8 10 13 / .86) !important; font:600 clamp(14px, 1.05vw, 18px)/1.3 ${READ} !important; color:rgb(243 234 214 / .82) !important; }

  /* the wall: rules between rows, never a box */
  ${M} > .k-stage { padding:0 clamp(8px, .8vw, 14px) 0 0 !important; --more-small:clamp(14px, .98vw, 22px); border:0 !important; background:none !important; box-shadow:none !important; }
  ${M} .orr-prep-panelhead-line { margin:0 0 clamp(6px, 1vh, 12px) !important; font:500 clamp(15px, 1.15vw, 19px)/1.35 ${READ} !important; color:rgb(236 230 216 / .86) !important; }
  ${M} .orr-prep-settings { gap:0 !important; }
  ${M} #sf-prep-encounter:not([hidden]) { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important; gap:0 4px !important; }
  ${M} #sf-prep-encounter > :not(.orr-prep-disclosure:not([open])) { grid-column:1 / -1 !important; }
  ${M} .orr-prep-settings > .k-row { ${RULE} padding:clamp(5px, 1vh, 16px) 0 clamp(6px, 1.05vh, 18px) !important; }
  ${M} .k-row > .k-row__name { margin:0 0 clamp(5px, .8vh, 9px) !important; font:600 var(--more-small)/1.2 ${READ} !important; color:rgb(236 230 216 / .66) !important; }
  ${M} :is(.sf-crd-mode-sub, .sf-crd-stake-sub, .sf-crd-arena-sub, .sf-crd-hull-sub, .sf-crd-zone) { margin-top:clamp(5px, .9vh, 10px) !important; font:500 clamp(14px, 1.02vw, 17px)/1.35 ${READ} !important; color:rgb(236 230 216 / .76) !important; }
  ${M} .sf-crd-zone { margin-top:0 !important; }
  ${M} :is(.sf-crd-modes, .sf-crd-stakes, .sf-crd-arenas, .sf-crd-hulls) { gap:4px !important; max-width:none !important; }
  ${M} .sf-crd-stakes > li { display:flex !important; }

  ${M} .orr-tile { ${SLAB} height:100% !important; padding:clamp(8px, 1.1vh, 14px) clamp(10px, .9vw, 18px) !important; color:rgb(243 234 214 / .78) !important; transition:background-color 140ms ease-out, translate 140ms cubic-bezier(.2, 1.4, .4, 1) !important; }
  ${M} .orr-tile:is(:hover, :focus-visible):not([aria-pressed="true"]):not(:disabled) { background:rgb(30 33 38 / .96) !important; translate:0 -2px !important; }
  ${M} .orr-tile:focus-visible { outline:3px solid #f3ead6 !important; outline-offset:-3px !important; }
  ${M} .orr-tile[aria-pressed="true"] { background:#f7b83d !important; box-shadow:none !important; color:#110f0a !important; }
  ${M} .orr-tile .fh-tile-legend { ${STENCIL} font-size:clamp(14px, 1.1vw, 20px) !important; line-height:1.08 !important; color:#f3ead6 !important; }
  ${M} .orr-tile .fh-tile-art svg { color:rgb(243 234 214 / .7) !important; }
  ${M} .orr-tile :is(.orr-prep-stake-pressure, .orr-prep-stake-number, .orr-prep-hullsub) { font-size:var(--more-small) !important; line-height:1.25 !important; }
  ${M} .orr-tile[aria-pressed="true"] :is(.fh-tile-legend, .orr-prep-stake-pressure, .orr-prep-stake-number, .orr-prep-hullsub, .fh-tile-art svg, span) { color:#110f0a !important; }
  ${M} .orr-tile:is(:disabled, [aria-disabled="true"]) { opacity:.6 !important; }
  ${M} .sf-crd-hulls { gap:4px !important; }
  ${M} .sf-crd-hull .fh-tile-art { border:0 !important; background:none !important; }
  ${M} .sf-crd-hull .orr-prep-hullbadge { border:0 !important; background:none !important; }
  ${M} .sf-crd-hull .fh-tile-legend { margin:0 !important; padding:0 !important; align-self:end !important; }
  ${M} .sf-crd-hull .orr-prep-hullsub { align-self:start !important; }
  ${M} .sf-crd-arenas .orr-tile .fh-tile-legend { font-size:clamp(14px, .98vw, 18px) !important; }
  ${M} .sf-crd-stake .orr-prep-stake-yield { font-size:clamp(13px, .86vw, 19px) !important; line-height:1.25 !important; }
  ${M} .orr-prep-disclosure { ${RULE} margin:0 !important; padding:clamp(7px, 1.1vh, 13px) 0 !important; }
  ${M} .orr-prep-disclosure > summary { font:700 clamp(15px, 1.1vw, 18px)/1.4 ${READ} !important; color:#f3ead6 !important; }
  ${M} .orr-prep-disclosure > summary:is(:hover, :focus-visible) { color:#ffcf5c !important; }
  ${M} .orr-prep-disclosure :is(.k-word, .k-row__name, summary, p, label) { font-family:${READ} !important; font-stretch:normal !important; }
  ${M} .orr-prep-disclosure button.k-word:not(.orr-tile) { ${SLAB} margin:0 4px 4px 0 !important; padding:8px 14px 10px !important; font-size:clamp(14px, 1vw, 20px) !important; font-weight:700 !important; line-height:1.2 !important; color:#f3ead6 !important; opacity:1 !important; }
  ${M} .orr-prep-disclosure button.k-word:not(.orr-tile):is(:hover, :focus-visible):not(:disabled) { background:#f7b83d !important; box-shadow:none !important; color:#110f0a !important; }
  ${M} .orr-prep-disclosure button.k-word:not(.orr-tile):is(:disabled, [aria-disabled="true"]) { color:rgb(243 234 214 / .56) !important; }
  ${M} .orr-prep-disclosure details > summary { font-size:clamp(14px, 1vw, 20px) !important; font-weight:700 !important; color:#f3ead6 !important; }

  ${QUIET(`${M} .sf-crd-foot .orr-key--small`)}
  ${M} .orr-door-hint { font:500 clamp(14px, .94vw, 20px)/1.3 ${READ} !important; color:rgb(236 230 216 / .74) !important; }

  /* the arena's own picture, printed to its edges */
  ${M} > :is(.orr-door-hero, .orr-prep-ship) { ${PLATE} }
  ${M} .orr-door-hero__art { -webkit-mask-image:none !important; mask-image:none !important; }
  ${M} .orr-door-hero::after { content:"" !important; position:absolute !important; inset:32% 0 0 !important; background:linear-gradient(0deg, rgb(6 8 11 / .96) 34%, transparent) !important; border:0 !important; z-index:1 !important; pointer-events:none !important; }
  ${M} .orr-door-hero__words { left:clamp(18px, 1.8vw, 36px) !important; right:clamp(18px, 1.8vw, 36px) !important; bottom:clamp(142px, 17vh, 190px) !important; padding:0 !important; border:0 !important; background:none !important; box-shadow:none !important; }
  ${M} .orr-door-hero__name { ${STENCIL} font-size:clamp(28px, 2.75vw, 58px) !important; line-height:.95 !important; color:#f6f1e4 !important; }
  ${M} .orr-door-hero__line { font:500 clamp(15px, 1.12vw, 19px)/1.4 ${READ} !important; color:rgb(243 234 214 / .86) !important; }
  ${M} .orr-prep-brief { left:clamp(18px, 1.8vw, 36px) !important; right:clamp(18px, 1.8vw, 36px) !important; bottom:clamp(14px, 2vh, 26px) !important; padding:clamp(10px, 1.5vh, 18px) 0 0 !important; border:0 !important; border-top:4px solid #f7b83d !important; border-radius:0 !important; background:none !important; box-shadow:none !important; }
  ${M} .orr-prep-cadence { font:500 clamp(14px, 1.02vw, 17px)/1.45 ${READ} !important; color:rgb(243 234 214 / .84) !important; }

  /* the ship on its jig */
  ${M} > .orr-prep-ship { background:rgb(8 10 13 / .93) !important; padding:clamp(14px, 2vh, 26px) clamp(16px, 1.6vw, 32px) !important; border-top:4px solid #f7b83d !important; }
  ${M} .orr-prep-shiphead { padding-bottom:0 !important; border:0 !important; }
  ${M} .orr-prep-shiphead .orr-label { font:600 clamp(14px, .98vw, 22px)/1.2 ${READ} !important; color:rgb(236 230 216 / .66) !important; }
  ${M} .orr-prep-hullname { ${STENCIL} font-size:clamp(32px, 2.9vw, 60px) !important; line-height:.95 !important; color:#f6f1e4 !important; }
  ${M} .orr-prep-hullline { font:500 clamp(14px, 1.02vw, 17px)/1.35 ${READ} !important; color:rgb(243 234 214 / .8) !important; }
  ${M} :is(.orr-prep-shipvisual, .orr-prep-manifest) { border:0 !important; background:none !important; box-shadow:none !important; }
  ${M} .orr-prep-manifest { padding:0 !important; gap:0 clamp(14px, 1.4vw, 28px) !important; }
  ${M} .orr-prep-fitting { ${RULE} padding-left:0 !important; padding-right:0 !important; }
  ${M} .orr-prep-fitting :is(small, strong) { font-size:clamp(14px, .98vw, 22px) !important; }
  ${M} .orr-prep-fitting:is(:hover, :focus-visible) strong { color:#ffcf5c !important; }
  ${M} .orr-prep-fitting[aria-pressed="true"] { border-top-color:#f7b83d !important; }
  ${M} .orr-prep-fitnote:not(:empty) { padding:8px 0 0 !important; border:0 !important; border-top:2px solid rgb(236 230 216 / .16) !important; border-radius:0 !important; background:none !important; font:500 clamp(14px, .98vw, 22px)/1.4 ${READ} !important; color:rgb(243 234 214 / .84) !important; }
  ${M} .orr-prep-views { gap:4px !important; }
  ${M} .orr-prep-view { ${SLAB} padding:7px 16px 9px !important; font:700 clamp(14px, .94vw, 20px)/1 ${READ} !important; color:rgb(243 234 214 / .78) !important; }
  ${M} .orr-prep-view[aria-pressed="true"] { background:#f7b83d !important; box-shadow:none !important; color:#110f0a !important; }
}
}
@layer base {
/* a laptop window: every row stays on the wall, so nothing hides under the edge */
@media (min-width:1100px) and (min-height:640px) and (max-height:800px) {
  ${M} .sf-crd-arenas .fh-tile-art { display:none !important; }
  ${M} .orr-tile { padding:5px 8px 7px !important; min-height:40px !important; }
  ${M} .sf-crd-modes .orr-tile { min-height:44px !important; }
  ${M} .orr-prep-disclosure { padding:4px 0 !important; }
}
}
${HOUSE_WIDE} {
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row { animation:sf-bay-in 280ms cubic-bezier(.2, .9, .3, 1) backwards; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(2) { animation-delay:50ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(3) { animation-delay:100ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(4) { animation-delay:150ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-door-hero__name { animation:sf-bay-stamp 300ms cubic-bezier(.2, 1.5, .4, 1) 120ms backwards; }
}
`;

export function injectPitDoorLayouts(doc = globalThis.document) {
  ensureStyle(doc, 'sf-pit-more-style', MORE_CSS);
  return ensureStyle(doc, 'sf-pit-door-style', CSS);
}
