# fh2-perf-bench-rows: Bench rows live in their own modules so no job serialises on bench-sim-fight.mjs

- **Player gets:** Nothing directly; physics and fields jobs start now instead of after an unrelated chain.
- **Design call:** bench-sim-fight.mjs loads every scripts/lib/bench-rows/*.mjs (each exports {id,collect,format}). Move the existing --profile table, --budget counters, --gc and --load=god gate there in the first commit. Later jobs add a file and never edit the script.
- **Build:**
1. Create the loader and move existing row code, output unchanged.
2. Move the sleeping-count fix and the 22b/51/59/60 rows into new files when those jobs run.
- **Files:** scripts/bench-sim-fight.mjs, scripts/lib/bench-rows/index.mjs, scripts/lib/bench-rows/profile.mjs, scripts/lib/bench-rows/budget.mjs, test/bench-rows.test.mjs. **Lane:** sim
- **Deletes:** Inline row code in bench-sim-fight.mjs.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 1. node --check and the job own tests; no review. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile --hash`
- Before number (source): Output of the same command at HEAD before the edit.
- Target: Byte-identical table and hash; npm run -s check:sim-budget green.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
