# LATCH-3 — the live latch ranker allocates nothing per frame and has one scoring formula

Seat: DeepSeek V4.1 Flash (cursor). Run AFTER LATCH-2 has landed. Commit when green (stage only your
own hunks). RECEIPT.md with RAW output.

An Opus review of src/combat/masslineTargetScoring.js (POLISH-LATCH-1, 97c8e42bac) found:
1. The ranker the live path uses (`rankMasslineIntent`, called from src/systems/tetherGameplay.js) still
   creates a few objects per in-cone candidate on every refresh. Make it allocation-free: reuse the
   per-host scratch buffers tetherGameplay already passes (`_aimFieldScratch`, `_aimAffScratch`, etc.)
   or module-level pools; results written into reused records.
2. `selectBestMasslineIntent` is used only by a test and duplicates the scoring formula, so the two can
   drift. Make the test call the live ranker and delete the duplicate (one formula).
Add a test that counts allocations indirectly (e.g. the ranker returns the same record objects across
two calls with the same candidates). Run test/polish-latch-intent.test.mjs, test/aim-01-latch-sweep.test.mjs,
test/telepathic-tether-aim.test.mjs, test/massline-latch-clutter.test.mjs and `npm run check:sim`.
