// src/ui/effects/index.js — the command-deck effect layer barrel.
//
// The ONLY sanctioned home for the visual-effect grammar in
// design/revamp/COMMAND_DECK_EFFECTS_AND_GAMEPLAY_BIBLE.md §1. Screens import effect FACTORIES from
// here; effects never import screens, never import the sim, never touch THREE (view-only).
//
// Every factory has the same contract shape (shipPreviewMount precedent): its own verbs PLUS
// `setActive(bool)` (start/stop any motion — MUST stop on false) and `dispose()` (tear down DOM). Each also carries a static `cue` describing where/when it may fire and its max duration — the
// EFFECT_CUES table below is the lint surface (scripts/check-ui-effects.mjs walks it, the way
// vfxCues lints the 3D layer).
import { createRouteBeam, CUE as ROUTE_BEAM_CUE } from './routeBeam.js';
import { createMorphLabel, CUE as MORPH_LABEL_CUE } from './morphLabel.js';
import { createCommsTrace, CUE as COMMS_TRACE_CUE } from './commsTrace.js';

export { createRouteBeam } from './routeBeam.js';
export { createMorphLabel } from './morphLabel.js';
export { createCommsTrace } from './commsTrace.js';

// Shared, view-only helpers (token mapping, reduced-motion, CSS and SVG injection). Re-exported so
// screens/effects share one source of truth.
export {
  KIND_TOKEN, tokenForKind, prefersReducedMotion, ensureFxCss, svgEl, SVG_NS,
} from './effectRuntime.js';

// The registry: one row per primitive. Adding a new effect means adding a row here — and the check
// iterates this array, so a primitive that is not registered is a failing check, not a silent orphan.
export const EFFECTS = Object.freeze([
  { name: 'routeBeam', create: createRouteBeam, cue: ROUTE_BEAM_CUE },
  { name: 'morphLabel', create: createMorphLabel, cue: MORPH_LABEL_CUE },
  { name: 'commsTrace', create: createCommsTrace, cue: COMMS_TRACE_CUE },
]);

// The lint table (effect → allowed screens / triggers / max duration). Mirrors src/data/vfxCues for
// the 3D layer: a check can assert every effect declares where it fires and stays within its budget.
export const EFFECT_CUES = Object.freeze(EFFECTS.map((e) => e.cue));
