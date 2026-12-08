# fh2-look-bodies-dying-hull-medium-window: Medium hulls die the long throwable death; light hulls stay instant

- **Player gets:** A mid-weight enemy burns and tumbles for about a second before it ruptures, a slab you can rope.
- **Feel / skill / environment:** Feel: weight scales death. Skill: grab the wreck while it is still whole. Environment: wreckage is ammunition.
- **Design call:**
  - Advisor call 2: "small hulls die in one rupture; medium and larger get the long throwable death. This keeps the 40-chunk cap."
  - Exact change: in src/data/swarmFeelProfile.js delete `mediumBelowMassT: 80` and `mediumWindowS: 0.5` (lines ~71-72); in src/combat/lifecycle.js delete the cap branch at ~104-109. Keep `instantBelowMassT: 32`. Masses above 32 then use the law's own window with no cap: anchors give 0.8 s at mass 30, about 1.0 s at 48, 1.3 s at 80 (48, 60 and 78 ticks), up to 3.0 s for the heaviest. Light hulls (mass 32 or below) still return 0.
  - This is a sim change: every Swarm replay that kills a hull between mass 32 and 80 moves. Re-record in a private folder, run behaviour-lock check, and copy the changed .expected.json files only at commit after checking `git log -1 -- design/program/engine/replays` has not moved since recording. The floor-law job re-records the same files; this job runs after it so the two recordings are never fought over.
- **Build:**
1. Edit swarmFeelProfile.js and lifecycle.js as above.
2. Rewrite test/swarm-feel-profile.test.mjs line ~55 (it asserts the medium cap) to assert the new rule: a mass 60 hull's window equals the uncapped law value and a mass 20 hull's is 0; update test/dying-hull-window.test.mjs the same way.
3. `node scripts/engine/behaviour-lock.mjs record --dir=.devshots/lock/dying-medium` then `check --dir=.devshots/lock/dying-medium`; copy the changed expected files into design/program/engine/replays at commit.
- **Files:** src/data/swarmFeelProfile.js, src/combat/lifecycle.js, test/swarm-feel-profile.test.mjs, test/dying-hull-window.test.mjs, design/program/engine/replays/*.expected.json (only those that moved, copied at commit). **Lane:** sim
- **Deletes:** The medium cap (mediumBelowMassT, mediumWindowS and the lifecycle branch).
- **Done means on:** Always on; the first mid-weight Swarm kill after landing dies the long death.
- **Check:** node --test test/dying-hull-window.test.mjs test/swarm-feel-profile.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/dying-medium, all through own-tree.
- **Budget:** 55 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-floor-law-always-on
- **Wave:** 1
