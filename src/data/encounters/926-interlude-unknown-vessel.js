// INTERLUDE — THE UNKNOWN VESSEL (W-CANON, build_map row 537, §34.7).
// Quiet scene: the hull-spotter's buoy on the 47-A lane still holds the Cycle 17 log.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE UNKNOWN VESSEL.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 926;
const scene = defineInterlude({
  id: "interlude_unknown_vessel",
  title: "INTERLUDE — THE UNKNOWN VESSEL",
  choice: { label: "Read the log", playerLine: "Reading." },
  prop: { scanLabel: "HULL-SPOTTER BUOY — S4", dx: 40, dz: -24, radius: 7, mass: 40 },
  hail: "A hull-spotter's buoy still broadcasts on the 47-A lane. Its log is a cycle old.",
  timeoutLine: "The buoy keeps its loop. The log waits for another pass.",
  log: [
    "SPOTTER LOG / S4 / CYCLE 17 — UNKNOWN HULL. NO REGISTRY. NO TRANSPONDER ECHO.",
    "DEPARTED THE 47-A INTERCEPT WINDOW FOUR MINUTES AFTER CARGO DRONE 03.",
    "IT DID NOT RUN. IT LEFT. Whoever it was had not been hunting — they had been confirming the bait was loaded.",
  ],
  receipt: "The buoy kept the number. IT DID NOT RUN. IT LEFT.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
