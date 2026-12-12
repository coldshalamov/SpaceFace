# fh2-perf-prepare-spine-guard · Keep flight visible through an effect fault and do recovery work only on failure

Keep isolated recovery for optional stages. A single catch around the frame would let a broken effect skip the camera, the ships or the next submission on every retry. Keep one shared guard in `src/core/warnDedup.js`. Pass stable stage functions and arguments from `src/render/renderer.js`. Allocate per-label retry state only on an exception. Back off from one to thirty seconds, reset the delay on success and warn once per device or sector epoch.

Register disposal callbacks in the vendored Three context factory. Context loss cleanup reads those exact identities in `src/render/partsLibrary.js`, including callbacks with minified names. Preserve third-party listeners and the separate environment conversion callback. Remove the probe draw and the frame hooks.

Tier 3. Use `test/frame-garbage.test.mjs` and the minified renderer restore case in `test/render-package-pilots.test.mjs`. Healthy stages read no epoch or wall clock. A failed stage backs off independently and retries immediately after context restore. A cold renderer exposes its disposal listeners without a draw.

- **Files:** src/render/renderer.js, src/render/partsLibrary.js, src/core/warnDedup.js, vendor/three.module.js **Lane:** render
