/* Voice (2026-11-23): the Swarm front's — bone text, gold for the one primary or chosen thing, neutral
   hairlines on flat dark plates. No bevels, top gradient rules, ice borders or clipped corners; a rule that
   adds one back is a regression, not a flourish. */
// One composition sheet for the Crucible preparation family. Materials and typography inherit
// Deckplate/ORRERY; no new token root, runtime filter, full-screen canvas or animation loop.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
const BONE = '236 230 216';
const VOID = '5 7 10';
const D = 'html body #screens > .k-screen.orr-crucible.sf-crucible-door.orr-preparation[data-prep-step]';
const buildStyles = () => `
${D} .orr-prep-daily { color:rgb(255 255 255 / .66); font:500 14px var(--dp-face-read, "Instrument Sans"),sans-serif; margin:8px 0 12px; }
${D} .orr-cabinet-preview { position:absolute; top:14px; right:14px; width:min(78%, 360px); max-width:360px; padding:8px 10px; z-index:3; pointer-events:none; border:1px solid rgb(255 255 255 / .36); border-top:2px solid rgb(255 255 255 / .66); border-radius:2px; background:rgb(27 27 28 / .85); box-shadow:0 10px 24px rgb(0 0 1 / .6); }
${D} .orr-cabinet-preview[hidden] { display:none !important; }
${D} .orr-cabinet-canvas { display:block; width:100%; height:auto; aspect-ratio:16/9; border:1px solid rgb(255 255 255 / .24); border-radius:2px; }
${D} .orr-cabinet-preview .orr-label { color:rgb(255 255 255 / .66); font:600 12px/1.3 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; margin:4px 0 2px; }
.orr-equipment-glyph { display:block; width:48px; height:48px; flex:none; color:var(--dp-ink); pointer-events:none; }
${D} { display:grid !important; grid-template-columns:minmax(0,1fr) minmax(0,1fr) !important; grid-template-rows:auto auto minmax(0,1fr) auto !important; gap:10px 32px !important; padding:14px 40px 12px !important; width:100% !important; height:100dvh !important; max-width:none !important; max-height:none !important; margin:0 !important; overflow:hidden !important; background:rgb(29 29 30 / .24), repeating-linear-gradient(0deg, rgb(255 255 255 / .012) 0 1px, transparent 1px 4px), #080809 !important; }
${D} > .k-title, ${D} .orr-prep__head { grid-column:1 / -1 !important; grid-row:1 !important; margin:0 !important; padding:8px 16px !important; border:1px solid rgb(255 255 255 / .34) !important; border-radius:2px !important; background:rgb(22 22 23 / .98) !important; box-shadow:inset 0 0 0 1px rgb(28 28 29 / .75), 0 10px 24px rgb(0 0 1 / .55) !important; }
${D} > .k-title h1 { font-size:38px !important; line-height:1 !important; letter-spacing:-.025em !important; color:#ffffff !important; }
${D} .sf-crd-sub { font-family:var(--dp-face-read, "Instrument Sans"),sans-serif !important; text-transform:none !important; letter-spacing:0 !important; font-size:13.5px !important; line-height:1.4 !important; margin:2px 0 0 !important; color:rgb(255 255 255 / .86) !important; }
${D} .orr-prep-nav { grid-column:1 / -1; grid-row:2; display:flex; align-items:center; gap:10px; padding:5px 10px; border:1px solid rgb(255 255 255 / .32); border-radius:2px; background:rgb(20 20 21 / .98); box-shadow:0 8px 20px rgb(0 0 1 / .48); min-width:0; }
${D} .orr-prep-tabs { display:flex; gap:8px; }
${D} .orr-prep-tab { display:flex; gap:10px; align-items:center; border:1px solid rgb(255 255 255 / .26) !important; border-radius:2px !important; background:rgb(19 19 20 / .96) !important; box-shadow:none !important; color:rgb(255 255 255 / .78); font:600 14px var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; padding:7px 14px; min-height:36px; cursor:pointer; position:relative; outline:none !important; }
/* (The chosen step's two-pixel bar under the tab, its inner glow and its drop shadow inside the stepper
   went with the rest in the frontend pass of 2026-11-26: a gold edge on a flat tint, like the tiles.) */
${D} .orr-prep-tab::after { content:none !important; display:none !important; }
${D} .orr-prep-tab[aria-selected=true], ${D} .orr-prep-step.is-active { color:#ffd98c !important; border:1px solid #f2b950 !important; background:rgb(242 185 80 / .14) !important; box-shadow:none !important; outline:none !important; }
${D} .orr-prep-tab[aria-selected=true]::after { opacity:0; }
${D} .orr-prep-tab:focus, ${D} .orr-prep-tab:focus:not(:focus-visible) { outline:none !important; }
${D} .orr-prep-tab:focus-visible { border-radius:2px !important; outline:1px solid rgb(255 255 255 / .75) !important; outline-offset:0px !important; border-color:#ffd98c !important; }
${D} .orr-prep-step { font-size:12px; font-variant-numeric:tabular-nums; letter-spacing:0; color:rgb(255 255 255 / .66); padding:2px 6px; border:1px solid rgb(255 255 255 / .28); border-radius:2px; background:rgb(20 20 21 / .85); }
${D} .orr-prep-tab[aria-selected=true] .orr-prep-step { color:#ffd98c; border-color:rgb(230 202 143 / .75); background:rgb(224 181 94 / .22); }
${D} .orr-prep-nextstep, ${D} .orr-prep-step--ghost { display:inline-flex; align-items:center; gap:10px; margin:0; padding:7px 14px; min-height:36px; border:1px solid rgb(255 255 255 / .22); border-radius:2px; background:rgb(21 21 22 / .6); box-shadow:none !important; font:600 13.5px var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; color:rgb(255 255 255 / .72); pointer-events:none; user-select:none; }
/* (The summary is a paragraph: its default 13px margins above and below made the stepper bar 66px tall around
   37px tabs. With them gone the bar is 47px and the form column gets the difference back.) */
${D} .orr-prep-summary { margin:0 0 0 auto !important; color:#ffffff; font-size:13px; text-align:right; padding:4px 10px; border:1px solid rgb(255 255 255 / .22); border-radius:2px; background:rgb(20 20 21 / .75); }
/* (No gutter is kept for the scrollbar: with the twelve pixels that were reserved the form's cards stopped
   short of their column's right edge on every window where nothing scrolled. The thin bar takes its own
   room when there is something to scroll.) */
${D} > .k-stage { grid-column:1 !important; grid-row:3 !important; position:relative !important; inset:auto !important; width:100% !important; max-width:none !important; min-height:0 !important; height:100% !important; padding:0 !important; margin:0 !important; overflow:auto !important; mask-image:none !important; }
${D} > .k-stage::before { display:none !important; }
${D} .orr-prep-panel { padding:0 0 4px; }
${D} .orr-prep-settings, ${D} .orr-prep-step-pane[data-step="1"] .orr-door-rails { display:flex !important; flex-direction:column !important; gap:8px !important; padding:0 !important; margin:0 !important; }
${D} .orr-prep-settings > .k-row, ${D} .orr-door-group { display:block !important; margin:0 !important; padding:8px 12px !important; min-width:0; border:1px solid rgb(255 255 255 / .30) !important; border-radius:2px !important; background:rgb(17 17 18 / .97) !important; box-shadow:0 10px 24px rgb(0 0 1 / .52) !important; }
${D} .k-row > .k-row__name { display:block !important; font:700 12px var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(255 255 255 / .66) !important; margin-bottom:5px !important; }
${D} .sf-crd-modes, ${D} .sf-crd-stakes, ${D} .sf-crd-arenas { display:grid !important; gap:6px !important; padding:0 !important; margin:0 !important; width:100% !important; }
${D} .sf-crd-modes { grid-template-columns:repeat(3,minmax(0,1fr)) !important; }
${D} .sf-crd-stakes { grid-template-columns:repeat(4,minmax(0,1fr)) !important; }
${D} .sf-crd-arenas, ${D} [data-group="arena"] .orr-door-group__grid { grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:6px !important; }
${D} .sf-crd-modes > li, ${D} .sf-crd-stakes > li, ${D} .sf-crd-arenas > li, ${D} .sf-crd-hulls > li { margin:0 !important; width:auto !important; min-width:0 !important; list-style:none !important; }
/* One corner for the whole page. The deckplate rules underneath clip every tile's top-right corner
   (the cut shape) and light the chosen one from inside; both went in the frontend pass of 2026-11-26 —
   the cards, the stepper, the keys and the tiles are now all 8px rectangles, and chosen means a flat
   gold edge on a flat tint, nothing glowing. */
${D} .orr-tile { max-width:none !important; width:100% !important; min-width:0 !important; min-height:58px !important; padding:6px 10px !important; display:flex !important; flex-direction:column !important; justify-content:center !important; align-items:center !important; gap:4px !important; border:1px solid rgb(255 255 255 / .26) !important; border-radius:2px !important; background:rgb(21 21 22 / .96) !important; box-shadow:none !important; clip-path:none !important; opacity:1 !important; }
${D} .orr-tile:is(:hover,:focus-visible):not([aria-pressed=true]) { border-color:rgb(255 255 255 / .62) !important; background:rgb(27 27 28 / .98) !important; }
${D} .orr-tile[aria-pressed=true] { border:1px solid #f2b950 !important; background:rgb(242 185 80 / .14) !important; box-shadow:none !important; clip-path:none !important; color:#ffd98c !important; }
${D} .orr-tile .fh-tile-legend { font:600 12px/1.3 var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; white-space:normal !important; color:#e6f2f7 !important; max-width:100% !important; }
${D} .orr-tile[aria-pressed=true] .fh-tile-legend { color:#ffd98c !important; }
${D} .orr-tile .fh-tile-art { display:flex !important; align-items:center !important; justify-content:center !important; min-height:0 !important; width:100% !important; height:32px !important; }
${D} .orr-tile .fh-tile-art svg { width:32px !important; height:32px !important; opacity:.95 !important; color:rgb(255 255 255 / .66) !important; }
${D} .orr-tile[aria-pressed=true] .fh-tile-art svg { color:#f2b950 !important; }
${D} .sf-crd-stake .fh-tile-art { height:22px !important; }
${D} .sf-crd-stake-nums { display:none !important; }
${D} .orr-prep-stake-number { display:block; color:#ffffff; font:600 20px/1.05 var(--dp-face-read, "Instrument Sans"); font-variant-numeric:tabular-nums; }
${D} .orr-tile[aria-pressed=true] .orr-prep-stake-number { color:#ffd98c; }
${D} .orr-prep-stake-pressure { display:block; margin-top:2px; font:500 12px/1.2 var(--dp-face-read, "Instrument Sans"),sans-serif; color:rgb(255 255 255 / .66); }
${D} :is(.sf-crd-mode-sub,.sf-crd-stake-sub,.sf-crd-arena-sub,.sf-crd-hull-sub) { max-width:none !important; font:400 12.5px/1.35 var(--dp-face-read, "Instrument Sans"),sans-serif !important; color:rgb(255 255 255 / .82) !important; letter-spacing:0 !important; margin:4px 0 0 !important; }
${D} .sf-crd-ghost-sub { display:none !important; }
${D} .sf-crd-arenas .fh-tile-art { height:26px !important; }
${D} .sf-crd-arenas .fh-tile-art img { width:100% !important; height:26px !important; object-fit:cover !important; filter:none !important; opacity:.92 !important; border-radius:2px; }
${D} .sf-crd-hulls { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:6px 10px !important; padding:0 !important; margin:0 !important; }
${D} .sf-crd-hull { min-height:58px !important; display:grid !important; grid-template-columns:54px minmax(0,1fr) !important; gap:2px 10px !important; text-align:left !important; padding:6px 10px !important; }
${D} .sf-crd-hull::before { content:none !important; display:none !important; }
${D} .sf-crd-hull[aria-pressed=true] { box-shadow:none !important; }
${D} .sf-crd-hull .fh-tile-art { width:54px !important; height:48px !important; border:1px solid rgb(255 255 255 / .24); border-radius:2px; background:rgb(17 17 18 / .94); }
${D} .sf-crd-hull .fh-tile-art > img { width:100% !important; height:100% !important; object-fit:contain !important; opacity:.95 !important; filter:none !important; transform:none !important; }
${D} .sf-crd-hull .fh-tile-legend { text-align:left !important; font-size:13px !important; }
${D} .orr-tile[disabled], ${D} .orr-tile[aria-disabled=true] { opacity:.48 !important; }
${D} .orr-prep-disclosure { padding:5px 10px; margin-top:6px; border:1px solid rgb(255 255 255 / .24); border-radius:2px; background:rgb(18 18 19 / .94); font-size:13px; }
${D} .orr-prep-disclosure:not([open]) > :not(summary) { display:none !important; }
${D} .orr-prep-disclosure > summary { min-height:24px; line-height:24px; cursor:pointer; color:rgb(255 255 255 / .66); font:600 12.5px/24px var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; }
${D} .orr-prep-disclosure[open] > summary { margin-bottom:8px; }
${D} .orr-prep-challenges { gap:12px; margin-bottom:8px; }
${D} .sf-crd-anyhull-ships { flex-wrap:wrap !important; }
${D} :is(.sf-crd-anyhull-ship,.sf-crd-records > summary) { min-height:34px !important; font-size:12.5px !important; }
${D} .orr-door-hero, ${D} .orr-prep-ship { position:relative !important; grid-column:2 !important; grid-row:3 !important; inset:auto !important; width:100% !important; height:100% !important; min-height:0; margin:0; overflow:hidden !important; pointer-events:auto !important; border:1px solid rgb(255 255 255 / .34) !important; border-radius:2px !important; background:rgb(17 17 18 / .98) !important; box-shadow:0 12px 28px rgb(0 0 1 / .58) !important; }
${D} .orr-door-hero { isolation:isolate; z-index:0; overflow:hidden !important; }
${D} .orr-door-hero__art { inset:0 !important; width:100% !important; height:100% !important; object-fit:cover !important; object-position:center !important; -webkit-mask-image:linear-gradient(0deg,transparent 0%, transparent 6%, black 32%, black 92%, transparent 100%) !important; mask-image:linear-gradient(0deg,transparent 0%, transparent 6%, black 32%, black 92%, transparent 100%) !important; }
/* Keep the twin nozzles in the picture above the Foundry caption. */
${D} .orr-door-hero__art[src*="tile.arena.ricochet-foundry"] {
  height:calc(100% - clamp(116px, 15vh, 150px)) !important;
  object-position:41% center !important;
}
${D} .orr-door-hero__words { position:absolute !important; left:18px !important; right:18px !important; bottom:134px !important; text-align:left !important; max-width:none !important; z-index:2; }
${D} .orr-door-hero__name { font:800 clamp(24px,2.8vw,40px)/1.03 var(--dp-face-display,'Archivo') !important; letter-spacing:-.02em !important; color:#ffffff !important; text-shadow:0 1px 18px rgb(${VOID} / .65); }
${D} .orr-door-hero__line { max-width:44ch !important; margin-top:8px !important; font:400 14px/1.45 var(--dp-face-read, "Instrument Sans"),sans-serif !important; color:rgb(255 255 255 / .9) !important; }
${D} .orr-prep-brief { position:absolute; bottom:12px; left:18px; right:18px; border:1px solid rgb(255 255 255 / .32); border-top:2px solid #f2b950; border-radius:2px; padding:12px 16px; z-index:2; }
${D} .orr-prep-purse { font:700 32px/1 var(--dp-face-read, "Instrument Sans"); color:#ffd98c; }
${D} .orr-prep-cadence { white-space:pre-line; font-size:13px; line-height:1.55; color:rgb(255 255 255 / .86); margin:6px 0 0; }
${D} .orr-prep-ship { display:flex; flex-direction:column; overflow:auto !important; padding:12px 16px !important; box-sizing:border-box; }
${D} .orr-prep-shiphead { position:relative; z-index:1; padding-bottom:6px; border-bottom:1px solid rgb(255 255 255 / .24); }
${D} .orr-prep-shiphead .orr-label { color:rgb(255 255 255 / .66); font:700 12px/1.2 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; margin:0; }
${D} .orr-prep-hullname { font:800 34px/1.05 var(--dp-face-display,'Archivo'); letter-spacing:-.02em; margin:4px 0 2px; color:#ffffff; }
${D} .orr-prep-hullline, ${D} .orr-prep-fitnote { font-size:13px; line-height:1.4; color:rgb(255 255 255 / .84); margin:3px 0; }
/* The ship view takes whatever height the panel has left (the hull ring measures its picture's box again when
   the box changes). Before the frontend pass of 2026-11-27 it was a fixed 268px and the panel kept the rest —
   112px of empty panel under its last row at 1080p, more on taller windows. */
${D} .orr-prep-shipvisual { position:relative; min-height:224px; height:auto !important; flex:1 1 auto !important; margin-top:8px; padding:68px 16px 36px !important; box-sizing:border-box !important; border:1px solid rgb(255 255 255 / .24); border-radius:2px; background:rgb(16 16 17 / .92); box-shadow:none !important; }
/* the render is inset inside .orr-prep-shipvisual so ENERGY 260 at the top of the hull ring sits cleanly inside the top border */
${D} .orr-prep-shipart { width:auto !important; max-width:min(100%, 440px) !important; height:100% !important; margin:0 auto !important; display:block; object-fit:contain; }
${D} .orr-prep-fallback { width:160px; height:160px; margin:auto; color:rgb(255 255 255 / .66); }
${D} .orr-prep-shipjig { position:absolute; inset:8px 8px 34px; }
${D} .orr-prep-views { position:absolute; left:8px; right:8px; bottom:6px; display:flex; gap:8px; justify-content:center; }
${D} .orr-prep-view { color:rgb(255 255 255 / .78); background:rgb(21 21 22 / .96); border:1px solid rgb(255 255 255 / .28); border-radius:2px; padding:4px 12px; font:600 12px var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; cursor:pointer; }
${D} .orr-prep-view[aria-pressed=true] { border-color:rgb(230 202 143 / .82); background:rgb(224 181 94 / .18); color:#ffd98c; box-shadow:none !important; }
${D} .orr-prep-manifest { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px 10px; margin:8px 0 6px; padding:8px; background:rgb(15 15 16 / .88); border:1px solid rgb(255 255 255 / .26); border-radius:2px; }
${D} .orr-prep-fitting { text-transform:none !important; letter-spacing:0 !important; display:flex; align-items:center; gap:10px; background:rgb(20 20 21 / .96); border:1px solid rgb(255 255 255 / .24); border-radius:2px; text-align:left; color:#ffffff; padding:6px 10px; cursor:pointer; min-width:0; box-shadow:none !important; }
${D} .orr-prep-fitting:is(:hover,:focus-visible) { border-color:rgb(255 255 255 / .62); background:rgb(25 25 26 / .98); }
${D} .orr-prep-fitting > span { min-width:0; }
${D} .orr-prep-fitting small { display:block; color:rgb(255 255 255 / .66); font:600 12px/1.35 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; }
${D} .orr-prep-fitting strong { font:600 13px/1.3 var(--dp-face-read, "Instrument Sans"),sans-serif; display:block; overflow-wrap:anywhere; color:#ffffff; }
${D} .orr-prep-fitting[aria-pressed=true] { border:1px solid #f2b950; background:rgb(242 185 80 / .14); box-shadow:none !important; color:#ffd98c; }
${D} .orr-prep-fitting.is-empty .orr-equipment-glyph { opacity:.4; color:rgb(255 255 255 / .66); }
${D} .orr-prep-fitnote:not(:empty) { background:rgb(20 20 21 / .92); border:1px solid rgb(255 255 255 / .26); border-left:2px solid rgb(255 255 255 / .66); border-radius:2px; color:#ffffff; padding:8px 12px; }
/* Step 2 on a window up to 960px tall (frontend pass, 2026-11-27). The panel's rows were taller than the panel —
   by 23px at 900, 59 at 864 — and the "Select a slot…" note ran under its bottom edge. The header, the slot
   tiles and the note each give a few pixels there, and up to 900 the manifest's own padding and gaps close up;
   the ship view takes what is left. Shorter than ~850px the panel scrolls, as before. (Three slots across were
   tried: their labels wrapped at 188px a tile and the rows went ragged.) */
@media (max-height:960px) {
  ${D} .orr-prep-hullname { font-size:28px !important; line-height:1 !important; margin:2px 0 0 !important; }
  ${D} .orr-prep-shiphead { padding-bottom:4px !important; }
  ${D} .orr-prep-fitting { padding-top:5px !important; padding-bottom:5px !important; gap:8px !important; }
  ${D} .orr-prep-fitting > .orr-equipment-glyph { width:30px !important; height:30px !important; }
  ${D} .orr-prep-fitting small { line-height:1.25 !important; }
  ${D} .orr-prep-fitting strong { line-height:1.2 !important; }
  ${D} .orr-prep-fitnote { padding-top:7px !important; padding-bottom:7px !important; }
}
@media (max-height:900px) {
  ${D} .orr-prep-manifest { padding:6px !important; gap:4px 10px !important; }
  ${D} .orr-prep-fitting { padding-top:4px !important; padding-bottom:4px !important; }
  ${D} .orr-prep-shipvisual { min-height:200px !important; }
}
${D} > .k-foot, ${D} .orr-prep-foot { grid-column:1 / -1 !important; grid-row:4 !important; display:block !important; position:relative !important; z-index:6 !important; inset:auto !important; width:auto !important; margin:0 !important; padding:10px 18px !important; border:1px solid rgb(255 255 255 / .34); border-radius:2px; background:rgb(22 22 23 / .98); box-shadow:0 -12px 28px rgb(0 0 1 / .62); isolation:isolate; }
${D} .k-foot .k-words { display:flex !important; justify-content:flex-end; align-items:center; gap:18px !important; padding:0 !important; flex-wrap:wrap; position:relative; z-index:1; }
${D} .k-foot .orr-prep-continue, ${D} .k-foot .orr-key--hazard, ${D} .orr-door-launch, ${D} .orr-prep-advance { font:700 16px var(--dp-face-read, "Instrument Sans") !important; min-height:44px !important; min-width:220px !important; text-align:center !important; padding:10px 22px !important; letter-spacing:0 !important; text-transform:none !important; color:#141414 !important; border:0 !important; border-radius:2px !important; background:var(--dp-lamp, #f2b950) !important; box-shadow:none !important; clip-path:none !important; }
${D} .k-foot .orr-prep-continue:is(:hover,:focus-visible), ${D} .k-foot .orr-key--hazard:is(:hover,:focus-visible) { background:#ffcf5c !important; color:#141414 !important; box-shadow:none !important; }
${D} .k-foot .orr-door-hint { text-align:right; font:400 12px/1.4 var(--dp-face-read, "Instrument Sans"),sans-serif !important; letter-spacing:0 !important; margin:6px 0 0 !important; color:rgb(255 255 255 / .80) !important; position:relative; z-index:1; }
${D} .k-foot.sf-crd-foot .k-word.orr-key.orr-key:not(.orr-prep-continue):not(.orr-key--hazard):not(.sf-back) { min-height:44px !important; padding-left:16px !important; padding-right:16px !important; display:inline-flex !important; align-items:center !important; }
/* foot rail: ‹ BACK + ESC keycap (matches new-game / save / tech-tree). One height for every key in the row
   (44px, the primary's): Back was 40 and the start-with-one-enemy toggle 38 beside a 44px primary. */
${D} .k-foot .sf-back.k-word, ${D} .orr-door-back { all:unset !important; box-sizing:border-box !important; cursor:pointer !important; display:inline-flex !important; align-items:center !important; gap:0 !important; padding:8px 14px !important; min-height:44px !important; font:600 13px var(--dp-face-read, "Instrument Sans") !important; font-stretch:112% !important; letter-spacing:0 !important; text-transform:none !important; color:#ffffff !important; border:1px solid rgb(255 255 255 / .34) !important; border-radius:2px !important; background:rgb(23 23 24 / .96) !important; box-shadow:none !important; text-shadow:none !important; }
${D} .k-foot .sf-back.k-word::before { all:unset !important; content:"‹" !important; display:inline !important; margin-right:10px !important; font-size:15px !important; color:rgb(255 255 255 / .66) !important; }
${D} .k-foot .sf-back.k-word::after { all:unset !important; content:"ESC" / "" !important; display:inline-block !important; margin-left:12px !important; padding:3px 7px 4px !important; font:600 12px var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; line-height:1 !important; text-transform:none !important; color:rgb(255 255 255 / .66) !important; background:rgb(20 20 21 / .85) !important; border:1px solid rgb(255 255 255 / .4) !important; border-radius:2px !important; box-shadow:none !important; vertical-align:baseline !important; }
${D} .k-foot .sf-back.k-word :is(.k-kbd, .dp-kbd, kbd) { display:none !important; }
${D} .k-foot .sf-back.k-word:is(:hover, :focus-visible) { color:#ffd98c !important; border-color:#ffd98c !important; outline:none !important; text-decoration:none !important; }
${D} .k-foot .sf-back.k-word:focus-visible::after { color:#ffd98c !important; border-color:rgb(230 202 143 / .6) !important; }
${D} :is(button,summary,input):focus-visible { outline:1px solid rgb(255 255 255 / .78) !important; outline-offset:1px !important; }
/* Brief reveal only; idle interfaces do not schedule work and hidden screens do not animate. */
${D} .orr-prep-panel:not([hidden]), ${D} .orr-prep-ship:not([hidden]) { animation:orr-prep-arrive 240ms var(--dp-ease-out) both; }
@keyframes orr-prep-arrive { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
html.sf-reduce-motion .orr-preparation * { animation:none !important; transition:none !important; scroll-behavior:auto !important; }
/* — the character-select pass —
   Keep the hull roster flush inside its bezel (no out-of-bounds pointer in the left margin). */
${D} .sf-crd-row--hull > div { position:relative; padding-left:0 !important; }
${D} .orr-prep-hand { display:none !important; }
/* mode leads */
${D} .sf-crd-modes { gap:6px !important; }
${D} .sf-crd-modes .orr-tile { min-height:62px !important; padding:6px 8px !important; }
${D} .sf-crd-modes .fh-tile-art { height:28px !important; }
${D} .sf-crd-modes .fh-tile-art svg { width:28px !important; height:28px !important; transition:transform .26s var(--dp-ease-out) !important; }
${D} .sf-crd-modes .orr-tile:not([aria-pressed=true]) { opacity:1 !important; }
${D} .sf-crd-modes .orr-tile:is(:hover,:focus-visible) { opacity:1 !important; }
${D} .sf-crd-modes .orr-tile[aria-pressed=true] .fh-tile-art svg { transform:scale(1.06); }
${D} .sf-crd-modes .fh-tile-legend { font-size:12.5px !important; letter-spacing:0 !important; }
/* the one mode with a picture instead of an emblem: the picture takes the emblem's 28px square. (It was 48px
   times the kit scale — three pixels over the tile's top edge and touching its label. The screen script pins
   that size inline as 48px * --k-s, so the size is set through the variable, on the picture alone.) */
${D} .sf-crd-modes .fh-tile-art > img { --k-s:0.583333 !important; max-width:100% !important; max-height:100% !important; border-radius:2px; }
${D} .sf-crd-modes .orr-tile[aria-pressed=true] .fh-tile-art > img { filter:none !important; }
/* stakes: mark, purse, pressure — a service ladder */
${D} .sf-crd-stakes .orr-tile { min-height:62px !important; padding:5px 6px !important; gap:2px !important; }
${D} .sf-crd-stakes { gap:6px !important; }
/* Mark opacity is the tile art's (.orr-tile .fh-tile-art svg, .95 !important); only colour is set here. */
${D} .sf-crd-stake .fh-tile-art svg.orr-prep-stake-mark { width:20px !important; height:20px !important; color:rgb(255 255 255 / .66) !important;
  transition:color .18s linear; }
${D} .sf-crd-stake[aria-pressed=true] .fh-tile-art svg.orr-prep-stake-mark { color:#f2b950 !important; }
${D} .orr-prep-stake-number { font-size:20px !important; font-weight:600 !important; letter-spacing:-.01em; }
${D} .sf-crd-stake .fh-tile-art { height:20px !important; }
${D} .sf-crd-stake .fh-tile-art svg.orr-prep-stake-mark { width:20px !important; height:20px !important; stroke-width:3; }
${D} .orr-prep-stake-pressure { margin-top:1px; font:500 12px/1.2 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; }
${D} .orr-prep-stake-yield { margin-top:1px; font:400 12px/1.2 var(--dp-face-read, "Instrument Sans"),sans-serif; color:rgb(255 255 255 / .82); }
/* arena: 3x3 tactical matrix of nine arenas */
${D} .sf-crd-arenas .orr-tile { min-height:36px !important; padding:4px 8px !important; flex-direction:row !important; justify-content:flex-start !important; gap:8px !important; }
/* the tiles of one row share that row's height (on a phone a two-line name stood taller than its neighbour) */
${D} ul.sf-crd-arenas.sf-crd-arenas { align-items:stretch !important; }
${D} .sf-crd-arenas > li > .orr-tile { height:100% !important; }
/* Every thumbnail is one 40x24 window with a 6px corner (16:9 inside its border): a picture fills it, an emblem
   sits whole inside it. (Before the frontend pass of 2026-11-26 the picture was a 48px square letterboxed and
   clipped to the middle band of the window, the chosen one was blown up 8% over the window's edge with a glow,
   and the emblems were 32px tall in a 24px window, cut at the top and bottom.) */
${D} .sf-crd-arenas .fh-tile-art.fh-tile-art { width:40px !important; height:24px !important; flex:0 0 40px !important; display:flex !important; align-items:center !important; justify-content:center !important; border:1px solid rgb(255 255 255 / .14) !important; border-radius:2px !important; overflow:hidden !important; background:rgb(255 255 255 / .05) !important; }
${D} .sf-crd-arenas .fh-tile-art.fh-tile-art > img { max-width:100% !important; max-height:100% !important; transform:none !important; border-radius:0 !important; border:0 !important; }
${D} .sf-crd-arenas .orr-tile[aria-pressed=true] .fh-tile-art > img { filter:none !important; opacity:1 !important; }
${D} .sf-crd-arenas .fh-tile-art.fh-tile-art > svg.sf-crd-glyph { width:20px !important; height:20px !important; max-width:100% !important; max-height:100% !important; color:rgb(255 255 255 / .82); }
${D} .sf-crd-arenas .orr-tile.is-unavail .fh-tile-art > svg.sf-crd-glyph { color:rgb(255 255 255 / .40); }
${D} .sf-crd-arenas .fh-tile-legend { font-size:12px !important; letter-spacing:0 !important; text-align:left !important; white-space:normal; overflow:visible; text-overflow:clip; max-width:100%; }
/* the answer to the cursor: an underline drawn from the left, a two-pixel lift */
${D} .orr-tile { position:relative; transition:transform .22s var(--dp-ease-out), opacity .18s linear, border-color .18s linear, background .18s linear !important; }
/* (The two-pixel bar that ran along a chosen tile's top edge is gone with the glow: it made that one
   edge twice the weight of the other three. The border alone says which is chosen.) */
${D} .orr-tile::after { content:none !important; display:none !important; }
${D} .orr-tile:is(:hover,:focus-visible) { transform:translateY(-1px) !important; }
/* crisp 1px cyan/amber bezel rule on keyboard focus */
${D} .orr-tile:focus-visible { clip-path:none !important; border-radius:2px !important; outline:1px solid rgb(255 255 255 / .66) !important; outline-offset:1px !important; }
${D} .orr-tile:active { transform:translateY(0) !important; transition-duration:.08s !important; }
/* a locked build refuses: one horizontal shake, never red */
${D} .orr-tile.is-denied { animation:orr-deny .32s linear; }
@keyframes orr-deny { 0%,100% { transform:translateX(0); } 20% { transform:translateX(-5px); } 40% { transform:translateX(4px); }
  60% { transform:translateX(-3px); } 80% { transform:translateX(2px); } }
/* roster faces: the sigil is the face, the hull line is the ride */
${D} .sf-crd-hull .fh-tile-art svg.orr-sigil { width:38px !important; height:38px !important; opacity:.9; color:rgb(255 255 255 / .66);
  transition:opacity .18s linear, transform .26s var(--dp-ease-out), color .18s linear, filter .26s linear !important; }
${D} .sf-crd-hull[aria-pressed=true] .fh-tile-art svg.orr-sigil { opacity:1; transform:scale(1.06); color:#f2b950;
  filter:drop-shadow(0 0 8px rgb(242 185 80 / .35)); }
${D} .orr-prep-hullsub { font:500 12px/1.25 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; color:rgb(255 255 255 / .66); align-self:start; }
/* the weigh-in: the render rises and settles, the name snaps to rest, the manifest staggers */
${D} .orr-prep-ship.is-arriving .orr-prep-shipart { animation:orr-weighin .5s var(--dp-ease-out) both; }
@keyframes orr-weighin { from { opacity:0; transform:translateY(16px) scale(.97); } to { opacity:1; transform:none; } }
${D} .orr-prep-ship.is-arriving .orr-prep-hullname { animation:orr-slam .34s var(--dp-ease-out) both; transform-origin:left bottom; }
@keyframes orr-slam { from { transform:scale(1.035); } to { transform:scale(1); } }
${D} .orr-prep-ship.is-arriving .orr-prep-fitting { animation:orr-prep-arrive 300ms var(--dp-ease-out) both;
  animation-delay:calc(140ms + var(--i, 0) * 26ms); }
/* the purse is a counter; its unit rides beside it */
${D} .orr-prep-purse-unit { font:600 13px/1 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none; color:#f2b950; margin-left:6px; }
/* arrival: the panel's rows land in sequence */
${D} .orr-prep-panel:not([hidden]) .orr-prep-settings > .k-row { animation:orr-prep-arrive 320ms var(--dp-ease-out) both; }
${D} .orr-prep-panel:not([hidden]) .orr-prep-settings > .k-row:nth-child(2) { animation-delay:70ms; }
${D} .orr-prep-panel:not([hidden]) .orr-prep-settings > .k-row:nth-child(3) { animation-delay:140ms; }
${D} .orr-prep-panel:not([hidden]) .orr-prep-settings > .k-row:nth-child(n+4) { animation-delay:210ms; }
/* the arena hero settles into its new room instead of only cross-fading */
${D} .orr-door-hero__art { transform:scale(1.045); transition:opacity .35s linear, transform .7s var(--dp-ease-out) !important; }
${D} .orr-door-hero__art.is-on { transform:scale(1); }
/* the key dips under the press. (Its two cut corners, its drop shadow and the band of light that
   crossed it every six seconds went with the rest of the sheen, frontend pass 2026-11-26.) */
${D} .k-foot .orr-prep-continue, ${D} .k-foot .orr-key--hazard { position:relative; transition:transform .12s var(--dp-ease-out); }
${D} .k-foot .orr-prep-continue:active, ${D} .k-foot .orr-key--hazard:active { transform:translateY(1px); }
/* a short plate trims the lead tiles, never the hierarchy: mode stays the biggest face */
@media (max-height:820px) {
 ${D} { padding:18px 36px 14px !important; gap:10px 28px !important; }
 ${D} > .k-title h1 { font-size:40px !important; }
 ${D} .sf-crd-sub { font-size:13px !important; margin:4px 0 0 !important; }
 ${D} .orr-prep-nav { gap:18px; }
 /* (The tabs had lost their side padding on this band — "Match setup" and "Starting ship" ran through
    their tabs' right borders and the third step's text through both. Frontend pass, 2026-11-27.) */
 ${D} .orr-prep-tab, ${D} .orr-prep-nextstep { padding:6px 14px; min-height:36px; font-size:14px; }
 ${D} .orr-prep-panelhead { margin:0 0 10px !important; }
 ${D} .orr-prep-panelhead-step { font-size:13px !important; }
 ${D} .orr-prep-panelhead-line { font-size:12px !important; margin:2px 0 0 !important; }
 ${D} .orr-prep-settings { gap:10px !important; }
 ${D} .k-row > .k-row__name { margin-bottom:6px !important; }
 ${D} .sf-crd-modes .orr-tile { min-height:72px !important; padding:6px 6px 6px !important; }
 ${D} .sf-crd-modes .fh-tile-art, ${D} .sf-crd-modes .fh-tile-art svg { height:34px !important; }
 ${D} .sf-crd-modes .fh-tile-art svg { width:34px !important; }
 ${D} .sf-crd-modes .fh-tile-legend { font-size:12px !important; letter-spacing:0 !important; }
 ${D} .sf-crd-stakes .orr-tile { min-height:64px !important; padding:6px 4px !important; }
 ${D} .orr-prep-stake-number { font-size:20px !important; }
 /* UI polish: at 720p the stake mark gives its 30px back so purse, pressure and yield all fit the tile unclipped */
 ${D} .sf-crd-stake .fh-tile-art { display:none !important; }
 ${D} .orr-prep-stake-yield { font-size:12px !important; letter-spacing:0 !important; }
 ${D} .orr-prep-stake-pressure { letter-spacing:0 !important; font-size:12px !important; }
 /* the payout line is the stake's whole trade (what it pays, what it scores): when a 1280-wide tile cannot hold it on one line
    it breaks at the dot, balanced, instead of ending in an ellipsis that eats the SCORES figure (the pressure line likewise at 1024) */
 ${D} :is(.orr-prep-stake-pressure, .orr-prep-stake-yield) { white-space:normal; text-wrap:balance; overflow-wrap:anywhere; max-width:100%; }
 /* Arena above the fold: the rows close to 34px; the 24px thumbnails stay (a room is recognised by its picture) */
 ${D} .sf-crd-arenas .orr-tile { min-height:34px !important; padding:4px 8px !important; }
 ${D} .sf-crd-arenas .fh-tile-legend { font-size:12px !important; }
 ${D} :is(.sf-crd-mode-sub,.sf-crd-stake-sub,.sf-crd-arena-sub,.sf-crd-hull-sub) { margin-top:2px !important; font-size:12px !important; line-height:1.3 !important; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
 ${D} .orr-prep-disclosure { padding:2px 0; font-size:12px; }
 ${D} .orr-door-hero__words { bottom:110px !important; }
 ${D} > .k-foot { padding:8px 0 0 !important; }
}
@media (max-width:1150px) {
 ${D} { padding:24px !important; column-gap:24px !important; }
 ${D} .sf-crd-hull { grid-template-columns:62px minmax(0,1fr) !important; }
 ${D} .sf-crd-hull .fh-tile-art { width:62px !important; }
 ${D} .orr-prep-hullname { font-size:34px; }
}
@media (max-width:760px) {
 ${D} { display:flex !important; flex-direction:column !important; height:100dvh !important; padding:18px !important; gap:16px !important; overflow:auto !important; }
 ${D} > .k-title h1 { font-size:36px !important; }
 ${D} .orr-prep-nav { flex:none; gap:12px; flex-wrap:wrap; }
 /* The column scrolls as one page. Its title was the only part allowed to shrink, so on a phone where nothing
    fit it was squeezed to nothing and its heading spilled over the picture card (frontend pass, 2026-11-27).
    Nothing shrinks now, and the stepper reads directly under the title, as on a wide window, with the arena
    picture after the form instead of in front of both. */
 ${D} > * { flex-shrink:0 !important; }
 ${D} > .k-title { order:0 !important; height:auto !important; }
 ${D} .orr-prep-nav { order:1 !important; }
 ${D} > .k-stage { order:2 !important; }
 ${D} .orr-door-hero, ${D} .orr-prep-ship { order:3 !important; }
 ${D} > .k-foot { order:4 !important; }
 /* Stepper and arena on a phone (frontend pass, 2026-11-27): the two tabs sit on one row with their words whole
    (they were 20px apart, so each wrapped to two lines), and the nine arenas read two across — three across a
    334px column, a tile was 95px wide and "Ricochet Foundry" ran into the next tile. */
 ${D} .orr-prep-tabs { gap:8px !important; flex:1 1 auto !important; min-width:0 !important; }
 ${D} .orr-prep-tab { white-space:nowrap !important; }
 ${D} ul.sf-crd-arenas.sf-crd-arenas { grid-template-columns:repeat(2,minmax(0,1fr)) !important; }
 ${D} .orr-prep-tabs { gap:20px; }
 ${D} .orr-prep-tab { font-size:14px; }
 ${D} .orr-prep-summary { display:none; }
 ${D} .orr-prep-nextstep { font-size:12px; margin-left:auto; }
 ${D} > .k-stage { height:auto !important; overflow:visible !important; flex:none !important; padding-right:0 !important; }
 ${D} .orr-door-hero { flex:none; height:400px !important; min-height:400px; }
 ${D} .orr-prep-ship { flex:none; height:auto !important; overflow:visible !important; padding:0; }
 ${D} .orr-prep-shipvisual { height:260px; }
 ${D} > .k-foot { flex:none; width:100% !important; }
 ${D} .k-foot .k-words { gap:16px !important; justify-content:flex-start !important; flex-wrap:wrap !important; }
 ${D} .k-foot .orr-door-hint { text-align:left !important; }
 ${D} .sf-crd-hull { grid-template-columns:60px minmax(0,1fr) !important; min-height:92px !important; }
 ${D} .sf-crd-hull .fh-tile-legend { font-size:12px !important; }
 ${D} .orr-tile .fh-tile-legend { font-size:12px !important; }
 ${D} .orr-prep-stake-number { font-size:22px; }
 ${D} .orr-prep-stake-pressure { font-size:12px; }
}
@media (forced-colors:active) {
 ${D} .orr-prep-tab[aria-selected=true], ${D} .orr-tile[aria-pressed=true] { outline:2px solid Highlight !important; }
 ${D} .k-foot .orr-prep-continue, ${D} .k-foot .orr-key--hazard { background:ButtonFace !important; color:ButtonText !important; border:1px solid ButtonText !important; clip-path:none; }
}
/* each preparation step names its one decision: the fight, then the ship */
${D} .orr-prep-panelhead { margin:2px 0 18px !important; }
${D} .orr-prep-panelhead-step { font:700 15px/1.3 var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; color:var(--dp-ink) !important; margin:0 !important; }
${D} .orr-prep-panelhead-line { font:400 13px/1.5 var(--dp-face-read, "Instrument Sans"),sans-serif !important; color:var(--dp-ink-dim) !important; margin:4px 0 0 !important; max-width:60ch !important; }
/* —— UI polish: Crucible door (scrim, contrast, 1080p lift) —— */
/* Bottom-left void scrim under hero copy + brief (void → transparent). */
${D} .orr-door-hero::after {
  content:''; position:absolute; pointer-events:none; z-index:1;
  left:0; bottom:0; width:100%; height:68%;
  background:
    linear-gradient(0deg, rgb(10 10 11 / .96) 0%, rgb(10 10 11 / .78) 28%, rgb(10 10 11 / .30) 58%, transparent 82%),
    rgb(10 10 11 / .50);
}
${D} .orr-door-hero__words {
  background:linear-gradient(100deg, rgb(20 20 21 / .94) 0%, rgb(25 25 26 / .88) 65%, rgb(25 25 26 / .65) 100%) !important;
  padding:12px 18px !important; margin-left:0; border:1px solid rgb(255 255 255 / .28); border-left:3px solid rgb(255 255 255 / .66); border-radius:2px;
  box-shadow:0 8px 24px rgb(0 0 1 / .58);
}
${D} .orr-prep-brief {
  background:rgb(17 17 18 / .98) !important;
  padding:10px 16px !important; margin-left:0; border:1px solid rgb(255 255 255 / .32); border-top:2px solid #f2b950; border-radius:2px;
  box-shadow:0 8px 22px rgb(0 0 1 / .6);
}
${D} .orr-door-hero__words::before, ${D} .orr-prep-brief::before { content:none !important; display:none !important; }
${D} .orr-prep-purse { color:#ffd98c; }
${D} .orr-prep-cadence { color:rgb(255 255 255 / .86); }
${D} .orr-prep-panelhead-line { color:rgb(255 255 255 / .84) !important; }
${D} :is(.sf-crd-mode-sub,.sf-crd-stake-sub,.sf-crd-arena-sub,.sf-crd-hull-sub) { color:rgb(255 255 255 / .84) !important; }
${D} .k-row > .k-row__name { color:rgb(255 255 255 / .66) !important; }
${D} .orr-tile .fh-tile-legend { color:#e6f2f7 !important; }
${D} .orr-tile[aria-pressed=true] .fh-tile-legend { color:#ffd98c !important; }
${D} .orr-prep-nextstep { text-transform:none !important; letter-spacing:0 !important; }
/* 1080p band: composition lift without CSS zoom (Encounter chrome is denser than
   settings/codex — zoom:1.12 pushed BACK / Continue off-frame). Scale faces +
   padding to read at the same weight as the 1.12 stack. */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${D} { padding:16px 44px 12px !important; gap:10px 36px !important; }
  ${D} > .k-title h1 { font-size:40px !important; }
  ${D} .sf-crd-sub { font-size:14px !important; }
  ${D} .orr-prep-tab, ${D} .orr-prep-nextstep { font-size:14.5px; }
  ${D} .orr-door-hero__name { font-size:clamp(28px,3vw,42px) !important; }
  ${D} .orr-door-hero__line { font-size:14px !important; }
  ${D} .orr-prep-purse { font-size:34px; }
  ${D} .k-foot .orr-prep-continue, ${D} .k-foot .orr-key--hazard { font-size:16px !important; min-height:44px !important; }
}

/* ── Crucible entry (the door), 821–960px tall ─────────────────────────────────────────────────────
   Mode, stake, arena and zone need ~650px; the panel has ~570 at 900. The Zone row was entirely hidden
   below the scroll edge and the arena names were cut mid-word, with nothing to say more was there.
   The ≤820 band below already trims tiles; this is the same grammar one step gentler, so all four rows
   are on screen at once. */
@media (min-height:821px) and (max-height:960px) {
  ${D}.sf-crucible-door .orr-prep-settings.orr-prep-settings.orr-prep-settings { gap:8px !important; }
  ${D} .k-row > .k-row__name { margin-bottom:4px !important; }
  ${D}.sf-crucible-door :is(.sf-crd-mode-sub, .sf-crd-stake-sub, .sf-crd-arena-sub, .sf-crd-hull-sub) { margin-top:4px !important; }
  ${D} .sf-crd-modes button.fh-tile.orr-tile { min-height:72px !important; padding:6px 8px !important; }
  ${D} .sf-crd-modes .fh-tile-art, ${D} .sf-crd-modes .fh-tile-art svg { height:32px !important; }
  ${D} .sf-crd-stakes .orr-tile { min-height:0 !important; padding:6px 8px !important; gap:2px !important; }
  ${D} .sf-crd-stake .fh-tile-art { display:none !important; }
  ${D} .orr-prep-stake-number { font-size:22px !important; }
  ${D} .sf-crd-arenas .orr-tile { min-height:38px !important; padding:4px 8px !important; gap:8px !important; }
  ${D} .sf-crd-arenas .fh-tile-art, ${D} .sf-crd-arenas .fh-tile-art img { height:24px !important; }
  /* …and the whole form fits a 900px-tall window (frontend pass, 2026-11-27). The two disclosures sit side by
     side under the Zone card (an open one takes the full width again), the cards' inner margin is 6px, the mode
     tiles give back the eight pixels this band had given them, and the tile labels drop an invisible 4px
     padding. Before this, the Challenges row was sliced in half at the scroll edge and the Seed row out of sight. */
  ${D} .orr-prep-panel.orr-prep-panel:not([hidden]) { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; column-gap:8px !important; row-gap:6px !important; align-items:start !important; }
  ${D} .orr-prep-panel > :is(.orr-prep-panelhead, .orr-prep-settings, .orr-prep-daily) { grid-column:1 / -1 !important; }
  ${D} .orr-prep-panel > .orr-prep-disclosure[open] { grid-column:1 / -1 !important; }
  ${D} .orr-prep-disclosure { margin-top:0 !important; }
  ${D}.sf-crucible-door .orr-prep-settings.orr-prep-settings.orr-prep-settings { gap:6px !important; }
  ${D} .orr-prep-settings > .k-row { padding-top:6px !important; padding-bottom:6px !important; }
  ${D} .sf-crd-modes button.fh-tile.orr-tile { min-height:64px !important; padding:5px 8px !important; }
  ${D} .sf-crd-modes .fh-tile-art, ${D} .sf-crd-modes .fh-tile-art svg { height:28px !important; }
  ${D} .sf-crd-modes .fh-tile-art svg { width:28px !important; }
  ${D} .sf-crd-modes .orr-tile .fh-tile-legend, ${D} .sf-crd-stakes .orr-tile .fh-tile-legend { padding-top:0 !important; padding-bottom:0 !important; }
  ${D} .sf-crd-arenas .orr-tile { min-height:34px !important; }
}
/* ui-polish-523: on a phone the four stakes split ~81px each, so CONTENDER and IRONBOUND were cut by the tile's
   chamfer clip, each purse broke into "2,400 / CR" and the payout line stacked four lines deep. The ladder reads
   as two rows of two there: every name, purse and payout line sits whole. */
@media (max-width:640px) {
  ${D} .sf-crd-stakes { grid-template-columns:repeat(2,minmax(0,1fr)) !important; }
}
/* The room thumbnails are decision aids, not decoration: keep available rooms visible
   before hover. A visible stage scrollbar also signals more hulls below the fold. */
${D} .sf-crd-arenas.sf-crd-arenas .orr-tile:not([disabled]):not([aria-disabled="true"]) .fh-tile-art img {
  opacity:.94 !important; filter:saturate(1) !important;
}
${D} > .k-stage { scrollbar-color:rgb(${BONE} / .58) rgb(${BONE} / .1); }
${D} > .k-stage::-webkit-scrollbar { width:7px !important; }
${D} > .k-stage::-webkit-scrollbar-track { background:rgb(${BONE} / .1); }
${D} > .k-stage::-webkit-scrollbar-thumb { background:rgb(${BONE} / .58); border-radius:2px; }


/* The type system for every Swarm screen, in one place: sentence case, no letter-spacing, one text face.
   The base sheets still carry capitals, .08em-.22em tracking and the condensed "etch" and mono faces on
   individual classes (card labels, tabs, chips, key caps); a player read them as "W E A P O N  M". The
   display face is for titles and the biggest figures only. */
html body #screens > .k-screen.orr-crucible :is(button, a, h1, h2, h3, h4, p, span, li, label, summary, kbd, input, dt, dd, td, th) {
  text-transform:none !important; letter-spacing:0 !important;
  font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important; }
html body #screens > .k-screen.orr-crucible :is(h1, .k-t-title, .sf-runover__title, .sf-play__title) {
  font-family:var(--dp-face-display, "Archivo"), sans-serif !important;
  font-variation-settings:normal !important; font-weight:800 !important; letter-spacing:-.02em !important; color:#ffffff !important; }

/* ── The paused scene behind a Swarm configuration screen: one flat dim, nothing else (2026-11-24) ──
   The base sheet lays a radial scrim over the whole screen and a 259px gradient band across the top
   that ends on a hard line 70px under the header. Both were invisible while the screen had an opaque
   navy background; with the plates flat and the scene showing through, the line showed from edge to
   edge and the scrim pooled. A single uniform dim is all a menu needs over a paused world. */
html body #screens > .k-screen.orr-crucible:not([data-door-view="play"]) { background:rgb(8 8 9 / .84) !important; }
html body #screens > .k-screen.orr-crucible:not([data-door-view="play"])::before,
html body #screens > .k-screen.orr-crucible:not([data-door-view="play"])::after { content:none !important; }
html body #screens > .k-screen.orr-crucible .sf-cru-stage::before { content:none !important; }

/* ── The page: a title, the work, the actions (2026-11-24) ─────────────────────────────────────
   The header and the footer were full-width plates with a title in one corner and ~1,300px of empty
   plate beside it. On the Swarm front and on Run Over the words stand straight on the dim, and these
   screens do the same now. The only framed things left on a screen are the things that are surfaces:
   the ship bay, the field map, a card. One page gutter, one title size, and 24px from the title to
   the work and from the work to the actions.
   The page's structure has the last word, so these rules outrank every screen sheet: #screens is
   named twice on purpose. Neither Refit layout is touched here: each has a composition of its own, and
   the line drawing of the ship is sized to the room under that screen's own header. */
html body #screens#screens > .k-screen.orr-crucible.sf-crucible-door:not(.sf-crucible-results):not([data-door-view="play"]) .k-title {
  background:none !important; border:0 !important; box-shadow:none !important; border-radius:0 !important;
  min-height:0 !important; margin:0 !important; padding:0 !important; }
html body #screens#screens > .k-screen.orr-crucible.sf-crucible-door:not([data-door-view="play"]) .k-foot {
  background:none !important; border:0 !important; box-shadow:none !important; border-radius:0 !important;
  min-height:0 !important; margin:0 !important; padding:0 !important; }
html body #screens#screens > .k-screen.orr-crucible.sf-crucible-door:not([data-door-view="play"]) {
  padding:24px clamp(24px, 5vw, 96px) !important; gap:24px !important; }
html body #screens#screens > .k-screen.orr-crucible.sf-crucible-door:not([data-door-view="play"]) .k-title :is(h1, .k-t-title) { font-size:40px !important; line-height:1.1 !important; }
`;
export function injectCruciblePreparation(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById('orr-crucible-preparation-style')) return;
  injectOrrery(doc);
  ensureStyle(doc, 'orr-crucible-preparation-style', buildStyles);
}
