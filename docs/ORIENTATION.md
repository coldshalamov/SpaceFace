<!-- LIFETIME: STABLE -->
# SpaceFace orientation

This is the map of the game and the repository. Start at root [`AGENTS.md`](../AGENTS.md) — it
carries the one rule and the engineering facts. From there, follow the route the task needs; every
document below is section-addressable, so read the section the task names, not whole trees.

## One production plan

Choose work through the [foundation checklist](../plans/first-hour/foundation/FOUNDATION.md). Read [AGENTS.md](../AGENTS.md) for the shared checkout. The [build map](../build_map.md) explains the direction of [both modes](../plans/first-hour/README.md). The [manifest](../plans/first-hour/fh2-jobs.json) owns the assignments. [INFERENCE](../design/program/INFERENCE_IDEAS.md) is a shelf of small finishing ideas. The owner's latest instructions and the [rulings](../design/overhaul/00_RULINGS.md) settle conflicts; that one ledger keeps his own words with their dates. The [performance plan](../plans/first-hour/PERFORMANCE-PLAN.md) is the one performance page: the target, the gates that read it and the dated readings. Historical programs carry no assignments.

## Find one job without loading the game

From the repository root, search by feature, system name or path. Use the returned id to read just one design decision, its files, open dependencies and the quick check for tests that already exist.

```sh
node plans/first-hour/fh2-status.mjs --find=throw
node plans/first-hour/fh2-status.mjs --job=carry-fitted
```

Check the actual diff (`git diff -- <path>`) before editing. The search reports tagged commits. It cannot tell who is editing a file, whether another checkout has uncommitted work or how a feature feels. If the producer already does the requested work, correct the brief instead of adding a second path.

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
| `design/` | Design references, worldbuilding and engineering contracts. |
| `proto/` | Station redesign spikes. Nothing in `src/` imports them; the live screens are in `src/ui/`. |
| `schemas/` | JSON shapes for combat documents (see `src/combat/AGENTS.md`). |
| `docs/` | This navigation layer plus engineering contracts, generated indexes, canon (`worldbuilding/`), asset docs. |
| `test/`, `scripts/`, `tools/` | Tests, checks and production tooling; read the nearest `AGENTS.md`. |
| `build/`, `dist/`, `node_modules/`, `.devshots/` | Generated output, local evidence and captures — not source authority. |
| Git history | Everything archived or deleted. Old plans, packets, receipts and reviews live there; retrieve by commit, never by keeping them in the tree. |

See the [task router](TASK_ROUTER.md) for the smallest useful check by symptom.
