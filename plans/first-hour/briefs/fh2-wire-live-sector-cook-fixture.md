# fh2-wire-live-sector-cook-fixture: Fix the two red live-sector-cook tests

- **Player gets:** Nothing visible; the gate stops carrying two standing reds.
- **Design call (lead, 12-11):** Tier 1. The two reds in test/live-sector-cook-owner-runtime.test.mjs predate the overnight run: the fixture lacks `heliosArrivalFraming` (read by src/render/renderer.js and src/runtime/adventureArrival.js since 716ed79761b). Update the fixture, not the code.
- **Files:** test/live-sector-cook-owner-runtime.test.mjs. **Check:** that test file green through own-tree. **Budget:** 25 minutes. **Tier:** 1.

## Added by the coordinator (12-11, BINDING)
Also fix `test/post-opening-pipeline-admission.test.mjs` (2 reds at HEAD): about line 352 it reads the source text of the deleted bloom route and expects `/unstampedVisible/`, and there is one strict-equal failure. Repoint each assertion at the live graph/residency owner if the behaviour still exists there; if it pins the deleted path, delete the assertion. Do not change game code. Files now also: test/post-opening-pipeline-admission.test.mjs.
