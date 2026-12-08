# fh2-engine-boot-save-input-04-main-lane-scripts-repoint: Every script and launcher asks for the worker simulation, the only one that ships

- **Player gets:** Nothing visible; no probe or launcher can ask for the page-thread simulation any more.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Part B of the main-lane delete (part A is `fh2-engine-render-main-lane-delete`; tests follow in 05, 05b, 05c; the runners and the selector itself are deleted in 05d, after the tests have moved, so the tree is never red in between).
- This job only repoints and deletes SCRIPTS. Every script that asks for the main lane (`simLane: 'main'`, `SPACEFACE_SIM_LANE`, `simLane=main`, `sf.simLane`) asks for the worker lane instead; a script that existed only to exercise the main lane is deleted. The selector in `src/core/simLaneMain.js` and `src/main.js` is NOT touched here.
- The work list is computed (HEAD, 12-08): electron/main.cjs, electron/preload.cjs, scripts/capture-ui-matrix.mjs, scripts/check-bar-mission-readiness-live.mjs, scripts/check-hud-readability-live.mjs, scripts/check-market-first-loop-runtime.mjs, scripts/check-mission-accept-handoff-runtime.mjs, scripts/check-mission-cargo-loading-runtime.mjs, scripts/check-mission-log-map-runtime.mjs, scripts/check-station-ui-temporal-stability.mjs, scripts/fleet/looks/beat-shots.mjs, scripts/fleet/looks/throw-armed-shot.mjs, scripts/fleet/looks/throw-fixture.mjs, scripts/fleet/looks/d*-route.mjs, scripts/lib/releaseSoakProbe.mjs, scripts/lib/stationHandoffDiagnostics.mjs, scripts/probe-asteroid-appear.mjs, scripts/probe-black-flag.mjs, scripts/probe-lane-crash.mjs, scripts/probe-pro-five-blackbox.mjs, scripts/probe-pro-five-glasswake.mjs, scripts/probe-pro-five-kinetic.mjs, scripts/probe-pro-five-switchback.mjs, scripts/probe-pro-five-towjaw.mjs, scripts/probe-runtime-continue-electron.mjs, scripts/probe-smooth-electron.mjs, scripts/probe-world-motion.mjs, scripts/ui-grammar-surfaces.mjs.
- **Build:**
1. For each file in the work list, repoint to the worker lane or delete it if it only drove the main lane (`probe-lane-crash.mjs` is the likely delete).
2. Re-run the grep from the design call over scripts and electron: it prints nothing.
3. `node --check` on every edited script; `npm run -s check:sim` exact.
- **Files:** electron/main.cjs, electron/preload.cjs, scripts/capture-ui-matrix.mjs, scripts/check-bar-mission-readiness-live.mjs, scripts/check-hud-readability-live.mjs, scripts/check-market-first-loop-runtime.mjs, scripts/check-mission-accept-handoff-runtime.mjs, scripts/check-mission-cargo-loading-runtime.mjs, scripts/check-mission-log-map-runtime.mjs, scripts/check-station-ui-temporal-stability.mjs, scripts/fleet/looks/beat-shots.mjs, scripts/fleet/looks/throw-armed-shot.mjs, scripts/fleet/looks/throw-fixture.mjs, scripts/fleet/looks/d*-route.mjs, scripts/lib/releaseSoakProbe.mjs, scripts/lib/stationHandoffDiagnostics.mjs, scripts/probe-asteroid-appear.mjs, scripts/probe-black-flag.mjs, scripts/probe-lane-crash.mjs, scripts/probe-pro-five-blackbox.mjs, scripts/probe-pro-five-glasswake.mjs, scripts/probe-pro-five-kinetic.mjs, scripts/probe-pro-five-switchback.mjs, scripts/probe-pro-five-towjaw.mjs, scripts/probe-runtime-continue-electron.mjs, scripts/probe-smooth-electron.mjs, scripts/probe-world-motion.mjs, scripts/ui-grammar-surfaces.mjs. **Lane:** assets
- **Deletes:** The scripts that only drove the main lane and every script-side request for it.
- **Done means on:** The only route.
- **Check:** `node --check` on every edited script; `npm run -s check:sim` exact.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-render-main-lane-delete
- **Wave:** 2
