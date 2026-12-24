// INTERLUDE — THE SECOND CLIENT (W-CANON, build_map row 537, §34.7).
// Quiet scene: a booth-broker's tally buoy rides the drift — two payers, one redaction.
// External-only — requested by the campaign interlude stepper, never rolled by planners.
// Canon text: docs/worldbuilding/story/THE-STORYLINE.md — INTERLUDE: THE SECOND CLIENT.
import { defineInterlude } from './interlude.js';

export const encounterOrder = 928;
const scene = defineInterlude({
  id: "interlude_second_client",
  title: "INTERLUDE — THE SECOND CLIENT",
  choice: { label: "Read the tally", playerLine: "Reading." },
  prop: { scanLabel: "BROKER'S TALLY BUOY — UNPOWERED", dx: 40, dz: -24, radius: 7, mass: 40 },
  hail: "A broker's tally buoy rides the drift off-Grid, still holding a dead booth's ledger.",
  timeoutLine: "The buoy tumbles on. The tally keeps itself.",
  log: [
    "TALLY: two clients paid. The first names an office — mid-sector, logistics oversight.",
    "The second client field is redacted — the same redaction glyph that sits in the co-author field of Contract 47-A.",
    "\"Two payers is good business.\" The booth heard it the eleventh time and filed it as a confession.",
  ],
  receipt: "Two payers is twice the business. The second field stayed redacted.",
});

export const { trigger, runtime } = scene;
export default scene.encounter;
