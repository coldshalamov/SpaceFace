# fh2-wire-r4-sweep-restore: HEAD imports a file the R4 commit deleted, and that commit undid four landed jobs

**Tier 3, 40 min. Lead call (wire audit 8, 12-11).** Commit `26760d7294f` ("R4: ... instance-table-feed-b closed by decision", 06:35) was meant to touch plan files only. It swept in 43 other files from other agents' staged work, and several of those hunks reverse work already landed under its own tag. At HEAD the game cannot load.

## What is broken (found by `git ls-tree`, not by a boot)
- `src/runtime/adventureArrival.js` is deleted at HEAD, yet `src/render/renderer.js:119`, `src/render/cameraDirector.js:6` and `src/render/vfx.js:520` import it, and `src/ui/gameGraphModules.js` lists it. Every boot fails at module load. The file sits in the working tree and is staged (`A`) but not committed. Its test `test/helios-arrival-frame.test.mjs` was deleted by the same commit. Landed job: `fh2-look-world-helios-arrival-frame` (716ed79761b).
- Returning pilots (landed `fh2-content-first-hour-swarm-returning-pilot`, cbfe6f2a87f) is undone at HEAD: `recordFirstHourVerb` / `bindFirstHourVerbs` removed from `src/systems/survivalRecords.js`, their bind removed from `src/systems/telekinesis.js`, `swarmTeachingVerb` removed from `src/data/swarmTeaching.js`, the `verbsDone >= 3` skip removed from `src/ui/swarmTeaching.js`, and `test/swarm-returning-pilot.test.mjs` deleted. `src/systems/onboarding.js:1575` still reads `verbsDone`, which nothing now increments, so a returning pilot is taught every lesson again.
- `test/save-newer-build.test.mjs` (landed `fh2-engine-boot-save-input-42-save-newer-build-and-settings-shape`, 6d718f227bd) deleted.
- Seven tests were pointed back at modules the chart-deletion jobs removed: `frontier-rumor-cards`, `frontier-rumor-corroboration`, `pq048-rumor-to-route-guidance`, `pq048-tethys-black-market-discovery` (-> `src/ui/frontierRumorMapLayer.js`), `inf-lane-chatter-chart` (-> `laneChatterMapLayer.js`), `inf50-al-hf-03`, `rc-472-racing-event-cards-4242` (-> `racingMap.js`). They must import from `src/ui/chart/chartLayers.js` again.

## Design call (do not reopen)
The landed tagged commits are right and the sweep is wrong. For every code or test path in `git show --stat 26760d7294f` that is not under `plans/`, run `git log -3 --format=%h -- <path>` and `git show 26760d7294f -- <path>`. Keep a hunk only if it is an intentional change from a later tagged job; undo any hunk that reverses an earlier tagged commit, by restoring that earlier text (`git show <good>:<path>`) into the file. Paths to cover: `src/runtime/adventureArrival.js`, `src/systems/{survivalRecords,telekinesis,autoTargetAssist}.js`, `src/data/swarmTeaching.js`, `src/ui/swarmTeaching.js`, `src/render/{floorMarks,partsLibrary,stationBerthLights,wholeShipLodPolicy}.js`, `src/contracts/simScenarioSchema.js`, `scripts/engine/read-proof.mjs`, and every test the commit touched. Other agents' uncommitted copies of several of these already sit in the working tree; check `git diff -- <path>` and keep their hunks. Never use a tree-wide restore. Commit by exact path.

## Test
`node -e` import of `src/render/renderer.js`'s import list resolves (every relative import exists in `git ls-tree HEAD`); `node --test test/helios-arrival-frame.test.mjs test/swarm-returning-pilot.test.mjs test/save-newer-build.test.mjs test/frontier-rumor-cards.test.mjs test/inf50-al-hf-03.test.mjs test/rc-472-racing-event-cards-4242.test.mjs` through the live route. Add nothing new.

## Done when
No file at HEAD imports a path missing from HEAD (`git ls-tree -r HEAD` check over `src/`), the six tests are green, and the report names any swept hunk that was kept on purpose.

- 12-11 sim manager: returning-pilot, Helios lights and passing chart/save tests landed at 413544484a9; remaining swept tests include pickup/physics and racing-board failures and need reconciliation before closing this job.

- 12-11 sim manager: racing chart imports restored at 3b010bb1bdd; the focused suite has eight racing-board assertions against the former card layout and needs reconciliation before closing.
