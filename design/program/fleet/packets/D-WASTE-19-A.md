# D-WASTE-19-A — BATCH: one shared "find an entity by id" helper exists and the encounter scripts and loot code use it instead of private copies

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register W3 (design/program/waste/00b-waste-audit-2026-12-08.md, finding W3; design/program/waste/11-data-encounters-special500.md entityById row; design/program/waste/20-semantic-duplicates.md row 7); design/program/fleet/packets/W3-ENTITY-ACCESS-1.md never ran.

Changes: two jobs, built one after the other (job 2 imports the leaf job 1 creates), each by its own subagent, refuted by a fresh one, committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `git grep -c "function entityById" -- src/data/encounters src/ai/lootSweep.js src/ai/podHunt.js src/systems/lootShards.js src/ui/berthOffer.js` is 0 everywhere; each job's named tests pass at HEAD plus the batch through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb) stays exact (results identical).

Budget: 60 minutes.

Rules for every job here: each local copy is deleted in the same commit as its migration, then `git grep -n "<old name>" -- <file>` must show only the call sites; keep alive/pos/type filters at the call site; the import path is relative to the file (src/data/encounters -> ../../core/entityAccess.js, src/ai|systems|ui|balance|data|combat -> ../core/entityAccess.js, src/ui/station/screens -> ../../../core/entityAccess.js, src/render/vfx -> ../../core/entityAccess.js); if a file keeps its original line endings (`file` before/after) the diff is only the import, the deleted function and renamed call sites.

## Job 1 — waste-entity-leaf-encounters: the shared helper file, and seven encounter scripts use it (riskiest, do first)
Files: src/core/entityAccess.js (new), test/entity-access.test.mjs (new), src/data/encounters/1100-breakaway-freight.js, 1101-salvage-dispute.js, 1102-missing-piece.js, 1103-harvest-owned.js, 1104-dead-letter.js, 1105-mason-cover.js, 1106-edge-of-order.js (all under src/data/encounters/; 8 src files)
- Create src/core/entityAccess.js, a leaf with no imports and no DOM:
  ```js
  export function entityById(state, id) {
    if (id == null || !state) return null;
    const entities = state.entities;
    if (entities && typeof entities.get === 'function') return entities.get(id) || null;
    const list = state.entityList;
    return Array.isArray(list) ? list.find((e) => e && e.id === id) || null : null;
  }
  export function playerEntity(state) { return state ? entityById(state, state.playerId) : null; }
  export function playerRecord(state) { return (state && state.player) || null; }
  ```
  (playerRecord is the progression record state.player, never the ship; the doc comment on it says so.)
- Each encounter file has a private `function entityById(state, id) { return id != null && state.entities ? state.entities.get(id) || null : null; }` (1100:104, 1101:84, 1102:100, 1103:92, 1104:118, 1105:106, 1106:107). Delete it and add `import { entityById } from '../../core/entityAccess.js';` next to the other imports. Call sites stay as written. Do not touch the unrelated `entityById` exported by the physics helper those files may also import: if a file already imports an `entityById` from elsewhere, stop on that file and list it.
- Test test/entity-access.test.mjs (new, table test): Map state; state with no entities; list-only state (entityList); id 0 returns the entity whose id is 0; a dead body (alive:false) is returned as is; null/undefined state and null id return null; playerEntity with playerId 0 and with playerId unset; playerRecord returns state.player and never state.entities. Plus a ratchet: read the 7 encounter files with fs and assert none contains `function entityById` and each imports from core/entityAccess.js.
Checks: `node scripts/test-kit/own-tree.mjs --own=<the job's files> -- node --test test/entity-access.test.mjs`, up to 4 tests that name 1100..1106 (`git grep -l "1100-breakaway\|1101-salvage\|1105-mason" -- test`) through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

## Job 2 — waste-entity-loot-ai-ui: two more encounters and the loot, pod-hunt and berth code use the shared helper
Files: src/data/encounters/568-false-bloom.js, src/data/encounters/569-build-your-own-escape.js, src/ai/lootSweep.js, src/ai/podHunt.js, src/systems/lootShards.js, src/ui/berthOffer.js, test/entity-access-migration-a.test.mjs (new)
- If src/core/entityAccess.js is absent at HEAD, stop: job 1 has not landed.
- Delete the private `entityById` in 568 (:109), 569 (:112), lootSweep.js (:65), podHunt.js (:50), lootShards.js (:358), berthOffer.js (:20); import `entityById` from the leaf. All six bodies are the same Map lookup returning `get(id) || null`; with a real Map the result is identical. The one difference: a state with no Map but an entityList now finds the entity instead of null (no live state does this).
- Test test/entity-access-migration-a.test.mjs (new): fs ratchet that none of the six files contains `function entityById` and each imports core/entityAccess.js; plus one behaviour check per file family that exports something callable cheaply (berthOffer or lootSweep export with a fake state whose entities Map holds an id-0 entity).
Checks: the new test and up to 4 tests that import these files (`git grep -l "lootSweep\|podHunt\|lootShards\|berthOffer" -- test`) through own-tree; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/heroBeat.js, src/core/simLaneMain.js, src/systems/input.js, src/systems/survivalArena.js, src/systems/swarmArena.js, design/program/engine/replays, src/audio/feelVerbCues.js, src/combat/targetSelect.js, and anything outside each job's files. If src/core/entityAccess.js is absent at HEAD (packets B and C), stop: packet D-WASTE-19-A has not landed.
