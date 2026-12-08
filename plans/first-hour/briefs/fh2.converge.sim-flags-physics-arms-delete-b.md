# fh2-converge-sim-flags-physics-arms-delete-b: The entity and projectile speed-up switches stop being switches

- **Player gets:** Nothing changes; the fast path is the only path.
- **Feel / skill / environment:** n/a (backend); one system, not two.
- **Design call:** Second half of the physics-flag cut, same rule: `fastEntityShape`, `fastLiveEntities`, `collisionProxyRevisionFast`, `projectilePadIncremental` (read in `entity.js`, `attackHit.js`, `trace.js`, `collisionProxyManifests.js`). All default ON, so exact.
- **Build:**
  1. `Grep` each flag; list read sites.
  2. Keep the ON arm, delete the OFF arm, the flag and its comment from `simCoreFlags.js`.
  3. Rewrite tests that set the flags false. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/simCoreFlags.js`, `src/core/entity.js`, `src/combat/attackHit.js`, `src/combat/trace.js`, `src/data/collisionProxyManifests.js`, tests found by Grep. **Lane:** sim
- **Deletes:** Four flags and their off arms.
- **Done means on:** No `simCoreFlag(...)` call remains for these four.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check (exact); node --test on the touched tests.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-converge-sim-flags-physics-arms-delete
- **Wave:** 2
