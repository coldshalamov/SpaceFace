# FH1-DEL-MEDIA-DEAD — delete the unreachable clip, replay and theater overlays

Seat: ember (builder), after FH1-CUT-FORTIFY.

Changes: the clip, replay and theater overlays no player route opens, their export paths (clipExport.js, theaterExport.js, theaterSession.js, theaterWebm.js), the raw-RGB MP4 encoders, the JPEG arm, flightFootage.js and the moment machine's dead export request are deleted with every caller and pinned test moved, per the brief. The opt-in flight-clip recorder that landed in 7ef432a90b5 (Settings > Capture > Record flight clips) stays and keeps working.
Number: lines deleted (state `git ls-files src | xargs wc -l` total before and after for the deleted set) and modules in the game graph (`node scripts/gen-game-graph-waves.mjs --check` prints the wave table; state the module count before and after).
Budget: 240 minutes.

## The brief (read it in full, including "LEAD ANSWERS (17:58 2026-12-06)"; the design call is made)
`plans/first-hour/briefs/ui-screens.del-media-dead.md`. Build its steps in order, one commit per step, the game working after each.

## Changed since the brief was written (read first)
- Lane 2's capture-off landed in 7ef432a90b5: the recorder, its live clip director (installLiveClipDirector in src/main.js) and the renderer's flightFootagePresentHook install only while Settings > Capture > "Record flight clips" is on (default off, saved under settings.capture, default in src/core/defaultSettings.js). Read that commit's diff. Nothing it added is dead: keep the toggle, the opt-in install path and test/capture-off-hook-null.test.mjs green. Re-verify every "dead" claim in the brief against HEAD before deleting.
- The title now loads from a small first chunk (src/ui/titleEntry.js; the default settings live in src/core/defaultSettings.js). A title-chunk builder is editing src/ui/titleEntry.js, src/ui/bootEntry.js, src/main.js and scripts/build-bundle.mjs right now: if a deletion needs a hunk in one of those, check `git status --short -- <file>` first; if it is dirty, leave that hunk for last and report it.

## Files
- Yours: the brief's owned list.
- Before editing ANY file run `git status --short -- <file>`; if someone else has it modified, skip it and report it.
- NEVER revert or `git checkout --` a file you did not edit in this job, and never build a revert list from `git status` or `git diff`; inside a shared file remove only your own hunks.
- Live writers right now: a render builder (src/render/*, src/ui/loadingPresenter.js, diagnosticsReport.js), a sim builder on boss records (src/systems/*, src/combat/*, src/missions/*, src/world/*, src/ui/survivalHud.js, killFeed.js, threatHalo.js, map/*), the title-chunk builder (above), the focus-walker builder (scripts/ui-bench.mjs, tools/ui-bench-controls.js, scripts/lib/uiBenchBatch.mjs), zcode (src/data/* and the readers of SECTORS row maps).
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; never `sed -i`.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
- `node --check` every edited file; `npm run -s check:src-imports`; `node scripts/sync-modulepreload.mjs --check` (a deleted module that had a preload line: run `node scripts/sync-modulepreload.mjs` and commit index.html's removed lines only if `git status --short -- index.html` was clean before); `node scripts/gen-game-graph-waves.mjs --check`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry); this job must not move it.
- Screens: `node scripts/ui-bench.mjs --shot=<id>` for the logbook and pause screens before and after, opened and looked at, and `--walk` on each.
- No game boots.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words. Do not push. Never write the word "demo".

## Report
Lead with done or not done; commit shas; the two numbers before and after; every deleted module with proof nothing reached it (dynamic import strings, screen ids, bus events); tests with pass/fail; anything left red with proof it was red before you.

LEAD 00:05 (12-07) RESUME: the 19:54 run ran out of Ember quota on its first turn (12 attempts, 429), so no work was done and the tree is clean: all six export and footage modules are still present at HEAD. Start from step 1. The kit card builder moved the Rearm cards onto kit.card in crucibleDraft.js (c0b63681551), so re-find every crucibleDraft.js anchor with git grep before you edit. Commit after each step: do not hold the work for one final commit.
