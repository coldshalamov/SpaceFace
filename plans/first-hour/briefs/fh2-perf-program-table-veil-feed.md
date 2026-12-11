# fh2-perf-program-table-veil-feed: The opening veil compiles exactly programKeyTable, with a ratchet and a live-material membership test

- **Player gets:** The veil warms every program the game will draw, so a fight stops paying a 220-460 ms compile.
- **Design call:** programKeyTable(needSet,{shadows}) (programCanon.js:597) is built and called only by a test. Make the opening veil compile exactly that list (issue all, await all, through the post route the live frame uses), per preset and door, and fail the build when a live material falls outside it. Fold in program-budget.json (ceiling only lowers; the live set is 166-300 programs against a budget of 40). This job is one piece of fh2-perf-program-table-gate, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-program-table-gate.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Feed the veil from programKeyTable.
2. Add the ratchet and the live-material membership test.
- **Files:** src/render/programCanon.js, src/render/pipelineReadiness.js, src/render/contentManifest.js, design/program/engine/program-budget.json, test/render-program-trace.test.mjs, test/program-budget.test.mjs. **Lane:** render
- **Deletes:** The ad-hoc program warm lists the veil used.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench
- **Wave:** 2 (performance stage 4, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node --test test/render-program-trace.test.mjs test/program-budget.test.mjs`
- Before number (source): Program count per preset today (166-300), once before.
- Target: Count at or under the committed ratchet; every live material is in the table.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.

## Changed approach

Terra declined twice-in-spirit (12-11 run, 2.8 min, no code): programKeyTable builds synthetic role/kind specimens (27 keys) while the live opening gate captures real scene submissions (166-300 programs). Build the table from real producer-derived subjects: enumerate the keys by running the real renderer submit path headlessly on the cooked archetype bank (sector archetypeBank + weapon/vfx presenters), post-route compiled; only then let the table replace the warm paths. Step 1: a function in programCanon.js that derives keys from the real material producers; test asserts its set covers every key the opening capture records. Step 2: the veil feed uses it and the old warm lists go. Land step 1 alone if step 2 does not fit.

## Changed approach (2, 12-11 00:58)

Terra declined again (3.8 min, no code): the opening census hashes producer subjects while programKeyTable uses synthetic material signatures, so the two key spaces cannot be compared without a real headless submit-path run. Needs the lead's call: either (a) make programKeyTable's key function the same producer-subject hash the census records, then the membership test is a plain set check, or (b) drop programKeyTable and make the veil replay the census recording (the live set) as its compile list. Do (a) first; it is a key-function change in programCanon.js only, no GPU.
