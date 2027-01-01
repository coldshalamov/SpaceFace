// The front-door screens, desktop: New Game in the release yard, the lost ship in the wreck dock, the saves
// in their garage bays: each stands in its painted place (placeBackdrop.js). Pause shares the release yard.
//
// One voice for the four: the screen's word is stencilled huge on the wall, the one press that matters is a
// big amber key, everything else is bone on dark steel. Phones and short windows keep their own sheets.
// `@layer base` with !important: see pitDoorLayouts.js.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, KEY, PLATE, QUIET, roomScale, STENCIL, WIDE } from './houseParts.js';

const N = '.k-screen.orr-newgame:not(.orr-newgame--phone)';
const G = '.k-screen.orr-gameover';
const L = '.k-screen.orr-saveload';
const Z = '.orr-pause.of-pause';

// Four marks on the launch rail. A cut line, a dock and a work order should still
// read when the last job changes with the hull. The live captions own the words.
const routeMarks = [
  '<path d="M2 25l10-10m-8 3 5 5M8 9l6-6 11 2 4 10-8 9-10-2"/><path d="m15 9 6 2 1 5-4 3-5-3Z" fill="white" stroke="none"/>',
  '<path d="M2 26l7-7m-6 0 6 6M18 9l5-6 6 3-1 7-7 2ZM15 5l-1 5m-9 2 5 1m4 5 1 5m4-4 5 1"/>',
  '<path d="M3 6h6v6H7v12h18V12h-2V6h6m-13-3v14m-5-5 5 5 5-5M10 28h12"/>',
  '<path d="M11 6H5v22h22V6h-6M12 3h8v6h-8Zm-2 12h12m-12 6h7"/>',
].map(path => 'url("data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="white" stroke-width="2.6" stroke-linejoin="bevel">' + path + '</svg>',
) + '")');

const buildStyles = () => `
@media not all and (min-width:1100px) and (min-height:640px) { :is(${N}, html:not([data-sf-mobile="1"]) ${L}) > .sf-place { display:none !important; } }
/* what a screen hides stays hidden, whatever a layout rule below says about its display */
@layer base { @layer shut { :is(${N}, ${G}, ${L}, ${Z}) [hidden] { display:none !important; } } }
@layer base {
  html[data-sf-mobile="1"] body #screens :is(.orr-newgame,.orr-saveload) .k-word.sf-back {
    min-height:44px !important; box-sizing:border-box !important;
  }
  html[data-sf-mobile="1"] body #screens .orr-gameover .sf-go-recovery .sf-entity-link {
    display:inline-flex !important; align-items:center; min-height:44px !important; margin-block:-10px;
  }
  /* Same amber selection plate on touch, keyboard and pad. */
  ${Z} .sf-pause-words > li::before { background:#f7b83d !important; clip-path:polygon(0 0, 100% 0, calc(100% - 14px) 100%, 0 100%) !important; }
  html[data-sf-mobile="1"] ${Z} .sf-pause-words .dp-lit__item { ${STENCIL} }
${WIDE} {
  :is(${N}, ${G}, ${L}, ${Z}) { --gut:clamp(32px, 4.4vw, 104px); }
  :is(${N}, ${G}, ${L}) { background:#07090c !important; }
  :is(${N}, ${G}, ${L}, ${Z})::before, :is(${N}, ${G}, ${L}, ${Z})::after { display:none !important; }
  ${G}[data-k-stage="live"] { background:transparent !important; }
  :is(${N}, ${G}, ${L}) > .k-world--plate { display:none !important; }

  /* ── NEW GAME: the release yard ── */
  ${N} { --c1:clamp(330px, 25vw, 520px); --cg:clamp(40px, 4.4vw, 104px); padding:clamp(34px, 6vh, 76px) var(--gut) clamp(28px, 5vh, 60px) !important;
    grid-template-columns:var(--c1) minmax(0, 1fr) !important; column-gap:var(--cg) !important; row-gap:clamp(8px, 1.4vh, 18px) !important;
    grid-template-rows:auto minmax(0, 1fr) auto auto !important; grid-template-areas:"title stage" ". stage" "hang stage" "foot stage" !important; }
  ${N} > *, ${N} .orr-ng-caption > * { zoom:1 !important; }
  ${N} > .sf-ng-header { padding:0 !important; margin:0 !important; }
  ${N} .orr-ng-title { ${STENCIL} white-space:normal !important; width:min-content !important; font-size:clamp(56px, 6.6vw, 124px) !important; line-height:.84 !important; color:#f6f1e4 !important; margin:0 !important; }
  ${N} .sf-ng-pitch { margin:clamp(10px, 1.7vh, 20px) 0 0 !important; font-size:clamp(16px, 1.25vw, 21px) !important; line-height:1.42 !important; color:#f7b83d !important; }
  ${N} .orr-ng-caption > .sf-slot-card-title { ${STENCIL} font-size:clamp(60px, 7.4vw, 140px) !important; line-height:.84 !important; color:#f6f1e4 !important; text-shadow:0 3px 30px rgb(4 6 9 / .85) !important; }
  ${N} .orr-ng-caption > .k-sentence { margin-top:clamp(8px, 1.4vh, 16px) !important; max-width:40ch !important; font-size:clamp(16px, 1.25vw, 21px) !important; line-height:1.4 !important; color:#f3ead6 !important; text-shadow:0 1px 14px rgb(4 6 9 / .95) !important; }

  /* what she carries and how she flies, on the wall under the pitch */
  ${N} .orr-ng-caption > .sf-ng-sheet { position:absolute !important; left:calc((var(--c1) + var(--cg)) * -1) !important; right:auto !important; bottom:auto !important; width:var(--c1) !important; top:clamp(206px, max(29.6vh, 18vw), 360px) !important; margin:0 !important; transition:opacity 160ms ease-out !important; }
  ${N} .sf-ng-sheet .sfs { width:100% !important; max-width:none !important; margin:0 !important; padding:clamp(10px, 1.6vh, 18px) 0 0 !important; background:none !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .24) !important; }
  ${N} .sfs__word { ${STENCIL} font-size:clamp(17px, 1.35vw, 24px) !important; line-height:1.1 !important; color:#f7b83d !important; }
  ${N} .sfs__line, ${N} .sfs__verdict { font-size:16px !important; line-height:1.4 !important; color:#f3ead6 !important; }
  ${N} .sfs__scale { display:none !important; }
  ${N} .sfs__stats { width:100% !important; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; gap:clamp(5px, .9vh, 12px) clamp(18px, 1.8vw, 34px) !important; margin-block:clamp(8px, 1.3vh, 16px) !important; }
  ${N} .sfs__stat > * { font-size:15px !important; }
  ${N} .orr-ng-caption > div.orr-ng-loadout { display:none !important; }
  ${N}:has(.sf-ng-options[open]) .orr-ng-caption > .sf-ng-sheet { opacity:0 !important; visibility:hidden !important; }

  ${N} > .sf-ng-body { position:relative !important; z-index:4 !important; padding:0 !important; margin:0 !important; background:none !important; border:0 !important; overflow:visible !important; }
  ${N} > .sf-ng-body:has(.sf-ng-options[open]) { grid-row:2 / 4 !important; align-self:end !important; box-sizing:border-box !important; max-height:100% !important; padding:clamp(12px, 2vh, 22px) !important; overflow:hidden auto !important; ${PLATE} background:rgb(8 10 13 / .96) !important; }
  ${N} .sf-ng-options__sum { height:clamp(38px, 4.9vh, 50px) !important; min-height:0 !important; }
  ${N} .sf-ng-options-note { margin:10px 0 0 !important; font-size:15px !important; line-height:1.4 !important; color:rgb(243 234 214 / .78) !important; }
  ${N} .orr-ng-label { font-size:15px !important; text-transform:none !important; letter-spacing:0 !important; color:rgb(243 234 214 / .78) !important; }

  ${N} > .sf-ng-footer { flex-wrap:wrap !important; gap:clamp(6px, 1.2vh, 14px) !important; align-items:center !important; padding:0 !important; margin:clamp(2px, .6vh, 8px) 0 0 !important; height:auto !important; }
  ${N} > .sf-ng-footer .sf-ng-launch { flex:1 0 100% !important; height:clamp(60px, 8.6vh, 104px) !important; font-size:clamp(32px, 3.2vw, 60px) !important; order:1 !important; }
  ${N} > .sf-ng-footer .sf-back { order:2 !important; }

  /* the three hulls, called by name along the front of the pad */
  ${N} .orr-turntable__row { gap:10px !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${N} .orr-turntable__row > li { background:none !important; border:0 !important; padding:0 !important; margin:0 !important; }
  ${N} .orr-turntable__row > li::before, ${N} .orr-turntable__row > li::after { display:none !important; }
  ${N} .orr-turntable__row .k-word { ${STENCIL} min-width:clamp(118px, 9.6vw, 180px) !important; height:clamp(44px, 5.8vh, 62px) !important; padding:0 18px !important; justify-content:center !important; font-size:clamp(20px, 1.75vw, 32px) !important; text-shadow:none !important; background:rgb(8 10 13 / .88) !important; border:0 !important; border-radius:0 !important; box-shadow:inset 0 -4px 0 rgb(243 234 214 / .3) !important; color:#f3ead6 !important; }
  ${N} .orr-turntable__row .k-word:is(:hover, :focus-visible) { box-shadow:inset 0 -4px 0 #f7b83d !important; }
  ${N} .orr-turntable__row > li.is-front .k-word, ${N} .orr-turntable__row .k-word:is([aria-checked="true"], [aria-pressed="true"], .is-on) { background:#f7b83d !important; color:#110f0a !important; box-shadow:none !important; }
  ${N} .orr-turntable__row .k-word-sub { font-size:15px !important; text-align:center !important; color:rgb(243 234 214 / .86) !important; text-shadow:0 1px 10px rgb(4 6 9 / .95) !important; }

  @media (max-height:800px) { ${N} .orr-ng-title { font-size:clamp(50px, 5.6vw, 72px) !important; } ${N} .orr-ng-caption > .sf-ng-sheet { top:198px !important; } ${N} .sfs__verdict { display:none !important; }
    ${N} .sf-ng-pitch { line-height:1.34 !important; } }
  /* The floor stripes sit directly behind this rail. Let the light fall away
     locally, with no hard panel edge over the ship or the hull selectors. */
  ${N} .orr-ng-caption > .sf-ng-route { isolation:isolate; }
  ${N} .orr-ng-caption > .sf-ng-route::before { content:""; position:absolute; inset:-12px -24px -26px; z-index:-1;
    pointer-events:none; background:linear-gradient(90deg,#04080cee 0%,#080f16dd 70%,#070c11ba); mask-image:linear-gradient(0deg,transparent,#000 24%,#000 86%,transparent); }
  ${N} .sf-ng-route > .k-caps { ${STENCIL} font-size:14px !important; color:#f7b83d !important; margin-bottom:6px !important; }
  ${N} .sf-ng-route .sf-ng-route__steps { padding-top:0 !important; gap:16px !important; }
  ${N} .sf-ng-route .sf-ng-route__steps::before, ${N} .sf-ng-route .sf-ng-route__steps::after { display:none !important; }
  ${N} .sf-ng-route .sf-ng-route__step { position:relative !important; display:block !important; padding:30px 0 0 !important; }
  ${N} .sf-ng-route .sf-ng-route__step::before { content:"" !important; inset:0 auto auto 0 !important; height:25px !important; width:25px !important;
    border-radius:0 !important; background:#e3ded1 !important; box-shadow:none !important; mask:var(--beat) center/contain no-repeat; }
  ${routeMarks.map((mark, i) => `${N} .sf-ng-route__step:nth-child(${i+1}) { --beat:${mark}; }`).join('\n  ')}
  ${N} .sf-ng-route .sf-ng-route__step:not(:last-child)::after { content:""; display:block !important; position:absolute; left:36px; right:0; top:9px;
    height:8px; background:linear-gradient(90deg,#9b9c94,#e6e1d7); clip-path:polygon(0 44%,calc(100% - 7px) 44%,calc(100% - 7px) 0,100% 50%,calc(100% - 7px) 100%,calc(100% - 7px) 56%,0 56%); }
  ${N} .sf-ng-route .sf-ng-route__step:first-child::before, ${N}.is-launching .sf-ng-route .sf-ng-route__step::before { background:#ffbe43 !important; }
  ${N} .sf-ng-route .sf-ng-route__step .k-row__name { font-size:16px !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${N} .sf-ng-route .sf-ng-route__step .k-row__sub { font-size:14px !important; }

  @media (min-height:701px) and (max-height:800px) and (max-width:1250px) {
    ${N} > .k-stage > .k-stage__poster { height:30% !important; }
  }
  /* Short hangars lose two lines to the launch rail and its wrapped captions.
     The yard measures the poster to size every hull, including the broad Mule. */
  @media (max-height:700px) {
    ${N} .orr-ng-title { font-size:50px !important; }
    ${N} .sf-ng-pitch { font-size:15px !important; margin-top:9px !important; }
    ${N} .orr-ng-caption > .sf-ng-sheet { top:158px !important; }
    ${N} .sf-ng-sheet .sfs { padding-top:7px !important; }
    ${N} .sfs__stats { gap:4px 18px !important; margin-block:6px !important; }
    ${N} .sfs__line { font-size:15px !important; }
    ${N} .orr-ng-caption > .sf-slot-card-title { font-size:64px !important; }
    ${N} .orr-ng-caption > .k-sentence { margin-top:6px !important; font-size:15px !important; }
    ${N} > .k-stage > .k-stage__poster { height:25% !important; top:40% !important; }
    ${N} .sf-ng-route .sf-ng-route__step .k-row__name { font-size:14px !important; }
  }

  /* ── SHIP LOST: the wreck on the winch ── */
  ${G} { padding:clamp(30px, 5.4vh, 72px) var(--gut) clamp(16px, 2.6vh, 34px) !important; display:grid !important; grid-template-columns:minmax(0, 1fr) !important; align-content:stretch !important; row-gap:0 !important;
    grid-template-rows:auto auto auto minmax(0, 1fr) auto auto !important; grid-template-areas:"title" "stage" "foot" "." "recap" "tape" !important; }
  ${G} > .k-title { grid-area:title !important; position:relative !important; inset:auto !important; width:auto !important; max-width:min(48vw, 940px) !important; padding:0 !important; margin:0 !important; border:0 !important; }
  ${G} > .k-title > .k-caps { ${STENCIL} font-size:clamp(17px, 1.5vw, 26px) !important; line-height:1 !important; color:#ff5a43 !important; gap:12px !important; }
  ${G} > .k-title > .k-caps::before { background:#ff5a43 !important; height:4px !important; box-shadow:none !important; }
  ${G} #sf-gameover-title { ${STENCIL} font-size:clamp(42px, 4.25vw, 84px) !important; line-height:.86 !important; color:#f6f1e4 !important; margin:clamp(8px, 1.5vh, 18px) 0 clamp(10px, 1.7vh, 20px) !important; max-width:none !important; text-wrap:balance !important; text-shadow:0 3px 34px rgb(4 6 9 / .8) !important; }
  ${G} #sf-gameover-title .sf-entity-link { font:inherit !important; color:inherit !important; text-transform:inherit !important; }
  ${G} > .k-title > .k-sentence { font-size:clamp(15px, 1.15vw, 19px) !important; line-height:1.45 !important; max-width:56ch !important; color:rgb(243 234 214 / .88) !important; }
  ${G} > .k-stage { grid-area:stage !important; position:relative !important; inset:auto !important; width:fit-content !important; max-width:min(60vw, 1100px) !important; min-height:0 !important; height:auto !important; padding:0 !important; margin:clamp(12px, 2.2vh, 26px) 0 0 !important; gap:clamp(8px, 1.3vh, 14px) !important; background:none !important; border:0 !important; }
  ${G} .sf-go-recovery { font:700 clamp(17px,1.45vw,26px)/1.4 var(--dp-face-read) !important; color:#f6f1e4 !important; }
  ${G} > .k-stage > .k-sentence:not(.sf-go-recovery) { font-size:15px !important; color:rgb(243 234 214 / .76) !important; }
  ${G} > .sf-go-foot { grid-area:foot !important; position:relative !important; inset:auto !important; padding:0 !important; margin:clamp(12px, 2.2vh, 26px) 0 0 !important; height:auto !important; }
  ${G} .sf-go-foot .k-words { gap:12px !important; align-items:stretch !important; flex-wrap:nowrap !important; width:auto !important; }
  ${G} .sf-go-foot .k-words > li { display:flex !important; flex:none !important; width:auto !important; }
  ${G} .sf-go-foot .sf-go-retry { height:clamp(54px, 7.2vh, 84px) !important; padding:0 clamp(16px, 1.5vw, 30px) !important; font-size:clamp(17px, 1.5vw, 30px) !important; }
  ${G} .sf-go-foot .sf-go-verb { height:auto !important; width:auto !important; min-width:max-content !important; white-space:nowrap !important; }
  ${G} .sf-go-foot .sf-go-verb:not(.sf-go-retry) { padding:0 clamp(14px, 1.4vw, 26px) !important; }

  /* the career, one line of figures along the deck */
  ${G} > .sf-go-recap { grid-area:recap !important; position:relative !important; inset:auto !important; width:auto !important; height:auto !important; margin:0 !important; padding:clamp(10px, 1.6vh, 18px) 0 clamp(6px, 1vh, 12px) !important; background:rgb(8 10 13 / .82) !important; border:0 !important; box-shadow:0 0 0 100vw rgb(8 10 13 / .82) !important; clip-path:inset(0 -100vw) !important; }
  ${G} .sf-go-recap__title { position:static !important; width:auto !important; justify-content:flex-start !important; margin:0 0 8px !important; ${STENCIL} font-size:16px !important; color:#f7b83d !important; }
  ${G} .sf-go-recap__title::before, ${G} .sf-go-recap__title::after { display:none !important; }
  ${G} .sf-go-ring { display:contents !important; }
  ${G} .sf-go-ring > :is(.sf-go-ring__hull, .sf-go-ring__svg) { display:none !important; }
  ${G} .sf-go-recap__rows { position:static !important; display:flex !important; justify-content:space-between !important; align-items:flex-end !important; gap:clamp(14px, 1.8vw, 40px) !important; width:auto !important; height:auto !important; margin:0 !important; transform:none !important; }
  ${G} .sf-go-recap__rows > .sf-go-st { position:relative !important; inset:auto !important; transform:none !important; translate:none !important; display:flex !important; flex-direction:column !important; justify-content:flex-end !important; align-items:flex-start !important; gap:3px !important; width:auto !important; min-width:0 !important; height:auto !important; min-height:0 !important; max-width:none !important; padding:0 !important; margin:0 !important; text-align:left !important; }
  ${G} .sf-go-st--hub { order:-2 !important; }
  ${G} .sf-go-st--lost { order:-1 !important; }
  ${G} .sf-go-st > .sf-go-recap__k { position:static !important; font-size:15px !important; white-space:nowrap !important; color:rgb(243 234 214 / .78) !important; transform:none !important; }
  ${G} .sf-go-st > .sf-go-recap__v, ${G} .sf-go-st > .sf-go-recap__v * { ${STENCIL} color:#f6f1e4 !important; }
  ${G} .sf-go-st > .sf-go-recap__v { position:static !important; font-size:clamp(22px, 2vw, 38px) !important; line-height:1 !important; align-items:baseline !important; white-space:nowrap !important; transform:none !important; }
  ${G} .sf-go-st .sf-go-n.orr-counter { font-size:inherit !important; height:1em !important; line-height:1 !important; }
  ${G} .sf-go-st .orr-counter__digit { width:.74em !important; text-align:center !important; }
  ${G} .sf-go-st .sf-go-u { font-size:.6em !important; margin:0 0 0 .3em !important; position:static !important; align-self:baseline !important; line-height:1 !important; transform:none !important; }
  ${G} .sf-go-st--lost > .sf-go-recap__v, ${G} .sf-go-st--lost > .sf-go-recap__v * { color:#ff5a43 !important; }
  ${G} .sf-go-hubscrub { position:absolute !important; inset:auto auto clamp(6px, 1vh, 12px) 0 !important; z-index:2 !important; align-items:flex-start !important; flex-direction:column-reverse !important; gap:3px !important; background:rgb(8 10 13) !important; padding-right:18px !important; transform:none !important; }
  ${G} .sf-go-hubscrub__t { ${STENCIL} font-size:clamp(22px, 2vw, 38px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${G} .sf-go-hubscrub__w { font-size:15px !important; }
  ${G} > .sf-go-tape { grid-area:tape !important; position:relative !important; inset:auto !important; width:auto !important; margin:0 0 calc(clamp(16px, 2.6vh, 34px) * -1) !important; background:rgb(8 10 13 / .82) !important; box-shadow:0 0 0 100vw rgb(8 10 13 / .82) !important; clip-path:inset(0 -100vw) !important; }

  /* ── THE SAVES: a garage bay for each one ── */
  ${L} { --iw:max(100vw, 177.7vh); padding:clamp(20px, 3.4vh, 56px) var(--gut) clamp(14px, 2.4vh, 32px) !important; display:grid !important; column-gap:0 !important; row-gap:clamp(6px, 1.2vh, 18px) !important;
    grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:auto minmax(0, 1fr) auto auto !important; grid-template-areas:"title" "ledger" "film" "foot" !important; }
  ${L} > .sf-place > .sf-place__fit { translate:0 -4.4% !important; }
  ${L} > .k-title { grid-area:title !important; position:relative !important; width:auto !important; padding:0 !important; margin:0 !important; border:0 !important; display:flex !important; align-items:flex-end !important; gap:clamp(18px, 2vw, 40px) !important; }
  ${L} > .k-title > h1 { ${STENCIL} font-size:clamp(56px, min(7vw, 10.6vh), 140px) !important; line-height:.82 !important; color:#f6f1e4 !important; margin:0 !important; text-shadow:0 3px 34px rgb(4 6 9 / .8) !important; }
  ${L} > .k-title > p { font-size:clamp(16px, 1.2vw, 20px) !important; color:#f7b83d !important; margin:0 0 .3em !important; }

  ${L} > .sf-save-ledger { grid-area:ledger !important; position:relative !important; inset:auto !important; align-self:center !important; width:min(54vw, 960px) !important; max-width:none !important; height:auto !important; max-height:100% !important; box-sizing:border-box !important; margin:0 !important; padding:clamp(12px, 2vh, 28px) clamp(18px, 1.8vw, 32px) !important; overflow:hidden auto !important; ${PLATE} }
  ${L} > .sf-save-ledger::before, ${L} > .sf-save-ledger::after { display:none !important; }
  ${L} > .sf-save-ledger > div { width:100% !important; max-height:none !important; display:grid !important; grid-template-columns:minmax(0, 1fr) minmax(0, 1.02fr) !important; grid-auto-rows:max-content !important; gap:clamp(4px, .75vh, 12px) clamp(20px, 2.2vw, 42px) !important; align-content:start !important; }
  ${L} .sf-save-ledger > div > * { grid-column:1 !important; margin:0 !important; max-width:none !important; }
  ${L} .sf-save-ledger > div > .sf-save-portrait { grid-column:2 !important; grid-row:1 / span 6 !important; display:flex !important; }
  ${L} .sf-save-ledger > div > .sf-save-actions { grid-column:1 / -1 !important; margin-top:clamp(4px, .9vh, 12px) !important; }
  /* A long hull history can scroll behind the keys. Leave room for the
     selected bay to lift without cutting across Load or the name field. */
  ${L} > .sf-save-ledger { scroll-padding-block-end:80px; }
  ${L} .sf-save-actions { position:sticky; bottom:0; z-index:2; background:#080a0d; box-shadow:0 -5px 0 #080a0d; }
  ${L} .sf-slot-context { font-size:15px !important; color:rgb(243 234 214 / .8) !important; }
  ${L} .sf-save-ledger .sf-slot-card-title { ${STENCIL} font-size:clamp(28px, min(3.2vw, 5vh), 58px) !important; line-height:.92 !important; color:#f6f1e4 !important; padding:0 !important; }
  ${L} .sf-slot-detail { font-size:16px !important; color:#f7b83d !important; }
  ${L} .sf-ledger-facts { grid-template-columns:max-content max-content minmax(0, 1fr) !important; column-gap:clamp(14px, 1.4vw, 28px) !important; grid-auto-rows:max-content !important; height:auto !important; max-height:none !important; min-height:max-content !important; row-gap:6px !important; align-content:start !important; }
  ${L} .sf-ledger-fact { height:auto !important; min-height:0 !important; overflow:visible !important; }
  ${L} .sf-ledger-facts :is(dt) { font-size:14px !important; color:rgb(243 234 214 / .74) !important; }
  ${L} .sf-ledger-facts .sf-ledger-fact:not(.sf-ledger-fact--figure) dd { font-size:15px !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${L} .sf-ledger-fact--figure dd, ${L} .sf-ledger-fact--figure dd * { ${STENCIL} color:#f7b83d !important; }
  ${L} .sf-ledger-fact--figure dd { font-size:clamp(25px, min(2.5vw, 4vh), 42px) !important; line-height:1 !important; height:auto !important; margin:0 !important; align-items:baseline !important; overflow:visible !important; }
  ${L} .sf-ledger-fact--figure dd > :last-child:not(:first-child) { font-size:.5em !important; margin-left:.3em !important; align-self:baseline !important; }
  ${L} .sf-ledger-fact--figure dd .orr-counter__digit { width:.74em !important; text-align:center !important; }
  ${L} .sf-slot-label { display:grid !important; grid-template-columns:auto minmax(0, 1fr) !important; align-items:center !important; gap:14px !important; }
  ${L} .sf-slot-label .k-caps { ${STENCIL} font-size:14px !important; color:rgb(243 234 214 / .74) !important; }
  ${L} .sf-slot-label .k-input { font-size:16px !important; }
  ${L} .sf-save-portrait { flex-direction:column !important; row-gap:0 !important; }
  ${L} .sf-save-portrait > .sf-ledger-line:not([hidden]) { display:grid !important; grid-template-columns:clamp(82px, 7vw, 120px) minmax(0, 1fr) !important; gap:10px !important; padding:clamp(1px, .42vh, 6px) 0 !important; }
  ${L} .sf-save-portrait .sf-ledger-k { padding:0 !important; }
  ${L} .sf-ledger-head { ${STENCIL} font-size:16px !important; color:#f7b83d !important; }
  ${L} .sf-ledger-line :is(.sf-ledger-k, p, p *) { font-size:clamp(14px, 1.7vh, 18px) !important; line-height:1.28 !important; }
  ${L} .sf-save-actions .k-words { gap:12px !important; align-items:stretch !important; flex-wrap:nowrap !important; }
  ${L} .sf-save-actions .k-words > li { display:flex !important; margin:0 !important; }
  ${L} .sf-save-actions .k-words > li:first-child { flex:1 1 auto !important; }
  ${L} .sf-save-actions .k-word { width:100% !important; height:clamp(46px, 6.2vh, 66px) !important; }
  ${L} .sf-save-actions .k-word.k-word--primary { font-size:clamp(22px, 2vw, 36px) !important; }

  /* the chosen ship stands on the plinth, wherever the picture puts it */
  ${L} > .sf-save-stage { position:absolute !important; inset:auto !important; width:calc(var(--iw) * .4) !important; height:calc(var(--iw) * .255) !important;
    left:calc((100vw - var(--iw)) * .6 + var(--iw) * .74 - var(--iw) * .2) !important; top:calc((100vh - var(--iw) / 1.777) * .4 + var(--iw) * .118) !important; margin:0 !important; background:none !important; }
  ${L} > .sf-save-stage::before, ${L} > .sf-save-stage::after { display:none !important; }
  ${L} > .sf-save-stage > :is(.k-stage__poster, .k-world--stage) { top:0 !important; height:100% !important; }

  ${L} > .k-hang.orr-film { grid-area:film !important; position:relative !important; width:auto !important; max-width:none !important; margin:0 calc(var(--gut) * -.72) !important; height:auto !important; min-height:0 !important; }
  ${L} :is(.orr-film__rail, .orr-film__spot, .sf-slot-berth) { display:none !important; }
  /* Keep the frame inside its keyboard perimeter. Selection is the amber bay lip. */
  ${L} .orr-film__list > .sf-slot[aria-selected="true"] .sf-slot-frame {
    transform:translateY(-2px) !important; width:calc(100% - 10px) !important; }
  ${L} .sf-slot .sf-slot-frame::before, ${L} .sf-slot .sf-slot-frame::after { display:none !important; }
  ${L} .orr-film__list { position:relative !important; inset:auto !important; height:auto !important; max-height:none !important; overflow:visible !important; display:flex !important; align-items:flex-start !important; padding:0 2% !important; }
  ${L} .orr-film__list > .k-row.sf-slot { position:relative !important; left:0 !important; top:0 !important; width:auto !important; flex:1 1 0 !important; min-width:0 !important; margin:0 clamp(5px, .5vw, 12px) !important; cursor:pointer !important; background:none !important; }
  ${L} .sf-slot .sf-slot-frame { max-width:25vh; }
  ${L} .orr-film__list > .k-row.sf-slot .sf-slot-frame { margin:0 auto clamp(8px, 1.2vh, 16px) !important; }
  ${L} .orr-film__list:has(> :nth-child(9)) .sf-slot-sub { display:none !important; }
  ${L} .sf-slot .sf-slot-frame { width:100% !important; height:auto !important; aspect-ratio:16 / 9 !important; display:block !important; background:url("assets/ui/generated/places/save-bay-open.webp") center / 100% 100% no-repeat !important; border:0 !important; border-radius:0 !important; box-shadow:0 12px 26px rgb(0 0 0 / .55) !important; filter:saturate(.45) brightness(.62) !important; }
  ${L} .sf-slot.empty .sf-slot-frame { background-image:url("assets/ui/generated/places/save-bay-shut.webp") !important; filter:brightness(.66) !important; }
  ${L} .sf-slot:is(:hover, :focus-within) .sf-slot-frame { filter:saturate(.9) brightness(.95) !important; }
  ${L} .sf-slot:is(.is-selected, .is-active, [aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], [aria-current="true"]) .sf-slot-frame { filter:none !important; box-shadow:inset 0 -3px #f7b83d, 0 0 0 2px #f7b83d, 0 14px 34px rgb(0 0 0 / .6) !important; }
  ${L} .sf-slot .sf-slot-thumb { position:absolute !important; left:14% !important; top:20% !important; width:72% !important; height:62% !important; object-fit:contain !important; }
  ${L} .sf-slot :is(.sf-slot-name) { font-size:16px !important; line-height:1.2 !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${L} .sf-slot.empty .sf-slot-name { color:rgb(243 234 214 / .76) !important; }
  ${L} .sf-slot .sf-slot-sub { font-size:14px !important; line-height:1.3 !important; color:rgb(243 234 214 / .76) !important; }
  ${L} .sf-slot > .k-row__num { ${STENCIL} font-size:16px !important; color:#f7b83d !important; }

  :is(${L} > .k-foot .k-word:not(.sf-back), ${G} .sf-go-foot .sf-go-verb)::before { display:none !important; }
  ${L} > .k-foot { grid-area:foot !important; position:relative !important; padding:0 !important; margin:0 !important; border:0 !important; background:none !important; gap:12px !important; }

  @media (max-height:800px) { ${L} .orr-film__list .sf-slot-badge { display:none !important; } ${L} .orr-film__list > .k-row.sf-slot { margin:0 clamp(9px, .9vw, 16px) !important; }
    ${L} .sf-ledger-facts .sf-ledger-fact:not(.sf-ledger-fact--figure) dd { font-size:14px !important; } ${L} .sf-slot-detail { font-size:15px !important; } ${L} .sf-save-actions .k-word { height:42px !important; } ${L} > .sf-save-ledger { padding-block:11px !important; } }
  @media (max-height:700px) {
    ${L} { padding-block:14px 10px !important; row-gap:6px !important; }
    ${L} > .k-title > h1 { font-size:56px !important; }
    ${L} > .sf-save-ledger { padding-block:8px !important; }
    ${L} > .sf-save-ledger > div { row-gap:3px !important; }
    ${L} .sf-slot-context { font-size:14px !important; letter-spacing:0 !important; }
    ${L} .sf-slot .sf-slot-frame { max-width:21vh; }
  }

  ${Z} .dp-frame__head { padding:0 !important; margin:0 !important; border:0 !important; background:none !important; }
  ${Z} .dp-title__name { ${STENCIL} font-size:min(8vw,13vh) !important; line-height:.9 !important; color:#f6f1e4 !important; }
  ${Z} .dp-frame__body { padding:0 !important; }
  ${Z} .dp-frame__col.dp-frame__scroll { padding:0 !important; }
  ${Z} .sf-pause-words > li .dp-lit__item { ${STENCIL} font-size:var(--pause-word) !important; line-height:1 !important; letter-spacing:.005em !important; white-space:nowrap !important; padding:0 30px 0 calc(16px + 14px * var(--paint, 0)) !important; }
  ${Z} .sf-pause-words > li .dp-lit__item:not([aria-disabled="true"]) { color:color-mix(in srgb, var(--rest, #f3ead6), #110f0a calc(100% * var(--paint, 0))) !important; text-shadow:none !important; }
  ${Z} .sf-pause-words > li .dp-lit__item[data-hint]::after, ${Z} .sf-pause-words > li .dp-kbd { min-width:32px !important; min-height:28px !important; padding:0 8px !important; font:700 15px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; }
  ${Z} .sf-pause-brief > .dp-etch { ${STENCIL} font-size:16px !important; color:#f7b83d !important; }
  ${Z} .sf-journal-strip__now { ${STENCIL} font-size:clamp(24px, 2.2vw, 42px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${Z} .sf-journal-strip__next { font-size:17px !important; color:#f7b83d !important; }
  ${Z} .sf-pause-brief .dp-copy { font-size:16px !important; color:rgb(243 234 214 / .84) !important; }
  ${Z} .sf-held-ranks { gap:10px 28px !important; margin-top:6px !important; }
  ${Z} .sf-held-ranks__name { font-size:16px !important; font-weight:700 !important; color:#f3ead6 !important; }
  ${Z} .sf-held-ranks__rank { ${STENCIL} font-size:20px !important; color:#f7b83d !important; }
  ${Z} .sf-pause-foot .dp-etch { font-size:15px !important; }
  ${KEY(`${N} .sf-ng-launch`)}
  ${KEY(`${G} .sf-go-retry`)}
  ${QUIET(`${G} .sf-go-verb`)}
  ${QUIET(`${N} .sf-ng-options__sum`)}
  ${KEY(`${L} .sf-save-actions .k-word.k-word--primary`)}
  ${QUIET(`${L} .sf-save-actions .k-word:not(.k-word--primary)`)}
}
}
${WIDE} {
  html:not(.sf-reduce-motion) ${Z} .sf-pause-words > li .dp-lit__item { transition:padding-left 160ms cubic-bezier(.2, 1.2, .4, 1), color 90ms ease-out; }
  html:not(.sf-reduce-motion) .sf-screen--arriving:is(${N}, ${G}) :is(.orr-ng-title, #sf-gameover-title),
  html:not(.sf-reduce-motion) .sf-screen--arriving${Z} .dp-title__name { animation:sf-front-word 380ms cubic-bezier(.2, 1.2, .4, 1) 60ms backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${N} .orr-ng-caption > .sf-slot-card-title { animation:sf-front-word 420ms cubic-bezier(.2, 1.2, .4, 1) 160ms backwards; }
}
@keyframes sf-front-word { from { translate:-46px 0; opacity:0; } to { translate:0 0; } }
`;

export function injectFrontDoorLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-front-door-style', () => fitUnits(buildStyles()) + roomScale(L)); }
