# Running a batch

Pick a player outcome from the [build map](../../../build_map.md). Follow [the shared rules](../../../AGENTS.md).
Check [work in progress](../../../build_map.md#work-in-progress) before assigning product jobs. Treat a `blood-core` note as an invitation to check the actual branch and agree on one writer. The director can assign a disjoint part immediately.

| Need | Command |
|---|---|
| Preview five briefs | `node scripts/fleet/fnd-next.mjs 5 --briefs` |
| Pick an area | Add `--board=engine`, `design`, `ui`, `art`, `sound` or `director`. Use `--board=inference` for small settled edits. |
| Choose related rows | Add `--only=ID,ID` to select by name, including deferred work. Use `--explain` for notes. |
| Remember a handoff | Add `--claim` to record it locally. End it with `node scripts/fleet/fnd-next.mjs --release=ID,ID`. |
| Preview a worker's exact task without launching | `node scripts/fleet/run.mjs FND-ID --preview` |
| Update the board | Use `scripts/fleet/fnd-add.mjs` or `scripts/fleet/fnd-edit.mjs` to avoid clobbering other rows. |

Give each builder a whole change. Keep the normal caller, implementation and focused check together.
Include `[FND:<id>]` for every completed row in the commit subject. Land checked paths promptly. Use the
[fast loop](../../../docs/AGENT_FAST_LOOP.md#land-a-change) and share one flight when related changes need it.
