# fh2-perf-job-lint: Every performance job names one bench and one target, and a reverted job no longer reads as landed

- **Player gets:** Nothing directly. The plan machine stops hiding work: a performance job with no number fails lint, and a reverted job stops unlocking its dependents.
- **Design call:** Add a `bench` object ({cmd,row,target}) and `perfStage` to the job schema. fh2-status.mjs --lint fails on: a sim or render rebuild/fix job with a perfStage and no bench; a dependsOn id that is not a job; JSON files that omit a path in the brief Files line; two jobs landing the same PR. Landed detection subtracts any commit whose subject starts with Revert and carries the same tag. OPENCODE-RUN.md pick rule changes from "skip a job if any file is dirty" to "own-commit the dirty hunks and proceed unless the dirty hunk is in the same function".
- **Build:**
1. Add --lint to fh2-status.mjs with the checks above.
2. Fix landed detection for Revert subjects.
3. Edit the pick rule in OPENCODE-RUN.md.
4. Test with a fixture jobs file holding one of each defect.
- **Files:** plans/first-hour/fh2-status.mjs, plans/first-hour/OPENCODE-RUN.md, plans/first-hour/fh2-jobs.json, test/fh2-status-lint.test.mjs. **Lane:** sim
- **Deletes:** The skip-if-dirty pick rule.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 1. node --check and the job own tests; no review. No game boots.

## Done when

- Bench: `node --test test/fh2-status-lint.test.mjs; node plans/first-hour/fh2-status.mjs --lint`
- Before number (source): Lint does not exist; four unknown dependsOn ids and a duplicate PR job existed before this plan run.
- Target: Lint exits 0 on the real jobs file; the fixture test lists every defect once.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
