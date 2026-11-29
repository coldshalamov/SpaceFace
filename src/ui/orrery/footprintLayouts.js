// src/ui/orrery/footprintLayouts.js — ORRERY composition for THE FOOTPRINT (F3; design/frontend/ORRERY.md §6
// Meta). It places the screen's own nodes and pins nothing inline: the Heat Dial (footprintDial.js) on the
// left, filling the stage's height; beside it the reading of the traced source — what it is, its chain
// unfolded as a beam of its receipts (act, incident, standing, consequence); beside the dial a reading
// column holds that scroll (the beam), then the verbs that answer it (the one Lamp Key and words, each with
// what it costs), then the record — verbs sit outside the scroll so its foot-fold cannot cover them. The
// reading column wears a promise-scale hairline card (ui-polish-395): 1px bone ~18% / radius 10 / faint
// fill — was an unbound Newgrounds plate over the soft pool. The beam stays a band of light with a core;
// the verbs stay words. Overrides the kit's footprint board (styles/ui.css fp-*) and the Deckplate
// printed keys from here, scoped to the screen.
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-footprint';
const BONE = '236 230 216';
const INK = 'rgb(248 244 234)';
const S = 'html body #screens .k-screen.fp-orrery.fp-orrery.fp-orrery[data-screen="footprint"]';
// the flat system's weight (the block at the end of the sheet): one class more than every rule above it
const SF = 'html body #screens .k-screen.fp-orrery.fp-orrery.fp-orrery.fp-orrery[data-screen="footprint"]';
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important; font-style:normal !important;';
const BODY = 'font-family:var(--dp-face-body, "Instrument Sans"), system-ui, sans-serif !important; font-variation-settings:normal !important; text-transform:none !important; letter-spacing:0 !important;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important; border-radius:0 !important;';
const DISPLAY = 'font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125% !important; font-variation-settings:"wdth" 125, "wght" 800 !important; font-weight:800 !important;';

const CSS = `
/* the screen: the title band over one stage row (the dial and its reading) */
${S} { --fp-s:max(1, var(--k-s, 1)); grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:auto minmax(0, 1fr) !important; grid-template-areas:"title" "stage" !important;
  row-gap:clamp(14px, 2.6vh, 36px) !important; padding-bottom:calc(var(--k-margin) * .55) !important; padding-top:calc(var(--k-margin) * .7) !important; }
${S}::before { background:rgb(5 7 10 / .42) !important; }
${S} > .k-title { grid-area:title; display:flex !important; align-items:baseline; flex-wrap:wrap; column-gap:28px; row-gap:6px; padding-right:0 !important; margin:0 !important; }
${S} > .k-title > .fp-display { ${DISPLAY} margin:0 !important; font-size:clamp(40px, 3.9vw, 84px) !important; line-height:.9 !important; letter-spacing:.01em !important;
  text-transform:uppercase !important; color:${INK} !important; text-shadow:0 2px 18px rgb(0 0 0 / .55) !important; }
${S} > .k-title > .fp-line { ${BODY} margin:0 !important; font-size:clamp(13px, .82vw, 16px) !important; line-height:1.4 !important; color:rgb(${BONE} / .8) !important; max-width:none !important;
  text-shadow:0 1px 10px rgb(0 0 0 / .7); }
${S} > .k-corner, ${S} > .k-hang { display:none !important; }

/* the stage: the dial (a square, as tall as the row) and the reading column */
${S} > .k-stage.fp-stage { grid-area:stage; display:grid !important; grid-template-columns:var(--fp-dial-w, 52%) minmax(0, 1fr) !important; grid-template-rows:minmax(0, 1fr) !important;
  column-gap:clamp(20px, 2.6vw, 60px) !important; row-gap:0 !important; min-height:0 !important; position:relative; }
${S} .fp-dialhost { grid-column:1; grid-row:1; position:relative; min-width:0; min-height:0; }
/* the dial's neighbour: scrolling reading, then the verbs, then the record — verbs stay clear of the fold */
/* ui-polish-395: .fp-reading wears the promise-scale hairline card; densify 8→6.
   Was unbound Newgrounds plate over the soft pool (no border / no radius / no fill). The first
   alphas (.18/.025) vanished against the lit backdrop — the Records Wall finding — so the face
   sits on the house E0 tokens (bench 2026-11-15). */
${S} .fp-reading { grid-column:2; grid-row:1; position:relative; min-width:0; min-height:0; max-width:calc(680px * var(--fp-s, 1)); display:flex; flex-direction:column; gap:clamp(12px, 2.1vh, 26px); max-height:100%;
  box-sizing:border-box; padding:16px 18px 14px; border:1px solid rgb(${BONE} / .3); border-radius:10px; background:var(--sf-face, rgb(8 11 16 / .8));
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5)); }
@media (max-height:820px) { ${S} .fp-reading { border-radius:8px; } }
@media (max-height:460px) { ${S} .fp-reading { border-radius:8px; } }
@media (max-height:400px) { ${S} .fp-reading { border-radius:6px; } }
@media (max-width:760px) { ${S} .fp-reading { border-radius:8px; } }
${S} .fp-read { position:relative; flex:1 1 auto; min-width:0; min-height:0; display:flex; flex-direction:column; gap:clamp(12px, 2.1vh, 26px);
  overflow:hidden auto; scrollbar-width:none; padding:2px 4px 8px 2px; box-sizing:border-box; }
${S} .fp-read::-webkit-scrollbar { display:none; }
/* the column scrolls as one: nothing in it shrinks to fit */
${S} .fp-read > * { flex:none !important; }
${S} .fp-answer, ${S} .fp-drawer { flex:none !important; min-width:0; box-sizing:border-box; }
${S} .fp-answer { padding-left:10px !important; padding-right:10px !important; }
${S} .fp-drawer { padding-left:10px !important; padding-right:10px !important; }
/* a column that overflows says so with a fold at its foot (reading only — never the verbs) */
${S} .fp-read[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent); }
/* a pool of shade behind the reading, no panel */
${S} > .k-stage.fp-stage::after { content:""; position:absolute; z-index:-1; pointer-events:none; top:-40px; bottom:-40px; left:calc(var(--fp-dial-w, 52%) - 20px); right:-60px;
  background:radial-gradient(ellipse 70% 62% at 30% 46%, rgb(5 7 10 / .72), rgb(5 7 10 / .5) 55%, rgb(5 7 10 / 0) 100%); }

/* the traced source's head */
${S} .fp-trace { display:flex; flex-direction:column; gap:8px; }
${S} .fp-trace[hidden] { display:none !important; }
${S} .fp-trace__top { display:flex; align-items:center; gap:16px; min-width:0; }
${S} .fp-trace__crest { flex:none; width:clamp(40px, 3vw, 58px); height:clamp(40px, 3vw, 58px); object-fit:contain; filter:drop-shadow(0 0 8px rgb(0 0 0 / .85)); }
${S} .fp-trace__names { display:flex; flex-direction:column; gap:6px; min-width:0; }
${S} .fp-trace__k { ${LABEL} margin:0; font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.22em !important; color:rgb(${BONE} / .76) !important; }
${S} .fp-trace__k b { font-weight:700; color:${INK}; }
${S} .fp-trace__name { ${DISPLAY} margin:0; font-size:clamp(22px, 1.6vw, 32px) !important; line-height:1.05 !important; letter-spacing:.02em !important; text-transform:uppercase !important; color:${INK} !important; }
${S} .fp-trace__read { display:flex; flex-direction:column; gap:4px; }
${S} .fp-trace__read .k-sentence { ${BODY} margin:0 !important; max-width:62ch !important; font-size:calc(14.5px * var(--fp-s, 1)) !important; line-height:1.45 !important; color:rgb(${BONE} / .84) !important; }
${S} .fp-trace__read .k-sentence--emph { font-size:calc(15px * var(--fp-s, 1)) !important; color:${INK} !important; font-weight:500 !important; }
${S} .sf-entity-link { position:relative !important; color:${INK} !important; font-weight:500 !important; text-decoration:none !important; border:0 !important; border-bottom:0 !important;
  background:none !important; box-shadow:none !important; outline:none !important; cursor:pointer; }
${S} .sf-entity-link::before { content:""; position:absolute; left:-6px; top:10%; width:2px; height:80%; background:${INK}; opacity:0; transition:opacity .12s linear; pointer-events:none; }
${S} .sf-entity-link:is(:hover, :focus-visible) { color:rgb(255 255 255) !important; }
${S} .sf-entity-link:is(:hover, :focus-visible)::before { opacity:1; box-shadow:0 0 6px rgb(255 250 236 / .5); }
@media (forced-colors: active) { ${S} .sf-entity-link { text-decoration:underline !important; } }

/* the chain, unfolded: a band of light with a core (body: lum ~70 on the glass), a bead per receipt; each receipt a row
   carrying its own stamp and delta, so the chain's record lives on the beam and nowhere else */
${S} .fp-board { ${PLAIN} position:relative; display:block !important; padding:2px 0 4px 50px !important; min-height:0; overflow:visible !important; max-width:calc(600px * var(--fp-s, 1)); }
${S} .fp-board[hidden] { display:none !important; }
${S} .fp-board::before { content:""; position:absolute; left:28px; top:6px; bottom:6px; width:10px; background:rgb(${BONE} / .3); pointer-events:none; }
${S} .fp-board::after { content:""; position:absolute; left:32px; top:6px; bottom:6px; width:2px; pointer-events:none;
  background:linear-gradient(180deg, rgb(143 203 255 / 0), rgb(143 203 255 / .95) 50%, rgb(143 203 255 / 0)) 0 -64px / 2px 64px no-repeat, rgb(${BONE} / .72);
  animation:fp-beam-pulse 2.8s linear infinite; }
@keyframes fp-beam-pulse { from { background-position:0 -64px, 0 0; } to { background-position:0 calc(100% + 64px), 0 0; } }
html.sf-reduce-motion ${S} .fp-board::after { animation:none; background:rgb(${BONE} / .72); }
${S} .fp-board > .fp-head { display:none !important; }
${S} .fp-edges { position:absolute; left:0; top:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:0; }
${S} .fp-edge { fill:none; stroke:rgb(${BONE} / .66); stroke-width:2; stroke-linecap:round; }
${S} .fp-edge-bloom { fill:none; stroke:rgb(${BONE} / .1); stroke-width:7; stroke-linecap:round; }
${S} .fp-nodes { position:relative; z-index:1; padding:0 !important; overflow:visible !important; }
${S} .fp-chain { display:flex !important; flex-direction:column; gap:clamp(8px, 1.5vh, 14px); }
${S} .fp-cell { display:flex !important; flex-direction:column; align-items:stretch; gap:clamp(6px, 1.1vh, 10px); min-width:0; }
${S} .fp-row { position:relative; display:flex; flex-direction:column; gap:1px; min-width:0; }
${S} .fp-node { ${PLAIN} ${BODY} position:relative !important; display:flex !important; align-items:baseline; justify-content:space-between; gap:16px; width:100% !important; max-width:100% !important;
  min-height:var(--dp-row, 34px) !important; height:auto !important; padding:4px 0 !important; margin:0 !important; font-size:calc(15px * var(--fp-s, 1)) !important; line-height:1.3 !important; text-align:left !important;
  white-space:normal !important; color:rgb(${BONE} / .92) !important; cursor:pointer; outline:none !important; text-shadow:none !important; }
${S} .fp-node::after { display:none !important; content:none !important; }
${S} .fp-node__w { flex:1 1 auto; min-width:0; }
${S} .fp-node__d { flex:none; font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 340; font-weight:340; font-variant-numeric:tabular-nums lining-nums;
  font-size:calc(19px * var(--fp-s, 1)); line-height:1; letter-spacing:-.01em; color:rgb(223 238 255); }
${S} .fp-node__meta { ${BODY} display:block; margin:0; font-size:calc(12.5px * var(--fp-s, 1)) !important; line-height:1.4 !important; color:rgb(${BONE} / .74) !important; }
${S} .fp-node__stage { ${LABEL} font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.06em !important; color:rgb(${BONE} / .8) !important; }
/* the bead on the spine (spine centre 33px from the board's edge, the row starts at 50px) */
${S} .fp-node::before { content:"" !important; position:absolute !important; left:-22px !important; top:calc(.35em + 3px) !important; width:10px !important; height:10px !important; margin:0 !important;
  border-radius:50% !important; background:rgb(10 12 16) !important; box-shadow:inset 0 0 0 2px rgb(${BONE} / .86) !important; transform:none !important; translate:none !important; scale:none !important;
  opacity:1 !important; border:0 !important; display:block !important; }
/* a spillover wears its own bead: a power that sided with another, not the chain's own step */
${S} .fp-node.fp-node--spillover::before { border-radius:1px !important; width:9px !important; height:9px !important; left:-21.5px !important; rotate:45deg !important; }
${S} .fp-node:is(:hover, :focus-visible) { color:rgb(255 255 255) !important; }
${S} .fp-node:is(:hover, :focus-visible)::before { background:rgb(${BONE} / .5) !important; }
${S} .fp-node.fp-node--latch { color:${INK} !important; font-weight:600 !important; }
${S} .fp-node.fp-node--latch::before { background:${INK} !important; box-shadow:0 0 0 4px rgb(255 250 236 / .16), 0 0 12px 1px rgb(255 250 236 / .5) !important; }
${S} .fp-node.fp-node--spent { color:rgb(${BONE} / .6) !important; }
${S} .fp-row--empty::before { content:""; position:absolute; left:-22px; top:calc(.35em + 5px); width:10px; height:10px; border-radius:50%; background:rgb(10 12 16); box-shadow:inset 0 0 0 2px rgb(${BONE} / .46); }
${S} .fp-col-empty { ${BODY} display:block; font-size:calc(14px * var(--fp-s, 1)) !important; line-height:1.3; color:rgb(${BONE} / .68) !important; padding:2px 0 !important; }

/* the answer: the verbs as words beside what each costs; the one that answers this source is the Lamp Key */
${S} .fp-answer { ${PLAIN} grid-area:auto !important; display:flex !important; flex-direction:column; align-items:stretch; gap:10px !important; min-width:0; padding:0 !important; margin:0 !important; }
${S} .fp-answer[hidden] { display:none !important; }
${S} .fp-answer__k { ${LABEL} margin:0; font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.22em !important; color:rgb(${BONE} / .76) !important; }
${S} .fp-answer .k-words { display:grid !important; grid-template-columns:max-content minmax(0, 1fr); column-gap:22px; row-gap:4px; align-items:center; margin:0 !important; padding:0 !important; }
${S} .fp-answer .k-words > li { display:contents !important; }
${S} .fp-answer .k-word:not(.orr-lampkey) { ${PLAIN} ${LABEL} position:relative; display:inline-flex !important; align-items:center; justify-self:start; min-height:34px !important; height:auto !important; width:auto !important;
  padding:0 0 0 18px !important; margin:0 !important; font-size:calc(13px * var(--fp-s, 1)) !important; letter-spacing:.16em !important; line-height:1 !important; color:${INK} !important; cursor:pointer; outline:none !important; text-shadow:none !important; }
${S} .fp-answer .k-word:not(.orr-lampkey)::after { display:none !important; content:none !important; }
${S} .fp-answer .k-word:not(.orr-lampkey)::before { content:"" !important; position:absolute !important; left:0 !important; top:50% !important; width:7px !important; height:2px !important; margin:-1px 0 0 !important;
  background:rgb(${BONE} / .66) !important; border:0 !important; box-shadow:none !important; transform:none !important; translate:none !important; scale:none !important; display:block !important; clip-path:none !important; border-radius:0 !important; }
${S} .fp-answer .k-word:not(.orr-lampkey):is(:hover, :focus-visible, .is-previewing) { color:rgb(255 255 255) !important; text-shadow:0 0 14px rgb(255 250 236 / .45) !important; }
${S} .fp-answer .k-word:not(.orr-lampkey):is(:hover, :focus-visible, .is-previewing)::before { left:2px !important; width:2px !important; height:18px !important; margin-top:-9px !important; background:${INK} !important; box-shadow:0 0 8px rgb(255 250 236 / .5) !important; }
${S} .fp-answer .k-word:not(.orr-lampkey)[aria-disabled="true"] { color:rgb(${BONE} / .56) !important; cursor:default; text-shadow:none !important; }
${S} .fp-answer .k-word:not(.orr-lampkey)[aria-disabled="true"]::before { background:rgb(${BONE} / .34) !important; left:0 !important; width:7px !important; height:2px !important; margin-top:-1px !important; box-shadow:none !important; }
${S} .fp-answer__none { ${BODY} margin:0 !important; font-size:calc(14px * var(--fp-s, 1)) !important; line-height:1.45 !important; color:rgb(${BONE} / .82) !important; }
${S} .fp-answer .k-word.orr-lampkey { justify-self:start; margin:4px 0 !important; font-size:calc(15px * var(--fp-s, 1)) !important; min-height:calc(44px * var(--fp-s, 1)) !important; }
${S} .fp-answer .k-word-sub { ${BODY} margin:0 !important; font-size:calc(13px * var(--fp-s, 1)) !important; line-height:1.35 !important; color:rgb(${BONE} / .78) !important; }
${S} .fp-answer .k-word[aria-disabled="true"] + .k-word-sub, ${S} .fp-answer li:has(> .k-word[aria-disabled="true"]) > .k-word-sub { color:rgb(${BONE} / .64) !important; }

/* the long record: what outlives a chain, as readings (a caps word, a value, a line under it) */
${S} .fp-drawer { ${PLAIN} display:flex !important; flex-direction:column; gap:10px !important; overflow:visible !important; min-height:0; padding:4px 0 0 !important; }
${S} .fp-drawer[hidden] { display:none !important; }
${S} .fp-dossier__k { ${LABEL} margin:0 !important; font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.22em !important; color:rgb(${BONE} / .76) !important; }
${S} .fp-dossier { display:grid; grid-template-columns:minmax(0, 1.5fr) minmax(0, .8fr) minmax(0, 1fr); gap:14px 24px; }
${S} .fp-dossier__cell { position:relative; min-width:0; padding-left:14px; }
${S} .fp-dossier__cell::before { content:""; position:absolute; left:0; top:calc(.5em + 1px); width:7px; height:2px; background:rgb(${BONE} / .6); }
${S} .fp-dossier__cell--wide { grid-column:auto; }
${S} .fp-dossier__cap { ${LABEL} margin:0 0 3px !important; font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.06em !important; color:rgb(${BONE} / .74) !important; }
${S} .fp-dossier__v { ${BODY} margin:0 !important; font-size:calc(14.5px * var(--fp-s, 1)) !important; line-height:1.35 !important; color:${INK} !important; }
${S} .fp-dossier__sub { ${BODY} margin:2px 0 0 !important; font-size:calc(12.5px * var(--fp-s, 1)) !important; line-height:1.4 !important; color:rgb(${BONE} / .74) !important; }
${S} .fp-dossier__names { display:flex; flex-wrap:wrap; gap:4px 16px; margin:5px 0 0 !important; }
${S} .fp-dossier__name { ${BODY} position:relative; padding-left:13px; font-size:calc(13px * var(--fp-s, 1)) !important; color:rgb(${BONE} / .86) !important; outline:none !important; cursor:default; }
${S} .fp-dossier__name::before { content:""; position:absolute; left:0; top:calc(.5em - 3px); width:7px; height:7px; border-radius:50%; box-shadow:inset 0 0 0 1.5px rgb(${BONE} / .7); }
${S} .fp-dossier__name.is-proved::before { background:rgb(223 238 255); box-shadow:none; }
${S} .fp-dossier__name:is(:hover, :focus-visible) { color:rgb(255 255 255) !important; }

/* a data state (loading, a fault): the words in the reading column, the chart as a word, no box */
${S} .fp-statehost:not([hidden]) { ${PLAIN} align-self:stretch; width:100%; max-width:none !important; padding:0 !important; margin:0 !important; }
${S} .fp-statehost .sf-state__body { max-width:none !important; width:100%; }
${S} .fp-statehost .sf-state { ${PLAIN} display:flex !important; flex-direction:column; gap:8px; padding:0 !important; }
${S} .fp-statehost .sf-state__glyph, ${S} .fp-statehost .sf-state__skel { display:none !important; }
${S} .fp-statehost .sf-state__word { ${LABEL} font-size:calc(12px * var(--fp-s, 1)) !important; letter-spacing:.22em !important; color:rgb(${BONE} / .76) !important; }
${S} .fp-statehost .sf-state__head { ${DISPLAY} margin:0 !important; font-size:clamp(20px, 1.5vw, 28px) !important; line-height:1.1 !important; text-transform:uppercase !important; color:${INK} !important; }
${S} .fp-statehost .sf-state__fills { ${BODY} margin:0 !important; font-size:calc(14.5px * var(--fp-s, 1)) !important; line-height:1.45; color:rgb(${BONE} / .84) !important; max-width:52ch; }
${S} .fp-statehost .sf-state__verb { ${PLAIN} ${LABEL} align-self:flex-start; position:relative; min-height:34px !important; height:auto !important; padding:0 0 0 18px !important; margin:6px 0 0 !important;
  font-size:calc(13px * var(--fp-s, 1)) !important; letter-spacing:.16em !important; color:${INK} !important; cursor:pointer; }
${S} .fp-statehost .sf-state__verb::before { content:"" !important; position:absolute; left:0; top:50%; width:8px; height:2px; margin-top:-1px; background:rgb(${BONE} / .66); display:block !important; }
${S} .fp-statehost .sf-state__verb::after { display:none !important; }
${S} .fp-statehost .sf-state__verb:is(:hover, :focus-visible) { color:rgb(255 255 255) !important; outline:none !important; text-shadow:0 0 14px rgb(255 250 236 / .45); }
${S} .fp-statehost .sf-state__key { display:none !important; }
${S} .fp-statehost .sf-state--empty .sf-state__word { display:none !important; }

/* keyboard focus inside the column: light, never an underline or a box */
${S} :focus-visible { outline:none !important; }
@media (max-height:800px) {
  ${S} .fp-reading, ${S} .fp-read { gap:10px; }
  ${S} .fp-trace { gap:5px; }
  ${S} .fp-trace__read .k-sentence--emph { display:none; }
  ${S} .fp-chain { gap:4px !important; }
  ${S} .fp-cell { gap:4px !important; }
  ${S} .fp-dossier__k, ${S} .fp-dossier__sub { display:none !important; }
  ${S} .fp-dossier { grid-template-columns:minmax(0, .8fr) minmax(0, 1.2fr); gap:8px 20px; }
  /* the contracts take the first row, their words on one line after the count */
  ${S} .fp-dossier__cell:first-child { grid-column:1 / -1; }
  /* each reading on one line: its caps word, then its value */
  ${S} .fp-dossier__cell { display:flex; flex-wrap:wrap; align-items:baseline; column-gap:14px; row-gap:2px; }
  ${S} .fp-dossier__cell .fp-dossier__cap { margin:0 !important; }
  ${S} .fp-dossier__cell:not(:first-child) { flex-wrap:nowrap; }
  ${S} .fp-dossier__cell:not(:first-child) .fp-dossier__cap { flex:none; }
  ${S} .fp-dossier__v { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  ${S} .fp-drawer { padding-top:0 !important; }
  ${S} .fp-dossier__names { margin:0 !important; gap:2px 14px; }
  ${S} .fp-dossier__cap { margin-bottom:1px !important; }
  ${S} .fp-node__meta { font-size:calc(12px * var(--fp-s, 1)) !important; line-height:1.3 !important; }
  ${S} .fp-node__d { font-size:calc(16px * var(--fp-s, 1)); }
  ${S} .fp-answer { gap:6px !important; }
  ${S} .fp-answer .k-words { row-gap:0 !important; }
  ${S} .fp-answer .k-word.orr-lampkey { min-height:38px !important; font-size:calc(13.5px * var(--fp-s, 1)) !important; margin:2px 0 !important; }
  ${S} .fp-trace__read .k-sentence { font-size:calc(13.5px * var(--fp-s, 1)) !important; }
  ${S} .fp-node { font-size:calc(14px * var(--fp-s, 1)) !important; padding:1px 0 !important; }
  ${S} .fp-answer .k-word:not(.orr-lampkey) { min-height:var(--dp-row, 34px) !important; }
  ${S} .fp-answer .k-word-sub { font-size:calc(12.5px * var(--fp-s, 1)) !important; }
}
/* compact desktop (960×540): the reading column tightens so its verbs and their costs read on one or two lines instead
   of a thin stack and the column's fold falls lower; the at-rest drag hint steps aside where the tokens sit on it */
@media (min-width:761px) and (max-width:1100px) and (max-height:640px) {
  ${S} > .k-stage.fp-stage { column-gap:16px !important; }
  ${S} .fp-reading { gap:8px; padding:12px 12px 10px; }
  /* the beam keeps a real share of the column; verbs densify instead of eating the stage */
  ${S} .fp-read { gap:8px; padding-right:2px; flex:1 1 auto !important; min-height:38% !important; }
  ${S} .fp-answer { padding-right:2px !important; flex:0 0 auto !important; }
  ${S} .fp-drawer { padding-right:2px !important; }
  ${S} .fp-trace__crest { width:36px; height:36px; }
  ${S} .fp-trace__top { gap:12px; }
  ${S} .fp-trace__names { gap:3px; }
  ${S} .fp-board { padding-left:44px !important; }
  ${S} .fp-board::before { left:22px; }
  ${S} .fp-board::after { left:26px; }
  ${S} .fp-node { font-size:13.5px !important; }
  ${S} .fp-node__meta { font-size:12px !important; }
  ${S} .fp-node__stage { font-size:12px !important; letter-spacing:.16em !important; }
  ${S} .fp-answer { gap:2px !important; }
  ${S} .fp-answer__k { margin-bottom:0 !important; }
  ${S} .fp-answer .k-words { column-gap:10px; row-gap:0 !important; }
  ${S} .fp-answer .k-word:not(.orr-lampkey) { min-height:22px !important; font-size:12px !important; letter-spacing:.08em !important; padding-left:12px !important; }
  ${S} .fp-answer .k-word.orr-lampkey { min-height:28px !important; font-size:12px !important; margin:1px 0 2px !important; }
  ${S} .fp-answer .k-word-sub { font-size:12px !important; line-height:1.25 !important; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  /* ui-polish-487: the record's readings each take a full row so Titles and Ship ledger print whole, not "Thunder…" / "Nothing writte…" */
  ${S} .fp-dossier { grid-template-columns:minmax(0, 1fr); gap:2px 0; }
  ${S} .fp-hint { display:none; }
  /* the rule along the bottom gap tracks tighter so it ends before the WANTED word */
  ${S} .fp-engrave--rule text { letter-spacing:.16em; }
}
/* phone: dial over reading (capped), reading column fills the rest — chain scrolls with a fold,
   verbs + record stay pinned below it (same contract as desktop #333: verbs clear of the fold).
   Page-scroll used to clip the last chain rows and leave PAY/BRIBE entirely below the fold with no cue. */
@media (max-width:760px) {
  ${S} { grid-template-rows:auto minmax(0, 1fr) !important; overflow:hidden !important; padding-bottom:8px !important; }
  ${S} > .k-stage.fp-stage { display:flex !important; flex-direction:column; gap:12px; min-height:0 !important; overflow:hidden !important; }
  ${S} > .k-stage.fp-stage::after { display:none; }
  ${S} .fp-dialhost { flex:none; align-self:center; width:min(calc(100% + var(--k-margin, 14px) * 2), 520px, max(30vh, 260px)) !important;
    max-width:100%; height:auto !important; aspect-ratio:1 / 1; margin:0; max-height:max(30vh, 260px) !important; }
  ${S} .fp-reading { flex:1 1 auto !important; min-height:0 !important; max-width:none; max-height:none; gap:4px !important; overflow:hidden !important;
    padding:12px 12px 10px !important; }
  ${S} .fp-read { flex:1 1 auto !important; min-height:0 !important; max-width:none; overflow:hidden auto !important;
    padding:0 0 8px !important; gap:8px; -webkit-mask-image:none; mask-image:none; }
  ${S} .fp-read[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important; }
  ${S} .fp-answer, ${S} .fp-drawer { flex:0 0 auto !important; padding-left:0 !important; padding-right:0 !important; }
  ${S} .fp-answer { gap:0 !important; padding-top:4px !important;
    background:linear-gradient(180deg, rgb(5 7 10 / 0), rgb(5 7 10 / .9) 12%, rgb(5 7 10 / .96)) !important; }
  ${S} .fp-drawer { gap:4px !important; max-height:min(12vh, 96px) !important; overflow:hidden auto !important; scrollbar-width:thin; scrollbar-color:rgb(236 230 216 / .55) transparent; }
  ${S} .fp-drawer::-webkit-scrollbar { display:block; width:4px; }
  ${S} .fp-drawer::-webkit-scrollbar-thumb { background:rgb(236 230 216 / .55); }
  ${S} .fp-board { max-width:none; padding-left:40px !important; }
  ${S} .fp-board::before { left:18px; }
  ${S} .fp-board::after { left:22px; }
  ${S} .fp-chain { gap:6px !important; }
  ${S} .fp-node { font-size:14px !important; padding:2px 0 !important; }
  ${S} .fp-node__meta { font-size:12px !important; line-height:1.3 !important; }
  ${S} .fp-answer .k-words { grid-template-columns:repeat(2, minmax(0, 1fr)); column-gap:8px !important; row-gap:2px !important; align-items:start; }
  ${S} .fp-answer .k-words > li { display:flex !important; flex-direction:column; align-items:stretch; gap:2px; min-width:0; }
  ${S} .fp-answer .k-word:not(.orr-lampkey) { min-height:44px !important; width:100% !important; justify-self:stretch; font-size:12px !important; letter-spacing:.08em !important; padding-left:12px !important; padding-right:2px !important; line-height:1.1 !important; white-space:normal; }
  ${S} .fp-answer .k-word.orr-lampkey { min-height:44px !important; width:100% !important; justify-self:stretch; font-size:12px !important; margin:0 !important; white-space:normal; }
  ${S} .fp-answer .k-word-sub { margin:0 0 2px 14px !important; font-size:12px !important; line-height:1.2 !important;
    white-space:normal; overflow:visible; text-overflow:clip; min-width:0; }
  ${S} .fp-answer .k-word.orr-lampkey + .k-word-sub, ${S} .fp-answer li:has(> .orr-lampkey) > .k-word-sub { margin-left:0 !important; }
  ${S} .fp-dossier { grid-template-columns:minmax(0, 1fr) !important; gap:8px !important; }
  ${S} .fp-dossier__cell:first-child { grid-column:auto; }
  /* the dial on a phone: no keyboard hint over the tokens, no link out to a column it no longer stands beside, and the
     rule and WANTED track tighter so they part at the bottom gap */
  ${S} .fp-hint, ${S} .fp-link { display:none; }
  ${S} .fp-statehost .sf-state__verb { min-height:44px !important; height:auto !important; }
  ${S} .fp-engrave--rule text { letter-spacing:.12em; }
  ${S} .fp-wanted text { letter-spacing:.14em; }
}
/* short viewport fallback: retain the dial's useful SVG scale and let the screen scroll own recovery. */
@media (max-width:760px) and (max-height:850px) {
  ${S} { grid-template-rows:auto auto !important; overflow:hidden auto !important; padding-bottom:calc(var(--k-margin) * .55) !important; }
  ${S} > .k-stage.fp-stage { flex:none !important; min-height:auto !important; overflow:visible !important; }
  ${S} .fp-dialhost { width:min(calc(100% + var(--k-margin, 14px) * 2), 520px) !important; max-height:none !important; }
  ${S} .fp-reading { flex:none !important; min-height:auto !important; max-height:none !important; overflow:visible !important;
    padding:12px 12px 10px !important; }
  ${S} .fp-read { flex:none !important; min-height:0 !important; overflow:visible !important; padding:0 !important; -webkit-mask-image:none !important; mask-image:none !important; }
  ${S} .fp-answer, ${S} .fp-drawer { flex:none !important; }
  ${S} .fp-drawer { max-height:none !important; overflow:visible !important; scrollbar-width:auto; }
  ${S} .fp-dossier__k, ${S} .fp-dossier__sub { display:block !important; }
}

/* ==== the flat system (src/ui/orrery/stationFlatLayouts.js) =================================== */
/* The reading column is a flat plate, its labels read in sentence case without tracking, the verbs that are not
   the Lamp Key are dark keys, and nothing carries a pool of shade, a beam pulse or a bloom. */
${SF} :where(*) { text-shadow:none !important; }
${SF} > .k-stage.fp-stage::after { content:none !important; display:none !important; }
${SF} .fp-reading { background:#141416 !important; border:1px solid rgb(255 255 255 / .13) !important; border-radius:10px !important; box-shadow:none !important; }
${SF} > .k-title > .fp-display { text-transform:none !important; font-size:clamp(34px, 2.8vw, 52px) !important; line-height:1 !important; letter-spacing:-.02em !important; }
${SF} > .k-title > .fp-line { color:rgb(242 240 234 / .64) !important; }
${SF} :is(.fp-trace__k, .fp-trace__name, .fp-node__stage, .fp-answer__k, .fp-dossier__k, .fp-dossier__cap, .fp-statehost .sf-state__word,
  .fp-statehost .sf-state__head, .fp-answer .k-word:not(.orr-lampkey), .fp-statehost .sf-state__verb) {
  text-transform:none !important; letter-spacing:0 !important; }
${SF} :is(.fp-trace__k, .fp-node__stage, .fp-answer__k, .fp-dossier__k, .fp-dossier__cap, .fp-statehost .sf-state__word) { color:rgb(242 240 234 / .64) !important; }
${SF} .fp-trace__k b { color:#f2f0ea !important; }
${SF} .fp-trace__name { font-variation-settings:"wdth" 115, "wght" 800 !important; font-size:clamp(20px, 1.5vw, 26px) !important; }
${SF} .fp-board::before { display:none !important; }
${SF} .fp-board::after { animation:none !important; background:rgb(255 255 255 / .13) !important; }
${SF} .fp-node.fp-node--latch::before { background:#0f1012 !important; box-shadow:inset 0 0 0 2px #f2b950 !important; }
${SF} .fp-node__d { color:#f2f0ea !important; }
${SF} .fp-edge-bloom { display:none !important; }
${SF} .sf-entity-link:is(:hover, :focus-visible)::before { box-shadow:none !important; }
${SF} .fp-dossier__cell::before { display:none !important; }
${SF} .fp-dossier__name::before { box-shadow:inset 0 0 0 1.5px rgb(255 255 255 / .35) !important; }
${SF} .fp-dossier__name.is-proved::before { background:#f2b950 !important; box-shadow:none !important; }
/* the other verbs: dark keys, each with what it costs beside it */
${SF} :is(.fp-answer .k-word:not(.orr-lampkey), .fp-statehost .sf-state__verb) {
  background:#1a1a1d !important; border:1px solid rgb(255 255 255 / .13) !important; border-radius:6px !important; padding:0 12px !important;
  color:#f2f0ea !important; font-family:var(--dp-face-body, "Instrument Sans"), system-ui, sans-serif !important; font-variation-settings:normal !important;
  font-weight:600 !important; font-size:calc(13px * var(--fp-s, 1)) !important; }
${SF} :is(.fp-answer .k-word:not(.orr-lampkey), .fp-statehost .sf-state__verb)::before { content:none !important; display:none !important; }
${SF} :is(.fp-answer .k-word:not(.orr-lampkey), .fp-statehost .sf-state__verb):is(:hover, :focus-visible, .is-previewing) { background:#26262a !important; color:#f2f0ea !important; }
${SF} .fp-answer .k-word:not(.orr-lampkey)[aria-disabled="true"] { background:#1a1a1d !important; border-color:rgb(255 255 255 / .08) !important; color:rgb(242 240 234 / .64) !important; }
@media (max-width:760px) {
  ${SF} .fp-answer { background:none !important; }
  ${SF} .fp-answer .k-word:not(.orr-lampkey) { padding-right:12px !important; }
}
`;

export function injectFootprintLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}
