# fh2-content-first-hour-rounds-6-9-answer-rocks: Rounds 6 to 9 each hand you the thing that beats them

- **Player gets:** The Charge, Long Shots, Breadcrumbs and Tug of War each have their answer sitting in the room: a heavy plate to hide behind, mines to throw back, a hook to pull against. Each round's question is the Kiln line on the card.
- **Feel / skill / environment:** Feel: each round is a small puzzle with an obvious tool. Skill: the round after round 5 rewards the verb you just learned, and the answer is a thing in the world, never a menu choice. Environment: loose plate, mines and the drag floor are the tools.
- **Design call:** Rounds 1 to 5 are done by `content.swarm-rounds-1-5` (one verb a round, a latchable rock in reach, a ladder test). The same contract extends to the next four rounds, with `src/data/swarmCourse.js` as the table: round 6 The Charge (straight chargers; answer: sidestep, then plough), round 7 Long Shots (twist `plate_drift`; answer: cover rocks), round 8 Breadcrumbs (twist `mine_drift`; answer: throw the mines back), round 9 Tug of War (twist null; answer: pull against the hook, then throw the tug). For each round the ladder test asserts: the cast kinds match the course row's `cast`; one named answer exists inside rope reach of the spawn (a rock of the right mass class for round 6, 7 and 9; the drifting mines for round 8); no enemy kind appears before its debut. Round 9 is the only content gap (twistId null): it gets the plain answer through the existing `seize` job words in `enemyJobs.js` and one authored heavy rock beside the spawn; no new mechanic. Every Kiln question line already exists (`swarmCourse.js` rows 6, 7, 8, 9); do not rewrite them. Skill mark: each round's clean answer is a normal kill, never a gate; the feats job stamps the hard versions.
- **Build:**
  1. Extend `test/swarm-rounds-ladder.test.mjs` (created by `content.swarm-rounds-1-5`) to rounds 6 to 9 for the Foundry and both space rooms.
  2. Where the test finds no answer in reach, add the authored rock in `src/data/swarmTeaching.js` / `src/systems/swarmCourseTwists.js` (the same two files rounds 1 to 5 use).
  3. Round 9: add the heavy rock spot beside the spawn.
  4. Remove any leftover "(0-10 s)" wording in these rows.
- **Files:** `src/data/swarmCourse.js`, `src/data/swarmCourseCast.js`, `src/data/swarmTeaching.js`, `src/systems/swarmCourseTwists.js`, `test/swarm-rounds-ladder.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm rounds 6 to 9 on the ordinary route in all three rooms.
- **Check:** `node --test test/swarm-rounds-ladder.test.mjs test/swarm-character.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check` (re-record only the swarm replays that move, and say so).
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** content.swarm-rounds-1-5, fh2-feel-swarm-curve-21, fh2-content-first-hour-room-line-variants
- **Wave:** 2
