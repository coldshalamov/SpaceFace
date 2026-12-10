# fh2-u-journey-acts: Adventure is told in acts: the mission board steers you along the story spine

- **Player gets:** The board offers work in an order that reads as one arc (Act I, Act II...), so the long journey has a shape instead of being a pile of jobs.
- **Design call:** A thin steering layer over the spine, beats and sectors that already exist: arrangement, not new lore. The board weights offers that advance the current act and shows the act name once on the board header. Nothing is locked: other jobs stay available.
- **Build:**
  1. In src/story/campaign47a/storySpine.js expose currentAct(state).
  2. In src/systems/missions.js weight the board toward the current act and tag the header.
  3. Add test/u-journey-acts.test.mjs: an act-advancing offer ranks above a neutral one; nothing is hidden.
- **Files:** src/story/campaign47a/storySpine.js, src/systems/missions.js, test/u-journey-acts.test.mjs. **Lane:** sim.
- **Done means on:** A normal save shows the current act on the board and act jobs first. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-journey-acts.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** none
