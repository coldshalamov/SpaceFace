# D-WASTE-20-D — BATCH: combat, AI, migration and feature modules shed exports and helper code nothing calls, with simulation results unchanged

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #6 (652 dead exports) in design/program/waste/00b-waste-audit-2026-12-08.md W6 and W21, design/program/waste/21-dead-unwired.md (systems and other folders; src/systems/stuntCombo.js, src/combat/subsystems.js and src/core/anvilOrchardNative.js are named in W6/W21).

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb; the dead-export count in the touched files only goes down.

Budget: 60 minutes.

## Job 1 — waste-sim-dead-exports: eight combat, AI, migration and career modules lose exports nothing calls (simulation unchanged)
Files: src/combat/subsystems.js, src/systems/adventureMigration.js, src/ai/factionBehavior.js, src/ai/temperament.js, src/systems/stuntCombo.js, src/core/anvilOrchardNative.js, src/features/salvageOutfits/integration.js, src/careers/origins/careerOrigins.js, test/waste-sim-dead-exports.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/combat/subsystems.js: delete `countTurretsLost` (:57), `destroyTurret` (:75); drop `export` on `CAPITAL_OPENING_SUBSYSTEM_ID` (:5), `capitalSubsystemDisabled` (:17).
  - src/systems/adventureMigration.js: delete `RUN_ECONOMY_KEYS` (:44), `adventureRunEconomyLeak` (:46), `collateralForFit` (:87); drop `export` on `fitFingerprint` (:21).
  - src/ai/factionBehavior.js: delete `sameFactionBehaviorProfile` (:64).
  - src/ai/temperament.js: delete `temperamentLabel` (:101).
  - src/systems/stuntCombo.js: delete `STUNT_COMBO_SCHEMA_VERSION` (:6), `COMBO_WINDOW_TICKS` (:7), `COMBO_BANK_QUIET_TICKS` (:8), `MAX_CHAIN_MULT` (:9), `CHAIN_STEP` (:10), `MASS_REFERENCE_TONNES` (:13), `MAX_MASS_MULT` (:14), `rarityFactor` (:29), `trickPoints` (:31), `comboTotal` (:328); drop `export` on `PULSE_WEAPON_IDS` (:16).
  - src/core/anvilOrchardNative.js: delete `resolveOrchardRestoreBody` (:439), `resetOrchardOwnerWorld` (:631), `orchardReadyTransferEntryCurrent` (:1658).
  - src/features/salvageOutfits/integration.js: delete `SALVAGE_OUTFITS_INTEGRATION` (:13); drop `export` on `installSalvageOutfitsPresentation` (:38).
  - src/careers/origins/careerOrigins.js: delete `CAREER_ORIGINS_CONTRACT` (:1319); drop `export` on `CAREER_ORIGINS_SCHEMA_ID` (:88), `CAREER_ORIGINS_SCHEMA_VERSION` (:89), `offerCareerOriginsAtDock` (:427).
- These run in the sim step or its setup, so a dead export must be dead for real: also run `git grep -nw <name> -- src/runtime src/sim scripts/sf-sim.mjs`. A save-read field is never touched: if a name is the key of something a save loads, keep it and say so.
- stuntCombo.js: seven dead constants (:6-:14) and three one-line functions (`rarityFactor` :29, `trickPoints` :31, `comboTotal` :328). Keep every other constant (`GUN_KILL_SCORE`, `RARITY_MULT`, `STUNT_REP_BY_RARITY` and the rest are read elsewhere).
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-sim-dead-exports.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-sim-dead-exports: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/combat/subsystems.js", ["countTurretsLost","destroyTurret"], ["CAPITAL_OPENING_SUBSYSTEM_ID","capitalSubsystemDisabled"]],
  ["src/systems/adventureMigration.js", ["RUN_ECONOMY_KEYS","adventureRunEconomyLeak","collateralForFit"], ["fitFingerprint"]],
  ["src/ai/factionBehavior.js", ["sameFactionBehaviorProfile"], []],
  ["src/ai/temperament.js", ["temperamentLabel"], []],
  ["src/systems/stuntCombo.js", ["STUNT_COMBO_SCHEMA_VERSION","COMBO_WINDOW_TICKS","COMBO_BANK_QUIET_TICKS","MAX_CHAIN_MULT","CHAIN_STEP","MASS_REFERENCE_TONNES","MAX_MASS_MULT","rarityFactor","trickPoints","comboTotal"], ["PULSE_WEAPON_IDS"]],
  ["src/core/anvilOrchardNative.js", ["resolveOrchardRestoreBody","resetOrchardOwnerWorld","orchardReadyTransferEntryCurrent"], []],
  ["src/features/salvageOutfits/integration.js", ["SALVAGE_OUTFITS_INTEGRATION"], ["installSalvageOutfitsPresentation"]],
  ["src/careers/origins/careerOrigins.js", ["CAREER_ORIGINS_CONTRACT"], ["CAREER_ORIGINS_SCHEMA_ID","CAREER_ORIGINS_SCHEMA_VERSION","offerCareerOriginsAtDock"]],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/combat/subsystems.js,src/systems/adventureMigration.js,src/ai/factionBehavior.js,src/ai/temperament.js,src/systems/stuntCombo.js,src/core/anvilOrchardNative.js,src/features/salvageOutfits/integration.js,src/careers/origins/careerOrigins.js,test/waste-sim-dead-exports.test.mjs -- node --test test/waste-sim-dead-exports.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "subsystems|adventureMigration|factionBehavior|temperament|stuntCombo|anvilOrchardNative|integration|careerOrigins" -- test | head -8`, pick the ones that import them) through the same own-tree line; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

## Job 2 — waste-tools-dead-exports: lab, perf, league, convoy and presentation modules lose exports nothing calls
Files: src/testing/lab/proofSixtySeconds.js, src/testing/perf/statsGlIntegration.js, src/sports/kineticLeague/rivals.js, src/sports/kineticLeague/discover.js, src/features/convoyRaid/train.js, src/features/convoyRaid/route.js, src/presentation/travelChoreography.js, src/presentation/miningChoreography.js, test/waste-tools-dead-exports.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/testing/lab/proofSixtySeconds.js: delete `runProofGrabProbe` (:1525); drop `export` on `PROOF_CENSUS_SETTLE_TICKS` (:52), `isWorkEntity` (:195), `isPatrolEntity` (:219), `pocketAnchorGlobal` (:274), `PAD_STD` (:389), `buildProofPadTape` (:429), `censusProofPocket` (:835), `censusProofPockets` (:839), `countDetected` (:1062), `missingBeats` (:1066), `leftoverCells` (:1071), `printProofBeatTableCli` (:1833).
  - src/testing/perf/statsGlIntegration.js: delete `getStatsGlInstance` (:21), `disposeStatsGl` (:177); drop `export` on `hideStatsGl` (:139), `showStatsGl` (:149).
  - src/sports/kineticLeague/rivals.js: delete `RIVAL_IDS` (:86), `describeRival` (:92); drop `export` on `wallForce` (:18), `shadeForce` (:24), `watchForce` (:40), `chargeForce` (:70).
  - src/sports/kineticLeague/discover.js: delete `maybeEnterLeague` (:57); drop `export` on `LEAGUE_GATE` (:8), `leagueGateWorld` (:10).
  - src/features/convoyRaid/train.js: delete `planRecoveryTow` (:356); drop `export` on `TRAIN_LIMITS` (:8).
  - src/features/convoyRaid/route.js: delete `crossesExtractionFork` (:130).
  - src/presentation/travelChoreography.js: delete `validateTravelChoreography` (:72); drop `export` on `TRAVEL_CHOREOGRAPHY_PHASES` (:4).
  - src/presentation/miningChoreography.js: delete `MINING_CHOREOGRAPHY_VERSION` (:4), `validateMiningChoreography` (:77); drop `export` on `MINING_CHOREOGRAPHY_PHASES` (:6), `MINING_PRESENTATION_CUE_IDS` (:18).
- proofSixtySeconds.js `runProofGrabProbe` is 71 lines of probe with no caller: delete it and the helpers only it used (`git grep -nw` each helper first; `isWorkEntity`, `censusProofPocket` and the other listed internal-only names keep their code and lose only `export`).
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-tools-dead-exports.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-tools-dead-exports: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/testing/lab/proofSixtySeconds.js", ["runProofGrabProbe"], ["PROOF_CENSUS_SETTLE_TICKS","isWorkEntity","isPatrolEntity","pocketAnchorGlobal","PAD_STD","buildProofPadTape","censusProofPocket","censusProofPockets","countDetected","missingBeats","leftoverCells","printProofBeatTableCli"]],
  ["src/testing/perf/statsGlIntegration.js", ["getStatsGlInstance","disposeStatsGl"], ["hideStatsGl","showStatsGl"]],
  ["src/sports/kineticLeague/rivals.js", ["RIVAL_IDS","describeRival"], ["wallForce","shadeForce","watchForce","chargeForce"]],
  ["src/sports/kineticLeague/discover.js", ["maybeEnterLeague"], ["LEAGUE_GATE","leagueGateWorld"]],
  ["src/features/convoyRaid/train.js", ["planRecoveryTow"], ["TRAIN_LIMITS"]],
  ["src/features/convoyRaid/route.js", ["crossesExtractionFork"], []],
  ["src/presentation/travelChoreography.js", ["validateTravelChoreography"], ["TRAVEL_CHOREOGRAPHY_PHASES"]],
  ["src/presentation/miningChoreography.js", ["MINING_CHOREOGRAPHY_VERSION","validateMiningChoreography"], ["MINING_CHOREOGRAPHY_PHASES","MINING_PRESENTATION_CUE_IDS"]],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/testing/lab/proofSixtySeconds.js,src/testing/perf/statsGlIntegration.js,src/sports/kineticLeague/rivals.js,src/sports/kineticLeague/discover.js,src/features/convoyRaid/train.js,src/features/convoyRaid/route.js,src/presentation/travelChoreography.js,src/presentation/miningChoreography.js,test/waste-tools-dead-exports.test.mjs -- node --test test/waste-tools-dead-exports.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "proofSixtySeconds|statsGlIntegration|rivals|discover|train|route|travelChoreography|miningChoreography" -- test | head -8`, pick the ones that import them) through the same own-tree line; check:sim:quick is not needed (no simulation file).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
