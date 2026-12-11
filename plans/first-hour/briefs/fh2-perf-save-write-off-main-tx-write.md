# fh2-perf-save-write-off-main-tx-write: autosave bytes go to the worker generation store and one pointer record (slice 4)

**Lane:** sim. **Budget:** 120 minutes. **Risk tier:** 3. After tx-wire (boot and Continue read the pointer). Read the Lead call in `fh2-perf-save-write-off-main-tx.md` and the route findings in `fh2-perf-save-write-off-main-tx-wire.md`.

## The work (implement now)
In the host that applies staged storage writes (src/core/simLaneMain.js, src/runtime/laneSimulationService.js; the sim worker's autosave arrives there as staged localStorage writes), route the primary body AND its recovery/older rotation writes to `rotateGeneration` (transferred bytes), then on the ok receipt write only the small pointer record and acknowledge the stage as durable. Store unavailable or receipt failure: today's full localStorage write, unchanged. Synchronous saves and deletes: delete removes the pointer first, then the bodies; a manual save keeps its full keys. A crash after the body but before the pointer leaves the previous generation loadable (the read side verifies sha). Tests through the live staged-write path: an 8 MB autosave leaves the main thread with only a pointer-sized localStorage write; Continue loads it identical; store failure falls back and the save lands; delete then boot shows no resurrected save.
- **Files:** src/save/saveSystem.js, src/save/saveBlobStore.js, src/save/saveWorker.js, src/runtime/laneSimulationService.js, src/core/simLaneMain.js, src/runtime/simWorkerChannel.js, test/save-write-off-main.test.mjs, test/save-pointer-wire.test.mjs

## Design call (P3, 12-11, after the first no-code stop): decisions, not questions
The paced writer emits older backup, recovery, primary and durability-check replies separately and the main-thread relay applies each. Settled:
1. **Per slot, pointer mode turns on at the first successful pointer-backed autosave.** Until then everything is today's path.
2. **Intercept the primary body at the main-thread relay.** Hand its bytes to `rotateGeneration` (the store rotates its own primary/recovery/older generations). On an ok receipt write the pointer record, THEN reply the durable ack for the primary. Receipt failure or store unavailable: today's full localStorage write for that body, pointer untouched.
3. **Backup and recovery legacy writes for a slot in pointer mode are dropped** (the store's recovery and older generations replace them). On the first pointer-backed save, the legacy recovery/backup keys for that slot stay in place until the pointer write succeeds, and are removed after it (this is the transition that preserves the previous history).
4. **Epoch guard:** a per-slot counter bumps on any synchronous write or delete of that slot. A rotation receipt that returns with an older epoch is discarded (no pointer write; the orphan body is harmless and the next rotate overwrites the stale generation) and the autosave is treated as failed so the next tick retries.
5. **Delete:** remove the pointer first, then the store bodies, then legacy keys; boot with no pointer and no legacy keys shows no save.
Take it in this order and commit after each: (a) primary interception with fallback and epoch guard, (b) drop of legacy recovery/backup in pointer mode with the transition, (c) delete. Each commit keeps the tests green; only the final commit carries the job tag. Implement now.

## Split (P3): slice 4a first
Blockers named by the second stop (the relay's legacy-body durability check, and the stale-prevGeneration failure in `rotateGeneration`) are removed by `fh2-perf-save-write-off-main-tx-write-a`. This job is slice 4b: the interception, drop of legacy recovery/backup in pointer mode, and delete, per the Design call above, using the epoch API and tolerant rotate from 4a.
