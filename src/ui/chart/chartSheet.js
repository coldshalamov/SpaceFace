// src/ui/chart/chartSheet.js — the chart's own stylesheet (the M-key map, chartScreen.js). The chart's chrome becomes instruments of light over the paused world:
//
//   - the scale words stand on a ruled ZOOM LEVER (chartScreen.js createZoomLever) with the Hand on
//     the chart's zoom;
//   - the lens rail is words hanging off one SPINE of light, a tick per lens, a lit tick and a bead
//     for each lens that is on — no icons in boxes;
//   - the inspector is glass with dissolved edges (no field, no border); its tabs are words on ruled
//     scales with the Hand under the open one (chartScreen.js createTabScale);
//   - commands are words; ENGAGE ROUTE is the one Lamp Key (lampKey.js), its silhouette alone when
//     there is no route;
//   - the foot's four answers stand as stations on one TAPE of light, the leg you are on lit.
//
// It styles the chart's existing nodes (checks and tests read their ids, classes and data-* hooks)
// and pins nothing. Selectors carry one class more than the Deckplate CHART block
// (src/ui/deckplate/screens.js) so this sheet wins without touching it.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from '../orrery/tokens.js';
import { injectOrreryMobileScreens } from '../orrery/mobileScreenLayouts.js';
import { injectLampKey } from '../orrery/lampKey.js';

const STYLE_ID = 'sf-orrery-chart';
const C = 'html body #screens #sf-galaxymap.of-chart.orr-chart';
const BONE = '236 230 216';
// the flat system's weight (the FLAT SYSTEM block at the end of the sheet): above the chart's own sheet
const F = 'html:root:root:root:root body #screens #sf-galaxymap.of-chart.orr-chart';
const PANEL = '#141416', KEY = '#1a1a1d', KEY_HOT = '#26262a', LINE = 'rgb(255 255 255 / .13)', LINE_SOFT = 'rgb(255 255 255 / .08)';
const INK = '#f2f0ea', MUTE = 'rgb(242 240 234 / .64)', GOLD = '#f2b950', GOLD_HOT = '#ffcf5c', GOLD_TINT = 'rgb(242 185 80 / .14)', GOLD_TEXT = '#ffd98c';
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important; border-radius:0 !important;';
const RESET_PSEUDO = 'content:none !important; display:none !important;';
/** the rail's spine, centred at x (px): a band of light with body under a crisp edge */
const SPINE_X = 9;
const SPINE = `linear-gradient(90deg, transparent ${SPINE_X - 1}px, rgb(${BONE} / .58) ${SPINE_X - 1}px, rgb(${BONE} / .58) ${SPINE_X + 1}px, transparent ${SPINE_X + 1}px) 0 0 / 100% 100% no-repeat,
  linear-gradient(90deg, transparent ${SPINE_X - 4}px, rgb(${BONE} / .34) ${SPINE_X - 4}px, rgb(${BONE} / .34) ${SPINE_X + 4}px, transparent ${SPINE_X + 4}px) 0 0 / 100% 100% no-repeat,
  repeating-linear-gradient(180deg, rgb(${BONE} / .30) 0 1.5px, transparent 1.5px 9px) ${SPINE_X + 2}px 0 / 4px 100% no-repeat`;
/** focus and hover on a word: a vertical segment of light at its leading edge (never an underline) */
const SEG = (a = 1, x = '0') => `background:linear-gradient(90deg, rgb(248 244 234 / ${a}) 0 2px, transparent 2px) ${x} 50% / 2px 72% no-repeat !important;`;
/** visually hidden, still read aloud */
// the chart in a desktop window: never the phone sheet (mobileScreenLayouts owns that)
const DESK = 'html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart';
const CD = 'html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart[data-layout="narrow"]';
const COMPACT_DESKTOP = 'html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart:is([data-layout="compact"], [data-layout="narrow"])';
const SR = 'position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; white-space:nowrap !important; margin:0 !important; padding:0 !important;';
/** a word hanging off the spine: its tick */
const TICK = (w = 12, a = 0.5, h = 2) => `content:"" !important; display:block !important; position:absolute !important; left:${SPINE_X}px !important; top:50% !important;
  width:${w}px !important; height:${h}px !important; margin:${-h / 2}px 0 0 !important; padding:0 !important; background:rgb(${BONE} / ${a}) !important; border:0 !important; border-radius:0 !important;
  box-shadow:none !important; transform:none !important; translate:none !important; scale:none !important; rotate:none !important; clip-path:none !important; opacity:1 !important; mask:none !important; -webkit-mask:none !important;`;

const CSS = `
/* The canvas is the map's whole interaction surface (hover, click, drag to pan, wheel, lay the line).
   It sits at a negative z-index inside the screen root, so the root's own box was hit ABOVE it and a real
   pointer never reached it (the stage column was also pointer-events:none, which the canvas inherited).
   The root now lets pointers through to the canvas; the chrome (header words, rail, inspector, foot, the
   interaction layer) opts back in on its own. */
${C} { pointer-events:none; }
${C} .gm-viewport, ${C} .gm-viewport canvas { pointer-events:auto; }
/* ============================ THE HEADER ============================================ */
/* The header's tracked strip (journalStrip.js) always gets its own line UNDER the scale keys
   (Local / System / Galaxy, .gm-rail): the strip's own sheet places it at row 3, which the
   short-screen header's rail also spans (rows 2-3), so both printed on one spot at 1280x720.
   Each header fold names the strip's row below its last word; the header grows to hold it.
   Desktop only — the phone sheet owns its own head rows. */
${DESK} .gm-head .sf-journal-strip[data-surface="chart"] { grid-column:1 / -1 !important; grid-row:5 !important; align-self:start !important; margin:2px 0 0 !important; }
${C} .gm-title { text-shadow:0 2px 28px rgb(5 7 10 / .7); }
${C} .gm-stamp { ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .7) !important; }
/* CONTROLS and CLOSE are words; CLOSE keeps its ESC key glyph */
${C} :is(.gm-hint-btn, .gm-close) { ${PLAIN} ${LABEL} min-height:32px !important; padding:4px 2px 4px 12px !important; font-size:12px !important; letter-spacing:.06em !important;
  color:rgb(${BONE} / .86) !important; text-shadow:none !important; cursor:pointer; }
${C} :is(.gm-hint-btn, .gm-close)::before { ${RESET_PSEUDO} }
${C} .gm-hint-btn::after { ${RESET_PSEUDO} }
${C} :is(.gm-hint-btn, .gm-close):is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; ${SEG()} }
${C} .gm-hint-btn[aria-expanded="true"] { color:rgb(248 244 234) !important; ${SEG(0.7)} }
${C} .gm-close.k-word::after { margin-left:12px !important; border:0 !important; border-radius:0 !important; background:none !important; box-shadow:none !important; padding:0 !important;
  min-width:0 !important; height:auto !important; color:rgb(${BONE} / .7) !important; letter-spacing:.18em !important; font-size:12px !important; }
${C} .gm-search-kbd { border:0 !important; border-radius:0 !important; background:none !important; box-shadow:none !important; padding:0 !important; min-width:0 !important;
  height:auto !important; color:rgb(${BONE} / .7) !important; font-size:13px !important; }
/* search: words on a band of light, the slash as its key glyph; focus lights the band, not amber */
${C} .gm-search-input.k-input { padding-bottom:10px !important; caret-color:rgb(255 250 238);
  background:linear-gradient(0deg, transparent 5px, rgb(${BONE} / .62) 5px 6.5px, transparent 6.5px) 0 100% / 100% 100% no-repeat,
    linear-gradient(0deg, transparent 2px, rgb(${BONE} / .32) 2px 9px, transparent 9px) 0 100% / 100% 100% no-repeat,
    repeating-linear-gradient(90deg, rgb(${BONE} / .42) 0 1.5px, transparent 1.5px 9px) 0 100% / 100% 3px no-repeat !important; }
${C} .gm-search-input.k-input:focus { background:linear-gradient(0deg, transparent 5px, rgb(248 244 234) 5px 7px, transparent 7px) 0 100% / 100% 100% no-repeat,
    linear-gradient(0deg, transparent 2px, rgb(${BONE} / .44) 2px 10px, transparent 10px) 0 100% / 100% 100% no-repeat,
    repeating-linear-gradient(90deg, rgb(${BONE} / .6) 0 1.5px, transparent 1.5px 9px) 0 100% / 100% 3px no-repeat !important; }
/* search palette: the panel was narrower than its rows — a place name and its detail (or the
   services line) printed past the panel's right edge, and the last row was sliced at the fold.
   A wider panel, rows that may shrink and wrap instead of overflowing, and a height that uses
   the space under the header keep every row inside the card. Desktop only; the phone sheet owns
   its full-width panel. */
${DESK} .gm-search-results { width:min(460px, calc(100vw - 28px)) !important; max-height:min(560px, calc(100dvh - 190px)) !important; }
/* Keep map labels behind the list while scrolling through flight sites. */
${DESK} .gm-search-results:has(.gm-place-filter[data-place-service="flight"][aria-pressed="true"]) {
  -webkit-mask-image:none !important; mask-image:none !important; background:var(--dp-metal-1) !important;
  max-height:min(674px, calc(100dvh - 154px)) !important; scrollbar-gutter:stable;
  border:1px solid var(--dp-rule-hi) !important; padding:8px 10px !important;
}
${DESK} .gm-search-item :is(.gm-search-item-name, .gm-search-item-detail, .gm-search-services) { min-width:0 !important; overflow-wrap:anywhere !important; }
${DESK} .gm-search-item .gm-search-place > * { min-width:0 !important; }
${C} .gm-weather { text-shadow:0 1px 12px rgb(5 7 10 / .8); }
${C} .gm-weather-head { color:rgb(${BONE} / .86); }

/* ============================ THE ZOOM LEVER ======================================== */
${C} .gm-rail { position:relative; align-items:center !important; }
${C} :is(.gm-rail-track, .gm-rail-marker) { display:none !important; }
/* the level reading is the lever's own word row now; its text stays for the checks and the reader */
${C} .gm-level { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip:rect(0 0 0 0) !important; white-space:nowrap !important; }
${C} .gm-scale-buttons.k-words { position:relative !important; gap:0 30px !important; background:none !important; padding:0 0 16px !important; isolation:isolate; }
${C} .gm-scale-btn.k-word { ${PLAIN} ${LABEL} position:relative; z-index:1; min-height:28px !important; padding:0 2px 0 8px !important; font-size:12px !important; letter-spacing:.06em !important;
  color:rgb(${BONE} / .66) !important; text-shadow:0 1px 8px rgb(5 7 10 / .9) !important; }
${C} .gm-scale-btn.k-word:is(:hover) { color:rgb(${BONE} / .95) !important; }
${C} .gm-scale-btn.k-word:focus-visible { outline:none !important; color:rgb(248 244 234) !important; ${SEG()} }
${C} .gm-scale-btn.k-word:is([aria-pressed="true"], .is-current) { color:rgb(248 244 234) !important; box-shadow:none !important; background:none !important; }
${C} .orr-chart-lever { position:absolute; top:0; z-index:0; overflow:visible; pointer-events:none; }
${C} .orr-chart-lever__bead { fill:var(--dp-hand-hot, #ffd98c); }
${C} .orr-chart-lever__beadbloom { fill:rgb(242 185 80 / .3); }

/* ============================ THE LENS SPINE ========================================= */
${C} .gm-left-rail { background:${SPINE} !important; background-attachment:local !important; padding-right:8px !important; }
/* the rail's resting foot: the base 20px fade sliced the last visible row mid-glyph (Route
   alternatives' "Two Roads · tolled gates" tore through its title at 1280x720 and through its
   "…quiet lanes" line at 1536x864), so the cut read as a broken row instead of more below. The
   compact dock's own pattern: a deeper fade with a matching scroll pad fades the foot out whole
   and lets the true last row clear the fade at the end of the scroll. Forced colors keeps its
   maskless rail (the deckplate's own forced-colors block). */
${C}[data-layout="wide"] .gm-left-rail {
  padding-bottom:34px !important;
  /* bounded scroller: with Route alternatives open the rail's content is taller than its card, and
     overflow:visible let the last rows (and the planner note) print past the card onto the map and
     under the foot. The rows now scroll inside the card; the mask fade above still softens the fold. */
  max-height:100% !important; min-height:0 !important; overflow-y:auto !important; overflow-x:hidden !important;
  overscroll-behavior:contain !important; scrollbar-width:thin !important;
  -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important;
  mask-image:linear-gradient(180deg, #000 calc(100% - 36px), transparent) !important;
}
${C}[data-layout="wide"] .gm-rail-item { padding-top:2px !important; padding-bottom:2px !important; }
@media (forced-colors:active) { ${C}[data-layout="wide"] .gm-left-rail { -webkit-mask-image:none !important; mask-image:none !important; } }
${C} .gm-rail-sec { position:relative; background:none !important; border:0 !important; padding:2px 0 !important; }
${C} .gm-rail-sum { position:relative; padding:3px 0 3px 34px !important; min-height:26px; align-items:center !important; white-space:nowrap !important;
  ${LABEL} font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 650 !important; font-size:12px !important; letter-spacing:.12em !important; color:rgb(${BONE} / .8) !important; }
${C} .gm-rail-sum::after { ${RESET_PSEUDO} }
${C} .gm-rail-sum-t { white-space:normal !important; line-height:1.25 !important; }
${C} .gm-rail-sum-n { font-family:var(--dp-face-numeral, "Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif) !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 300 !important; font-weight:300 !important;
  font-size:17px !important; letter-spacing:0 !important; }
${C} .gm-rail-sum::before { ${TICK(18, 0.72)} }
${C} .gm-rail-sec[open] > .gm-rail-sum::before { background:rgb(248 244 234) !important; }
${C} :is(.gm-rail-sec[open] > .gm-rail-sum, .gm-rail-sum:hover) { color:rgb(248 244 234) !important; }
${C} .gm-rail-sum:focus-visible { outline:none !important; color:rgb(248 244 234) !important; ${SEG(1, '24px')} }
${C} .gm-rail-sum-n { color:rgb(${BONE} / .72) !important; font-variant-numeric:tabular-nums; }
${C} .gm-rail-body { padding-left:0 !important; }
${C} .gm-layer-buttons { gap:8px !important; }
${C} .gm-layer-bank { gap:0 !important; }
${C} .gm-layer-bank-title { position:relative; margin:0 0 2px !important; padding:3px 0 3px 34px !important; ${LABEL} font-size:12px !important; letter-spacing:.24em !important;
  color:rgb(${BONE} / .56) !important; text-shadow:none !important; }
${C} .gm-layer-bank-title::before { ${TICK(8, 0.5, 1.5)} }
${C} .gm-layer-btn.k-word { ${PLAIN} ${LABEL} position:relative !important; display:flex !important; align-items:center !important; width:100% !important; min-height:24px !important;
  padding:0 6px 0 34px !important; font-size:12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .64) !important; text-shadow:0 1px 8px rgb(5 7 10 / .9) !important; }
${C} .gm-layer-btn.k-word::before { ${TICK(13, 0.32, 1.5)} }
${C} .gm-layer-btn.k-word::after { ${RESET_PSEUDO} }
${C} .gm-layer-ico { display:none !important; }
/* the lens is on: its tick lit, a bead on the spine */
${C} .gm-layer-btn.k-word:is([aria-pressed="true"], .active) { color:rgb(248 244 234) !important; background:none !important; }
${C} .gm-layer-btn.k-word:is([aria-pressed="true"], .active)::before { width:18px !important; height:2px !important; margin-top:-1px !important; background:rgb(248 244 234) !important; }
${C} .gm-layer-state { display:block !important; position:absolute !important; left:${SPINE_X - 4}px !important; top:50% !important; width:8px !important; height:8px !important; margin:-4px 0 0 !important;
  border-radius:50% !important; background:rgb(252 249 240) !important; box-shadow:0 0 0 3px rgb(255 240 214 / .16), 0 0 10px 2px rgb(255 240 214 / .45) !important; opacity:0; transform:scale(.4);
  transition:opacity .18s linear, transform .26s var(--dp-ease-over, cubic-bezier(.34, 1.36, .64, 1)); pointer-events:none; }
${C} .gm-layer-btn.k-word:is([aria-pressed="true"], .active) .gm-layer-state { opacity:0; }
${C} .gm-layer-btn.k-word[aria-pressed="false"]:not(.active) .gm-layer-state { opacity:1; transform:none; background:rgb(5 7 10) !important; box-shadow:0 0 0 1.5px rgb(${BONE} / .6) !important; }
${C} .gm-layer-btn.k-word:hover { color:rgb(${BONE} / .95) !important; ${SEG(0.7, '24px')} }
${C} .gm-layer-btn.k-word:focus-visible { outline:none !important; color:rgb(248 244 234) !important; ${SEG(1, '24px')} }
${C} .gm-layer-name { overflow:visible !important; }
/* the market lens reads one commodity: a word on the spine with its choice under it */
${C} .gm-rail-commodity { position:relative; padding:6px 0 2px 34px !important; }
${C} .gm-rail-commodity label { ${LABEL} font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 650 !important; font-size:12px !important; letter-spacing:.06em !important; white-space:nowrap !important; color:rgb(${BONE} / .66) !important; }
${C} .gm-rail-commodity :is(select, .sf-select__field) { ${PLAIN} position:relative; min-height:26px !important; padding:0 0 0 12px !important; justify-content:flex-start !important;
  font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-size:13px !important;
  letter-spacing:.08em !important; text-transform:uppercase !important; color:rgb(248 244 234) !important; }
${C} .gm-rail-commodity .sf-select__field svg { display:none !important; }
${C} .gm-rail-commodity .sf-select__field::before { content:"" !important; position:absolute; left:0; top:50%; width:5px; height:5px; margin-top:-2.5px; border-radius:50%;
  background:rgb(252 249 240); box-shadow:0 0 8px 1px rgb(255 240 214 / .45); }
${C} .gm-rail-commodity .sf-select__field:is(:hover, :focus-visible) { outline:none !important; ${SEG(1, '-12px')} }
${C} .gm-rail-commodity .sf-select__list { background:rgb(8 10 14 / .96) !important; border:0 !important; box-shadow:none !important; }
${C} .gm-rail-commodity .sf-select__opt { ${LABEL} font-size:12px !important; letter-spacing:.1em !important; padding:5px 12px !important; background:none !important; }
${C} .gm-rail-commodity .sf-select__opt:is(:hover, .is-active) { color:rgb(248 244 234) !important; ${SEG(1, '4px')} }
${C} .gm-rail-commodity .sf-select__opt.is-selected { color:rgb(248 244 234) !important; ${SEG(0.8, '4px')} }
${C} :is(.gm-rail-item, .gm-legend-row) { background-image:none !important; }
${C} .gm-rail-item { position:relative; padding-left:34px !important; }
/* a tag on a rail row (the plotted alternative, the tracked mission) is lit bone: the Hand is the beam */
${C} :is(.gm-rail-item-tag, .gm-rail-track-g) { color:rgb(248 244 234) !important; }
${C} :is(.gm-rail-item-t, .gm-rail-item-s) { white-space:normal !important; overflow-wrap:anywhere; }
${C} .gm-rail-item-t { font-size:13px !important; line-height:1.3 !important; }
${C} .gm-rail-item-s { font-size:12px !important; line-height:1.3 !important; color:rgb(${BONE} / .7) !important; }
${C} .gm-rail-item::before { ${TICK(10, 0.34, 1.5)} }
${C} :is(.gm-rail-item.is-tracked, .gm-rail-item.is-current) { background:none !important; }
${C} .gm-rail-item:is(:hover, :focus-visible) { outline:none !important; ${SEG(1, '24px')} }
${C} :is(.gm-rail-item.is-tracked, .gm-rail-item.is-current)::before { width:18px !important; height:2px !important; background:rgb(248 244 234) !important; }
${C} .gm-rail-legend, ${C} .gm-hint-text, ${C} .gm-rail-add { margin-left:34px !important; }

/* ============================ THE INSPECTOR ========================================= */
/* glass, not a field: a pool of shade whose edges dissolve into the chart */
${C} .gm-right-inspector { background:none !important; border-color:transparent !important; box-shadow:none !important; }
${C} .gm-body-container::after { content:""; position:absolute; z-index:-1; pointer-events:none; right:0; top:0; bottom:0;
  width:calc(var(--k-margin, 96px) + var(--gm-inspector-w, 320px) + 120px);
  background:linear-gradient(270deg, rgb(4 5 7 / .88), rgb(4 5 7 / .78) 56%, rgb(4 5 7 / 0)); }
/* the tabs: words on ruled scales, the Hand under the open one */
${C} .gm-tabs.k-words { position:relative !important; display:grid !important; grid-auto-flow:column !important; grid-auto-columns:max-content !important; justify-content:start !important; width:max-content !important; min-width:100% !important; gap:4px 16px !important; padding:0 0 4px !important; background:none !important; }
${C} .gm-tab.k-word { ${PLAIN} ${LABEL} position:relative; z-index:1; min-height:0 !important; padding:3px 0 12px !important; justify-content:center !important; text-align:center;
  font-size:12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .66) !important; white-space:nowrap !important; }
${C} .gm-tab.k-word::before, ${C} .gm-tab.k-word::after { ${RESET_PSEUDO} }
${C} .gm-tab.k-word:hover { color:rgb(${BONE} / .95) !important; }
${C} .gm-tab.k-word:focus-visible { outline:none !important; color:rgb(248 244 234) !important; text-shadow:0 0 14px rgb(255 240 214 / .5) !important; }
${C} .gm-tab.k-word[aria-selected="true"] { color:rgb(248 244 234) !important; background:none !important; }
${C} .gm-tab.k-word.is-empty:not([aria-selected="true"]) { color:rgb(${BONE} / .58) !important; }
/* Expanded copy is ~1.4× these words. The one-row strip then runs past the inspector, which
   clips overflow-x. Those locales wrap onto the scales the tab instrument already draws per
   row (the same wrap the deckplate tab grid used). English, and an unset locale, stays one row. */
html[data-locale]:not([data-locale="en-US"]) body #screens #sf-galaxymap.of-chart.orr-chart .gm-tabs.k-words {
  display:flex !important; flex-wrap:wrap !important; align-items:end;
  width:100% !important; max-width:100% !important; min-width:0 !important;
}
html[data-locale]:not([data-locale="en-US"]) body #screens #sf-galaxymap.of-chart.orr-chart .gm-tab.k-word {
  min-width:0 !important; max-width:100% !important;
  white-space:normal !important; overflow-wrap:anywhere !important;
}
/* Desktop English too: the one-row strip was ~875px of words in a 288px (wide) / ~227px (compact)
   column. The deckplate repeat(auto-fill, minmax(84px, 1fr)) template still sized every track at
   84px, so OVERVIEW (87px of type) lost its O to the inspector's clip, and ECONOMY…HISTORY sat past
   the right edge where no pointer could reach them. Above phone width the words wrap onto the
   scales the tab instrument already draws per row, so all nine stand inside the column. Phone
   (<=760) keeps its own strip in the mobile deck. */
@media (min-width: 761px) {
  ${C} .gm-tabs.k-words { display:flex !important; flex-wrap:wrap !important; align-items:end; grid-template-columns:none !important;
    width:100% !important; max-width:100% !important; min-width:0 !important; gap:10px 16px !important; }
  ${C} .gm-tab.k-word { flex:0 0 auto !important; }
}
/* compact chart (761-1179, ~227px column): smaller, tighter words so three share a row (4 rows, not 5) */
@media (min-width: 761px) and (max-width: 1179px) {
  ${C} .gm-tabs.k-words { gap:9px 12px !important; }
  ${C} .gm-tab.k-word { font-size:12px !important; letter-spacing:.08em !important; padding:2px 0 9px !important; }
}
${C} .orr-chart-tabscale { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:0; }
/* the two ways back: words with their notch */
${C} .gm-frame-group { gap:2px 18px !important; }
${C} .gm-frame-group .gm-frame-btn { ${PLAIN} ${LABEL} width:auto !important; min-height:30px !important; padding:4px 0 4px 10px !important; justify-content:flex-start !important;
  font-size:12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important; white-space:nowrap !important; }
${C} .gm-frame-group .gm-frame-btn::before { ${RESET_PSEUDO} }
${C} .gm-frame-group .gm-frame-btn::after { ${RESET_PSEUDO} }
${C} .gm-frame-group .gm-frame-btn:not(:disabled):is(:hover, :focus-visible) { outline:none !important; ${SEG()} }
${C} .gm-frame-group .gm-frame-btn:disabled { color:rgb(${BONE} / .58) !important; }
/* Return to ship / Zoom: they are verbs a player presses, but read as two bold headings. A hairline key
   (STATION_STANDARD §5 secondary) makes them recognisable without adding a loud fill. */
${C} .gm-frame-group .gm-frame-btn { padding:4px 12px !important; letter-spacing:.06em !important; border:1px solid rgb(${BONE} / .34) !important;
  border-radius:2px !important; background-color:rgb(${BONE} / .05) !important; }
${C} .gm-frame-group .gm-frame-btn:not(:disabled):is(:hover, :focus-visible) { border-color:rgb(${BONE} / .75) !important; background-color:rgb(${BONE} / .12) !important; }
${C} .gm-frame-group .gm-frame-btn:disabled { border-color:rgb(${BONE} / .16) !important; }
${C} .gm-frame-group { gap:6px 12px !important; }
/* setting a course is a commit verb in bone at the reading's weight; the Hand lights where you reach it */
${C} :is(#gm-set-course-btn, .gm-plot-btn) { ${PLAIN} width:auto !important; min-height:0 !important; padding:6px 0 8px 12px !important; justify-content:flex-start !important;
  font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125% !important; font-variation-settings:"wdth" 125, "wght" 800 !important; font-weight:800 !important;
  font-size:16px !important; letter-spacing:.1em !important; text-transform:uppercase !important; color:rgb(248 244 234) !important; }
${C} :is(#gm-set-course-btn, .gm-plot-btn)::before, ${C} :is(#gm-set-course-btn, .gm-plot-btn)::after { ${RESET_PSEUDO} }
${C} :is(#gm-set-course-btn, .gm-plot-btn):not(:disabled):is(:hover, :focus-visible) { color:rgb(255 250 238) !important; outline:none !important; ${SEG()}
  text-shadow:0 0 18px rgb(255 240 214 / .35) !important; }
/* the primary commit already says it: the place row does not repeat PLOT COURSE */
${C} .gm-inspector-actions:has(#gm-set-course-btn:not([hidden])) .gm-place-btn[data-place-action="plot"] { display:none !important; }
${C} :is(#gm-set-course-btn, .gm-plot-btn):disabled { color:rgb(${BONE} / .58) !important; }
${C} #gm-engage-route-btn.orr-lampkey:disabled { color:rgb(${BONE} / .66) !important; }
${C} #gm-engage-route-btn.orr-lampkey.is-locking { color:#1c1406 !important; }
${C} #gm-engage-route-btn.orr-lampkey.is-locking::before { background:var(--dp-hand-hot, #ffd98c) !important; box-shadow:0 0 22px 2px rgb(242 185 80 / .45) !important; }
${C} #gm-engage-route-btn.orr-lampkey.is-locking .orr-lampkey__rim { display:none !important; }
${C} #gm-engage-route-btn.is-locking + #gm-engage-reason { ${SR} }
/* ENGAGE ROUTE: the one Lamp Key — its natural width, not a bar */
${C} #gm-engage-route-btn.orr-lampkey { width:auto !important; align-self:flex-start !important; margin-top:6px !important; }
${C} #gm-engage-route-btn.orr-lampkey[data-engage-state="nav:abortRoute"]:not(:disabled)::before { background:var(--dp-danger, #ff5038) !important; }
${C} :is(.gm-frame-reason, .gm-plot-reason, .gm-engage-reason, .gm-ribbon-reason) { color:rgb(${BONE} / .72) !important; }
${C} .gm-place-actions { gap:0 22px !important; }
${C} .gm-place-btn { ${PLAIN} ${LABEL} min-height:24px !important; padding:2px 0 2px 10px !important; font-size:12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important; }
${C} .gm-place-btn::before { ${RESET_PSEUDO} }
${C} .gm-place-btn::after { ${RESET_PSEUDO} }
${C} .gm-place-btn:not(:disabled):is(:hover, :focus-visible) { outline:none !important; ${SEG()} }
${C} .gm-place-btn:is(:disabled, [aria-disabled="true"]) { color:rgb(${BONE} / .58) !important; }
${C} .gm-ins-section { background-image:linear-gradient(90deg, rgb(${BONE} / .34), rgb(${BONE} / .06)) !important; background-size:100% 1.5px !important; background-repeat:no-repeat !important; }
${C} .gm-ins-section:first-child { background-image:none !important; }
/* the inspector rows sit in from the section rules, never flush to their ends */
${C} .gm-ins-section { padding-left:8px !important; padding-right:8px !important; }
${C} .gm-ins-row-val { color:var(--dp-phos, #dfeeff) !important; }
/* the chosen sector's own render heads its record, slowly turning toward the pointer (a tilt plate) */
${C} .gm-ins-plate { position:relative; display:grid; grid-template-columns:auto minmax(0, 1fr); align-items:center; gap:12px; margin:0 0 6px; padding:8px 0 12px 8px; overflow:visible; --gm-plate:108px; }
${C} .gm-ins-plate__art { position:relative; width:var(--gm-plate, 128px); height:var(--gm-plate, 128px); border-radius:50%;
  background:radial-gradient(closest-side, rgb(5 7 10 / .95), rgb(5 7 10 / .9) 82%, rgb(5 7 10 / 0));
  box-shadow:0 0 0 1.5px rgb(${BONE} / .52), 0 0 0 6px rgb(${BONE} / .12); transform:perspective(600px) rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)); transition:transform .3s var(--dp-ease-out); }
${C} .gm-ins-plate__art img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
${C} .gm-ins-plate__crest { width:26px; height:26px; object-fit:contain; opacity:.9; }
${C} .gm-ins-plate .gm-ins-target-name { margin:0; font-size:clamp(18px, 1.15vw, 23px) !important; overflow-wrap:normal !important; word-break:normal !important; hyphens:none; }
${C} .gm-ins-plate .gm-ins-kind { white-space:nowrap; }
html.sf-reduce-motion ${C} .gm-ins-plate__art { transition:none; transform:none; }

/* Pilot Situational Briefing (Overview default tab) */
${C} .gm-ov-mission-switch { margin-top:6px; padding-top:5px; border-top:1px dashed rgb(${BONE} / .14); }
${C} .gm-ov-mission-switch-k { ${LABEL} display:block; font-size:12px !important; letter-spacing:.1em !important; color:rgb(${BONE} / .64) !important; margin-bottom:4px; }
${C} .gm-ov-mission-pills { display:flex; flex-direction:column; gap:3px; }
${C} .gm-ov-mission-pill { ${PLAIN} display:flex !important; align-items:center; gap:6px; width:100%; min-height:24px !important; padding:2px 6px 2px 8px !important; font-size:12px !important; color:rgb(${BONE} / .78) !important; text-align:left; cursor:pointer; }
${C} .gm-ov-mission-pill.is-active { color:rgb(252 249 240) !important; background:linear-gradient(90deg, rgb(242 185 80 / .16), transparent) !important; border-left:2px solid var(--dp-hand, #f2b950) !important; }
${C} .gm-ov-mission-pill:is(:hover, :focus-visible) { color:rgb(252 249 240) !important; outline:none !important; ${SEG()} }
${C} .gm-ov-mission-pill-g { color:var(--dp-hand-hot, #ffd98c); font-size:12px; flex:0 0 12px; }
${C} .gm-ov-mission-pill-t { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
/* Nearby is its own box of whole rows: a fixed row pitch, snapping row by row. Its height is the
   column's spare room floored to whole rows (chartScreen.js _fitNearby), so no row ever rests sliced
   at its edge; while rows sit past it the thin rail shows and the title carries the count. */
${C} .gm-ov-markers { display:flex; flex-direction:column; gap:0; margin:4px 0 8px; overflow-y:auto; overscroll-behavior:contain;
  scroll-snap-type:y mandatory; scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .55) rgb(${BONE} / .08); }
${C} .gm-ov-markers > .gm-ov-marker-row { flex:0 0 28px; height:28px; min-height:28px !important; scroll-snap-align:start; box-sizing:border-box; }
${C} .gm-ov-near-count { margin-left:6px; font-weight:500; color:rgb(${BONE} / .6); }
${C} .gm-ov-marker-row { ${PLAIN} display:grid !important; grid-template-columns:16px minmax(0, 1fr) auto auto; align-items:center; gap:6px; width:100%; min-height:26px !important; padding:3px 4px 3px 6px !important; font-size:12px !important; color:rgb(${BONE} / .88) !important; text-align:left; cursor:pointer; border-bottom:1px solid rgb(${BONE} / .08) !important; }
${C} .gm-ov-marker-row:is(:hover, :focus-visible) { color:rgb(252 249 240) !important; outline:none !important; background:linear-gradient(90deg, rgb(${BONE} / .1), transparent) !important; }
${C} .gm-ov-marker-row[data-marker-tone="goal"] { background:linear-gradient(90deg, rgb(242 185 80 / .14), transparent) !important; }
${C} .gm-ov-marker-row[data-marker-tone="goal"] .gm-ov-marker-g { color:var(--dp-hand-hot, #ffd98c); }
${C} .gm-ov-marker-row[data-marker-tone="hostile"] :is(.gm-ov-marker-g, .gm-ov-marker-n) { color:var(--dp-danger, #ff5038); }
${C} .gm-ov-marker-g { font-size:13px; text-align:center; color:rgb(248 244 234); }
${C} .gm-ov-marker-n { font-weight:600; color:rgb(252 249 240); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
${C} .gm-ov-marker-k { font-size:12px; color:rgb(${BONE} / .64); white-space:nowrap; }
${C} .gm-ov-marker-d { font-family:var(--dp-face-num, "Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace); font-size:12px; color:var(--dp-phos, #dfeeff); font-variant-numeric:tabular-nums; white-space:nowrap; }

/* the route's own controls are words */
${C} .gm-ribbon-btn { ${PLAIN} ${LABEL} min-height:26px !important; padding:2px 0 2px 10px !important; font-size:12px !important; letter-spacing:.18em !important; color:rgb(248 244 234) !important; }
${C} .gm-ribbon-btn::before { ${RESET_PSEUDO} }
${C} .gm-ribbon-btn::after { ${RESET_PSEUDO} }
${C} .gm-ribbon-btn:not(:disabled):not([aria-disabled="true"]):is(:hover, :focus-visible) { outline:none !important; ${SEG()} }
/* the course in the inspector: its state in one line, its verbs as words; the itinerary rides the beam
   (leg callouts on the chart) and the Travel tab; the reasons stay for the reader, off the glass */
${C} .gm-right-inspector .gm-ribbon { margin:6px 0 0 !important; padding:0 !important; gap:4px !important; }
${C} .gm-right-inspector .gm-ribbon-main { display:block !important; }
${C} .gm-right-inspector .gm-ribbon-head { display:flex !important; flex-wrap:wrap; gap:0 !important; font-size:13px !important; line-height:1.35 !important; color:rgb(${BONE} / .86) !important; margin:0 !important; }
${C} .gm-right-inspector .gm-ribbon-arrival { order:-1; color:rgb(248 244 234) !important; }
${C} .gm-right-inspector .gm-ribbon-arrival:not(:empty)::before { content:none !important; }
${C} .gm-right-inspector .gm-ribbon-head:has(.gm-ribbon-arrival:not(:empty)) .gm-ribbon-status::before { content:" · "; }
${C} .gm-right-inspector .gm-ribbon-status { order:0; }
${C} .gm-inspector-actions:has(#gm-route-ribbon:not([hidden])) #gm-engage-reason { ${SR} }
${C} .gm-right-inspector :is(.gm-ribbon-legs, .gm-ribbon-meta, .gm-ribbon-reason) { ${SR} }
${C} .gm-right-inspector .gm-ribbon-btn[data-ribbon-action="engage"] { display:none !important; }
${C} .gm-right-inspector .gm-ribbon-actions.k-words { gap:0 20px !important; }
${C} .gm-ribbon-btn:is(:disabled, [aria-disabled="true"]) { color:rgb(${BONE} / .58) !important; }

${C} .gm-ribbon-actions.k-words { background:none !important; gap:4px 26px !important; }
${C} .gm-ribbon-status[data-ribbon-state="live"] { color:var(--dp-phos, #dfeeff) !important; }
${C} .gm-ribbon-leg[data-leg-state="active"] .gm-ribbon-leg-g { color:rgb(248 244 234) !important; }
${C} .gm-ribbon-haz[data-haz="watched"] { color:rgb(${BONE} / .86) !important; }


/* ============================ THE WIDE CHART (owner 2026-10-04: the map takes the screen) ========= */
/* The map is the hero. Above 820 px the page margin tightens, the header folds to two rows, and the
   lens rail becomes a DOCK: its lenses are icon beads at rest, and it opens over the map (never
   pushing it) while the pointer or the focus is in it. The clear field the chart fits itself to grows
   by about half, and nothing moves when the dock opens. */
@media (min-height: 820px) {
  ${C} { --k-margin: clamp(28px, 2.4vw, 48px); row-gap:10px !important; }
  ${C} .gm-head { grid-template-columns:minmax(0, 1fr) auto auto auto !important; grid-template-rows:auto auto !important; row-gap:6px !important; }
  ${C} .gm-title-lockup { grid-column:1 !important; grid-row:1 !important; flex-direction:row !important; align-items:baseline !important; gap:0 26px !important; flex-wrap:wrap; }
  ${C} .gm-title { font-size:clamp(22px, 1.6vw, 30px) !important; }
  ${C} .gm-rail { grid-column:1 !important; grid-row:2 !important; align-self:end; }
  ${C} .gm-search-container { grid-column:2 !important; grid-row:1 !important; width:clamp(220px, 19vw, 360px) !important; }
  ${C} .gm-hint-btn { grid-column:3 !important; grid-row:1 !important; }
  ${C} .gm-close { grid-column:4 !important; grid-row:1 !important; }
  ${C} .gm-weather { grid-column:2 / span 3 !important; grid-row:2 !important; align-self:end; }
  ${C} .gm-weather-bar { display:none !important; }
}
/* the foot keeps the stage's width on an ultrawide, like the header and the stage above it */
${C} .gm-apron { width:min(100%, var(--sf-stage-max)); margin-inline:auto; }
/* The deck must fit its allocated foot track; end alignment otherwise lets six rows grow
   upward across the inspector. The table keeps every route in its own scroll region. */
${C} .gm-apron .gm-deck { align-self:stretch; max-height:100%; overflow:hidden; }
${C} .gm-deck-table { flex:1 1 auto; overscroll-behavior:contain; }
${C} .gm-apron:has(.gm-deck:not([hidden])) { height:var(--gm-apron-h); }

/* ============================ SHORT SCREENS (below 820 px) ============================ */
/* The map is the hero: the heading and the foot fold to one short line each, and the chart takes
   the height (the clear field runs under the fading chrome). */
@media (max-height: 819px) {
  ${C} { padding-top:20px !important; padding-bottom:14px !important; row-gap:10px !important; }
  ${C} .gm-head { row-gap:4px !important; }
  ${C} .gm-title-lockup { grid-row:1 !important; flex-direction:row !important; align-items:baseline !important; gap:0 22px !important; flex-wrap:wrap; }
  ${C} .gm-title { font-size:clamp(20px, 3.4vh, 28px) !important; }
  ${C} .gm-stamp { white-space:nowrap; }
  ${C} .gm-rail { grid-row:2 / span 2 !important; align-self:end; }
  ${C} .gm-hint-btn, ${C} .gm-close { min-height:28px !important; }
  ${C} .gm-search-input.k-input { min-height:34px !important; }
  ${C} .gm-weather { display:flex !important; gap:0 12px; align-items:baseline; }
  ${C} :is(.gm-weather-terms, .gm-weather-bar) { display:none !important; }
  ${C} .gm-weather-head { white-space:nowrap !important; }
  ${C} .gm-rail-commodity label { white-space:normal !important; }
  ${C} .gm-tab.k-word { padding:2px 0 10px !important; }
  ${C} .gm-ins-plate { --gm-plate:72px; padding:4px 0 8px 6px; }
  /* the inspector's pinned verbs share the column with the sector's readings: on a short screen the
     explanatory sentences stand down to the screen reader and the framing words share one row, so the
     readings (the accordion) keep some of the column */
  ${C} :is(.gm-frame-reason, .gm-plot-reason) { ${SR} }
  /* MAPS-2: a disabled primary key always says why, even on a short screen */
  ${C} #gm-engage-route-btn:not([aria-disabled="true"]) + #gm-engage-reason { ${SR} }
  ${C} .gm-frame-group { flex-wrap:nowrap !important; gap:0 18px !important; }
  ${C} .gm-frame-group .gm-frame-btn { min-height:26px !important; }
  ${C} .gm-inspector-actions { gap:2px !important; }
  ${C} .gm-inspector-actions > * { flex-shrink:0; }
  ${C} :is(#gm-set-course-btn, .gm-plot-btn) { font-size:14px !important; padding:2px 0 4px 12px !important; }
  ${C} :is(#gm-set-course-btn, .gm-plot-btn) { min-height:calc(1.4em + 6px) !important; }
  ${C} #gm-engage-route-btn.orr-lampkey { margin-top:2px !important; }
  ${C} .gm-place-actions { gap:0 14px !important; }
}

/* A populated deck needs a real row below the short desktop chart, not a floating table.
   Keep the stage usable and let the frame scroll instead of compressing its action words. */
@media (max-height:819px) and (min-width:761px) and (max-width:1179px) {
  html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart[data-layout="compact"]:has(.gm-deck:not([hidden])) {
    grid-template-rows:max-content minmax(320px, 1fr) max-content !important;
    overflow-y:auto !important;
  }
}

/* a short wide window (1280x540): the collapsed dock's ten beads ran 374 px and the last lens
   (Hazard) sank under the foot. Here the beads sit closer so the whole spine clears the band. */
@media (max-height: 640px) and (min-width: 1101px) {
  ${C}[data-layout="wide"] .gm-left-rail:not(.is-open) .gm-layer-buttons { gap:6px !important; padding:2px 0; }
  ${C}[data-layout="wide"] .gm-left-rail:not(.is-open) .gm-layer-bank { gap:0 !important; }
  ${C}[data-layout="wide"] .gm-left-rail:not(.is-open) .gm-layer-btn.k-word { min-height:28px !important; }
}


/* a narrow desktop window (no phone sheet): the wide header's one row of title, search and two
   words gave the title a 0 px track and printed CONTROLS over CLOSE. Here the two words (CLOSE keeps
   its ESC) take the top row on the right, and the title, search, reading and scale each get a row. */
@media (max-width: 760px) {
  ${CD} .gm-head { grid-template-columns:minmax(0, 1fr) auto auto !important; grid-template-rows:auto !important; column-gap:18px !important; row-gap:8px !important; }
  ${CD} .gm-hint-btn { grid-column:2 !important; grid-row:1 !important; }
  ${CD} .gm-close { grid-column:3 !important; grid-row:1 !important; }
  ${CD} .gm-title-lockup { grid-column:1 / -1 !important; grid-row:2 !important; min-width:0; }
  ${CD} .gm-title { white-space:normal !important; overflow:visible !important; }
  ${CD} .gm-search-container { grid-column:1 / -1 !important; grid-row:3 !important; width:100% !important; }
  ${CD} .gm-weather { grid-column:1 / -1 !important; grid-row:4 !important; justify-self:start; text-align:left; }
  ${CD} .gm-rail { grid-column:1 / -1 !important; grid-row:5 !important; }
  ${CD} .gm-head .sf-journal-strip[data-surface="chart"] { grid-row:6 !important; }
  /* Desktop English tab strip (~875px) was one nowrap row; wrap starts only at 761px, so on
     narrow desktop Services/Discovery/History sat past the right edge with no pointer reach.
     Mirror the ≥761 wrap here (phone sheet already wraps under mobileScreenLayouts). */
  ${CD} .gm-tabs.k-words { display:flex !important; flex-wrap:wrap !important; align-items:end;
    width:100% !important; max-width:100% !important; min-width:0 !important; gap:8px 12px !important;
    grid-template-columns:none !important; }
  ${CD} .gm-tab.k-word { flex:0 0 auto !important; }
}

/* Compact/narrow hang: navigationStyles lays lenses as a wrapping row, but the orrery word
   rule keeps each lens at width:100%, so the band stacks ten full-width rows (~500px) inside a
   22%/40% max-height scroller — Faction/Hazard fall past the fold and Engage mashes the foot.
   Auto-width chips restore the intended wrap. */
${C}[data-layout="compact"] .gm-layer-btn.k-word,
${C}[data-layout="narrow"] .gm-layer-btn.k-word {
  width:auto !important; max-width:100% !important; flex:0 0 auto !important;
  padding-right:10px !important;
}
${C}[data-layout="compact"] .gm-layer-buttons,
${C}[data-layout="narrow"] .gm-layer-buttons,
${C}[data-layout="compact"] .gm-layer-bank,
${C}[data-layout="narrow"] .gm-layer-bank {
  flex-direction:row !important; flex-wrap:wrap !important; align-items:baseline !important;
  gap:2px 10px !important;
}

/* The compact lens dock floats over the chart viewport, so rings, routes and names drew straight
   through its words (DISCOVERY crossed by an orbit at 960×540). It reads as a card: a dark glass
   field under the spine, a hairline edge and a 10px radius. */
${C}[data-layout="compact"] .gm-left-rail {
  background:${SPINE}, rgb(8 11 18 / .82) !important;
  border:1px solid rgb(${BONE} / .16); border-radius:2px;
  -webkit-backdrop-filter:blur(6px); backdrop-filter:blur(6px);
  /* When the dock scrolls, the row under its foot fades out rather than being sliced by the edge;
     the bottom pad lets the last lens clear the fade at the end of the scroll. */
  padding-bottom:14px;
  -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 18px), transparent) !important;
  mask-image:linear-gradient(180deg, #000 calc(100% - 18px), transparent) !important;
}

/* Wrapping must preserve usable controls as well as fit the viewport. Expanded lens names
   and tab labels stay inside their chip, and keyboard focus remains distinct from selection.
   Phone controls keep the mobile sheet's larger touch targets. */
${COMPACT_DESKTOP} :is(.gm-layer-btn, .gm-tab).k-word {
  min-width:0 !important; max-width:100% !important; min-height:28px !important;
  height:auto !important; white-space:normal !important; overflow-wrap:anywhere;
}
${COMPACT_DESKTOP} .gm-layer-name { min-width:0; white-space:normal !important; overflow-wrap:anywhere; }
${COMPACT_DESKTOP} :is(.gm-layer-btn, .gm-tab).k-word:focus-visible {
  outline:2px solid var(--dp-hand, #f2b950) !important; outline-offset:-2px;
}

/* SHORT DENSIFY (ui-polish-364): below ~820 of height the narrow hang's 22% bound collapses to
   ~20px (scrollH 521 into clientH 20) and the compact hang's 40% still hides the last lenses
   under the foot. Raise a scroll-bound floor, densify the stacked head, and let the frame
   scroll so Engage Route clears the nav tape. */
/* SHORT + NARROW desktop: mirror the phone sheet's stack-and-scroll. A 461-tall narrow
   window cannot keep hang + absolute map + inspector + foot in one fold without mash; the page
   owns the scroll, the map is a sized band (not inset:0), and the inspector runs its full
   length so tabs and ENGAGE ROUTE stay on-page instead of clipped inside a 30% pane. */
@media (max-height: 819px) and (max-width: 760px) {
  html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart[data-layout="narrow"] {
    overflow-y:auto !important; overflow-x:hidden !important;
    grid-template-rows:repeat(3, max-content) !important; align-content:start !important;
    background-attachment:local !important;
  }
  ${CD} .gm-head { row-gap:4px !important; }
  ${CD} .gm-search-input.k-input { min-height:30px !important; padding-bottom:6px !important; }
  ${CD} .gm-weather { margin:0 !important; }
  ${CD} .gm-body-container {
    grid-template-rows:repeat(3, max-content) !important; row-gap:8px !important;
    overflow:visible !important; min-height:0 !important;
  }
  ${CD} .gm-left-rail {
    position:relative; z-index:1;
    max-height:max(64px, 20vh) !important; overflow-x:hidden !important; overflow-y:auto !important;
    -webkit-mask-image:none !important; mask-image:none !important;
  }
  ${CD} .gm-viewport {
    position:relative !important; inset:auto !important; z-index:0 !important;
    grid-area:stage; height:clamp(160px, 36vh, 280px); width:auto !important;
  }
  ${CD} .gm-right-inspector {
    position:relative; z-index:1;
    max-height:none !important; overflow:visible !important;
  }
  ${CD} .gm-apron { max-height:none !important; position:relative; z-index:2; }
  ${CD} .gm-tab.k-word { padding:2px 0 8px !important; letter-spacing:.08em !important; }
  ${CD} .gm-ins-plate { --gm-plate:64px; padding:2px 0 6px 4px; }
  ${CD} .gm-frame-group { flex-wrap:wrap !important; }
  ${CD} .gm-frame-group .gm-frame-btn {
    max-width:100% !important; white-space:normal !important; text-align:left !important; line-height:1.25 !important;
  }
}

@media (max-height: 640px) and (min-width: 761px) and (max-width: 1179px) {
  html:not([data-sf-mobile="1"]) body #screens #sf-galaxymap.of-chart.orr-chart[data-layout="compact"] {
    overflow-y:auto !important; overflow-x:hidden !important;
  }
  ${C}[data-layout="compact"] .gm-left-rail {
    max-height:max(72px, 24vh) !important; overflow-x:hidden !important; overflow-y:auto !important;
  }
  ${C}[data-layout="compact"] .gm-apron { position:relative; z-index:3; }
  /* Engage Route's lamp key hung ~14–16px into the foot tape at 801×461. Keep the inspector
     a height-bound scroller so the key stays inside the column above the apron. */
  ${C}[data-layout="compact"] .gm-body-container { min-height:0 !important; overflow:hidden !important; }
  ${C}[data-layout="compact"] .gm-right-inspector {
    max-height:100% !important; min-height:0 !important;
    overflow-x:hidden !important; overflow-y:auto !important;
    padding-bottom:0 !important;
  }
  ${C}[data-layout="compact"] .gm-inspector-actions { margin:0 !important; padding-bottom:2px !important; flex-shrink:0; }
  ${C}[data-layout="compact"] #gm-engage-route-btn.orr-lampkey { margin-top:0 !important; margin-bottom:0 !important; }
  ${C}[data-layout="compact"] .gm-tabs.k-words { gap:6px 10px !important; }
  ${C}[data-layout="compact"] .gm-tab.k-word { padding:1px 0 7px !important; }
}

/* the two ways back keep their whole words above phone width: a second row, never a clipped ZOOM
   (after the short-screen block, which folds them onto one nowrap row) */
@media (min-width: 761px) {
  ${C} .gm-frame-group { flex-wrap:wrap !important; row-gap:0 !important; }
}
@media (min-width: 761px) and (max-width: 1179px) {
  ${C} .gm-frame-group .gm-frame-btn { max-width:100% !important; white-space:normal !important; text-align:left !important; line-height:1.25 !important; }
}

/* The rail's reading: a route alternative and an inspector note are sentences, not legend words. In caps with
   tracking they had 71px to wrap in (34px went to the marker gutter) and "CHEAPEST" broke mid-word. Sentence
   case, untracked, wrapped at spaces only; the gutter keeps the marker's 16px. */
${C} :is(.gm-rail-item, .gm-rail-item-t, .gm-rail-item-s, .gm-ins-note) {
  text-transform:none !important; letter-spacing:0 !important; overflow-wrap:normal !important; word-break:normal !important; }
${C} .gm-rail-item { padding-left:16px !important; padding-right:6px !important; }
${C} .gm-rail-item-t { overflow:visible !important; font-size:13px !important; line-height:1.3 !important; }
${C} .gm-rail-item-s { line-height:1.35 !important; }
${C} .gm-ins-note { line-height:1.4 !important; }

/* >>> flat system */
/* ============================ THE FLAT SYSTEM ======================================== */

/* Keep labels clear of the moving sky. */
${F} :where(*) { text-shadow:none !important; }
${F} :is(.gm-head, .gm-body-container, .gm-apron, .gmh-tools)::before, ${F} .gm-body-container::after { content:none !important; display:none !important; }
${F} .orr-chart-lever, ${F} .orr-chart-tabscale { display:none !important; }
${F} :is(button, .k-word, summary, input, select, a, [role="button"], [role="link"], [tabindex]):focus-visible {
  outline:2px solid ${GOLD} !important; outline-offset:2px !important; }

${F} .gmh-tools { background:${PANEL} !important; border:1px solid ${LINE} !important; border-radius:2px !important; box-shadow:none !important; }

/* ==== words =================================================================================== */
/* keys and labels read in sentence case, untracked */
${F} :is(.gm-stamp, .gm-scale-btn, .gm-hint-btn, .gm-close, .gm-places-btn, .gm-frame-btn, .gm-ins-kind, .gm-ins-title,
  .gm-ins-target-name, .gm-ov-marker-row, .gm-ov-marker-k, .gm-ov-marker-d, .gm-ribbon-btn, .gm-place-btn,
  .gm-ov-wp-kind, .gm-ov-mission-switch-k, .gm-layer-bank-title, .gm-layer-btn, .gmh-wire__text, #gm-set-course-btn, .gm-plot-btn) {
  text-transform:none !important; letter-spacing:0 !important; }
${F} .gm-rail-commodity :is(label, .sf-select__field, .sf-select__opt) { text-transform:none !important; letter-spacing:0 !important; }
${F} .gm-title { font-size:clamp(24px, 2.9vw, 52px) !important; line-height:.95 !important; text-transform:uppercase !important; }
${F} .gm-stamp { color:${GOLD} !important; font-size:15px !important; }

/* ==== the head ================================================================================ */
${F} :is(.gm-hint-btn, .gm-close, .gm-places-btn) {
  background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important;
  font-size:13px !important; font-weight:600 !important; min-height:32px !important; padding:5px 12px !important; justify-content:center !important; }
${F} :is(.gm-hint-btn, .gm-close, .gm-places-btn):not(:disabled):is(:hover, :focus-visible) { background:${KEY_HOT} !important; }
${F} .gm-places-btn { top:0 !important; bottom:0 !important; right:0 !important; min-height:0 !important; }
${F} .gm-hint-btn::after, ${F} .gm-hint-btn::before { content:none !important; display:none !important; }
${F} .gm-close.k-word::after { content:"Esc" !important; display:inline-flex !important; align-items:center !important; margin-left:10px !important; padding:0 6px !important;
  border:1px solid ${LINE} !important; border-radius:2px !important; background:#0c0c0d !important; color:${MUTE} !important;
  font:600 12px var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif) !important; letter-spacing:0 !important; line-height:18px !important; }
${F} .gm-search-input.k-input { background:#0c0c0d !important; background-image:none !important; border:1px solid ${LINE} !important; border-radius:2px !important; }
${F} .gm-search-input.k-input:focus { background-image:none !important; border-color:${LINE} !important; }
/* the scale words are a key strip: the current one by its gold edge */
${F} .gm-scale-buttons.k-words { gap:0 6px !important; padding:0 0 6px !important; }
${F} .gm-scale-btn.k-word { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important;
  font-size:13px !important; font-weight:600 !important; padding:3px 12px !important; min-height:28px !important; justify-content:center !important; }
${F} .gm-scale-btn.k-word:is(:hover) { background:${KEY_HOT} !important; }
${F} .gm-scale-btn.k-word:is([aria-pressed="true"], .is-current) { background:${GOLD_TINT} !important; border-color:${GOLD} !important; color:${GOLD_TEXT} !important; }
${F} .gm-scale-btn.k-word::after { content:none !important; display:none !important; }
/* the weather wire and the zoom tools sit over the map: flat words and a flat plate */
${F} .gmh-wire__bar { background:none !important; border:0 !important; box-shadow:none !important; }
${F} .gmh-wire__text { color:${MUTE} !important; font-size:12px !important; font-weight:600 !important; }
${F} .gmh-lamp { box-shadow:none !important; border-radius:50% !important; }
${F} .gmh-tool { background:transparent !important; border:0 !important; border-radius:2px !important; color:${INK} !important; box-shadow:none !important; }
${F} .gmh-tool::before, ${F} .gmh-tool::after { content:none !important; display:none !important; }
${F} .gmh-tool:is(:hover, :focus-visible) { background:${KEY_HOT} !important; }
${F} .gmh-tool:is([aria-pressed="true"], .is-active, .active) { background:${GOLD_TINT} !important; color:${GOLD_TEXT} !important; }

/* ==== the rail ================================================================================ */
/* the four lenses: on is the gold edge, off a dark key */
${F} .gm-lens-chip { border-radius:2px !important; font-weight:600 !important; }
${F} .gm-lens-chip[aria-pressed="true"] { background:${GOLD_TINT} !important; border:1px solid ${GOLD} !important; color:${GOLD_TEXT} !important; }
${F} .gm-lens-chip:not([aria-pressed="true"]) { background:${KEY} !important; border:1px solid ${LINE} !important; color:${INK} !important; }
${F} .gm-lens-chip:not([aria-pressed="true"]):is(:hover, :focus-visible) { background:${KEY_HOT} !important; }
${F} .gm-lens-chip::before, ${F} .gm-lens-chip::after { content:none !important; display:none !important; }
/* a section and a row keep their tick, in a 16px gutter of its own (it stood 10px into the first word) */
${F} .gm-rail-sum { padding-left:16px !important; border-radius:2px !important; }
${F} .gm-rail-sum::before { left:2px !important; width:8px !important; height:2px !important; margin-top:-1px !important; background:rgb(255 255 255 / .3) !important; }
${F} .gm-rail-sec[open] > .gm-rail-sum::before { background:${GOLD} !important; }
${F} .gm-rail-sum:is(:hover, :focus-visible) { background:rgb(255 255 255 / .05) !important; color:${INK} !important; }
${F} .gm-rail-item { padding-left:16px !important; border-radius:2px !important; }
${F} .gm-rail-item::before { top:13px !important; margin-top:0 !important; left:2px !important; width:8px !important; height:2px !important; background:rgb(255 255 255 / .24) !important; }
${F} .gm-rail-item:is(.is-tracked, .is-current)::before { background:${GOLD} !important; }
${F} .gm-rail-item:is(:hover, :focus-visible) { background:rgb(255 255 255 / .05) !important; }
${F} .gm-rail-item-tag { color:${GOLD_TEXT} !important; }
${F} .gm-rail-item-s, ${F} .gm-ins-note { color:${MUTE} !important; }
${F} .gm-rail-legend, ${F} .gm-hint-text, ${F} .gm-rail-add { margin-left:16px !important; }
${F} .gm-layer-btn.k-word { padding-left:16px !important; border-radius:2px !important; color:${MUTE} !important; }
${F} .gm-layer-btn.k-word::before { left:5px !important; width:6px !important; height:6px !important; margin-top:-3px !important; border-radius:50% !important; background:rgb(255 255 255 / .3) !important; }
${F} .gm-layer-btn.k-word:is([aria-pressed="true"], .active) { color:${INK} !important; background:${KEY} !important; }
${F} .gm-layer-btn.k-word:is([aria-pressed="true"], .active)::before { width:6px !important; height:6px !important; margin-top:-3px !important; background:${GOLD} !important; }
${F} .gm-layer-btn.k-word:hover { background:${KEY_HOT} !important; color:${INK} !important; }
${F} .gm-layer-state { display:none !important; }
${F} .gm-rail-commodity { padding-left:16px !important; }
${F} .gm-rail-commodity :is(select, .sf-select__field) { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; padding:2px 8px !important; min-height:26px !important; }
${F} .gm-rail-commodity .sf-select__field::before { box-shadow:none !important; background:${GOLD} !important; }

/* ==== the inspector =========================================================================== */
${F} .gm-tabs.k-words { padding:0 0 10px !important; }
${F} .gm-tab.k-word { padding:4px 10px !important; border-radius:2px !important; color:${MUTE} !important; font-size:13px !important; font-weight:600 !important; min-height:24px !important; }
${F} .gm-tab.k-word:is(:hover, :focus-visible) { color:${INK} !important; background:rgb(255 255 255 / .05) !important; }
${F} .gm-tab.k-word[aria-selected="true"], ${F} .gm-tab.k-word[aria-selected="true"]:is(:hover, :focus-visible) {
  background:${GOLD_TINT} !important; box-shadow:inset 0 0 0 1px ${GOLD} !important; color:${GOLD_TEXT} !important; }
/* Keyboard focus on a tab is the kit's pale ring set inside the chip (orrery/tokens.js: the strip scrolls
   and would clip a ring outside it). On the selected tab that ring takes the place of the gold edge,
   so the ring reads against the tint and not against a second gold line beside it. */
${F} .gm-tab.k-word[aria-selected="true"]:focus-visible { box-shadow:none !important; }
/* A holder named in an inspector row is a door: a full 24 px target, with room under it so its focus
   ring does not lie on the words wrapped below. */
${F} .gm-ins-row-val [data-entity] { display:inline-block; padding-block:2px; margin-bottom:6px; }
${F} .gm-frame-group .gm-frame-btn { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important;
  font-size:13px !important; font-weight:600 !important; padding:5px 12px !important; }
${F} .gm-frame-group .gm-frame-btn:not(:disabled):is(:hover, :focus-visible) { background:${KEY_HOT} !important; border-color:${LINE} !important; }
${F} .gm-frame-group .gm-frame-btn:disabled { color:${MUTE} !important; border-color:${LINE_SOFT} !important; background:${KEY} !important; }
${F} :is(.gm-frame-reason, .gm-plot-reason, .gm-engage-reason, .gm-ribbon-reason) { color:${MUTE} !important; }
${F} :is(#gm-set-course-btn, .gm-plot-btn) { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${GOLD_TEXT} !important;
  font-size:14px !important; font-weight:650 !important; padding:6px 14px !important; }
${F} :is(#gm-set-course-btn, .gm-plot-btn):not(:disabled):is(:hover, :focus-visible) { background:${KEY_HOT} !important; color:${GOLD_TEXT} !important; }
${F} :is(#gm-set-course-btn, .gm-plot-btn):disabled { color:${MUTE} !important; }
${F} .gm-place-btn { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important;
  font-size:13px !important; font-weight:600 !important; padding:4px 12px !important; }
/* Engage route: the one filled key */
${F} #gm-engage-route-btn.orr-lampkey { background:${GOLD} !important; border:1px solid ${GOLD} !important; border-radius:2px !important; color:#141414 !important;
  font-size:15px !important; font-weight:700 !important; padding:0 18px !important; min-height:40px !important; }
${F} #gm-engage-route-btn .orr-lampkey__word { text-transform:none !important; letter-spacing:0 !important; font-size:15px !important; font-weight:700 !important;
  font-family:var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif) !important; text-shadow:none !important; }
${F} #gm-engage-route-btn.orr-lampkey::before, ${F} #gm-engage-route-btn.orr-lampkey::after, ${F} #gm-engage-route-btn .orr-lampkey__rim,
${F} #gm-engage-route-btn.orr-lampkey.is-locking::before { content:none !important; display:none !important; }
${F} #gm-engage-route-btn.orr-lampkey:not(:disabled):is(:hover, :focus-visible) { background:${GOLD_HOT} !important; color:#141414 !important; }
${F} #gm-engage-route-btn.orr-lampkey:disabled { background:${KEY} !important; border-color:${LINE} !important; color:${MUTE} !important; }
${F} #gm-engage-route-btn.orr-lampkey.is-locking { background:${GOLD_HOT} !important; color:#141414 !important; }
${F} #gm-engage-route-btn.orr-lampkey[data-engage-state="nav:abortRoute"] { background:#ff7b6e !important; border-color:#ff7b6e !important; }
${F} .gm-ribbon-btn { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important;
  font-size:13px !important; font-weight:600 !important; padding:4px 12px !important; min-height:28px !important; }
${F} .gm-ribbon-btn:not(:disabled):not([aria-disabled="true"]):is(:hover, :focus-visible) { background:${KEY_HOT} !important; }
${F} .gm-ribbon-btn:is(:disabled, [aria-disabled="true"]) { color:${MUTE} !important; border-color:${LINE_SOFT} !important; }
${F} .gm-right-inspector .gm-ribbon-actions.k-words { gap:6px !important; }
/* the readings: a muted label over an ink value */
${F} .gm-ins-kind { color:${MUTE} !important; font-size:12px !important; font-weight:600 !important; }
${F} .gm-ins-title { color:${GOLD_TEXT} !important; font-size:12px !important; font-weight:600 !important; }
${F} .gm-ins-target-name { font-weight:700 !important; font-variation-settings:"wdth" 112, "wght" 700 !important; }
${F} .gm-ins-target-name .sf-entity-link { text-decoration:none !important; }
${F} .gm-ins-target-name .sf-entity-link:is(:hover, :focus-visible) { text-decoration:underline !important; }
${F} .gm-ins-row { color:${MUTE} !important; }
${F} .gm-ins-row-val, ${F} .gm-ov-wp-dist { color:${INK} !important; }
${F} .gm-ins-section { background-image:linear-gradient(${LINE_SOFT}, ${LINE_SOFT}) !important; background-size:100% 1px !important; }
${F} .gm-ov-mission-pill { border-radius:2px !important; color:${INK} !important; }
${F} .gm-ov-mission-pill.is-active { background:${GOLD_TINT} !important; border:0 !important; box-shadow:inset 0 0 0 1px ${GOLD} !important; color:${GOLD_TEXT} !important; }
${F} .gm-ov-mission-pill:is(:hover, :focus-visible) { background:${KEY_HOT} !important; }
${F} .gm-ov-mission-pill.is-active:is(:hover, :focus-visible) { background:${GOLD_TINT} !important; }
${F} .gm-ov-marker-row { border-bottom:1px solid ${LINE_SOFT} !important; color:${INK} !important; border-radius:2px !important; }
${F} .gm-ov-marker-row[data-marker-tone="goal"] { background:${GOLD_TINT} !important; }
${F} .gm-ov-marker-row:not([data-marker-tone="goal"]):is(:hover, :focus-visible) { background:rgb(255 255 255 / .05) !important; }
${F} .gm-ov-marker-k { color:${MUTE} !important; font-size:12px !important; }
${F} .gm-ov-marker-d { color:${MUTE} !important; font-family:var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif) !important; font-size:12px !important; }
${F} .gm-ins-plate__art { background:#0c0c0d !important; box-shadow:none !important; border:1px solid ${LINE} !important; }

${F} .gm-head, ${F} .gm-right-inspector, ${F} .gm-left-rail {
  background:radial-gradient(circle at 6px 6px,#a7a399 1px,#17191c 2px,transparent 3px),
    radial-gradient(circle at calc(100% - 6px) 6px,#a7a399 1px,#17191c 2px,transparent 3px),
    linear-gradient(110deg,#171c21f5,#080e15e6) !important;
  border:1px solid ${LINE} !important; padding:12px !important;
}
${F} :is(.gm-right-inspector,.gmh-wire,#gm-engage-route-btn)[hidden] { display:none !important; }
${F} :is(.gm-details-toggle, .gm-trade-toggle), ${F} .gm-locate-goal:not([hidden]) {
  padding:8px !important; min-height:38px; color:${INK}; background:${KEY}; cursor:pointer;
  border:1px solid ${LINE}; font:700 14px/1.2 var(--dp-face-read); overflow-wrap:anywhere;
}
${F} .gm-tools > summary { display:list-item; color:${INK}; cursor:pointer; font:700 14px/1.2 var(--dp-face-read); padding:10px 0; }
${F} .gm-tools:not([open]) > :not(summary) { display:none !important; }
${F} :is(.gm-details-toggle, .gm-trade-toggle) { margin-bottom:6px; width:100%; }
${F} .gm-left-rail { mask-image:none !important; }
${F} [data-chart-state]:not(:empty)::before { content:" \\00b7 "; }
/* opened, it lies over the map wide enough for its words */
${F}[data-layout="wide"] .gm-left-rail:has(details[open]) { width:270px !important; z-index:2; }
${F}[data-layout="wide"]:has(.gm-left-rail details[open]) .gmh-tools { margin-left:120px !important; }
${F} .gm-locate-goal:not([hidden]), ${F} :is(.gm-details-toggle, .gm-trade-toggle)[aria-expanded=true] { background:${GOLD} !important; color:#141414 !important; }
${F} .gm-locate-goal:not([hidden]) { display:block; width:100%; min-height:46px; font:400 15px/1.1 var(--dp-face-stencil); text-align:center; padding-inline:2px !important; }
${F} .gm-locate-action { color:inherit !important; font:inherit !important; text-transform:uppercase; white-space:nowrap; }
/* the key opens the way Tools does */
${F} .gm-left-rail > .gm-rail-sec > .gm-rail-sum { color:${INK} !important; }
${F} .gm-left-rail > .gm-rail-sec > .gm-rail-sum > .gm-rail-sum-t { display:inline !important; }
${F} .gm-left-rail > .gm-rail-sec > .gm-rail-sum::before { content:none !important; display:none !important; }
${F} .gm-scale-btn[aria-pressed=true] { background:${GOLD} !important; color:#141414 !important; }
${F} .gm-apron:not(:has(:is(.gm-deck, .gm-ribbon):not([hidden]))) { height:0 !important; padding:0 !important; }
/* the trade table reads on a solid panel, never on the map's own marks */
${F} .gm-deck { background:${PANEL}; border:1px solid ${LINE}; border-radius:2px; padding:8px 12px; box-sizing:border-box; }
${F} .gm-deck-cols { background:${PANEL}; }
${F}[data-layout="compact"] .gm-apron:not(:has(.gm-ribbon:not([hidden]))) .gm-deck { grid-column:1 / -1; }
/* no table on a narrow chart, and none while a flight plan has its space: no key for it either */
${F}[data-layout="narrow"] .gm-trade-toggle,
${F}:has(.gm-right-inspector:not([hidden]) .gm-flight-preview) .gm-trade-toggle { display:none !important; }
/* Give a selected flight plan the trade table's space. An engaged route
   still owns its ribbon and the pilot's way out of the chart. */
${F}:has(.gm-right-inspector:not([hidden]) .gm-flight-preview) .gm-deck { display:none !important; }
${F}:has(.gm-right-inspector:not([hidden]) .gm-flight-preview) .gm-apron:not(:has(.gm-ribbon:not([hidden]))) {
  height:0 !important; min-height:0 !important; padding:0 !important;
}
${F} .gm-inspector-content:has(.gm-parity-key) > * { flex-shrink:0 !important; }
${F} .gm-flight-preview { color:${INK}; font-size:14px; line-height:1.35; margin:0 5px 12px 0; }
${F} .gm-fb-lead { margin-top:4px; }
${F} .gm-fb-plan {
  display:grid; grid-template-columns:minmax(0,1.13fr) minmax(0,1fr); gap:9px; align-items:center;
  margin:10px 0; border-block:1px solid ${LINE}; padding:6px 0; font-size:13px; line-height:1.35;
}
${F} .gm-fb-plan svg { width:100%; max-width:176px; justify-self:center; }
${F} .gm-fb-plan b { display:block; ${LABEL} font-size:12px; }
${F} .gm-fb-high { color:${GOLD_HOT}; }
${F} .gm-fb-low { color:#75dfff; margin-top:8px; }
${F} .gm-fb-wall { stroke:#77818c; stroke-width:26; }
${F} .gm-fb-bank { stroke:#ff89bd; stroke-width:26; }
${F} .gm-fb-bridge { stroke:#77d5ff; stroke-width:20; }
${F} .gm-fb-outer { stroke:${GOLD}; stroke-width:8; stroke-dasharray:15 9; }
${F} .gm-fb-stud { fill:${GOLD_HOT}; }
${F} .gm-fb-inner { stroke:#75dfff; stroke-width:6; }
${F} .gm-fb-keys { font-size:13px; line-height:1.45; }
${F} .gm-fb-bank-note { color:#ff9ec1; margin:0 0 6px; }
${F} .gm-fb-crest { display:grid; grid-template-columns:46% 1fr; align-items:center; gap:8px; font-size:13px; margin:0 0 8px; }
${F} .gm-fb-crest svg, ${F} .gm-fb-crest b { color:#acff86; }
${F} .gm-fb-crest svg { width:100%; }
${F} .gm-fb-job { border-left:2px solid ${GOLD}; margin-top:8px; padding-left:8px; }
${F} .gm-fb-job b { color:${GOLD_TEXT}; }
@media (forced-colors:active) {
  ${F} .gm-fb-plan svg path { stroke:CanvasText; }
  ${F} .gm-fb-plan svg .gm-fb-bridge { stroke:LinkText; stroke-dasharray:28 6; }
  ${F} .gm-fb-stud { fill:CanvasText; }
}
${F}[data-layout=wide] .gm-body-container:has(.gm-right-inspector[hidden]) { grid-template-columns:var(--gm-rail-w) 1fr 0 !important; }
@media(pointer:coarse) {
  ${F} :is(.gm-details-toggle, .gm-trade-toggle) { min-height:44px; margin:0; }
}


/* Short desktop windows have room for the five chart controls across
   the map. Full-width keys used to bury everything after Find Goal in a
   24vh scroller. Keep the phone's separate touch layout intact. */
@media (min-width:761px) and (max-width:1179px) and (pointer:fine) {
  ${F}[data-layout="compact"] .gm-left-rail {
    display:flex !important; flex-wrap:wrap !important; align-items:center !important;
    align-content:start; gap:4px !important; padding:6px 8px !important;
    max-height:min(45vh, 290px) !important; overflow:auto !important;
  }
  ${F}[data-layout="compact"] .gm-left-rail > :is(button,details:not([open])) {
    flex:1 0 auto !important; width:auto !important; min-width:0 !important;
    margin:0 !important; box-sizing:border-box; white-space:nowrap;
  }
  ${F}[data-layout="compact"] .gm-left-rail > button {
    min-height:34px !important; padding:6px 9px !important; font-size:13px !important;
  }
  ${F}[data-layout="compact"] .gm-left-rail > details { padding:0 !important; }
  ${F}[data-layout="compact"] .gm-left-rail > details > summary {
    padding:9px 4px !important; text-align:center; font-size:13px !important; line-height:16px !important;
    box-sizing:border-box; min-height:34px;
  }
  ${F}[data-layout="compact"] .gm-left-rail > details[open] {
    flex:1 0 100% !important; max-width:100%; min-width:0;
  }
  ${F}[data-layout="compact"] .gm-left-rail > details[open] > summary {
    position:sticky; top:0; z-index:1; text-align:left; background:${PANEL}; color:${GOLD} !important;
  }
  ${F}[data-layout="compact"] .gm-search-container { width:clamp(266px, 31vw, 340px) !important; }
}
@media (min-width:761px) and (max-width:1179px) and (max-height:540px) and (pointer:fine) {
  ${F}[data-layout="compact"] { padding-block:10px !important; row-gap:6px !important; }
  ${F}[data-layout="compact"] .gm-head { padding:8px 12px !important; column-gap:12px !important; }
  ${F}[data-layout="compact"] .gm-title-lockup { gap:3px 12px !important; }
  ${F}[data-layout="compact"] .gm-title { font-size:20px !important; }
  ${F}[data-layout="compact"] .gm-stamp { font-size:13px !important; }
}

/* The chart shares the bridge's amber keys. Keep plotted distances,
   pointer coordinates and tool hit areas stationary through every change. */
${F} .gm-scale-mark { display:none; pointer-events:none; flex:none; width:18px; height:18px; }
@media (min-width:1100px) and (min-height:630px) {
  ${F}[data-layout="wide"] .gm-scale-mark { display:block; margin-right:5px; }
  ${F}[data-layout="wide"] .gm-frame-group { display:flex; gap:5px !important; flex-wrap:wrap; }
  ${F}[data-layout="wide"] .gm-frame-group .gm-frame-btn { flex:1 1 auto; justify-content:flex-start !important; }
}
@media (forced-colors:none) {
  ${F} :is(.gm-scale-btn.k-word, .gm-tab.k-word) {
    position:relative; border-radius:0 !important; isolation:isolate;
  }
  ${F} :is(.gm-scale-btn.k-word, .gm-tab.k-word)::before {
    content:"" !important; display:block !important; pointer-events:none;
    position:absolute !important; inset:auto 4px 1px !important; height:3px !important; width:auto !important;
    margin:0 !important; background:#ffcf5c !important; transform:none !important; scale:0 1;
    opacity:1 !important; transform-origin:left; border:0 !important; box-shadow:none !important;
  }
  ${F} :is(.gm-scale-btn.k-word, .gm-tab.k-word):is(:hover,:focus-visible)::before { scale:1; }
  ${F} .gm-scale-btn.k-word:is([aria-pressed="true"],.is-current),
  ${F} .gm-tabs .gm-tab.k-word[aria-selected="true"] {
    background:#f7b83d !important; color:#110f0a !important; border-color:#f7b83d !important;
    box-shadow:none !important;
  }
  ${F} :is(.gm-scale-btn.k-word[aria-pressed="true"],.gm-tab.k-word[aria-selected="true"])::before {
    scale:1; background:repeating-linear-gradient(115deg,#110f0a 0 3px,transparent 3px 6px) !important;
    inset:auto 1px 0 auto !important; width:18px !important; height:4px !important;
  }
  ${F} .gm-locate-goal:not([hidden]),
  ${F} #gm-engage-route-btn.orr-lampkey:enabled:not([aria-disabled="true"],[data-engage-state="nav:abortRoute"],.is-locking) {
    background:repeating-linear-gradient(115deg,#110f0a 0 3px,transparent 3px 8px) left / 7px 100% no-repeat,#f7b83d !important;
    border-radius:0 !important; color:#110f0a !important;
  }
  ${F} :is(.gm-details-toggle,.gm-trade-toggle)[aria-expanded=true] {
    color:#fbd790 !important; background:#302517 !important; box-shadow:inset 4px 0 #f7b83d;
  }
  ${F} .gm-locate-action { display:inline-block; }
  ${F} .gmh-tool:not(:disabled):is(:hover,:focus-visible),
  ${F} :is(.gm-places-btn,.gm-hint-btn,.gm-close,.gm-place-filter,.gm-rail-sum,.gm-tools > summary):is(:hover,:focus-visible) {
    color:#ffcf5c !important; background:#382c1d !important;
  }
  ${F} .gm-search-item:is(:hover,:focus-visible,[aria-selected="true"]), ${F} .gm-site-row:is(:hover,:focus-visible) {
    background:#332719 !important; box-shadow:inset 3px 0 #f7b83d;
  }
  ${F}:not(.sf-reduce-motion *, .sf-reduce-flash *) {
    & .gm-scale-btn:not([aria-pressed="true"]):is(:hover,:focus-visible) .gm-scale-mark { rotate:12deg; scale:1.1; }
    & .gm-scale-mark { transition:rotate 175ms ease-out,scale 155ms ease-out; }
    & .gm-scale-btn[aria-pressed="true"] .gm-scale-mark { animation:gm-focus 320ms cubic-bezier(.15,.83,.3,1); }
    &.sf-screen--arriving .gm-title { transform-origin:left; animation:gm-title-seat 290ms cubic-bezier(.18,.82,.3,1); }
    & .gm-scale-btn.k-word::before, & .gm-tab.k-word::before { transition:scale 155ms cubic-bezier(.16,.84,.26,1); }
    & :is(.gm-scale-btn.k-word[aria-pressed="true"],.gm-tab.k-word[aria-selected="true"])::before { animation:gm-catch 225ms ease-out; }
    & :is(.gmh-tool svg,.gm-ov-marker-g,.gm-search-item-name,.gm-locate-action,.gm-rail-sum-t,.gm-ribbon-leg-g) {
      transition:scale 150ms ease-out,translate 165ms cubic-bezier(.2,1.46,.4,1),rotate 180ms ease-out;
    }
    & .gmh-tool:not(:disabled):is(:hover,:focus-visible) svg { scale:1.23; }
    & .gmh-tool:not(:disabled):active svg { scale:.86; transition-duration:45ms; }
    & .gm-site-row:is(:hover,:focus-visible) .gm-ov-marker-g { rotate:45deg; scale:1.2; }
    & :is(.gm-search-item,.gm-locate-goal,.gm-ribbon-leg):is(:hover,:focus-visible)
      :is(.gm-search-item-name,.gm-locate-action,.gm-ribbon-leg-g) { translate:3px 0; }
    & .gm-locate-goal:active .gm-locate-action { scale:.95 .92; }
    & .gm-right-inspector:not([hidden]), & .gm-search-results:not([hidden]), & .gm-deck:not([hidden]) {
      animation:gm-open 205ms cubic-bezier(.14,.84,.31,1);
    }
    & .gm-rail-sec[open] > :not(summary), & .gm-tools[open] > :not(summary) { animation:gm-index 155ms ease-out; }
  }
}
@keyframes gm-catch { from { translate:-12px 0; } 65% { translate:1px 0; } to { translate:0; } }
@keyframes gm-focus { from { rotate:-60deg; scale:.65; } 62% { rotate:10deg; scale:1.12; } to { rotate:0deg; scale:1; } }
@keyframes gm-open { from { clip-path:inset(0 0 86% 0); } to { clip-path:inset(0); } }
@keyframes gm-index { from { translate:-5px 0; opacity:.5; } }
@keyframes gm-title-seat { from { scale:.92 1.08; } 62% { scale:1.012 .97; } to { scale:1; } }

@media (forced-colors:active) {
  ${C} .gm-left-rail { background:none !important; }
  /* Icon-only controls sit over authored canvas pixels, which the system palette cannot recolor. */
  ${C} :is(.gm-layer-btn.k-word, .gmh-tool) {
    color:CanvasText !important; background:Canvas !important; border:1px solid CanvasText !important;
  }
  ${C} .gm-layer-btn.k-word:is([aria-pressed="true"], .active) { color:HighlightText !important; background:Highlight !important; }
  ${C} .gm-layer-ico { color:inherit !important; filter:none !important; }
  ${C} :is(.gm-layer-btn.k-word, .gmh-tool):focus-visible { outline:2px solid Highlight !important; outline-offset:2px !important; }
  ${C} .gm-layer-state { background:Highlight !important; box-shadow:none !important; }
  ${C} .orr-chart-lever, ${C} .orr-chart-tabscale { display:none; }
}

/* Chart controls sit in the same graphite frame as the optics. */
@media (forced-colors:none) {
  ${F} :is(.gm-head,.gmh-tools,.gm-left-rail,.gm-right-inspector) {
    background:linear-gradient(160deg,#182532f7,#080e17f7 80%) !important;
    border-color:#a5ccdf42 !important; box-shadow:inset 0 1px #d9efff14,0 4px 10px #0004 !important;
  }
  ${F} .gm-head .gm-search-input {
    background:#050d16 !important; border:1px solid #6c91a872 !important;
    color:#f6f5ed !important; box-sizing:border-box;
  }
  ${F} .gm-search-container:focus-within .gm-search-input { border-color:#95dbf3 !important; }
  ${F} .gm-search-container .gm-places-btn:not(:hover,:focus-visible) {
    background:#183448 !important; color:#b2eaff !important; border-color:#619cb5aa !important;
  }
  ${F} :is(.gm-scale-btn.k-word[aria-pressed="false"],.gm-details-toggle,.gm-trade-toggle,.gm-hint-btn,.gm-close):not(:hover,:focus-visible,[aria-expanded="true"]) {
    background:#ffffff08 !important; border-color:#b3cfde44 !important; color:#ddeaf1 !important;
  }
  ${F} .gm-left-rail .gm-locate-goal:not([hidden]) {
    background:#f7b83d !important; justify-content:center;
    font-stretch:normal !important; letter-spacing:0 !important;
  }
  /* One instrument column. Keep the closed tray as narrow as its labels,
     and let an expanded legend claim the existing inspector width. */
  ${F} .gm-command-mark { display:none; flex:none; pointer-events:none; }
  ${F} .gm-left-rail > details > summary {
    list-style:none; position:relative; cursor:pointer;
    display:flex !important; align-items:center; gap:7px;
    font:650 14px/1.12 var(--dp-face-read) !important;
    min-height:40px; box-sizing:border-box;
  }
  ${F} .gm-left-rail > details > summary::-webkit-details-marker { display:none; }
  ${F} .gm-left-rail > details > summary::before { display:none !important; }
  ${F} .gm-left-rail > details > summary::after {
    content:"" !important; display:block !important; position:static !important;
    width:6px !important; height:6px !important; flex:none; margin:0 3px 3px auto !important;
    border:solid currentColor !important; border-width:0 1.6px 1.6px 0 !important;
    transform:rotate(45deg) !important; background:none !important; color:#91b7c8;
  }
  ${F} .gm-left-rail > details[open] > summary {
    color:#fff1ca !important; background:#223443 !important;
  }
  ${F} .gm-left-rail > details[open] > summary::after { transform:rotate(225deg) !important; margin-block:4px 0 !important; }
  ${F} .gm-left-rail > :is(.gm-details-toggle,.gm-trade-toggle):not(:hover,:focus-visible,[aria-expanded="true"]) {
    background:transparent !important; border-color:transparent !important;
    border-bottom-color:#9cbccc36 !important;
  }
  ${F} .gm-left-rail > :is(.gm-details-toggle,.gm-trade-toggle):is(:hover,:focus-visible):not([aria-expanded="true"]) {
    background:#20384b !important; color:#b3eaff !important; border-color:#55788b !important;
  }
  ${F} .gm-left-rail :is(.gm-details-toggle,.gm-trade-toggle,.gm-locate-goal,summary):focus-visible {
    outline:2px solid #fff6e3 !important; outline-offset:-3px !important;
  }
  ${F} .gm-left-rail .gm-locate-goal:not([hidden]) {
    font-family:var(--dp-face-read) !important; font-weight:760 !important; text-transform:none !important;
    clip-path:polygon(0 0,calc(100% - 9px) 0,100% 9px,100% 100%,0 100%);
  }
  ${F}[data-layout="wide"] .gm-left-rail > button:not([hidden]),
  ${F}[data-layout="wide"] .gm-left-rail > details > summary {
    text-align:left !important; justify-content:flex-start !important; align-items:center !important;
    padding:5px 6px !important; gap:6px !important; margin-bottom:0 !important;
    min-height:42px; font:660 14px/1.12 var(--dp-face-read) !important;
  }
  ${F}[data-layout="wide"] .gm-left-rail > :is(.gm-details-toggle,.gm-trade-toggle,.gm-locate-goal):not([hidden]) {
    display:flex; flex-wrap:nowrap;
  }
  ${F}[data-layout="wide"] .gm-left-rail > .gm-trade-toggle:not([hidden]) {
    padding-inline:4px !important; gap:4px !important; white-space:nowrap;
  }
  ${F}[data-layout="wide"] .gm-command-mark { display:block; width:18px; height:18px; }
  ${F}[data-layout="wide"] :is(details,button[aria-expanded="false"]) .gm-command-mark { color:#9ccbdd; }
  ${F} .gm-search-container .gm-search-input::placeholder { color:#b4c3cd !important; opacity:1; }
  ${F} .gm-head :is(.gm-hint-btn,.gm-close,.gm-scale-btn,.gm-places-btn),
  ${F} .gm-left-rail > :is(.gm-details-toggle,.gm-trade-toggle) {
    font-family:var(--dp-face-read) !important; font-weight:650 !important;
  }
  ${F} .gm-left-rail .gm-locate-goal:not([hidden]):hover { background:#ffd789 !important; }
  ${F} .gm-left-rail .gm-locate-goal:not([hidden])::before { content:none !important; }
  ${F} .gmh-tool:not(:last-child) { border-right:1px solid #b3cfde29; }
  ${F} .gmh-tool:active { background:#29526b !important; color:white !important; }
}
@media (prefers-reduced-motion:no-preference) {
  html:not(.sf-reduce-motion) #screens #sf-galaxymap :is(.gmh-tool,.gm-scale-btn,.gm-places-btn,.gm-details-toggle,.gm-trade-toggle,.gm-search-input) {
    transition:background-color 130ms ease-out,color 100ms ease-out,border-color 130ms ease-out;
  }
}

`;

export function injectChartSheet(doc = globalThis.document) {
  injectOrreryMobileScreens(doc);
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  injectLampKey(doc);
  ensureStyle(doc, STYLE_ID, CSS);
}
