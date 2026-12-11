# fh2-perf-save-write-off-main-tx: autosave rotation is one worker transaction (slice 1 of fh2-perf-save-write-off-main)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3. The store job (d8c3e9bb16f, d37ef8dd0a8) landed a verified worker IndexedDB mirror.

## What the player gets
Autosaves no longer freeze the frame on the main thread when the worker store is ready.

## The work
1. In `src/save/saveBlobStore.js` and the embedded worker in `src/save/saveWorker.js` add one worker message `rotate`: given the new primary bytes (transferred gzipped ArrayBuffer), it writes the new primary, shifts the previous primary into the recovery copy and the recovery into the older copy, compares against the previous raw (skip if identical), verifies by reading back in the worker, honours the tombstone and quota rules the sync path has, and returns a receipt `{ok, generation, bytes}`.
2. In `src/save/saveSystem.js` make `_autosaveWritePrimary` (and its rotations) send `rotate` when the worker store is ready and await the receipt asynchronously; the synchronous localStorage path runs ONLY when the worker store is unavailable. Keep the quota-recovery ladder and the full-legacy-store regression test green.
3. Tests through the live autosave producer: an 8 MB fixture autosave leaves the main thread within 2 ms of work (workNowMs) when the store is ready; a worker failure falls back to the sync path and the save still lands; old-save fixtures still load.
`check:sim:quick` twice, same hash (saves do not touch the sim).
