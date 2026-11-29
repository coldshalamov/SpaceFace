# STALE-TESTS-1 — two stale truths left by the snapshot

Seat: DeepSeek V4.1 Flash (cursor). Small and exact. Commit when green (stage exact paths only).
RECEIPT.md with RAW output.

1. test/scene-graph-freeze.test.mjs ~131 pins the old `renderAndCaptureList( scene, camera )` signature
   in vendor/three.module.js. The vendor patch changed capture/replay to per-call requests (see the
   patch index at the top of vendor/three.module.js). Update the regex to the current signature so the
   test checks the same property it meant to (that capture is reachable and the scene graph freeze
   still holds). Run: `node --test test/scene-graph-freeze.test.mjs` and paste the summary.
2. ARCHITECTURE.md says three.js r184 at ~145 (correct: `REVISION` in vendor three.core.js) and r0.160
   at ~834. Make ~834 say r184 (with the vendored-patches note pointing at the index at the top of
   vendor/three.module.js).
3. test/ship-stats.test.mjs ~119-136 "Firepower ignores the phantom starter gun and counts every damaging
   mount" now fails: "Thermal Cooker adds damage (got 43.5)". Commit be1431f0c2 (SWARM-TUNE-1) gave the
   thermal_cooker a real heat budget and ~45 DPS on purpose. Read the test: if it pins the old DPS
   number or a threshold derived from it, rewrite the expectation from the gun's current data (not a
   magic number) with the new rule in the message; if the firepower calculation itself mis-counts the
   gun, fix src/systems/shipCapabilities.js instead. Run `node --test test/ship-stats.test.mjs`.
