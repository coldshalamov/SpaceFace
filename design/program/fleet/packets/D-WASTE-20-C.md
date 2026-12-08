# D-WASTE-20-C — BATCH: the screens folder sheds unused helper code in the ship sheet, orrery instruments and shared widgets

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #6 (652 dead exports) in design/program/waste/00b-waste-audit-2026-12-08.md W6 and W21, design/program/waste/21-dead-unwired.md (ui folder; the two large dead painters in src/ui/asteroid/asteroidRenderer2d.js and src/ui/orrery/stopDial.js belong to plan jobs fh2-converge-dead-ui-modules-delete and fh2-engine-render-render-dead-delete and are not touched here).

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; check:sim:quick is not needed (no simulation file); the dead-export count in the touched files only goes down.

Budget: 60 minutes.

## Job 1 — waste-ui-dead-exports-ship: the ship-sheet screens and two shared UI helpers lose unused exports
Files: src/ui/ship/loadoutPresets.js, src/ui/ship/partFacts.js, src/ui/ship/traitTags.js, src/ui/ship/fitReadout.js, src/ui/ship/shipSheet.js, src/ui/ship/shipStats.js, src/ui/canvasFonts.js, src/ui/quitGame.js, test/waste-ui-dead-exports-ship.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/ui/ship/loadoutPresets.js: delete `canSavePresetForHull` (:377), `isControlGunDefId` (:389); drop `export` on `normalizeLoadoutPreset` (:153), `deriveLoadoutPresetLabel` (:276).
  - src/ui/ship/partFacts.js: delete `partFactsForIds` (:394), `intentLabelFor` (:428); drop `export` on `tierNumberFor` (:95), `roleForPart` (:172), `intentForPart` (:269), `sentenceForPart` (:319).
  - src/ui/ship/traitTags.js: delete `signedTenthsText` (:22).
  - src/ui/ship/fitReadout.js: delete `turnRadiusSentence` (:165); drop `export` on `oneLineSentence` (:30).
  - src/ui/ship/shipSheet.js: delete `shipStatRows` (:251).
  - src/ui/ship/shipStats.js: delete `statValueFor` (:171); drop `export` on `POWER_REFERENCE_DRAW_PER_S` (:107), `GENERALIST_IDENTITY` (:132), `generalistGlossForMean` (:140), `GENERALIST_SPREAD` (:147), `speedRawFor` (:288), `powerRawFor` (:335), `comparisonScaleNote` (:585).
  - src/ui/canvasFonts.js: delete `canvasFontScaled` (:80); drop `export` on `invalidateCanvasFonts` (:57).
  - src/ui/quitGame.js: delete `isDesktopQuitAvailable` (:42).
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-ui-dead-exports-ship.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-ui-dead-exports-ship: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/ui/ship/loadoutPresets.js", ["canSavePresetForHull","isControlGunDefId"], ["normalizeLoadoutPreset","deriveLoadoutPresetLabel"]],
  ["src/ui/ship/partFacts.js", ["partFactsForIds","intentLabelFor"], ["tierNumberFor","roleForPart","intentForPart","sentenceForPart"]],
  ["src/ui/ship/traitTags.js", ["signedTenthsText"], []],
  ["src/ui/ship/fitReadout.js", ["turnRadiusSentence"], ["oneLineSentence"]],
  ["src/ui/ship/shipSheet.js", ["shipStatRows"], []],
  ["src/ui/ship/shipStats.js", ["statValueFor"], ["POWER_REFERENCE_DRAW_PER_S","GENERALIST_IDENTITY","generalistGlossForMean","GENERALIST_SPREAD","speedRawFor","powerRawFor","comparisonScaleNote"]],
  ["src/ui/canvasFonts.js", ["canvasFontScaled"], ["invalidateCanvasFonts"]],
  ["src/ui/quitGame.js", ["isDesktopQuitAvailable"], []],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/ui/ship/loadoutPresets.js,src/ui/ship/partFacts.js,src/ui/ship/traitTags.js,src/ui/ship/fitReadout.js,src/ui/ship/shipSheet.js,src/ui/ship/shipStats.js,src/ui/canvasFonts.js,src/ui/quitGame.js,test/waste-ui-dead-exports-ship.test.mjs -- node --test test/waste-ui-dead-exports-ship.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "loadoutPresets|partFacts|traitTags|fitReadout|shipSheet|shipStats|canvasFonts|quitGame" -- test | head -8`, pick the ones that import them) through the same own-tree line; check:sim:quick is not needed (no simulation file).

## Job 2 — waste-ui-dead-exports-instruments: orrery instruments, glyph and widget helpers lose unused exports
Files: src/ui/orrery/chartInstruments.js, src/ui/orrery/archiveInstruments.js, src/ui/orrery/flightCluster.js, src/ui/uiPrimitives.js, src/ui/watchlist.js, src/ui/views/fhGlyphs.js, src/ui/views/menuFrames.js, test/waste-ui-dead-exports-instruments.test.mjs (new)
- Rule for every name below: first run `git grep -nw <name> -- src test scripts tools` at HEAD. One hit (its own declaration) means dead: delete the declaration, its docblock or comment lines, and any private helper, constant or import that only it used (re-check each helper with git grep -w after the cut). Hits only inside its own file mean drop the `export` keyword and keep the code. Any hit in another file means the finding is stale: leave that name and say so in the receipt. Line numbers are today's snapshot, find by name.
  - src/ui/orrery/chartInstruments.js: delete `drawSensorLattice` (:307); drop `export` on `polylineMeasure` (:102), `drawLensHalo` (:340), `sectorTokenCanvas` (:427), `factionCrestCanvas` (:456), `drawFallbackToken` (:493), `drawFeatherPool` (:589).
  - src/ui/orrery/archiveInstruments.js: delete `archiveGaugeSvg` (:160); drop `export` on `ARCHIVE_DIAL` (:57).
  - src/ui/orrery/flightCluster.js: delete `CLUSTER_GEOMETRY` (:1274).
  - src/ui/uiPrimitives.js: delete `dataBar` (:123), `setDataBar` (:141), `assetStage` (:175); drop `export` on `sfSelect` (:207).
  - src/ui/watchlist.js: delete `WATCHLIST_SCHEMA_VERSION` (:21), `WATCH_KINDS` (:34); drop `export` on `WATCH_KIND_FOR_TYPE` (:28).
  - src/ui/views/fhGlyphs.js: delete `FH_GLYPH_NAMES` (:45), `hasFhGlyph` (:48).
  - src/ui/views/menuFrames.js: delete `TITLE_PLATE_SRC` (:30).
- chartInstruments.js `drawSensorLattice` (32 lines) and archiveInstruments.js `archiveGaugeSvg` (18 lines) are painters with no caller; uiPrimitives.js `dataBar`, `setDataBar`, `assetStage` are widgets with no caller. After the cut, drop any CSS class or style rule that only they emitted ONLY if `git grep -n "<class>" -- src styles` shows no other user; otherwise leave the CSS.
- If a file ends with no export and no importer anywhere, do not delete the file here (module removal edits the generated module lists); keep it and say so in the receipt.
- Leftovers: after the cuts, `git grep -n "<each deleted name>" -- src test scripts tools design docs` must return nothing except history notes; fix any test, script or doc that still names one (a test that only covered a deleted export is deleted with it, one that covers other things loses just that case).
- Test: add test/waste-ui-dead-exports-instruments.test.mjs, a source-text guard that reads each file and fails if a deleted name is still declared or a de-exported name still carries `export`. Skeleton (fix the ROWS to the names you actually cut):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// waste-ui-dead-exports-instruments: each name is gone, or no longer exported, and the file still parses.
const ROWS = [
  ["src/ui/orrery/chartInstruments.js", ["drawSensorLattice"], ["polylineMeasure","drawLensHalo","sectorTokenCanvas","factionCrestCanvas","drawFallbackToken","drawFeatherPool"]],
  ["src/ui/orrery/archiveInstruments.js", ["archiveGaugeSvg"], ["ARCHIVE_DIAL"]],
  ["src/ui/orrery/flightCluster.js", ["CLUSTER_GEOMETRY"], []],
  ["src/ui/uiPrimitives.js", ["dataBar","setDataBar","assetStage"], ["sfSelect"]],
  ["src/ui/watchlist.js", ["WATCHLIST_SCHEMA_VERSION","WATCH_KINDS"], ["WATCH_KIND_FOR_TYPE"]],
  ["src/ui/views/fhGlyphs.js", ["FH_GLYPH_NAMES","hasFhGlyph"], []],
  ["src/ui/views/menuFrames.js", ["TITLE_PLATE_SRC"], []],
];
for (const [file, gone, kept] of ROWS) {
  test(`${file}: dead exports are gone, internal-only names are not exported`, () => {
    const src = readFileSync(file, 'utf8');
    for (const n of gone) assert.doesNotMatch(src, new RegExp(`\\b(export\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should be deleted`);
    for (const n of kept) assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?(const|let|function|class)\\s+${n}\\b`), `${n} should not be exported`);
  });
}
```
Checks: `node --check` on each file; `node scripts/test-kit/own-tree.mjs --own=src/ui/orrery/chartInstruments.js,src/ui/orrery/archiveInstruments.js,src/ui/orrery/flightCluster.js,src/ui/uiPrimitives.js,src/ui/watchlist.js,src/ui/views/fhGlyphs.js,src/ui/views/menuFrames.js,test/waste-ui-dead-exports-instruments.test.mjs -- node --test test/waste-ui-dead-exports-instruments.test.mjs` plus up to 4 existing tests that import these modules (`git grep -lE "chartInstruments|archiveInstruments|flightCluster|uiPrimitives|watchlist|fhGlyphs|menuFrames" -- test | head -8`, pick the ones that import them) through the same own-tree line; check:sim:quick is not needed (no simulation file).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
