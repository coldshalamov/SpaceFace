# FH1-DEL-LATCHES — delete the bench-only quiet latches in barks, radio, pirates and salvage

Seat: deepseek.

Changes: plan job `meta.del-latches-01` (read its intent in plans/first-hour/jobs-v2.json).
- In barkDirector.js, delete the BARK_RADIO_RULES and BARK_DIRECTOR_QUIET_LATCH false branches and bench rules (~436-452), and replace the manual unsubscribe mirror (~3544-3700) with one table-driven list.
- In bandRadio.js, delete the thrown-ship tracking that duplicates barkDirector's deed tracking. bandRadio reads barkDirector's record instead.
- In pirateDisengage.js and pirateParley.js, delete the ForBench setters and latch blocks.
- In salvageActions.js, delete SALVAGE_UNSTABLE_QUIET_LATCH (~306-338 and ~383-397).
- Delete each latch together with the test assertions that pin it.
- The mining.js and lootShards.js ForBench exports are not yours: another job owns them.
- Behaviour must stay exact.

Number: lines deleted (`git diff --stat` over the commits), and the count of `ForBench` plus `QUIET_LATCH` matches in the five files, before and after (`git grep -c -E "ForBench|QUIET_LATCH" -- <files>`).
Budget: 90 minutes.

Files: src/systems/barkDirector.js, src/systems/bandRadio.js, src/systems/pirateDisengage.js, src/systems/pirateParley.js, src/systems/salvageActions.js, and the tests that pin only the deleted code.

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
