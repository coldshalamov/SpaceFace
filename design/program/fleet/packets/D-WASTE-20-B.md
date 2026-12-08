# D-WASTE-20-B — BATCH: the renderer folder sheds sixteen modules' worth of exports and helpers that nothing draws or calls, so less code loads at boot

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #6 (652 dead exports) in design/program/waste/00b-waste-audit-2026-12-08.md W6 and W21, design/program/waste/21-dead-unwired.md (render folder, 99 dead exports outside every queued job).

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; check:sim:quick is not needed (no simulation file); the dead-export count in the touched files only goes down.

Budget: 60 minutes.

## Job 1 — waste-render-dead-exports-a: eight render modules (thruster recipes, fauna geometry, buffers) lose code nothing calls
Files: src/render/thruster/recipes/schema.js, src/render/openFaunaBatch2Geometry.js, src/render/thruster/thrusterAllocator.js, src/render/staticChildMatrices.js, src/render/thruster/geometry/segmentedPlumeGeometry.js, src/render/vfxProfiles.js, src/render/thruster/recipes/validate.js, src/render/dynamicBufferRanges.js, test/waste-render-dead-exports-a.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/render/thruster/recipes/schema.js: delete `FIELD_CONSTRAINTS` (:40), `LIVE_SEAM_FIELDS` (:96).
  - src/render/openFaunaBatch2Geometry.js: delete `createFinStrip` (:304); drop `export` on `mergeFaunaGeometries` (:90), `createFoldedLobe` (:113), `createFoldedSac` (:213), `createThickCuppedVessel` (:256).
  - src/render/thruster/thrusterAllocator.js: delete `extractAuthoredThrusterEmpties` (:286); drop `export` on `DEFAULT_HULL_LENGTH_PER_RADIUS` (:38).
  - src/render/staticChildMatrices.js: delete `freezeHiddenSubtreeMatrices` (:221).
  - src/render/thruster/geometry/segmentedPlumeGeometry.js: delete `createQualityGeometrySet` (:63).
  - src/render/vfxProfiles.js: delete `primaryEnginePartId` (:259); drop `export` on `partIdFromUrl` (:244), `PROJECTILE_TRAIL_PROFILES` (:611).
  - src/render/thruster/recipes/validate.js: delete `parseAndValidateRecipe` (:286).
  - src/render/dynamicBufferRanges.js: delete `resetDynamicComponentSpan` (:518), `disposeDynamicBufferOwner` (:905), `getDynamicBufferOwnerDiagnostics` (:1055).
- schema.js `FIELD_CONSTRAINTS` (52 lines) and validate.js `parseAndValidateRecipe` may be each other's only user: delete both, and if validate.js or schema.js is then left with no export used by anyone, keep the file and report it.
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-render-dead-exports-a.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-render-dead-exports-a: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/render/thruster/recipes/schema.js", ["FIELD_CONSTRAINTS","LIVE_SEAM_FIELDS"], []],
  ["src/render/openFaunaBatch2Geometry.js", ["createFinStrip"], ["mergeFaunaGeometries","createFoldedLobe","createFoldedSac","createThickCuppedVessel"]],
  ["src/render/thruster/thrusterAllocator.js", ["extractAuthoredThrusterEmpties"], ["DEFAULT_HULL_LENGTH_PER_RADIUS"]],
  ["src/render/staticChildMatrices.js", ["freezeHiddenSubtreeMatrices"], []],
  ["src/render/thruster/geometry/segmentedPlumeGeometry.js", ["createQualityGeometrySet"], []],
  ["src/render/vfxProfiles.js", ["primaryEnginePartId"], ["partIdFromUrl","PROJECTILE_TRAIL_PROFILES"]],
  ["src/render/thruster/recipes/validate.js", ["parseAndValidateRecipe"], []],
  ["src/render/dynamicBufferRanges.js", ["resetDynamicComponentSpan","disposeDynamicBufferOwner","getDynamicBufferOwnerDiagnostics"], []],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/render/thruster/recipes/schema.js,src/render/openFaunaBatch2Geometry.js,src/render/thruster/thrusterAllocator.js,src/render/staticChildMatrices.js,src/render/thruster/geometry/segmentedPlumeGeometry.js,src/render/vfxProfiles.js,src/render/thruster/recipes/validate.js,src/render/dynamicBufferRanges.js,test/waste-render-dead-exports-a.test.mjs -- node --test test/waste-render-dead-exports-a.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "schema|openFaunaBatch2Geometry|thrusterAllocator|staticChildMatrices|segmentedPlumeGeometry|vfxProfiles|validate|dynamicBufferRanges" -- test | head -8`, pick the ones that import them) through the same own-tree line; check:sim:quick is not needed (no simulation file).

## Job 2 — waste-render-dead-exports-b: eight more render modules (energy, trails, sigils, camera) lose code nothing calls
Files: src/render/energy/energyMaterials.js, src/render/engineTrailSurfaces.js, src/render/thruster/ribbon/exhaustLag.js, src/render/vfx/hazardArcVfx.js, src/render/selectionSigil.js, src/render/shipMicroMotion.js, src/render/thruster/systems/familyFleet.js, src/render/camera.js, test/waste-render-dead-exports-b.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/render/energy/energyMaterials.js: delete `bindEnergyDepth` (:674).
  - src/render/engineTrailSurfaces.js: delete `hideTrailStreakMesh` (:503), `isProceduralTrailMaterial` (:507); drop `export` on `RIBBON_BANK_GAIN` (:53), `RIBBON_BANK_RISE` (:54), `createRibbonTrailMaterial` (:219), `createBatchedRibbonTrailMaterial` (:271), `createTrailStreakMaterial` (:346).
  - src/render/thruster/ribbon/exhaustLag.js: delete `straightCenterlineTip` (:180).
  - src/render/vfx/hazardArcVfx.js: delete `hazardTotemVisualDiagnostics` (:738); drop `export` on `isHazardTotemEntity` (:253), `buildArcCoilVisual` (:260).
  - src/render/selectionSigil.js: delete `SIGIL_RUNE_CELLS` (:122); drop `export` on `SELECTION_SIGIL_RENDER_ORDER` (:48), `SIGIL_RADIUS_SCALE` (:57), `SIGIL_RADIUS_MIN` (:58), `SIGIL_RADIUS_MAX` (:61), `SIGIL_RETRACT_SECONDS` (:64), `classifySelectionSubject` (:101), `SIGIL_OBJECT_SCALE` (:108), `SIGIL_HULL_BASE_RADII` (:116), `SIGIL_RUNE_GAP_MIN` (:117), `SIGIL_RUNE_GAP_MAX` (:118), `SIGIL_PARALLAX_MIN` (:119), `SIGIL_PARALLAX_MAX` (:120), `SIGIL_BREATH_SECONDS` (:135), `SIGIL_EMBERS` (:137), `SIGIL_POST_HEIGHT_RADII` (:138), `SIGIL_POST_HEIGHT_MIN` (:139), `SIGIL_POST_HEIGHT_MAX` (:140), `SIGIL_OBJECT_ALPHA` (:142).
  - src/render/shipMicroMotion.js: delete `setCraftMicroMotionSettledSkipForBench` (:95), `getCraftMicroMotionSettledSkipForBench` (:98); drop `export` on `SUB_TUMBLE_REF_DAMAGE` (:352), `SUB_TUMBLE_REF_IMPULSE` (:353), `SUB_TUMBLE_REF_MASS` (:354), `SUB_TUMBLE_S_MIN` (:355), `SUB_TUMBLE_S_MAX` (:356), `SUB_TUMBLE_BELL_HEAT` (:357), `TUMBLE_READ_ROLL` (:358), `TUMBLE_READ_PITCH` (:359), `TUMBLE_LOFT_MAX_WU` (:365), `TUMBLE_LOFT_RADII` (:366), `tumbleLoftTarget` (:372), `LINE_HAUL_STRETCH` (:620), `LINE_HAUL_BANK` (:621), `LINE_HAUL_YAW` (:622).
  - src/render/thruster/systems/familyFleet.js: delete `FLEET_INITIAL_SOCKETS_PER_FAMILY` (:54), `FLEET_MAX_SOCKETS_PER_FAMILY` (:56), `familyFleetProfileIds` (:740).
  - src/render/camera.js: delete `isPhotoModeActive` (:240); drop `export` on `MASSLINE_RELEASE_ZOOM_MIN` (:209), `MASSLINE_RELEASE_ZOOM_MAX` (:210), `MASSLINE_RELEASE_ZOOM_DURATION_S` (:211), `CAMERA_HOLD_S` (:213), `DEATH_CAM_HOLD_S` (:214), `DEATH_CAM_PUSH_ZOOM` (:215), `PHOTO_PAN_SPEED_WU_S` (:235), `resolveMasslineReleaseCameraCue` (:422).
- shipMicroMotion.js `setCraftMicroMotionSettledSkipForBench` and `getCraftMicroMotionSettledSkipForBench` are bench seams with no caller: delete them together with the module-level flag they set, only if `git grep -nw` on the flag shows nothing else reads it (if something reads it, keep the flag and delete just the two functions).
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-render-dead-exports-b.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-render-dead-exports-b: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/render/energy/energyMaterials.js", ["bindEnergyDepth"], []],
  ["src/render/engineTrailSurfaces.js", ["hideTrailStreakMesh","isProceduralTrailMaterial"], ["RIBBON_BANK_GAIN","RIBBON_BANK_RISE","createRibbonTrailMaterial","createBatchedRibbonTrailMaterial","createTrailStreakMaterial"]],
  ["src/render/thruster/ribbon/exhaustLag.js", ["straightCenterlineTip"], []],
  ["src/render/vfx/hazardArcVfx.js", ["hazardTotemVisualDiagnostics"], ["isHazardTotemEntity","buildArcCoilVisual"]],
  ["src/render/selectionSigil.js", ["SIGIL_RUNE_CELLS"], ["SELECTION_SIGIL_RENDER_ORDER","SIGIL_RADIUS_SCALE","SIGIL_RADIUS_MIN","SIGIL_RADIUS_MAX","SIGIL_RETRACT_SECONDS","classifySelectionSubject","SIGIL_OBJECT_SCALE","SIGIL_HULL_BASE_RADII","SIGIL_RUNE_GAP_MIN","SIGIL_RUNE_GAP_MAX","SIGIL_PARALLAX_MIN","SIGIL_PARALLAX_MAX","SIGIL_BREATH_SECONDS","SIGIL_EMBERS","SIGIL_POST_HEIGHT_RADII","SIGIL_POST_HEIGHT_MIN","SIGIL_POST_HEIGHT_MAX","SIGIL_OBJECT_ALPHA"]],
  ["src/render/shipMicroMotion.js", ["setCraftMicroMotionSettledSkipForBench","getCraftMicroMotionSettledSkipForBench"], ["SUB_TUMBLE_REF_DAMAGE","SUB_TUMBLE_REF_IMPULSE","SUB_TUMBLE_REF_MASS","SUB_TUMBLE_S_MIN","SUB_TUMBLE_S_MAX","SUB_TUMBLE_BELL_HEAT","TUMBLE_READ_ROLL","TUMBLE_READ_PITCH","TUMBLE_LOFT_MAX_WU","TUMBLE_LOFT_RADII","tumbleLoftTarget","LINE_HAUL_STRETCH","LINE_HAUL_BANK","LINE_HAUL_YAW"]],
  ["src/render/thruster/systems/familyFleet.js", ["FLEET_INITIAL_SOCKETS_PER_FAMILY","FLEET_MAX_SOCKETS_PER_FAMILY","familyFleetProfileIds"], []],
  ["src/render/camera.js", ["isPhotoModeActive"], ["MASSLINE_RELEASE_ZOOM_MIN","MASSLINE_RELEASE_ZOOM_MAX","MASSLINE_RELEASE_ZOOM_DURATION_S","CAMERA_HOLD_S","DEATH_CAM_HOLD_S","DEATH_CAM_PUSH_ZOOM","PHOTO_PAN_SPEED_WU_S","resolveMasslineReleaseCameraCue"]],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/render/energy/energyMaterials.js,src/render/engineTrailSurfaces.js,src/render/thruster/ribbon/exhaustLag.js,src/render/vfx/hazardArcVfx.js,src/render/selectionSigil.js,src/render/shipMicroMotion.js,src/render/thruster/systems/familyFleet.js,src/render/camera.js,test/waste-render-dead-exports-b.test.mjs -- node --test test/waste-render-dead-exports-b.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "energyMaterials|engineTrailSurfaces|exhaustLag|hazardArcVfx|selectionSigil|shipMicroMotion|familyFleet|camera" -- test | head -8`, pick the ones that import them) through the same own-tree line; check:sim:quick is not needed (no simulation file).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
