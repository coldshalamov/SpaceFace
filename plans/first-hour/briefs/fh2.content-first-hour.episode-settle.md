# fh2-content-first-hour-episode-settle: Clearing an episode pays its posted purse and Kiln names it

- **Player gets:** The last hull of the ring goes down and the purse shown on the card lands in your credits with a receipt, and Kiln's line for that episode is spoken.
- **Feel / skill / environment:** Feel: the first real fight of Adventure pays. Skill: none gated. Environment: the hall keeps its word.
- **Design call:** The runner (`src/systems/adventureEpisodes.js`) emits `episode:cleared` and nothing in `src/` listens. The card promises "1,400 cr on completion"; the player kills the cast and is paid nothing. One listener, one pay path: the ordinary credit grant with the settle receipt that tickets already use. `row.kilnLine` is authored and validated in `src/data/adventureEpisodes.js` and read by nobody: speak it on the same event through the path that already speaks Kiln (re-find the owner with `git grep -n kilnLine -- src`; if it is not one of the files below, add it to this row). The item grant stays with its own job. No second pay path.
- **Build:**
  1. On `episode:cleared`, grant `row.rewardCr` through the ordinary credit grant and post its receipt.
  2. On `episode:cleared`, speak `row.kilnLine`.
  3. Test through the live runner: cross the ring, kill the cast, assert the credits and the spoken line.
- **Files:** `src/systems/adventureEpisodes.js`, `src/systems/missions.js`, `test/adventure-episodes.test.mjs`. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** The yard raid, cleared, on a new Adventure save.
- **Check:** own-tree `node --test test/adventure-episodes.test.mjs`; `npm run -s check:sim` (credits are simulation state).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-episode-frame, fh2-content-first-hour-yard-raid-round
- **Wave:** 4
