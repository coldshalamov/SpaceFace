# fh2-converge-sim-flags-physics-arms-delete: The physics step speed-up switches stop being switches

- **Player gets:** Nothing changes; the fast path is the only path.
- **Feel / skill / environment:** n/a (backend); owner's rule "one good system, never two".
- **Design call:** Advisor call 4 and built-but-off #7: these flags are DEFAULT ON, so deleting the off arm and the flag cannot move a replay. First cut, four flags only: `physicsBookkeeping`, `physicsLeanStep`, `fragmentBudget`, `impactCoalesce` (read in `physics.js` and `sg02DynamicBodyOwner.js`). The other four go in `fh2-converge-sim-flags-physics-arms-delete-b`. Keep `telemetryDemand` and `combatTraceDigest` here.
- **Build:**
  1. `Grep` `simCoreFlag\('<name>'\)` for each of the four; list the read sites.
  2. At each site keep the ON arm and delete the OFF arm and the condition; delete the four from `DEFAULTS` in `src/core/simCoreFlags.js` and their comment lines.
  3. Rewrite tests that called `setSimCoreFlags({ <flag>: false })` to drop the legacy case (message "the fast path is the only path"). Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/simCoreFlags.js`, `src/core/physics.js`, `src/core/sg02DynamicBodyOwner.js`, tests found by Grep. **Lane:** sim
- **Deletes:** Four flags and their off arms.
- **Done means on:** The game runs the same fast path; `simCoreFlags.js` no longer lists these four.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check (exact); node --test on the touched tests.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-floor-law-always-on
- **Wave:** 2
