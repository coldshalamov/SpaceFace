# Running a batch

Pick a player outcome from the [build map](../../../build_map.md). Follow [the shared rules](../../../AGENTS.md).
Use the board to find work and avoid collisions. You can also start from a concrete request.

| Need | Command |
|---|---|
| Preview five briefs | `node scripts/fleet/fnd-next.mjs 5 --briefs` |
| Pick an area | Add `--board=engine`, `design`, `ui`, `art`, `sound` or `director`. Use `--board=inference` for small settled edits. |
| Choose related rows | Add `--only=ID,ID` to select by name, including deferred work. Use `--explain` for notes. |
| Remember a handoff | Add `--claim` to record it locally. End it with `node scripts/fleet/fnd-next.mjs --release=ID,ID`. |
| Preview a worker's exact task without launching | `node scripts/fleet/run.mjs FND-ID --preview` |
| Update the board | Use `scripts/fleet/fnd-add.mjs` or `scripts/fleet/fnd-edit.mjs` to avoid clobbering other rows. |

Give each builder a whole change. Keep the normal caller, implementation and focused check together.
Include `[FND:<id>]` for every completed row in the commit subject. When several changes need a flight,
share one run and name the player action to try. Keep unrelated work moving.
