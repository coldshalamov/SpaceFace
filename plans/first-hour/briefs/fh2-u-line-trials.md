# fh2-u-line-trials: Line Trials: swing-only timed courses with medals

- **Player gets:** Three timed courses that can only be flown fast by swinging on the Line. Bronze, silver and gold medals, instant retry. It is the rope's 100-hour skill curve.
- **Design call:** Reuse the race board and its medal records; a Line Trial is a course whose gates are spaced beyond thrust speed and whose anchors are posts you can rope (Pin posts). Flight feel is identical in both doors. First slice: three courses, medals saved, listed beside the Swarm door.
- **Build:**
  1. New src/data/lineTrials.js with three course tables (gates, anchors, medal times).
  2. Extend src/ui/screens/raceBoard.js with a Trials tab that runs a course and records medals through the existing record path.
  3. Add test/u-line-trials.test.mjs: a course loads; a time maps to the right medal.
- **Files:** src/data/lineTrials.js, src/ui/screens/raceBoard.js, test/u-line-trials.test.mjs. **Lane:** screens.
- **Done means on:** Three Line Trials can be flown and medalled in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-line-trials.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
