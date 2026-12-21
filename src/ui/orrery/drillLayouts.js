// drillLayouts — the Asteroid Works screen's ORRERY composition home (src/ui/AGENTS.md:
// screen composition lives in src/ui/orrery/*Layouts.js). Carries what styles/asteroid-ops.css
// cannot style because it mounts OUTSIDE .ast-screen: the industry planner's dialog and its
// bottom-left Plan key attach to document.body, where the screen's custom properties and sheet
// do not reach. One injected, idempotent sheet, painted in the screen's own instrument voice:
// glass slips with a bone crown line (never a border), hairline row rules, bone focus brackets,
// sentence case, and one amber verb. Values reuse the screen's literal families
// (glass rgb(8 11 16 / x), bone rgb(236 230 216 / x)) and the shared --dp-* tokens; hot hover
// names --orr-bone-hot with the literal as fallback (this sheet mounts outside .ast-screen).
import { ensureStyle } from '../kit/style.js';

export const DRILL_LAYOUTS_STYLE_ID = 'sf-drill-layouts-style';

const DRILL_LAYOUTS_CSS = `
/* The flat system (src/ui/orrery/stationFlatLayouts.js): the Plan key is a flat dark key, the planner a flat
   plate and its one verb a flat gold key — no crown line, no drop shadow, no cut corner. */
#aw-plan-key {
  position: absolute; left: 12px; bottom: 12px;
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 64px; min-height: 40px; padding: 0 16px;
  box-sizing: border-box;
  background: #1a1a1d;
  border: 1px solid rgb(255 255 255 / .13);
  border-radius: 2px;
  color: #f2f0ea;
  font: 600 13px/1 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  letter-spacing: 0; text-transform: none;
  box-shadow: none;
  cursor: pointer; pointer-events: auto;
  transition: background-color 120ms var(--dp-ease-out, ease-out), color 120ms var(--dp-ease-out, ease-out);
}
#aw-plan-key:hover { background: #26262a; color: #f2f0ea; border-color: rgb(255 255 255 / .13); }
#aw-plan-key:active { background: #26262a; color: rgb(242 240 234 / .8); }
#aw-plan-key:focus-visible { outline: 2px solid #f2b950; outline-offset: 2px; }

#aw-industry-planner {
  box-sizing: border-box;
  width: min(580px, calc(100vw - 24px));
  max-height: calc(100dvh - 32px);
  padding: 22px 26px 24px;
  overflow: auto;
  color-scheme: dark;
  background: #141416;
  border: 1px solid rgb(255 255 255 / .13);
  border-radius: 2px;
  box-shadow: none;
  color: rgb(242 240 234 / .64);
  font: 400 14px/1.5 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  text-transform: none;
}
#aw-industry-planner::backdrop { background: rgb(5 7 10 / .55); }
#aw-industry-planner[open] { animation: aw-plan-in 180ms var(--dp-ease-out, ease-out) both; }
@keyframes aw-plan-in {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

.aw-plan-head { display: flex; align-items: start; justify-content: space-between; gap: 12px; }
.aw-plan-title {
  margin: 0 0 12px;
  font-family: var(--dp-face-display, "Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  font-weight: 800; font-stretch: 125%; font-size: 22px; line-height: 1.15;
  letter-spacing: -0.01em; text-transform: none;
  color: #ece6d8;
}
.aw-plan-dismiss {
  flex: 0 0 auto;
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 44px; min-height: 44px;
  background: none; border: 0;
  color: #b7b4a6;
  font: 400 18px/1 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  cursor: pointer;
  transition: color 120ms var(--dp-ease-out, ease-out);
}
.aw-plan-dismiss:hover { color: #ece6d8; }
.aw-plan-dismiss:focus-visible { outline: 2px solid #ece6d8; outline-offset: 2px; }

.aw-plan-intro { margin: 0 0 14px; color: #b7b4a6; }
.aw-plan-controls { display: grid; grid-template-columns: minmax(0, 1fr) 88px; gap: 12px; }
.aw-plan-field {
  display: block;
  font: 600 12px/1.2 var(--dp-face-display, "Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  font-stretch: 112%; letter-spacing: 0.02em; text-transform: none;
  color: #b7b4a6;
}
.aw-plan-input {
  display: block; width: 100%; box-sizing: border-box;
  min-height: 44px; margin-top: 6px; padding: 0 10px;
  font: 500 13px/1.2 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  background: #0c0c0d;
  color: #f2f0ea;
  border: 1px solid rgb(255 255 255 / .13); border-radius: 2px;
}
.aw-plan-input:focus-visible { outline: 2px solid #f2b950; outline-offset: 1px; background: #0c0c0d; }
.aw-plan-input:disabled { color: rgb(242 240 234 / .38); background: transparent; border-color: rgb(255 255 255 / .08); }
.aw-plan-input option { background: #0c0a08; color: #ece6d8; }

.aw-plan-subtitle {
  margin: 14px 0 4px;
  font: 600 12px/1.3 var(--dp-face-display, "Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  font-stretch: 112%; letter-spacing: 0.02em; text-transform: none;
  color: #ece6d8;
}
.aw-plan-list { margin: 8px 0; padding: 0; }
.aw-plan-row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px;
  padding: 7px 0;
  background-image: linear-gradient(180deg, rgb(236 230 216 / .14) 1px, transparent 0);
  background-repeat: repeat-x; background-position: top left;
}
.aw-plan-row:first-child { background-image: none; }
.aw-plan-row dt { overflow-wrap: anywhere; }
.aw-plan-row dd {
  margin: 0;
  font: 500 13px/1.4 var(--dp-face-code, "Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace);
  font-variant-numeric: tabular-nums;
  color: #ece6d8;
}
.aw-plan-steps { margin: 10px 0; padding-left: 20px; line-height: 1.55; }
.aw-plan-steps li { margin: 10px 0; color: #b7b4a6; }
.aw-plan-steps strong { color: #ece6d8; font-weight: 600; }
.aw-plan-note { line-height: 1.5; color: #b7b4a6; }
.aw-plan-details { margin: 10px 0 0; }
.aw-plan-summary {
  display: flex; align-items: center; gap: 8px;
  min-height: 44px; cursor: pointer;
  font: 600 12px/1.2 var(--dp-face-display, "Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  font-stretch: 112%; letter-spacing: 0.02em; text-transform: none;
  color: #b7b4a6;
  transition: color 120ms var(--dp-ease-out, ease-out);
}
.aw-plan-summary:hover { color: #ece6d8; }
.aw-plan-summary:focus-visible { outline: 2px solid #ece6d8; outline-offset: 2px; }
.aw-plan-summary::marker { color: #b7b4a6; }
.aw-plan-details[open] > .aw-plan-summary { color: #ece6d8; }

.aw-plan-done {
  display: inline-flex; align-items: center; justify-content: center;
  width: 100%; min-height: 44px; margin-top: 14px;
  box-sizing: border-box;
  background: #f2b950;
  color: #141414;
  font: 700 15px/1 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif);
  letter-spacing: 0; text-transform: none;
  border: 1px solid #f2b950;
  border-radius: 2px;
  clip-path: none;
  cursor: pointer;
  transition: background-color 120ms var(--dp-ease-out, ease-out);
}
.aw-plan-done:hover { background: #ffcf5c; border-color: #ffcf5c; }
.aw-plan-done:active { background: #ffcf5c; }
.aw-plan-done:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }


  html.sf-reduce-motion #aw-industry-planner[open] { animation: none; }
  html.sf-reduce-motion #aw-plan-key, html.sf-reduce-motion .aw-plan-dismiss, html.sf-reduce-motion .aw-plan-summary, html.sf-reduce-motion .aw-plan-done { transition: none; }

html.sf-reduce-motion #aw-industry-planner[open] { animation: none; }
html.sf-reduce-motion #aw-plan-key,
html.sf-reduce-motion .aw-plan-dismiss,
html.sf-reduce-motion .aw-plan-summary,
html.sf-reduce-motion .aw-plan-done { transition: none; }
`;

/** Idempotent: the planner may be created once per screen mount; the sheet lands once per doc. */
export function injectDrillLayouts(doc) {
  ensureStyle(doc, DRILL_LAYOUTS_STYLE_ID, DRILL_LAYOUTS_CSS);
}
