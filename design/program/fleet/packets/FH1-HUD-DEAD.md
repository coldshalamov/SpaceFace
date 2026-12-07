# FH1-HUD-DEAD — delete the retired travel tape and the dead HUD frame paths

Seat: neon2.

Changes: two plan jobs in src/ui/hud.js, one writer, in order. Step 1 is `uiflight.cut-travel-tape`: delete the retired travel tape (its hud.js ranges and imports), keep distanceUnitSpeech, and move or delete every importer of travelTapeNavigationState / travelTapeLaneStatus and the style injector in the same change. Step 2 is `uiflight.cut-hud-dead-paths`: production always passes budgeted=true (uiRoot.js ~2245), so delete createHudClock and every !budgeted branch, after first pointing every test that calls frame(dt) bare at the budgeted path; also the credits pulse bench, the receiptPlacementMode original, __SF_HUD_POST_LAYOUT__, objWrap/refreshObjectives/elNavReadout, the dangling _geomCache line, unused createHudRateTable/hudRatePhase, and src/ui/hudSkipUnchanged.js if no importer remains. The exact ranges are in each job's intent in plans/first-hour/jobs-v2.json.
Number: lines in src/ui/hud.js before and after (`wc -l`), and HUD frame paths (budgeted plus unbudgeted: 2 -> 1).
Budget: 150 minutes.

Files: src/ui/hud.js, src/ui/hudRates.js, src/ui/hudSkipUnchanged.js, test/hud-*.test.mjs, and the importers git grep finds for the travel-tape exports (name each in the report).

The player sees nothing change: the flight HUD looks and behaves the same. Prove it with one `ui-bench --shot=flight` before and after (under game-lock); open both PNGs.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names (plus test files that pin the deleted code). Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
