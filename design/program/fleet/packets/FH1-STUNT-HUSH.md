# FH1-STUNT-HUSH — delete the stunt-hush camera beat that never fires

Seat: deepseek.

Changes: plan job `gameplay.stunt-hush-husk`. Camera shake and the kick husk were deleted on purpose (69b72e5f7ea, R10). What is left of the stunt-hush beat does nothing: `src/audio/audioSystem.js` (about line 8309) stamps `cameraState.stuntHushBeat`, and `src/render/camera.js` (`stuntHushBeat(beat)` about line 952, read at about 1032-1038) hard-zeros it to zoom false and hold 0, so it never schedules a push-zoom or a hold. Delete the stamp in audioSystem.js, the method and its reader in camera.js, and `test/fb-stunt-hush.test.mjs` assertions that pin only the stamp (keep any assertion there that checks live audio behaviour of the stunt hush, and keep the audio hush itself: only its camera stamp goes). Re-verify every anchor with `git grep -n stuntHushBeat -- src test scripts` first; after the change that grep returns nothing.

Number: `git grep -c stuntHushBeat -- src test scripts` before and after (after: 0); lines deleted.
Budget: 45 minutes.

Files: src/audio/audioSystem.js, src/render/camera.js, test/fb-stunt-hush.test.mjs.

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
