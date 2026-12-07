# FH1-DEL-DEAD-SWARM — delete the verified-dead Swarm run scaffolding

Seat: deepseek.

Changes: plan job `gameplay.del-dead-swarm` (read its intent in plans/first-hour/jobs-v2.json). Delete:
- kitBalanceBoard and the KIT_* table (survivalRecords.js ~2198-2320), with their test-only storage hooks;
- the weekly strategy solver (survivalMutators.js ~260-460), after confirming queuePracticeRun does not call it (`git grep -n queuePracticeRun`);
- simulateRoleResolve (survivalSwarm.js ~410-533);
- the survivalStyle multipliers, except styleCauseFromKill, which stays;
- the roster prewarm sim half (survivalArena.js ~1108-1150, ~1196-1240, ~1785-1800).

The two applyHit copies stay: they are the verifier's analytic estimators. survivalArena.js has someone else's two-line edit in the working tree. Commit only your hunks there, with `bash scripts/fleet/own-commit.sh` (read its usage first). Behaviour must stay exact.

Number: lines deleted (`git diff --stat` over the commits).
Budget: 90 minutes.

Files: src/systems/survivalRecords.js, src/systems/survivalMutators.js, src/systems/survivalSwarm.js, src/systems/survivalStyle.js, src/systems/survivalArena.js, and the tests that pin only the deleted code.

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
