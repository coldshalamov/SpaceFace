# fh2-perf-program-table-gate: Late-link compile sites are retired and read-proof fails on any late compile or pop-in

- **Player gets:** No shader compiles during a fight; each one costs 220-460 ms on hardware GL. Merges the program-budget ratchet job.
- **Design call:** programKeyTable(needSet,{shadows}) (programCanon.js:597) is built and called only by a test. Make the opening veil compile exactly that list (issue all, await all, through the post route the live frame uses), per preset and door, and fail the build when a live material falls outside it. Fold in program-budget.json (ceiling only lowers; the live set is 166-300 programs against a budget of 40). read-proof exits non-zero when drawMisses.lateCompile or popIn is above zero. Retire late-link sites by construction: renderer.js:20040-20110 late re-sweep, :13026 drainAfterPresentCompile, floorMarks.js:1638, gasVolumeField.js:87, renderUpdatePhase.js:146. New feel materials become table rows or fail the test.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. Earlier piece: fh2-perf-program-table-veil-feed. The late-link files (renderer.js, gasVolumeField.js, renderUpdatePhase.js) were missing from the old Files line and are added here. The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Retire the late-link sites: renderer.js late re-sweep (about :20040-20110) and drainAfterPresentCompile (about :13026), floorMarks.js:1638, gasVolumeField.js:87, renderUpdatePhase.js:146; new feel materials become table rows or fail the test.
2. Add the read-proof exit rule: non-zero when drawMisses.lateCompile or popIn is above zero.
- **Files:** src/render/renderer.js, src/render/floorMarks.js, src/render/gasVolumeField.js, src/render/renderUpdatePhase.js, scripts/engine/read-proof.mjs, test/render-program-trace.test.mjs. **Lane:** render
- **Deletes:** Late re-sweep, after-present drain, and the 20 s compile hold if 09 has not already.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-engine-render-gpu-frame-split, fh2-perf-program-table-veil-feed, fh2-perf-frame-bench
- **Wave:** 2 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/render-program-trace.test.mjs test/program-budget.test.mjs; one played 10-minute session per door, node scripts/engine/read-proof.mjs`
- Before number (source): Program count per preset today (166-300) and compile-class hitch count from the first played session.
- Target: Count at or under the committed ratchet; drawMisses.lateCompile = 0 and compile hitches = 0.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
