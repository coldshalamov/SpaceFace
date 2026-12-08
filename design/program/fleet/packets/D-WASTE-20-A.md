# D-WASTE-20-A — BATCH: six Adventure world sites stop declaring save versions and reveal ranges the game never reads, and eight data modules shed code nothing calls

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #17 (384 data exports with no production importer, six world-site descriptors with unread fields) in design/program/waste/12-data-root.md D1 and D6; waste register #6 (652 dead exports) in design/program/waste/00b-waste-audit-2026-12-08.md W6 and W21, design/program/waste/21-dead-unwired.md (data folder).

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb; the dead-export count in the touched files only goes down.

Budget: 60 minutes.

## Job 1 — waste-site-descriptor-fields: six world-site descriptors stop carrying save and discovery fields nothing reads (riskiest, do first)
Files: src/data/worldSiteManifests.js, src/data/ceresShipbreak.js, src/data/sectorWonders.js, test/waste-site-descriptor-fields.test.mjs (new)
- Today's proof: `git grep -nw "recordSchemaVersion\|naturalProducer\|visibleOnDefaultRoute" -- src test scripts tools` hits only the six descriptors below; `revealRadius` also hits two unrelated locals in src/systems/scanReveal.js:113,1493 (leave those). The only reader of either block is src/systems/worldSiteKernel.js:302 (`manifest.discovery && manifest.discovery.initialDiscovered`). The save path hardcodes `save._callSerialize('asteroidSites')`, so the versions 1, 2 and 3 here claim a migration that does not exist. Nothing here is serialized, so saves keep loading unchanged.
- Delete the whole `persistence: ...` property in each of the six descriptors: src/data/worldSiteManifests.js:264, :411, :550, :659 (`Object.freeze({ collection: 'state.sites.worldById', serializer: 'asteroidSites', recordSchemaVersion: N })`), src/data/ceresShipbreak.js:77, src/data/sectorWonders.js:131.
- On the `discovery:` line next to each (worldSiteManifests.js:265, :412, :551, :660; ceresShipbreak.js:78; sectorWonders.js:132) keep only `initialDiscovered`, same value and same `Object.freeze` wrapping: `discovery: Object.freeze({ initialDiscovered: true })` (the :660 one is `false`; the two plain-object ones stay plain objects).
- Keep `WORLD_SITE_RECORD_SCHEMA_VERSION` in worldSiteKernel.js untouched: it is the one real version.
- Leftovers: `git grep -n "recordSchemaVersion\|visibleOnDefaultRoute\|naturalProducer" -- src test scripts tools design docs` returns nothing after the cut except history notes; fix any test or doc that names them.
- Test: add test/waste-site-descriptor-fields.test.mjs: import `WORLD_SITE_MANIFESTS` from src/data/worldSiteManifests.js plus the Ceres shipbreak manifest (`CERES_SHIPBREAK_MANIFEST` from src/data/ceresShipbreak.js) and every sector-wonder manifest that `appendSectorWonderPois`/sectors.js registers (find them with `git grep -n "worldSiteManifest\|WORLD_SITE_MANIFESTS" -- src/data/sectorWonders.js src/data/sectors.js`); assert no manifest has a `persistence` key, every `discovery` has exactly the key `initialDiscovered`, and `createWorldSiteRecord(manifest, {tick: 0})` from src/systems/worldSiteKernel.js gives `discoveries` of length 1 for an `initialDiscovered: true` manifest and 0 for the `false` one (worldSiteManifests.js:660).
Checks: `node --check` on the three files; `node scripts/test-kit/own-tree.mjs --own=src/data/worldSiteManifests.js,src/data/ceresShipbreak.js,src/data/sectorWonders.js,test/waste-site-descriptor-fields.test.mjs -- node --test test/waste-site-descriptor-fields.test.mjs` plus up to 4 existing tests that import these manifests (`git grep -l "worldSiteManifests\|ceresShipbreak\|sectorWonders" -- test | head -8`); `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

## Job 2 — waste-data-dead-exports: eight data modules lose exports and helper code nothing in the game, tests or tools calls
Files: src/data/modelTruthMath.js, src/data/alienEcology.js, src/data/alienFauna.js, src/data/bloomLadder.js, src/data/rockGunTape.js, src/data/wreckCourt/index.js, src/data/massSignature.js, src/data/swarmQuickStart.js, test/waste-data-dead-exports.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/data/modelTruthMath.js: delete `outlineFit` (:287), `rasterizeSlice` (:343), `fillSolidCells` (:374), `carveWedge` (:419), `mouthBearingRad` (:442), `rectanglesFromCells` (:491), `obbsFromRectangles` (:508); drop `export` on `SHIP_HULL_TARGET_LENGTH` (:4), `LOD_OUTLINE_FRACTION` (:9), `LOD_OUTLINE_MIN_WU` (:10), `MAX_SKIN_PRIMITIVES` (:11), `circleContains` (:157), `capsuleContains` (:163), `obbContains` (:175).
  - src/data/alienEcology.js: delete `ALIEN_ENTITY_STATES` (:46), `infestationModuleById` (:227), `alienStrainAt` (:834), `evidenceById` (:1149), `alienUniqueGrantById` (:1175), `STEALTH_BIO_DEFAULT_MULT` (:1449); drop `export` on `ZONE_CONTAMINATION_BASELINE` (:50), `SECTOR_CONTAMINATION_LEAN` (:68), `REVELATION_TIERS` (:159), `INFESTATION_MODULES` (:203), `SCANNER_PHANTOMS` (:1320), `CONTAMINATION_FACTION_POLICY` (:1362).
  - src/data/alienFauna.js: delete `FAUNA_DRIVES` (:39), `FAUNA_STIMULI` (:53), `COSMETIC_MICROFAUNA` (:547).
  - src/data/bloomLadder.js: delete `bloomLadderFamily` (:206), `bloomLadderForSpecies` (:217), `BLOOM_AGGRESSION_SPEED_MULT` (:244), `hostShadowPattern` (:364), `hostShadowTransponder` (:370); drop `export` on `bloomTideSector` (:278), `BLOOM_TIDE_COUNT` (:283), `BLOOM_TIDE_ROSTER` (:286), `bloomTideSeed` (:292), `HOST_SHADOW_PATTERNS` (:356).
  - src/data/rockGunTape.js: delete `tapeGunsOnlySlowdown` (:93), `tapeImpactShare` (:109); drop `export` on `ROCK_GUN_IMPACT_TAGS` (:13), `ROCK_GUN_IMPACT_CAUSES` (:17), `ROCK_GUN_GUN_TAGS` (:18), `TAPE_GUN_TTK_S` (:76), `TAPE_FIRST_THROW_FLIGHT_S` (:78).
  - src/data/wreckCourt/index.js: delete `WRECK_COURT_VERBS` (:14).
  - src/data/massSignature.js: delete `SIGNATURE_TIERS` (:157), `insideRing` (:236); drop `export` on `MASS_SHADOW_MIN_T` (:33), `MASS_SHADOW_MIN_RADIUS` (:34), `HEAT_THRUSTING` (:38), `HEAT_REACTOR_HOT` (:41), `MASS_SIGNATURE_WEIGHT` (:47), `WEIGHING_TOLERANCE_T` (:51), `HEAT_SEEKER_KIND_PROFILES` (:86), `massShadowBetween` (:208).
  - src/data/swarmQuickStart.js: delete `swarmQuickStartExtras` (:44); drop `export` on `swarmQuickStartValid` (:30).
- modelTruthMath.js: the seven dead functions are 183 lines (build scripts that used to call them do not any more; `git grep -nw outlineFit -- scripts tools` returns nothing). After the cut, `circleContains`, `capsuleContains`, `obbContains` and the `LOD_OUTLINE_*`/`MAX_SKIN_PRIMITIVES` constants may have no user left in the file: delete each one that has none, keep each one that does and just drop its `export`.
- Authored content tables (src/data/discoveryPresentation.js and the `*_BARKS` tables) are not in this job: a product call, left alone.
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-data-dead-exports.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-data-dead-exports: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/data/modelTruthMath.js", ["outlineFit","rasterizeSlice","fillSolidCells","carveWedge","mouthBearingRad","rectanglesFromCells","obbsFromRectangles"], ["SHIP_HULL_TARGET_LENGTH","LOD_OUTLINE_FRACTION","LOD_OUTLINE_MIN_WU","MAX_SKIN_PRIMITIVES","circleContains","capsuleContains","obbContains"]],
  ["src/data/alienEcology.js", ["ALIEN_ENTITY_STATES","infestationModuleById","alienStrainAt","evidenceById","alienUniqueGrantById","STEALTH_BIO_DEFAULT_MULT"], ["ZONE_CONTAMINATION_BASELINE","SECTOR_CONTAMINATION_LEAN","REVELATION_TIERS","INFESTATION_MODULES","SCANNER_PHANTOMS","CONTAMINATION_FACTION_POLICY"]],
  ["src/data/alienFauna.js", ["FAUNA_DRIVES","FAUNA_STIMULI","COSMETIC_MICROFAUNA"], []],
  ["src/data/bloomLadder.js", ["bloomLadderFamily","bloomLadderForSpecies","BLOOM_AGGRESSION_SPEED_MULT","hostShadowPattern","hostShadowTransponder"], ["bloomTideSector","BLOOM_TIDE_COUNT","BLOOM_TIDE_ROSTER","bloomTideSeed","HOST_SHADOW_PATTERNS"]],
  ["src/data/rockGunTape.js", ["tapeGunsOnlySlowdown","tapeImpactShare"], ["ROCK_GUN_IMPACT_TAGS","ROCK_GUN_IMPACT_CAUSES","ROCK_GUN_GUN_TAGS","TAPE_GUN_TTK_S","TAPE_FIRST_THROW_FLIGHT_S"]],
  ["src/data/wreckCourt/index.js", ["WRECK_COURT_VERBS"], []],
  ["src/data/massSignature.js", ["SIGNATURE_TIERS","insideRing"], ["MASS_SHADOW_MIN_T","MASS_SHADOW_MIN_RADIUS","HEAT_THRUSTING","HEAT_REACTOR_HOT","MASS_SIGNATURE_WEIGHT","WEIGHING_TOLERANCE_T","HEAT_SEEKER_KIND_PROFILES","massShadowBetween"]],
  ["src/data/swarmQuickStart.js", ["swarmQuickStartExtras"], ["swarmQuickStartValid"]],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/data/modelTruthMath.js,src/data/alienEcology.js,src/data/alienFauna.js,src/data/bloomLadder.js,src/data/rockGunTape.js,src/data/wreckCourt/index.js,src/data/massSignature.js,src/data/swarmQuickStart.js,test/waste-data-dead-exports.test.mjs -- node --test test/waste-data-dead-exports.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "modelTruthMath|alienEcology|alienFauna|bloomLadder|rockGunTape|index|massSignature|swarmQuickStart" -- test | head -8`, pick the ones that import them) through the same own-tree line; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
