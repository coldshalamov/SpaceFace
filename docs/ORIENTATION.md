<!-- LIFETIME: STABLE -->
# SpaceFace orientation

This is the map of the game and the repository. Start at root [`AGENTS.md`](../AGENTS.md) — it
carries the one rule and the engineering facts. From there, follow the route the task needs; every
document below is section-addressable, so read the section the task names, not whole trees.

## The doc system in one screen

| Layer | Where | What it is |
|---|---|---|
| The rule | [`AGENTS.md`](../AGENTS.md) | The one rule (make a good game), the engineering facts, the shared-checkout contract. The only rulebook. |
| Design truth | [`design/overhaul/`](../design/overhaul/README.md) | What the game is: the [rulings](../design/overhaul/00_RULINGS.md) (owner's words settled into law), [01 The game](../design/overhaul/01_THE_GAME.md), the per-area design pages (combat, swarm, adventure, progression, look, interface, sound), the [engine spec](../design/overhaul/10_ENGINE.md), the [inspection ledger](../design/overhaul/02_INSPECTION_LEDGER.md), the [backend program 23](../design/overhaul/23_BACKEND_PROGRAM.md), [finish program 24](../design/overhaul/24_FINISH_PROGRAM.md), [first-hour plan 25](../design/overhaul/25_FIRST_HOUR_PLAN.md), [directions ledger 26](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md), [duplicate systems 27](../design/overhaul/27_DUPLICATE_SYSTEMS.md), [performance targets 28](../design/overhaul/28_PERFORMANCE_TARGETS.md). |
| Current design depth | [`design/game/`](../design/game/README.md) | Docs 09–20: creative direction, the Armory, the Pit, jobs and heists, outposts, arenas, the story, the ladder, the acceptance standard, what players expect, the first hour. The [rulings](../design/overhaul/00_RULINGS.md) amend these where they say so. |
| Work | [`plans/first-hour/`](../plans/first-hour/README.md) | The plan of record: [`schedule-v2.md`](../plans/first-hour/schedule-v2.md) (what builds next; its head lists landed and building jobs), `briefs/` (one build brief per job, the design call made), `jobs-v2.json` (every job's files and intent). The only work queue. |
| Older plans (facts only) | [`build_map.md`](../build_map.md), [`design/program/codex/`](../design/program/codex/README.md), the INFERENCE board, overhaul `25`/`26` | Earlier plans written from verified code facts. Read them for facts about the code, never for orders; the plan of record supersedes them. |
| Outside seats | [`design/program/fleet/packets/`](../design/program/fleet/packets/) + the [fleet protocol](../design/program/fleet/PROTOCOL.md) | One-job packets the lead writes for outside seats (DeepSeek, Neon, ZCode, Ember), each carrying its plan job's files, number and budget. |
| Live status | the head of [`schedule-v2.md`](../plans/first-hour/schedule-v2.md), then `git log` | Landed and building jobs. Owner directions settled into law are the [rulings](../design/overhaul/00_RULINGS.md). |
| Engineering contracts | [`ARCHITECTURE.md`](../ARCHITECTURE.md), [`docs/MODULE_MAP.md`](./MODULE_MAP.md), [`docs/COMMON_BUGS.md`](./COMMON_BUGS.md), [`docs/VALIDATION_WORKFLOW.md`](./VALIDATION_WORKFLOW.md) | Technical law, module ownership, known traps, how to verify. |
| Agent conduct | [`docs/AGENT_OPERATIONS.md`](./AGENT_OPERATIONS.md), [`docs/AGENT_LESSONS.md`](./AGENT_LESSONS.md) | The shared-checkout working agreement and the owner's durable preferences. |
| Canon | [`docs/worldbuilding/`](./worldbuilding/README.md) | Narrative canon, character sheets, the world's facts. |

**When two documents disagree:** the owner's newest words, then the [rulings](../design/overhaul/00_RULINGS.md),
then [`design/overhaul/01_THE_GAME.md`](../design/overhaul/01_THE_GAME.md), then [`design/game/09–20`](../design/game/README.md),
then [`design/FEEL_CONTRACT.md`](../design/FEEL_CONTRACT.md) bars, then everything else. The current
build usually beats a stale document — agents built the system and did not always update the docs;
fix the document in the same pass as the code.

## The game

SpaceFace is a top-down 2.5D physics space game for browser and Electron. One ship, guns, a mass
rope, five powers; everything has weight and the room is a weapon. **Swarm** is the fight at full
volume in 15-minute arena runs; **Adventure** is the same fight in a living world where you start
as hired labour, build industry inside asteroids, and spend what it earns on god-tier gear. One
simulation, one feel, two maxima: replay value and continuous value.
[`design/overhaul/01_THE_GAME.md`](../design/overhaul/01_THE_GAME.md) is the definitive page.

## Runtime shape

A flat `GameState`, event bus, and system registry run a fixed-step 60 Hz simulation separately from
rendering (usually in a worker). Simulation code never imports Three.js or touches the DOM;
deterministic code uses `state.rng` and `state.simTime`. Rendering, DOM UI, audio, save, and
presentation have separate owners; content is data-driven; one writer per piece of state. Browser
and Electron boot the same game route. See [`ARCHITECTURE.md`](../ARCHITECTURE.md) for the technical
contracts and [`docs/SYSTEM_REGISTRY.md`](./SYSTEM_REGISTRY.md) /
[`docs/EVENT_ROUTING.md`](./EVENT_ROUTING.md) for generated indexes. `npm run build:indexes`
regenerates those plus [`MODULE_MAP.md`](./MODULE_MAP.md); never hand-edit any of the three.
`node scripts/build-module-map.mjs --check` fails when the module map is stale.

## Repository map

| Path | Contents and entry point |
|---|---|
| `src/` | Runtime code. Start with generated [`MODULE_MAP.md`](./MODULE_MAP.md), then the nearest `AGENTS.md`. |
| `assets/` | Authored ships, places, props, portraits; start at `assets/AGENTS.md` and [`docs/visual-assets/README.md`](./visual-assets/README.md). |
| `design/` | Design truth (`overhaul/`, `game/`, `frontend/`), the work plan (`../build_map.md`), the INFERENCE board (`inference-workflows/`, `program/INFERENCE_*`), world/expansion design sources. |
| `docs/` | This navigation layer plus engineering contracts, generated indexes, canon (`worldbuilding/`), asset docs. |
| `test/`, `scripts/`, `tools/` | Tests, checks and production tooling; read the nearest `AGENTS.md`. |
| `build/`, `dist/`, `node_modules/`, `.devshots/` | Generated output, local evidence and captures — not source authority. |
| Git history | Everything archived or deleted. Old plans, packets, receipts and reviews live there; retrieve by commit, never by keeping them in the tree. |

## Where to start, by need

| Need | Read |
|---|---|
| Current work and where things stand | [`plans/first-hour/schedule-v2.md`](../plans/first-hour/schedule-v2.md) → the job's brief in [`plans/first-hour/briefs/`](../plans/first-hour/briefs/) or its row in `jobs-v2.json` |
| A job (any agent) | Your brief is your assignment. Without one: the next unstarted job in [`schedule-v2.md`](../plans/first-hour/schedule-v2.md) whose files no running builder holds |
| Small polish, chores, plants | They are jobs in [`plans/first-hour/`](../plans/first-hour/README.md) like any other; the INFERENCE board is an older plan, read for facts |
| What the game is, or what any system should do | [`design/overhaul/01_THE_GAME.md`](../design/overhaul/01_THE_GAME.md) → the named design page (`03`–`09`) |
| Flight response, freezes, hitches, frame rate | [`design/overhaul/10_ENGINE.md`](../design/overhaul/10_ENGINE.md) |
| Find a code owner | [`MODULE_MAP.md`](./MODULE_MAP.md) → nearest `AGENTS.md` |
| Trace state or update order | [`ARCHITECTURE.md`](../ARCHITECTURE.md) → generated `SYSTEM_REGISTRY.md` / `EVENT_ROUTING.md` |
| Diagnose a recurring defect | [`COMMON_BUGS.md`](./COMMON_BUGS.md) |
| Validate a change | [`VALIDATION_WORKFLOW.md`](./VALIDATION_WORKFLOW.md) |
| Gates (must stay green) | `npm run gate` (quick: `-- --quick`), `npm run check:backend` (targets: [28](../design/overhaul/28_PERFORMANCE_TARGETS.md)), `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`, `npm run check:sim` — always through the game lock, never two game boots at once |
| Screens, HUD, menus | [`UI_VISUAL_ITERATION.md`](./UI_VISUAL_ITERATION.md), [`design/frontend/STATION_STANDARD.md`](../design/frontend/STATION_STANDARD.md) + [`ORRERY.md`](../design/frontend/ORRERY.md) |
| Ships, stations, props (Blender, GLB) | [`visual-assets/README.md`](./visual-assets/README.md), `tools/blender/forge/FORGE.md` |
| Narrative/setting facts | [`worldbuilding/`](./worldbuilding/README.md) |
| Named specialty or symptom | [`TASK_ROUTER.md`](./TASK_ROUTER.md) |
| Which documents direct work | [`POLICY_MANIFEST.md`](./POLICY_MANIFEST.md) |

## Maintenance

[`docs/AGENTS.md`](./AGENTS.md) governs this tree: verify code claims against the working tree,
link to one canonical source instead of duplicating prose, keep generated indexes generated, and
check that changed Markdown links resolve. History lives in git, not in the tree.
