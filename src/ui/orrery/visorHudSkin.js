import { HUD_SIZE_STEPS, HUD_TEXT_VARS_CSS, hudTextVarsCssFor, HUD_COMPACT_MAX_HEIGHT, effectiveHudSize } from '../hudSize.js';

const S = 'body[data-hud-skin="orrery"]';
const CARGO_MARK = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 42'%3E%3Cpath d='M18 2 34 10V32L18 40 2 32V10ZM2 10l16 8 16-8M18 18v22M10 6l16 8' fill='none' stroke='%23000' stroke-width='2.1' stroke-linejoin='round'/%3E%3Cpath d='M6 15v15l9 5V20zm15 5v15l9-5V15z' fill='%23000'/%3E%3C/svg%3E";
const PLACE_MARK = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 24'%3E%3Cpath d='M10 24C9 21 1 13 1 9a9 9 0 1 1 18 0c0 4-8 12-9 15ZM10 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z' fill='%23000' fill-rule='evenodd'/%3E%3C/svg%3E";

// The two sizes that also follow the window. They read the tiers, so a box that re-issues the tiers re-issues these.
const FLIGHT_TYPE_VARS_CSS = `--flight-type:max(var(--sf-hud-fs-label),clamp(15px, .94vw, 18px));
  --flight-legend:max(var(--sf-hud-fs-small),clamp(14px, .84vw, 16px));`;

// The visor's base tokens: its ink, its type and its one smoked-glass material. The flight HUD wears them on
// body[data-hud-skin="orrery"]; the settings screen's miniature of the HUD wears them on its own stage
// (settingsPreview.js), where no flight skin is set.
export const VISOR_TOKENS = `
  --visor-rule:rgb(211 232 235 / .72);
  --visor-ice:#a2f2d8;
  --visor-copy:#f6f5ef;
  --visor-flight-muted:#c5d8e1;
  --visor-font:"Archivo", "Instrument Sans", "SpaceFace Symbols", sans-serif;
  ${FLIGHT_TYPE_VARS_CSS}
  --flight-paper:#f5f4eb;
  --flight-dim:#c1ccc9;
  --flight-gold:#ffcf85;
  ${HUD_TEXT_VARS_CSS}
  /* Common edge, face and key treatment for flight and its settings preview. */
  --visor-smoke:10 15 18;
  --visor-notch:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%);
  --visor-key-face:rgb(165 213 235 / .1);
  --visor-key-rim:rgb(183 221 240 / .42);
  --visor-instrument:linear-gradient(110deg,rgb(17 36 49 / .96),rgb(var(--visor-smoke) / .87));
  --visor-index:linear-gradient(90deg,currentColor 0 34px,transparent 34px 38px,currentColor 38px 41px,transparent 41px 45px,currentColor 45px 48px,transparent 48px) top left / 100% 2px no-repeat;
  --visor-glass-light:linear-gradient(180deg, rgb(170 219 242 / .048), rgb(214 236 246 / 0) 36%);
  --visor-flight-glass:
    var(--visor-glass-light),
    linear-gradient(180deg, rgb(var(--visor-smoke) / .78), rgb(var(--visor-smoke) / .86));
  --visor-glass:
    var(--visor-glass-light),
    linear-gradient(180deg, rgb(var(--visor-smoke) / .72), rgb(var(--visor-smoke) / .8));
  --visor-flight-glass-rim:rgb(168 212 236 / .26);
  --visor-glass-lift:0 2px 8px rgb(0 0 0 / .28);
`;

// The player's HUD size is UI scale × HUD scale (Settings), held between a floor and a cap that depend on
// the window (hudSize.js, where the steps and their measurements live). The flight CSS below is built
// from those steps, so it always agrees with the settings preview and the arrows' keep-clear zones.
export { HUD_SIZE_STEPS, effectiveHudSize };

// #alerts and the prompt deck stand outside #hud and are not scaled, but they seat below the Swarm purse, which is.
const SIZE_READERS = ':is(#hud, #alerts, #sf-prompt-deck)';

const HUD_SIZE_STEP_CSS = HUD_SIZE_STEPS.map((step) => {
  const decl = `${S} ${step.compact != null ? '#hud' : SIZE_READERS} {${step.floor != null ? ` --sf-hud-size-floor:${step.floor};` : ''}${step.cap != null ? ` --sf-hud-size-cap:${step.cap};` : ''}${step.compact != null ? ` --sf-hud-compact:${step.compact};` : ''} }`;
  const aspect = step.minAspect != null ? `(min-aspect-ratio:${Math.round(step.minAspect * 100)}/100) and ` : '';
  const query = [step.maxWidth != null ? `${aspect}(max-width:${step.maxWidth}px)` : '', step.maxHeight != null ? `${aspect}(max-height:${step.maxHeight}px)` : '']
    .filter(Boolean).join(', ');
  return query ? `@media ${query} { ${decl} }` : decl;
}).join('\n');

// Each corner group grows from the corner it is anchored to. The standalone scale property composes
// with the small-window edge fit, which is a transform on the same elements. The scale is only set
// while the player has sized the HUD (hudLayout.js marks the root), because any scale value, even 1,
// makes a new stacking context and containing block. Phone flight keeps its own geometry
// (mobileFlightLayouts.js).
const HUD_SIZE_CSS = `
${HUD_SIZE_STEP_CSS}
:root:not([data-sf-mobile-flight="1"]) ${S} #hud { text-rendering:geometricPrecision; font-kerning:normal; }
:root:not([data-sf-mobile-flight="1"]) ${S} ${SIZE_READERS} {
  --sf-hud-size:clamp(var(--sf-hud-size-floor, 1), calc(var(--ui-scale, 1) * var(--sf-hud-scale, 1)), var(--sf-hud-size-cap, 1));
}
/* The scaled boxes below render their text at the box's scale, so the tier variables are re-issued under the
   sized HUD with the floor divided by it: a word never renders under HUD_TEXT_FLOOR_PX after the fit. */
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud { ${hudTextVarsCssFor('var(--sf-hud-size, 1)')}
  ${FLIGHT_TYPE_VARS_CSS} }
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud :is(.orr-hud-cluster, .sf-leftstack, .sf-prail) { scale:var(--sf-hud-size, 1); transform-origin:0 100%; }
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud > .sf-leftcontext { scale:var(--sf-hud-size, 1); transform-origin:0 0; }
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-rightdock { scale:var(--sf-hud-size, 1); transform-origin:100% 100%; }
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-band-hud { scale:var(--sf-hud-size, 1); transform-origin:100% 0; }
/* On desktop the RADIO chip is adopted into the top-right row of small chips (hud.js adoptCommsChrome),
   and nothing else in that row grows. Scaled alone it covered HAIL beside it at 1.5 and shrank below its
   row at 0.75, so in the row it keeps the row's size; a chip the player dragged out still grows. */
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-band-hud { scale:none; }
`;

export const VISOR_HUD_CSS = `
${S} {
${VISOR_TOKENS}  --visor-flight-fade:linear-gradient(90deg, rgb(var(--visor-smoke) / .66), rgb(var(--visor-smoke) / .38) 72%, transparent);
  --visor-cut:polygon(10px 0, calc(100% - 10px) 0, 100% 10px, 100% calc(100% - 10px), calc(100% - 10px) 100%, 10px 100%, 0 calc(100% - 10px), 0 10px);
  --visor-chip-cut:polygon(7px 0,calc(100% - 7px) 0,100% 7px,100% calc(100% - 7px),calc(100% - 7px) 100%,7px 100%,0 calc(100% - 7px),0 7px);
  --visor-chip-rim:polygon(evenodd,7px 0,calc(100% - 7px) 0,100% 7px,100% calc(100% - 7px),
    calc(100% - 7px) 100%,7px 100%,0 calc(100% - 7px),0 7px,7px 0,
    7.5px 1px,1px 7.5px,1px calc(100% - 7.5px),7.5px calc(100% - 1px),calc(100% - 7.5px) calc(100% - 1px),
    calc(100% - 1px) calc(100% - 7.5px),calc(100% - 1px) 7.5px,calc(100% - 7.5px) 1px,7.5px 1px);
  /* menus and popups opened over other screens (chart hub, station popups) stay dense: same smoke, heavier */
  --sf-pop-glass:var(--visor-glass-light), linear-gradient(180deg, rgb(var(--visor-smoke) / .9), rgb(var(--visor-smoke) / .94));
  --sf-pop-seam:var(--visor-rule);
}

@media (prefers-contrast: more) {
  ${S} {
    --visor-instrument:rgb(var(--visor-smoke));
    --visor-flight-glass:var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92)));
    --visor-glass:var(--dp-fin-sheen), linear-gradient(180deg, rgb(var(--visor-smoke) / .94), rgb(var(--visor-smoke) / .96));
  }
}

@media (min-width:761px) {
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud[data-hud="orrery"][data-hud-cluster="visor"]::before {
    background:none;
  }
}

/* Unified tactical minimap frame for both Adventure and Swarm, matched to the visor gauges beside it. */
${S} {
  --visor-chart-height:clamp(164px, 14.6vw, 232px);
  --visor-chart-bottom:clamp(14px, 3.2vh, 30px);
}
${S} #hud .sf-rightdock:has(.sf-radar-wrap--chart) {
  --visor-chart-width:min(clamp(276px, 24.8vw, 412px), calc((100vw - 2 * var(--sf-safe-inset-x, 0px)) * .32));
  width:var(--visor-chart-width); align-items:flex-end; transform:none; z-index:14;
  right:calc(clamp(24px,2.6vw,60px) + var(--sf-safe-inset-x, 0px));
  bottom:var(--visor-chart-bottom);
}
${S} #hud .sf-radar-wrap--chart { --sf-kit-radar-rim:0px; width:var(--visor-chart-width); min-height:0; gap:0; padding:0; }
.sf-flight-chart__incoming { order:-1; flex:none; width:100%; height:30px; pointer-events:none; }
/* A top-anchored touch scope grows down, leaving its tap target under the finger. */
@media (orientation:portrait), (min-width:960px) and (min-height:600px) {
  :root[data-sf-mobile-flight="1"] .sf-flight-chart__incoming { order:1; }
}
${S} #hud .sf-radar-wrap--chart .sf-radar {
  display:block; position:relative; width:100% !important; height:var(--visor-chart-height) !important; max-width:none; max-height:none;
  border:0; border-radius:0; background:none; box-shadow:none; cursor:pointer;
  overflow:visible; animation:sf-visor-chart-in 170ms ease-out both;
}
${S} #hud .sf-radar-wrap--chart .sf-radar::before,
${S} #hud .sf-radar-wrap--chart .sf-radar > :not(.sf-flight-chart,.sf-flight-chart__plate) { display:none !important; }
${S} #hud .sf-radar-wrap--chart .sf-flight-chart__plate {
  display:block; position:absolute; inset:0; width:100% !important; height:100% !important;
  transform:none; clip-path:none !important; pointer-events:none;
  /* The cut silhouette belongs to the cached well. Keep moving blips out of the blur. */
  filter:drop-shadow(0 8px 20px rgb(0 0 0 / .42));
}
${S} #hud .sf-radar-wrap--chart .sf-radar .sf-flight-chart {
  display:block; position:relative; inset:auto; width:100% !important; height:100% !important; border:0; border-radius:0; clip-path:none !important; transform:none;
}
@keyframes sf-visor-chart-in { from { opacity:.62; } to { opacity:1; } }
${S} #hud .sf-rightdock :is(.sf-flight-chart__plate,.sf-flight-chart,.sf-flight-chart__footer) { transition:opacity 220ms ease; }
${S} #hud .sf-rightdock.is-ship-under .sf-flight-chart__plate { opacity:.34; transition-duration:140ms; }
${S} #hud .sf-rightdock.is-ship-under :is(.sf-flight-chart,.sf-flight-chart__footer) { opacity:.6; transition-duration:140ms; }
${S} #hud .sf-rightdock.is-ship-under:is(:hover,:focus-within) :is(.sf-flight-chart__plate,.sf-flight-chart,.sf-flight-chart__footer) { opacity:1; }
@media (max-height:${HUD_COMPACT_MAX_HEIGHT}px), (max-width:959px) {
  ${S} #hud .sf-rightdock .sf-overview,
  ${S} #hud .sf-flight-chart__footer { display:none !important; }
  ${S} #hud .sf-radar-wrap--chart .sf-flight-chart__plate { filter:none; }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud[data-hud-cluster="visor"] .orr-hud-cluster {
    left:calc(10px + var(--sf-safe-left,0px)); bottom:calc(10px + var(--sf-safe-bottom,0px));
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud[data-hud-cluster="visor"] .sf-rightdock:has(.sf-radar-wrap--chart) {
    --visor-chart-width:min(30vw, 36vh); --visor-chart-height:clamp(84px,21vh,124px);
    right:calc(10px + var(--sf-safe-right,0px)); bottom:calc(10px + var(--sf-safe-bottom,0px));
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-rightdock .sf-target {
    width:min(232px,32vw); max-height:42vh; overflow:auto;
  }
  :root ${S} :is(#alerts,#sf-stage-banner) .sf-alert:not(.sf-alert--dock) { padding:5px 12px; letter-spacing:.04em; }
}
${S} #hud .sf-radar-wrap--chart .sf-radar:focus-visible { outline:2px solid var(--visor-ice); outline-offset:3px; }
${S} #hud .sf-radar-wrap--chart .sf-radar-objective-key {
  clip-path:inset(50%); height:1px; width:1px; position:absolute; overflow:hidden; margin:0;
}
${S} #hud .sf-radar-wrap--chart .sf-radar-objective-key[data-mode="legend"] { display:none; }
/* The instrument's foot: one hairline from the frame's left edge into two keys seated at its right
   edge, a clear 9px below the bezel, so nothing touches the frame. */
.sf-flight-chart__footer { display:flex; width:100%; justify-content:flex-end; align-items:center; gap:6px; margin-top:9px; }
.sf-flight-chart__footer[hidden], .sf-flight-chart[hidden], .sf-flight-chart__plate[hidden] { display:none !important; }
.sf-flight-chart__footer::before { content:""; height:1px; flex:1 1 12px; margin-right:4px; background:var(--dp-fin-border, rgb(214 232 240 / .18)); }
.sf-flight-chart__open, .sf-flight-chart__range {
  display:inline-flex; align-items:center; gap:6px; min-height:28px; padding:3px 10px 4px;
  border:1px solid var(--visor-flight-glass-rim); border-radius:5px;
  background:var(--visor-flight-glass);
  box-shadow:var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  color:var(--visor-copy); cursor:pointer; pointer-events:auto;
  font:560 var(--sf-hud-fs-label)/1.15 var(--visor-font); white-space:nowrap; text-transform:none; letter-spacing:.01em;
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
  transition:border-color 140ms ease, color 140ms ease;
}
.sf-flight-chart__open:hover, .sf-flight-chart__range:hover {
  border-color:var(--visor-ice); color:var(--visor-ice);
}
.sf-flight-chart__open:focus-visible, .sf-flight-chart__range:focus-visible { outline:2px solid var(--visor-ice); outline-offset:2px; border-radius:5px; }
.sf-flight-chart__open kbd {
  min-width:22px; text-align:center; box-sizing:border-box;
  padding:0 5px; border:1px solid rgb(230 239 240 / .62); border-radius:4px;
  background:var(--dp-fin-key-face, linear-gradient(180deg, rgb(255 255 255 / .17), rgb(255 255 255 / .05))), rgb(8 18 26 / .76);
  box-shadow:var(--dp-fin-key, inset 0 1px 0 rgb(255 255 255 / .3), inset 0 -1px 0 rgb(0 0 0 / .4), 0 2px 0 rgb(0 0 0 / .55));
  color:#f2f8fa;
  font:670 var(--sf-hud-fs-label)/1.26 var(--visor-font);
}
.sf-flight-chart__sep { display:none; }
.sf-flight-chart__range {
  color:#d8eef4;
}
.sf-flight-chart__range[aria-pressed="true"] {
  border-color:var(--visor-ice); color:var(--visor-ice);
  background:var(--visor-glass);
}

${S} #hud .sf-ft.sf-ft--world-receipt, ${S} .sf-woi[data-visor-anchor="1"] {
  --visor-edge:rgb(191 228 236 / .76);
  isolation:isolate; padding:7px 13px 8px; color:var(--visor-copy);
  font:560 var(--sf-hud-fs-lead)/1.22 var(--dp-face-read,sans-serif); letter-spacing:0; text-shadow:0 1px 2px #070d13;
}
${S} #hud .sf-ft--world-receipt:is(.sf-ft--credits,.sf-ft--rights) { --visor-edge:#dac28a; color:#ffe3a9; }
${S} :is(.sf-ft--world-receipt,.sf-woi[data-visor-anchor="1"])::before,
${S} :is(.sf-ft--world-receipt,.sf-woi[data-visor-anchor="1"])::after {
  content:""; position:absolute; pointer-events:none; clip-path:var(--visor-chip-cut);
}
${S} :is(.sf-ft--world-receipt,.sf-woi[data-visor-anchor="1"])::before {
  inset:0; z-index:-1; background:var(--visor-edge); clip-path:var(--visor-chip-rim);
}
${S} :is(.sf-ft--world-receipt,.sf-woi[data-visor-anchor="1"])::after {
  inset:0; z-index:-2; background:linear-gradient(140deg,rgb(12 29 41 / .84),rgb(10 23 34 / .66));
}
${S} #hud .sf-ft--world-receipt .sf-ft-mark {
  position:absolute; z-index:-3; display:block; visibility:var(--stem-visibility,hidden); height:1px;
  left:var(--stem-x,0); top:var(--stem-y,0); width:var(--stem-length,0);
  transform-origin:0 center; transform:rotate(var(--stem-angle,0rad)); background:var(--visor-edge);
}
${S} #hud .sf-ft--world-receipt .sf-ft-mark::after {
  content:""; position:absolute; right:-3px; top:50%; transform:translateY(-50%) rotate(45deg);
  width:6px; height:6px; border-radius:1px; border:1px solid #07121a; background:var(--visor-edge);
}
${S} #hud .sf-ft--world-receipt .sf-ft-mark svg { display:none; }
${S} .sf-woi[data-visor-anchor="1"] :is(.sf-woi__name,.sf-woi__meta,.sf-woi__hint) {
  font-family:var(--dp-face-read,sans-serif); letter-spacing:.01em; font-stretch:normal;
}
${S} .sf-woi[data-visor-anchor="1"] .sf-woi__name { font-size:var(--sf-hud-fs-lead); }
${S} .sf-woi[data-visor-anchor="1"] { max-width:280px !important; }
${S} .sf-woi[data-visor-anchor="1"] .sf-woi__meta { text-transform:none; }
${S} .sf-woi[data-visor-anchor="1"] .sf-woi__leader { color:var(--visor-edge); }
${S} .sf-woi[data-visor-anchor="1"][data-relation="hostile"] { --visor-edge:#ff977d; }
${S} #sf-floorpads .sf-fp:not(.sf-fp--far) {
  --visor-pad-edge:rgb(240 205 145 / .55);
  isolation:isolate; clip-path:var(--visor-chip-cut);
  color:#eed4a1; background:var(--visor-glass); border:0; border-radius:0; box-shadow:none;
  font:600 var(--sf-hud-fs-label)/1.22 var(--visor-font);
}
${S} #sf-floorpads .sf-fp:not(.sf-fp--far)::before {
  content:""; position:absolute; inset:0; z-index:-1; clip-path:var(--visor-chip-rim); background:var(--visor-pad-edge);
}
${S} #sf-floorpads .sf-fp.sf-fp--deny:not(.sf-fp--far) {
  --visor-pad-edge:var(--dp-danger-hot, #ff806b); color:var(--dp-danger-hot, #ff806b);
}
${S} #hud .sf-rightdock:has(.sf-radar-wrap--chart) .race-tape[data-compact="true"] {
  align-self:flex-end; margin:0 6px 4px 0;
}
${S} #hud .sf-rightdock:has(.sf-radar-wrap--chart) .race-tape-actions {
  border:0; border-radius:0; background:linear-gradient(90deg, transparent, rgb(12 27 39 / .85));
}
${S} #hud .sf-rightdock:has(.sf-radar-wrap--chart) .race-tape-actions button {
  border:0; border-radius:0; background:none; color:#c4d5dc;
}
${S} #hud .sf-rightdock:has(.sf-radar-wrap--chart) .race-tape-actions button:enabled:is(:hover,:focus-visible) {
  color:var(--visor-ice); background:rgb(172 213 230 / .1);
}

${S} #hud > .sf-leftcontext > .sf-mission-tracker:not(.sf-mt--delivery)::after {
  /* Clip only the paint. The details and Close button hang below the tracker. */
  content:""; position:absolute; inset:-1px; z-index:-1; background:radial-gradient(ellipse 80% 90% at 36% 50%,rgb(2 7 12 / .74), transparent);
  border:0;
  color:var(--visor-ice); pointer-events:none;
}
/* A mission is a raised glass readout on the shared finish. Comms and cargo keep their own rows. */
${S} #hud > .sf-leftcontext {
  border:0 !important; border-radius:0 !important; padding:0 !important; box-shadow:none !important;
  background:none !important; z-index:14; overflow:visible;
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker {
  isolation:isolate; overflow:visible; contain:layout style; border:1px solid transparent !important; border-radius:0 !important;
  background:none !important; box-shadow:none !important;
  padding-block:12px !important; padding-right:12px !important;
}
${S} #hud > .sf-leftcontext > :not(.sf-mission-tracker) { background:var(--visor-flight-fade) !important; }
${S} #hud > .sf-leftcontext > .sf-commtape {
  padding:5px 9px; row-gap:3px;
}
${S} { --sf-utility-chip-h:calc(46px * var(--sf-text-scale, 1)); --sf-utility-chip-pad:calc(14px * var(--sf-text-scale, 1)); }
${S} #hud .sf-commtape__news { padding-top:3px; min-width:0; max-width:min(360px, 34vw); overflow:hidden; }
/* The wire is a headline, not a watermark: a dark backing plate under the words so a bright
   station or sun behind the glass cannot swallow the grey type (contrast floor, STATION_STANDARD). */
${S} #hud .sf-commtape__news:not([hidden]) {
  padding:6px 10px;
  border:0; border-radius:0;
  background:linear-gradient(90deg,rgb(4 10 15 / .75),transparent) !important;
  box-shadow:none; box-sizing:border-box;
}
/* The ticker is one line. A headline wider than the card scrolls across once: an 8 % hold at each
   end and ~50 px/s between them (84 % of the shift over 84 % of the duration). At rest it shows the
   word-boundary truncated line (…), which is also the reduced-motion state; marketNews.js picks the
   words so the dots never land mid-word. */
${S} #hud .sf-news-ticker { display:block; overflow:hidden; color:#eaf6fa; background:none; padding:0; }
${S} #hud .sf-news-ticker__item {
  display:block; white-space:nowrap; overflow-wrap:normal; overflow:visible; text-overflow:clip;
  font-family:var(--visor-font); font-size:var(--sf-hud-fs-label); font-weight:450; line-height:1.4; color:var(--flight-dim) !important; text-shadow:0 1px 2px rgb(0 0 0 / .9);
}
${S} #hud .sf-news-ticker__item.is-scroll-once {
  width:max-content; will-change:transform;
  animation:sf-news-scroll-once var(--sf-news-scroll-dur, 8s) linear 0.35s 1 forwards;
}
@keyframes sf-news-scroll-once {
  0%, 8% { transform:translateX(0); }
  92%, 100% { transform:translateX(var(--sf-news-scroll-shift, 0px)); }
}
${S} #hud > .sf-leftcontext:has(.sf-mt--delivery) { width:min(clamp(306px, 22vw, 404px), 32vw); max-width:none; }
@media (min-width:761px) {
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud > .sf-leftcontext {
    transform:none; width:min(306px, 32vw); max-width:none;
    left:calc(clamp(24px,2.6vw,60px) + var(--sf-safe-inset-x, 0px));
    top:calc(3.6vh + var(--sf-safe-inset-top, 0px));
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud > .sf-leftcontext > .sf-mission-tracker {
    padding-left:clamp(48px,3.88vw,65px) !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mission-tracker .sf-mt-dial { left:8px; width:32px; height:32px; }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mission-tracker:not(.sf-mt--delivery) { padding-right:38px !important; }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mission-tracker :is(.sf-mt-obj,.sf-mt-time) { display:none !important; }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mission-tracker:not(.sf-mt--delivery) .sf-mt-compact { display:block; }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-compact-readings {
    margin-top:4px; color:var(--flight-dim); font:440 var(--flight-type)/1.4 var(--visor-font); white-space:normal; overflow:hidden; overflow-wrap:anywhere;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2;
    font-variant-numeric:tabular-nums; text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mission-tracker:not(.sf-mt--caption-only):is(:not(.sf-mt--delivery),.sf-mt--has-caption) .sf-mt-details-button {
    display:grid; place-items:center; position:absolute; top:10px; right:9px; width:25px; height:25px;
    border:1px solid transparent; color:#b9e6ec; background:none; cursor:pointer; font-size:0; border-radius:3px;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt--delivery.sf-mt--has-caption .sf-mt-details-button {
    inset:66px auto auto 9px;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details-button::after {
    content:""; width:6px; height:6px; border:solid currentColor; border-width:0 1.5px 1.5px 0;
    transform:translateY(-2px) rotate(45deg); transition:transform 140ms ease-out;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details-button[aria-expanded="true"]::after {
    transform:translateY(2px) rotate(225deg);
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details-button:is(:hover,:focus-visible) { border-color:var(--visor-rule); }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details:not([hidden]) {
    display:flex; flex-direction:column; position:absolute; pointer-events:auto; z-index:2; inset:calc(100% + 8px) 0 auto;
    padding:12px; max-height:40dvh; border:1px solid var(--visor-flight-glass-rim); border-top:2px solid var(--visor-ice); border-radius:2px;
    background:var(--sf-pop-glass);
    box-shadow:var(--dp-fin-plate); color:var(--visor-copy); font:400 var(--sf-hud-fs-body)/1.42 var(--visor-font);
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details-close {
    align-self:end; margin-bottom:6px; padding:4px 7px; color:var(--visor-copy); background:none;
    border:1px solid var(--visor-rule); cursor:pointer;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt-details-text { min-height:0; overflow:auto; white-space:pre-line; }
  :root:not([data-sf-mobile-flight="1"]) ${S} .sf-mt--caption-only .sf-mt-time {
    display:block !important; color:#c3dce3; font:400 var(--sf-hud-fs-label)/1.35 var(--visor-font);
  }
}
@media (min-width:1100px) and (min-height:580px) {
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud > .sf-leftcontext > .sf-commtape:not([hidden]) {
    display:contents; background:none !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-commtape__news:not([hidden]) {
    display:block; padding:5px 9px; margin-top:4px;
    background:linear-gradient(90deg,rgb(7 18 27 / .88),rgb(7 18 27 / .55) 78%,transparent);
    border-top:1px solid rgb(211 232 225 / .2);
  }
  /* HUD-2 Item 4: ONE right-aligned flex row for all calm top-right utility chips
     (Field Build, Overhead, COMMS, HAIL, RADIO) with one chip height, border, font and gap,
     aligned cleanly to the safe edge (matching .sf-rightdock right edge). */
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row {
    position:fixed; z-index:15;
    top:calc(24px + var(--sf-safe-inset-top, 0px));
    right:calc(clamp(24px,2.6vw,60px) + var(--sf-safe-inset-x, 0px));
    display:flex; align-items:center; justify-content:flex-end; flex-wrap:nowrap; gap:6px;
    pointer-events:none;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row:empty { display:none; }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row > * {
    position:static !important; inset:auto !important; margin:0 !important;
    transform:none !important; flex:0 0 auto;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-band-hud,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row #sf-contact-hail,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .race-tape[data-compact="true"] {
    position:relative !important; display:inline-flex; align-items:center;
    width:auto !important; min-width:0 !important; padding:0 !important; border:0 !important;
    background:none !important; box-shadow:none !important; pointer-events:auto;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .race-tape[data-compact="true"] .race-tape-actions {
    display:inline-flex; align-items:center; gap:0; margin:0; padding:0;
    border:0 !important; background:none !important; box-shadow:none !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .fb-pill-btn,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .race-tape[data-compact="true"] .race-tape-actions button,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-comm-backlog-btn,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-contact-hail__button,
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-band-hud__button {
    display:inline-flex !important; align-items:center; justify-content:center; gap:6px;
    height:var(--sf-utility-chip-h); min-height:var(--sf-utility-chip-h); max-height:var(--sf-utility-chip-h);
    padding:0 var(--sf-utility-chip-pad) !important; box-sizing:border-box;
    border:1px solid transparent !important; border-bottom-color:var(--visor-flight-glass-rim) !important; border-radius:0 !important;
    background:linear-gradient(0deg,rgb(5 12 17 / .8),transparent) !important;
    color:var(--visor-copy) !important;
    font:520 var(--flight-legend)/1 var(--visor-font) !important; font-variation-settings:normal !important;
    letter-spacing:.03em !important; text-transform:none !important; white-space:nowrap;
    box-shadow:none !important; text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
    cursor:pointer; pointer-events:auto;
  }
  /* The chip style above is !important; a chip its owner hid (the race tape's Recover / Restart /
     Leave run / Select pod / Close outside a race) must stay hidden, not print in the calm row. */
  /* (Specificity must beat the compact race-tape chip rule: .race-tape[data-compact] ... button.) */
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .race-tape[data-compact="true"] .race-tape-actions button:is([hidden], .race-tape-options-close),
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row :is(
    .fb-pill-btn, .sf-comm-backlog-btn, .sf-contact-hail__button, .sf-band-hud__button
  )[hidden] { display:none !important; }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row :is(
    .fb-pill-btn, .race-tape[data-compact="true"] .race-tape-actions button,
    .sf-comm-backlog-btn, .sf-contact-hail__button, .sf-band-hud__button
  ):enabled:is(:hover,:focus-visible) {
    border-color:var(--visor-ice) !important; color:#ffffff !important;
    background:linear-gradient(153deg, rgb(18 42 58 / .95), rgb(10 26 37 / .92)) !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-contact-hail__button[disabled] {
    opacity:.42; border-color:rgb(165 209 224 / .24) !important;
  }
  /* The HAIL key keeps the row's 30 px key height; its pointer target is 44 px tall (the ::after reaches
     7 px above and below the key, over empty row), so it reads like its neighbours and is still easy to
     hit. The amber lamp is for a live offer only (Z-HAIL-CHIP-LOOK-1, lead design call). */
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-contact-hail__button {
    position:relative; height:var(--sf-utility-chip-h) !important; min-height:var(--sf-utility-chip-h) !important; max-height:var(--sf-utility-chip-h) !important;
    width:5.8em; padding:0 var(--sf-utility-chip-pad) !important; gap:8px;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-contact-hail__button::after {
    content:""; position:absolute; inset:-7px -2px;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-contact-hail--offer .sf-contact-hail__button {
    border-bottom-color:rgb(242 185 80 / .78) !important;
    color:#ffd98c !important;
    text-shadow:0 0 10px rgb(242 185 80 / .3), var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)) !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-band-hud__button[data-off="true"] {
    color:#b5ccd4 !important;
  }
  /* the band key's state lamp (a 5px dot 9px in) needs its own room: the chip's even padding set it on the R of Radio */
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row .sf-band-hud__button {
    padding-left:calc(var(--sf-utility-chip-pad) + 11px) !important;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row :is(.fb-pill-key, .race-tape-view-key) {
    display:inline-flex; align-items:center; justify-content:center; min-width:22px; box-sizing:border-box;
    padding:0 5px; border:1px solid rgb(230 239 240 / .62); border-radius:4px;
    background:var(--dp-fin-key-face), rgb(8 18 26 / .76);
    box-shadow:var(--dp-fin-key); color:#f2f8fa;
    font:670 var(--sf-hud-fs-label)/1.26 var(--visor-font); letter-spacing:0;
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-visor-utility-row #sf-contact-hail .sf-contact-hail__panel {
    position:absolute; top:calc(100% + 6px); right:0; left:auto;
  }
  /* Fallback if any chip mounts outside the row before adoption */
  :root:not([data-sf-mobile-flight="1"]) ${S} #hud .sf-commtape__slots:empty { display:none; }
}
@media (max-width:1099px), (max-height:579px) {
  ${S} #hud .sf-visor-utility-row { display:none; }
}
${S} #hud .sf-commtape .sf-commtape__band { display:none; }
${S} #hud .sf-commtape .sf-comm-backlog-btn,
${S} #hud .sf-commtape .sf-contact-hail__button {
  display:inline-flex; align-items:center; justify-content:center;
  min-height:30px; padding:4px 10px; box-sizing:border-box; line-height:1.2;
  box-shadow:none !important; border-radius:2px !important; background:var(--visor-glass) !important;
  color:#d9ebf0; border:1px solid rgb(188 222 234 / .48) !important;
}
${S} #hud .sf-commtape .sf-contact-hail__button[disabled] { opacity:.42; border-color:rgb(165 209 224 / .24) !important; }
/* Same contract as the utility row's key on the small-window comms tape: a 30 px key, a 44 px target. */
${S} #hud .sf-commtape .sf-contact-hail__button {
  position:relative; min-height:30px; padding:4px 12px;
}
${S} #hud .sf-commtape .sf-contact-hail__button::after { content:""; position:absolute; inset:-7px -2px; }
${S} #hud .sf-commtape .sf-contact-hail--offer .sf-contact-hail__button {
  border-color:rgb(242 185 80 / .78) !important; color:#ffd98c !important;
  text-shadow:0 0 10px rgb(242 185 80 / .3), var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
/* Swarm round card: visor glass finish matched to the Adventure objective plate. */
${S} #hud > .sf-leftcontext > .sf-crun {
  padding:10px 13px 11px !important;
  background:linear-gradient(90deg, var(--visor-ice) 31px, rgb(146 209 225 / .36) 31px, transparent) top left / 100% 1px no-repeat,
    linear-gradient(90deg, rgb(146 209 225 / .58), transparent) bottom left / 100% 1px no-repeat,
    linear-gradient(90deg, rgb(7 18 27 / .93) 18%, rgb(7 18 27 / .78) 78%, rgb(7 18 27 / .16)) !important;
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker.sf-mt--delivery {
  padding:11px 12px 12px clamp(49px,3.88vw,65px) !important;
  background:linear-gradient(#93aab0aa,#93aab031) clamp(38px,3.1vw,51px) 15px / 1px 48px no-repeat,
    linear-gradient(90deg,#a5e6ed 0 53px,rgb(169 210 222 / .53) 53px,transparent) bottom left / 100% 1px no-repeat,
    linear-gradient(90deg,rgb(8 25 36 / .9) 35%,rgb(8 25 36 / .72) 80%,rgb(8 25 36 / .12)) !important;
}
${S} #hud .sf-mt--delivery :is(.sf-mt-dial,.sf-mt-title,.sf-mt-obj,.sf-mt-compact) { display:none !important; }
${S} #hud > .sf-leftcontext > .sf-mission-tracker.sf-mt--delivery::before {
  display:block; content:""; position:absolute; width:35px; height:39px; left:5px; top:17px;
  background:#ffd060; transform:none; box-shadow:none; mask:url("${CARGO_MARK}") center / contain no-repeat;
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker.sf-mt--delivery::after {
  content:""; position:absolute; inset:0 0 auto; height:4px;
  background:linear-gradient(90deg,transparent 5px,#a3eef4 5px 54px,transparent 54px 56px,#a3eef4 56px 81px,transparent 81px) top left / 100% 4px no-repeat,
    linear-gradient(90deg,#adc9d2,transparent 98%) center left / 100% 1px no-repeat;
  clip-path:polygon(2px 0,100% 0,100% 100%,0 100%);
}
.sf-mt-delivery { display:grid; gap:3px; color:var(--visor-copy); font:460 clamp(var(--sf-hud-fs-label),1.09vw,18px)/1.17 var(--visor-font); }
.sf-mt-delivery[hidden] { display:none; }
.sf-mt-delivery b { font:670 clamp(var(--sf-hud-fs-body),1.44vw,24px)/1.12 var(--visor-font); }
.sf-mt-delivery b + span { display:flex; align-items:center; gap:9px; }
.sf-mt-delivery b + span::before { content:""; display:block; flex:none; width:14px; height:17px; background:#ffcb63; mask:url("${PLACE_MARK}") center / contain no-repeat; }
.sf-mt-delivery__step { display:flex; align-items:center; gap:11px; margin:3px 0 0 -24px; padding-top:7px; border-top:1px solid rgb(169 210 222 / .32); }
.sf-mt-delivery__step::before { content:""; width:20px; height:17px; flex:none; border:1px solid var(--visor-rule); border-radius:3px; }
${S} #hud > .sf-leftcontext > .sf-mission-tracker .sf-mt-title {
  color:var(--flight-gold); font:520 var(--flight-legend)/1.25 var(--visor-font);
  border:0; margin-bottom:5px; letter-spacing:.14em; text-transform:uppercase; text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker :is(.sf-mt-obj,.sf-mt-compact-action) {
  color:var(--visor-copy) !important; font-family:var(--visor-font); font-size:max(var(--sf-hud-fs-lead),clamp(17px,1.19vw,23px)) !important; font-weight:510 !important; text-wrap:pretty;
  line-height:1.33 !important; letter-spacing:0 !important; word-spacing:normal !important;
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
${S} #hud .sf-mt-compact-action .sf-mt-key {
  min-width:22px; padding:0 5px; border:1px solid rgb(230 239 240 / .62); border-radius:4px;
  background:var(--dp-fin-key-face), rgb(8 18 26 / .76); box-shadow:var(--dp-fin-key);
  color:#f2f8fa; font:670 var(--sf-hud-fs-label)/1.26 var(--visor-font);
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker .sf-mt-dial__ring { fill:rgb(4 10 16 / .68); stroke:rgb(214 232 240 / .30); }

${S} #hud .sf-objarrow--edge .sf-objarrow__goal { display:flex; align-items:flex-start; width:max-content; box-sizing:border-box; white-space:normal; }
/* W-2: the goal name wraps to at most two lines; the distance/ETA column never moves. */
${S} #hud .sf-objarrow__goal > :first-child { min-width:0; white-space:normal; overflow-wrap:anywhere; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; }
${S} #hud .sf-objarrow__goal > :last-child { flex:none; white-space:pre; }

/* The deck owns choice routing, focus and expiry. The visor finish does not intercept any of them. */
@media (min-width:1100px) and (min-height:580px) {
  /* A decision takes the space above the chart immediately, including the exit animation.
     Keep the live target mounted so its current readings return with the column. */
  :root:not([data-sf-mobile-flight="1"]) ${S}[data-sf-prompt-open="1"] #hud .sf-rightdock > :is(.sf-target, #sf-sector-law, .sf-overview) {
    display:none !important;
  }
  ${S} #sf-prompt-deck {
    --visor-prompt-top:calc(31px + var(--sf-utility-chip-h, 46px) + var(--sf-safe-inset-top, 0px));
    /* Reserve the chart, its button row and the gaps on either side of the plate. */
    --visor-prompt-room:min(51vh, 480px, calc(100dvh - var(--visor-prompt-top) - var(--visor-chart-height)
      - var(--visor-chart-bottom) - var(--sf-utility-chip-h, 46px) - 18px));
    right:calc(20px + var(--sf-safe-inset-x, 0px)); top:var(--visor-prompt-top);
    width:clamp(334px, 24.4vw, 405px); max-height:var(--visor-prompt-room);
  }
  ${S} #sf-prompt-deck .sf-prompt[data-deck-id^="encounter:"] {
    display:flex; flex-direction:column; max-height:calc(var(--visor-prompt-room) - 4px);
  }
  ${S} #sf-prompt-deck [data-deck-id^="encounter:"] :is(.sf-prompt__head,.sf-prompt__headline,.sf-prompt__choices) {
    flex:none;
  }
  ${S} #sf-prompt-deck [data-deck-id^="encounter:"] .sf-prompt__detail {
    flex:0 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
    scrollbar-width:thin; scrollbar-color:var(--visor-ice) transparent;
  }
  /* Give the yard room for the whole decision above the chart. Only the description
     scrolls on shorter displays, leaving all four controls together. */
  ${S} #sf-prompt-deck:has(.sf-prompt[data-deck-id="shipbreaking-yard:decision"]) {
    width:clamp(424px, 33vw, 510px); max-height:calc(100vh - 340px);
  }
  ${S} #sf-prompt-deck .sf-prompt[data-deck-id="shipbreaking-yard:decision"] {
    display:flex; flex-direction:column; max-height:calc(100vh - 344px);
  }
  ${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__detail {
    /* Scroll longer offers by whole lines. A flex remainder used to cut
       the descenders off the line just above the first reply. */
    flex:none; max-height:4lh; overflow-y:auto; overscroll-behavior:contain;
    scrollbar-width:thin; scrollbar-color:var(--visor-ice) transparent;
  }
  ${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__choices { margin-top:8px; }
  /* Morrowlight: keep the card left of the right dock (target card + minimap) like the base
     deck, and scroll only its long description when tall so every verb stays on screen. */
  /* A resting chip leaves the dock's column to the target panel. */
  ${S} #sf-prompt-deck:is(:has(.sf-prompt[data-deck-id="salvage-tender:decision"]), .sf-prompt-deck--resting) {
    right:calc(100vw - var(--sf-rightdock-left, calc(100vw - 330px)) + 14px);
  }
  ${S} #sf-prompt-deck .sf-prompt[data-deck-id="salvage-tender:decision"] {
    display:flex; flex-direction:column; max-height:calc(min(51vh, 480px) - 4px);
  }
  ${S} #sf-prompt-deck [data-deck-id="salvage-tender:decision"] :is(.sf-prompt__head,.sf-prompt__headline,.sf-prompt__choices) { flex:none; }
  ${S} #sf-prompt-deck [data-deck-id="salvage-tender:decision"] .sf-prompt__detail {
    flex:0 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
    scrollbar-width:thin; scrollbar-color:var(--visor-ice) transparent;
  }
  /* In Swarm the purse starts at 34px and keeps two rows even at reveal. */
  ${S}:is(.sf-swarm-hud,.sf-swarm-flight) #sf-prompt-deck {
    top:calc(102px * var(--sf-hud-size, 1) + var(--sf-safe-inset-top, 0px));
  }
  ${S} .fb-pill-btn:not(#sf-visor-utility-row .fb-pill-btn) {
    position:fixed; left:auto; right:calc(294px + var(--sf-safe-inset-x,0px));
    top:calc(24px + var(--sf-safe-inset-top,0px)); z-index:15;
    display:inline-flex; align-items:center; gap:6px; height:30px; min-height:30px; padding:0 10px; box-sizing:border-box;
    border:1px solid rgb(188 222 234 / .48); border-radius:2px; background:var(--visor-glass); color:var(--visor-copy);
    font:560 var(--sf-hud-fs-label)/1 var(--visor-font); letter-spacing:.03em; text-transform:none;
    box-shadow:none; cursor:pointer; pointer-events:auto; white-space:nowrap;
  }
  ${S} .fb-pill-btn .fb-pill-key {
    padding:2px 5px; border:1px solid rgb(211 232 235 / .56); border-radius:3px;
    background:rgb(16 34 46 / .86); color:var(--visor-ice); font:700 var(--sf-hud-fs-label)/1 var(--visor-font);
  }
  ${S} .fb-pill-btn:is(:hover,:focus-visible) { border-color:var(--visor-ice); color:#ffffff; }
}
/* The prompt deck owns its finish. Only sender-specific wrapping and layout live here. */
/* The yard sends a sentence (or remapped controls) as its flag. Give it its own line
   so the sender can't collapse into a one-letter column above the actual ticket. */
${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__head { flex-wrap:wrap; row-gap:4px; }
${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__flag { flex-basis:100%; min-width:0; overflow-wrap:anywhere; }
${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__sender { flex:1 1 60%; }
/* Morrowlight's sender wraps at word boundaries on its own row; its status flag sits beneath
   instead of squeezing the sender into one-word lines or splitting the name mid-word. */
${S} #sf-prompt-deck [data-deck-id="salvage-tender:decision"] .sf-prompt__head { flex-wrap:wrap; row-gap:4px; }
${S} #sf-prompt-deck [data-deck-id="salvage-tender:decision"] .sf-prompt__sender {
  flex:1 1 calc(100% - 36px); white-space:normal; overflow-wrap:normal; word-break:normal;
}
${S} #sf-prompt-deck [data-deck-id="salvage-tender:decision"] .sf-prompt__flag {
  flex:0 0 100%; min-width:0; text-align:right;
}
${S} #sf-prompt-deck [data-deck-id="black-flag:opportunity"] .sf-prompt__head::before {
  background:var(--visor-ice); width:36px; height:26px;
  mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='24' viewBox='0 0 30 24'%3E%3Cpath d='M6 3Q-1 12 6 21M10 7Q6 12 10 17M20 7Q24 12 20 17M24 3Q31 12 24 21' fill='none' stroke='black' stroke-width='1.7' stroke-linecap='round'/%3E%3Ccircle cx='15' cy='12' r='2.7'/%3E%3C/svg%3E") center / contain no-repeat;
}
@media (min-width:1100px) and (max-height:760px) {
  ${S} #sf-prompt-deck [data-deck-id="shipbreaking-yard:decision"] .sf-prompt__choice {
    min-height:36px; padding-block:3px;
  }
}
${S} #hud .sf-field-pill {
  background:var(--visor-flight-glass); border-radius:0;
  clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%);
  font-family:var(--dp-face-read,sans-serif); font-variation-settings:normal; letter-spacing:.055em;
}
${S} #hud .sf-tell { max-width:min(58vw, 21.5em); border:0; border-radius:0;
  font:460 var(--flight-type)/1.32 var(--visor-font); padding:7px 24px;
  background:radial-gradient(ellipse 54% 82% at center,rgb(3 8 12 / .96) 52%,transparent);
  box-shadow:none; text-shadow:0 1px 3px #000;
}
${S} #hud .sf-tell__hint { color:var(--flight-paper); }
${S} #hud .sf-tell :is(.sf-tell__icon, .sf-tell__hint) { font-size:var(--flight-type); }
${S} :is(#alerts,#sf-stage-banner) .sf-alert:not(.sf-alert--dock) {
  --alert-accent:var(--visor-ice);
  position:relative; overflow:hidden;
  border:0 !important; border-radius:0 !important; padding:9px 30px;
  background:linear-gradient(90deg, transparent,rgb(6 10 13 / .86) 22% 78%,transparent) !important;
  box-shadow:none !important; color:var(--flight-paper);
  font:560 var(--flight-type)/1.3 var(--visor-font); letter-spacing:.1em;
  text-shadow:0 1px 4px #000;
  animation:sf-visor-alert-in 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
${S} :is(#alerts,#sf-stage-banner) .sf-alert[data-enter="a"]:not(.sf-alert--dock) {
  animation:sf-visor-alert-in-a 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
${S} :is(#alerts,#sf-stage-banner) .sf-alert[data-enter="b"]:not(.sf-alert--dock) {
  animation:sf-visor-alert-in-b 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
${S} :is(#alerts,#sf-stage-banner) .sf-alert:not(.sf-alert--dock)::before {
  content:""; position:absolute; inset:auto 0 0; height:2px; pointer-events:none;
  background:linear-gradient(90deg,transparent,var(--alert-accent),transparent); transform-origin:center top;
  animation:sf-visor-alert-bar 220ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 40ms 1 both;
}
/* A countdown draws its own draining edge; the ornamental one under it would read as time left. */
${S} :is(#alerts,#sf-stage-banner) .sf-alert:has(> .sf-alert__bar)::before { display:none; }
${S} :is(#alerts,#sf-stage-banner) .sf-alert[data-enter="a"]:not(.sf-alert--dock)::before {
  animation:sf-visor-alert-bar-a 220ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 40ms 1 both;
}
${S} :is(#alerts,#sf-stage-banner) .sf-alert[data-enter="b"]:not(.sf-alert--dock)::before {
  animation:sf-visor-alert-bar-b 220ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 40ms 1 both;
}
${S} :is(#alerts,#sf-stage-banner) .sf-alert.sf-alert--warn:not(.sf-alert--dock) { --alert-accent:#f2b950; }
${S} :is(#alerts,#sf-stage-banner) .sf-alert.sf-alert--danger:not(.sf-alert--dock) { --alert-accent:#ff624a; }
/* One annunciator column on desktop flight. Every warning in the top-centre stack (a standing
   lamp, the danger or warning voice) is one size of word on one width of chip, so TAKING FIRE over
   WANTED over MISSILE LOCK reads as a single stack of lamps with aligned edges, not a 14 px line over
   two 20 px plates of different widths. An info voice (a sentence) keeps the caption size; the dock
   key keeps its own shape. */
@media (min-width:761px) {
  :root:not([data-sf-mobile-flight="1"]) ${S} :is(#alerts,#sf-stage-banner) .sf-alert:is(.sf-alert--lamp,.sf-alert--danger,.sf-alert--warn):not(.sf-alert--dock) {
    box-sizing:border-box; min-width:calc(208px * var(--dp-s, 1)); justify-content:center;
    font-size:var(--dp-fs-body); font-weight:600; letter-spacing:.06em; line-height:1.25;
    padding-block:calc(7px * var(--dp-s, 1));
  }
}
@keyframes sf-visor-alert-in { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:none; } }
@keyframes sf-visor-alert-in-a { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:none; } }
@keyframes sf-visor-alert-in-b { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:none; } }
@keyframes sf-visor-alert-bar { from { transform:scaleY(0); } to { transform:scaleY(1); } }
@keyframes sf-visor-alert-bar-a { from { transform:scaleY(0); } to { transform:scaleY(1); } }
@keyframes sf-visor-alert-bar-b { from { transform:scaleY(0); } to { transform:scaleY(1); } }
${S} #hud > .sf-leftcontext > .sf-mission-tracker [data-swap="a"] {
  animation:sf-visor-swap-a 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
${S} #hud > .sf-leftcontext > .sf-mission-tracker [data-swap="b"] {
  animation:sf-visor-swap-b 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
@keyframes sf-visor-swap-a { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:none; } }
@keyframes sf-visor-swap-b { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:none; } }
${S} .sf-alert.sf-alert--dock {
  --dock-cut:var(--visor-chip-cut);
  display:inline-flex; justify-content:center; align-items:center; isolation:isolate;
  min-width:116px; min-height:34px; padding:0;
  color:#fff1cf; border:0 !important; border-radius:0 !important; background:none !important; box-shadow:none !important;
}
${S} .sf-alert--dock .sf-alert__text {
  position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap;
}
${S} .sf-alert.sf-alert--dock::before, ${S} .sf-alert.sf-alert--dock::after, ${S} .sf-alert--dock .dp-annunc__lens { display:none !important; }
${S} .sf-alert--dock .sf-alert__dock-chip::before,
${S} .sf-alert--dock .sf-alert__dock-chip::after {
  content:""; position:absolute; display:block; pointer-events:none; clip-path:var(--dock-cut); border:0; box-shadow:none;
  filter:none; opacity:1; border-radius:0;
}
${S} .sf-alert--dock .sf-alert__dock-chip::before { inset:auto 0 0; height:1px; background:linear-gradient(90deg,transparent,var(--dp-lamp),transparent); z-index:-1; }
${S} .sf-alert--dock .sf-alert__dock-chip::after { inset:0; background:linear-gradient(90deg,transparent,#080f17e8 18% 80%,transparent); z-index:-2; }
.sf-visor-dock-guide { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:2; }
.sf-visor-dock-guide__leader { fill:none; stroke:#f5e8c9; stroke-width:1.5; }
.sf-visor-dock-guide__course { fill:none; stroke:#ecf07e; stroke-opacity:.91; stroke-width:2; stroke-dasharray:8 6; }
.sf-visor-dock-guide__ticks { fill:none; stroke:#ecf07e; stroke-opacity:.87; stroke-width:1.65; stroke-linecap:round; }
.sf-visor-dock-guide__pin { fill:#19262e; stroke:#fff2d5; stroke-width:1.35; }
.sf-alert__dock-chip { display:none; }
${S} .sf-alert--dock .sf-alert__dock-chip {
  position:relative; isolation:isolate; min-width:116px; padding:6px 18px; justify-content:center;
  display:flex !important; gap:10px; align-items:center; font:600 clamp(var(--sf-hud-fs-label),1.15vw,18px)/1.1 var(--visor-font);
  letter-spacing:.01em; color:#fff2d2; white-space:nowrap;
}
${S} .sf-alert__dock-chip kbd {
  display:inline-grid; place-items:center; min-width:26px; min-height:22px; padding:2px 6px;
  background:#f3f7f9; color:#071019; border-radius:3px;
  font:700 clamp(var(--sf-hud-fs-label),1.02vw,16px)/1 var(--visor-font); text-shadow:none; text-align:center;
}
${S} .sf-alert__dock-chip kbd:empty { display:none; }
${S} #hud #sf-ml2 .ml2-preview:not(.ml2-preview-verdict), ${S} #hud .sf-first-use-hint {
  border-color:var(--visor-rule); border-radius:0; background:var(--visor-glass); color:var(--visor-copy);
  box-shadow:none; font-family:var(--dp-face-read, sans-serif);
}
@media (min-width:840px) {
  ${S} #hud #sf-ml2 .ml2-preview.ml2-visor-latch {
    isolation:isolate; display:inline-flex; align-items:center; justify-content:center; gap:10px;
    min-width:108px; min-height:34px; padding:5px 14px; text-align:center; letter-spacing:.01em; animation:none;
    color:var(--visor-copy); background:none; border:0; font:600 clamp(var(--sf-hud-fs-label),1.15vw,18px)/1.1 var(--visor-font);
  }
  ${S} #hud #sf-ml2 .ml2-visor-latch::before, ${S} #hud #sf-ml2 .ml2-visor-latch::after {
    content:""; position:absolute; pointer-events:none; clip-path:var(--visor-chip-cut);
  }
  ${S} #hud #sf-ml2 .ml2-visor-latch::before { inset:0; z-index:-1; background:rgb(204 228 236 / .82); clip-path:var(--visor-chip-rim); }
  ${S} #hud #sf-ml2 .ml2-visor-latch::after { inset:0; z-index:-2; background:linear-gradient(145deg,rgb(17 29 35 / .93),rgb(10 21 28 / .85)); }
  ${S} #hud #sf-ml2 .ml2-visor-latch kbd {
    display:inline-grid; place-items:center; min-width:24px; min-height:22px; box-sizing:border-box;
    background:var(--dp-fin-key-face, linear-gradient(180deg, rgb(255 255 255 / .17), rgb(255 255 255 / .05))), rgb(10 22 31 / .86);
    border:1px solid rgb(210 235 242 / .64); box-shadow:var(--dp-fin-key, inset 0 1px 0 rgb(255 255 255 / .3), inset 0 -1px 0 rgb(0 0 0 / .4), 0 2px 0 rgb(0 0 0 / .55));
    color:#eef8fb; border-radius:4px; padding:0 5px; margin-right:0;
    font:670 clamp(var(--sf-hud-fs-label),1vw,15px)/1.2 var(--visor-font); text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); text-align:center;
  }
  ${S} #hud #sf-ml2 .ml2-visor-latch .ml2-visor-verb { display:inline-block; text-transform:lowercase; }
  ${S} #hud #sf-ml2 .ml2-visor-latch .ml2-visor-verb::first-letter { text-transform:uppercase; }
  ${S} #hud #sf-ml2 .ml2-visor-separator {
    position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%);
  }
  :root:not([data-sf-mobile-flight="1"]) ${S} #sf-ml2 .ml2-preview-link:not(.ml2-snare-preview,.ml2-bridle-preview) .ml2-preview-line {
    stroke:#c1e1ed; stroke-width:1.15; stroke-dasharray:none;
  }
  ${S} #sf-ml2 .ml2-preview-mark.ml2-visor-latch-pin i {
    /* Ends on the target in a small filled diamond rather than a ring (no rings around anything). */
    inset:calc(50% - 5px); border:1.5px solid #061018; border-radius:1px; transform:rotate(45deg);
    background:#eaf6fa;
    box-shadow:0 0 0 1px rgb(234 246 250 / .55), 0 1px 4px rgb(0 0 0 / .65);
  }
}
@media (min-width:1400px) and (min-height:680px) {
  ${S} #hud #sf-ml2 .ml2-preview.ml2-visor-latch { min-width:118px; min-height:36px; }
}
${S} #hud .sf-band-hud__button {
  border-radius:0 !important; border-color:var(--visor-rule) !important; background:var(--visor-glass) !important; box-shadow:none !important;
}
${S} #hud .sf-band-hud__button {
  min-height:30px; padding:4px 10px 4px 12px; box-sizing:border-box;
  border:1px solid var(--visor-rule) !important; color:var(--visor-copy);
  font:540 var(--sf-hud-fs-label)/1.2 var(--visor-font); white-space:nowrap;
}
@media (min-width:1100px) and (min-height:580px) {
  ${S} .sf-comm-backlog {
    left:auto; right:calc(20px + var(--sf-safe-inset-x,0px)); top:calc(40px + var(--sf-utility-chip-h, 46px));
    transform:none; width:clamp(340px,26vw,430px); max-height:49dvh;
  }
}
${S} .sf-comm-backlog__head { margin:0 16px; padding:12px 5px 8px; border-color:rgb(172 213 230 / .26); }
${S} .sf-comm-backlog__list {
  margin:0 4px 9px; scrollbar-color:#4e7283 transparent;
  mask-image:linear-gradient(#000 calc(100% - 12px),transparent);
}
${S} .sf-comm-backlog__title { color:var(--visor-ice); font:500 var(--sf-hud-fs-title)/1.15 var(--visor-font); }
${S} .sf-comm-backlog__close { border-radius:2px; color:var(--visor-copy); background:transparent; min-height:32px; }
${S} .sf-comm-backlog__sender { color:var(--visor-copy); font:600 var(--sf-hud-fs-body)/1.3 var(--visor-font); }
${S} .sf-comm-backlog__preview {
  display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
  color:#bed1d9; font:400 var(--sf-hud-fs-label)/1.35 var(--visor-font);
}
${S} .sf-comm-backlog__row[open] .sf-comm-backlog__preview { display:none; }
${S} .sf-comm-backlog__text { font:400 var(--sf-hud-fs-body)/1.4 var(--visor-font); }
${S} .fb-pill-btn { border-radius:0; border-color:var(--visor-rule); background:var(--visor-glass); box-shadow:none; }
${S} #hud .sf-cargo-panel { border-radius:0; border-color:var(--visor-rule); }
${S} #sf-why-tip[data-visor-tip] { max-width:min(250px,calc(100vw - 24px)); line-height:1.34; }
${S} #hud[data-hud="orrery"] > .sf-vtape { display:none !important; }
${S}[data-sf-rig-active="1"][data-sf-rig-active][data-sf-rig-active] .sf-field-pill.field-cone-projecting {
  display:none !important;
}

html.sf-reduce-motion ${S} #hud .sf-radar-wrap--chart :is(.sf-radar,.sf-flight-chart__plate,.sf-flight-chart,.sf-flight-chart__footer) { animation:none !important; transition:none !important; }
html.sf-reduce-motion ${S} #hud .sf-news-ticker__item.is-scroll-once { animation:none !important; transform:none; width:auto; }
html.sf-reduce-motion ${S} :is(#alerts,#sf-stage-banner) .sf-alert,
html.sf-reduce-motion ${S} :is(#alerts,#sf-stage-banner) .sf-alert::before,
html.sf-reduce-motion ${S} #hud > .sf-leftcontext > .sf-mission-tracker [data-swap] { animation:none !important; }

/* Flight receipts use the instrument glass with a state-colored edge and expiry rail. */
${S} #hud .sf-toast, ${S} #sf-stage-feed .sf-toast {
  --sf-toast-accent:var(--visor-ice);
  background:linear-gradient(90deg,transparent,rgb(3 9 15 / .88) 14% 86%,transparent) !important;
  border:0 !important; border-radius:0 !important; clip-path:none !important;
  padding:6px 26px !important; gap:7px !important; min-height:32px;
  font:520 var(--sf-hud-fs-label,14px)/1.35 var(--visor-font); box-shadow:none !important;
  color:var(--visor-copy) !important; text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)) !important;
}
${S} #hud .sf-toast--warn, ${S} #sf-stage-feed .sf-toast--warn,
${S} #hud .sf-toast--credits, ${S} #sf-stage-feed .sf-toast--credits,
${S} #hud .sf-toast--rep, ${S} #sf-stage-feed .sf-toast--rep { --sf-toast-accent:#f2b950; }
${S} #hud .sf-toast--error, ${S} #sf-stage-feed .sf-toast--error,
${S} #hud .sf-toast--danger, ${S} #sf-stage-feed .sf-toast--danger { --sf-toast-accent:#ff624a; }
${S} #hud .sf-toast--success, ${S} #sf-stage-feed .sf-toast--success,
${S} #hud .sf-toast--good, ${S} #sf-stage-feed .sf-toast--good { --sf-toast-accent:#72dc96; }
${S} #hud .sf-toast__icon, ${S} #sf-stage-feed .sf-toast__icon {
  width:24px; height:24px; display:inline-grid; place-items:center; background:none; border:0;
  color:var(--sf-toast-accent) !important;
}
${S} #hud .sf-toast__decay, ${S} #sf-stage-feed .sf-toast__decay {
  bottom:2px; height:1px; opacity:.65;
  background:linear-gradient(90deg,transparent,var(--sf-toast-accent),transparent);
}
${S} #hud .sf-toast:focus-visible, ${S} #sf-stage-feed .sf-toast:focus-visible { outline:2px solid var(--visor-ice); outline-offset:2px; }
/* The speaker card is the printed slip's (ui.css, on menuSlip.js's tokens): the slip owns its field. */
${S} .sf-comm-backlog { overflow:hidden; background:var(--sf-pop-glass) !important; border:1px solid var(--visor-flight-glass-rim) !important; border-top:2px solid var(--dp-lamp) !important; border-radius:2px !important; box-shadow:var(--visor-glass-lift) !important; color:var(--visor-copy); }
${S} .sf-comm-backlog :is(button,summary):focus-visible { outline:2px solid #f2b950; outline-offset:2px; }
${S} .sf-comm-backlog__close:hover { border-color:#f2b950; background:rgb(214 236 246 / .08); }
${S} #sf-why-tip[data-visor-tip]::first-line { font-weight:700; color:#ffffff; }
/* A keyboard stop on a flight instrument (the power rail keys, the chart and range keys under the
   minimap) holds 3:1 over the brightest world: the bone ring rides on a dark collar, so Tab reads on
   the lit Foundry floor as well as on space. */
${S} #hud :is(.orr-cluster__key, .orr-visor__more, .sf-flight-chart__open, .sf-flight-chart__range):focus-visible {
  outline:2px solid var(--dp-ink, #e8e2d4) !important; outline-offset:2px !important;
  box-shadow:0 0 0 7px rgb(5 7 10 / .9) !important;
}
${HUD_SIZE_CSS}`;
