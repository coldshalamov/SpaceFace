// INTERLUDE — THE DRAWER (W-CANON, build_map row 537, §34.7).
// Quiet scene: a records crate rides the annex drift — the drawer the system never locked.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE DRAWER.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 930;
const scene = defineInterlude({
  id: "interlude_the_drawer",
  title: "INTERLUDE — THE DRAWER",
  choice: { label: "Open the drawer", playerLine: "Opening." },
  prop: { scanLabel: "RECORDS CRATE — ADMINISTRATIVE / UNLOCKED", dx: 40, dz: -24, radius: 8, mass: 44 },
  hail: "A records crate rides the annex drift. Yellowed tape, a code for a label, no lock — locking it would have admitted it held something.",
  timeoutLine: "The crate drifts on, unopened. The system's theory of concealment holds.",
  log: [
    "Inside: berth-fee chits nineteen years deep, and initials — one per REG 44-C second fine, seventeen years of them, each one correct.",
    "Inside: the moisture-loss column, and one entry in year 3 in a different hand.",
    "It held everything, and it weighed 0.01 tonnes by the manifest's own rounding. File it where anyone can find it, and arrange for no one to have the time.",
  ],
  receipt: "The drawer held everything. It weighed 0.01 tonnes.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
