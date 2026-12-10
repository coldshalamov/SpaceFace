# fh2-engine-render-transport-misc-delete: The old worker reply and pump machinery is gone

- **Player gets:** Nothing visible; the engine loses about 35 dead branches and a stale transport module.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Built-but-off row 1 leftovers: delete `simTransport.js`, `simPoseTable.js`, the unread constant at `renderTable.js` 39-40 and its stale comment, `presentationRunner.js` 1541 with `simLaneMain.js` 3559, and the `workerClockMode` / worker-pump branches (the constant is `'worker-local'`, so the other branches are dead).
- Fate of npm checks (critic 15): `check:presentation-snapshot` and `check:sim-transport` are deleted with the modules; `check:visual-stability` is re-pointed at `bodyDrawn`.
- **Build:**
1. `git grep -n workerClockMode -- src scripts test`; delete the dead arms.
2. Delete the two modules and their tests and package.json script entries.
- **Files:** src/core/simTransport.js, src/core/simPoseTable.js, src/core/renderTable.js, src/core/presentationRunner.js, src/core/simLaneMain.js, package.json. **Lane:** sim
- **Deletes:** simTransport, simPoseTable, workerClockMode arms.
- **Done means on:** Nothing to switch.
- **Check:** `node --check` on each file; `npm run -s check:sim` exact; lock 17 of 17.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-render-facade-copy-delete
- **Wave:** 3

## Bench slot (2026-12-09)

Bench: `node scripts/engine/main-lane-bench.mjs --scene=swarm6`. Number: the reply fold, reconcile and event replay rows, before and after; target 0 for the deleted paths, and `git grep` of the deleted symbols returns 0. The job reverts if the rows do not fall past noise.
