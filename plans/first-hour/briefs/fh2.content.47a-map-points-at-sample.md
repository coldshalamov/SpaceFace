# fh2-content-47a-map-points-at-sample: the chart marks the towable 47-A sample, not the old rock

- **Player gets:** the 47-A map marker and selection point at the towable sample body (landed in fh2-content-47a-sample-body), not the original field rock it replaced.
- **Design call:** change the 47-A selection resolver in `src/ui/galaxyMap.js` (around line 761) to resolve the mission's saved sample body location; no second marker.
- **Files:** `src/ui/galaxyMap.js`, `test/galaxy-map-47a-sample.test.mjs`. **Lane:** sim
- **Check:** one test through the live map model; no sim replays move.
- **Budget:** 30 minutes.
