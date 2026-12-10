# fh2-feel-environment-foundry-first-frame: Round 1 opens with Wasps in view and the coil beside you

- **Player gets:** The first frame of Swarm round 1 in the Foundry shows your ship, a loose rock in rope reach, the crackling Arc Coil at screen-left and the first three Wasps already coming in over the plate, so the room reads as a factory with a fight in it, not an empty warehouse.
- **Feel / skill / environment:** Feel: something is happening before you touch a key. Skill: the first throw is available at once (rock, Wasp, coil all in one frame). Environment: the room hands you the weapon (the coil, from `fh2-feel-environment-totems-on`) and the targets.
- **Design call:**
  - Dossier 03 weak point: the first frame has no enemy on screen ("Wasp x3 290 m") and no machine in view. Round 1 stays machine-free on purpose (`swarmCourse.js` comment: the first lesson is only ship, pack and loose rock; `gameplay.swarm-room-plan`), so the machine in the first frame is the Arc Coil (an object, not a cycling hazard) and the existing hall furniture; no cycling machine is added to round 1. That is a design call, not a gap.
  - The first group (3 Wasps, `entrance: { gateIndex: 0, atTick: 0 }`) arrives at a distance of 650 WU from the pilot along the gate bearing instead of the gate-spawn distance, so they are on screen at spawn; the remaining seven stay owed to the opening beat and use the gate as authored. `survivalWave.js` already reads `entry.distance` (about line 1301); carry an `entrance.distance` field from the composer into that entry.
  - Crates and walls in worn steel with stencils and spray tags belong to `rc.foundry-kit-art` and `rc.foundry-deck-art` (already launched); this job does not touch them.
- **Build:**
  1. Add `distance: 650` to the first group of round 1 in `swarmCourseCast.js` and let the encounter composer pass an `entrance.distance` through to the wave owner's entry.
  2. Test (`test/swarm-first-frame.test.mjs`, new): in a Foundry round-1 world at tick 0 the three Wasps are within 700 WU of the pilot, the other seven are not yet spawned, a rock is within 350 WU, the coil spot is within 350 WU, and two runs digest identically.
  3. Name every replay that moves (swarm replays); adventure exact. The lead re-records them with the totem batch.
- **Files:** `src/data/swarmCourseCast.js`, `src/systems/survivalWave.js`, `test/swarm-first-frame.test.mjs` (new), `design/program/engine/replays`. Read only: `src/data/swarmCourse.js`, `src/data/encounterComposer.js`. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every Foundry Swarm run opens with Wasps in the first frame. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/swarm-first-frame.test.mjs test/swarm-course*.test.mjs; npm run -s check:sim (swarm replays may move; name them; adventure exact). Never a game boot.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totems-on, content.swarm-rounds-1-5
- **Wave:** 1

Absorbs `fh2-content-first-hour-round1-first-frame` (same Round 1 opening). Also carry the tighter Swarm zoom already ruled for the round-1 camera and one latchable rock at about 150 WU from the player. No cycling machine is added to round 1; the coil is the machine in frame. Its brief is deleted.

## Changed approach
- Second attempt (d030d19adae, reverted 09:55) set distance 650 on the cast, but the gatehouse bay seating (FOUNDRY-HALL-1) still places round-1 arrivals, so the player saw no change and the plan hash moved. 600 and 650 are both off-screen at normal zoom.
- Next: the lead decides whether the gatehouse reveal stays; only then change the entrance, together with the round-1 zoom job.
