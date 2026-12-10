# fh2-engine-render-readiness-dead-lines-delete: Dead readiness code leaves: 360 lines nothing calls

- **Player gets:** Nothing visible changes. The loading and first-picture code is 360 lines shorter, so the next readiness jobs fold one owner instead of ten.
- **Feel / skill / environment:** Feel: no change. Skill: none. Environment: none.
- **Design call:**
- Built-but-off row 2 lists the zero-caller readiness code. Re-check each symbol with `git grep -n <symbol> -- src test scripts` before cutting; delete only what has no caller.
- Targets: `pipelineReadiness.js` `waitForCurrentRenderPipelines` (about 144 lines), the old `precompilePipelines` entry in `precompile.js` and the `exactPresentedProgramSelection` probe branches in `precompile.js` (about 174 lines), the zero-caller blocks in `bloom.js` and its exactSelection branches (about 40 lines). Line numbers in the row are a snapshot; find by symbol.
- Tests that import a deleted symbol are deleted with it, or rewritten with the new rule in the message.
- Converge queue (advisor call 4 point 4): dead exports move no milliseconds, so this runs at wave 4 behind every job that edits `bloom.js`, not ahead of felt problems.
- **Build:**
1. For each named symbol, run the grep; record callers in the commit message.
2. Delete the symbol, its exports and its test imports.
3. `node --check` each edited file; run the named tests.
- **Files:** src/render/pipelineReadiness.js, src/render/precompile.js, src/render/bloom.js, test/content-manifest.test.mjs, test/opening-submission-plan.test.mjs. **Lane:** render
- **Deletes:** waitForCurrentRenderPipelines, the old precompilePipelines entry, exactPresentedProgramSelection.
- **Done means on:** Nothing to switch; the game loads through the same owners it already uses.
- **Check:** `node --test test/content-manifest.test.mjs test/opening-submission-plan.test.mjs`; `npm run -s check:sim` (must not move).
- **Budget:** 40 minutes. **Seat:** deepseek
- **Depends on:** fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 4

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** No dependencies; delete the 360 lines nothing calls. Tier 1.
- **Depends on:** fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node --check on touched files`
- Before number (source): Line count.
- Target: Lines gone, tests green.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 40 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
