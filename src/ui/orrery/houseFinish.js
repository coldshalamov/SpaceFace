// The house finish: one print shop for every screen.
//
// Title, Pause, Settings and Run Over share a voice: stencil type, flat paint, hazard hatch, square
// plate. The other screens drew the same controls as rounded grey cards with a glossy gold button.
// This sheet gives all of them the first voice, and owns how a screen arrives and how a key answers.
//
//   paint    redefines the shared finish tokens (--dp-fin-*, --sf-face*) inside #screens only, so every
//            key and plate that already reads them changes at once and the flight HUD keeps its own.
//   voice    sits in `@layer components`. ui.css declares that layer ahead of `screens` and `sf-finish`,
//            and between !important rules the EARLIEST layer wins, so nothing here needs specificity.
//   motion   is unlayered and never !important. It moves things with `translate` and `opacity`, never
//            `transform`: screens pin transform, and the yard, the constellation and the hold ring
//            measure their boxes on arrival. Blocks only fade; only leaves travel.
//
// Reduced motion follows html.sf-reduce-motion, the game's own setting (see tokens.js).

const PAINT = '#f7b83d';
const PAINT_HOT = '#ffcf5c';
const INK = '#110f0a';
const BONE = '236 230 216';

/* Keys that commit. Each screen named its own; the finish names them once. */
const KEY = ':is(button, summary, a, [role="button"], .k-word)';
const LIT = ':is(.orr-lampkey, .sf-play__go, .sf-runover__again, .orr-armory-purchase, .manifest-primary, .sx-cc-svc__primary, .k-word--primary)';
/* Leaves that may travel on arrival: text rows and keys, never a measured stage. */
const ROWS = ':is(.k-rows > .k-row, .orr-statistics__group > *, .sf-statistics__group > *, .cx-index > *, .sfs__stats > .sfs__stat, .pause-verbs > li, .k-words > li)';

const lampFace = (paint) => `linear-gradient(90deg, transparent var(--sf-hatch), ${paint} var(--sf-hatch)),`
  + ` repeating-linear-gradient(120deg, ${INK} 0 4px, ${paint} 4px 9px)`;
const keyFace = (alpha) => `linear-gradient(90deg, ${PAINT} var(--sf-bar), rgb(${BONE} / ${alpha}) var(--sf-bar))`;

const rowDelays = Array.from({ length: 12 }, (_, i) =>
  `.sf-screen--arriving ${ROWS}:nth-child(${i + 2}) { animation-delay:${120 + (i + 1) * 26}ms; }`).join('\n');

export const HOUSE_FINISH_CSS = `
@property --sf-hatch { syntax:"<length>"; inherits:true; initial-value:8px; }
@property --sf-bar { syntax:"<length>"; inherits:true; initial-value:0px; }

/* ── paint ── */
#screens, #screens ${KEY} {
  --dp-fin-lamp-face:${lampFace(PAINT)};
  --dp-fin-lamp-face-hot:${lampFace(PAINT_HOT)};
  --dp-fin-lamp:0 10px 22px -14px rgb(247 184 61 / .7);
  --dp-fin-lamp-hot:0 12px 28px -12px rgb(255 207 92 / .85);
  --dp-fin-lamp-down:inset 0 2px 0 rgb(17 15 10 / .28);
  --dp-fin-lamp-ink:${INK};
  --dp-fin-key-face:${keyFace('.05')};
  --dp-fin-key-face-hot:${keyFace('.12')};
  --dp-fin-key:inset 0 0 0 1px rgb(${BONE} / .2);
  --dp-fin-key-hot:inset 0 0 0 1px rgb(${BONE} / .5);
  --dp-fin-key-down:inset 0 2px 0 rgb(0 0 0 / .45), inset 0 0 0 1px rgb(${BONE} / .34);
}
#screens { --dp-fin-lit:linear-gradient(transparent 0 0); --dp-fin-sheen:linear-gradient(transparent 0 0); }
#screens :is(button, .k-word) { --dp-fin-lit:repeating-linear-gradient(120deg, ${INK} 0 4px, transparent 4px 9px) left / var(--sf-hatch) 100% no-repeat; }
#screens :is(.pc__card, .pc__card *, .sfs__pip, .sf-held-ranks__pip) { --dp-fin-lit:linear-gradient(transparent 0 0); }
#screens {
  --sf-face:linear-gradient(rgb(13 16 19 / .93) 0 0);
  --sf-face-raised:linear-gradient(rgb(20 24 28 / .95) 0 0);
  --sf-face-float:linear-gradient(rgb(16 19 23 / .98) 0 0);
  --sf-edge:inset 0 0 0 1px rgb(${BONE} / .1);
  --sf-edge-raised:inset 0 0 0 1px rgb(${BONE} / .16);
  --sf-edge-float:inset 0 0 0 1px rgb(${BONE} / .2);
}

@layer components {
  /* ── voice ── the screen's name is cut from one stencil. A sentence-long title (the range's rule)
     keeps the display face: a stencil is for a word, not a line of prose. */
  #screens > .k-screen:not(.of-title) .k-title > h1:is(.k-t-title, .k-t-name, .manifest-title):not(.sf-range__rule),
  #screens .sf-sandbox-name,
  #screens .sx-cc__name,
  #screens .sxb-berth__name,
  #screens .sx-dh__door,
  #screens .sx-sw__name,
  #screens .sf-play__title,
  #screens .manifest-title,
  .pc__title {
    font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", sans-serif) !important;
    font-weight:800 !important; font-variation-settings:normal !important; text-transform:uppercase !important;
    letter-spacing:.01em !important; line-height:1 !important; text-shadow:none !important; }

  /* a linked name inside a title is still the title */
  #screens :is(.k-title h1, .sx-cc__name, .sx-dh__door, .sx-sw__name) .sf-entity-link { text-transform:inherit !important; }

  /* ── keys ── a quiet key answers with a bar of paint along its leading edge; a lit key's hatch
     widens. Both are one registered length, so the browser interpolates the paint itself. */
  #screens ${KEY}:not(:disabled, [aria-disabled="true"]):is(:hover, :focus-visible) { --sf-bar:3px; --sf-hatch:15px; }
  #screens :is(${LIT}, .sf-key, .sf-back, .sf-bench__act, .sf-bench__sell, .sf-play__quiet, .sf-play-pick__step,
      .sf-save-verb, .sf-mlog-btn-map, .sf-mlog-btn-track, .cx-reader__turn-key, .gm-hint-btn, .gm-close, .gm-ins-btn,
      .sf-ng-options > summary, .orr-ng-key--small, .orr-ng-key--legend, .pc__key2) {
    border-radius:2px !important;
    transition:--sf-bar 160ms var(--dp-ease-out, ease-out), --sf-hatch 220ms var(--dp-ease-out, ease-out),
      translate 120ms var(--dp-ease-out, ease-out), color 100ms linear, background-color 100ms linear,
      border-color 100ms linear !important; }
  #screens :is(${LIT}):not(:disabled, [aria-disabled="true"]):active { translate:0 2px !important; }
  /* the one key a screen wants pressed is lettered like the screen's name */
  #screens :is(.orr-lampkey, .sf-play__go-word, .orr-prep-continue, .k-foot .orr-key--hazard, .orr-armory-purchase) {
    font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", sans-serif) !important; font-weight:800 !important;
    font-variation-settings:normal !important; text-transform:uppercase !important; letter-spacing:.02em !important; }
  /* the word clears its own hatch, wide or narrow */
  #screens .orr-lampkey { padding-inline-start:26px !important; }
  #screens .orr-lampkey::before { border-radius:2px !important; }
  #screens .orr-lampkey:focus-visible { border-radius:2px !important; }
  #screens .orr-lampkey { transition:--sf-hatch 220ms var(--dp-ease-out, ease-out), translate 120ms var(--dp-ease-out, ease-out) !important; }

  /* Riveted plates need square keys in this layer, including the focused lamp and its hatch. */
  #screens :is(.sf-crucible-results, .sx-ind) :is(.sf-runover__again, .k-word--primary, .orr-lampkey),
  #screens :is(.sf-crucible-results, .sx-ind) .orr-lampkey::before { border-radius:0 !important; }

  /* ── the market brief ── its two figures stand side by side: stacked, the card outgrew its row and
     pushed the price reading above it under the trade panel */
  @media (min-width:1101px) {
    #screens .orr-market .sx-mkt-brief__grid { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important; gap:8px !important; }
    #screens .orr-market .sx-mkt-brief__cell { width:auto !important; min-width:0 !important; }
  }

  /* the Settings Back key's cap: it was squeezed to the row and its letters ran out of the frame */
  #screens > .k-screen.of-settings > .k-foot .sf-back::after {
    box-sizing:border-box !important; flex:none !important; height:24px !important; padding:0 7px !important; font-size:14px !important; line-height:22px !important; }

  /* the trade key and the price brief are one bench: both start on the same line */
  @media (min-width:1101px) { #screens .orr-market .sx-mkt__decision { align-self:start !important; padding-top:11px !important; }
    #screens .orr-market .sx-mkt__decision > .sx-mkt-brief { margin-top:0 !important; } }

  /* ── bar talk ── each rumour is a ruled row: the line of talk, and its chart key in one column */
  #screens .sx-bar-offer > ul { list-style:none !important; margin:8px 0 0 !important; padding:0 !important; }
  #screens .sx-bar-offer > ul > li {
    display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; align-items:center !important; gap:0 16px !important;
    margin:0 !important; padding:10px 0 !important; border-top:1px solid rgb(${BONE} / .12) !important; max-width:none !important; }
  #screens .sx-bar-offer__chart { margin:0 !important; }

  /* ── the empty ledger ── its board and its first line share one left edge and one ruled plate */
  #screens .st-ledger-board-head { background:none !important; border:0 !important; box-shadow:none !important; padding:0 !important; }
  #screens .st-ledger-empty:not([hidden]) {
    display:block !important; width:auto !important; max-width:none !important; padding:18px 0 !important; margin:0 !important;
    border:0 !important; background:none !important; box-shadow:none !important; }

  html.sf-reduce-motion #screens ${KEY} { transition:none !important; translate:none !important; }
}

/* ── motion ── the arrival. The name wipes in as if sprayed through its stencil, the blocks come up
   behind it, and the rows land one after another. All of it is over inside half a second. */
@keyframes sf-house-spray {
  from { clip-path:inset(-12% 100% -12% -2%); translate:-14px 0; }
  to { clip-path:inset(-12% -4% -12% -2%); translate:0 0; }
}
@keyframes sf-house-fade { from { opacity:0; } }
@keyframes sf-house-row { from { opacity:0; translate:-10px 0; } }
@keyframes sf-house-foot { from { opacity:0; translate:0 10px; } }
html:not(.sf-reduce-motion) #screens > .k-screen.sf-screen--arriving:not(.of-title) {
  & > .k-title > h1 { animation:sf-house-spray 380ms var(--dp-ease-out, ease-out) backwards; }
  & > .k-title > :not(h1) { animation:sf-house-fade 320ms ease-out 140ms backwards; }
  & > :not(.k-title, .k-foot, .k-world, .k-stage, canvas) { animation:sf-house-fade 300ms ease-out 90ms backwards; }
  & > .k-foot { animation:sf-house-foot 320ms var(--dp-ease-out, ease-out) 180ms backwards; }
}
html:not(.sf-reduce-motion) #screens .sf-screen--arriving ${ROWS} { animation:sf-house-row 300ms var(--dp-ease-out, ease-out) 120ms backwards; }
${rowDelays}

/* cards that lean toward the pointer (src/ui/uiFeel.js writes the two angles) */
.pc__hand { perspective:1100px; }
[data-sf-lean] { transition:rotate 160ms ease-out, translate 160ms ease-out; }
[data-sf-lean="on"] { rotate:var(--sf-lean-x, 0) var(--sf-lean-y, 0) 0 var(--sf-lean, 0deg); }

/* a press throws a few flecks of paint off the key */
.sf-fleck { position:fixed; left:0; top:0; z-index:1200; width:5px; height:5px; background:${PAINT}; pointer-events:none; }
.sf-fleck:nth-child(3n) { width:8px; height:2px; }
@media (forced-colors:active) { .sf-fleck { display:none; } }
`;
