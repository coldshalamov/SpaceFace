# fh2-perf-save-write-off-main-store: A save-worker IndexedDB store with receipts; boot reads it first and falls back once to legacy localStorage

- **Player gets:** Old saves keep loading from the new store layout with no loss; the write path follows in the next piece.
- **Design call:** A store module in the existing save worker holds primary, recovery and older copies in IndexedDB (async, transferable gzipped ArrayBuffer), verify-after-write there, returns a receipt. Boot reads the new store first and falls back once to legacy localStorage keys, copying forward (fixture ladder from 32). localStorage keeps only settings and the slot index. This job is one piece of fh2-perf-save-write-off-main, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-save-write-off-main.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Worker store module and receipt protocol.
2. Boot read path: new store first, legacy fallback with copy-forward.
3. Test with the fixture ladder from fh2-engine-boot-save-input-32.
- **Files:** src/save/saveWorker.js, src/save/saveBlobStore.js, src/save/saveSystem.js, test/save-write-off-main.test.mjs. **Lane:** sim
- **Deletes:** Nothing yet (the synchronous write path is deleted by the final piece).
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write, fh2-engine-boot-save-input-32-save-chain-fixture-ladder, fh2-engine-render-gpu-frame-split
- **Wave:** 3 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/save-write-off-main.test.mjs on an 8 MB Adventure fixture`
- Before number (source): Boot read from the old and new layouts, once before.
- Target: Fixture ladder still loads; receipt returned; no data loss on legacy copy-forward.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
