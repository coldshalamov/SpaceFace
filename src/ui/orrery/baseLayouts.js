// Survey dossier. The game owns the claim, its investments and all command handlers.
import { ensureStyle } from '../kit/style.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { SCROLL_EXTENT_CSS } from './scrollExtent.js';
const screen = '#screens .screen.panel.sf-menu.orr-base';
const surveyArt = runtimeAssetUrl('assets/ui/backdrops/base-survey.webp', import.meta.url);
const page = '#screens .orr-base #sf-base';
const css = `
${SCROLL_EXTENT_CSS}
${screen} {
  --base-ink: var(--dp-ink, #efece3);
  --base-dim: #bac6ca;
  --base-line: #40505b;
  --base-panel: #17222b;
  --base-water: #a1d6d4;
  --base-gold: var(--dp-lamp, #f2b950);
  --k-signal: var(--dp-lamp);
  --base-pad: clamp(16px, 2.5vw, 32px);
  width:min(96vw, 1160px); min-width:0; max-width:96vw; max-height:92vh; max-height:92dvh;
  padding:0; gap:0; overflow:hidden; isolation:isolate; z-index:101;
  flex-direction:column; box-sizing:border-box;
  background:#101921; color:var(--base-ink);
  border:1px solid var(--base-line); border-radius:2px; box-shadow:0 14px 44px #04090f80;
  mask:none; backdrop-filter:none;
}
${screen}.is-empty { width:min(94vw, 880px); align-self:center; }
${screen} > .orr-extent--foot { position:absolute !important; top:auto !important; left:auto !important; right:22px !important; bottom:66px !important; }
${screen}::before, ${screen}::after { display:none; }
${page} {
  position:relative; flex:1 1 auto; min-height:0; min-width:0; display:flex; flex-direction:column;
  padding:0 var(--base-pad) var(--base-pad); gap:14px;
  overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:#62717a #101921;
  pointer-events:auto; font:400 15px/1.45 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); color:var(--base-ink);
}
${page} > * { flex-shrink:0; }
/* the scroller folds at its rim (the house dissolve, scrollExtent.js): the relay section's row
   heads were cut mid-glyph above the foot band and read as broken text, not "more below"
   (bench 1440x900). The page's own --base-pad bottom padding already out-runs the 20px fold, so
   the fade lands on empty column at scroll end (RC-49). base.js wires syncScrollExtent after
   every render. */
${page}[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); }
${page}[data-overflow="0"] { -webkit-mask-image:none; mask-image:none; }
${page} > .orr-extent::before { left:-12px !important; }
${page} .base-hero {
  position:relative; z-index:4;
  min-height:clamp(148px, 20vh, 205px); box-sizing:border-box; display:flex; flex-direction:column;
  align-items:flex-start; justify-content:flex-end; gap:5px; padding:22px var(--base-pad);
  margin:0 calc(-1 * var(--base-pad)); border-bottom:1px solid var(--base-line);
  background-color:#16212b;
  background-image:linear-gradient(90deg,#0a141cee 0%,#101920c9 34%,#10192070 57%,transparent 80%),
                   url("${surveyArt}");
  background-size:cover; background-position:center 59%;
}
${page} .base-hero > * { position:relative; max-width:min(54ch, 62%); margin:0; }
${page} .base-kicker, ${page} .base-plan-k, ${page} .base-sec-h, ${page} .base-ledger-k {
  font:650 13px/1.25 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); letter-spacing:.05em; text-transform:uppercase;
  color:var(--base-water);
}
${page} .base-title {
  font:720 clamp(28px, 3.2vw, 44px)/1.03 var(--dp-face-display,"Archivo","SpaceFace Symbols",system-ui,sans-serif);
  font-variation-settings:"wdth" 104,"wght" 720; letter-spacing:-.025em; text-transform:none; color:#fff6e6;
}
${page} .base-sub { font:500 14px/1.42 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); color:#e6edef; }
${page} .base-sub + .base-sub { color:#c7d2d6; margin-top:2px; }
${page} .base-plan {
  display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:3px 20px;
  background:var(--base-panel); border:1px solid var(--base-line); border-inline-start:3px solid var(--base-gold);
  border-radius:2px; padding:12px 16px;
}
${page} .base-plan > :not(button) { grid-column:1; }
${page} .base-plan .base-plan-k { color:#f6cb7f; }
${page} .base-plan .base-plan-title, ${page} :is(.base-slot,.base-spec,.base-mod) .nm {
  margin:0; color:var(--base-ink); font:670 16px/1.25 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); letter-spacing:0; text-transform:none;
}
${page} .base-plan-body, ${page} .desc, ${page} .effect, ${page} .risk { font-size:14px; line-height:1.4; color:var(--base-dim); }
${page} .base-plan > button { grid-column:2; grid-row:1 / span 3; }
${page} .base-sec-h { display:flex; align-items:center; gap:10px; margin:4px 0 -6px; color:#e2e9e9; }
${page} .base-sec-h::after { content:""; flex:1; height:1px; background:var(--base-line); }
${page} .base-slots { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(176px,100%),1fr)); gap:8px; }
${page} .base-slot, ${page} .base-slot:hover {
  display:grid; grid-template-columns:40px minmax(0,1fr); align-items:center; gap:2px 10px;
  min-width:0; padding:10px 12px;
  background:#1c2b34; border:1px solid var(--base-line); border-top:2px solid #72a9b1; border-radius:2px;
}
${page} .base-slot__thumb { grid-column:1; grid-row:1 / span 2; }
${page} .base-slot .nm { grid-column:2; min-width:0; overflow-wrap:anywhere; }
${page} .base-slot .eff { grid-column:2; color:var(--base-water); font:500 13px/1.4 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); text-transform:none; }
${page} .base-slot.empty, ${page} .base-slot.empty:hover { display:flex; align-items:center; padding:0; border:1px dashed #546571; background:#111c24; }
${page} .base-well { display:flex; align-items:center; min-height:44px; width:100%; }
${page} .base-well button { width:100%; }
${page} .base-specializations, ${page} .orr-base__cands { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; }
${page} .base-spec, ${page} .base-spec:hover {
  display:flex; flex-direction:column; align-items:flex-start; gap:6px;
  min-width:0; padding:14px; background:var(--base-panel);
  border:1px solid var(--base-line); border-radius:2px;
}
${page} .base-spec.active, ${page} .base-spec.active:hover { border-color:#678786; background:#1a3035; }
${page} .base-spec-head { display:flex; align-items:center; gap:10px; margin-bottom:4px; width:100%; }
${page} .base-spec-head > svg { flex:none; color:var(--base-water); }
${page} .base-spec__thumb { flex:none; }
${page} .base-spec .verb { font:600 14px/1.4 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); color:var(--base-ink); }
${page} .base-spec .risk { color:#d7c2a4; }
${page} .base-spec .k-word { margin-top:auto; }
${page} .base-ledger { display:grid; gap:12px; background:var(--base-panel); border:1px solid var(--base-line); border-radius:2px; padding:16px; }
${page} .base-ledger h3 { margin:0; }
${page} .base-ledger-hero { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 12px; }
/* numbers read in the station's number face (Instrument Sans, tabular figures): the global mono set
   words like "In flight" and "15 cr per minute" in a typewriter face that broke them over two lines */
${page} :is(.base-ledger-heronum,.base-ledger-v,.meta) { font-family:var(--dp-face-read,"Instrument Sans","SpaceFace Symbols", system-ui,sans-serif); font-variant-numeric:tabular-nums; }
${page} .base-ledger-heronum { font-size:32px; line-height:1.1; color:#eef2e9; }
${page} .base-ledger-herok, ${page} .base-receipt { font-size:13px; color:var(--base-dim); }
${page} .base-ledger-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr)); gap:12px; }
${page} .base-ledger-cell { border:none; border-top:1px solid var(--base-line); padding:7px 0 0; }
${page} .base-ledger-v { font-size:15px; overflow-wrap:anywhere; color:var(--base-ink); }
${page} .base-ledger-v--sub { font-size:13px; color:var(--base-dim); }
${page} .is-threat { color:var(--dp-danger-hot,#ffab9a); }
${page} .base-shop { display:grid; gap:0; }
${page} .base-mod, ${page} .base-mod:hover {
  display:grid; grid-template-columns:44px minmax(0,1.8fr) minmax(100px,.9fr) minmax(115px,.7fr);
  gap:4px 14px; align-items:center; padding:14px 3px;
  background:transparent; border:0; border-bottom:1px solid var(--base-line);
}
${page} .base-mod__thumb { grid-column:1; grid-row:1 / span 2; }
${page} .base-mod .nm, ${page} .base-mod .desc { grid-column:2; }
${page} .base-mod .meta { grid-column:3; grid-row:1 / span 2; font-size:13px; color:#c5d5da; }
${page} .base-mod button { grid-column:4; grid-row:1 / span 2; justify-self:end; }
${page} .orr-base__built { color:var(--base-water); font-size:13px; }
${page} .base-freight { display:flex; flex-wrap:wrap; gap:8px; }
${page} .base-freight__thumb { --sf-thumb-size:22px; padding:1px; }
${page} .k-word, ${screen} .base-foot .k-word, ${screen} .base-jump button, ${page} .orr-base__cand {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:38px;
  padding:6px 12px; border:1px solid #596c78; border-radius:2px; clip-path:none;
  background:#20303a; box-shadow:none; color:#edf2ee; text-align:center; text-transform:none;
  font:600 14px/1.25 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); letter-spacing:0; white-space:normal;
}
${page} .k-word::after, ${screen} .base-foot .k-word::after { display:none; }
${page} .base-well button { background:transparent; border:0; min-height:44px; }
${page} .k-word:disabled { cursor:default; opacity:1; background:transparent; color:#acb7ba; border-color:#45525b; }
${page} button:enabled:hover, ${screen} .base-foot .k-word:hover, ${screen} .base-jump button:hover {
  background:#293d48; border-color:#a2b7bd; color:white;
}
${screen} button:focus-visible, ${page} [tabindex="-1"]:focus-visible { outline:2px solid var(--base-gold); outline-offset:2px; }
${page} .orr-base__cand { flex-wrap:wrap; justify-content:flex-start; align-content:center; gap:3px 8px; text-align:left; }
${page} .orr-base__cand.is-armed { background:#273b40; border-color:var(--base-water); }
${page} .orr-base__cand-num, ${page} .orr-base__cand-range, ${screen} .orr-base__key, ${screen} .orr-base__esc { font-size:13px; color:var(--base-water); }
${page} .orr-base__cand-range { flex-basis:100%; }
${screen} .base-foot {
  flex:none; display:flex; align-items:center; justify-content:flex-end; gap:9px; flex-wrap:wrap;
  border-top:1px solid var(--base-line); padding:10px var(--base-pad); background:#131e27;
}
${screen} .base-foot .orr-base__chartkey, ${screen} .base-jump { margin-right:auto; }
${screen} .base-dispatch-state { color:var(--base-dim); font:500 13px/1.35 var(--dp-face-read,"Instrument Sans","SpaceFace Symbols",system-ui,sans-serif); }
${screen} .base-jump { display:flex; gap:5px; flex-wrap:wrap; }
${screen} .base-jump button { min-height:36px; padding:4px 9px; background:transparent; border:1px solid var(--base-line); }
${screen} .orr-base__esc { color:#b7c2c7; }
${screen} .base-foot .orr-base__lamp { font-size:14px !important; letter-spacing:.02em !important; }
@media (max-width:700px) {
  ${screen} { max-height:96vh; max-height:96dvh; }
  ${page} .base-hero { min-height:145px; padding-block:18px; }
  ${page} .base-hero > * { max-width:85%; }
  ${page} .base-specializations { grid-template-columns:1fr; }
  ${page} .base-spec { gap:5px; }
  ${page} .base-ledger-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
  ${page} .base-mod { grid-template-columns:44px minmax(0,1fr) auto; }
  ${page} .base-mod__thumb { grid-column:1; grid-row:1 / span 2; }
  ${page} .base-mod .meta { grid-column:2; grid-row:3; }
  ${page} .base-mod button { grid-column:3; grid-row:1 / span 3; max-width:14ch; }
  ${screen} .base-foot { gap:6px; }
  ${screen} .base-dispatch-state { flex:1; order:-1; }
  ${screen} .base-jump { order:-2; }
  ${screen} .base-jump { flex-basis:100%; }
}
@media (max-width:460px) {
  ${page} { gap:11px; }
  ${page} .base-hero { background-position:63% center; background-image:linear-gradient(90deg,#0a141cee,#0d1722a6 75%,#10182060),url("${surveyArt}"); }
  ${page} .base-hero > * { max-width:100%; }
  ${page} .base-plan { grid-template-columns:minmax(0,1fr); }
  ${page} .base-mod { grid-template-columns:44px minmax(0,1fr); }
  ${page} .base-mod .meta { grid-column:1 / -1; }
  ${page} .base-plan > button, ${page} .base-mod button { grid-column:1 / -1; grid-row:auto; justify-self:start; max-width:100%; }
  ${page} .orr-base__cands { grid-template-columns:1fr; gap:5px; }
  ${page} .orr-base__cand-range { flex-basis:auto; margin-left:auto; }
  ${screen} .orr-base__esc { display:none; }
}
@media (pointer:coarse) {
  ${screen} .base-jump button, ${page} .k-word, ${page} .orr-base__cand, ${screen} .base-foot button { min-height:44px; }
}
@media (forced-colors:active) {
  ${page} .base-hero { background:Canvas; }
  ${page} .base-spec.active, ${page} .orr-base__cand.is-armed { border:2px solid Highlight; }
}

/* ---- the flat system (src/ui/orrery/stationFlatLayouts.js) -------------------------------------
   The dossier is a flat plate on the game's neutrals with one hairline weight; a chosen thing (the active
   identity, an armed candidate) carries the 1px gold edge on the flat gold tint where it wore a teal one; the
   labels read in sentence case without tracking; a key is a flat dark key. The hero's art stays. */
${screen}.orr-base {
  --base-line: rgb(255 255 255 / .13);
  --base-panel: #0f1012;
  --base-dim: rgb(242 240 234 / .64);
  --base-water: #ffd98c;
  background: #141416;
  border-radius: 2px;
  box-shadow: none;
}
${page}.orr-base, ${screen}.orr-base .base-foot { scrollbar-color: rgb(255 255 255 / .2) transparent; }
${page} .base-hero { background-color: #141416; }
${page} :is(.base-kicker, .base-plan-k, .base-sec-h, .base-ledger-k) {
  text-transform: none; letter-spacing: 0; font-weight: 600; color: rgb(242 240 234 / .64); }
${page} .base-plan { border: 1px solid rgb(255 255 255 / .13); border-inline-start: 1px solid var(--base-gold); border-radius: 2px; }
${page} .base-plan .base-plan-k { color: #ffd98c; }
${page} .base-sec-h { color: #f2f0ea; }
${page} .base-slot, ${page} .base-slot:hover {
  background: #1a1a1d; border: 1px solid rgb(255 255 255 / .13); border-radius: 2px; }
${page} .base-slot .eff { color: rgb(242 240 234 / .64); }
${page} .base-slot.empty, ${page} .base-slot.empty:hover { background: transparent; border: 1px dashed rgb(255 255 255 / .2); border-radius: 2px; }
${page} .base-spec, ${page} .base-spec:hover {
  background: #1a1a1d; border: 1px solid rgb(255 255 255 / .13); border-radius: 2px; }
${page} .base-spec.active, ${page} .base-spec.active:hover {
  background: rgb(242 185 80 / .14); border-color: var(--base-gold); }
${page} .base-ledger { border-radius: 2px; }
${page} .base-mod .meta { color: rgb(242 240 234 / .8); }
${page} .k-word, ${screen}.orr-base .base-foot .k-word, ${screen}.orr-base .base-jump button, ${page} .orr-base__cand {
  border: 1px solid rgb(255 255 255 / .13); border-radius: 2px;
  background: #1a1a1d; color: #f2f0ea; }
${page} .k-word:disabled { background: #1a1a1d; color: rgb(242 240 234 / .64); border-color: rgb(255 255 255 / .08); }
${page} button:enabled:hover, ${screen}.orr-base .base-foot .k-word:hover, ${screen}.orr-base .base-jump button:hover {
  background: #26262a; border-color: rgb(255 255 255 / .13); color: #f2f0ea; }
${page} .orr-base__cand.is-armed { background: rgb(242 185 80 / .14); border-color: var(--base-gold); color: #ffd98c; }
${screen}.orr-base .orr-base__cand-num, ${screen}.orr-base .orr-base__cand-range, ${screen}.orr-base .orr-base__key,
${screen}.orr-base .orr-base__esc { color: rgb(242 240 234 / .64); }
/* the Esc beside Return/Close is a keycap, as on every other screen's back key, not a loose grey word */
${screen}.orr-base .base-foot .orr-base__esc {
  display:inline-flex; align-items:center; justify-content:center; min-width:30px; height:22px; padding:0 6px;
  box-sizing:border-box; margin-right:-3px; border:1px solid rgb(255 255 255 / .18); border-radius:4px;
  background:#15171d; box-shadow:inset 0 1px 0 rgb(255 255 255 / .08), 0 1px 0 rgb(0 0 0 / .5);
  font:600 12px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace); letter-spacing:0; color:#e6e8ee; }
${screen}.orr-base .base-foot { background: #141416; border-top: 1px solid rgb(255 255 255 / .13); }
${screen}.orr-base .orr-base__lamp { letter-spacing: 0 !important; text-transform: none !important; }
/* the page keeps its own scrollbar: the rim cue beside it only covered the ledger's first reading */
${screen}.orr-base > .orr-extent--foot { display: none !important; }
`;
export function injectBaseLayout() {
  ensureStyle(document, 'sf-base-style', css);
}
