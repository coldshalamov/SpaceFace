# fh2-converge-standing-reds-fixed: No test is red on purpose

- **Player gets:** Swarm no longer builds Adventure survey stores, and the checks that guard the first hour are green, so a red now means a real break.
- **Feel / skill / environment:** n/a (backend). The board's rule: never accept a standing "known red".
- **Design call:** Two reds the converge judge named; the third (`floor-marks.test.mjs:1293`, 9 vs 10) belongs to the Foundry floor jobs (`fh2-feel-environment-totem-floor-read`) and is not touched here.
  - `test/ovh-04-swarm-census.test.mjs`: red since 11-28 because `src/world/adventureXp.js:150-154` creates survey stores in Swarm. The code is wrong: gate that creation on Adventure mode. Its later assertions have not run for ten days; fix any that now fail by the rule "Swarm owns no Adventure stores", with that rule in the message. If `check:sim` moves, re-record the one affected golden in the same change and say so.
  - `test/one-world-clock-check.test.mjs`: stale gate inventory. Rewrite the inventory to the clock owners that exist (`src/core/clock.js`, `src/core/presentedFrameRecord.js` if present); message: "one fixed-step clock, one alpha per frame".
- **Build:** 1. Run each test through `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <file>`. 2. Make the guard and rewrite as above. 3. Report what changed.
- **Files:** `src/world/adventureXp.js`, `test/ovh-04-swarm-census.test.mjs`, `test/one-world-clock-check.test.mjs`. **Lane:** sim
- **Deletes:** The Swarm-side survey-store creation and the stale clock inventory.
- **Done means on:** The two tests are green; a Swarm run has no Adventure survey stores.
- **Check:** node --test test/ovh-04-swarm-census.test.mjs test/one-world-clock-check.test.mjs; npm run -s check:sim.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
