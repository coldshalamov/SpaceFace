# SpaceFace

> "I went to prison for moving things I shouldn't. They gave me a ship that can move anything."

Browser and Electron physics dogfighting. Swarm is the fast run. Adventure is the persistent world.
The thing trying to kill you becomes your ammunition. Feel its weight, risk one more wreck, then release it.
Keep the pointer exactly under the player's hand. Follow the [flight art direction](design/bible/areas/art-direction.md)
for worn machinery, the living blue pointer, explosive impacts and the different character of each sector.

## Direct the game

- Start with the owner's request. [Build map](build_map.md) suggests outcomes. Replace weak designs, simplify
  tangled code and remove the path you supersede. Keep one owner per outcome from producer to player.
- Give independent outcomes to different builders. A claim tells you who is there. Coordinate shared files,
  preserve existing edits and keep moving. Batch related changes and continue while integration runs.
- Use the smallest direct check of the finished change. Judge a visual at play size and game feel in motion.
  Share costly boots and replays across a batch when needed. Fix what fails. Old checklists and mandatory
  reviews are superseded. No extra paid launches without authorization. No report files.
- Commit by path. Include `[FND:<id>]` for each completed board outcome. Name intentional simulation changes.
  Say what changed, what you checked and what remains weak or unseen. Keep Play and releases untouched unless asked.
- Build from this machine's shared local `master`. Land each checked, coherent change there as you finish it,
  including generated companions. If you work separately, integrate by owned paths against current local master
  before starting dependent work. A push to a side branch leaves other builders on the old code.
- Run `node scripts/ci/integration.mjs --status` at handoff and fix failures from your changes. The shared
  queue tests committed snapshots on `foundation/integration` and advances GitHub master after checks.
  Leave those two pushes to the queue. Keep building while it runs. Never advance a replay baseline for a
  refactor. A deliberate gameplay change needs a reviewed reference and a named behavior change.

## Find the owner

Read the nearest area's `AGENTS.md` for local facts. Pick the route you need.

| Task | Entry point |
|---|---|
| Pick work | `node scripts/fleet/fnd-next.mjs 5 --briefs` or `node plans/first-hour/fh2-status.mjs --find=rope` |
| Trace code | `node scripts/sf.mjs where flight` finds the live binding, callers and tests. Also accepts `src/...js`, function names and `event:name`. |
| Compare speed | `npm run flight -- HEAD` measures both openings. `npm run fight -- --source-baseline=HEAD` isolates the worker. Replace HEAD with the starting commit for a batch. [Fast loop](docs/AGENT_FAST_LOOP.md) |
| See the whole game | [Modules](docs/MODULE_MAP.md) · [system order](docs/SYSTEM_REGISTRY.md) · [events](docs/EVENT_ROUTING.md) · [architecture](ARCHITECTURE.md) |
| Add content | [Recipes](docs/BUILD_RECIPES.md) · [design](design/bible/README.md) · [owner's vision](design/overhaul/01_THE_GAME.md) |
| Diagnose | [Symptoms](docs/TASK_ROUTER.md) · [common bugs](docs/COMMON_BUGS.md) · [performance](plans/first-hour/PERFORMANCE-PLAN.md) |
| See it | [UI bench](docs/UI_VISUAL_ITERATION.md) · `scripts/engine/world-stills.mjs` · [models](tools/blender/forge/FORGE.md) |
| Delegate | [Batch commands](plans/first-hour/foundation/BUILD-RULES.md) · [tools](scripts/AGENTS.md) |

## Protect the checkout and laptop

- Search with `git grep`. Never use `grep -r` from the root or `git log --all -S`.
- A one-off script over the source reads and parses one file at a time and keeps only what it needs from
  each. Holding every file or parse tree at once reaches gigabytes. Run it with `node --max-old-space-size=1024`.
- Run `npm test -- src/path.js test/example.test.mjs` with your edited files and chosen tests. `npm test -- flight`
  samples up to three direct tests. Both isolate other tracked edits with own-tree. Never run the whole suite here: heavy bursts crash this laptop, and GitHub
  runs all of it on every push. A change that turns a test red is not finished. One game or browser at a time through
  `node scripts/fleet/game-lock.mjs run -- <command>`. Close your servers, browsers and temporary files.
- Use `git commit -m "<message>" -- <paths>`. For mixed files, run
  `bash scripts/fleet/own-commit.sh begin --as=<job> <paths>` before editing, then
  `bash scripts/fleet/own-commit.sh commit --as=<job> "<message>" <paths>`.
- Never use tree-wide reset, restore, checkout, stash, clean, merge, pull or rebase. No force-push,
  `git add -A`, `git commit -a`, secrets or personal details. Undo only your own edits.
- Simulation (`src/core`, `systems`, `sim`, `ai`, `combat`) uses `state.rng` and `state.simTime`.
  No Three.js, DOM, wall time or `Math.random()`. Keep one state writer. Other systems send events.
- Migrate changed save shapes. Keep new features on, text legible and input reachable by mouse,
  keyboard, controller and touch. Preserve gameplay and art quality when optimizing.
