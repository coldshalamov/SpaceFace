# D-FH2-FIXSOON-B7 — BATCH: one sim-clock guard, the tension fixture red, hitch telemetry out of the save

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (at most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gate 23 (.devshots/director/gates/gate23.md, f1cb4949dc8 fix-soon), gate 18 nit (gate18.md, sf.hitchRing keys), and the 12-08 stranded-work builder's report (tests/tension-director/fixture.test.mjs red).

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named checks pass at HEAD plus the batch through own-tree; `npm run -s check:sim` stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix7-hitchring-off-save: hitch telemetry stops riding inside every save
Files: src/core/hitchRecorder.js, its own test (`git grep -l hitchRecorder -- test`, the one that pins the storage keys)
- hitchRecorder.js (~337-346) stores its ring rows under `sf.hitchRing.*`. collectLaneSaveStorage copies every `sf.` localStorage key into the worker payload on each game:save and game:load (consumer src/core/simLaneMain.js:164), so each save and load carries up to ~70 KB of hitch telemetry, and the rows eat the save quota.
- Move the ring's keys to a prefix outside `sf.` (for example `spaceface.hitchRing.`), read and write through one constant, and on first write delete any old `sf.hitchRing.*` keys so existing players get their quota back. Keep at most the newest 3 sessions, as today.
- Never edit src/core/simLaneMain.js or the save code: the fix is that these keys are no longer `sf.` keys.
Checks: `node --check`; the hitchRecorder tests (at most 8 files) through own-tree.

## Job 2 — fix7-one-clock-guard: one guard for wall-clock and random reads in the sim, not two
Files: test/sim-clock-clean.test.mjs, scripts/engine/ratchets.json, scripts/engine/check-arch.mjs
- f1cb4949dc8 added test/sim-clock-clean.test.mjs with its own allowlist (simWallClockAllow in ratchets.json). scripts/engine/check-arch.mjs already ratchets raw clock reads in the same five sim folders per file (rawClockPerFile, patterns ~164-168), and `check-arch.mjs --record` rewrites ratchets.json without simWallClockAllow, which then breaks the new test on 26 files.
- Keep check-arch's per-file ratchet (it counts reads, so a new read in an allowed file still fails). If its pattern lacks `Math.random(` or `performance.now(`, add them there and re-record the ratchet so today's counts are the baseline. Then delete test/sim-clock-clean.test.mjs and the simWallClockAllow key. Name the deleted test and why in the commit message.
- Prove the guard bites: add a temporary `Math.random()` to one sim file in your head (read the code path) or a scratch copy; never commit it.
Checks: `node scripts/engine/check-arch.mjs` passes; `node --check scripts/engine/check-arch.mjs`.

## Job 3 — fix7-tension-fixture-red: the tension-director fixture test reads today's commodity export
Files: tests/tension-director/fixture.test.mjs (src/data/commodities.js only under the rule below)
- Two tests in tests/tension-director/fixture.test.mjs fail at HEAD: they import `COMMODITY_BY_ID` from src/data/commodities.js, which no longer exports it.
- `git log -6 --format='%h %s' -- src/data/commodities.js` (never -S, -G or --all) to see whether it was renamed or removed on purpose. If on purpose, point the test at today's export and name the commit. If a live src consumer also imports the missing name (`git grep -n COMMODITY_BY_ID -- src`), the export was dropped by mistake: restore it in 5 lines or fewer, only if the file is clean.
Checks: tests/tension-director/fixture.test.mjs and the other tension-director tests through own-tree; check:sim through game-lock if src changed.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/core/simLaneMain.js, src/core/wholeSimBrowserWorker.js, src/runtime/laneSimulationService.js, src/ui/, and anything outside each job's files.
