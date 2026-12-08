# D-WASTE-18-B — BATCH: the mercy and plant scenes find their station and its dock ring through one shared helper instead of scanning every entity

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register findings #37 and #34 (design/program/waste/README.md; evidence design/program/waste/05-systems-plants-spectrum-mobile.md F5 and F2).

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag. This packet moves the first slice of each sweep (8 files each, the cap); the rest follows in the same shape in a later cluster.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) prints sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — waste-dock-radius-fallback: one dock-radius helper for the plant dock rings (riskiest, do first)
Files: src/systems/plantEntityViews.js, src/systems/plants/pl105Standoff.js, src/systems/plants/pl107EmptySlot.js, src/systems/plants/pl128TheSurge.js, src/systems/plants/pl130TheStamp.js, src/systems/plants/pl178SlingshotHour.js, src/systems/plants/pl180ChalkThief.js, src/systems/plants/pl181HotCargo.js, test/plants-dock-radius-fallback.test.mjs (new)
- Add to src/systems/plantEntityViews.js (beside plantStationById, :32-47):
```js
/** data.dockRadius when positive, else a flat radius when given, else the size rule L90/S60/other 72. */
export function dockRadiusFallback(station, { size = station?.size, flatWu = null } = {}) {
  const d = station?.data;
  if (Number.isFinite(d?.dockRadius) && d.dockRadius > 0) return d.dockRadius;
  if (flatWu !== null) return flatWu;
  return size === 'L' ? 90 : size === 'S' ? 60 : 72;
}
```
- Each of the seven plants has an identical exported `dockRadiusOf(station)` (pl105Standoff.js:42-48, pl107EmptySlot.js:46-52, pl128TheSurge.js:50-56, pl130TheStamp.js:51-57, pl178SlingshotHour.js:45-51, pl180ChalkThief.js:39-45, pl181HotCargo.js:43-49). Keep the exported name and its callers, replace the body with: `if (!station) return 72; return dockRadiusFallback(station, { size: station.size || station.data?.size });` (the data.size read keeps today's result for a station with no top-level size). Import `dockRadiusFallback` from '../plantEntityViews.js' (check each file's existing import line first).
- This job leaves the other 3 dockRadiusOf plants (pl182FlagTruce, pl183TheWeather, pl199TheJug), the ~16 inline size-rule plants (anselsDish, borrowedLadder, coatRack, coffeeHatch, coveredWindow, farePool x2, goodWord, kidMechanic, lanternLoan, looseBolts, nightBell, overtimeMug, secondChair, theSampler, tipJar, walkingLunch, windowWarmer: they pass `{ size: station.size }`, no data read) and the five flat-90 plants (pl260FiftiethVisit, pl267QueuePass, pl356ParadeBerth, pl360RainCheck, pl362NameOnPlate: they pass `{ flatWu: TUNING.dockRadiusFallbackWu }`) for the next cluster. Do not change the 72 vs 80 mismatch with stationBubbles.baseRadiusOf: results stay identical.
Test (new, test/plants-dock-radius-fallback.test.mjs): table over {data.dockRadius positive, data.dockRadius 0, none} x {size L, S, M, absent, size only in data} comparing each of the seven plants' exported `dockRadiusOf` to the old body written out in the test; plus `dockRadiusFallback(s, { flatWu: 90 })` returns 90 with no dockRadius and the dockRadius when present; null station returns 72 through `dockRadiusOf`.
Checks: `node scripts/test-kit/own-tree.mjs --own=<the job's files> -- node --test test/plants-dock-radius-fallback.test.mjs`, plus the existing tests for those seven plants (`git grep -l "pl105\|pl107\|pl128\|pl130\|pl178\|pl180\|pl181" -- test | head -12`); `node --check` on each edited file; check:sim:quick through game-lock (exact hash).

## Job 2 — waste-plant-station-lookup: eight plants use plantStationById instead of scanning every entity
Files: src/systems/plants/pl171RattleInB.js, src/systems/plants/pl172ShadeMarket.js, src/systems/plants/pl235CleanWeld.js, src/systems/plants/pl333NoQuestionsShelf.js, src/systems/plants/pl334WindBreakChain.js, src/systems/plants/pl335DawnLine.js, src/systems/plants/pl336LampKeeper.js, src/systems/plants/pl337HonorUrn.js, test/plants-station-lookup-shared.test.mjs (new)
Each file has the same hand scan (`[...entities.values()]`, skip dead and non-station rows, skip gates, match `data.stationId`): pl171 :108-120 `_station`, pl172 `_scarCenter` (~:100-112, returns the row's pos), pl235 :111-123, pl333 :152-164, pl334 :150-162, pl335, pl336, pl337 (each a `_station(s)` in the same shape, find with `git grep -n "entities.values()\]" -- <file>`).
- Add `import { plantStationById } from '../plantEntityViews.js';` to each file.
- Replace each body: `_station(s) { return plantStationById(s, <THAT_FILE>_TUNING.stationId); }` (keep the file's own tuning constant name: RATTLE_IN_B_TUNING, CLEAN_WELD_TUNING, SHELF_TUNING, WIND_BREAK_TUNING, DAWN_LINE_TUNING, LAMP_KEEPER_TUNING, HONOR_URN_TUNING). pl172: `_scarCenter(s) { const e = plantStationById(s, SHADE_MARKET_TUNING.stationId); return e ? e.pos : null; }`. Keep the one-line doc comment. Callers see the same row, and null when absent.
- Why identical: the helper matches the same live station row (index first, then the stations list, then the entity map) and the old copies' extra gate/wormhole skip never fires for these ids; the test proves it from data.
Test (new, test/plants-station-lookup-shared.test.mjs): for each of the eight plants import its exported plant object and tuning; (a) state with an entity Map holding a dead station row with the plant's stationId first and a live one second: `_station` (pl172: `_scarCenter`) returns the live row; (b) a state with only a Map of entities (no entityIndex) still works; (c) an empty or missing entities returns null; (d) in src/data/sectors.js `STATION_BY_ID.get(<stationId>)` exists and has neither `isGate` nor `isWormhole` true, for each of the eight ids (so the dropped gate skip cannot matter). If any of the eight files' existing tests pass entities as a plain array, keep that test green by adding the array as `state.entityList` in the test fixture (note it in the receipt).
Checks: `node scripts/test-kit/own-tree.mjs --own=<the job's files> -- node --test test/plants-station-lookup-shared.test.mjs`, plus the existing tests for those eight plants (`git grep -l "pl171\|pl172\|pl235\|pl333\|pl334\|pl335\|pl336\|pl337" -- test | head -12`); `node --check` on each edited file; check:sim:quick through game-lock (exact hash).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Rules every job carries: a delete greps for leftovers (imports, tests, docs that name it); a new event or flag names its consumer and a test that fires it; a behaviour change that a test pins updates that test in the same commit; never `git add` a path that is not the job's. Results stay identical: check:sim:quick must print the golden hash.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, src/systems/survivalRecords.js, src/systems/missionStoryOps.js, src/data/stationBubbles.js, design/program/engine/replays, any plant day length (240), and anything outside each job's files.
