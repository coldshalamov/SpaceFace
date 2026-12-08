# W3-FORBENCH-1 — delete the dead ForBench pairs; list the live ones (waste audit W7)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: 72 setXForBench/getXForBench exports in 22 files. Delete the 11 that no test, script or tool calls: setNearWorkAlwaysAwakeSetInsertForBench/get (activityScheduler.js:197-203), setThrustTraceSanitizeFastForBench/get (eventTrace.js:122-128), setCraftMicroMotionSettledSkipForBench/get (shipMicroMotion.js:95-101), setGamepadIdleCleanSkipForBench/get, getKilnbackBindScanLatchForBench, getMothlightBindScanLatchForBench, getHullIntegrityQuietLatchForBench. Verify each with `git grep -l "\b<name>\b" -- test scripts tools src` first, and delete the module-level flag and its branch too, keeping the shipping value (the flag's current default). List the 61 live ones in the receipt, each with the test or script that uses it. No rewrite of the live ones yet. Fan out in-process: read W7 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: ForBench exports 72 -> 61; the receipt lists 61 live seams with their consumers.

Budget: 60 minutes.

## Files
The files that hold the 11 dead pairs (see audit W7; run the census yourself) and nothing else.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. node --test the tests of each touched module, at most 8 files per call.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
