# fh2-content-first-hour-black-line-tug: Win or lose the tug, the story goes one of two ways

- **Player gets:** Win and keep the sample at full pay; lose and the black ship takes it and you get a lead on where it went.
- **Feel / skill / environment:** Feel: stakes. Skill: the tow. Environment: the claim.
- **Design call:** Two branches in `missionStoryOps.js` on `tug:won` / `tug:lost`, tracker text for both. Win: ticket completes at full pay. Lose: ticket completes at 60% pay and opens the next lead. Neither is a fail state.
- **Build:** 1. Branch ops. 2. Tracker text for both. 3. Test both.
- **Files:** `src/systems/missionStoryOps.js`, `test/black-line-branches.test.mjs`. **Lane:** sim
- **Deletes:** the presentation-only escort op once the latch ships.
- **Done means on:** the 47-A chain.
- **Check:** `node --test test/black-line-branches.test.mjs`.
- **Budget:** 60 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-content-first-hour-black-line-latch
- **Wave:** 4
