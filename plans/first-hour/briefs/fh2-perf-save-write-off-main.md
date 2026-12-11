# fh2-perf-save-write-off-main: Autosave writes through the worker store; the synchronous localStorage write and rotation path is deleted

- **Player gets:** No frozen frame at autosave: today each autosave does synchronous localStorage get, set, two rotations, index write and read-back on the main thread for saves up to 12 MB.
- **Design call:** Move the write to the existing save worker: a store module holds primary, recovery and older copies in IndexedDB (async, transferable gzipped ArrayBuffer), verify-after-write there, returns a receipt. localStorage keeps only settings and the slot index. Boot reads the new store first and falls back once to legacy localStorage keys, copying forward, so old saves keep loading (fixture ladder from 32). Keep the transaction rules (previous-raw compare, tombstone, quota). Add an autosave hitch class to the ring. sim-61 keeps the 300 s interval until this lands, then goes to 120 s.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. Earlier piece: fh2-perf-save-write-off-main-store (the worker store and boot read path). The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Rewrite _autosaveWritePrimary and the rotations over the worker store; keep the transaction rules (previous-raw compare, tombstone, quota).
2. Delete the synchronous localStorage primary, rotation and read-back path.
3. Add the autosave hitch class and the 8 MB Adventure fixture test: at most 2 ms main-thread per autosave.
- **Files:** src/save/saveSystem.js, src/core/hitchClassifier.js, src/core/hitchRecorder.js, test/save-write-off-main.test.mjs. **Lane:** sim
- **Deletes:** Synchronous localStorage primary, rotation and read-back path.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write, fh2-engine-boot-save-input-32-save-chain-fixture-ladder, fh2-engine-render-gpu-frame-split
- **Wave:** 3 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/save-write-off-main.test.mjs on an 8 MB Adventure fixture: main-thread ms in one full autosave via workNowMs.`
- Before number (source): Measured on the old path in the same test.
- Target: At most 2 ms main-thread per autosave; fixture ladder still loads.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Changed approach (12-11 P2)
Terra stopped in 3 minutes with no code: the worker store is only a mirror with per-key put/get/delete, and boot rescues store-only bytes back into localStorage, so a one-job rewrite risks stale saves. Split: fh2-perf-save-write-off-main-tx (worker-owned atomic autosave rotation, live for autosaves when the worker store is ready; legacy sync path kept only as the fallback when the worker store is unavailable) then fh2-perf-save-write-off-main-b (boot stops rescuing store-only bytes into localStorage, the sync path and read-back are deleted, hitch class, 8 MB test).
