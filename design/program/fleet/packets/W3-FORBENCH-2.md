# W3-FORBENCH-2 — finish the dead ForBench deletion from the parked seat patch (waste audit W7)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: a previous seat run (W3-FORBENCH-1) deleted 10 of the 11 dead get/set ForBench exports in 7 files but timed out before committing; its work is parked as .devshots/director/park/W3-FORBENCH-1/seat-verified.patch (activityScheduler.js, eventTrace.js, shipMicroMotion.js, gamepad.js incl. runGamepadIdlePollMicrobench, kilnback.js, mothlight.js, hullIntegrity.js; see its README.md). Step 1: for each of those 7 files run `git diff --quiet -- <file>`; if clean, re-apply with `git apply --unidiff-zero --include=<file> seat-verified.patch` (no index, no --3way), else skip and list it. Then node --check each file. Step 2: finish the rest of the job: verify each of the 11 names with `git grep -l "<name>" -- test scripts tools src`, delete any dead ForBench pair still left (the set side of Kilnback/Mothlight stays: test/authored-encounter-bind-scan-latch.test.mjs uses it), with its flag and branch, keeping the shipping value. List the live ForBench seams in the receipt, each with its test or script. No rewrite of the live ones yet. Commit in chunks of 30 files or fewer by exact paths. Fan out in-process as in the old packet (at most 6 subagents, disjoint files, no boots); you run the checks sequentially.

Number: ForBench exports 72 -> 61; the receipt lists the live seams with their consumers.

Budget: 60 minutes.

## Files
The files that hold the 11 dead pairs (see audit W7; run the census yourself) and nothing else.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim:quick` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. node --test the tests of each touched module, at most 8 files per call.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
