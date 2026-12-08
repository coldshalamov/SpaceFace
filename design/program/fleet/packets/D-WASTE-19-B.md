# D-WASTE-19-B — BATCH: the pirate, wing, field and career-simulation code and the input and concourse code stop carrying private copies of "find an entity" and "get the player ship"

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register W3 (design/program/waste/00b-waste-audit-2026-12-08.md, finding W3, the 4x and 3x groups; design/program/waste/20-semantic-duplicates.md row 7).

Changes: two file-disjoint jobs, each by its own subagent, refuted by a fresh one, committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; the private copies named below are gone (`git grep -n "function entityFor\|function playerEntity" -- <the job's files>` is empty); each job's named tests pass at HEAD plus the batch through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb) stays exact (results identical).

Budget: 60 minutes.

Rules for every job here: each local copy is deleted in the same commit as its migration, then `git grep -n "<old name>" -- <file>` must show only the call sites; keep alive/pos/type filters at the call site; the import path is relative to the file (src/data/encounters -> ../../core/entityAccess.js, src/ai|systems|ui|balance|data|combat -> ../core/entityAccess.js, src/ui/station/screens -> ../../../core/entityAccess.js, src/render/vfx -> ../../core/entityAccess.js); if a file keeps its original line endings (`file` before/after) the diff is only the import, the deleted function and renamed call sites.

## Job 1 — waste-entity-systems-group: six simulation systems use the shared helper (riskiest, do first)
Files: src/systems/aftermathWrecks.js, src/systems/fieldDepletion.js, src/systems/wingMorale.js, src/systems/pirateDisengage.js, src/systems/surrenderRecovery.js, src/systems/pirateDisguise.js, test/entity-access-migration-b1.test.mjs (new)
- If src/core/entityAccess.js is absent at HEAD, stop: packet D-WASTE-19-A has not landed.
- `entityFor(state, id)` (the Map lookup returning `get(id) || null`, guarded for a missing Map) is private in aftermathWrecks.js:339, fieldDepletion.js:67, wingMorale.js:57, pirateDisengage.js:671 and surrenderRecovery.js:1148. Delete each and `import { entityById } from '../core/entityAccess.js';`; rename its call sites to `entityById(...)` (`git grep -n "entityFor(" -- <file>`).
- pirateDisguise.js:382 `playerEntity(state)` returns `state.entities.get(state.playerId)` with a Map guard: delete it, import `playerEntity` from the leaf, call sites unchanged. (Difference: an unset playerId now gives null instead of undefined; every caller tests truthiness.)
- Test test/entity-access-migration-b1.test.mjs (new): fs ratchet that none of the six files contains `function entityFor` or `function playerEntity` and each imports core/entityAccess.js.
Checks: the new test and up to 4 tests that import these files (`git grep -l "wingMorale\|pirateDisengage\|surrenderRecovery\|pirateDisguise\|aftermathWrecks\|fieldDepletion" -- test`) through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

## Job 2 — waste-entity-balance-input-concourse: the four balance route files, the input contexts and the concourse screen use the shared helper
Files: src/balance/careerCohorts.js, src/balance/courierPublicRoute.js, src/balance/hunterPublicRoute.js, src/balance/prospectorPublicRoute.js, src/data/inputContexts.js, src/ui/station/screens/concourse.js, test/entity-access-migration-b2.test.mjs (new)
- If src/core/entityAccess.js is absent at HEAD, stop: packet D-WASTE-19-A has not landed.
- The four balance files each have `function playerEntity(ctx) { return ctx.state.entities.get(ctx.state.playerId) || null; }` (careerCohorts.js:528, courierPublicRoute.js:188, hunterPublicRoute.js:124, prospectorPublicRoute.js:179). Delete it, import `playerEntity` from the leaf, and rewrite every call `playerEntity(ctx)` as `playerEntity(ctx.state)` (`git grep -n "playerEntity(" -- <file>`).
- inputContexts.js:83 and station/screens/concourse.js:37 `playerEntity(state)` are the same Map-guarded, `playerId != null` lookup: delete them and import from the leaf (concourse.js path ../../../core/entityAccess.js); call sites unchanged.
- Test test/entity-access-migration-b2.test.mjs (new): fs ratchet that none of the six files contains `function playerEntity` and each imports core/entityAccess.js.
Checks: the new test and up to 4 tests that import these files (`git grep -l "inputContexts\|careerCohorts\|PublicRoute\|screens/concourse" -- test`) through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/heroBeat.js, src/core/simLaneMain.js, src/systems/input.js, src/systems/survivalArena.js, src/systems/swarmArena.js, design/program/engine/replays, src/audio/feelVerbCues.js, src/combat/targetSelect.js, and anything outside each job's files. If src/core/entityAccess.js is absent at HEAD (packets B and C), stop: packet D-WASTE-19-A has not landed.
