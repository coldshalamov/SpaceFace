# fh2-engine-sim-32: Mines, detonators and spinning landmarks stop scanning every ship every tick

- **Player gets:** Mines, detonator darts and the other proximity systems cost nothing when nothing is armed.
- **Feel / skill / environment:** Feel: mines are cheap tools. Skill: laying many mines (a combo of primitives) stays smooth. Environment: Foundry mine fields.
- **Design call:**
  - Specification: plans/first-hour/briefs/perf.sim-full-list-walks.md (S1, S3, S5) with waste 22 F4 and F5. `impulseCharges._tickDetonatorFuses` begins with `indexedShipLikeScan(state)` and walks every hull each tick to find detonator darts (zero in an ordinary fight); each armed mine in mines.js `_findTriggerVictim` (390-441) walks the whole ship-like lane with Math.hypot while the same file's strike fuse already uses `queryNearbyEntities` (:463).
  - Keep a `_detonators` Set fed by `entity:spawned` (when `data.detonator`), pruned on detonation/death, rebuilt on `save:loaded`; iterate it and keep the existing `stickCandidatesNear` query. Mines: proximity fuse uses `queryNearbyEntities` with the trigger radius; the repulsion trap uses one batched radius query for all traps.
  - Both read from the census of job 29 (`entityQuery` tagged sets). Replay-exact: candidate sets and nearest-wins order are unchanged (sorted by id before the tie-break where the old walk was in lane order).
  - Builder: open perf.sim-full-list-walks.md section 4 ("Files owned") and add its S1/S3/S5 files to the commit list in the report; the files above are the minimum for F4 and F5. S2/A3/A4/U2 stay with their own briefs (perf.audio-story-logbook.md, perf.hud-feed-stamps.md).
- **Build:**
1. Detonator set and mine query changes; trap batched query.
2. Tests: zero darts means no ship-like walk (counter); a save/load with a live dart; nearest-wins identical to the old walk on a 50-hull fixture.
- **Files:** src/systems/impulseCharges.js, src/systems/mines.js, src/core/entityQuery.js, src/combat/runtime.js, test/proximity-census.test.mjs (new). **Lane:** sim
- **Deletes:** The per-tick ship-like walks in both owners.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/proximity-census.test.mjs and the mine and impulse tests; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29, fh2-engine-sim-29b
- **Wave:** 2
