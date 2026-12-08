# W3-DEAD-STATE-1 — delete state nobody reads and the per-frame probe allocations (waste audit W2 and W9)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: Delete the writes of the twelve fields nobody reads: state.render.lastPresentedCallbackMs (presentationRunner.js:1873), persistentSubmitUploads and persistentSubmitLanes (renderer.js:31611-31612; keep the consumePersistentSubmitUploads call itself, it performs the uploads; drop the stored return and the diagnostics() allocation), titleDwellReport (main.js:656), state.ui.endgameUnmet/endgameEligibility (comms.js:883,887; missionLog.js:2807 already listens to the bus event), state.world.owesDripFavor (jobPlateWithYourName.js:109), dioneRemembersVaneMark (jobVanesFavor.js:55; the live mark is state.world.vaneMark), state.ui.corridorFirstDockStationId (missionShared.js:834), foundryEnvAtFlight, adventureOpeningMenuWarm, foundryHallAdmission (renderer.js:21751,24227,25665). Re-verify each with `git grep -n "<field>" -- src test scripts tools`. Any field a probe truly needs goes under __SPACEFACE_DEV__ named debug*. A test that asserts a dead field is rewritten to assert the effect or deleted, with the new rule in its message. Add a grep ratchet test for lastPresentedCallbackMs|persistentSubmitUploads|persistentSubmitLanes. Fan out in-process: read W2 and W9 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: 12 never-read fields -> 0 writes; two allocations and one performance.now() per presented frame gone; no behaviour change.

Budget: 60 minutes (the runner stops at 60; commit each finished file group as you go so a stop never strands work).

## Files
The writer files named above, the tests that pin the dead fields, and one new ratchet test. renderer.js and presentationRunner.js may be dirty from other work: use git diff --quiet first and, if dirty, skip only that file and report it (do the rest).

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim:quick` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. node --test the touched files' tests, at most 8 per call. If renderer.js is skipped, list the exact lines left for the next pass.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
