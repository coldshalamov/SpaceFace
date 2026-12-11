# fh2-perf-save-write-off-main-tx: autosave rotation is one worker transaction (slice 1 of fh2-perf-save-write-off-main)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3. The store job (d8c3e9bb16f, d37ef8dd0a8) landed a verified worker IndexedDB mirror.

## What the player gets
Autosaves no longer freeze the frame on the main thread when the worker store is ready.

## The work
1. In `src/save/saveBlobStore.js` and the embedded worker in `src/save/saveWorker.js` add one worker message `rotate`: given the new primary bytes (transferred gzipped ArrayBuffer), it writes the new primary, shifts the previous primary into the recovery copy and the recovery into the older copy, compares against the previous raw (skip if identical), verifies by reading back in the worker, honours the tombstone and quota rules the sync path has, and returns a receipt `{ok, generation, bytes}`.
2. In `src/save/saveSystem.js` make `_autosaveWritePrimary` (and its rotations) send `rotate` when the worker store is ready and await the receipt asynchronously; the synchronous localStorage path runs ONLY when the worker store is unavailable. Keep the quota-recovery ladder and the full-legacy-store regression test green.
3. Tests through the live autosave producer: an 8 MB fixture autosave leaves the main thread within 2 ms of work (workNowMs) when the store is ready; a worker failure falls back to the sync path and the save still lands; old-save fixtures still load.
`check:sim:quick` twice, same hash (saves do not touch the sim).

## Changed approach (12-11 P2): needs a lead design call, do not rerun as written
Terra stopped in 2.9 minutes with no code (second stop on this save-write chain). Reason: boot reconciliation treats differing legacy localStorage bytes at an equal generation as authoritative, and synchronous writers plus async mirrors can touch the same keys, so a worker-only rotation needs generation arbitration, tombstones and boot reads designed together or saves can be lost or resurrected. Lead call needed, suggested design: localStorage keeps only a small pointer record per slot `{generation, sha256, bytes, slot}` (index) and the blob lives only in the worker store; boot reads the pointer, loads the blob from the worker store, verifies sha256, and falls back once to legacy full keys (copy forward); rotation (primary to recovery to older) is a worker transaction that bumps the pointer last. The pointer write is the only main-thread storage write per autosave.

## Lead call (12-11, approved; supersedes the "needs a lead design call" note above)
Build the pointer-record design. Write the generation body (gzipped blob, sha256) into the worker store first; only then flip ONE small pointer record `{generation, sha256, bytes, slot}` per slot in localStorage, atomically (single setItem). The pointer is the only main-thread storage write per autosave. Rotation (primary to recovery to older) is a worker transaction that completes before the pointer flips. Boot reads the pointer, loads the blob from the worker store, verifies sha256; on a missing/bad pointer or blob it falls back once to the legacy full keys and copies them forward. A pointer never points at a body that is not fully written and verified. Saves must keep loading: include an old-save fixture (legacy full-key save) test and a crash-between-body-and-pointer test (boot must still load the previous generation). Do not stop at a plan: implement now.

## Split (P3, 12-11): this is slice 2
Slice 1 is `fh2-perf-save-write-off-main-tx-a` (worker `rotate` + `loadByPointer` + pointer helpers in saveBlobStore/saveWorker). This slice wires `_autosaveWritePrimary` in saveSystem.js to call `rotateGeneration` then flip the pointer, and boot to read the pointer (with the legacy full-key fallback) as the Lead call says.

## Slice 1 landed (213f29854f9) - fix inside this slice
Slice 1's worker `rotate` awaits Web Crypto (sha256) while the IndexedDB transaction is open. Real IndexedDB auto-commits a transaction that goes idle across an await of a non-IDB promise, so in a browser the read-back writes would throw TransactionInactiveError (the fake IDB in the test does not catch this). First fix that in saveWorker.js/saveBlobStore.js: hash the incoming bytes BEFORE opening the transaction, and in the transaction only do IDB requests (write, read back, compare bytes to the written bytes), no non-IDB awaits. Keep the slice-1 tests green (add one that asserts no await of a non-request promise occurs while the transaction is open, e.g. a fake IDB that auto-closes on a microtask gap). Files add: src/save/saveWorker.js, src/save/saveBlobStore.js, test/save-pointer-rotate.test.mjs.
