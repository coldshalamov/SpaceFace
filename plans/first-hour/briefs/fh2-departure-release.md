# Ship ready-to-bind room geometry

`fh2-departure-release` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

Move deterministic material grouping, static transform flattening and vertex range packing into the existing release cook for repeated station and arena parts. Keep destructible pieces, doors, authored sockets and interactable silhouettes separately addressable. Load typed ranges directly. Validate version, hashes and bounds before binding. Remove corresponding startup rebuilds for valid products.

**Files:** `src/render/flightProductCooker.js`, `src/render/renderPackageLoader.js`, `src/render/flightRenderPackage.js`, `src/render/renderer.js`, `scripts/build-place-release-assets.mjs`, `scripts/build-pack-release-assets.mjs`, `test/departure-release.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

A release Helios station and Foundry wall preserve material groups, pivot positions and collision alignment without repeating the authoring traversal. A mismatched product has an explicit rebuild route. Compare byte size, decode time and bind time together.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · Ship ready-to-bind room geometry · `node --test test/departure-release.test.mjs`
