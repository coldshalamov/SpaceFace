# FH1-HARNESS-MOVE — the arena scoring harness leaves the shipping game and lives in scripts

Seat: deepseek.

Changes: plan job `content.swarm-harness-move` (read its intent in plans/first-hour/jobs-v2.json). src/data/survivalArenas.js (721 lines) carries about 480 lines of arena scoring harness and cull ladder, from `measureArenaYields` (~266) to the end. The game never runs it; only tests and scripts do.
1. Move the harness and cull ladder into a new `scripts/lib/arenaHarness.mjs`. That covers measureArenaYields and every helper only it reaches. Re-find the start with `git grep -n "export function measureArenaYields" -- src/data/survivalArenas.js`.
2. Anything the game itself imports stays in survivalArenas.js. Check each export with `git grep -n "<name>" -- src` before moving it.
3. Point every test and script that imports a moved name at the new file (`git grep -ln "survivalArenas" -- test scripts`).
4. In src/data/swarmMode.js, remove only the exports that `node scripts/check-src-reachability.mjs` lists as unreferenced. Run it first and paste its swarmMode lines in your report. Remove nothing it does not list.

Number: lines in src/data/survivalArenas.js before and after (target under 260), and swarmMode.js exports removed.
Budget: 90 minutes.

Files: src/data/survivalArenas.js, scripts/lib/arenaHarness.mjs (new), src/data/swarmMode.js, and the tests and scripts whose imports move. swarmMode.js may be edited by the Swarm content builder at the same time. If `git diff -- src/data/swarmMode.js` shows hunks that are not yours, commit only your hunks with `bash scripts/fleet/own-commit.sh` (read its usage first).

Replays: this job must keep check:sim exact. It is pure code movement.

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
