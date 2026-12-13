# Keep the simulation worker independent of the browser presentation

`fh2-engine-boot-save-input-14-worker-closure-no-ui-render` · Risk 3

Both doors use `src/core/wholeSimBrowserWorker.js` and `src/runtime/laneSimulationService.js`. Keep the full simulation registry. Import shared data and calculations directly. The worker must start without a document import map, input overlay, screen, graphics factory or sound player.

`test/worker-closure.test.mjs` walks static edges before tree shaking and prints the first path into forbidden code. The exceptions name shared rules, controls, read models and event owners. The flight projection belongs in `src/presentation/flightOverheadMath.js`. Camera and wake code consume it separately so the worker does not pull the wake renderer through the flight policy.

Run `node --test test/worker-closure.test.mjs test/flight-overhead-cues.test.mjs` locally and share the batch simulation replay. A smaller closure does not establish a startup time.
