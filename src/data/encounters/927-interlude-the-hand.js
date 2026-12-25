// INTERLUDE — THE HAND (W-CANON, build_map row 537, §34.7).
// Quiet scene: Ivo's maintenance skiff works the bulkhead; the wall comes back.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE HAND.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 927;
const scene = defineInterlude({
  id: "interlude_the_hand",
  title: "INTERLUDE — THE HAND",
  choice: { label: "Watch the work", playerLine: "Watching." },
  skiff: "PIT MAINTENANCE — IVO",
  prop: { scanLabel: "BULKHEAD PANEL — WET PAINT", dx: 54, dz: -28, radius: 8, mass: 48 },
  hail: "A maintenance skiff works the pit-side bulkheads, third shift. The manifest calls the hull Ivo.",
  timeoutLine: "The skiff moves to the next panel. The shift log stays a single sentence.",
  log: [
    "Shift log, four years, every page: BULKHEAD 4. PAINT. WALL WAS CLEAN AT START OF SHIFT.",
    "He never writes the second sentence. The wall was not clean at the end of it.",
    "The paint is a filing. The wall is a record. You watch, and the wall comes back.",
  ],
  receipt: "BULKHEAD 4. PAINT. The wall comes back.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
