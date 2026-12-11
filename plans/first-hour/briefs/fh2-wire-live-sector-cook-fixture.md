# fh2-wire-live-sector-cook-fixture: Fix the two red live-sector-cook tests

- **Player gets:** Nothing visible; the gate stops carrying two standing reds.
- **Design call (lead, 12-11):** Tier 1. The two reds in test/live-sector-cook-owner-runtime.test.mjs predate the overnight run: the fixture lacks `heliosArrivalFraming` (read by src/render/renderer.js and src/runtime/adventureArrival.js since 716ed79761b). Update the fixture, not the code.
- **Files:** test/live-sector-cook-owner-runtime.test.mjs. **Check:** that test file green through own-tree. **Budget:** 25 minutes. **Tier:** 1.
