// INTERLUDE — THE SMELL TICKET (W-CANON, build_map row 537, §34.7).
// Quiet scene: the twelve-point-four-tonne catalyst grid still racked off the bay, tag on.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE SMELL TICKET.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 931;
const scene = defineInterlude({
  id: "interlude_the_smell_ticket",
  title: "INTERLUDE — THE SMELL TICKET",
  choice: { label: "Read the tag", playerLine: "Reading." },
  prop: { scanLabel: "RECYCLER CATALYST GRID — 12.4 T — RACKED", dx: 40, dz: -24, radius: 10, mass: 62 },
  hail: "A recycler catalyst grid hangs racked off the bay apron, and the tag is still on it.",
  timeoutLine: "The grid sits. The ticket stays closed.",
  log: [
    "TAG: RECEIVED YEAR 3 / INSTALL PENDING. ISSUED YEAR 17 — WEEK OF 47-A.",
    "Bay maintenance queue, ticket 88,214: the new air smelled faintly of machine oil. Duration: one week. Status: CLOSED — NO ACTION REQUIRED.",
    "Forty thousand people breathing chalk for the fourteenth consecutive year. The form was correct. The form had always been correct.",
  ],
  receipt: "Ticket 88,214. CLOSED — NO ACTION REQUIRED. The form was correct.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
