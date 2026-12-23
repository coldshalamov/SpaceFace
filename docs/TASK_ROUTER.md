<!-- LIFETIME: STABLE -->
# Task router

Use this page when the task is a named workflow or a recurring symptom. Ordinary code work starts at
root [`AGENTS.md`](../AGENTS.md) → [`MODULE_MAP.md`](./MODULE_MAP.md) → the nearest `AGENTS.md`.
The [build map](../build_map.md) explains the [production plan](../plans/first-hour/README.md). Use `node plans/first-hour/fh2-status.mjs --find=term`, then `--job=id --available` before editing. For several related assignments, `--check=id,id` prints a single focused command. Use the same producer fixture for all the affected behaviours. Small visual and copy tasks live on [INFERENCE](../design/program/INFERENCE_IDEAS.md).

## Fast checks by change

| Question | Existing tool | What it answers |
|---|---|---|
| Is committed HEAD healthy? | The verifier runs `npm run gate` once per batch. | Checks committed HEAD against its last green ancestor, runs contracts, compares the quick 47-A replay to its golden and checks deletions for jobs tagged since the base. No build, boot or game-lock. See `.devshots/fleet/gate-last.txt`. |
| Can this batch ship? | The verifier runs `npm run gate -- --release` per batch. | Repeats landing on the same commit, builds or reuses verified retail bytes, flies both doors on D3D11 under game-lock and rechecks the digest. Play stays pinned. At either depth `CI=true` writes the record under `.devshots/fleet/gate/artifacts/` only. |
| Did the producer change its result? | `node scripts/test-kit/own-tree.mjs --own=src/file.js,test/file.test.mjs -- node --test test/file.test.mjs` with your exact paths | Behaviour with other dirty module imports served at HEAD. Raw filesystem reads still see the checkout. |
| Did a source file lose its player route, or gain a test-only consumer? | `node scripts/check-src-reachability.mjs` | Counts src files reached by the page/workers against `test/src-reachability.baseline.json`; FAIL names each orphan, offline-only module or undeclared computed import. Deleting the last player importer of a module must update that baseline in the same change. |
| Where does a crowded tick go? | `node scripts/bench-sim-fight.mjs --scene=swarm12 --warm=120 --steps=420 --profile --tail` | Simulation time, allocation and burst breakdown. No renderer or frame-rate claim. |
| Did a replay move? | Batch verifier: `npm run -s check:sim` and the affected `node scripts/engine/behaviour-lock.mjs check` scenarios | Deterministic gameplay changes. Recording steps are in `scripts/AGENTS.md`. |
| Does the screen fit? | `node scripts/ui-bench.mjs --shot=<id>` and [UI iteration](UI_VISUAL_ITERATION.md) | Inspect the PNG at the target size. |
| Does a ship or arena read? | `node scripts/engine/world-stills.mjs --help` to select a still | Art, pose and composition in one frame. Motion still needs a clip. |
| Can a pilot enter both modes? | Batch verifier, `node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --chromium-hardware` | Windows title, preparation card, flight, pause, retirement and new Adventure. A full launch is expensive. |

Use the matching tool before writing a new one. Add a fixture or scenario to its owner when the case is missing. Keep one-off traces and movies under ignored `.devshots/`. A long load needs the active work item and its progress, not another timer.

## Ownership

| Task or symptom | Start here |
|---|---|
| Adding or changing a card, round, enemy, boss, gun, power, job, story beat, character, place, screen, HUD element, prompt, sound, music, look, saved field, setting or string | The numbered recipe in [`docs/BUILD_RECIPES.md`](BUILD_RECIPES.md): the files in order, what is easy to miss, the test and the fastest check |
| Splitting a giant file; finishing a follow-up job; working a director job | The same page: [`docs/BUILD_RECIPES.md`](BUILD_RECIPES.md) |
| Flight response, freezes, hitches, frame rate, sim cost | Target, gates and dated readings: [`plans/first-hour/PERFORMANCE-PLAN.md`](../plans/first-hour/PERFORMANCE-PLAN.md); architecture: [`design/overhaul/10_ENGINE.md`](../design/overhaul/10_ENGINE.md); asset residency: [`design/program/engine/TARGET.md`](../design/program/engine/TARGET.md) |
| Combat, Swarm, AI, or physics rules | the named design page ([`design/overhaul/03_COMBAT.md`](../design/overhaul/03_COMBAT.md), [`04_SWARM.md`](../design/overhaul/04_SWARM.md)) and [`design/game/11–15`](../design/game/README.md)
| Adventure, jobs, economy, progression | [`design/overhaul/05_ADVENTURE.md`](../design/overhaul/05_ADVENTURE.md), [`06_PROGRESSION_AND_ECONOMY.md`](../design/overhaul/06_PROGRESSION_AND_ECONOMY.md) and [`design/game/13`, `17`](../design/game/README.md) |
| Look, light, VFX | [`design/overhaul/07_LOOK_AND_LIGHT.md`](../design/overhaul/07_LOOK_AND_LIGHT.md) |
| UI/HUD, screens, words | [`docs/UI_VISUAL_ITERATION.md`](./UI_VISUAL_ITERATION.md), [`design/frontend/STATION_STANDARD.md`](../design/frontend/STATION_STANDARD.md) + [`ORRERY.md`](../design/frontend/ORRERY.md), [`design/overhaul/08_INTERFACE.md`](../design/overhaul/08_INTERFACE.md) |
| Sound | [`design/overhaul/09_SOUND.md`](../design/overhaul/09_SOUND.md); hear it without booting: `node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs --only=<ids, stems, scenes>` writes WAVs and levels to `.devshots/sense/sounds/` |
| Story, canon, characters | [`design/game/16`](../design/game/README.md), [`docs/worldbuilding/`](./worldbuilding/README.md) |
| Find a module or event/update owner | generated [`MODULE_MAP.md`](./MODULE_MAP.md), then generated [`SYSTEM_REGISTRY.md`](./SYSTEM_REGISTRY.md) / [`EVENT_ROUTING.md`](./EVENT_ROUTING.md); refresh all three with `npm run build:indexes` |
| Recurring bug or known hazard | [`COMMON_BUGS.md`](./COMMON_BUGS.md), then confirm against current source and behavior |
| Tests, checks, browser/Electron validation | [`VALIDATION_WORKFLOW.md`](./VALIDATION_WORKFLOW.md), plus the nearest `AGENTS.md` for the files involved |
| Add a map-visible place or station | `src/data/PLACE_REGISTRATION.md` and its current atlas/map check |
| Blender/GLB authoring | [`tools/blender/forge/FORGE.md`](../tools/blender/forge/FORGE.md) |
| Does the retail startup graph link? | `node scripts/build-bundle.mjs --scripts-only` | Checks compiled modules, title isolation, preload list and HTML in memory. Skips asset copying, packaging and full boot. |
| Asset manifest, release bundle, or deploy issue | [`VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md) and [`COMMON_BUGS.md`](./COMMON_BUGS.md) |
| Product direction | [Build map](../build_map.md) and [owner rulings](../design/overhaul/00_RULINGS.md) |

Read only the sections and artifacts the active task needs. History lives in git.
