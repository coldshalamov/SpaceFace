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
