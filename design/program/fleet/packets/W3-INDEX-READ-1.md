# W3-INDEX-READ-1 — one entity-index readiness reader (waste audit W4)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: 233 inline `__spacefaceEntityIndexV1 ... ready` checks in 124 files plus 9 identical private entityIndexVersion helpers (physics.js:3037, bombs.js:170, combat.js:72, fields.js:178, mining.js:250, weapons.js:438, activityRuntime.js:3251, asteroidField.js:1089, farActorTable.js:103). Create src/core/entityIndexRead.js (imports nothing) exporting entityIndexReady(state), entityIndexVersion(state), entityIndexLane(state, lane). Make src/world/livingWorldViews.js and entityQuery use it. Replace every inline check and every private helper mechanically; delete the old copies. Keep a debug assertion in the leaf when SF_QUERY_VERIFY=1. Fan out in-process: read W4 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: __spacefaceEntityIndexV1 appears only in the defining file (coreSystem.js) and the leaf (git grep -o count drops from 233 to a handful); 9 private helpers -> 0; no behaviour change.

Budget: 90 minutes.

## Files
src/core/entityIndexRead.js (new), test/entity-index-read.test.mjs (new: mutate ready/version/marker and assert answers), and the files the audit and `git grep -l __spacefaceEntityIndexV1 -- src` list. Hot-path files (combat, weapons, fields, bombs, mining, activityRuntime) keep their exact semantics: the replacement is identical.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. Run the SF_QUERY_VERIFY=1 query tests. node --test the new test and the tests of the six hot-path systems, at most 8 files per call.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
