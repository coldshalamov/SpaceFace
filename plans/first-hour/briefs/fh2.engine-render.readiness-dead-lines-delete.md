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
- **Depends on:** fh2-engine-render-draw-guards-delete, fh2-engine-render-post-graph-default
- **Wave:** 4
