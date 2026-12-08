# W3-ENTITY-ACCESS-1 — one get-entity-by-id and get-the-player (waste audit W3)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: 86 get-entity-by-id / get-the-player functions in 58 body variants. Create src/core/entityAccess.js with entityById(state, id) (id == null check, entities.get, array fallback only when the Map is absent) and playerEntity(state) (= entityById(state, state.playerId)); and playerRecord(state) for the meta record state.player. Migrate in this order: (1) the 9 identical encounter copies (src/data/encounters/1100..1106, 568, 569); (2) the 4x and 3x groups (lootSweep, podHunt, lootShards, berthOffer, aftermathWrecks, fieldDepletion, wingMorale, pirateDisengage, surrenderRecovery, careerCohorts, courierPublicRoute, hunterPublicRoute, prospectorPublicRoute, inputContexts, concourseModel, concourse screen, difficultyDirector, pirateDisguise, stationServices, commsRadial, hailTarget, sectorLawPresenter); (3) singletons. Where a helper returns the META record under the name playerOf/playerEntity (e.g. src/render/vfx/vfxWakeRegistry.js:80), rename it to playerRecord and use the new one. Keep alive/pos/type filters at the call site. Rewrite `!id` and truthiness id checks to `!= null` and test id 0 explicitly (src/ui/pirateParleyPrompt.js:49, src/systems/routeFollower.js:105). Delete every private copy in the same commit as its migration. Fan out in-process: read W3 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: definitions of entityById/playerEntity drop from 86 to 1 each (git grep -c ratchet in a test); id 0 handled everywhere; no behaviour change except the id-0 fixes, which you list in the receipt.

Budget: 90 minutes.

## Files
src/core/entityAccess.js (new), test/entity-access.test.mjs (new table test: map, missing map, list-only, id 0, dead body), and the files the audit names.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. (If an id-0 fix legitimately moves the hash, say so and stop on that file instead.) node --test the new test and the tests of each migrated family, at most 8 files per call.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
