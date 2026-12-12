# fh2-perf-save-write-off-main-b: the synchronous autosave path is deleted (slice 2 of fh2-perf-save-write-off-main)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 3. After fh2-perf-save-write-off-main-tx.

## The work
Boot stops rescuing store-only bytes back into localStorage (the worker store is authoritative; legacy keys are read once and copied forward as already done). Delete the synchronous primary write, rotations and read-back, and the fallback that tx kept. Add the autosave hitch class to `src/core/hitchClassifier.js` and `src/core/hitchRecorder.js`. The fixture ladder, old-save fixtures and quota regression stay green.

**Files:** `src/save/saveSystem.js`, `src/core/hitchClassifier.js`, `src/core/hitchRecorder.js`, `test/save-write-off-main.test.mjs` **Lane:** sim
