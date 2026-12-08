# fh2-feel-swarm-curve-12: The seven room legendaries become rare cards

- **Rebased on b5d7be239e3:** The hand is dealt by _drawPilotCards in src/systems/runSession.js (b5d7be239e3: rank-up slot, partner rule, weighted wild slot); the legendary replaces the wild slot there. There is no table to extend. SWARM_WEAPON_LEVELS_ON_SALE (survivalDraft.js) goes in job 09c, so the Bench legendary rows are the only survivalDraft edit here.
- **Player gets:** A glowing rare card sometimes appears in the hand: Domino, Graviton Heart, Volatile Hulls, Bumper Walls, Second Sun, Chain Feeder or Echo.
- **Feel / skill / environment:** Feel: a run-bending moment. Skill: a build that already stacks the right primitives gets the most from it. Environment: most of the seven are room rules (walls, gravity, chains), so the room becomes the weapon.
- **Design call:**
  - Advisor call 1: legendaries move into the hand, at most one per hand, from about level 6.
  - Deal rule, exact: rounds 1-5 never offer one; the round-5 boss hand always carries one (job 34); from round 6, each hand has a 1-in-3 chance of replacing the wild slot with a legendary you do not hold; held once per run. By the job-19 ramp round 6 is level 9, so the first self-dealt legendary lands about a third of the way to god mode.
  - Card face: job 05 owns the rare frame; this job depends on it.
- **Build:**
1. swarmLegendaries.js deals through the wild slot on state.rng.
2. swarmDraft.js and systems/survivalDraft.js: delete the Bench legendary rows and any survivalDraft read of swarmLegendaries that sold them.
3. Test: never twice, never in rounds 1-5 except the boss hand, at most one per hand.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/swarmLegendaries.js, src/data/swarmDraft.js, src/systems/survivalDraft.js, src/systems/runSession.js, test/swarm-hand.test.mjs. **Lane:** sim
- **Deletes:** The Bench legendary rows.
- **Done means on:** A rare card appears from round 6. No flag.
- **Check:** node --test test/swarm-hand.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-09b, fh2-feel-swarm-curve-05
- **Wave:** 3
