# fh2-content-47a-skim-reconcile: the Skim story matches a towed sample

- **Player gets:** the 47-A Skim story line fires when the sample is towed in and says it was recovered, not mined or taken.
- **Design call:** retime and reword the existing story beat in `src/systems/missionStoryOps.js`; no new beat. Depends on the sample body job.
- **Files:** `src/systems/missionStoryOps.js`, `test/47a-skim-order.test.mjs`. **Lane:** sim
- **Check:** one test on the live story op; `check:sim:quick` twice, same hash.
- **Budget:** 40 minutes.
