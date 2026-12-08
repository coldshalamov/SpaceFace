# fh2-engine-boot-save-input-05-main-lane-test-host: Tests get one simulation test host that is not a shipping lane

- **Player gets:** Nothing visible; the tests stop depending on a second, page-thread simulation path, so it can be deleted.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Part c1 of the main-lane delete. R7 and TARGET D05: node tests drive the same sim host synchronously through a test host; that is a test tool, not a shipping lane. 42 test files name the main lane, `simulationRunner` or `presentationRunner`.
- Design call: `src/testing/simTestHost.js` (new) wraps the authoritative runtime for tests (the worker's own host, stepped by hand) and exposes the surface the old runner gave tests (step, advance, state, bus, input injection). This job writes it and ports these ten test files: test/sim-lane-default-selection.test.mjs, test/simulation-runner.test.mjs, test/simulation-runner-error-retry.test.mjs, test/presentation-runner.test.mjs, test/sim-worker-pump.test.mjs, test/catchup-spiral.test.mjs, test/one-frame-loop.test.mjs, test/frame-cap-loop.test.mjs, test/loop-orchestration-perf.test.mjs, test/time-effects.test.mjs. Start with `test/sim-lane-default-selection.test.mjs`, to prove the surface. Tests that pinned the old rule ("falls back to main lane") are rewritten with the new rule in their message.
- **Build:**
1. Create the test host from the worker host constructor.
2. Port the ten test files that import `simulationRunner` most directly; run them.
3. The remaining 31 files are already assigned: 16 to 05b, 15 to 05c (lists computed 12-08 in those briefs). The tests that exist only to test the deleted runners (`simulation-runner`, `simulation-runner-error-retry`, `presentation-runner`) are deleted here, not ported.
- **Files:** src/testing/simTestHost.js (new), test/sim-lane-default-selection.test.mjs, test/simulation-runner.test.mjs, test/simulation-runner-error-retry.test.mjs, test/presentation-runner.test.mjs, test/sim-worker-pump.test.mjs, test/catchup-spiral.test.mjs, test/one-frame-loop.test.mjs, test/frame-cap-loop.test.mjs, test/loop-orchestration-perf.test.mjs, test/time-effects.test.mjs. **Lane:** sim
- **Deletes:** Three tests of the runners themselves; the runners go in 05d once no test imports them.
- **Done means on:** Tests only.
- **Check:** `node --test` on the ported files; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-04-main-lane-scripts-repoint
- **Wave:** 2
