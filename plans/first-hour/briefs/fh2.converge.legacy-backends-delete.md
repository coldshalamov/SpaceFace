# fh2-converge-legacy-backends-delete: The custom and collision-only physics backends and the legacy host path leave

- **Player gets:** Nothing changes; the one physics backend and one host path stay.
- **Feel / skill / environment:** n/a (backend); one system, not two.
- **Design call:** Converge #22, second half, after the profile is gone. Delete the custom and collision-only physics backends and the legacy host path in `src/runtime/laneSimulationService.js` (Grep `createAuthoritativeRun`, `collisionOnly`, `backend ===`) and `src/runtime/createAuthoritativeRuntime.js`, with their tests. Locate by Grep at HEAD. Judged "plays the same": replays stay deterministic run to run and event digests stay close; exact for ordinary changes.
- **Build:**
  1. Grep the backend names and the legacy host entry; list readers.
  2. Delete the arms, their option plumbing and the tests that drove them.
  3. `node --check` each file. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/runtime/laneSimulationService.js`, `src/runtime/createAuthoritativeRuntime.js`, tests found by Grep. **Lane:** sim
- **Deletes:** Two physics backends and the legacy host path (~300 lines).
- **Done means on:** Every launch uses the one backend and host.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check; node --test on touched tests.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-converge-legacy-profile-delete
- **Wave:** 3
