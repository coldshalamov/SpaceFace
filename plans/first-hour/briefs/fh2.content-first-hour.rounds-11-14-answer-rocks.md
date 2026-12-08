# fh2-content-first-hour-rounds-11-14-answer-rocks: Rounds 11 to 14 stay readable once your build is loud

- **Player gets:** The Umbrella, Delivery, Lights Out and Pinned Down each keep one clear thing to do while your shots fill the screen: strip the Warden's shield, cut the container, follow the lane lights, keep throwing while they pin your toys.
- **Feel / skill / environment:** Feel: the first rounds where the build is already loud and the room still has a rule. Skill: the answer is the verb, not the stat; a god build that ignores the rule still loses to it. Environment: loose plate, shutters and lane lights carry the rule.
- **Design call:** Same contract as `fh2-content-first-hour-rounds-6-9-answer-rocks`, applied to `swarmCourse.js` rows 11 to 14. Round 11 The Umbrella (twist null; answer: kill the Warden and the rest go bare; the Warden's shield job is `wall`, answer words from `enemyJobs.js`), round 12 Delivery (twist `delivery`), round 13 Lights Out (twist `lights_out`; the lane lights must stay readable under the louder bolts: read `rc.readability-caps`/`fh2-feel-verbs-godmode-readability` for the cap and never lower a bolt for it), round 14 Pinned Down (twist null; answer: keep throwing, free your pinned toys by killing the pinner; the pinner is the `deny`-job kind). For each round the ladder test asserts a named answer inside rope reach, the cast matches the row, and the round's rule survives at a held-rank total of 12 (the test fakes a run with twelve ranks on the table from `fh2-feel-swarm-curve-01`): no kind of the cast is one-shot by the base gun alone at the champion's tier, so the verb still matters. No new mechanic, no new twist id.
- **Build:**
  1. Extend the ladder test to rounds 11 to 14 in all three rooms with the twelve-rank fake.
  2. Fill any missing answer rock or plate from the authored rock list used by `fh2-content-first-hour-rounds-6-9-answer-rocks`.
  3. Set `warden_escort` `hull` from 300 to 420 in `src/data/enemies.js` (shield 110 and armor 90 stay): at twelve ranks the old 300 hull falls inside one volley and the round-11 answer (strip the dome, then kill it) would not be a choice. The ladder test asserts `hull >= 420` and that the round-11 Warden survives one base-gun volley at the twelve-rank fake.
- **Files:** `src/data/swarmCourse.js`, `src/data/swarmCourseCast.js`, `src/data/swarmTeaching.js`, `src/systems/swarmCourseTwists.js`, `src/data/enemies.js`, `test/swarm-rounds-ladder.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm rounds 11 to 14 on the ordinary route.
- **Check:** `node --test test/swarm-rounds-ladder.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check` (re-record what moves).
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-rounds-6-9-answer-rocks, fh2-feel-swarm-curve-01, fh2-feel-swarm-curve-16
- **Wave:** 3
