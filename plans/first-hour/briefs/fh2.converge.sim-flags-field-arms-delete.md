# fh2-converge-sim-flags-field-arms-delete: The field, classify and economy speed-up switches stop being switches

- **Player gets:** Nothing changes; the fast path is the only path.
- **Feel / skill / environment:** n/a (backend); one system, not two.
- **Design call:** Same rule as the physics jobs for the rest: `economySlicing`, `lazySg02Snapshot`, `fieldLeanDelivery`, `swarmClassifyStride`, `swarmClassifyInertStride`, `setPieceVitals`, `setPieceClassifyRetain`; all DEFAULT ON, so exact. Then `simCoreFlags.js` holds only `telemetryDemand` and `combatTraceDigest`: make `telemetryDemand` always demand-driven by its one reader (built-but-off #7), fold `combatTraceDigest` into its one reader, and delete `simCoreFlags.js`, `resetSimCoreFlags`, `setSimCoreFlags` and the `SF_SIM_CORE` env override, rewriting their callers. This job does NOT edit `test/fixtures/off-switch-baseline.json`: the closeout job removes the `telemetryDemand` entry.
- **Build:**
  1. `Grep` each flag (read sites include `fields.js`, `activityRuntime.js`, `environmentMaterials.js`, `laneSimulationService.js`, `sg02DynamicBodyOwner.js`).
  2. Keep the ON arm, delete the OFF arm, the flag and its comment.
  3. Rewrite tests that set the flags false.
  4. Collapse and delete `simCoreFlags.js` as above. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/simCoreFlags.js`, `src/systems/fields.js`, `src/world/activityRuntime.js`, `src/systems/environmentMaterials.js`, `src/runtime/laneSimulationService.js`, `src/core/sg02DynamicBodyOwner.js`, tests found by Grep. **Lane:** sim
- **Deletes:** Seven flags, their off arms and the whole switchboard.
- **Done means on:** No `simCoreFlag(...)` call or `simCoreFlags.js` remains.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check; node --test on touched tests.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-converge-sim-flags-physics-arms-delete-b
- **Wave:** 2
