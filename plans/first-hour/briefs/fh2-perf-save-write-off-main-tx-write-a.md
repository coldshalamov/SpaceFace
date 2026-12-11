# fh2-perf-save-write-off-main-tx-write-a: the store and the durability check are ready for asynchronous pointer-backed writes (slice 4a)

**Lane:** sim. **Budget:** 70 minutes. **Risk tier:** 3. Two runs of the write slice stopped without code on exactly two blockers; this slice removes them, additive, no behaviour change on the default route until slice 4b.

## The work (implement now)
1. `rotateGeneration` (src/save/saveBlobStore.js + the worker in saveWorker.js): `prevGeneration` becomes a hint. If the store's current primary generation differs from it (a stale or discarded earlier rotation), rotate anyway onto `max(current)+1`, and return the real generation in the receipt. It never fails on a mismatch; it only fails on IDB errors. Update the existing slice-1 tests that asserted the stale-prevGeneration failure.
2. The durable-write check: the relay (src/core/simLaneMain.js / src/runtime/laneSimulationService.js, wherever the staged body is compared against the legacy localStorage body after a write) must accept a slot in pointer mode, i.e. when a valid pointer record exists whose sha256 matches the staged body's sha256, as durable, without requiring the legacy body to equal the staged body. Legacy slots keep today's comparison.
3. A per-slot epoch counter exposed by the save owner (`bumpSlotEpoch(slot)` called by every synchronous write and delete of that slot, `slotEpoch(slot)` read by the relay) with a unit test. Nothing consumes it yet except slice 4b.
Tests through the live relay path: a staged body whose pointer matches counts as durable; a mismatching body does not; stale prevGeneration rotates onto a new generation; a sync write bumps the epoch.
- **Files:** src/save/saveBlobStore.js, src/save/saveWorker.js, src/save/saveSystem.js, src/core/simLaneMain.js, src/runtime/laneSimulationService.js, src/runtime/simWorkerChannel.js, test/save-pointer-rotate.test.mjs, test/save-write-off-main.test.mjs, test/save-pointer-wire.test.mjs
