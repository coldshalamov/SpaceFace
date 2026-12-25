// Layout of the global entity search and dossier. The popup material — the printed slip — comes
// from menuSlip.js (the role marks still come from styles/kit.css). The independent record and
// action scrollports live here.
import { ensureStyle } from '../kit/style.js';
import { injectMenuSlip } from './menuSlip.js';

const STYLE_ID = 'sf-orrery-popups-layouts';

const CHEVRON = 'url("data:image/svg+xml,'
  + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" '
    + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>'
  )
  + '")';

const buildStyles = () => `
/* Search has one field, a scrolling result list and a fixed legend. */
.sf-find .sf-find__pane {
  display: flex; flex-direction: column; box-sizing: border-box; width: min(620px, calc(100% - 24px));
  max-height: 100%; overflow-y: auto; overscroll-behavior: contain;
}
.sf-find .sf-find__field { display: flex; align-items: center; }
.sf-find .sf-find__field::before { content: ""; flex: none; }
.sf-find .sf-find__field input.sf-find__input { flex: 1; min-width: 0; width: 0; }
.sf-find .sf-find__dismiss { position: relative; flex: none; padding: 0; cursor: pointer; }
.sf-find .sf-find__dismiss::before, .sf-find .sf-find__dismiss::after {
  content: ""; position: absolute; left: 30%; top: 48%; width: 40%; height: 2px; background: currentColor; rotate: 45deg;
}
.sf-find .sf-find__dismiss::after { rotate: -45deg; }
.sf-find .sf-find__results { min-height: 0; overflow-y: auto; }
.sf-find .sf-find__results:not(:empty) { min-height: 72px; }
.sf-find.sf-find--host, .sf-find.sf-find--recede { backdrop-filter: none; }
.sf-find.sf-find--recede { background: none; }
.sf-find.sf-find--recede .sf-find__pane { opacity: .24; pointer-events: none; }
/* Screen-hosted search and dossier are siblings. The drawer must receive pointer hits as well as focus. */
.sf-find--recede ~ .sf-drawerlayer { z-index: 4501; }
/* ── 2. The dossier sheet hugs its content ───────────────────────────────────────────────── */
/* Full height on a four-line dossier read as an unfinished sidebar; top-anchored with a viewport
   cap, a short record ends at its apron and a long one still scrolls (overflow from the base
   .sf-drawer rule). Same selector as the shared sheet, injected after it — the tie breaks late. */
.sf-drawerlayer > .sf-drawer--entity { top: 0; bottom: auto; max-height: 100%; display: flex; flex-direction: column;
  box-sizing: border-box; background: var(--sf-pop-glass); border: 1px solid var(--sf-pop-seam);
  border-top: 2px solid var(--dp-phos); box-shadow: var(--sf-pop-shadow); mask-image: none; backdrop-filter: none;
}
.sf-drawer--entity .sf-drawer__kicker { letter-spacing: .065em; }
.sf-drawer--entity .sf-drawer__kicker::before {
  width: 34px; height: 34px; mask: none; background: var(--sf-pop-record) center / contain no-repeat;
}
.sf-drawer--entity .sf-tile__k, .sf-drawer--entity .sf-deck__label { letter-spacing: .06em; }
.sf-drawer--entity .sf-drawer__x { border: 1px solid var(--sf-pop-seam); border-radius: 2px; }
.sf-drawer--entity .sf-entity-link--row { padding-right: 16px; }
.sf-drawer--entity .sf-drawer__deck { padding-left: clamp(20px, 3vw, 40px); }

/* The record and action rail are flex siblings: the rail reserves its actual height, including
   Back and price-alert rows, while the record takes the remaining scrollable space. A long rail
   is independently scrollable so enlarged text cannot consume the entire record viewport. */
.sf-drawerlayer > .sf-drawer--entity > .sf-drawer__deck { flex: 1 1 auto; height: auto; min-height: 0; scroll-padding-block: 8px; }
.sf-drawer--entity > .sf-drawer__deck:focus-visible { outline: 2px solid var(--dp-lamp, #f2b950); outline-offset: -2px; }
.sf-drawer--entity > .sf-drawer__apron {
  position: relative; bottom: auto; flex: 0 0 auto; min-height: 0; max-height: 50vh;
  background: transparent; box-shadow: none;
  box-sizing: border-box; overflow-y: auto; scroll-padding-block: 8px;
  margin: 18px 36px 0 max(14px, calc(clamp(20px, 3vw, 40px) - 6px));
  /* The rail scrolls, so it clips: keep a few px of side room so a key focus ring is not cut flat along the rail edges. */
  padding-left: 6px; padding-right: 6px;
}
/* Every rail left margin below is the deck's text inset minus that 6px, so the first key's face
   still lines up with the record text above it (88/76/40/20 -> 82/70/34/14). */
/* The rail's top hairline (ui.css .sf-drawer__apron::before, left/right 0) spans the padding box, so
   it started 6px left of the record text; inset it by the same 6px on both sides. */
.sf-drawer--entity > .sf-drawer__apron::before { left: 6px; right: 6px; }
.sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb {
  box-sizing: border-box; min-width: 0; max-width: 100%; white-space: normal; overflow-wrap: anywhere;
}
@media (max-height: 760px) {
  .sf-drawer--entity > .sf-drawer__apron { margin-top: 18px; }
}
/* Phone: the sheet is full width, so a hugging sheet left a strip of the station foot (COMMS,
   UNDOCK) printing under it. There it fills the screen and the verbs sit on its foot. */
@media (max-width: 640px) {
  .sf-drawerlayer > .sf-drawer--entity { bottom: 0; max-height: none; }
  .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__deck { flex: 1 1 auto; }
  .sf-drawer--entity > .sf-drawer__apron { margin: 20px 20px 0 14px; }
  /* ui-polish-526: the verbs wrapped as a flex row, so OPEN ON THE CHART and WATCH filled the first line and
     CLOSE sat alone under the primary at its own width. The rail is a two-column grid: the primary key takes
     the full row, the quiet keys pair beneath it, and an odd one out takes a full row rather than half. */
  .sf-drawer--entity > .sf-drawer__apron { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb { justify-content: center; text-align: center; }
  .sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb:first-child:not(.sf-drawer__verb--quiet),
  .sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb:first-child:not(.sf-drawer__verb--quiet) ~ .sf-drawer__verb:last-child:nth-child(even),
  .sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb--quiet:first-child ~ .sf-drawer__verb:last-child:nth-child(odd) { grid-column: 1 / -1; }
}

/* 641–1100 wide: at 48vw the 960x540 sheet left a 336px column, so CLOSE wrapped to a second apron
   row and the taller apron buried POWERS under its fade with no sign the record went on. The sheet
   holds 480px, its column starts 12px nearer the fade, and the verbs tighten (same keys, same order) so the three sit on one row. */
@media (min-width: 641px) and (max-width: 1100px) {
  .sf-drawerlayer > .sf-drawer--entity { width: min(600px, max(48vw, 480px)); }
  .sf-drawer--entity .sf-drawer__deck { padding-left: 32px; }
  .sf-drawer--entity > .sf-drawer__apron { margin-left: 26px; column-gap: 10px; }
  .sf-drawer--entity .sf-drawer__apron > .sf-drawer__verb { padding: 0 16px; letter-spacing: 0; }
}

/* Short desktop: keep the compact record, but reserve the footer through normal flex layout.
   Its height follows the actual actions rather than a 60px assumption that fails when Back,
   Watch and price-alert controls wrap onto extra rows. */
@media (min-width: 641px) and (max-height: 560px) {
  .sf-drawerlayer > .sf-drawer--entity { bottom: 0; max-height: none; }
  /* The deck shrinks above the action rail; only its record scrolls. */
  .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__deck {
    flex: 1 1 auto; min-height: 0; height: auto;
    max-height: none; margin-bottom: 0;
    gap: 8px; padding-top: 14px; padding-bottom: 10px; padding-right: 28px;
  }
  .sf-drawer--entity .sf-drawer__crest { gap: 4px; padding-bottom: 6px; padding-right: 36px; }
  .sf-drawer--entity .sf-drawer__title { font-size: clamp(22px, 3.2vw, 32px); }
  .sf-drawer--entity .sf-drawer__facts { gap: 8px 16px; }
  .sf-drawer--entity .sf-drawer__facts .sf-tile { padding-top: 6px; gap: 2px; }
  .sf-drawer--entity .sf-tile__v { font-size: 14px; }
  .sf-drawer--entity .sf-tile--data .sf-tile__v { font-size: 18px; }
  .sf-drawer--entity .sf-drawer__stage { gap: 8px; }
  .sf-drawer--entity .sf-deck { gap: 2px; }
  .sf-drawer--entity .sf-deck__label { font-size: 12px; letter-spacing: .14em; }
  .sf-drawer--entity .sf-drawer__prose { font-size: 13px; line-height: 1.35; }
  .sf-drawer--entity .sf-entity-link--row { padding: 5px 2px 5px 0; font-size: 14px; }
  .sf-drawer--entity > .sf-drawer__apron {
    position: relative; left: auto; right: auto; bottom: auto;
    z-index: 2; margin: 8px 28px 0 26px; height: auto; box-sizing: border-box;
    padding-top: 10px; padding-bottom: 10px;
  }
  .sf-drawer--entity .sf-drawer__apron > .sf-drawer__verb { min-height: 34px; padding: 0 14px 0 12px; }
  .sf-drawer--entity .sf-drawer__x { top: 8px; right: 12px; width: 36px; height: 36px; }
}
/* Wider short frames retain the same content and action inset. */
@media (min-width: 1101px) and (max-height: 560px) {
  .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__deck { padding-left: 40px; }
  .sf-drawer--entity > .sf-drawer__apron { margin-left: 34px; margin-right: 28px; }
}

/* Focus lands on the sheet itself (entityLinks); the deck, rungs and verbs keep their own marks,
   so the sheet does not draw a second lamp frame around its card. */
.sf-drawerlayer > .sf-drawer--entity:focus-visible,
#screens .sf-drawerlayer > .sf-drawer--entity:focus-visible { outline: none !important; }

/* ── 3. Rungs are doors at rest; disabled verbs look disabled ────────────────────────────── */
/* The quiet etched chevron — the door mark. Bone at rest, the lamp under the hand; it slides a
   few px toward the exit it names. */
.sf-entity-link--row::after { content: ""; position: absolute; right: 4px; top: 50%; width: 10px; height: 10px;
  margin-top: -5px;
  background: color-mix(in srgb, var(--dp-ink-mute, #b0aea6) 78%, transparent);
  -webkit-mask: ${CHEVRON} center / contain no-repeat; mask: ${CHEVRON} center / contain no-repeat;
  transition: background 140ms var(--dp-ease-settle, cubic-bezier(.16, 1, .3, 1)), translate 200ms var(--dp-ease-snap, cubic-bezier(.3, 1.6, .4, 1)); }
.sf-entity-link--row:hover::after, .sf-entity-link--row:focus-visible::after {
  background: var(--dp-lamp, #f2b950); translate: 3px 0; }

/* An apron verb that cannot act must read as unable: the FB-050 "needs a docked quote" state
   shipped with no disabled treatment. */
.sf-drawer__verb[disabled], .sf-drawer__verb:disabled {
  cursor: default; opacity: .38; filter: none;
  color: var(--dp-ink-mute, #b0aea6);
  background: var(--dp-field-ink, rgb(232 226 212 / .08));
  box-shadow: none;
}
.sf-drawer__verb[disabled]:hover, .sf-drawer__verb:disabled:hover,
.sf-drawer__verb[disabled]:active, .sf-drawer__verb:disabled:active { transform: none; box-shadow: none; }
/* The slip draws one outline including in forced colors. */
/* ── 4. The dossier is a floating sheet (2026-11-25) ──────────────────────────────────────────
   It stood flush against the top and right edges of the screen: its top and right sides were cut
   off by the screen edge. It sits 16px inside those edges now. Its material is the printed slip
   (menuSlip.js). On a phone and on a very short frame it still fills its side of the screen, as
   section 2 sets out. */
#screens .sf-drawerlayer > .sf-drawer--entity.sf-drawer--entity {
  top: 16px; right: 16px; max-height: calc(100% - 32px);
  border-width: 1px !important; border-style: solid !important; border-top-width: 2px !important;
  border-color: var(--slip-hair, rgb(236 230 216 / .18)) !important; border-top-color: var(--dp-phos) !important;
  border-radius: 3px !important; background: var(--slip-ink, #0c1218) !important;
  box-shadow: var(--slip-drop, 0 22px 52px rgb(0 0 0 / .55)) !important; font-synthesis: none; font-variant-numeric: tabular-nums; }
@media (max-width: 640px) {
  #screens .sf-drawerlayer > .sf-drawer--entity.sf-drawer--entity { top: 0; right: 0; max-height: none; border-radius: 0 !important; }
}
@media (min-width: 641px) and (max-height: 560px) {
  #screens .sf-drawerlayer > .sf-drawer--entity.sf-drawer--entity {
    top: 8px; right: 8px; max-height: none; border-radius: 3px 3px 0 0 !important; }
}

@media (forced-colors: active) {
  .sf-find .sf-find__pane, .sf-drawerlayer > .sf-drawer--entity { background: Canvas; color: CanvasText; border-color: CanvasText; }
  .sf-find .sf-find__dismiss:focus-visible { outline: 2px solid Highlight !important; }
}
 html.sf-reduce-motion .sf-entity-link--row::after { transition: none; } 
html.sf-reduce-motion .sf-entity-link--row::after { transition: none; }
`;

/** Idempotent injection — called by the popup modules when they are created (uiRoot mount and
 *  the bench harness both go through createGlobalFind / createEntityLinks). */
export function ensurePopupsLayout(doc = globalThis.document) {
  ensureStyle(doc, STYLE_ID, buildStyles);
  injectMenuSlip(doc);
}
