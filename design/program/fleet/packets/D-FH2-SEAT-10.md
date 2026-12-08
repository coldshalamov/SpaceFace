# D-FH2-SEAT-10 — BATCH: the effects renderer has one path and no setting can put the game on a different one

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 20 start no refuter or fix round). Do not push. No game boots.
Checklist row: plan job fh2-engine-render-lean-gates-delete-render (plans/first-hour/briefs/fh2.engine-render.lean-gates-delete-render.md).

Changes: one delete job below, built by a subagent, refuted by a fresh one, and committed with its [fh2:fh2-engine-render-lean-gates-delete-render] tag.
Number: the job LANDED or REVERTED with the refuter's reason; `node --test test/lean-effects-pool.test.mjs test/lean-effects-wake.test.mjs test/lean-bodies-render-path.test.mjs test/no-new-off-switches.test.mjs` pass at HEAD plus the job through own-tree. check:sim:quick is not needed (no simulation file).

Budget: 35 minutes.

## Job 1 — fh2-engine-render-lean-gates-delete-render: the effects lean switch is deleted and the lean arm is the only arm
Files: src/render/vfx/gpuParticlePool.js, src/runtime/renderPath.js, test/lean-effects-pool.test.mjs
Plain meaning: no visible change. Today `effectsLeanEnabled()` asks a setting (SF_RENDER_PATH) and a per-track constant; the answer is always "lean" on the ordinary route. After this job it is simply lean.

Design call (from the brief): delete the `EFFECTS_LEAN_DEFAULT` constant and its override read; the lean arm stays as the body. Every non-lean arm in vfx.js is another job's (fh2-engine-render-vfx-cpu-integrators-delete), so vfx.js is NOT edited here. leanDrawProof.js, `PASSES_LEAN_DEFAULT` and `SF_LEAN_PASSES` belong to fh2-engine-render-draw-guards-delete; leanBodies.js and `BODIES_LEAN_DEFAULT` belong to fh2-engine-render-instance-flip-delete. Do not touch them.

Steps (re-find every anchor with `git grep -n`; these are today's):
1. src/render/vfx/gpuParticlePool.js ~lines 45, 57-63: delete the line `import { leanEnabled } from '../../runtime/renderPath.js';`, delete `EFFECTS_LEAN_DEFAULT` and its doc comment, and change the function to
   ```js
   /** The lean effects path (this pool) always runs. vfx.js still calls this in four places; fh2-engine-render-vfx-cpu-integrators-delete removes those calls and then this function. */
   export function effectsLeanEnabled() {
     return true;
   }
   ```
   (vfx.js calls it at ~331 import, ~1478, ~1989, ~3562, ~17859; leave those lines alone.)
2. test/lean-effects-pool.test.mjs ~lines 15 and 124-141: drop the `EFFECTS_LEAN_DEFAULT` import and rewrite the test 'effects lean path is on by default and SF_RENDER_PATH can force either way' as 'the effects lean path always runs: no render-path setting turns it off' (the rule is now: one profile). It sets `globalThis.__sfRfx = { renderPath: 'legacy' }`, calls `resetRenderPathForTests()`, and asserts `effectsLeanEnabled() === true`; same with `'lean'` and with nothing set; restore `__sfRfx` and reset in `finally`. Keep the `resetRenderPathForTests` import (used elsewhere in the file).
3. src/runtime/renderPath.js: first run `git grep -n "leanEnabled" -- src scripts test`. If the only matches left are renderPath.js itself and tests of it (test/lean-bodies-render-path.test.mjs), then delete `leanEnabled` and update the header comment (lines 1-8 name EFFECTS_LEAN_DEFAULT and leanEnabled; rewrite them to say the switch only forces a worker's mode and tracks no longer keep per-track constants). Today src/render/instanceLayer/leanBodies.js:37,47 and src/render/leanDrawProof.js:39,75 still call `leanEnabled`, so it is expected to STAY: in that case change only the header comment to drop the `E EFFECTS_LEAN_DEFAULT` mention and write in the receipt: "leanEnabled kept: leanBodies.js and leanDrawProof.js still call it (their own jobs delete those calls, then it goes)". Do not edit leanBodies.js or leanDrawProof.js, and do not touch `renderPathForWorker`, `setRenderPathFromInit`, `renderPathMode` (the sim worker, scripts and other tests read them).
4. Leftover grep (all must be empty or only in comments you were told to leave): `git grep -n "EFFECTS_LEAN_DEFAULT" -- src test scripts docs plans/first-hour/briefs` (a brief or doc that names it: leave the plan briefs alone, fix docs/ mentions only). Also confirm `git grep -n "effectsLeanEnabled" -- src test` lists only vfx.js, gpuParticlePool.js and the pool test.

Rules: no new event or flag. A test that pinned the switch is rewritten in the same commit (step 2).
Checks:
- `node scripts/test-kit/own-tree.mjs --own=src/render/vfx/gpuParticlePool.js,src/runtime/renderPath.js,test/lean-effects-pool.test.mjs -- node --test test/lean-effects-pool.test.mjs test/lean-effects-wake.test.mjs test/lean-bodies-render-path.test.mjs test/no-new-off-switches.test.mjs`
- `node --check src/render/vfx/gpuParticlePool.js src/runtime/renderPath.js`
Commit: `git commit -m "The effects renderer has one path: the lean switch and its default constant are deleted [fh2:fh2-engine-render-lean-gates-delete-render]" -- src/render/vfx/gpuParticlePool.js src/runtime/renderPath.js test/lean-effects-pool.test.mjs`

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF (all three files are LF today). Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`). Never edit design/program/engine/replays.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/render/vfx.js, src/render/leanDrawProof.js, src/render/instanceLayer/leanBodies.js, src/core/*, design/program/engine/replays, and anything outside the job's files.
