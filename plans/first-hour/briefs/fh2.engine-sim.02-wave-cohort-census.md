# fh2-engine-sim-02: The wave director counts its pack once per tick instead of seven times

- **Player gets:** Late Swarm rounds with 20-40 ships stop paying seven walks of the pack every tick; the director stops allocating strings per ship.
- **Feel / skill / environment:** Feel: late rounds hold frame rate. Skill: none directly; headroom is what lets a god build kill 3x as fast. Environment: Swarm rooms, all three arenas.
- **Design call:**
  - Advisor call 4 item 1: "the survivalWave String(id) mints". Waste X2: `update()` runs _shapeSwarmFire, _commitLastThree, _commitStragglers, _commitHunt, _commitLastStand, _swarmPackCalls and _checkCleared each tick, and each walks `this._cohort`; `_isCohortMemberDisabled` re-resolves the entity and keys `state.combat.entities[String(id)]` (survivalWave.js:1977, 2329).
  - One census per active tick: at the top of `update()` build `this._census` (a reused array of rows, no per-tick objects after warm-up): member, resolved entity, actionable, disabled, outOfFight, offscreen distance, boss flag, and the combat-runtime record. The combat record is stored on the member at admission (`member.combat`) and refreshed only if `state.combat.entities` replaced it; never `String(id)` per walk.
  - Each commit pass takes the census as an argument and keeps its exact early-return and `continue` semantics (several return on the 4th row; the census must preserve order = `_cohort` insertion order). `_actionableCohortCount()` becomes a field the census computes.
  - Outputs, events and rng draws are unchanged, so every replay stays exact.
  - Counter proof: the cohort census walks the entity list once per spawn batch instead of once per spawned ship, asserted by a walk counter in the test.
- **Build:**
1. Add `_buildCensus()` and the member.combat reference at admission; test the census against the old per-pass answers on a fixture with disabled, offscreen, boss and out-of-fight members.
2. Thread the census into the seven passes; delete the per-pass `_isCohortMember*` resolutions and both `String(id)` lookups.
3. Test: identical commit decisions on the fixture; a Swarm round of 30 hulls allocates zero strings in the wave director pass (assert with a counter on the id lookup).
- **Files:** src/systems/survivalWave.js, test/survival-wave-census.test.mjs (new). **Lane:** sim
- **Deletes:** The seven independent cohort walks and the per-walk String(id) lookups.
- **Done means on:** The director runs on the census in every Swarm round on the default route. No flag, no default-off switch.
- **Check:** node --test test/survival-wave-census.test.mjs and the existing survival wave tests; npm run -s check:sim and the lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
