# LOOP-BREAKS — the two game loops must not strand the player

The newest .devshots/fleet/runs/NEON-LOOP.neon2.*/RECEIPT.md lists eight breaks found by reading code only. A stopped earlier
run may have left partial edits in src/ui/uiRoot.js and test/swarm-cash-out-crosses-worker.test.mjs: check git diff and finish them.
For each break, in order: try to disprove it; if real, reproduce it with a test through the live route (the worker boundary
and the real screen code, never by setting the field by hand), watch it fail, fix the cause, watch it pass. The simulation
runs in a worker and the page forwards only events listed in src/core/mainToSimEventSurface.js: check sibling intents too.
Question the design as you go: if a break comes from a bad structure, fix the structure and say so in your receipt.

Changes: src/core/mainToSimEventSurface.js, scripts/lib/eventSurfaceCensus.mjs, src/ui/screens/crucible.js, src/ui/input.js,
src/core/physics.js, src/ui/uiRoot.js, src/ui/screens/pause.js, new or existing tests
Number: each real break has a test that failed before and passes after
Budget: 70 minutes

Run tests only through node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>, one set at a time. No game or browser
boots, no builds, do not commit, never git restore/reset/stash/clean. Keep line endings. One command at a time, no
parallel subagents: the laptop is fragile. Write your receipt to the RECEIPT.md path the runner gives you.
