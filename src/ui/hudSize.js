// The size the desktop flight HUD is drawn at: UI scale x HUD scale, held to what the window has room
// for. One pure module with no imports, so every reader agrees on the same number:
//   - visorHudSkin.js builds the flight CSS (the per-window floor and cap media steps) from HUD_SIZE_STEPS;
//   - settingsPreview.js sizes the settings miniature with effectiveHudSize;
//   - threatHalo.js grows the off-screen arrows' keep-clear zones with flightHudSize, and radar.js draws
//     the chart at the matching sharpness. Both run every frame and on the simulation side's telemetry
//     import, which is why this lives apart from the stylesheet module.

export const HUD_SCALE_MIN = 0.75;
export const HUD_SCALE_MAX = 1.5;
// accessibility.js applyUiScaleFromSettings clamps the saved UI scale to the same range.
const UI_SCALE_MIN = 0.75;
const UI_SCALE_MAX = 2;

// The size is held between a floor and a cap that depend on the window. The cap keeps the bottom-left
// instruments clear of the bottom-right chart. The floor stops the HUD shrinking past legible where the
// small-window fit has already made it smaller. Steps apply in order, and a later step's floor or cap
// overrides an earlier one's, the same way their media queries cascade.
// The caps were measured: each is the largest size that keeps 48 px between the two at every window
// size in its step. The instruments stop widening at 760 px (from 1617 px wide), so only wide windows
// have room past 1.3. A window wider than 16:9 (most browser windows) keeps the HUD to a 16:9 frame,
// but the chart does not narrow with that frame, so there the window's height sets the cap. Every
// height step's cap sits at or under the width step that can apply beside it, so the later rule
// winning is the same as taking the smaller cap.
// W-2 2026-12-06: below COMPACT_MAX_HEIGHT the desktop flight HUD switches to its compact layout (the
// handheld-mode answer: verb names drop to icon + key cap, the dial and hull silhouette take their size
// from the window's height, the chart shrinks to 38 % of it). The window chooses it, never a runtime
// measurement. A step's `compact` is the level: 1 below 600 px tall, 2 below 420 px tall. visorHudSkin.js
// emits it as --sf-hud-compact and builds its compact media queries from these two heights; the HUD text
// floor (HUD_TEXT_FLOOR_PX) holds at every level, so compacting shrinks geometry and drops labels only.
export const HUD_COMPACT_MAX_HEIGHT = 599;
export const HUD_COMPACT_TIGHT_MAX_HEIGHT = 419;

export const HUD_SIZE_STEPS = Object.freeze([
  Object.freeze({ floor: 0.75, cap: 1.5 }),
  Object.freeze({ maxWidth: 1879, cap: 1.4 }),
  Object.freeze({ maxWidth: 1739, cap: 1.3 }),
  Object.freeze({ maxWidth: 1599, cap: 1.2 }),
  Object.freeze({ maxWidth: 1279, maxHeight: 719, floor: 0.9, cap: 1.2 }),
  Object.freeze({ maxWidth: 1099, maxHeight: 659, floor: 1, cap: 1.12 }),
  Object.freeze({ minAspect: 1.79, maxHeight: 1059, cap: 1.4 }),
  Object.freeze({ minAspect: 1.79, maxHeight: 989, cap: 1.28 }),
  Object.freeze({ minAspect: 1.79, maxHeight: 899, cap: 1.15 }),
  Object.freeze({ minAspect: 1.79, maxHeight: 799, cap: 1.1 }),
  Object.freeze({ minAspect: 1.79, maxHeight: 599, cap: 1.08 }),
  Object.freeze({ minAspect: 1.79, maxWidth: 1599, cap: 1 }),
  Object.freeze({ maxHeight: HUD_COMPACT_MAX_HEIGHT, compact: 1 }),
  Object.freeze({ maxHeight: HUD_COMPACT_TIGHT_MAX_HEIGHT, compact: 2 }),
]);

// The flight HUD's text sizes, at the default step (size 1, Text scale 1). This is the only place a HUD
// type size is written: visorHudSkin.js reads these as CSS variables and holds no pixel size of its own.
// body/label/small are what the persistent lines read (floor: 14 px, couch distance); lead and title are
// the two larger tiers (speaker names, backlog headings). The corner groups already grow by the HUD size
// (UI scale x HUD scale, the steps above) through `scale`, so a tier is written once at the default step
// and only Text scale (--sf-text-scale) multiplies it here; multiplying by the size too would count it twice.
export const HUD_TEXT_FLOOR_PX = 14;
export const HUD_TEXT_TIERS = Object.freeze({ body: 15, label: 14, small: 14, lead: 16, title: 18 });

/** The CSS variable a tier is published as, e.g. hudTextVar('label') === 'var(--sf-hud-fs-label)'. */
export const hudTextVar = (tier) => `var(--sf-hud-fs-${tier})`;

/** Custom-property declarations for every tier: the tier's px x Text scale, never under the floor. */
export const HUD_TEXT_VARS_CSS = Object.entries(HUD_TEXT_TIERS)
  .map(([tier, px]) => `--sf-hud-fs-${tier}:max(${HUD_TEXT_FLOOR_PX}px, calc(${px}px * var(--sf-text-scale, 1)));`)
  .join(' ');

/**
 * The same tier variables for a box the HUD size scales (`scale:var(--sf-hud-size)` once the player has sized
 * the HUD, and the size can sit under 1 on a small window). The floor is divided by that scale, so the word
 * still RENDERS at HUD_TEXT_FLOOR_PX or more after the fit. The window-fit scale is the one place this is
 * decided; no element patches its own size. `sizeExpr` is the CSS expression of the box's scale.
 */
export const hudTextVarsCssFor = (sizeExpr) => Object.entries(HUD_TEXT_TIERS)
  .map(([tier, px]) => `--sf-hud-fs-${tier}:max(${HUD_TEXT_FLOOR_PX}px, calc(${HUD_TEXT_FLOOR_PX}px / ${sizeExpr}), calc(${px}px * var(--sf-text-scale, 1)));`)
  .join(' ');

/**
 * The one canvas word size for the HUD's canvases (radar dial, flight minimap). A canvas is drawn at its
 * logical size and then shown at `screenScale` (on-screen px per logical px: CSS box width / logical width,
 * times any CSS scale on it). The size returned renders at HUD_TEXT_FLOOR_PX or more once shown; canvasFont
 * additionally never goes under its own 12 px minimum.
 */
export function hudCanvasTextPx(screenScale) {
  const s = Number.isFinite(screenScale) && screenScale > 0 ? screenScale : 1;
  return HUD_TEXT_FLOOR_PX / s;
}

/** A radar box narrower than this (CSS px on screen, the phone's) shows icons and rings, not contact names. */
export const RADAR_NAMES_MIN_BOX_PX = 180;

const stepApplies = (step, width, height) => {
  if (step.minAspect != null && !(height > 0 && width / height >= step.minAspect)) return false;
  if (step.maxWidth == null && step.maxHeight == null) return true;
  return (step.maxWidth != null && width <= step.maxWidth) || (step.maxHeight != null && height <= step.maxHeight);
};

/** Pure: 0 for the ordinary desktop HUD, 1 or 2 when this window is short enough for the compact one. */
export function hudCompactLevel(width, height) {
  let level = 0;
  for (const step of HUD_SIZE_STEPS) {
    if (step.compact != null && stepApplies(step, Number(width) || 0, Number(height) || 0)) level = step.compact;
  }
  return level;
}

/** Pure: the size the flight HUD is drawn at for these settings in a window this big. */
export function effectiveHudSize(uiScale, hudScale, width, height) {
  let floor = 1;
  let cap = 1;
  for (const step of HUD_SIZE_STEPS) {
    if (!stepApplies(step, Number(width) || 0, Number(height) || 0)) continue;
    if (step.floor != null) floor = step.floor;
    if (step.cap != null) cap = step.cap;
  }
  const ui = Number(uiScale) > 0 ? Number(uiScale) : 1;
  const hud = Number(hudScale) > 0 ? Number(hudScale) : 1;
  return Math.min(cap, Math.max(floor, ui * hud));
}

/**
 * Pure and allocation-free: the size the live flight HUD is drawn at from the saved settings, clamped the
 * way accessibility.js and hudLayout.js apply them. Phone flight keeps its own geometry
 * (mobileFlightLayouts.js), so it is always 1 there.
 */
export function flightHudSize(settings, width, height, mobileFlight = false) {
  if (mobileFlight || !settings) return 1;
  const rawUi = Number(settings.uiScale);
  const ui = Number.isFinite(rawUi) ? Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, rawUi)) : 1;
  const rawHud = Number(settings.video && settings.video.hudScale);
  const hud = Number.isFinite(rawHud) ? Math.min(HUD_SCALE_MAX, Math.max(HUD_SCALE_MIN, rawHud)) : 1;
  return effectiveHudSize(ui, hud, width, height);
}
