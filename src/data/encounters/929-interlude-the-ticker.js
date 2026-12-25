// INTERLUDE — THE TICKER (W-CANON, build_map row 537, §34.7).
// Quiet scene: a market relay pylon prices the news the player made — no names, just numbers.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE TICKER.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 929;
const scene = defineInterlude({
  id: "interlude_the_ticker",
  title: "INTERLUDE — THE TICKER",
  choice: { label: "Read the tape", playerLine: "Reading." },
  prop: { scanLabel: "EXCHANGE RELAY PYLON — TAPE RUNNING", dx: 40, dz: -24, radius: 7, mass: 40 },
  hail: "An exchange relay pylon hangs at the lane edge, still spooling the Meridian tape.",
  timeoutLine: "The tape keeps spooling. The market does not wait for readers.",
  log: [
    "ATMO TOKEN (PIT-LINKED) +2.1% — [INDEX DECLINE, SECTOR 0]",
    "SILT FUTURES, Q+1 -0.4% — [LANE SECURITY PREMIUM EASED — B2 CORRIDOR]",
    "CLEAR AIR INDEX, SECTOR 0 — FLOOR — [VIABILITY REVIEW: CONTINUING]. The market moved on news the player made. Nobody knew the player's name. The market knew.",
  ],
  receipt: "The market moved on news the player made. The market knew.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
