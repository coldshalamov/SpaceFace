// ORRERY composition for the Save/Load and Game Over screens (design/frontend/ORRERY.md §6 Meta).
//
// Save/Load: an instrument, not a slot list. The lives on file ride a filmstrip on a curved rail
// (saveFilmstrip.js) under the chosen save's hull, which stands alone on the glass (no dock
// photograph); the save's facts are readings beside it (credits as a rolling numeral, the sector, the
// time played), its hull record a ledger of caps and values, and LOAD the one Lamp Key.
// Game Over: the cause is the headline line; the career record is a ring (the career's time, the
// lost hull's life the red arc at its end); restore is the one Lamp Key; red is only the loss.
//
// Like the other composition sheets it styles the screens' existing nodes (checks and probes read
// their classes) and pins nothing. Scoped by the root classes the screens add (`orr-saveload`,
// `orr-gameover`), doubled where an older deckplate/kit rule needs out-ranking.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { injectOrreryMobileScreens } from './mobileScreenLayouts.js';
import { berthImage } from './saveBerth.js';

const STYLE_ID = 'sf-orrery-save-layouts';
const BONE = '236 230 216';
const SL = 'html body #screens > .k-screen.of-saveload.orr-saveload.orr-saveload';
/** SL for desktop-only rules, after `html:root:not([data-sf-mobile="1"])`. */
const SLD = 'body #screens > .k-screen.of-saveload.orr-saveload.orr-saveload';
const LABEL = 'font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; text-transform:uppercase;';
// Back and its keycap reset all properties with !important, so their label voice must match.
const LABEL_I = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important;';
const DISPLAY = 'font-family:var(--dp-face-display, "Archivo"); font-stretch:125%; font-variation-settings:"wght" 800, "wdth" 125; font-weight:800; text-transform:uppercase;';
const BODY = 'font-family:var(--dp-face-read, "Instrument Sans"), "Instrument Sans", system-ui, sans-serif; font-variation-settings:normal; font-stretch:100%; text-transform:none;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;';
/** The one berth (saveBerth.js): the hero under a standing hull, the hero open where none is on file,
 *  and the station berth on the filmstrip. */
const BERTH_HULL = berthImage({ size: 'hero', hull: true });
const BERTH_OPEN = berthImage({ size: 'hero' });
const BERTH_STATION = berthImage({ size: 'station' });

const SAVE_LOAD = `
/* ---- the frame: the reading down the left, the hull on the glass to its right, the filmstrip under
   the hull, the way back along the foot ---- */
${SL} { --sv:var(--k-s, 1);
  padding:clamp(28px, 5.4vh, 112px) clamp(40px, 5vw, 128px) clamp(22px, 4.2vh, 84px) !important;
  grid-template-columns:minmax(300px, 31.5%) minmax(0, 1fr) !important;
  grid-template-rows:auto minmax(0, 1fr) auto auto !important;
  grid-template-areas:"title stage" "page stage" "hang hang" "foot foot" !important;
  column-gap:clamp(28px, 3.4vw, 88px) !important; row-gap:clamp(10px, 1.9vh, 30px) !important; }

/* title: the extended display cut, no rule under it */
${SL} > .k-title { grid-area:title; align-self:end; margin:0; padding:0 !important; border:0 !important; position:relative; z-index:2; }
${SL} > .k-title .k-t-title { ${DISPLAY} margin:0; font-size:calc(72px * var(--sv)) !important; line-height:.9 !important; letter-spacing:.005em !important;
  color:rgb(${BONE}) !important; -webkit-text-fill-color:currentColor; background:none !important; text-shadow:0 2px 18px rgb(0 0 0 / .5); }
${SL} > .k-title .k-t-emph { ${BODY} margin:calc(12px * var(--sv)) 0 0; font-size:max(13px, calc(16.5px * var(--sv))); line-height:1.35; font-weight:500; color:rgb(${BONE} / .94); }

/* ---- the reading: a lit face (consoleStandard paints it) with its own inset and hairline ---- */
${SL} > .k-stage__foot.sf-save-ledger { grid-area:page; position:relative !important; inset:auto !important; left:auto !important; bottom:auto !important; top:auto !important;
  width:auto !important; max-width:none !important; height:auto; min-height:0; align-self:start; box-sizing:border-box; display:flex; flex-direction:column;
  gap:calc(12px * var(--sv)); margin:0; overflow:visible !important; ${PLAIN} z-index:2;
  /* ui-polish-286: consoleStandard paints this reading as a lit face (its ::after) but PLAIN zeroed the
     padding and hairline it asked for, so every line sat flush on the face's left, top and bottom edges
     and LOAD hung on its corner. The face keeps its own inset and edge here, and grows outward by its
     side inset so the reading keeps the title's left edge and its measure (nothing rewraps). */
  --sv-face-x:clamp(12px, 1.05vw, 20px); margin:0 calc(-1 * var(--sv-face-x));
  padding:calc(16px * var(--sv)) var(--sv-face-x) calc(18px * var(--sv)) !important;
  border:1px solid rgb(${BONE} / .12) !important; border-radius:2px; }
${SL} > .sf-save-ledger::before { content:""; position:absolute; inset:-40px -64px -30px -56px; z-index:-1; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .72), rgb(4 6 9 / .5) 58%, transparent); }
${SL} .sf-save-ledger .sf-slot-context { ${LABEL} margin:0; font-size:max(13px, calc(12.5px * var(--sv))); letter-spacing:.06em; line-height:1.35; color:rgb(${BONE} / .86); }
${SL} .sf-save-ledger .sf-slot-context__part { white-space:nowrap; }
${SL} .sf-save-ledger .sf-slot-card-title { all:unset; display:block; ${DISPLAY} margin:0; font-size:calc(44px * var(--sv)); line-height:.95; letter-spacing:.01em;
  color:rgb(246 241 230); text-shadow:0 2px 16px rgb(0 0 0 / .5); overflow-wrap:anywhere; cursor:default; }
${SL} .sf-save-ledger .sf-slot-card-title.sf-entity-link { cursor:pointer; border:0 !important; text-decoration:none !important; }
${SL} .sf-save-ledger .sf-slot-card-title.sf-entity-link:is(:hover, :focus-visible) { color:#fff; outline:none; text-shadow:0 0 18px rgb(255 236 200 / .28); }
${SL} .sf-save-ledger .sf-slot-card-title:focus-visible { outline:2px solid rgb(${BONE}); outline-offset:3px; }
${SL} .sf-save-ledger .sf-slot-card-title { padding-block:4px !important; min-height:44px !important; box-sizing:border-box !important; }
${SL} .k-foot .k-word { transition:none !important; }
${SL} .k-foot .k-word:focus-visible { outline:2px solid rgb(${BONE}); outline-offset:2px; background:rgb(${BONE} / .12); }
${SL} .sf-slot { transition:none !important; }
/* In the finish layer like the tab rings: unlayered !important loses to layered sheets. */
@layer sf-finish {
  ${SL} .sf-slot:focus { outline:2px solid rgb(${BONE}) !important; outline-offset:2px;
    border-color:rgb(${BONE}) !important; background:rgb(${BONE} / .10) !important;
    box-shadow:0 0 0 3px rgb(${BONE}) !important; }
}
${SL} .sf-save-ledger .sf-slot-detail { ${BODY} margin:0; max-width:44ch; font-weight:500; font-size:max(12.5px, calc(15.5px * var(--sv))); line-height:1.42; color:rgb(${BONE} / .9); }
${SL}[data-slot-state="empty"] .sf-save-ledger .sf-slot-detail, ${SL}[data-slot-state="open"] .sf-save-ledger .sf-slot-detail { color:rgb(${BONE} / .92); font-weight:500; }

/* the facts: credits as the one thin hero numeral; sector, played, saved as readings on a row */
${SL} .sf-ledger-facts { display:grid !important; grid-template-columns:repeat(3, minmax(0, auto)); justify-content:start; column-gap:calc(34px * var(--sv)); row-gap:calc(12px * var(--sv));
  margin:calc(6px * var(--sv)) 0 0 !important; padding:0 !important; background:none !important; }
${SL} .sf-ledger-fact { margin:0; min-width:0; }
${SL}[data-slot-state="empty"] .sf-ledger-facts { display:none !important; }
${SL} .sf-ledger-fact--figure { grid-column:1 / -1; }
${SL} .sf-ledger-fact dt { ${LABEL} font-size:max(13px, calc(12px * var(--sv))); letter-spacing:.05em; color:rgb(${BONE} / .72); }
${SL} .sf-ledger-fact dd { margin:calc(5px * var(--sv)) 0 0; ${BODY} font-weight:600; font-size:max(12.5px, calc(16px * var(--sv))); line-height:1.2; font-variant-numeric:tabular-nums;
  color:var(--dp-phos, rgb(223 238 255)); text-shadow:0 0 12px rgb(143 203 255 / .12); overflow-wrap:anywhere; }
${SL} .sf-ledger-fact--figure dd { display:flex; align-items:flex-end; gap:calc(10px * var(--sv)); margin-top:calc(2px * var(--sv)); }
${SL} .sf-fact-n { font-family:var(--dp-face-numeral, "Archivo"); font-stretch:100%; font-variation-settings:"wght" 250, "wdth" 100; font-weight:250;
  font-size:calc(76px * var(--sv)); line-height:.92; letter-spacing:-.02em; color:var(--dp-phos, rgb(223 238 255)); font-variant-numeric:tabular-nums lining-nums; }
${SL} .sf-fact-n.orr-counter { line-height:1; }
${SL} .sf-fact-u { ${LABEL} font-size:max(13px, calc(13px * var(--sv))); line-height:1; letter-spacing:.06em; color:rgb(${BONE} / .7); padding-bottom:calc(9px * var(--sv)); }
${SL} .sf-ledger-fact dd.is-blank, ${SL} .sf-ledger-fact dd.is-blank .sf-fact-n { color:rgb(${BONE} / .5); text-shadow:none; }

/* the hull's own record: a ledger of caps and values under a quiet head */
${SL} .sf-save-ledger .sf-save-portrait { display:flex; flex-direction:column; margin:calc(4px * var(--sv)) 0 0; padding:0; border:0 !important; }
${SL} .sf-ledger-head { display:flex; align-items:center; gap:12px; margin:0 0 calc(4px * var(--sv)); ${LABEL} font-size:max(13px, calc(12px * var(--sv))); letter-spacing:.05em; color:rgb(${BONE} / .72); }
${SL} .sf-ledger-head::after { content:""; flex:1; height:1px; background:linear-gradient(90deg, rgb(${BONE} / .28), rgb(${BONE} / 0)); }
${SL} .sf-ledger-line { display:grid; grid-template-columns:max(76px, calc(96px * var(--sv))) minmax(0, 1fr); align-items:baseline; gap:12px; padding:calc(5px * var(--sv)) 0; border-bottom:1px solid rgb(${BONE} / .1); background:none !important; }
${SL} .sf-ledger-line:last-of-type { border-bottom:0; }
${SL} .sf-ledger-line[hidden] { display:none !important; }
${SL} .sf-ledger-fresh { display:block; margin:0; color:rgb(${BONE} / .6); }
${SL} .sf-ledger-k { ${LABEL} font-size:max(13px, calc(11.5px * var(--sv))); letter-spacing:.05em; color:rgb(${BONE} / .68); }
${SL} .sf-ledger-line .k-sentence { ${BODY} margin:0; font-size:max(12.5px, calc(14px * var(--sv))); line-height:1.35; color:rgb(${BONE} / .84); }
${SL} .sf-ledger-line .k-sentence.sf-entity-link { cursor:pointer; padding:0; border:0 !important; background:none !important; text-decoration:none; color:rgb(${BONE} / .84); }
${SL} .sf-ledger-line .sf-entity-link:is(:hover, :focus-visible) { color:rgb(246 241 230); outline:none; text-decoration:underline 1px rgb(${BONE} / .5); text-underline-offset:3px; }

/* the save's verbs: LOAD is the one Lamp Key; the others are small verbs with their notch */
${SL} .sf-save-ledger .sf-save-actions { margin-top:calc(14px * var(--sv)); padding:0 !important; }
${SL} .sf-save-actions > .k-words { display:flex !important; flex-direction:row !important; flex-wrap:wrap; align-items:center; gap:calc(10px * var(--sv)) calc(30px * var(--sv)) !important;
  margin:0; padding:0; list-style:none; background:none !important; }
${SL} .sf-save-actions > .k-words > li { margin:0; padding:0; }
${SL} .sf-save-actions .k-word.orr-lampkey { font-size:max(12.5px, calc(15px * var(--sv))) !important; min-height:calc(44px * var(--sv)) !important; padding:0 calc(30px * var(--sv)) 0 calc(24px * var(--sv)) !important; }
/* the save's verbs: real secondary keys (STATION_STANDARD §5) — a hairline box a player can
   press, not a text line; DELETE keeps the red hover so the risk reads. */
${SL} .sf-save-actions .k-word.sf-save-verb { ${PLAIN} ${LABEL} display:inline-flex !important; align-items:center; min-height:calc(30px * var(--sv)) !important; min-width:0 !important; height:auto !important; width:auto !important;
  padding:0 calc(14px * var(--sv)) !important; font-size:max(13px, calc(12.5px * var(--sv))) !important; letter-spacing:.05em !important;
  color:rgb(${BONE} / .92) !important; text-shadow:none !important; cursor:pointer;
  background:rgb(${BONE} / .05) !important; border:1px solid rgb(${BONE} / .38) !important; border-radius:2px !important;
  transition:background var(--dp-d-cut, 80ms) linear, border-color var(--dp-d-cut, 80ms) linear, color var(--dp-d-cut, 80ms) linear; }
${SL} .sf-save-actions .k-word.sf-save-verb::after { display:none !important; content:none !important; }
${SL} .sf-save-actions .k-word.sf-save-verb::before { all:unset !important; content:none !important; }
${SL} .sf-save-actions .k-word.sf-save-verb:is(:hover, :focus-visible) { color:#fff !important; outline:none !important;
  background:rgb(${BONE} / .12) !important; border-color:rgb(${BONE} / .75) !important; }
${SL} .sf-save-actions .k-word.sf-save-verb--danger { color:rgb(255 176 160 / .92) !important; border-color:rgb(255 80 56 / .4) !important; }
${SL} .sf-save-actions .k-word.sf-save-verb--danger:is(:hover, :focus-visible) { color:rgb(255 218 208 / .96) !important;
  background:rgb(255 80 56 / .22) !important; border-color:rgb(255 120 96 / .8) !important; }

/* ---- the hull alone on the glass: no dock, no frame; a pool of shade under it ---- */
${SL} > .sf-save-stage { grid-area:stage; position:relative; min-height:0; margin:0; padding:0 !important; ${PLAIN} isolation:isolate; overflow:visible; }
${SL} > .sf-save-stage::before { content:""; position:absolute; left:4%; right:4%; top:8%; bottom:0; z-index:-2; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .78), rgb(4 6 9 / .5) 62%, transparent); }
/* the berth under the hull: a lit floor, a near rim with body, the hull's contact shadow */
${SL} > .sf-save-stage::after { content:""; position:absolute; left:12%; right:12%; top:66%; height:22%; z-index:-2; pointer-events:none;
  background:${BERTH_HULL} center / 100% 100% no-repeat; }
${SL} > .sf-save-stage.is-vacant::after { background:${BERTH_OPEN} center / 100% 100% no-repeat;
  filter:brightness(1.18) saturate(1.08); }
${SL} > .sf-save-stage.is-vacant::before { background:
  radial-gradient(closest-side, rgb(4 6 9 / .7), rgb(4 6 9 / .42) 58%, transparent),
  radial-gradient(ellipse 52% 28% at 50% 78%, rgb(255 244 222 / .14), rgb(255 244 222 / .04) 55%, transparent); }
${SL} > .sf-save-stage > :is(.k-stage__poster, .k-world--stage) { position:absolute !important; left:0 !important; right:auto !important; top:4% !important; bottom:auto !important;
  width:100% !important; height:90% !important; inset:auto; z-index:-1; }
${SL} > .sf-save-stage > .k-stage__poster { object-fit:contain; object-position:50% 50%; animation:sf-save-hull-ride 9s ease-in-out infinite alternate; }
/* a new hull lands on the berth: it drops in and settles (the strip's scrub flicks through them) */
${SL} > .sf-save-stage.is-landing > .k-stage__poster { animation:sf-save-land .62s cubic-bezier(.2, 1.3, .4, 1) both, sf-save-hull-ride 9s ease-in-out .62s infinite alternate; }
@keyframes sf-save-land { from { translate:0 -26px; opacity:.15; } to { translate:0 0; opacity:1; } }
/* the hull rides its berth: a slow breath on the compositor, still under reduced motion */
@keyframes sf-save-hull-ride { from { transform:translateY(0); } to { transform:translateY(-7px); } }
html.sf-reduce-motion ${SL} > .sf-save-stage > .k-stage__poster, html.sf-reduce-motion ${SL} > .sf-save-stage.is-landing > .k-stage__poster { animation:none; }
${SL} > .sf-save-stage > .sf-save-vacant { left:0 !important; right:0 !important; top:0; bottom:0; }
${SL} > .sf-save-stage > .sf-save-vacant .dp-mark { display:none; }
${SL} > .sf-save-stage > .sf-save-vacant::before { display:none; }
/* no hull on file: the word stands on the open berth's floor */
${SL} > .sf-save-stage > .sf-save-vacant > .sf-save-vacant__word { position:absolute; left:50%; top:76%; transform:translate(-50%, -50%); white-space:nowrap;
  ${LABEL} font-size:max(13px, calc(12.5px * var(--sv))); letter-spacing:.1em; color:rgb(${BONE} / .9); text-shadow:0 1px 0 rgb(0 0 0 / .55), 0 0 18px rgb(255 244 222 / .18); }

/* ---- the filmstrip: frames on their stations along the rail ---- */
${SL} > .k-hang { grid-area:hang; position:relative; min-height:0; height:calc(214px * var(--sv)); margin:0; padding:0 !important; overflow:visible !important;
  -webkit-mask-image:none !important; mask-image:none !important; ${PLAIN} }
${SL} .orr-film__list > .k-row.sf-slot { display:grid !important; grid-template-columns:minmax(0, 1fr); grid-template-areas:"frame" "label" "num";
  column-gap:10px; row-gap:0; align-items:start; padding:0 !important; min-height:0 !important; height:auto !important; ${PLAIN}
  cursor:pointer; text-align:center; color:rgb(${BONE}); outline:none !important; }
${SL} .orr-film__list > .k-row.sf-slot::before, ${SL} .orr-film__list > .k-row.sf-slot::after { display:none !important; content:none !important; translate:none !important; scale:none !important; }
  /* the name and its badges ride one inline run with no whitespace between them — without an
     anywhere-wrap a long word + "· CURRENT" is a single unbreakable chunk that overflow:visible
     prints over the neighbouring station's words (D249). The wrap is inherited by both. */
${SL} .orr-film__list > .k-row.sf-slot > div { grid-area:label; min-width:0; overflow-wrap:anywhere; }
${SL} .orr-film__list > .k-row.sf-slot > .k-row__num { grid-area:num; justify-self:center; margin-top:calc(4px * var(--sv)); }
${SL} .sf-slot-frame { grid-area:frame; position:relative; display:block; height:calc(92px * var(--sv)); margin:0 0 calc(22px * var(--sv));
  transform-origin:50% 100%; opacity:.88; transition:transform .32s cubic-bezier(.2, 1.3, .4, 1), opacity .2s linear; }
${SL} .sf-slot-frame.is-empty { height:max(30px, calc(38px * var(--sv))); opacity:.94; filter:brightness(1.08); }
${SL} .sf-slot-berth { position:absolute; left:50%; bottom:0; width:min(176px, 78%); height:max(26px, calc(32px * var(--sv))); transform:translateX(-50%);
  background:${BERTH_STATION} center / 100% 100% no-repeat; pointer-events:none; }
${SL} .sf-slot-frame > img { position:absolute; left:4%; top:0; width:92%; height:calc(100% - max(10px, calc(13px * var(--sv)))); object-fit:contain; object-position:50% 100%;
  opacity:.84; filter:saturate(.8) brightness(.92); transition:opacity .2s linear, filter .2s linear; pointer-events:none; user-select:none; }
${SL} .sf-slot-frame.is-filed::after { content:""; position:absolute; left:50%; top:38%; width:18px; height:18px; margin:-9px 0 0 -9px; border-radius:50%;
  box-shadow:inset 0 0 0 2px rgb(${BONE} / .42); }
/* Dock-rail: the slot under the Hand stands up, lit on its berth; the pointer lifts what it is over */
${SL} .orr-film__list > .k-row.sf-slot:hover .sf-slot-frame { opacity:1; transform:translateY(-5px); }
${SL} .orr-film__list > .k-row.sf-slot:hover .sf-slot-frame > img { opacity:1; }
${SL} .orr-film__list > .k-row.sf-slot[aria-selected="true"] .sf-slot-frame { opacity:1; transform:translateY(-4px) scale(1.08); }
${SL} .orr-film__list > .k-row.sf-slot[aria-selected="true"] .sf-slot-frame > img { opacity:1; filter:none; }
${SL} .orr-film__list > .k-row.sf-slot[aria-selected="true"] .sf-slot-frame::before { content:""; position:absolute; left:8%; right:8%; bottom:-10px; height:max(40px, calc(52px * var(--sv)));
  z-index:-1; pointer-events:none; background:radial-gradient(closest-side, rgb(255 244 222 / .2), rgb(255 244 222 / .07) 60%, transparent); }
html.sf-reduce-motion ${SL} .sf-slot-frame { transition:none; }
${SL} .orr-film__list .k-row__name.sf-slot-name { ${LABEL} display:inline; font-size:max(13px, calc(12.5px * var(--sv))) !important; letter-spacing:.04em !important; line-height:1.3;
  color:rgb(${BONE} / .86) !important; white-space:normal; overflow:visible; text-overflow:clip; text-shadow:0 1px 0 rgb(0 0 0 / .5); }
${SL} .orr-film__list .k-row.empty .k-row__name.sf-slot-name { color:rgb(${BONE} / .82) !important; }
${SL} .orr-film__list > .k-row[aria-selected="true"] .k-row__name.sf-slot-name { color:rgb(250 247 240) !important; }
${SL} .orr-film__list .sf-slot-badges { display:inline !important; margin:0 !important; padding:0 !important; vertical-align:baseline !important; }
${SL} .orr-film__list .sf-slot-badge { display:inline !important; vertical-align:baseline !important; margin:0 0 0 .5em !important; padding:0 !important; }
${SL} .orr-film__list .sf-slot-badge:not(.sf-slot-badge--calm)::before { content:"·"; margin-right:.5em; color:rgb(${BONE} / .56); }
${SL} .orr-film__list .sf-slot-badge { ${LABEL} font-size:max(12px, calc(11px * var(--sv))); letter-spacing:.06em; color:rgb(${BONE} / .68) !important; text-shadow:none !important; }
${SL} .orr-film__list .sf-slot-badge--calm { display:none !important; }
${SL} .orr-film__list .sf-slot-badge--you { color:rgb(${BONE} / .86) !important; }
${SL} .orr-film__list .sf-slot-badge--foe { color:var(--dp-danger-hot, #ff7a5c) !important; }
${SL} .orr-film__list .k-row__sub.sf-slot-sub { ${BODY} margin-top:calc(3px * var(--sv)); font-size:max(12px, calc(12.5px * var(--sv))) !important; line-height:1.32; color:rgb(${BONE} / .7) !important;
  white-space:normal !important; overflow:visible !important; text-overflow:clip !important; overflow-wrap:anywhere; }
${SL} .orr-film__list .k-row.empty .k-row__sub.sf-slot-sub { color:rgb(${BONE} / .8) !important; }
${SL} .orr-film__list .k-row__num { font-family:var(--dp-face-numeral, "Archivo"); font-stretch:100%; font-variation-settings:"wght" 520, "wdth" 100; font-weight:520;
  font-size:max(12px, calc(13px * var(--sv))) !important; line-height:1.3; color:var(--dp-phos, rgb(223 238 255)) !important; text-shadow:none !important; white-space:nowrap; }

/* ---- the way back: ‹ BACK + ESC keycap (settings foot rail), Export/Import stay › verbs ---- */
${SL} > .k-foot { grid-area:foot; display:flex !important; flex-direction:row; align-items:center; gap:calc(34px * var(--sv)); margin:0; padding:0 !important; ${PLAIN} }
${SL} > .k-foot .k-word { ${PLAIN} ${LABEL} display:inline-flex !important; align-items:center; min-height:0 !important; min-width:0 !important; height:auto !important; width:auto !important;
  padding:6px 0 !important; margin:0 !important; font-size:max(12px, calc(11px * var(--sv))) !important; letter-spacing:.18em !important; color:rgb(246 241 230) !important; text-shadow:0 1px 0 rgb(0 0 0 / .5); }
${SL} > .k-foot .k-word:not(.sf-back)::before { all:unset !important; content:"›" !important; margin-right:.7em !important; color:rgb(${BONE} / .6) !important; }
${SL} > .k-foot .k-word:not(.sf-back)::after { display:none !important; content:none !important; }
${SL} > .k-foot .k-word.sf-back { all:unset !important; box-sizing:border-box !important; cursor:pointer !important; display:inline-flex !important; align-items:baseline !important; gap:0 !important;
  padding:10px 0 12px !important; ${LABEL_I} font-size:max(12px, calc(13.5px * var(--sv))) !important; letter-spacing:.22em !important; color:rgb(255 253 248) !important;
  background:linear-gradient(0deg, rgb(${BONE} / .28) 0 1.5px, transparent 1.5px) 0 100% / 120px 100% no-repeat !important; text-shadow:none !important; }
${SL} > .k-foot .k-word.sf-back::before { all:unset !important; content:"‹" !important; margin-right:12px !important; font-size:15px !important; color:rgb(${BONE} / .6) !important; }
${SL} > .k-foot .k-word.sf-back::after { all:unset !important; content:"ESC" / "" !important; display:inline-block !important; margin-left:16px !important; padding:3px 7px 4px !important;
  ${LABEL_I} font-size:max(12px, calc(11px * var(--sv))) !important; letter-spacing:.06em !important; line-height:1 !important;
  color:rgb(${BONE} / .9) !important; background:rgb(${BONE} / .1) !important; border:1px solid rgb(${BONE} / .5) !important; border-radius:3px !important;
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .35) !important; vertical-align:baseline !important; }
${SL} > .k-foot .k-word:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${SL} > .k-foot .k-word:focus-visible { outline:2px solid rgb(${BONE}) !important; outline-offset:2px; background:rgb(${BONE} / .12) !important; }
${SL} > .k-foot .k-word.sf-back:is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; }

/* ---- a short screen: the reading tightens so the whole page stands above the foot ---- */
@media (max-height:820px) {
  ${SL} .sf-save-ledger .sf-slot-card-title { font-size:calc(38px * var(--sv)); }
  ${SL} .sf-fact-n { font-size:calc(58px * var(--sv)); }
  ${SL} .sf-ledger-facts { row-gap:calc(8px * var(--sv)); margin-top:0 !important; }
  ${SL} .sf-save-ledger .sf-save-portrait { margin-top:0; }
  ${SL} .sf-ledger-k { letter-spacing:.12em; white-space:nowrap; }
  ${SL} .sf-ledger-line { padding:calc(2px * var(--sv)) 0; }
  ${SL} .sf-ledger-line .k-sentence { font-size:max(12.5px, calc(13.5px * var(--sv))); line-height:1.3; }
  ${SL} > .k-stage__foot.sf-save-ledger { gap:5px; padding-top:calc(10px * var(--sv)) !important; padding-bottom:calc(12px * var(--sv)) !important; }
  ${SL} > .k-hang { height:calc(226px * var(--sv)); }
  ${SL} .sf-save-ledger .sf-save-actions { margin-top:4px; }
  ${SL} { row-gap:clamp(8px, 1.4vh, 30px) !important; padding-bottom:clamp(16px, 2.6vh, 84px) !important; }
}
/* 1200+ wide, 561+ tall is the one layout where a filed station shows its whole caption: the frame and its
   margin (114 * --sv), a name to three lines, the badge line, the save's line to three lines and its credits
   (140px: their type floors hold from 720p up). At 214 * --sv (226 under 821) the caption printed past the
   row — level with EXPORT / IMPORT at 1920x1080, its line under BACK and its credits on the foot's row at
   1280x720. The row holds it; the hull's stage gives the difference. Narrower and shorter windows show a
   name and credits only (the bands below). */
@media (min-width:1200px) and (min-height:561px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-hang { height:calc(114px * var(--sv) + 140px); }
  /* a longer caption (a five-line name) ends in an ellipsis inside its card; the reading carries the chosen save in full */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot > div { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:7; overflow:hidden; }
}
/* UI polish: the reading runs the full height of the left column and the filmstrip stands under the
   hull only, so LOAD, the name field and the hull record never print over the strip's berths (they
   did at 960, 1280 and 1920). Desktop only; the phone has its own stack. */
html:root:not([data-sf-mobile="1"]) ${SLD} { grid-template-areas:"title stage" "page stage" "page hang" "foot foot" !important; }
/* ui-polish-79: the hull record's key column fits its longest key (RAP SHEET ran into "Clean" at 761–1280) */
html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-line { grid-template-columns:max(96px, calc(104px * var(--sv))) minmax(0, 1fr); }
/* ui-polish-95: to 1199 (was 1100). At 1101–1199 the reading fell to ~300px: DELETE dropped under LOAD, SAVED wrapped
   and QUICK's CURRENT ran into SLOT 1 ("CURRENTSLOT 1"). */
@media (max-width:1199px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { grid-template-columns:minmax(356px, 38%) minmax(0, 1fr) !important; column-gap:28px !important; }
  /* the context line (QUICK SAVE · CURRENT · FLOWN 20 DAYS AGO) fits the column on one line */
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { font-size:12px; letter-spacing:.12em; }
  /* a ~95px frame: the badge (CURRENT) takes its own line instead of running into the next slot */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badges { display:block !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { margin:0 !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge:not(.sf-slot-badge--calm)::before { content:none; }
}
/* ui-polish-102: the deckplate's old ≤1100 stack hid the hull (and the vacant word), but the orrery keeps the hull beside
   the reading down to 791 (the stacked band hides the whole stage), so 791–1100 showed an empty berth ring. They come back. */
@media (max-width:1100px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} > .sf-save-stage > :is(.k-stage__poster, .k-world--stage) { display:block; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .sf-save-stage.is-vacant > .sf-save-vacant { display:grid; }
}
/* ui-polish-100: at 1200–1599 the reading column is ~360px, so the context line at .2em tracking broke
   "QUICK SAVE · CURRENT · / FLOWN 9/22/2026" onto two lines at 1280×720. It closes up to .06em (headroom for "FLOWN 29 DAYS AGO") and reads on one line. */
@media (min-width:1200px) and (max-width:1599px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { letter-spacing:.06em; }
}
/* ≤860px-wide desktop: the strip under the hull is ~300–390px for five stations, so a slot's name,
   badge and line set smaller and tighter and neighbouring words keep a gap (at 761 they touched) */
@media (max-width:860px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__name.sf-slot-name { font-size:12px !important; letter-spacing:.08em !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { font-size:12px; letter-spacing:.1em; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__sub.sf-slot-sub { font-size:12px !important; line-height:1.25; }
}
/* 960×540-class frames: the credits numeral steps down and the hull
   record reads in two columns, so LOAD stands clear above EXPORT / IMPORT / BACK */
/* ui-polish-95: any width (was ≤1100). Above 1100 at 461–640 tall the name field and LOAD ran into EXPORT / IMPORT. */
/* To 760 tall (was 640): at 641–760 the one-column record is taller than the page on a save with a two-line
   rap sheet, and the card ran under EXPORT / IMPORT / BACK (bench save-load 1280x720: 13px). The two-up record
   clears them by 11px there; from 761 the one-column record fits again. */
@media (max-height:760px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-n { font-size:calc(48px * var(--sv)); }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-save-portrait { display:grid; grid-template-columns:max-content minmax(0, 1fr) max-content minmax(0, 1fr);
    column-gap:6px; row-gap:5px; align-items:baseline; margin-bottom:4px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-head { grid-column:1 / -1; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line { display:contents; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line:nth-of-type(even) > .sf-ledger-k { padding-left:8px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait .sf-ledger-k { letter-spacing:.08em; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait .sf-ledger-line .k-sentence { font-size:12px; line-height:1.3; }
  /* ui-polish-79: LOAD printed over EXPORT at 960×540. The record's last, unpaired line (GRUDGE) takes the whole
     row instead of wrapping in half of it, and the context line closes up so it reads on one line */
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line:nth-of-type(odd):nth-last-of-type(1) > :not(.sf-ledger-k) { grid-column:2 / -1; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { letter-spacing:.05em; }
}
/* UI polish (ui-polish-63): a very short desktop (≤1100 × ≤460: 844×390, 801×390, 900×420, 1024×440).
   The reading ran ~80px past the foot, so LOAD / SAVE HERE / DELETE and the name field fell off the
   frame and the hull record printed through EXPORT / IMPORT. The way back moves under the filmstrip
   (the right column), the reading takes the left column's full height, and its type steps down:
   credits read on one line, the name field sits beside its label, the hull record runs tighter. */
/* ui-polish-95: any width ≤460 tall (was ≤1100), and 941+ wide up to 520 tall. Wider short windows printed
   EXPORT over RAP SHEET with LOAD off the frame (1150–1920 × 440, 1150–1920 × 500). */
/* ui-polish-96: to 560 tall from 861 wide (was 941+ × ≤520). 1200–1239 × 521–539 (left over from 1200–1600 × 521–560)
   printed LOAD over EXPORT and buried EXPORT / IMPORT / BACK, and at 861–940 × 461–560 the foot sat under the name
   field and LOAD, so none of the three took a click. */
/* ui-polish-97: from 791 wide (was 861) to 560 tall. 791–860 × 461–~500 sat side by side with the name field over
   EXPORT / IMPORT (860×461) and LOAD over EXPORT (860×480), and EXPORT / IMPORT / BACK took no click. */
@media (max-height:460px), (min-width:791px) and (max-height:560px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { padding-top:10px !important; padding-bottom:12px !important; row-gap:6px !important;
    grid-template-rows:auto minmax(0, 1fr) auto auto !important;
    grid-template-areas:"title stage" "page stage" "page hang" "page foot" !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-title { font-size:34px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-emph { margin-top:4px; font-size:13px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-stage__foot.sf-save-ledger { gap:4px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-card-title { font-size:26px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-detail { font-size:12.5px; line-height:1.3; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-facts { row-gap:5px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-fact--figure { display:flex; align-items:baseline; gap:14px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-fact--figure dd { margin:0; gap:8px; align-items:baseline; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-n { font-size:28px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-u { padding-bottom:0; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-fact dd { margin-top:2px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-save-portrait { row-gap:2px; margin-bottom:0; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-head { margin-bottom:0; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-label { grid-template-columns:auto minmax(0, 1fr); align-items:baseline; column-gap:14px; width:min(34ch, 100%) !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-label > .k-input { padding:2px 0; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-save-actions { margin-top:2px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-actions .k-word.orr-lampkey { min-height:32px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-foot { align-self:end; gap:26px; padding-top:4px !important; }
  /* review: type floor in this band. The strip's name / badge / line and the context line were 9-10.5px
     (the <=860 and <=1100 rules); 12px here. A live save's line under its berth ran ~6 lines, down through
     EXPORT and off the frame: a filed berth shows its name and credits only (the reading on the left
     carries the whole line for the selected save); an empty berth keeps "Empty slot". */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__name.sf-slot-name { font-size:12px !important; letter-spacing:.04em !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { font-size:12px; letter-spacing:.04em; }
  /* D249: a long pilot name now wraps anywhere inside its column, so a filed berth's words run
     longer at this height — the etched badges go the way of the sub line (the ledger's context
     already reads CURRENT / LATEST / RECOVERY for the selected save) or they pushed the credits
     numeral over the foot verbs. */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .sf-slot-badges { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__sub.sf-slot-sub { font-size:12px !important; line-height:1.25; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__sub.sf-slot-sub { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { font-size:12px; letter-spacing:.03em; }
  /* the labels whose max(10px, …) floor bottoms out at this --sv: CREDITS / SECTOR / PLAYED / SAVED, HULL RECORD,
     SCARS / TITLES / …, CR, the slot's credits, the small verbs, EXPORT / IMPORT and the ESC chip */
  html:root:not([data-sf-mobile="1"]) ${SLD} :is(.sf-ledger-fact dt, .sf-ledger-head, .sf-ledger-k) { font-size:12px; letter-spacing:.06em; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .sf-save-stage > .sf-save-vacant > .sf-save-vacant__word { font-size:12px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-u { font-size:12px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__num { font-size:12px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-actions .k-word.sf-save-verb,
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-foot .k-word:not(.sf-back) { font-size:12px !important; letter-spacing:.14em !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-foot .k-word.sf-back::after { font-size:12px !important; letter-spacing:.14em !important; }
  /* review: after a re-save the context line runs three lines ("… PREVIOUS GENERATION KEPT (FILED EARLIER
     TODAY)") and LOAD / SAVE HERE / DELETE fell ~20px off the frame at 801-844x390. The record's last, unpaired
     line (GRUDGE) takes the whole row instead of wrapping in half of it, and the top padding gives back 6px (16 -> 10). */
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line:nth-of-type(odd):nth-last-of-type(1) > :not(.sf-ledger-k) { grid-column:2 / -1; }
}
/* ui-polish-301: 461–560 tall from 791 wide (960×540) the band above gave LOAD a 10px top margin, so the
   title hugged the frame edge while the left column kept ~150px spare under the reading. It takes back a real
   margin there; the ≤460 band keeps its 10px. */
@media (min-width:791px) and (min-height:461px) and (max-height:560px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { padding-top:clamp(20px, 4.4vh, 26px) !important; row-gap:8px !important; }
}
/* ui-polish-303: 1200–1279 wide up to 560 tall (1200×560) the reading column is ~365px and the actions' 30px
   tracked gap pushed DELETE onto its own line under LOAD. The three keys close up to a 16px gap and hold one row. */
@media (min-width:1200px) and (max-width:1279px) and (max-height:560px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-actions > .k-words { column-gap:16px !important; }
}
/* ui-polish-97: 791–860 in the short band, QUICK's CURRENT badge (~64px) ran past its ~62px station into SLOT 1
   and its credits (closing its tracking was not enough). The badge steps aside there: the reading's context line
   carries it ("QUICK SAVE · CURRENT · …"). */
@media (min-width:791px) and (max-width:860px) and (min-height:461px) and (max-height:560px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { display:none !important; }
}
/* UI polish (ui-polish-68): a narrow desktop window (≤760 wide, not a phone). The reading's 356px floor
   left the hull and its filmstrip a 0–300px column, so at 390–700 the strip vanished or its five slot
   names printed on top of each other. The page stacks instead: title, reading, then the filmstrip across
   the full width, the way back along the foot. The hull's own berth steps aside (each slot's frame on
   the strip still shows its hull); a filed slot shows its name and credits (the reading carries its line).
   Review: at 740–760 a short window (≤460 tall) keeps the reviewed one-screen short-desktop layout above (bench
   clean there on master; stacking pushed the strip and the way back below the fold).
   ui-polish-79: 761–790 above 460 tall and 791–860 at 750+ tall stack too. Side by side, the ~300px strip ran
   CURRENT into SLOT 1 and the two saves' credits together up to ~790 wide; 791–860 × 461–749 still fits side by
   side on one screen (the stack needs ~746px), and every ≤460-tall window keeps the short-desktop page. */
@media (max-width:739px), (max-width:790px) and (min-height:461px), (max-width:860px) and (min-height:750px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { padding:28px 24px clamp(18px, 3.4vh, 35px) !important; row-gap:10px !important;
    grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:max-content max-content minmax(max-content, 1fr) max-content !important;
    grid-template-areas:"title" "page" "hang" "foot" !important; overflow-x:hidden !important; overflow-y:auto !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .sf-save-stage { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-stage__foot.sf-save-ledger { max-width:520px !important; }
  /* the stacked page tightens so the strip has its own band above the foot on a ~844-tall window */
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-title { font-size:calc(58px * var(--sv)) !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-n { font-size:calc(46px * var(--sv)); }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-u { padding-bottom:calc(5px * var(--sv)); }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-k { letter-spacing:.12em; white-space:nowrap; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { letter-spacing:.06em; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-hang { align-self:end; height:auto; min-height:168px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__sub.sf-slot-sub { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__name.sf-slot-name { letter-spacing:.04em !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { letter-spacing:.04em; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__num { white-space:normal; }
}
/* ui-polish-451: at 360–399 wide each station is ~51–57px and a filed slot's "42,150 CR" (~58px) broke under
   its own numeral, the CR orphaned on a second line. Below 400 the figure sets on Archivo's 88 width (~51px),
   so it reads as one figure; from 400 wide the stations hold the 100-width figure and keep it. At 320–340
   (~43–47px stations) the condensed figure still wraps its CR: the 12px type floor rules out a smaller size. */
@media (max-width:399px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__num { font-variation-settings:"wght" 520, "wdth" 88; }
}
/* ui-polish-98: the stacked page at 641–790 × 461–749 (narrower and ≤460-tall windows keep their own rules) runs ~630–710px, so on a
   790×461–561 window EXPORT / IMPORT / BACK and 12–15 lines sat under the fold until the page was scrolled, and a
   probe at the frame took no click on them. The way back moves up beside the title (top right), so the three are on
   screen and take a click without a scroll and nothing scrolls under a pinned bar (#516's first cut pinned it to the foot,
   which covered LOAD at 461 tall and the strip's labels at 500). */
@media (min-width:641px) and (max-width:790px) and (min-height:461px) and (max-height:749px) {
  /* the way back rides the title's row (top right), so it is on screen without a scroll and nothing scrolls under it */
  html:root:not([data-sf-mobile="1"]) ${SLD} { padding-top:12px !important; row-gap:6px !important;
    grid-template-columns:minmax(0, 1fr) auto !important; grid-template-rows:max-content max-content minmax(max-content, 1fr) !important;
    grid-template-areas:"title foot" "page page" "hang hang" !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-title { font-size:34px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-emph { margin-top:4px; margin-bottom:8px; font-size:13px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-stage__foot.sf-save-ledger { gap:4px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-foot { align-self:start; justify-self:end; gap:22px; padding-top:4px !important; }
}
/* ui-polish-92: from 791 (the stack's edge) to ~940 wide above 460 tall the strip sits beside the reading with
   ~67-80px stations: QUICK's CURRENT ran into SLOT 1 and each filed save's line broke mid-word ("Adventur /
   e·Hitch") down to six lines, its credits off the frame at 861x600. A filed station shows its name and credits
   only (the reading carries the selected save's line, as in the stacked and short bands); the badge closes up. */
@media (min-width:791px) and (max-width:860px) and (min-height:461px) and (max-height:749px), (min-width:861px) and (max-width:940px) and (min-height:461px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__sub.sf-slot-sub { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row__name.sf-slot-name { letter-spacing:.04em !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { letter-spacing:.02em; }
  /* ui-polish-302: at 860×500 a long filed name still broke inside a word ("RECOVE / RY") over five lines;
     it breaks between words with closer tracking, as it does from 941 (ui-polish-264) and under 640 */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot:not(.empty) > div { overflow-wrap:normal; margin:0 -6px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__name.sf-slot-name { letter-spacing:0 !important; }
}
/* ui-polish-95: 941–1199 wide above 460 tall, the ~100px stations still ran a filed save's line to four or five
   ragged lines ("Adventure· / Hitch·Helios / Prime·1h / 12m played"), and at ~1000 the context line broke
   FLOWN 29 DAYS AGO onto a second line. The 791–940 treatment carries on: a filed station shows its name and
   credits (the reading carries the selected save's line), and the context line closes up to one line. */
@media (min-width:941px) and (max-width:1199px) and (min-height:461px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__sub.sf-slot-sub { display:none !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-context { letter-spacing:.05em; }
  /* ui-polish-264: at 960 a long filed name still broke inside a word ("RECOVER / Y") over five lines;
     it breaks between words with closer tracking, as it does under 640 */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot:not(.empty) > div { overflow-wrap:normal; margin:0 -6px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__name.sf-slot-name { letter-spacing:0 !important; }
}
/* 941–1199 × 561–640 (1024×640, 1024×600): the reading ran 24–60px into the foot (its face cut through Export,
   Import and Back), and the chosen station's long name ("Campaign 1 · Black Flag public recovery") ran four
   lines past its focus box's sides and down beside ESC. As in the short band, the way back moves under the
   filmstrip (the right column) so the reading has the left column's full height (below 620 tall its display
   type and gaps also close up); a filed station's name keeps inside its frame (no borrowed margin) and stops at three lines,
   with the full title in the reading's Name field. */
@media (min-width:941px) and (max-width:1199px) and (min-height:561px) and (max-height:640px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { grid-template-rows:auto minmax(0, 1fr) auto auto !important;
    grid-template-areas:"title stage" "page stage" "page hang" "page foot" !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-foot { align-self:end; gap:26px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot:not(.empty) > div { margin:0; padding:0 2px; box-sizing:border-box; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__name.sf-slot-name {
    display:-webkit-box !important; -webkit-box-orient:vertical !important; -webkit-line-clamp:3 !important; line-clamp:3 !important;
    overflow:hidden !important; text-overflow:ellipsis !important; font-size:12px !important; line-height:1.25 !important; }
}
@media (min-width:941px) and (max-width:1199px) and (min-height:561px) and (max-height:620px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-stage__foot.sf-save-ledger { gap:5px; padding-top:calc(12px * var(--sv)) !important; padding-bottom:calc(12px * var(--sv)) !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-slot-card-title { font-size:calc(34px * var(--sv)); min-height:0 !important; padding-block:2px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-n { font-size:calc(40px * var(--sv)); }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-facts { row-gap:4px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-save-portrait { row-gap:3px; }
}
/* ui-polish-183/186: a narrow desktop window (≤640 wide, up to the 641 band) gives each strip station ~68-90px,
   so a long filed name broke mid-word ("RECOV / ERY") or ran four lines with CURRENT and its credits into
   EXPORT / IMPORT (561-599 still overlapped). A filed station breaks its name between words, not inside them,
   with closer tracking, and the badge steps aside (the context line carries CURRENT), so it ends above the foot.
   ui-polish-420: even with word breaks, a pilot-authored long title (D249 "Black Flag public recovery") still
   stacked four lines under the pedestal at 390×844. Clamp the filmstrip label to two lines with an ellipsis;
   the ledger NAME field keeps the full title. */
@media (max-width:640px) {
  /* Borrow ~18px per side past the ~60px station pitch so two clamped lines can hold a readable
     title ("BLACK FLAG / PUBLIC RECOV…") instead of a one-word ellipsis; overflow stays hidden so
     neighbours do not collide, and the ledger NAME field still carries the full pilot title. */
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot:not(.empty) > div {
    overflow-wrap:normal; margin:0 -18px; width:calc(100% + 36px); max-width:none; overflow:hidden; box-sizing:border-box; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-hang { margin-bottom:34px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__name.sf-slot-name {
    display:-webkit-box !important; -webkit-box-orient:vertical !important; -webkit-line-clamp:2 !important; line-clamp:2 !important;
    overflow:hidden !important; text-overflow:ellipsis !important; white-space:normal !important;
    letter-spacing:0 !important; line-height:1.25 !important; max-width:100%; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .sf-slot-badges { display:none !important; }
}
/* A phone held sideways (740–940 × ≤460, 844×390): the chosen station's long name broke inside its words
   ("CAMPAI / GN 1 · BLACK / FLAG / PUBLIC / RECOVER / Y"), stood seven lines tall in its focus box and ran
   down through Export. It breaks between words in condensed type and stops at two lines, as the phone layout does;
   the reading's Name field keeps the full title. */
@media (min-width:740px) and (max-width:940px) and (max-height:460px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot:not(.empty) > div {
    overflow-wrap:normal; margin:0; padding:0; max-width:none; overflow:visible; box-sizing:border-box; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__name.sf-slot-name {
    display:-webkit-box !important; -webkit-box-orient:vertical !important; -webkit-line-clamp:2 !important; line-clamp:2 !important;
    overflow:hidden !important; text-overflow:ellipsis !important; white-space:normal !important; overflow-wrap:normal !important;
    word-break:normal !important; hyphens:auto; letter-spacing:0 !important; line-height:1.2 !important; max-width:100%;
    font-size:12px !important; font-stretch:75%; font-variation-settings:"wdth" 75, "wght" 650; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list > .k-row.sf-slot > .k-row__num {
    font-size:12px !important; letter-spacing:0 !important; font-stretch:75%; font-variation-settings:"wdth" 75, "wght" 560; white-space:nowrap; }
}
/* review: a narrow and short window (≤739 × ≤460) stacks too; the title keeps the short-desktop size so LOAD stays above the fold */
@media (max-width:739px) and (max-height:460px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} { padding-top:10px !important; row-gap:6px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} > .k-title .k-t-title { font-size:34px !important; }
}
/* ≤520 wide and short: the hull record's two-up grid (the ≤640-tall rule) split "No yard repairs" in a
   ~90px cell; one line per record reads cleanly, and the page scrolls to the strip and the foot */
@media (max-width:520px) and (max-height:640px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-ledger .sf-save-portrait { display:flex; flex-direction:column; row-gap:0; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line { display:grid; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-save-portrait > .sf-ledger-line:nth-of-type(even) > .sf-ledger-k { padding-left:0; }
}
/* ui-polish-310: a phone-width page from 821 to 899 tall (390×844, 393×852, 412×890) kept the roomy reading: the
   short-screen tightening above stops at 820, so the stacked page ran ~895px and scrolled ~50px before EXPORT /
   IMPORT / BACK showed (the bench cut them in half at the fold). The same tightening reads the whole page, foot
   included, on one screen; 900 and taller keep the roomy page, 820 and shorter already had this. */
@media (max-width:520px) and (min-height:821px) and (max-height:899px) {
  ${SL} .sf-save-ledger .sf-slot-card-title { font-size:calc(38px * var(--sv)); }
  ${SL} .sf-ledger-facts { row-gap:calc(8px * var(--sv)); margin-top:0 !important; }
  ${SL} .sf-save-ledger .sf-save-portrait { margin-top:0; }
  ${SL} .sf-ledger-line { padding:calc(2px * var(--sv)) 0; }
  ${SL} .sf-ledger-line .k-sentence { font-size:max(12.5px, calc(13.5px * var(--sv))); line-height:1.3; }
  ${SL} > .k-stage__foot.sf-save-ledger { gap:5px; padding-top:calc(10px * var(--sv)) !important; padding-bottom:calc(12px * var(--sv)) !important; }
  ${SL} .sf-save-ledger .sf-save-actions { margin-top:4px; }
}
/* 1200–1500 at 720p (768p for the station line): the reading ran 13px into the foot (its face's edge cut through Export and Import),
   and the chosen station's caption (name, badge, the save's line, credits) ran off the screen's bottom
   under its focus box. The hero numeral and the ledger's lines close up so the reading ends above the
   foot; a filed station's line retires as it does at 941–1199 (the reading beside it already says
   where, who and how long for the chosen save). */
@media (min-width:1200px) and (max-width:1500px) and (max-height:760px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-fact-n { font-size:calc(48px * var(--sv)); }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-facts { row-gap:4px; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .sf-ledger-line { padding:1px 0; }
}
@media (min-width:1200px) and (max-width:1500px) and (max-height:800px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .k-row:not(.empty) .k-row__sub.sf-slot-sub { display:none !important; }
}
/* UI polish: at ~1080p the empty-state type reads larger without per-rule bumps; 720p unchanged */
@media (min-width:1800px) and (min-height:1000px) and (max-width:2199px) { ${SL} { zoom:1.12; } }
/* 1200–1500: a slot caption is ~145px wide, so "BLACK FLAG PUBLIC RECOVERY · CURRENT" wrapped with its
   separator dot stranded at the start of the last line. The badge takes its own line (as it already
   does under 1200) and the dot retires with it. */
@media (min-width:1200px) and (max-width:1500px) {
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badges { display:block !important; margin-top:2px !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge { margin:0 !important; }
  html:root:not([data-sf-mobile="1"]) ${SLD} .orr-film__list .sf-slot-badge:not(.sf-slot-badge--calm)::before { content:none; }
}
@media (forced-colors: active) {
  ${SL} .sf-slot-frame { background:none; border:1px solid CanvasText; }
  ${SL} .orr-film__list > .k-row[aria-selected="true"] { outline:2px solid Highlight !important; }
}
`;


const GO = 'html body #screens > .k-screen.sf-gameover.orr-gameover.orr-gameover';
/** Light rays cooled to red: a dozen soft shafts at uneven bearings and weights (never a regular sunburst). */
const RAY_WEDGES = [[8, 2.4, .11], [31, 1.7, .07], [52, 3, .1], [79, 1.9, .065], [104, 2.6, .11], [131, 1.6, .06],
  [158, 3.2, .09], [190, 2.1, .075], [217, 2.8, .11], [248, 1.8, .065], [279, 3, .1], [318, 2.2, .085]];
const RAYS = 'conic-gradient(from 0deg, ' + RAY_WEDGES.map(([a, w, k]) =>
  `transparent ${(a - w * 1.6).toFixed(1)}deg, rgb(255 96 72 / ${k}) ${a}deg, transparent ${(a + w * 1.6).toFixed(1)}deg`).join(', ') + ')';
const GAME_OVER = `
/* ---- the report on the left, the career ring on the right; the rays behind both ---- */
${GO} { --sv:var(--k-s, 1); --r:calc(210px * var(--sv));
  padding:clamp(28px, 5.4vh, 112px) clamp(40px, 5vw, 128px) clamp(20px, 3.4vh, 72px) !important;
  grid-template-columns:minmax(0, 1fr) auto !important;
  grid-template-rows:minmax(0, 1.5fr) auto auto auto minmax(0, .5fr) auto !important;
  grid-template-areas:". recap" "title recap" "stage recap" "foot recap" ". recap" "tape tape" !important;
  column-gap:clamp(32px, 4vw, 110px) !important; row-gap:calc(24px * var(--sv)) !important; }
${GO}.k-screen::before { background:
    radial-gradient(80% 64% at 22% 36%, rgb(118 22 12 / .3), transparent 64%),
    linear-gradient(180deg, rgb(4 5 8 / .8), rgb(4 5 8 / .93)) !important; }
/* light rays cooled to red: two drifting ray fields of unequal period (never a regular sunburst) */
${GO} > .orr-go-rays { position:absolute; left:22%; top:34%; width:260vmax; height:260vmax; margin:-130vmax 0 0 -130vmax; z-index:-1; pointer-events:none;
  background:${RAYS};
  -webkit-mask-image:radial-gradient(circle at 50% 50%, rgb(0 0 0 / .2) 0, #000 6vmax, rgb(0 0 0 / .7) 22vmax, rgb(0 0 0 / .25) 44vmax, transparent 64vmax);
  mask-image:radial-gradient(circle at 50% 50%, rgb(0 0 0 / .2) 0, #000 6vmax, rgb(0 0 0 / .7) 22vmax, rgb(0 0 0 / .25) 44vmax, transparent 64vmax);
  animation:orr-go-rays 300s linear infinite; }
@keyframes orr-go-rays { to { transform:rotate(360deg); } }
html.sf-reduce-motion ${GO} > .orr-go-rays { animation:none; }

/* the verdict: a red kicker, then the cause as the headline in bone */
${GO} > .k-title { grid-area:title; align-self:end; margin:0; padding:0 !important; border:0 !important; max-width:min(1040px, 100%); }
${GO} > .k-title .k-caps { display:flex !important; align-items:center; gap:14px; margin:0 0 calc(14px * var(--sv)) !important; ${LABEL}
  font-size:max(12px, calc(11.5px * var(--sv))) !important; letter-spacing:.26em !important; color:var(--dp-danger-hot, #ff7a5c) !important; text-shadow:0 0 14px rgb(255 80 56 / .35) !important; }
${GO} > .k-title .k-caps::before { content:""; width:calc(34px * var(--sv)); height:2px; background:var(--dp-danger, #ff5038); box-shadow:0 0 8px rgb(255 80 56 / .6); }
${GO} > .k-title .k-t-title { ${DISPLAY} display:block !important; margin:0 !important; padding:0 !important; max-width:17ch; text-wrap:balance;
  font-size:calc(66px * var(--sv)) !important; line-height:.94 !important; letter-spacing:.005em !important;
  color:rgb(246 241 230) !important; -webkit-text-fill-color:currentColor; background:none !important; text-shadow:0 2px 22px rgb(0 0 0 / .55) !important; }
${GO} > .k-title .k-sentence { ${BODY} margin:calc(16px * var(--sv)) 0 0 !important; max-width:64ch; font-size:max(12.5px, calc(15.5px * var(--sv))) !important; line-height:1.45; color:rgb(${BONE} / .86) !important; }
${GO} > .k-title .sf-go-sub { margin-top:calc(6px * var(--sv)) !important; color:rgb(${BONE} / .74) !important; }

/* the recovery receipt as readings: no panel */
${GO} > .k-stage { grid-area:stage; align-self:start; width:auto !important; max-width:min(1040px, 100%) !important; margin:0; padding:0 !important; ${PLAIN} }
${GO} .sf-go-grid { display:flex !important; flex-wrap:wrap !important; gap:calc(14px * var(--sv)) calc(52px * var(--sv)) !important; margin:0 0 calc(16px * var(--sv)) !important; padding:0 !important; background:none !important; }
${GO} .sf-go-grid .k-hero { display:flex; flex-direction:column-reverse; gap:calc(6px * var(--sv)); margin:0; padding:0; min-width:0; }
${GO} .sf-go-grid .k-hero[hidden] { display:none; }
${GO} .sf-go-grid .k-hero__n { ${BODY} font-weight:600 !important; font-size:calc(21px * var(--sv)) !important; line-height:1.15 !important; letter-spacing:0 !important;
  color:var(--dp-phos, rgb(223 238 255)) !important; text-shadow:0 0 12px rgb(143 203 255 / .14) !important; }
${GO} .sf-go-grid .k-hero__n.sf-entity-link { all:unset; ${BODY} font-weight:600; font-size:calc(21px * var(--sv)); line-height:1.15; color:var(--dp-phos, rgb(223 238 255)); cursor:pointer; }
${GO} .sf-go-grid .k-hero__n.sf-entity-link:is(:hover, :focus-visible) { color:#fff; outline:none; text-decoration:underline 1px rgb(${BONE} / .5); text-underline-offset:4px; }
${GO} .sf-go-grid .k-hero__w { ${LABEL} font-size:max(12px, calc(10.5px * var(--sv))) !important; letter-spacing:.18em !important; color:rgb(${BONE} / .66) !important; }
${GO} > .k-stage > .k-sentence { ${BODY} margin:calc(4px * var(--sv)) 0 0 !important; font-size:max(12.5px, calc(14px * var(--sv))) !important; line-height:1.45; color:rgb(${BONE} / .76) !important; max-width:70ch; }
${GO} > .k-stage > .sf-go-recovery { max-width:70ch !important; }
${GO} > .k-stage > .sf-go-recovery.is-receipt { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; white-space:nowrap !important; margin:0 !important; }
${GO} > .k-stage .sf-entity-link { all:unset; color:rgb(246 241 230); cursor:pointer; }

/* restore is the Lamp Key; the other routes are small verbs */
${GO} > .k-foot.sf-go-foot { grid-area:foot; align-self:start; display:flex !important; margin:calc(6px * var(--sv)) 0 0; padding:0 !important; ${PLAIN} }
${GO} .sf-go-foot > .k-words { display:flex !important; flex-direction:row !important; flex-wrap:wrap; align-items:center; gap:calc(12px * var(--sv)) calc(34px * var(--sv)) !important; margin:0; padding:0; background:none !important; }
${GO} .sf-go-foot > .k-words > li { margin:0; padding:0; }
${GO} .sf-go-foot > .k-words > li[hidden] { display:none !important; }
${GO} .sf-go-foot .k-word.orr-lampkey { font-size:max(12.5px, calc(15px * var(--sv))) !important; min-height:calc(46px * var(--sv)) !important; padding:0 calc(32px * var(--sv)) 0 calc(24px * var(--sv)) !important; }
${GO} .sf-go-foot .k-word.sf-go-verb { ${PLAIN} ${LABEL} display:inline-flex !important; align-items:center; min-height:0 !important; min-width:0 !important; height:auto !important; width:auto !important;
  padding:6px 0 !important; font-size:max(12px, calc(11px * var(--sv))) !important; letter-spacing:.18em !important; color:rgb(246 241 230) !important; text-shadow:0 1px 0 rgb(0 0 0 / .5); }
${GO} .sf-go-foot .k-word.sf-go-verb::after { display:none !important; content:none !important; }
${GO} .sf-go-foot .k-word.sf-go-verb::before { all:unset !important; content:"›" !important; margin-right:.7em !important; color:rgb(${BONE} / .6) !important; }
${GO} .sf-go-foot .k-word.sf-go-verb:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }

/* ---- the career ring: the figures on stations round the rim, time flown at the hub ---- */
${GO} > .sf-go-recap { grid-area:recap; align-self:end; position:relative; box-sizing:border-box; margin:0 !important; padding:0 !important; ${PLAIN}
  width:calc(var(--r) * 2 + 330px * var(--sv)); height:calc(var(--r) * 2 + 150px * var(--sv)); }
${GO} > .sf-go-recap::before { content:""; position:absolute; left:50%; top:50%; width:calc(var(--r) * 3.2); height:calc(var(--r) * 3.2); transform:translate(-50%, -50%); z-index:-1; pointer-events:none;
  border-radius:50%; background:radial-gradient(closest-side, rgb(4 6 9 / .78), rgb(4 6 9 / .5) 62%, transparent); }
${GO} .sf-go-recap__title { position:absolute; left:0; right:0; top:0; margin:0 !important; text-align:center; ${LABEL}
  font-size:max(12px, calc(10.5px * var(--sv))) !important; letter-spacing:.3em !important; color:rgb(${BONE} / .7) !important; }
${GO} .sf-go-ring { position:absolute; left:50%; top:50%; width:calc(var(--r) * 2.4); height:calc(var(--r) * 2.4); transform:translate(-50%, -50%); pointer-events:none; }
${GO} .sf-go-ring__svg { width:100%; height:100%; overflow:visible; display:block; }
${GO} .sf-go-ring__ticks { fill:none; stroke:rgb(${BONE} / .42); stroke-width:1.4; vector-effect:non-scaling-stroke; }
${GO} .sf-go-ring__majors { fill:none; stroke:rgb(${BONE} / .72); stroke-width:2.4; stroke-linecap:round; vector-effect:non-scaling-stroke; }
${GO} .sf-go-ring__majors-bloom { fill:none; stroke:rgb(${BONE} / .15); stroke-width:7; stroke-linecap:round; vector-effect:non-scaling-stroke; }
${GO} .sf-go-ring__band { fill:rgb(${BONE} / .07); stroke:none; }
${GO} .sf-go-ring__track { fill:none; stroke:rgb(${BONE} / .26); stroke-width:2; vector-effect:non-scaling-stroke; }
${GO} .sf-go-ring__inner { fill:none; stroke:rgb(${BONE} / .16); stroke-width:1.5; vector-effect:non-scaling-stroke; }
${GO} .sf-go-ring__career { fill:none; stroke:rgb(246 241 230 / .9); stroke-width:1.7; stroke-linecap:round; }
${GO} .sf-go-ring__bloom { fill:none; stroke:rgb(255 236 200 / .16); stroke-width:5.6; stroke-linecap:round; }
${GO} .sf-go-ring__lost { fill:none; stroke:var(--dp-danger, #ff5038); stroke-width:2.2; stroke-linecap:butt; }
${GO} .sf-go-ring__lost-bloom { fill:none; stroke:rgb(255 80 56 / .3); stroke-width:6.6; }
/* the black box's bead on the red arc, while the tape is scrubbed */
${GO} .sf-go-ring__bead { transition:opacity .18s linear; }
${GO} .sf-go-ring__bead-glow { fill:rgb(255 244 222 / .28); }
${GO} .sf-go-ring__bead-core { fill:rgb(250 247 240); }
${GO} > .sf-go-recap:not(.is-scrubbing) .sf-go-ring__bead { opacity:0; }
/* the hub's reading while the tape is scrubbed: the time into the sortie, the moment's word */
${GO} .sf-go-hubscrub { position:absolute; left:50%; top:50%; transform:translate(-50%, -50%); display:flex; flex-direction:column; align-items:center; gap:calc(8px * var(--sv));
  opacity:0; transition:opacity .16s linear; text-align:center; white-space:nowrap; }
${GO} .sf-go-hubscrub__t { font-family:var(--dp-face-numeral, "Archivo"); font-weight:250; font-variation-settings:"wght" 250, "wdth" 100; font-size:calc(46px * var(--sv)); line-height:1;
  color:var(--dp-phos, rgb(223 238 255)); font-variant-numeric:tabular-nums; }
${GO} .sf-go-hubscrub__w { ${LABEL} font-size:max(12px, calc(10.5px * var(--sv))); letter-spacing:.2em; color:rgb(${BONE} / .78); }
${GO} > .sf-go-recap.is-scrubbing .sf-go-hubscrub { opacity:1; }
${GO} > .sf-go-recap.is-scrubbing .sf-go-st--hub { visibility:hidden; }
${GO} .sf-go-ring__stop { fill:none; stroke:var(--dp-danger-hot, #ff7a5c); stroke-width:3; stroke-linecap:round; vector-effect:non-scaling-stroke; }
/* the lost hull at the hub: its produced plan view, cooled and dimmed under the time flown */
${GO} .sf-go-ring__hull { position:absolute; left:50%; top:50%; width:58%; height:58%; transform:translate(-50%, -50%); object-fit:contain; pointer-events:none;
  opacity:calc(.26 + .5 * var(--life-left, 0)); filter:grayscale(1) sepia(1) saturate(3.4) hue-rotate(-38deg) brightness(.6); transition:opacity .12s linear; }
/* a pulse runs once round the career when the report arrives, and stops at the loss */
${GO} .sf-go-ring__sweep { fill:none; stroke:var(--dp-ice, #8fcbff); stroke-width:1.5; stroke-linecap:round; stroke-dasharray:.08 1.1; stroke-dashoffset:.08; opacity:0;
  filter:drop-shadow(0 0 4px rgb(143 203 255 / .8)); animation:sf-go-sweep 1.6s cubic-bezier(.35, .05, .25, 1) .5s both; }
@keyframes sf-go-sweep { 0% { stroke-dashoffset:.08; opacity:1; } 92% { opacity:1; } 100% { stroke-dashoffset:-1; opacity:0; } }
/* the stations arrive one by one round the rim */
${GO} .sf-go-st { animation:sf-go-st-in .5s var(--dp-ease-out, ease-out) both; animation-delay:calc(260ms + var(--i, 0) * 70ms); }
@keyframes sf-go-st-in { from { opacity:0; } to { opacity:1; } }
html.sf-reduce-motion ${GO} .sf-go-ring__sweep { display:none; }
html.sf-reduce-motion ${GO} .sf-go-st { animation:none; }
${GO} .sf-go-recap__rows { position:absolute; inset:0; margin:0 !important; padding:0 !important; display:block !important; background:none !important; }
${GO} .sf-go-st { position:absolute; margin:0; display:flex; flex-direction:column; gap:calc(4px * var(--sv)); white-space:nowrap;
  left:calc(50% + var(--sx, 0) * (var(--r) + 26px * var(--sv))); top:calc(50% + var(--sy, 0) * (var(--r) + 26px * var(--sv))); transform:translate(-50%, -50%); }
${GO} .sf-go-st[data-side="right"] { transform:translate(0, -50%); text-align:left; align-items:flex-start; }
${GO} .sf-go-st[data-side="left"] { transform:translate(-100%, -50%); text-align:right; align-items:flex-end; }
${GO} .sf-go-st > :is(dt, dd) { margin:0 !important; padding:0 !important; background:none !important; border:0 !important; }
${GO} .sf-go-st .sf-go-recap__k { ${LABEL} font-size:max(12px, calc(10px * var(--sv))) !important; letter-spacing:.06em !important; color:rgb(${BONE} / .68) !important; }
${GO} .sf-go-st .sf-go-recap__v { display:flex; align-items:baseline; gap:6px; font-family:var(--dp-face-numeral, "Archivo") !important; font-stretch:100%; font-variation-settings:"wght" 300, "wdth" 100 !important;
  font-weight:300 !important; font-size:calc(27px * var(--sv)) !important; line-height:1 !important; letter-spacing:-.01em; text-align:inherit !important;
  color:var(--dp-phos, rgb(223 238 255)) !important; font-variant-numeric:tabular-nums; }
${GO} .sf-go-st .sf-go-u { ${LABEL} font-size:max(12px, calc(10.5px * var(--sv))); letter-spacing:.16em; color:rgb(${BONE} / .66); }
${GO} .sf-go-st--lost .sf-go-recap__k { color:var(--dp-danger-hot, #ff7a5c) !important; }
${GO} .sf-go-st--lost .sf-go-recap__v { color:rgb(246 241 230) !important; }
${GO} .sf-go-st--hub { left:50%; top:50%; transform:translate(-50%, -50%); flex-direction:column-reverse; align-items:center; text-align:center; gap:calc(8px * var(--sv)); }
${GO} .sf-go-st--hub .sf-go-recap__v { font-variation-settings:"wght" 250, "wdth" 100 !important; font-weight:250 !important; font-size:calc(46px * var(--sv)) !important; }
${GO} > .sf-go-recap.is-blank .sf-go-st:not(.sf-go-st--hub) { display:none !important; }
${GO} > .sf-go-recap.is-blank .sf-go-st--hub .sf-go-recap__v { ${LABEL} font-size:max(12px, calc(13px * var(--sv))) !important; letter-spacing:.3em !important; color:rgb(${BONE} / .7) !important; }
${GO} > .sf-go-recap.is-blank .sf-go-st--hub .sf-go-recap__k { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; }

/* ---- the black box along the foot ---- */
${GO} > .sf-go-tape { grid-area:tape; position:relative; height:max(122px, calc(150px * var(--sv))); margin:0; padding:0; }
${GO} > .sf-go-tape::before { content:""; position:absolute; inset:-18px -40px -10px; z-index:-1; pointer-events:none;
  background:radial-gradient(60% 100% at 50% 50%, rgb(4 5 8 / .55), rgb(4 5 8 / .25) 70%, transparent); }
${GO} > .sf-go-tape:focus-within .orr-tape__base { stroke:rgb(${BONE} / .5); }
/* a focused stop is a ring of the Hand's light round the bead, never a square focus box */
${GO} > .sf-go-tape .orr-tape__stop:focus-visible { outline:none !important; border-radius:50% !important; box-shadow:0 0 0 1.5px rgb(255 217 140 / .7), 0 0 10px 1px rgb(255 217 140 / .25) !important; }
${GO} > .sf-go-tape .orr-tape__stop { border-radius:50% !important; outline:none !important; }
@media (max-width:1100px) {
  ${GO} { grid-template-columns:minmax(0, 1fr) !important; grid-template-areas:"title" "stage" "foot" "recap" "tape" !important; grid-template-rows:auto auto auto auto auto !important; overflow:auto; }
  ${GO} > .sf-go-recap { justify-self:center; }
}
@media (forced-colors: active) {
  ${GO} > .orr-go-rays, ${GO} .sf-go-ring { display:none; }
  ${GO} .sf-go-recap__rows, ${GO} .sf-go-st { position:static; transform:none; }
}
`;

export const SAVE_LAYOUT_CSS = SAVE_LOAD + GAME_OVER;

export function injectSaveLayouts(doc = globalThis.document) {
  injectOrreryMobileScreens(doc);
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, SAVE_LAYOUT_CSS);
}
