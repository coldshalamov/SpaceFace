# fh2-converge-transport-switch-arms-delete: The worker has one reply path

- **Player gets:** Nothing changes; the lean worker transport is already the only one players run. The old reply/ACK arms and the transport switch go, so there is no second protocol to freeze the world through.
- **Feel / skill / environment:** Feel: the freeze protocol (the owner's #1) cannot come back through a dormant arm. n/a otherwise.
- **Design call:** Converge packet D-S5 / built-but-off #1 (switch half; the third-feed removal is engine work). `TRANSPORT_LEAN_DEFAULT = true` (`src/core/renderTable.js:40`) has no reader that needs it off. Delete it, the non-lean arm of every `lean.enabled` branch in `wholeSimBrowserWorker.js`, the `else leanReady` arm (`simLaneMain.js:~1796`), the roughly 35 constant `workerClockMode` tests, and `renderTable.js:39-40`. Do not touch the three feeds (the engine-sim jobs own them).
- **Build:** 1. Grep `TRANSPORT_LEAN_DEFAULT|lean\.enabled|workerClockMode`. This is the first of four jobs that write `laneSimulationService.js`/`simLaneMain.js` (order: transport, legacy-profile, legacy-backends, camera-shake-event). 2. Make the lean arm unconditional; delete the rest. 3. Rewrite `lean-transport-*` tests that drove the legacy reply ("there is one transport").
- **Files:** `src/core/wholeSimBrowserWorker.js` (dirty in the tree: take only your hunks), `src/core/simLaneMain.js`, `src/core/renderTable.js`, `test/lean-transport-facade.test.mjs`, `test/lean-transport-fail-loud.test.mjs`, `test/lean-transport-ring.test.mjs`, `test/lean-transport-table.test.mjs`, `test/lean-transport-worker.test.mjs`. **Lane:** sim
- **Deletes:** The transport switch and legacy reply arms.
- **Done means on:** A normal launch uses the lean transport with no switch to find.
- **Check:** npm run -s check:sim (exact); node --test on the five lean-transport test files; node scripts/engine/behaviour-lock.mjs check.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-main-lane-delete, fh2-engine-render-facade-copy-delete, fh2-engine-boot-save-input-06a-worker-urls-to-core
- **Wave:** 3
