<!-- LIFETIME: STABLE -->
# SpaceFace documentation

This is the navigation front door for engineering and world-content documentation. It does not own
product status — that is the [owner directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md)
and the [first-hour plan](../design/overhaul/25_FIRST_HOUR_PLAN.md).

## Start by task

| Need | Read |
|---|---|
| Orient in the repo — what this game is, how the docs fit together | [`ORIENTATION.md`](./ORIENTATION.md) |
| Find work: big chunks / chores / status | [`../build_map.md`](../build_map.md) and its current extension [`DIRECTOR-BRIEF.md`](../design/program/codex/DIRECTOR-BRIEF.md) → [`PRIORITIES.md`](../design/program/codex/PRIORITIES.md) · [`design/program/INFERENCE_LANES.md`](../design/program/INFERENCE_LANES.md) · [owner directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md) |
| Named task or symptom door | [`TASK_ROUTER.md`](./TASK_ROUTER.md) |
| Shared-checkout work, validation, and reporting | [`AGENT_OPERATIONS.md`](./AGENT_OPERATIONS.md) |
| Owner preferences and verified workspace facts | [`AGENT_LESSONS.md`](./AGENT_LESSONS.md) |
| Playable flight, freezes, hitches, or frame rate | [`design/overhaul/10_ENGINE.md`](../design/overhaul/10_ENGINE.md) |
| Technical invariants and ownership | [`../ARCHITECTURE.md`](../ARCHITECTURE.md) |
| Find the module that owns behavior | [`MODULE_MAP.md`](./MODULE_MAP.md), then the nearest `src/**/AGENTS.md` |
| Diagnose a recurring failure | [`COMMON_BUGS.md`](./COMMON_BUGS.md) |
| Choose focused, lab, broker, and player-route validation | [`VALIDATION_WORKFLOW.md`](./VALIDATION_WORKFLOW.md) |
| Run the agent fast loop | [`AGENT_FAST_LOOP.md`](./AGENT_FAST_LOOP.md) (documents `scripts/agent-loop.mjs`) |
| Measure performance (Spector, stats-gl, MemLab) | [`PERFORMANCE_AUDIT_PLAYBOOK.md`](./PERFORMANCE_AUDIT_PLAYBOOK.md) — budgets live in [`design/overhaul/10_ENGINE.md`](../design/overhaul/10_ENGINE.md) |
| Massline mechanics and contracts | [`MASSLINE_MECHANICS.md`](./MASSLINE_MECHANICS.md) · [`BLACK_FLAG.md`](./BLACK_FLAG.md) (ship custody/chop-shop) · [`RACING_MODE.md`](./RACING_MODE.md) |
| Trace an event end to end | [`EVENT_ROUTING.md`](./EVENT_ROUTING.md) (generated; never hand-edit) |
| Inspect registry/update order | [`SYSTEM_REGISTRY.md`](./SYSTEM_REGISTRY.md) (generated; never hand-edit) |
| Which files may direct an agent | [`POLICY_MANIFEST.md`](./POLICY_MANIFEST.md) |
| Search without ingesting snapshots/transcripts | [`SEARCH_CONTEXT.md`](./SEARCH_CONTEXT.md) |
| Evaluate third-party tools/assets | [`OPEN_SOURCE_INTAKE.md`](./OPEN_SOURCE_INTAKE.md) |
| UI iteration and visual craft | [`UI_VISUAL_ITERATION.md`](./UI_VISUAL_ITERATION.md) · [`visual-assets/README.md`](./visual-assets/README.md) |
| Narrative/setting canon | [`worldbuilding/README.md`](./worldbuilding/README.md) (canon map; `CANON-LEDGER.md` adjudicates proposed canon; sheets are the discovery index) |
| Decide artifact retention | [`ARTIFACT_RETENTION.md`](./ARTIFACT_RETENTION.md) |
| Narrow technical contracts and acceptance records | [`Spec/`](./Spec/) |

## Documentation classes

- **Authority:** root `AGENTS.md`, `ARCHITECTURE.md`, `design/overhaul/`, `design/game/`.
- **Plans and work:** `build_map.md` (chunks) and its current extension the Director's cut (`design/program/codex/DIRECTOR-BRIEF.md` → `PRIORITIES.md` → the marked plans), `design/program/INFERENCE_*` + `design/inference-workflows/` (chores), the owner directions ledger `design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md` (status).
- **Navigation/reference:** `MODULE_MAP.md`, `COMMON_BUGS.md`, `SEARCH_CONTEXT.md`, `TASK_ROUTER.md`.
- **Generated indexes:** `EVENT_ROUTING.md` and `SYSTEM_REGISTRY.md`; regenerate with `npm run build:indexes`.
- **Canon:** `worldbuilding/` (prose canon; runtime code owns implementation truth).
- **History:** git. The tree keeps no archived plans, packets, handoffs or review piles — retrieve by commit.

## Maintenance

Read [`AGENTS.md`](./AGENTS.md) before changing this tree. Prefer durable paths/symbols over dates,
line numbers, file sizes, or copied status. After changing links in this tree, check that the
changed Markdown links resolve.
