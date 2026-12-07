# FH1-DEL-DEAD-MISC — delete verified small dead code in missions, factions, traffic and careers

Seat: deepseek.

Changes: plan job `meta.del-dead-misc-01` (read its intent in plans/first-hour/jobs-v2.json). Delete: the duplicate spread loop in missions.js (~638-640); the unused module API in factions.js (~1136-1206); the six empty directOnlyScript stubs in uniqueWreckEncounterScripts.js; the duplicated second reaction chain in traffic.js (~4217-4325), collapsed into the one registry loop, with its stale refactor prose; src/careers/origins/haulerOriginSystem.js (no importer) and its two tests; the unregistered prospectorOrigin system object (keep the handlers careerOrigins.js:86 reuses); economyMath.averageLivePrice. Also delete the traffic-mixin copies of Fender-bender and Applause, so one bump gives one popup (the plants versions survive).
Number: lines deleted (`git diff --stat` over the commits), and popups per bump for Fender-bender (2 -> 1).
Budget: 90 minutes.

Files: src/systems/missions.js, src/systems/factions.js, src/systems/uniqueWreckEncounterScripts.js, src/systems/traffic.js, src/careers/origins/haulerOriginSystem.js, src/careers/origins/prospectorOrigin.js, src/economy/economyMath.js, and the tests that pin only the deleted code.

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
