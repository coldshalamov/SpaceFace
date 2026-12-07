# FH1-SWARM-FLOOR-ECONOMY — the Foundry's round 2-3 wall guns and the Crate move into the fight ring

Seat: deepseek.

Changes: plan job `content.swarm-floor-economy` (read its intent in plans/first-hour/jobs-v2.json). Design call (lead, from Neon's rank 5 and the 12-06 convergence note): the shops a Swarm pilot can afford must be where the fight is.
- In `src/data/swarmFloor.js` (`SWARM_FLOOR_PLANS.helios_core`, about lines 109-135; re-verify with `git grep -n "foundry-gun-ne\|crateSpots" -- src/data/swarmFloor.js`): move the round-3 northeast gun (`foundry-gun-ne`, now at dx 1080, dz -400) inside the central 400 WU ring around the start pocket, on a spot that is clear of the freight strip (FOUNDRY_FREIGHT_LANE_Z 800, half width 36, from `src/data/foundryHall.js`) and at least 80 WU from every crate spot, tap and the other gun. Give the round-2 and round-3 Concussion Cannon S guns a price between 250 and 350 Scrap (pick 300 unless a test or data rule forbids it). Keep the Crate at 650 Scrap and keep its spots inside the ring. Do not change the Forge (3500) or the Taps.
- Round 4 freight sits within sight of the centre pocket: if the freight lane's visible stretch is already within 1000 WU of FOUNDRY_HALL_START, write that in your report and change nothing there.
- Any check in the repo that validates floor spots (git grep the plan ids in test/ and scripts/) must pass with the new spots. If the new spot is blocked by hall geometry, pick the nearest clear spot inside the ring and say which.

Number: distance from FOUNDRY_HALL_START to each wall gun and crate spot, before and after (every one under 400 WU after); round 2-3 gun prices before and after.
Budget: 90 minutes.

Files: src/data/swarmFloor.js, src/data/foundryHall.js (read; edit only if a constant there must change), and the tests that pin the old spots or prices.

Replays: this job moves the Swarm replays. Do not record or commit goldens. Run `node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/engine/behaviour-lock.mjs check --jobs=2` once at the end and name every replay that moved, with its first diverging tick, in the commit message. The lead re-records.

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
