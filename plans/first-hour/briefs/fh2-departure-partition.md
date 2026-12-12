# Stop warming remote rooms at the Helios berth

`fh2-departure-partition` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

The enteringCeres branch in renderer.js already limits synthetic workfleet and shipbreak preloads. Keep its distinction between synthetic stock and a real visitor. The open work is to replace the separate first-frame lists with one dependency table. Build a compact per-destination dependency table from the release assets and spawn recipes. Root it in the chosen starter, livery, visible berth, traffic, effects, attachments and every actor that can enter the chase camera before the next guaranteed preparation opportunity. Compute reach from speed, zoom, jump and ability displacement. Bundle shared material variants once. Move unreachable sectors to their existing transition preparations. Fail the build on an unresolved required variant.

**Files:** `src/render/renderer.js`, `src/render/openingSubmissionPlan.js`, `src/render/openingLoadPolicy.js`, `src/render/flightProductCooker.js`, `scripts/build-place-release-assets.mjs`, `scripts/build-pack-release-assets.mjs`, `test/departure-partition.test.mjs`, `src/data/ceresWorkfleet.js` **Lane:** render

**Depends on:** None

## Done in play

At full boost or after an immediate reverse, every new silhouette has its authored finish. The Helios table contains no Foundry-only, distant boss-only or unrelated dock interior draws. Continue with a custom ship adds its actual dependencies.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · Stop warming remote rooms at the Helios berth · `node --test test/departure-partition.test.mjs`
