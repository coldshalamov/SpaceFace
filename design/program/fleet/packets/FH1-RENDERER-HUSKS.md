# FH1-RENDERER-HUSKS — delete the dead listeners, shake leftovers, bench toggles and private sector maps in the renderer

Seat: deepseek.

Changes: three plan jobs that are pure deletion in the same files, done as three commits in this order. Behaviour is identical: `npm run -s check:sim` must not move (sha 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e unless master moved it; compare against the `--own=` empty baseline). Re-verify every anchor with `git grep -n` first; renderer.js is ~38k lines and moves.

1. `render-frame.del-dead-listeners` + the camera-husk leftovers.
   - `src/render/renderer.js`: delete `onBus('traffic:fenderBenderAlarm', ...)` (about line 20837) and `onBus('station:dockLampFlash', ...)` (about 20863) with their handlers; neither event has an emitter (`git grep -n "fenderBenderAlarm\|'station:dockLampFlash'" -- src` shows only these listeners). Keep the `dockLampFlashUntil` read at about line 7299: plants still write that field directly.
   - The shake leftovers listed in `.devshots/fleet/runs/FH1-DEL-CAMERA-HUSK*/RECEIPT.md` section "renderer.js shake hunks that became dead": drop `cameraShakeAmountForPlayer` and `IMPACT_KICK_WU_MAX` from renderer.js's camera.js import, then delete them in `src/render/camera.js` with `shakeDistanceAttenuation`, `SHAKE_FULL_RADIUS_WU`, `SHAKE_CUTOFF_RADIUS_WU` if nothing else imports them; the `addTrauma` binding in helperBindings; `onBus('camera:kill', ...)`; the typeof-guarded `ctrl.impactKick(...)` no-op in `src/render/vfx.js` (about 15196); the stale addTrauma comment (about 11490).
   - `src/careers/origins/prospectorOriginAppraisal.js`: delete `holdHasOre` (no consumer: `git grep -n holdHasOre -- src test`).
2. `render-frame.clearance-bench-toggles`: delete renderer.js's `export { ... } from './cameraClearanceGuard.js'` block of eight ForBench toggles (about 125-141), the toggles themselves in `src/render/cameraClearanceGuard.js` (about 53-105) and the toggle seams in `test/camera-clearance-floor-retain.test.mjs`, `test/camera-clearance-translation-cache.test.mjs`, `test/cv-glass-2-clearance-bvh.test.mjs` (git grep ForBench -- src scripts test tools: after the change it returns nothing for these eight). Keep each test's behaviour assertions; only the toggle setup goes. If a test only existed to flip a toggle, delete that test case.
3. `content.pack-sector-index-last3`: `src/render/renderer.js` (about 1338), `src/systems/capitalBossRuntime.js` (40) and `src/systems/world.js` (452) each build `const SECTOR_BY_ID = new Map(SECTORS.map(...))`. Import `SECTOR_BY_ID` from `src/data/sectors.js` instead (a frozen index, not a Map: read `frozenIndex` in that file and change `.get(id)` to the index's own lookup; `.has` likewise). Then delete the three `left, file busy` entries from `ALLOWED_PRIVATE_COPIES` in `test/derived-tables.test.mjs`; that test must pass with them gone.

Number: lines deleted; `git grep -c -E "ForBench|fenderBenderAlarm|holdHasOre|new Map\(SECTORS" -- src` before and after (after: 0 for these); derived-tables allowlist entries 9 before, 6 after.
Budget: 90 minutes.

Files: src/render/renderer.js, src/render/camera.js, src/render/cameraClearanceGuard.js, src/render/vfx.js, src/careers/origins/prospectorOriginAppraisal.js, src/systems/capitalBossRuntime.js, src/systems/world.js, test/derived-tables.test.mjs, test/camera-clearance-floor-retain.test.mjs, test/camera-clearance-translation-cache.test.mjs, test/cv-glass-2-clearance-bvh.test.mjs, and any test that imports a deleted export (git grep it; rewrite or drop only the assertion on the deleted thing).

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- `test/sim-worker-graph-no-bare-imports.test.mjs` must pass; if your deletions remove import edges from simulation files into src/render or src/ui, lower its CROSSING_CEILING to the new count in the same commit.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
