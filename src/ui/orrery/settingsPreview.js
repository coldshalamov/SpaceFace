// ORRERY settings preview (design/frontend/ORRERY.md §6 Meta: "Settings: every change previews live in a
// miniature Cluster/HUD beside the list").
//
// One instrument beside the settings list that shows what the row being worked DRIVES, live:
//   · VIDEO / GAMEPLAY / ACCESS — the flight Cluster itself (flightCluster.js, the live HUD's
//                instrument), in miniature, reacting where a setting is TRUE of the HUD: UI scale, bloom,
//                high contrast, the readable font, reduced motion, screen shake, damage numbers, tutorial
//                hints, captions, the flight model, FOV. A setting that changes the world and not the HUD
//                (shadows, render scale, frame cap) lands on the legend, which says what it does.
//   · CONTROLS — a bind dial with body (a glass disc inside a lit annulus): the verb's key huge and thin
//                at its centre; while a row listens the annulus runs ice; the stick deadzone lights a disc.
//   · AUDIO    — no instrument: the panel stands down and the list takes the width.
// Over the instrument the LEGEND names the row and says, in a line, what it does. The Cluster's own amber
// is re-toned to bone here: the one Hand on this screen is the settings Hand, not the miniature's.
//
// The preview is decoration for sighted players: aria-hidden and inert (the Cluster's verb sockets are
// focusable in flight and must not join the settings tab order). It stands down where the document has
// no SVG (test shims), and loads the Cluster lazily so a broken Cluster never blanks Settings.
import { svg, arcD, polar, ticksD, circularText } from './svg.js';
import { createSpring, reducedMotion } from './motion.js';
import { injectOrrery } from './tokens.js';
import { createCounter } from './text.js';
import { VISOR_TOKENS, effectiveHudSize } from './visorHudSkin.js';
import { PILOT_BINDINGS, formatBindingCode } from '../../data/inputBindingLabels.js';

const STYLE_ID = 'sf-orrery-settings-preview';
const BONE = '236 230 216';
const LABEL = 'font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; text-transform:uppercase;';

const CATEGORY_LINES = Object.freeze({
  Video: 'How the world is drawn and how the HUD glows. The preview is your live HUD.',
  Gameplay: 'Flight handling, difficulty and HUD hints.',
  Access: 'Contrast, motion, text size and captions. Changes show on the HUD instantly.',
  Controls: 'Every flight verb and its key. Pick a row, then press the new key.',
});

/** One line per setting: what it does (the legend). Numbers the row does not show are derived here. */
export function settingEffect(label, value = '', settings = {}) {
  const k = String(label || '').toLowerCase().trim();
  const v = String(value || '').trim();
  const num = parseFloat(v);
  const lines = {
    'quality mode': 'Pins resolution, particles, shadows and the render graph to a tested picture.',
    'hardware preset': 'A named bundle for one machine class: iGPU 60 or Integrated GPU.',
    bloom: 'Bright light spills into a soft glow round it.',
    'sun shadows (ships/rocks/stations)': 'Nearby ships, rocks and stations darken each other.',
    'cinematic lighting': 'Headlights, machinery and combat illuminate nearby surfaces.',
    'local light shadows': 'The strongest nearby spotlight casts a shadow through the scene.',
    'volumetric atmosphere': 'Light scatters through authored dust and fog; clear space stays clear.',
    'lighting quality': 'Changes atmosphere detail and shadow refresh rate now; shadow sharpness updates next launch.',
    'bloom strength': 'How far bright light spills.',
    'hdr energy materials': 'Plumes and the Massline burn brighter than white.',
    'render graph (gtao + bloom)': 'Contact shading and a finer glow; falls back on weaker GPUs.',
    'emergency dynamic resolution': 'Drops resolution only when a frame runs long.',
    fov: 'How wide the camera sees.',
    'particle quality': 'How much dust, spark and debris the world throws.',
    'engine trails': 'Ships draw a trail of light behind their engines.',
    vsync: 'Frames wait for the display, so the picture never tears.',
    'motion effects': 'Camera shake, FOV punch and hit-stop — or none of them.',
    'screen shake': 'How hard the camera kicks on a hit.',
    'ui scale': 'The size of every HUD instrument and menu.',
    'hud scale': 'The flight HUD alone, on top of UI scale. The preview shows the size this window draws it at.',
    'hud opacity': 'How solid the flight HUD reads over the fight.',
    difficulty: 'How hard the sector fights back.',
    'stunt moments': 'A big throw slows time for a beat, or play runs on.',
    'flight model': 'Assisted settles to rest; Drift carries on; Newtonian keeps every push.',
    'massline orbit assist': 'How firmly the Massline holds a mass in orbit round you.',
    'massline release assist': 'When a swung mass lets go of the line.',
    'tutorial hints': 'Short hints on the HUD while you learn.',
    'damage numbers': 'Hits show their damage as numbers.',
    language: 'Every screen switches at once.',
    'colorblind palette': 'Radar and bars take a palette you can tell apart, with shapes as well.',
    'high contrast': 'Lines and labels brighten.',
    'reduce flashing': 'Strobes and hit flashes soften.',
    'readable font': 'A more legible face with looser spacing.',
    'gameplay captions': 'Every voiced line is written on screen.',
    'audio cues': 'Key events also play a sound.',
    'caption size': 'The size of caption text.',
    'solid caption backing': 'A dark backing behind captions, for any background.',
    'control scheme': 'Which keys steer and what the mouse does.',
    'gamepad enabled': 'Whether a pad is read at all.',
    'stick deadzone': 'How far a stick moves before the ship answers.',
    'invert right-stick y': 'Push up to aim down.',
    'touch controls': 'On-screen sticks and buttons.',
  };
  if (k === 'render scale' && Number.isFinite(num)) {
    const w = Math.round((globalThis.screen?.width || 1920) * (globalThis.devicePixelRatio || 1) * num);
    const h = Math.round((globalThis.screen?.height || 1080) * (globalThis.devicePixelRatio || 1) * num);
    return `Draws the world at ${w} × ${h} on this display.`;
  }
  if (k === 'frame cap') {
    if (!Number.isFinite(num)) return 'No cap beyond the display’s own refresh.';
    return `One frame every ${(1000 / num).toFixed(1)} ms at most.`;
  }
  if (k === 'autosave') {
    if (!Number.isFinite(num) || num <= 0) return 'Only the saves you make yourself.';
    return num >= 120 ? `Saves every ${Math.round(num / 60)} minutes.` : num === 60 ? 'Saves every minute.' : `Saves every ${num} seconds.`;
  }
  return lines[k] || '';
}

const CSS = `
.orr-set-preview { position:relative; min-width:0; min-height:0; display:grid; grid-template-rows:auto minmax(0, 1fr) auto; row-gap:16px;
  color:rgb(${BONE}); pointer-events:none; }
/* promise-scale hairline card (ui-polish-399): one quiet edge round legend + instrument, no shade pool.
   The first alphas (.18/.025) vanished against the lit backdrop — the Records Wall finding —
   so the face sits on the house E0 tokens (bench 2026-11-15). */
.orr-set-preview { border:1px solid rgb(${BONE} / .3); border-radius:10px; background:var(--sf-face, rgb(8 11 16 / .8)); padding:16px 18px;
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5));
  box-sizing:border-box; isolation:isolate; }
.orr-set-preview::before { content:none; display:none; }
@media (max-width:820px), (max-height:460px), (max-width:760px) { .orr-set-preview { border-radius:8px; } }
@media (max-height:400px) { .orr-set-preview { border-radius:6px; } }
@media (max-height:600px) { .orr-set-preview { padding:12px 14px; row-gap:10px; } }
@media (max-height:540px) { .orr-set-preview { padding:10px 12px; row-gap:6px; } }
/* the legend: the row being worked, and what it does */
.orr-set-read { display:flex; flex-direction:column; gap:11px; min-height:104px; }
.orr-set-read__kicker { ${LABEL} font-size: 12px; letter-spacing:.24em; color:rgb(${BONE} / .72); display:flex; align-items:center; gap:12px; }
.orr-set-read__kicker::after { content:""; flex:0 0 64px; height:1px; background:linear-gradient(90deg, rgb(${BONE} / .48), rgb(${BONE} / 0)); }
.orr-set-read__name { ${LABEL} font-size:16px; letter-spacing:.18em; color:rgb(255 253 248); display:inline-flex; align-self:flex-start; align-items:center; gap:14px;
  text-shadow:0 0 18px rgb(255 250 236 / .12);
  transition:color .5s var(--dp-ease-out, ease-out), text-shadow .5s var(--dp-ease-out, ease-out); }
.orr-set-read__name.is-flash { color:var(--dp-ice, #8fcbff); text-shadow:0 0 14px rgb(143 203 255 / .4); transition:none; }
.orr-set-read__line { font-family:var(--dp-face-read, "Instrument Sans"); font-size:16px; line-height:1.5; color:rgb(${BONE} / .88); max-width:46ch; min-height:1.5em; }
/* the stage holds one instrument at a time */
.orr-set-stage { position:relative; min-height:0; }
.orr-set-stage::before, .orr-set-stage::after { content:""; position:absolute; width:18px; height:18px; pointer-events:none; z-index:3; border-color:rgb(${BONE} / .55); border-style:solid; opacity:.9; }
.orr-set-stage::before { left:2%; top:4%; border-width:1.5px 0 0 1.5px; }
.orr-set-stage::after { right:2%; top:4%; border-width:1.5px 1.5px 0 0; }
.orr-set-stage > * { position:absolute; inset:0; }
.orr-set-preview:not([data-mode="hud"]) .orr-set-hud,
.orr-set-preview:not([data-mode="dial"]) .orr-set-dial { display:none; }
.orr-set-dial svg { position:absolute; left:50%; top:50%; transform:translate(-50%, -50%); width:min(100%, var(--orr-set-side, 560px)); height:auto; aspect-ratio:1; overflow:visible; }
.orr-set-preview .orr-svg text { font-family:var(--dp-face-label, "Archivo"); }
/* one geometry for every stroke in the preview: a pathLength dash under non-scaling-stroke is measured in
   screen pixels and over-fills any drawing smaller than its viewBox, so here strokes scale with their drawing */
.orr-set-preview .orr-svg :is(.orr-core, .orr-bloom), .orr-set-preview .orr-svg path, .orr-set-preview .orr-svg circle { vector-effect:none !important; }
/* the miniature HUD */
.orr-set-hud { --dp-hand:rgb(${BONE}); --dp-hand-hot:rgb(248 244 234); --dp-lamp:rgb(${BONE}); --dp-lamp-hot:rgb(248 244 234); overflow:visible; }
/* the visor's ink, type and glass, as the flight skin sets them (no flight skin is set on a menu) */
.orr-set-hud {${VISOR_TOKENS}}
.orr-set-hud__frame { position:absolute; left:0; top:0; width:680px; height:220px; transform-origin:0 0; }
.orr-set-hud__frame > .orr-cluster { position:absolute !important; left:0; bottom:0; }
/* the visor's smoked seat, drawn in to the stage: the live one reaches 104px past the vitals into the fight */
.orr-set-hud .orr-cluster--visor::before { inset:-18px -28px -12px -18px;
  /* on the stage no screen edge meets its left side, so that side feathers too */
  -webkit-mask-image:linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%), linear-gradient(90deg, transparent 0, #000 7%, #000 88%, transparent 100%);
  mask-image:linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%), linear-gradient(90deg, transparent 0, #000 7%, #000 88%, transparent 100%); }
/* a picture of the HUD, not a control: the keys answer no hover */
.orr-set-hud .orr-cluster--visor { pointer-events:none; }
/* In miniature the visor's words would fall to 9px. At UI scale 1.00 every word stands at 12px or more on
   the stage: --orr-set-k is the stage's scale for UI scale 1.00, so the type keeps its place in the HUD as the
   UI scale setting grows or shrinks the whole picture. */
.orr-set-hud .orr-cluster.orr-cluster--visor {
  --visor-type:max(clamp(12px, .97vw, 16px), calc(12.5px / var(--orr-set-k, 1)));
  --visor-value-type:max(clamp(14px, 1.2vw, 20px), calc(14px / var(--orr-set-k, 1)));
}
.orr-set-hud .orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) { font-size:max(15px, calc(13px / var(--orr-set-k, 1))); }
.orr-set-hud .orr-visor__readouts .orr-speeddial__tag { font-size:max(16px, calc(12px / var(--orr-set-k, 1) / var(--visor-dial-scale, 1))); }
.orr-set-hud .orr-cluster--visor .orr-cluster__key .orr-cluster__keytag { font-size:max(clamp(12px, .95vw, 15px), calc(12px / var(--orr-set-k, 1))); }
.orr-set-hud .orr-cluster--visor .orr-visor__more { font-size:max(clamp(12px, .95vw, 14px), calc(12px / var(--orr-set-k, 1))); }
.orr-set-hud .orr-cluster--visor .orr-cluster__count { font-size:max(12px, calc(12px / var(--orr-set-k, 1))); }
/* A stage too narrow for the key names at that size drops them, as the HUD does on a phone: the caps and
   the marks stay. A stage too narrow even for the caps (a 960 window gives it 244px) shows the instruments
   alone, the dial and the vitals every setting here acts on, rather than seven keys printed on each other. */
.orr-set-hud.is-capsonly .orr-cluster--visor .orr-cluster__key .orr-cluster__keyword { display:none !important; }
.orr-set-hud.is-keytight .orr-cluster--visor .orr-cluster__keys { display:none !important; }
.orr-set-hud.is-bloomless .orr-bloom { opacity:0 !important; }
.orr-set-hud { --dp-bloom-a:var(--orr-set-bloom, .22); }
/* in miniature the Cluster's strokes scale down with it: its rest light rises so no line goes to a hairline */
.orr-set-hud.is-small { --dp-line:rgb(${BONE} / .5); --dp-line-faint:rgb(${BONE} / .28); --dp-line-hi:rgb(${BONE} / .86); }
.orr-set-hud.is-hc { --dp-line:rgb(${BONE} / .6); --dp-line-faint:rgb(${BONE} / .34); --dp-line-hi:rgb(${BONE} / .92); --dp-ink-dim:rgb(248 244 234); }
.orr-set-hud.is-hc .orr-label { color:rgb(248 244 234) !important; }
/* as the live HUD: the hull block on solid black with a paper edge, its muted words near white */
.orr-set-hud.is-hc .sf-schematic.sf-integrity { background:#000; border:1px solid var(--si-paper); --si-muted:#eff8ff; --si-edge:#b3c7d8; }
.orr-set-hud.is-hc .orr-cluster--visor { --visor-smoke:0 0 0; }
.orr-set-hud.is-readable .orr-cluster--visor { --visor-font:"OpenDyslexic", "Atkinson Hyperlegible", "Verdana", system-ui, sans-serif; }
.orr-set-hud.is-readable .orr-label, .orr-set-hud.is-readable .orr-value, .orr-set-hud.is-readable .orr-set-hud__cap, .orr-set-hud.is-readable .orr-set-hud__hint,
.orr-set-hud.is-readable .sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value), .orr-set-hud.is-readable .orr-visor__line {
  font-family:"OpenDyslexic", "Atkinson Hyperlegible", "Verdana", system-ui, sans-serif !important; letter-spacing:.04em; }
.orr-set-hud.is-still *, .orr-set-hud.is-still *::before, .orr-set-hud.is-still *::after { animation:none !important; }
/* the 1.00x footprint when the scale is not 1: two cut corners and the scale that rolls */
.orr-set-hud__foot { position:absolute; pointer-events:none; opacity:0; transition:opacity .2s linear; }
.orr-set-hud__foot.is-on { opacity:1; }
.orr-set-hud__foot::before, .orr-set-hud__foot::after { content:""; position:absolute; width:16px; height:16px; border-color:rgb(${BONE} / .6); border-style:solid; }
/* the whole 1.00x box, faint, while it stands around a HUD drawn smaller; over a larger HUD only its two
   corners stand, so no rule strikes through the vitals */
.orr-set-hud__foot.is-under { outline:1px dashed rgb(${BONE} / .34); outline-offset:-1px; }
.orr-set-hud__foot::before { right:0; top:0; border-width:2px 2px 0 0; }
.orr-set-hud__foot::after { left:0; top:0; border-width:2px 0 0 2px; }
.orr-set-hud__scale { position:absolute; left:0; top:-30px; display:inline-flex; align-items:baseline; gap:8px; pointer-events:none; opacity:0; transition:opacity .2s linear; }
.orr-set-hud__scale.is-on { opacity:1; }
.orr-set-hud__scale b .orr-counter { height:1em; }
.orr-set-hud__scale b .orr-counter__digit { width:.56em; }
.orr-set-hud__scale b { display:inline-flex; font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 300; font-weight:300; font-size:24px; line-height:1; color:rgb(248 244 234);
  font-variant-numeric:tabular-nums; }
.orr-set-hud__scale > i { display:none; font-style:normal; ${LABEL} font-size: 12px; letter-spacing:.2em; color:rgb(${BONE} / .72); }
/* overlays the HUD really draws: a damage number, a hint, a caption */
.orr-set-hud__dmg { position:absolute; font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 420; font-weight:420; font-size:22px;
  color:rgb(248 244 234); text-shadow:0 0 2px rgb(3 4 7), 0 0 8px rgb(3 4 7 / .8); opacity:0; transition:opacity .2s linear; white-space:nowrap; }
.orr-set-hud__dmg.is-on { opacity:1; }
.orr-set-hud__hint { position:absolute; left:0; right:0; top:0; ${LABEL} font-size: 12px; letter-spacing:.18em; color:rgb(248 244 234 / .9);
  text-shadow:0 0 2px rgb(3 4 7), 0 0 8px rgb(3 4 7 / .8); opacity:0; transition:opacity .2s linear; white-space:nowrap; }
.orr-set-hud__hint.is-on { opacity:1; }
.orr-set-hud__hint b { font-weight:800; color:rgb(248 244 234); margin:0 .3em; }
.orr-set-hud__cap { position:absolute; left:0; right:0; bottom:0; text-align:center; font-family:var(--dp-face-read, "Instrument Sans"); font-size:15px; line-height:1.4;
  color:rgb(248 244 234); text-shadow:0 0 2px rgb(3 4 7), 0 0 8px rgb(3 4 7 / .85); opacity:0; transition:opacity .2s linear; }
.orr-set-hud__cap.is-on { opacity:1; }
.orr-set-hud__cap span { padding:3px 10px; box-decoration-break:clone; -webkit-box-decoration-break:clone; }
.orr-set-hud__cap.is-backed span { background:rgb(3 4 7 / .78); text-shadow:none; }
.orr-set-hud__cap.is-small { font-size:13px; }
.orr-set-hud__cap.is-large { font-size:19px; }
.orr-set-hud__cap b { ${LABEL} font-size:max(12px, .78em); letter-spacing:.18em; margin-right:10px; color:rgb(${BONE} / .8); }
/* the fan's tick ring spills 14% past its box on each side: it stands in from the right so the ring stays on
   the stage and clear of the stage's corner mark */
.orr-set-hud__fov { position:absolute; right:44px; top:0; width:200px; height:150px; overflow:visible; opacity:0; transition:opacity .2s linear; }
.orr-set-hud__fov.is-on { opacity:1; }
.orr-set-hud__fovread { position:absolute; right:44px; top:156px; width:200px; display:flex; justify-content:center; align-items:baseline; gap:8px; opacity:0; transition:opacity .2s linear; }
.orr-set-hud__fovread.is-on { opacity:1; }
/* a narrow stage: the fan tucks into the top-right corner, above the HUD */
.orr-set-hud.is-compact .orr-set-hud__fov { width:112px; height:84px; right:34px; }
.orr-set-hud.is-compact .orr-set-hud__fovread { top:54px; right:118px; width:auto; }
.orr-set-hud.is-compact .orr-set-hud__fovread b { font-size:22px; }
.orr-set-hud.is-compact .orr-set-hud__fovread.is-stacked { flex-direction:column; align-items:center; gap:3px; }
.orr-set-hud__fovread b { font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 300; font-weight:300; font-size:26px; line-height:1; color:rgb(248 244 234);
  display:inline-flex; font-variant-numeric:tabular-nums; }
.orr-set-hud__fovread b .orr-counter { height:1em; }
.orr-set-hud__fovread b .orr-counter__digit { width:.56em; }
.orr-set-hud__fovread > i { font-style:normal; ${LABEL} font-size: 12px; letter-spacing:.22em; color:rgb(${BONE} / .72); }
/* the bind dial: a glass disc inside a lit annulus, the key at its centre */
.orr-set-dial__key { position:absolute; left:50%; top:50%; transform:translate(-50%, -58%); max-width:52%; text-align:center;
  font-family:var(--dp-face-numeral, "Archivo"); font-variation-settings:"wdth" 100, "wght" 250; font-weight:250; font-size:min(92px, calc(var(--orr-set-side, 420px) * .25)); line-height:.9;
  color:rgb(248 244 234); letter-spacing:-.01em; white-space:nowrap; text-shadow:0 0 22px rgb(0 0 0 / .5); }
.orr-set-dial__key.is-mid { font-size:min(58px, calc(var(--orr-set-side, 420px) * .15)); }
.orr-set-dial__key.is-long { font-size:min(34px, calc(var(--orr-set-side, 420px) * .09)); white-space:normal; line-height:1.05; }
.orr-set-dial__verb { position:absolute; left:50%; top:50%; transform:translate(-50%, 0); margin-top:calc(var(--orr-set-side, 420px) * .11); ${LABEL} font-size: 12px; letter-spacing:.2em;
  color:rgb(${BONE} / .76); white-space:nowrap; text-align:center; max-width:46%; overflow:hidden; text-overflow:ellipsis; }
.orr-set-dial .orr-set-dial__band { stroke:rgb(${BONE} / .26); transition:stroke .2s linear; }
.orr-set-dial.is-live .orr-set-dial__band { stroke:rgb(${BONE} / .38); }
.orr-set-dial.is-listening .orr-set-dial__key { color:var(--dp-ice, #8fcbff); }
.orr-set-dial .orr-set-dial__listen { opacity:0; }
.orr-set-dial.is-listening .orr-set-dial__listen { opacity:1; animation:orr-set-listen 1.6s linear infinite; transform-box:view-box; transform-origin:50% 50%; }
@keyframes orr-set-listen { to { transform:rotate(360deg); } }
.orr-set-dial .orr-set-dial__dz { opacity:0; transition:opacity .2s linear; }
.orr-set-dial.is-dz .orr-set-dial__dz { opacity:1; }
.orr-set-dial.is-dz .orr-set-dial__key { transform:translate(-50%, -50%); }
.orr-set-dial.is-dz .orr-set-dial__verb { margin-top:calc(var(--orr-set-side, 420px) * .24); }
.orr-set-dial .orr-set-dial__rim text { font-size:calc(12px * var(--orr-set-kd, 1)); letter-spacing:.3em; fill:rgb(${BONE} / .7); font-weight:650; }
/* the foot line: what the preview is */
.orr-set-foot { ${LABEL} font-size: 12px; letter-spacing:.22em; color:rgb(${BONE} / .78); display:flex; gap:12px; align-items:center; position:relative; padding-top:6px; }
.orr-set-foot::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--dp-phos, #dfeeff); box-shadow:0 0 9px rgb(223 238 255 / .75); animation:orr-set-live 2.4s ease-in-out infinite; }
.orr-set-foot::after { content:""; position:absolute; left:0; right:0; top:0; height:1px; background:linear-gradient(90deg, rgb(${BONE} / .35), rgb(${BONE} / 0) 70%); }
@keyframes orr-set-live { 50% { opacity:.35; } }
html.sf-reduce-motion .orr-set-preview *, html.sf-reduce-motion .orr-set-preview *::before { animation:none !important; transition:none !important; }
@media (max-height:800px) {
  .orr-set-preview { row-gap:8px; grid-template-rows:auto minmax(0, 1fr) 0; }
  .orr-set-read { min-height:70px; gap:7px; }
  .orr-set-read__name { font-size:13px; }
  .orr-set-read__line { font-size:13.5px; }
  .orr-set-foot { display:none; }
  .orr-set-hud__fov { width:150px; height:112px; }
  .orr-set-hud__fovread { top:116px; width:150px; }
}
@media (forced-colors: active) { .orr-set-preview { display:none; } }
`;

function injectStyle(doc) {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/** The stage side the HUD's type sizes are authored at; a smaller stage scales them up (--orr-set-k). */
const STAGE_REF_SIDE = 560;
const f1 = (n) => Math.round(n * 10) / 10;

// ---- the bind dial -------------------------------------------------------------------------------
const DL = Object.freeze({ side: 420, c: 210, rim: 150, band: 16 });

function buildDial(doc) {
  const host = doc.createElement('div');
  host.className = 'orr-set-dial';
  const s = svg('svg', { class: 'orr-svg', viewBox: `0 0 ${DL.side} ${DL.side}`, 'aria-hidden': 'true' });
  host.appendChild(s);
  const { c, rim, band } = DL;
  const drift = svg('g', { class: 'orr-drift', style: `transform-origin:${c}px ${c}px; --orr-drift-s:720s` });
  drift.appendChild(svg('path', { d: ticksD(c, c, 196, 96, { len: 3, major: 8, majorLen: 8 }), class: 'orr-core orr-rest', 'stroke-width': 1.2, 'stroke-linecap': 'butt' }));
  s.appendChild(drift);
  // the body: a disc of deep glass, an annulus of light inward from the rim with its ticks cut through it,
  // the rim itself a 2.5 px core over its bloom, and the inner edge of the band
  s.appendChild(svg('circle', { cx: c, cy: c, r: rim, fill: 'rgb(8 11 16 / .84)' }));
  s.appendChild(svg('circle', { cx: c, cy: c, r: rim - band / 2, fill: 'none', class: 'orr-set-dial__band', 'stroke-width': band }));
  s.appendChild(svg('path', { d: ticksD(c, c, rim, 48, { len: band, major: 0 }), stroke: 'rgb(8 11 16)', 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'butt' }));
  s.appendChild(svg('path', { d: ticksD(c, c, rim - 2, 8, { len: band - 4, major: 0 }), class: 'orr-core orr-hi', 'stroke-width': 2, 'stroke-linecap': 'butt' }));
  s.appendChild(svg('circle', { cx: c, cy: c, r: rim, fill: 'none', class: 'orr-bloom orr-hi', 'stroke-width': 9, opacity: '.14' }));
  s.appendChild(svg('circle', { cx: c, cy: c, r: rim, fill: 'none', stroke: 'rgb(236 230 216 / .8)', 'stroke-width': 2.5 }));
  s.appendChild(svg('circle', { cx: c, cy: c, r: rim - band, fill: 'none', stroke: 'rgb(236 230 216 / .34)', 'stroke-width': 1.5 }));
  // the stick's deadzone: a lit disc whose radius is the setting (0-50 % of the stick's throw)
  const dzR = rim - band - 6;
  const dz = svg('g', { class: 'orr-set-dial__dz' });
  const dzFill = svg('circle', { cx: c, cy: c, r: 0, fill: 'rgb(223 238 255 / .09)' });
  const dzRing = svg('circle', { cx: c, cy: c, r: 0, fill: 'none', class: 'orr-core orr-phos', 'stroke-width': 2.5 });
  const dzBloom = svg('circle', { cx: c, cy: c, r: 0, fill: 'none', class: 'orr-bloom orr-phos', 'stroke-width': 8, opacity: '.22' });
  dz.append(dzFill, dzBloom, dzRing, svg('path', { d: ticksD(c, c, dzR, 20, { len: 4, major: 5, majorLen: 9 }), class: 'orr-core orr-rest', 'stroke-width': 1.2, 'stroke-linecap': 'butt' }));
  s.appendChild(dz);
  const dzSpring = createSpring({ value: 0, preset: 'settle', onUpdate: (v) => {
    const r = Math.max(0, dzR * 2 * v);
    for (const n of [dzFill, dzRing, dzBloom]) n.setAttribute('r', r.toFixed(1));
  } });
  // listening: an ice arc riding the annulus (data in motion) — hidden at rest
  const listen = svg('g', { class: 'orr-set-dial__listen' });
  listen.appendChild(svg('path', { d: arcD(c, c, rim - band / 2, 0, 110), class: 'orr-bloom orr-ice', 'stroke-width': band + 6, opacity: '.3', 'stroke-linecap': 'butt' }));
  listen.appendChild(svg('path', { d: arcD(c, c, rim - band / 2, 0, 110), stroke: 'rgb(143 203 255 / .62)', fill: 'none', 'stroke-width': band, 'stroke-linecap': 'butt' }));
  listen.appendChild(svg('path', { d: arcD(c, c, rim, 0, 110), class: 'orr-core orr-ice', 'stroke-width': 2.5, 'stroke-linecap': 'butt' }));
  s.appendChild(listen);
  const rimG = svg('g', { class: 'orr-set-dial__rim' });
  s.appendChild(rimG);
  const key = doc.createElement('b');
  key.className = 'orr-set-dial__key';
  const verb = doc.createElement('span');
  verb.className = 'orr-set-dial__verb';
  host.append(key, verb);
  let rimText = '';
  let liveTimer = 0;
  return {
    el: host,
    set({ keyText = '', verbText = '', scheme = '' } = {}) {
      const k = String(keyText || '—').trim();
      key.textContent = k;
      key.classList.toggle('is-mid', k.length > 3 && k.length <= 9);
      key.classList.toggle('is-long', k.length > 9);
      verb.textContent = verbText;
      const rt = String(scheme || '').toUpperCase();
      if (rt !== rimText) {
        rimText = rt;
        rimG.textContent = '';
        if (rt) rimG.appendChild(circularText(c, c, 170, rt, { startDeg: 0 - 90, size: 9.5, anchor: 'middle' }));
      }
    },
    listen(on) { host.classList.toggle('is-listening', !!on); },
    live() {
      if (reducedMotion()) return;
      host.classList.add('is-live');
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => host.classList.remove('is-live'), 1100);
    },
    deadzone(v) {
      const on = Number.isFinite(v);
      host.classList.toggle('is-dz', on);
      if (on) dzSpring.set(Math.max(0, Math.min(0.5, v)));
    },
    dispose() { dzSpring.stop(); clearTimeout(liveTimer); },
  };
}

// ---- the miniature HUD ---------------------------------------------------------------------------
// The flight HUD a player meets is the visor (hudAdapter mounts the Cluster with layout 'visor'): the
// Speed Dial, the hull schematic and its vitals, and the power keys along the foot. Its width follows
// the window (min(47vw, ..., 760px)) and its height its contents, so the miniature is measured from the
// mounted Cluster at this window size; NAT_FALLBACK only stands in until it has mounted.
const NAT_FALLBACK = Object.freeze({ w: 680, h: 220 });
// The HUD rides low on its stage as it rides low on the screen. Of the free height, this share sits
// above it, where the hint, the damage number and the FOV fan are drawn.
const STAGE_LOW = 0.72;
// the stage's side margin: at its largest the HUD never touches the stage edge
const STAGE_SIDE = 8;
// The FOV fan's corner over the HUD: the fan (CSS: 150px tall on a wide stage, 84px on a compact one)
// and, on a wide stage, the reading under it.
const FAN_ROOM = Object.freeze({ wide: 196, compact: 94 });
const FAN_COMPACT_W = 112;
const FAN_COMPACT_RIGHT = 34;
const FAN_COMPACT_SPILL = 16;   // the tick ring past the fan box (14% of 112)
const DEMO = Object.freeze({
  hull: 86, hullMax: 100, shield: 64, shieldMax: 100, armor: 20, armorMax: 30,
  energy: 80, energyMax: 100, heat: 0.22, speed: 149, speedRef: 180, boost: 0.7, drift: 0,
});
// The five powers (owner 2026-10-22) and the Line, keyed as the shipped Pilot scheme prints them and
// tinted per power like the live Cluster (hudAdapter.buildOrdnanceGroups is the live source).
const demoPower = (id, name, icon, power, key = id) => Object.freeze({
  name, icon, power, slots: [{ id, key, name, icon, power }],
});
// The Line's stock key, read from the binding table (right mouse is telekinesis now, never the Line).
const PREVIEW_LINE_KEY = formatBindingCode((PILOT_BINDINGS.tether || [])[0]) || 'F';
const DEMO_GROUPS = Object.freeze([
  demoPower('1', 'Pull', 'well', 'pull'),
  demoPower('2', 'Shove', 'repel', 'shove'),
  demoPower('3', 'Pin', 'seed', 'pin'),
  demoPower('4', 'Bomb', 'munitions', 'bomb'),
  demoPower('5', 'Plow', 'cone', 'plow'),
  demoPower('6', 'Rope', 'line', 'line', PREVIEW_LINE_KEY),
]);
// the ship the visor's hull block reads (updateShipCondition): the same hull and shield as DEMO
const DEMO_SHIP = Object.freeze({ id: 'settings-preview', hull: DEMO.hull, hullMax: DEMO.hullMax, shield: DEMO.shield, shieldMax: DEMO.shieldMax });
const DEMO_ORDNANCE = Object.freeze({
  1: { state: 'ready' }, 2: { state: 'cooldown', cooldown: 0.55 }, 3: { state: 'ready' },
  4: { state: 'ready', count: 3 }, 5: { state: 'ready' }, 6: { state: 'ready' },
});
// The room kept over the HUD for the hint and the damage number (Gameplay), for the UI scale reading
// (Video, Access), and under it for the caption (Access).
const RESERVE = Object.freeze({ hint: 66, scale: 36, cap: 40 });
function buildHud(doc) {
  const host = doc.createElement('div');
  host.className = 'orr-set-hud';
  const hint = doc.createElement('p');
  hint.className = 'orr-set-hud__hint';
  hint.innerHTML = `› Tap <b>${PREVIEW_LINE_KEY}</b> to rope with the Line`;
  const frame = doc.createElement('div');
  frame.className = 'orr-set-hud__frame';
  const foot = doc.createElement('div');
  foot.className = 'orr-set-hud__foot';
  const scaleRead = doc.createElement('span');
  scaleRead.className = 'orr-set-hud__scale';
  const scaleNum = doc.createElement('b');
  const scaleLab = doc.createElement('i');
  scaleLab.textContent = 'HUD size';
  scaleRead.append(scaleNum, scaleLab);
  const dmg = doc.createElement('span');
  dmg.className = 'orr-set-hud__dmg';
  dmg.textContent = '−24';
  const cap = doc.createElement('p');
  cap.className = 'orr-set-hud__cap';
  const capSpan = doc.createElement('span');
  const capWho = doc.createElement('b');
  capWho.textContent = 'Helios control';
  capSpan.append(capWho, doc.createTextNode('Hitch, you are clear to undock.'));
  cap.appendChild(capSpan);
  // FOV: a view fan seen from above, its angle the setting, its degrees rolling under it
  const fov = svg('svg', { class: 'orr-svg orr-set-hud__fov', viewBox: '0 0 200 150', 'aria-hidden': 'true' });
  const FX = 100;
  const FY = 142;
  const FR = 124;
  const fovArc = svg('path', { d: '', class: 'orr-core orr-phos', 'stroke-width': 3 });
  const fovArcBloom = svg('path', { d: '', class: 'orr-bloom orr-phos', 'stroke-width': 10 });
  const fovEdges = svg('path', { d: '', stroke: 'rgb(236 230 216 / .7)', fill: 'none', 'stroke-width': 2 });
  const fovFill = svg('path', { d: '', fill: 'rgb(223 238 255 / .1)', stroke: 'none' });
  fov.append(
    svg('path', { d: arcD(FX, FY, FR - 8, -70, 70), stroke: 'rgb(236 230 216 / .1)', fill: 'none', 'stroke-width': 14, 'stroke-linecap': 'butt' }),
    svg('path', { d: ticksD(FX, FY, FR + 4, 14, { from: -70, to: 70, len: 4, major: 7, majorLen: 9, inward: false }), class: 'orr-core orr-rest', 'stroke-width': 1.2, 'stroke-linecap': 'butt' }),
    fovFill, fovEdges, fovArcBloom, fovArc,
  );
  const fovRead = doc.createElement('span');
  fovRead.className = 'orr-set-hud__fovread';
  const fovNum = doc.createElement('b');
  const fovLab = doc.createElement('i');
  fovLab.textContent = 'FOV';
  fovRead.append(fovNum, fovLab);
  host.append(hint, foot, scaleRead, frame, dmg, cap, fov, fovRead);
  const fovCounter = createCounter(fovNum, { format: (n) => `${Math.round(n)}°` });
  const scaleCounter = createCounter(scaleNum, { format: (n) => `${(n / 100).toFixed(2)}×` });

  let cluster = null;
  let clusterFailed = false;
  let loading = null;
  let disposed = false;   // the screen closed while the Cluster module was still loading
  let scaleSpring = null;
  let box = { w: 0, h: 0 };
  let nat = { ...NAT_FALLBACK };
  let uiScale = 1;
  let hudScale = 1;
  let shownPct = -1;
  let still = false;
  let fovDeg = 60;
  let tabNow = '';
  let focusScale = false;
  let dmgAt = { x: 0, y: 0 };
  let sNow = 1;

  const compact = () => box.w > 0 && box.w < 620;
  // The size flight draws the HUD at: UI scale x HUD scale, held to what this window has room for
  // (visorHudSkin.js effectiveHudSize, the same steps the flight CSS is built from). Phone flight keeps its
  // own geometry and never sizes the HUD, so on a phone the preview reads 1 too.
  const hudSize = () => {
    const doc = host.ownerDocument;
    if (doc && doc.documentElement && doc.documentElement.dataset && doc.documentElement.dataset.sfMobile === '1') return 1;
    const view = doc && doc.defaultView;
    return effectiveHudSize(uiScale, hudScale, view ? view.innerWidth : 1920, view ? view.innerHeight : 1080);
  };
  // The visor at this window size, in its own (unscaled) pixels. Read only on a relayout.
  const measure = () => {
    const n = cluster && cluster.el;
    if (!n || !n.offsetWidth || !n.offsetHeight) return;
    nat = { w: n.offsetWidth, h: n.offsetHeight };
  };
  const layout = (s) => {
    sNow = s;
    const capH = reserveCap();
    const topH = reserveTop();
    const w = nat.w * s;
    const h = nat.h * s;
    // the 1.00x footprint shares the HUD's bottom-left corner (the live HUD grows from it), so the two
    // are placed as one: whichever is larger sets the span
    const size = hudSize();
    const pct = Math.round(size * 100);
    if (pct !== shownPct) { shownPct = pct; scaleCounter.set(pct); }
    const unit = s / Math.max(0.1, size);
    const spanW = nat.w * Math.max(s, unit);
    const spanH = nat.h * Math.max(s, unit);
    const left = Math.max(0, (box.w - spanW) / 2);
    const spanTop = topH + Math.max(0, box.h - capH - topH - spanH) * STAGE_LOW;
    const top = spanTop + spanH - h;
    frame.style.width = `${f1(nat.w)}px`;
    frame.style.height = `${f1(nat.h)}px`;
    frame.style.transform = `translate(${f1(left)}px, ${f1(top)}px) scale(${Math.round(s * 10000) / 10000})`;
    host.style.setProperty('--orr-set-k', String(Math.round((fit() / 1.1) * 1000) / 1000));
    host.classList.toggle('is-small', s < 0.72);
    host.classList.toggle('is-compact', compact());
    // the hint rides over the HUD's left edge; the damage number pops over the hull schematic below it
    hint.style.top = `${f1(Math.max(0, top - RESERVE.hint))}px`;
    hint.style.left = `${f1(left)}px`;
    hint.style.right = 'auto';
    dmgAt = { x: left + w * 0.42, y: top - 18 };
    dmg.style.left = `${f1(dmgAt.x)}px`;
    dmg.style.top = `${f1(dmgAt.y - 14)}px`;
    const ft = top + h - nat.h * unit;
    foot.style.left = `${f1(left)}px`;
    foot.style.top = `${f1(ft)}px`;
    foot.style.width = `${f1(nat.w * unit)}px`;
    foot.style.height = `${f1(nat.h * unit)}px`;
    foot.classList.toggle('is-under', size < 0.995);
    // the 1.00x box and the reading stand on the tabs that carry the UI and HUD scale rows, or while one is worked
    const scaled = Math.abs(size - 1) > 0.01 && (tabNow === 'Access' || tabNow === 'Video');
    // the box marks a size that is not 1; at 1 it would only trace the HUD's own corners
    foot.classList.toggle('is-on', scaled || (focusScale && Math.abs(size - 1) > 0.01));
    scaleRead.classList.toggle('is-on', scaled || focusScale);
    // the reading stands over the taller of the two boxes, right of the 1.00x bracket
    scaleRead.style.left = `${f1(left + 22)}px`;
    scaleRead.style.transform = 'none';
    scaleRead.style.top = `${f1(Math.max(0, Math.min(ft, top) - 32))}px`;   // over whichever box is taller
    placeFovRead(top);
  };
  // A narrow stage tucks the fan into the top-right corner with its reading stacked (degrees over FOV)
  // beside it; the HUD sits below the fan's corner (reserveTop keeps that room), so the two never meet.
  // A stage too narrow for the reading beside the fan sets it as one line over the HUD instead. A wide
  // stage keeps the CSS placement under the fan.
  const placeFovRead = (top) => {
    const st = fovRead.style;
    if (!compact()) {
      fovRead.classList.remove('is-stacked');
      st.left = ''; st.top = ''; st.right = '';
      return;
    }
    fovRead.classList.add('is-stacked');
    st.right = 'auto';
    const rw = fovRead.offsetWidth || 44;
    const rh = fovRead.offsetHeight || 42;
    const to = box.w - FAN_COMPACT_RIGHT - FAN_COMPACT_W - FAN_COMPACT_SPILL - 6;
    if (to - rw >= 8) {
      st.left = `${f1(to - rw)}px`;   // beside the fan it reads
      st.top = `${f1(Math.max(4, 42 - rh / 2))}px`;
      return;
    }
    fovRead.classList.remove('is-stacked');
    st.left = '0px';
    st.top = `${f1(Math.max(0, top - (fovRead.offsetHeight || 26) - 8))}px`;
  };
  const fit = () => Math.max(0.2, Math.min(box.w / nat.w, (box.h - reserveCap() - reserveTop()) / nat.h, 1.15));
  // room over and under the HUD only for what this tab draws there
  function reserveTop() {
    if (tabNow === 'Gameplay') return RESERVE.hint;
    if (tabNow === 'Video') return Math.max(RESERVE.scale, compact() ? FAN_ROOM.compact : FAN_ROOM.wide);
    if (tabNow === 'Access') return RESERVE.scale;
    return 6;
  }
  function reserveCap() { return tabNow === 'Access' ? RESERVE.cap : 6; }
  // HUD size 1.10 fills the stage; 1.00 is 91 % of it; above 1.10 the HUD holds the stage and the
  // 1.00x footprint shrinks instead, so the relation stays true without the miniature leaving its box
  // (at its largest it still keeps STAGE_SIDE off the stage edges)
  const target = () => Math.min(fit() * Math.min(1, hudSize() / 1.1), Math.max(0.2, (box.w - 2 * STAGE_SIDE) / nat.w));
  // Key names cut short ("P…") or keys printing on each other: the names go, then the key row (CSS above).
  const keysCrowded = () => {
    for (const n of frame.querySelectorAll('.orr-cluster__keyword')) if (n.offsetWidth && n.scrollWidth > n.clientWidth + 1) return true;
    // a key's printed extent is its cap and its name (the tag's own box is pinned to the key and never grows)
    const spans = [];
    for (const k of frame.querySelectorAll('.orr-cluster__key, .orr-visor__more')) {
      let l = Infinity; let r = -Infinity;
      for (const n of k.matches('.orr-visor__more') ? [k] : k.querySelectorAll('.orr-cluster__keytag b, .orr-cluster__keyword')) {
        const b = n.getBoundingClientRect();
        if (b.width) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
      }
      if (r > l) spans.push({ l, r });
    }
    for (let i = 1; i < spans.length; i += 1) if (spans[i].l < spans[i - 1].r - 1) return true;
    return false;
  };
  const fitKeys = () => {
    if (!cluster) return;
    host.classList.remove('is-capsonly', 'is-keytight');
    if (keysCrowded()) host.classList.add('is-capsonly');
    if (keysCrowded()) host.classList.add('is-keytight');
  };
  const relayout = (instant = false) => {
    if (!box.w || !box.h) return;
    host.style.setProperty('--orr-set-k', String(Math.round((fit() / 1.1) * 1000) / 1000));
    fitKeys();
    measure();
    if (!scaleSpring) scaleSpring = createSpring({ value: target(), preset: 'settle', onUpdate: layout });
    scaleSpring.set(target(), { instant: instant || still });
  };

  const ensureCluster = () => {
    if (cluster || clusterFailed || loading) return;
    loading = import('./flightCluster.js').then((mod) => {
      if (disposed) return;
      if (!mod || typeof mod.createFlightCluster !== 'function') throw new Error('no cluster');
      cluster = mod.createFlightCluster({ shipId: 'ship_kestrel', name: 'Hitch', classLine: 'Kestrel class · starter', groups: DEMO_GROUPS, restSlot: '6', layout: 'visor' });
      cluster.el.setAttribute('aria-hidden', 'true');
      cluster.el.setAttribute('inert', '');
      frame.appendChild(cluster.el);
      cluster.update({ ...DEMO, ordnance: DEMO_ORDNANCE }, DEMO_SHIP, 0, true, false);
      relayout(true);
    }).catch((error) => { clusterFailed = true; console.warn('[settings preview] the Cluster is unavailable', error); });
  };

  return {
    el: host,
    show() { ensureCluster(); relayout(true); },
    resize(w, h) { box = { w, h }; relayout(true); },
    set(settings = {}, { tab = '' } = {}) {
      tabNow = tab;
      const vd = settings.video || {};
      const ac = settings.accessibility || {};
      const g = settings.gameplay || {};
      const pref = ac.motionPreference || (vd.motionReduce ? 'reduce' : 'full');
      still = pref === 'reduce' || reducedMotion();
      host.classList.toggle('is-still', still);
      const before = hudSize();
      uiScale = Number(settings.uiScale) > 0 ? Number(settings.uiScale) : 1;
      hudScale = Number(vd.hudScale) > 0 ? Number(vd.hudScale) : 1;
      const scaleChanged = Math.abs(hudSize() - before) > 1e-4;
      // HUD opacity is the flight HUD layer's own (styles/ui.css #hud); the miniature wears the same
      frame.style.opacity = String(Number.isFinite(Number(vd.hudOpacity)) ? Math.max(0.3, Math.min(1, Number(vd.hudOpacity))) : 1);
      const bloomOn = vd.bloom !== false;
      const strength = vd.bloomStrength != null ? Math.max(0, Math.min(1, vd.bloomStrength > 1 ? vd.bloomStrength * 0.5 : vd.bloomStrength)) : 0.5;
      host.classList.toggle('is-bloomless', !bloomOn);
      host.style.setProperty('--orr-set-bloom', String(Math.round((0.06 + 0.42 * strength) * 100) / 100));
      host.classList.toggle('is-hc', !!ac.highContrast);
      host.classList.toggle('is-readable', !!ac.dyslexiaFont);
      dmg.classList.toggle('is-on', g.damageNumbers !== false && tab === 'Gameplay');
      hint.classList.toggle('is-on', g.tutorialHints !== false && tab === 'Gameplay');
      const captions = ac.captions !== false;
      cap.classList.toggle('is-on', captions && tab === 'Access');
      cap.classList.toggle('is-backed', ac.captionBackground !== false);
      cap.classList.toggle('is-small', ac.captionSize === 'small');
      cap.classList.toggle('is-large', ac.captionSize === 'large');
      // FOV fan (video only: a camera fact, not a HUD element)
      fovDeg = Math.max(20, Math.min(120, Number(vd.fov) || 60));
      const half = Math.min(70, fovDeg / 2);
      const [ax, ay] = polar(FX, FY, FR, -half);
      const [bx, by] = polar(FX, FY, FR, half);
      const arc = arcD(FX, FY, FR, -half, half);
      fovArc.setAttribute('d', arc);
      fovArcBloom.setAttribute('d', arc);
      fovEdges.setAttribute('d', `M ${f1(ax)} ${f1(ay)} L ${FX} ${FY} L ${f1(bx)} ${f1(by)}`);
      fovFill.setAttribute('d', `M ${FX} ${FY} L ${f1(ax)} ${f1(ay)} ${arc.replace(/^M [^A]+/, '')} Z`);
      fovCounter.set(fovDeg);
      fov.classList.toggle('is-on', tab === 'Video');
      fovRead.classList.toggle('is-on', tab === 'Video');
      if (scaleChanged) relayout(false); else relayout(true);
      host.classList.toggle('is-video', tab === 'Video');
    },
    /** The row being worked: the HUD size reading stands only for the UI and HUD scale rows (or a size that is not 1). */
    focusLabel(label) {
      const next = /^(ui|hud) scale$/i.test(String(label || '').trim());
      if (next === focusScale) return;
      focusScale = next;
      relayout(true);
    },
    shake(amount = 1) {
      if (still || reducedMotion() || typeof frame.animate !== 'function') return;
      const a = Math.max(0, Math.min(1, amount)) * 7;
      if (a < 0.5) return;
      const base = frame.style.transform || '';
      frame.animate([
        { transform: `${base} translate(0, 0)` },
        { transform: `${base} translate(${f1(a)}px, ${f1(-a * 0.6)}px)` },
        { transform: `${base} translate(${f1(-a * 0.8)}px, ${f1(a * 0.5)}px)` },
        { transform: `${base} translate(${f1(a * 0.5)}px, ${f1(a * 0.3)}px)` },
        { transform: `${base} translate(${f1(-a * 0.2)}px, ${f1(-a * 0.2)}px)` },
        { transform: `${base} translate(0, 0)` },
      ], { duration: 360, easing: 'ease-out' });
    },
    dispose() { disposed = true; scaleSpring?.stop(); cluster?.dispose?.(); },
  };
}

// ---- the preview ---------------------------------------------------------------------------------
// Audio has no instrument: its list takes the screen's width and this panel stands down on it.
const MODE_BY_TAB = Object.freeze({ Video: 'hud', Gameplay: 'hud', Access: 'hud', Controls: 'dial' });
const FOOT_BY_TAB = Object.freeze({
  Video: 'Live HUD',
  Gameplay: 'Live HUD',
  Access: 'Live HUD',
  Controls: 'Live keys',
});
/**
 * The steering schemes, once: the Controls select lists `name`, the sentence under it says `line`, and the bind
 * dial's legend wears `name`. `id` is `settings.gameplay.controlScheme` (the game's default is 'helm-assist').
 * The lines say what src/data/inputBindingLabels.js binds for each scheme.
 */
export const STEERING_SCHEMES = Object.freeze([
  Object.freeze({ id: 'helm-assist', name: 'Helm Assist', line: 'The ship faces your cursor; A and D strafe.' }),
  Object.freeze({ id: 'pilot', name: 'Pilot', line: 'A and D turn the ship; the mouse aims the guns.' }),
  Object.freeze({ id: 'classic', name: 'Classic Throttle', line: 'W and S thrust forward and back; A and D turn the ship.' }),
]);
const schemeName = (settings) => {
  const id = (settings && settings.gameplay && settings.gameplay.controlScheme) || 'helm-assist';
  const hit = STEERING_SCHEMES.find((x) => x.id === id) || STEERING_SCHEMES[0];
  return hit.name;
};

/**
 * @returns {null | { el:HTMLElement, show(tab:string, settings:object):void, focusRow(row:HTMLElement):void,
 *   refreshRow(row:HTMLElement):void, changed(section:string|null, key:string, settings:object):void,
 *   listen(on:boolean, row?:HTMLElement):void, dispose():void }}
 */
export function createSettingsPreview(doc = globalThis.document) {
  if (!doc || typeof doc.createElementNS !== 'function' || typeof doc.createElement !== 'function' || !doc.head) return null;
  injectOrrery(doc);
  injectStyle(doc);
  const el = doc.createElement('section');
  el.className = 'orr-set-preview';
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.setAttribute('inert', '');

  const read = doc.createElement('header');
  read.className = 'orr-set-read';
  const kicker = doc.createElement('span');
  kicker.className = 'orr-set-read__kicker';
  const name = doc.createElement('span');
  name.className = 'orr-set-read__name';
  const line = doc.createElement('p');
  line.className = 'orr-set-read__line';
  read.append(kicker, name, line);

  const stage = doc.createElement('div');
  stage.className = 'orr-set-stage';
  const hud = buildHud(doc);
  const dial = buildDial(doc);
  stage.append(hud.el, dial.el);

  const foot = doc.createElement('p');
  foot.className = 'orr-set-foot';
  el.append(read, stage, foot);

  let tab = 'Audio';
  let settingsNow = {};
  let focusedRow = null;
  let flashTimer = 0;

  const rowParts = (row) => {
    if (!row || typeof row.querySelector !== 'function') return null;
    const labelEl = row.querySelector(':scope > label, :scope > span.k-t-body, :scope > div > .k-row__name');
    const label = labelEl ? String(labelEl.textContent || '').trim() : '';
    let val = '';
    let sub = '';
    const range = row.querySelector('input.k-range');
    const sel = row.querySelector('select');
    const pressed = row.querySelector('.k-words--row [aria-pressed="true"]');
    const bind = row.querySelector('.sf-bind-btn');
    if (range) {
      const out = range.parentElement && range.parentElement.querySelector(':scope > span');
      val = out ? out.textContent : range.value;
    } else if (sel) {
      const opt = sel.options && sel.options[sel.selectedIndex];
      val = opt ? opt.textContent : sel.value;
    } else if (pressed) {
      val = pressed.textContent;
    } else if (bind) {
      val = bind.textContent;
    } else {
      const keyEl = row.querySelector(':scope > .k-t-emph');
      val = keyEl ? keyEl.textContent : '';
      const subEl = row.querySelector('.k-row__sub');
      sub = subEl ? subEl.textContent : '';
    }
    return { label, val: String(val || '').trim(), sub, bind: !!bind, range: !!range };
  };

  const sizeStage = () => {
    // layout pixels, not the screen's: under the 1440p zoom a client rect is 1.25x the space the Cluster lays out in
    const r = { width: stage.offsetWidth || 0, height: stage.offsetHeight || 0 };
    if (!r.width || !r.height) return;
    const side = Math.max(200, Math.min(r.width, r.height));
    stage.style.setProperty('--orr-set-side', `${Math.round(side)}px`);
    stage.style.setProperty('--orr-set-k', String(Math.round((STAGE_REF_SIDE / Math.min(STAGE_REF_SIDE, side)) * 100) / 100));
    stage.style.setProperty('--orr-set-kd', String(Math.round((DL.side / Math.min(DL.side, side)) * 100) / 100));
    el.style.setProperty('--orr-set-side', `${Math.round(side)}px`);
    hud.resize(r.width, r.height);
  };
  let ro = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(sizeStage); ro.observe(stage); }

  const paintRead = (parts, { flash = false } = {}) => {
    if (!parts || !parts.label) return;
    name.textContent = parts.label;
    const effect = settingEffect(parts.label, parts.val, settingsNow) || (parts.sub ? parts.sub : '')
      || (parts.bind ? 'Press the row, then the new key. Backspace puts the default back.' : '');
    line.textContent = effect;
    if (flash && !reducedMotion()) {
      clearTimeout(flashTimer);
      name.classList.add('is-flash');
      flashTimer = setTimeout(() => name.classList.remove('is-flash'), 60);
    }
  };
  // the stick row in Controls shows its deadzone on the dial as the slider is ridden
  const deadzoneOf = (row) => {
    const range = row && row.querySelector ? row.querySelector('input.k-range') : null;
    const parts = range ? rowParts(row) : null;
    return parts && /deadzone/i.test(parts.label) ? Number(range.value) : NaN;
  };

  const paintDial = (row) => {
    const parts = row ? rowParts(row) : null;
    const scheme = schemeName(settingsNow);
    if (parts && (parts.bind || parts.range || (row && row.querySelector(':scope > .k-t-emph')))) {
      dial.set({ keyText: parts.val, verbText: parts.label, scheme });
    } else {
      dial.set({ keyText: '·', verbText: 'Choose a verb to see its key', scheme });
    }
  };

  const firstRow = () => {
    const host = el.parentElement;
    const pane = host && host.querySelector ? host.querySelector('#sf-settings-pane') : null;
    if (!pane) return null;
    const any = pane.querySelector('.k-row:not(:has(> .k-caps))');
    if (tab === 'Controls') return pane.querySelector('.k-row:has(.sf-bind-btn)') || any;
    return pane.querySelector('.k-row:has(input.k-range)') || any;
  };

  return {
    el,
    show(nextTab, settings = {}) {
      settingsNow = settings || {};
      // a page with no instrument (Audio) hides the panel; its list has the screen's width
      if (!MODE_BY_TAB[nextTab]) { tab = nextTab; el.hidden = true; el.dataset.mode = 'none'; el.dataset.tab = String(nextTab || '').toLowerCase(); focusedRow = null; return; }
      el.hidden = false;
      tab = nextTab;
      el.dataset.mode = MODE_BY_TAB[tab];
      el.dataset.tab = tab.toLowerCase();
      kicker.textContent = tab;
      foot.textContent = FOOT_BY_TAB[tab];
      hud.set(settingsNow, { tab });
      if (MODE_BY_TAB[tab] === 'hud') hud.show();
      focusedRow = null;
      const row = firstRow();
      dial.deadzone(NaN);
      name.textContent = tab;
      line.textContent = CATEGORY_LINES[tab] || '';
      if (row) {
        const first = rowParts(row);
        paintRead(first);
        hud.focusLabel(first && first.label);
      }
      paintDial(tab === 'Controls' ? row : null);
      sizeStage();
      const raf = globalThis.requestAnimationFrame;
      if (typeof raf === 'function') raf(() => sizeStage());
    },
    focusRow(row) {
      if (!row || row === focusedRow) return;
      const parts = rowParts(row);
      if (!parts || !parts.label) return;
      focusedRow = row;
      paintRead(parts);
      hud.focusLabel(parts.label);
      if (tab === 'Controls') { paintDial(row); dial.deadzone(deadzoneOf(row)); }
    },
    refreshRow(row) {
      const parts = rowParts(row);
      if (!parts || !parts.label) return;
      focusedRow = row;
      paintRead(parts, { flash: true });
      hud.focusLabel(parts.label);
      if (tab === 'Controls') { paintDial(row); dial.deadzone(deadzoneOf(row)); dial.live(); }
    },
    changed(section, key, settings = {}) {
      settingsNow = settings || settingsNow;
      hud.set(settingsNow, { tab });
      if (section === 'video' && key === 'screenShake') hud.shake(Number((settingsNow.video || {}).screenShake) / 100);
    },
    listen(on, row) {
      dial.listen(on);
      if (row && on) { const parts = rowParts(row); if (parts) dial.set({ keyText: 'Press', verbText: parts.label, scheme: schemeName(settingsNow) }); }
      if (!on && focusedRow) paintDial(focusedRow);
    },
    dispose() {
      clearTimeout(flashTimer);
      ro?.disconnect?.();
      hud.dispose(); dial.dispose();
    },
  };
}
