// The Swarm door: the launch bay of the Pit.
//
// One painting fills the screen (placeBackdrop.js 'pit-bay'). The pilot's ship stands on the painted
// cradle, the furnace and the ball of dead ships wait through the doors, and the words are painted on
// the bare wall at the left. There is no panel: the wall is the panel. The numbers sit on the dark deck
// along the bottom edge.
//
// The rules sit in `@layer base` and are !important: ui.css declares base ahead of every screen layer,
// and among !important rules the earliest layer wins, so this sheet needs no specificity to hold.
import { ensureStyle } from '../kit/style.js';
import { placeSeatCss } from '../placeBackdrop.js';
import { PLATE, QUIET, STENCIL } from './houseParts.js';

const F = '.sf-play[data-stage="bay"]';
const CHOICE = `${F}[data-first="false"]:has([data-pick="arena"]:not([hidden]))`;
const WIDE = '@media (min-width:1000px) and (min-height:600px)';

const buildStyles = () => `
@layer base {
  ${F} { container-type:size !important; background:#07090c !important; ${placeSeatCss('pit-bay')}
    --bay-x:calc(var(--px) + .661 * var(--pw)); --bay-col:clamp(330px, 32.4cqw, 640px); --bay-gutter:clamp(36px, 4.4cqw, 96px); --bay-foot:clamp(18px, 2.4cqh, 30px); }
  ${F} .sf-play__panel > * { flex-shrink:0 !important; }
  ${F} .sf-play__panel { overflow:auto !important; justify-content:safe center !important; }
  ${F} .sf-play__panel [hidden] { display:none !important; }
  ${F} .sf-play-ship { position:absolute !important; inset:0 3% var(--bay-foot) 41% !important; display:flex !important; flex-direction:column !important; gap:clamp(8px, 1.6cqh, 20px) !important; pointer-events:none !important; }
  ${F} .sf-play-ship__yard { flex:1 !important; min-height:0 !important; position:relative !important; }
  ${F} .sf-play-ship__hero { position:absolute !important; inset:auto 0 0 !important; margin:auto !important; width:88% !important; height:min(48cqh, 88%) !important; }
  ${F}[data-first="true"] .sf-play-ship__hero { bottom:22% !important; }
  ${F} .sf-play-ship__hero img { width:100% !important; height:100% !important; object-fit:contain !important; filter:drop-shadow(0 2cqh 1cqh #030508bc) !important; }
  ${F} .sf-play-ship__hero::before { content:"" !important; position:absolute !important; inset:77% 10% -8% !important; background:radial-gradient(closest-side,#030508bf,transparent) !important; }

  /* The fight runs past both sides of the yard and dies into the dark, never on a cut edge. */
  ${F} .sf-play-ship__move { position:absolute !important; inset:auto auto 0 -5.4% !important; width:110.8% !important; height:min(100%, 36cqw) !important;
    pointer-events:none !important; background:radial-gradient(ellipse closest-side,#05090dd9,#05090da6 62%,transparent) !important;
    mask:linear-gradient(to bottom,transparent,#000 10%,#000 95%,transparent), linear-gradient(to right,transparent,#000 7%,#000 95%,transparent); mask-composite:intersect; }
  ${F} .sf-play-ship__yard:has(.sf-play-ship__move) .sf-play-ship__hero img { animation:none !important; }
  ${F}[data-first="true"] .sf-play-ship__move { bottom:12% !important; }

  /* Two rows at most. The same grid stays in roster order for touch and arrow keys. */
  ${F} .sf-play-ship__names { display:grid !important; grid-template-columns:repeat(var(--hull-columns),minmax(58px,1fr)) !important; gap:3px !important; list-style:none !important; padding:0 !important; margin:0 !important; overflow-x:auto !important; scrollbar-width:thin !important; pointer-events:auto !important; flex:none !important; }
  ${F} .sf-play-ship .k-word { display:flex !important; align-items:center !important; justify-content:center !important; gap:6px !important; width:100% !important; min-width:0 !important; margin:0 !important; padding:0 !important;
    height:clamp(50px,7.5cqh,86px) !important; border:0 !important; border-radius:0 !important; background:rgb(6 9 12 / .88) !important; color:#f3ead6 !important; box-shadow:inset 0 -3px #f3ead644 !important; cursor:pointer !important; }
  ${F} .sf-play-ship .k-word img { min-width:0 !important; width:36% !important; height:94% !important; object-fit:contain !important; }
  ${F} .sf-play-ship .k-word__label { font:400 clamp(14px,1.15cqw,24px)/1 var(--dp-face-stencil) !important; letter-spacing:0 !important; text-transform:uppercase !important; }
  ${F} .sf-play-ship .k-word:is(:hover,:focus-visible) { outline:2px solid #fff !important; outline-offset:-3px !important; }
  ${F} .sf-play-ship .k-word[aria-pressed="true"] { background:#f7b83d !important; color:#110f0a !important; box-shadow:none !important; }
  ${F} .sf-play-ship__names:has(> li:nth-child(5)) .k-word__label { font:800 clamp(14px,.99cqw,20px)/1 var(--dp-face-display) !important; text-transform:none !important; }
  ${F} .sf-play-ship__sheet .sfs { margin:0 !important; padding:0 !important; }
  ${F} .sf-play-ship__sheet .sfs > :not(.sfs__stats, .sfs__verdict) { display:none !important; }
  ${F} .sfs__verdict { white-space:nowrap !important; color:#f3ead6 !important; text-shadow:0 1px 4px black !important; }
  ${F} .sf-play-ship__exotic:not([hidden]) { position:absolute !important; display:grid !important; justify-items:center !important; gap:3px !important; top:5% !important; left:0 !important; text-shadow:0 1px 4px #000,0 0 8px #000 !important; }
  ${F} .sf-play-ship__exotic .sf-play-ship__exotic-line { margin:0 !important; color:#f3ead6 !important; }
  ${F} .sf-play-ship__exotic-name { margin:0 !important; font:400 16px/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#8fffdc !important; }
  ${F} .sf-play-ship__exotic-line { font-size:14px !important; }
  /* While the upgrades are open the wall is theirs. */
  ${F} .sf-play__panel:has(> .sf-upg) > .sf-door-goal { display:none !important; }
  /* The Scrap beside its key is lit when it can buy something. */
  ${F} .sf-play__upgrades { gap:7px !important; }
  ${F} .sf-play__scrap { color:rgb(236 230 216 / .66) !important; font-variant-numeric:tabular-nums !important; }
  ${F} .sf-play__scrap:empty { display:none !important; }
  ${F} .sf-play__upgrades[data-ready="true"] .sf-play__scrap { color:#7dffb4 !important; }
  ${F}[data-first="true"] :is(.sf-play__picks, .sf-play__more, .sf-play__practice, .sf-play__upgrades, .sf-play-ship__sheet, .sf-play-ship__names) { display:none !important; }
  .sf-crucible-door[data-door-view="play"]:has(> ${F})::after { display:none !important; }

${WIDE} {
  ${F} .sf-play-ship__names:has(> li:nth-child(5)) .k-word { justify-content:flex-start !important; padding-left:5% !important; }
  ${F} > .sf-play__panel { left:0 !important; top:0 !important; bottom:0 !important; box-sizing:border-box !important;
    width:calc(var(--bay-gutter) + var(--bay-col)) !important; padding:clamp(20px, 5cqh, 64px) 0 clamp(20px, 4cqh, 48px) var(--bay-gutter) !important;
    background:none !important; border:0 !important; box-shadow:none !important;  z-index:4 !important; }
  ${F} .sf-play__kicker { margin:0 0 clamp(6px, 1.2cqh, 12px) !important; font:400 clamp(16px, 1.32cqw, 24px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#f7b83d !important; }
  ${F} .sf-play__title { font:400 clamp(76px, 7.35cqw, 148px)/.86 var(--dp-face-stencil) !important; letter-spacing:-.01em !important; color:#f3ead6 !important; text-transform:uppercase !important; }
  ${F} .sf-play__pitch { margin:clamp(12px, 2cqh, 22px) 0 clamp(14px, 3cqh, 34px) !important; font-size:clamp(17px, 1.3cqw, 22px) !important; line-height:1.35 !important; color:rgb(236 230 216 / .86) !important; }

  ${F} .sf-play__picks { gap:0 !important; }
  ${F} .sf-play-pick { grid-template-columns:minmax(0, 1fr) 44px 44px !important; grid-template-areas:"label label label" "face prev next" "line line line" !important;
    column-gap:6px !important; row-gap:2px !important; padding:clamp(8px, 1.5cqh, 16px) 0 !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important;
    border-top:2px solid rgb(236 230 216 / .16) !important; position:relative !important; }
  ${F} .sf-play-pick:last-child { border-bottom:2px solid rgb(236 230 216 / .16) !important; }
  /* the chosen row is chalked: one amber bar at the margin */
  ${F} .sf-play-pick::before { content:"" !important; position:absolute !important; left:-18px !important; top:12px !important; bottom:12px !important; width:6px !important; background:#f7b83d !important;
    scale:1 0 !important; transform-origin:50% 100% !important; transition:scale 200ms cubic-bezier(.2, 1.3, .4, 1) !important; }
  ${F} .sf-play-pick:is(:hover, :focus-within)::before { scale:1 1 !important; }
  ${F} .sf-play-pick__label { font-size:clamp(14px, 0.92cqw, 19px) !important; font-weight:600 !important; color:rgb(236 230 216 / .66) !important; }
  ${F} .sf-play-pick__opt { min-height:44px !important; padding:0 !important; font:800 clamp(20px, 1.62cqw, 28px)/1.15 var(--dp-face-display, "Archivo"), sans-serif !important; letter-spacing:-.01em !important; color:#f6f1e4 !important; }
  ${F} .sf-play-pick__opt:is(:hover, :focus-visible) { color:#ffcf5c !important; }
  ${F} .sf-play-pick__line { padding:0 !important; font-size:clamp(15px, 0.98cqw, 20px) !important; line-height:1.35 !important; color:rgb(236 230 216 / .72) !important; }
  ${F} .sf-play-pick__step { width:44px !important; height:44px !important; background:rgb(8 10 13 / .55) !important; border:2px solid rgb(236 230 216 / .3) !important; border-radius:0 !important; box-shadow:none !important; color:#f3ead6 !important; }
  ${F} .sf-play-pick__step:hover { background:#f7b83d !important; border-color:#f7b83d !important; color:#110f0a !important; }

  /* the one thing to press */
  ${F} .sf-play__go { height:clamp(72px, 9cqh, 96px) !important; margin:clamp(16px, 2.8cqh, 32px) 0 0 !important; justify-content:flex-start !important; gap:16px !important; padding:0 20px 0 clamp(20px, 2.1cqw, 40px) !important;
    border-radius:0 !important; clip-path:polygon(0 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 18px 100%, 0 calc(100% - 18px)) !important; }
  /* The words size to the column as well as the window: the key cap beside them must never be cut off. */
  ${F} .sf-play__go-word { flex:1 1 auto !important; text-align:left !important; font:400 min(clamp(22px, 2.02cqw, 42px), calc((var(--bay-col) - 130px) / 11))/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; white-space:nowrap !important; }
  ${F} .sf-play__go .sf-play__key { flex:none !important; height:30px !important; font-size:clamp(14px, 0.92cqw, 19px) !important; }
  ${F} .sf-play__go:focus-visible { outline:3px solid #110f0a !important; outline-offset:-7px !important; }
  ${F} .sf-door-goal { margin:12px 0 0 !important; }
  ${F} .sf-door-goal__line { font-size:clamp(15px, 0.98cqw, 20px) !important; color:rgb(236 230 216 / .78) !important; }
  ${F} .sf-play__alt { margin-top:clamp(10px, 1.8cqh, 20px) !important; gap:clamp(16px, 1.4cqw, 26px) !important; }
  ${F} .sf-play__quiet { height:44px !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; font:800 clamp(17px, 1.11cqw, 23px)/1 var(--dp-face-display, "Archivo"), sans-serif !important; color:#f3ead6 !important; }
  ${F} .sf-play__quiet:is(:hover, :focus-visible) { color:#ffcf5c !important; }
  ${F} .sf-play__quiet-sub { font:500 clamp(14px, 0.92cqw, 19px)/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:rgb(236 230 216 / .66) !important; }
  ${F} .sf-play__back { margin-left:0 !important; }

  /* ── the cradle: the ship stands in the painting, in the painting's own coordinates ── */
  ${F} .sf-play-ship__hero { left:calc(var(--bay-x) - 41cqw) !important; right:auto !important; translate:-50% 0; bottom:max(0px, calc(100% - var(--py) - .745 * var(--ph))) !important; }
  ${F} .sf-play-ship__sheet .sfs__stats { display:grid !important; grid-template-columns:repeat(6, minmax(0, 1fr)) !important; gap:0 clamp(12px, 1.5cqw, 28px) !important; margin:0 !important; }
  ${F} .sf-play-ship__sheet .sfs__stat { padding:0 !important; border:0 !important; }
  ${F} .sf-play-ship__sheet .sfs__name { font-size:clamp(14px, 0.92cqw, 19px) !important; color:rgb(243 234 214 / .78) !important; }
  ${F} .sf-play-ship__sheet .sfs__num { font:800 20px/1 var(--dp-face-display, "Archivo"), sans-serif !important; color:#f6f1e4 !important; }
  ${F} .sf-play-ship__sheet .sfs__pip { height:8px !important; }
  ${F} .sf-play-ship__sheet .sfs { display:flex !important; flex-direction:column !important; }
  ${F} .sf-play-ship__sheet .sfs__verdict { display:block !important; order:-1 !important; margin:0 0 10px !important; white-space:nowrap !important; font-size:16px !important; color:#f3ead6 !important; }
  /* The one you have not earned hangs unlit off the gantry. */
  ${F} .sf-play-ship__exotic:not([hidden]) { position:absolute !important; right:auto !important; left:calc(var(--px) + .485 * var(--pw) - 41cqw) !important; top:calc(var(--py) + .09 * var(--ph)) !important; translate:-50% 0 !important; display:grid !important; justify-items:center !important; gap:3px !important; margin:0 !important; padding:0 !important; border:0 !important; text-align:center !important; }
  ${F} .sf-play-ship__outline { width:clamp(190px, 17cqw, 340px) !important; height:auto !important; aspect-ratio:2.3 !important; margin-bottom:8px !important; filter:brightness(.05) drop-shadow(0 0 1px #8fffdc) drop-shadow(0 0 1px #8fffdc) drop-shadow(0 0 13px rgb(49 255 198 / .6)) !important; }
  html:not(.sf-reduce-motion) ${F} .sf-play-ship__outline { animation:sf-bay-hover 4.1s ease-in-out infinite; }
  ${F} .sf-play-ship__exotic-name { margin:0 !important; font:400 clamp(20px, 1.7cqw, 34px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#8fffdc !important; text-shadow:0 1px 3px #000, 0 0 10px #000 !important; }
  ${F} .sf-play-ship__exotic-line { margin:0 !important; font:600 clamp(15px, 1cqw, 20px)/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:#f3ead6 !important; text-shadow:0 1px 3px #000, 0 0 10px #000 !important; }
}
@media (min-width:1000px) and (min-height:600px) and (max-height:760px) {
  ${F} .sf-play-pick__line { display:none !important; }
  ${F} .sf-play-pick { padding:6px 0 !important; }
}
@media (width < 1000px), (height < 600px) {
  ${F} { --bay-foot:max(8px,env(safe-area-inset-bottom)) !important; }
  ${F} .sf-place__fit { left:calc((100cqw - max(100cqw, 177.78cqh)) * .68) !important; }
  ${F} .sf-place__shade { background:linear-gradient(90deg,#05080bec 0%,#05080bbc 38%,transparent 55%),linear-gradient(0deg,#04070af2,transparent 40%) !important; }
  ${F} .sf-play__panel { inset:0 59% 0 0 !important; padding:8px 1cqw var(--bay-foot) max(2.5cqw,env(safe-area-inset-left)) !important; }
  ${F} .sf-play__kicker { font:400 clamp(14px,1.8cqw,18px)/1 var(--dp-face-stencil) !important; color:#f7b83d !important; text-transform:uppercase !important; margin:0 0 4px !important; }
  ${F} .sf-play__title { font:400 min(7.6cqw,13cqh)/.94 var(--dp-face-stencil) !important; color:#f3ead6 !important; text-transform:uppercase !important; }
  ${F} .sf-play__pitch { font-size:clamp(13px,1.7cqw,18px) !important; line-height:1.2 !important; margin:6px 0 10px !important; color:#f3ead6 !important; }
  ${F} .sf-play__picks { gap:2px !important; }
  ${F} .sf-play-pick { padding:2px 0 !important; grid-template-columns:minmax(0,1fr) 44px 44px !important; grid-template-areas:"label prev next" "face prev next" !important; gap:0 5px !important;
    border:0 !important; border-top:1px solid #f3ead644 !important; border-radius:0 !important; background:none !important; box-shadow:none !important; position:relative !important; }
  ${F} .sf-play-pick__label { position:absolute !important; top:3px !important; left:0 !important; color:#f3ead6be !important; font-size:14px !important; pointer-events:none !important; }
  ${F} .sf-play-pick__face { grid-row:1/3 !important; }
  ${F} .sf-play-pick__opt { min-height:44px !important; padding:16px 0 0 !important; font-size:clamp(14px,1.95cqw,20px) !important; font-weight:800 !important; white-space:normal !important; }
  ${F} .sf-play-pick__step { width:44px !important; height:44px !important; border:1px solid #f3ead655 !important; border-radius:0 !important; color:#f3ead6 !important; background:#090d11ac !important; }
  ${F} :is(.sf-play-pick__line,.sf-play-pick__thumb,.sf-play__quiet-sub,.sf-play__key,.sfs__stats) { display:none !important; }
  ${F} .sf-play__go { margin:9px 0 0 !important; height:clamp(46px,7cqh,64px) !important; }
  ${F} .sf-play__go-word { font:400 clamp(16px,2.25cqw,24px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; }
  ${F} .sf-play__alt { margin:0 !important; gap:4px !important; justify-content:space-between !important; }
  ${F} .sf-play__quiet { height:44px !important; min-width:44px !important; padding:0 4px !important; color:#f3ead6 !important; border:0 !important; background:none !important; box-shadow:none !important; font-weight:700 !important; }
  ${F} .sf-play__panel:has(> .sf-upg) > .sf-play__pitch { display:none !important; }
  ${F} .sf-door-goal__line { margin:4px 0 0 !important; font-size:14px !important; line-height:1.2 !important; color:#f3ead6c9 !important; }
  ${F} .sf-play-ship { left:43% !important; right:max(2%,env(safe-area-inset-right)) !important; gap:6px !important; }
  ${F} .sf-play-ship .k-word { flex-direction:column !important; height:clamp(50px,11cqh,76px) !important; gap:0 !important; padding-bottom:4px !important; }
  ${F} .sf-play-ship .k-word img { width:100% !important; height:calc(100% - 15px) !important; }
  ${F} .sf-play-ship .k-word__label { font:800 clamp(14px,1.7cqw,16px)/1 var(--dp-face-display) !important; text-transform:none !important; }
  ${F} .sf-play-ship__sheet .sfs__verdict { display:block !important; margin:0 !important; font:600 clamp(14px,1.75cqw,18px)/1.4 var(--dp-face-read) !important; text-align:center !important; }
  ${F} .sf-play-ship__names:has(> li:nth-child(11)) .k-word__label { font-size:14px !important; }
  ${F} .sf-play-ship__outline { width:88px !important; height:36px !important; }
}
@media (width < 650px) and (min-height:590px), (orientation:portrait) and (width < 1000px) {
  ${F} { --wall:clamp(290px,38cqh,390px) !important; }
  ${F} .sf-place { bottom:var(--wall) !important; }
  ${F} .sf-place__fit { left:calc((100cqw - max(100cqw, 177.78cqh)) * .74) !important; }
  ${F} .sf-place__shade { background:linear-gradient(0deg,#07090c,transparent 48%,transparent 70%,#030507da) !important; }
  ${F} .sf-play-ship { inset:0 3% var(--wall) !important; }
  ${F} .sf-play-ship__move { height:min(70%,65cqw) !important; }
  ${F} .sf-play-ship__hero { height:65% !important; width:100% !important; }
  ${F} .sf-play-ship__exotic:not([hidden]) { top:12px !important; right:0 !important; left:auto !important; }
  ${F} .sf-play-ship .k-word { height:62px !important; }
  ${F} .sf-play-ship__sheet .sfs__verdict { font-size:clamp(12px,3.45cqw,17px) !important; }
  ${F} .sf-play__panel { inset:auto 0 0 !important; height:var(--wall) !important; padding:6px 4% var(--bay-foot) !important; }
  ${F} .sf-play__kicker, ${F} .sf-play__title { position:fixed !important; left:4% !important; text-shadow:0 1px 6px black !important; }
  ${F} .sf-play__kicker { top:16px !important; }
  ${F} .sf-play__title { top:36px !important; font-size:min(14cqw,70px) !important; }
  ${F} .sf-play__pitch { margin:0 0 8px !important; font-size:15px !important; }
  ${F} .sf-play-pick__opt { font-size:17px !important; }
  ${F} .sf-play__go-word { font-size:21px !important; }
  ${F}[data-first="true"] { --wall:24cqh !important; }
  ${CHOICE} { --wall:clamp(355px,46cqh,445px) !important; }
}

/* Keep the arena tip once a second room is open, even on a short wall. */
@media (width < 1000px), (height <= 760px) {
  ${CHOICE} .sf-play__pitch { margin:4px 0 6px !important; }
  ${F} [data-pick="arena"] .sf-play-pick__line {
    display:block !important; grid-area:3 / 1 / 4 / -1 !important; padding:0 0 2px !important;
    color:rgb(243 234 214 / .85) !important; font:400 clamp(14px, 1.5cqw, 15px)/1.25 var(--dp-face-read, sans-serif) !important;
  }
}
@media (orientation:landscape) and (height <= 435px) {
  ${CHOICE} .sf-play__title { font-size:clamp(28px,8cqh,36px) !important; }
  ${CHOICE} .sf-play__picks { gap:0 !important; }
  ${CHOICE} .sf-play-pick { padding-block:0 !important; }
  ${CHOICE} .sf-play__go { margin-top:4px !important; }
}

}

/* ── motion: unlayered and never !important ── */
${WIDE} {
  html:not(.sf-reduce-motion) ${F} .sf-play-ship__hero img { animation:sf-bay-hover 5.6s ease-in-out infinite; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-ship__hero img { animation:sf-bay-drop 780ms cubic-bezier(.2, 1.25, .36, 1) 160ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play__title { animation:sf-bay-stamp 340ms cubic-bezier(.2, 1.5, .4, 1) 240ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} :is(.sf-play__kicker, .sf-play__pitch) { animation:sf-bay-in 300ms ease-out 340ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick { animation:sf-bay-in 320ms cubic-bezier(.2, .9, .3, 1) backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(1) { animation-delay:380ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(2) { animation-delay:440ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play-pick:nth-child(3) { animation-delay:500ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving ${F} .sf-play__go { animation:sf-bay-in 340ms cubic-bezier(.2, 1.2, .3, 1) 580ms backwards; }
}
@keyframes sf-bay-hover { 0%, 100% { translate:0 0; } 50% { translate:0 -7px; } }
@keyframes sf-bay-drop { 0% { translate:0 -150px; opacity:0; } 30% { opacity:1; } 100% { translate:0 0; } }
@keyframes sf-bay-stamp { from { scale:1.28; opacity:0; } to { scale:1; } }
@keyframes sf-bay-in { from { translate:-26px 0; opacity:0; } to { translate:0 0; } }
`;

// More: the pilot steps up to the bay's bare wall. Same painting, same plates as the door; no box is drawn
// round anything. The arena's own picture (step 1) and the ship on its jig (step 2) stand at the right.
const M = '.sf-crucible-door.orr-preparation[data-door-view="more"]:where(html:not([data-sf-mobile="1"]) *)';
const SLAB = 'background:rgb(8 10 13 / .86) !important; border:0 !important; border-radius:0 !important; box-shadow:inset 0 -3px 0 rgb(236 230 216 / .2) !important; clip-path:none !important;';
const RULE = 'border:0 !important; border-top:2px solid rgb(236 230 216 / .16) !important; border-radius:0 !important; background:none !important; box-shadow:none !important;';
const READ = 'var(--dp-face-read, "Instrument Sans"), sans-serif';

const MORE_CSS = `
@layer base {
@media (min-width:761px) {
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
  ${M} .sf-crd-zone { margin-top:0 !important; white-space:normal !important; overflow:visible !important; -webkit-line-clamp:unset !important; }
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
  ${M} .sf-crd-hull { grid-template-columns:80px minmax(0,1fr) !important; }
  ${M} .sf-crd-hull .fh-tile-art { width:80px !important; grid-row:1 / span 2; display:flex !important; gap:4px; align-items:center; justify-content:center; border:0 !important; background:none !important; }
  ${M} .sf-crd-hull .orr-prep-locknote { grid-column:2; }
  ${M} .sf-crd-hull .orr-prep-hullsub { grid-column:2; }
  ${M} .sf-crd-hull .orr-prep-hullbadge { --sf-thumb-size:38px; border:0 !important; background:none !important; }
  ${M} .sf-crd-hull .orr-prep-hullbadge > img { width:100% !important; height:100% !important; min-width:0; object-fit:contain !important; }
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

  /* Same print, separate type. The metal sign owns its line breaks. */
  ${M} > :is(.orr-door-hero, .orr-prep-ship) { ${PLATE} }
  ${M} > .orr-door-hero:not([hidden]) {
    --edge:clamp(16px,1.5vw,36px);
    display:grid !important; grid-template-rows:minmax(0,1fr) auto auto !important;
    grid-template-columns:minmax(0,1fr) !important; align-content:end !important;
    overflow:auto !important; isolation:isolate;
    background:#0b1015 !important; border-top:3px solid #f7b83d !important;
  }
  ${M} .orr-door-hero__art { -webkit-mask-image:none !important; mask-image:none !important; z-index:0; }
  ${M} .orr-door-hero__art:not(.is-on) { transform:none !important; }
  ${M} .orr-door-hero::after { display:none !important; }
  ${M} .orr-door-hero__words, ${M} .orr-prep-brief {
    position:relative !important; inset:auto !important; grid-column:1 !important;
    z-index:2 !important; margin:0 !important; border:0 !important; border-radius:0 !important;
    text-align:left !important; box-shadow:none !important; overflow:visible !important; }
  ${M} .orr-door-hero__words { grid-row:2; padding:var(--edge) !important; background:linear-gradient(0deg,#0b1015 5%,rgb(9 14 19 / .92)) !important; }
  ${M} .orr-door-hero__words::after { content:""; position:absolute; inset:auto 0 100%; height:clamp(32px,6vh,72px); pointer-events:none; background:linear-gradient(transparent,rgb(9 14 19 / .92)); }
  ${M} .orr-door-hero__name { ${STENCIL} font-size:clamp(26px, 2.52vw, 54px) !important; line-height:1.01 !important; margin:0 !important; text-wrap:balance; color:#f6f1e4 !important; }
  ${M} .orr-door-hero__line { font:500 clamp(15px, 1.12vw, 19px)/1.35 ${READ} !important; margin:6px 0 0 !important; max-width:46ch; color:#e3e0d7 !important; }
  ${M} .orr-prep-brief { grid-row:3; display:flex !important; align-items:center; gap:var(--edge); padding:clamp(10px,1.6vh,22px) var(--edge) !important; border-top:1px solid #7b673f !important; background:#171a1c !important; }
  ${M} .orr-prep-purse { display:grid !important; align-content:center; justify-items:start; padding-right:var(--edge); border-right:1px dashed #9d8455; gap:1px; }
  ${M} .orr-prep-purse-n { ${STENCIL} font-size:clamp(28px,2.7vw,54px) !important; line-height:.95 !important; color:#ffbd42 !important; }
  ${M} .orr-prep-purse-unit { font:700 clamp(14px,1vw,19px)/1.2 ${READ} !important; color:#ffd179 !important; margin:0 !important; }
  ${M} .orr-prep-cadence { font:600 clamp(14px, 1.02vw, 19px)/1.36 ${READ} !important; margin:0 !important; color:#eee9dd !important; }
  ${M} .orr-cabinet-preview:not([hidden]) { grid-row:1; grid-column:1; max-height:calc(100% - 18px); overflow:hidden; }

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
/* Spend the short axis on the decisions, keeping each label intact. */
@media (min-width:761px) and (max-height:800px), (min-width:761px) and (max-width:1100px) {
  ${M} { grid-template-columns:minmax(0,1.32fr) minmax(0,1fr) !important; padding:clamp(10px,2vh,20px) clamp(18px,3vw,38px) !important; gap:clamp(6px,1.15vh,10px) clamp(12px,1.5vw,20px) !important; }
  ${M} > .k-title h1 { font-size:clamp(32px,5.6vh,49px) !important; line-height:1 !important; }
  ${M} .sf-crd-sub { margin-bottom:2px !important; font-size:14px !important; }
  ${M} .orr-prep-summary { font-size:14px !important; line-height:1.14 !important; padding:.38em .7em !important; }
  ${M} :is(.orr-prep-tab,.orr-prep-nextstep) { gap:6px !important; padding:0 10px !important; min-height:36px !important; font-size:15px !important; white-space:nowrap; }
  ${M} .orr-prep-settings > .k-row { padding:clamp(4px,.8vh,6px) 0 !important; }
  ${M} .k-row > .k-row__name { margin:0 0 4px !important; }
  ${M} .sf-crd-arenas .fh-tile-art { display:none !important; }
  ${M} .orr-tile { padding:5px 6px 7px !important; min-height:40px !important; }
  ${M} .sf-crd-modes .orr-tile { min-height:44px !important; display:flex !important; flex-direction:row !important; gap:6px !important; justify-content:center !important; align-items:center !important; }
  ${M} .sf-crd-modes :is(.fh-tile-art,.fh-tile-art svg) { width:24px !important; height:24px !important; margin:0 !important; flex:0 0 24px; }
  ${M} .sf-crd-stake :is(.orr-prep-stake-mark,.fh-tile-art) { display:none !important; }
  ${M} .orr-prep-disclosure { padding:4px 0 !important; }
  ${M} .orr-door-hint { margin:0 !important; }
  ${M} > .k-foot { padding:0 !important; }
  ${M} .orr-prep-panelhead { display:none !important; }
  ${M} .sf-crd-hull { grid-template-columns:44px minmax(0,1fr) !important; column-gap:6px !important; }
  ${M} .sf-crd-hull .fh-tile-art { width:44px !important; height:44px !important; }
  ${M} .sf-crd-hull .fh-tile-art .orr-prep-hullbadge { display:none !important; }
  ${M} > .orr-prep-ship { min-height:0 !important; padding:9px 14px !important; overflow-y:auto !important; }
  ${M} .orr-prep-shiphead { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; }
  ${M} .orr-prep-shiphead .orr-label { display:none; }
  ${M} .orr-prep-shipvisual { margin-top:4px; padding:64px 16px 66px !important; min-height:232px !important; }
  ${M} > .orr-door-hero:not([hidden]) { --edge:clamp(12px,1.35vw,18px); }
  ${M} .orr-door-hero__line { font-size:14px !important; }
}
@media (min-width:761px) and (max-height:599px) {
  ${M} .orr-door-hint { display:none !important; }
  ${M} .sf-crd-modes .orr-tile { min-height:38px !important; }
  ${M} #sf-prep-encounter .k-row { padding:3px 0 !important; }
  ${M} #sf-prep-encounter .k-row__name { margin-bottom:2px !important; }
  ${M} #sf-prep-encounter .orr-tile { padding:4px 4px 5px !important; }
  ${M} #sf-prep-encounter .orr-tile .fh-tile-legend { font:750 15px/1.1 ${READ} !important; text-transform:none !important; letter-spacing:0 !important; }
  ${M} :is(.sf-crd-mode-sub, .sf-crd-stake-sub, .sf-crd-arena-sub, .sf-crd-zone) { margin-top:2px !important; line-height:1.2 !important; }
  ${M} .sf-crd-stake { gap:2px !important; }
  ${M} .sf-crd-stake .orr-prep-stake-pressure { margin:0 !important; }
  ${M} .sf-crd-arenas .orr-tile { min-height:32px !important; }
  ${M} .orr-prep-disclosure { padding:2px 0 !important; }
}
}
@media (min-width:761px) {
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row { animation:sf-bay-in 280ms cubic-bezier(.2, .9, .3, 1) backwards; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(2) { animation-delay:50ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(3) { animation-delay:100ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-prep-panel:not([hidden]) .k-row:nth-child(4) { animation-delay:150ms; }
  html:not(.sf-reduce-motion) .sf-crucible-door[data-door-view="more"] .orr-door-hero__name { animation:sf-bay-stamp 300ms cubic-bezier(.2, 1.5, .4, 1) 120ms backwards; }
}
`;

export function injectPitDoorLayouts(doc = globalThis.document) {
  ensureStyle(doc, 'sf-pit-more-style', MORE_CSS);
  return ensureStyle(doc, 'sf-pit-door-style', buildStyles);
}
