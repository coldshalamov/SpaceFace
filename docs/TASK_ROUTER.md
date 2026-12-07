<!-- LIFETIME: STABLE -->
# Task router

Use this page when the task is a named workflow or a recurring symptom. Ordinary code work starts at
root [`AGENTS.md`](../AGENTS.md) → [`MODULE_MAP.md`](./MODULE_MAP.md) → the nearest `AGENTS.md`.
Work is planned on [`build_map.md`](../build_map.md) (big chunks, extended by the current Director's
cut: [`DIRECTOR-BRIEF.md`](../design/program/codex/DIRECTOR-BRIEF.md) →
[`PRIORITIES.md`](../design/program/codex/PRIORITIES.md)) and the INFERENCE board
([`design/program/INFERENCE_LANES.md`](../design/program/INFERENCE_LANES.md)); the
[owner directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md) records status.

| Task or symptom | Start here |
|---|---|
| Plan a big chunk of work, or find the next big thing to build | [`build_map.md`](../build_map.md) — "How to take a chunk"; for the current order, read [`PRIORITIES.md`](../design/program/codex/PRIORITIES.md) |
| Small polish, a chore, a plant, or an `INFERENCE N` run | [`design/program/INFERENCE_LANES.md`](../design/program/INFERENCE_LANES.md) → [`design/inference-workflows/README.md`](../design/inference-workflows/README.md); plants: [`design/program/INFERENCE_PLANTS.md`](../design/program/INFERENCE_PLANTS.md); chores: [`design/program/INFERENCE_IDEAS.md`](../design/program/INFERENCE_IDEAS.md) |
| Flight response, freezes, hitches, frame rate, sim cost | [`design/overhaul/10_ENGINE.md`](../design/overhaul/10_ENGINE.md); asset residency: [`design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md`](../design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md) |
| Combat, Swarm, AI, or physics rules | the named design page ([`design/overhaul/03_COMBAT.md`](../design/overhaul/03_COMBAT.md), [`04_SWARM.md`](../design/overhaul/04_SWARM.md)) and [`design/game/11–15`](../design/game/README.md); feel guts (hints, not gates): [`design/program/FUN_CONVERGENCE_LOOP.md`](../design/program/FUN_CONVERGENCE_LOOP.md) |
| Adventure, jobs, economy, progression | [`design/overhaul/05_ADVENTURE.md`](../design/overhaul/05_ADVENTURE.md), [`06_PROGRESSION_AND_ECONOMY.md`](../design/overhaul/06_PROGRESSION_AND_ECONOMY.md) and [`design/game/13`, `17`](../design/game/README.md) |
| Look, light, VFX | [`design/overhaul/07_LOOK_AND_LIGHT.md`](../design/overhaul/07_LOOK_AND_LIGHT.md) |
| UI/HUD, screens, words | [`docs/UI_VISUAL_ITERATION.md`](./UI_VISUAL_ITERATION.md), [`design/frontend/STATION_STANDARD.md`](../design/frontend/STATION_STANDARD.md) + [`ORRERY.md`](../design/frontend/ORRERY.md), [`design/overhaul/08_INTERFACE.md`](../design/overhaul/08_INTERFACE.md) |
| Sound | [`design/overhaul/09_SOUND.md`](../design/overhaul/09_SOUND.md) |
| Story, canon, characters | [`design/game/16`](../design/game/README.md), [`docs/worldbuilding/`](./worldbuilding/README.md) |
| Find a module or event/update owner | generated [`MODULE_MAP.md`](./MODULE_MAP.md), then generated [`SYSTEM_REGISTRY.md`](./SYSTEM_REGISTRY.md) / [`EVENT_ROUTING.md`](./EVENT_ROUTING.md); refresh all three with `npm run build:indexes` |
| Recurring bug or known hazard | [`COMMON_BUGS.md`](./COMMON_BUGS.md), then confirm against current source and behavior |
| Tests, checks, browser/Electron validation | [`VALIDATION_WORKFLOW.md`](./VALIDATION_WORKFLOW.md), plus the nearest `AGENTS.md` for the files involved |
| Add a map-visible place or station | `src/data/PLACE_REGISTRATION.md` and its current atlas/map check |
| Blender/GLB authoring | [`tools/blender/forge/FORGE.md`](../tools/blender/forge/FORGE.md) |
| Asset manifest, release bundle, or deploy issue | [`VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md) and [`COMMON_BUGS.md`](./COMMON_BUGS.md) |
| Product direction or the whole-game bar | [`design/overhaul/01_THE_GAME.md`](../design/overhaul/01_THE_GAME.md), [`design/overhaul/17_AGENTIC_CAMPAIGN.md`](../design/overhaul/17_AGENTIC_CAMPAIGN.md), [`design/game/18`](../design/game/README.md) |

Read only the sections and artifacts the active task needs. History lives in git.
