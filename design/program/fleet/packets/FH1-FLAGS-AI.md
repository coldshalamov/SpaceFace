# FH1-FLAGS-AI — delete the off arms of the six AI simCore keys

Seat: deepseek.

Changes: plan job `engine.flags-sim-core-ai` (read its intent in plans/first-hour/jobs-v2.json). The keys aiRefreshCadence, aiSensorCaches, aiContactKeyCache, aiPhasedThink, aiContactBasePersistent and sensorHazardHorizon all default ON. Delete each key from src/core/simCoreFlags.js and delete the off arm everywhere it is read (`git grep -n <key> -- src test`; aiRefreshCadence is read in src/ai/stack.js, not only tacticalAI.js), so only the shipping arm remains. Tests that flip a key to off are deleted or rewritten to the one arm.
Number: simCore keys in simCoreFlags.js before and after (6 fewer), and lines deleted.
Budget: 90 minutes.

Files: src/core/simCoreFlags.js (these six keys only), src/systems/tacticalAI.js, src/ai/* files that read the six keys, and the tests that flip them. check:sim and the behaviour lock must stay exact: run `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/engine/behaviour-lock.mjs check --jobs=2` once before committing (17/17 expected).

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
