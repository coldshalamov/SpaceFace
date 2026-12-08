# fh2-engine-sim-29: The fixed walls stop being walked by actions and the lifetime sweep

- **Player gets:** The Foundry's fixed room pieces stop costing the systems that loop over every object; a full room holds pace.
- **Feel / skill / environment:** Feel: the hall is solid and free. Skill: none. Environment: the Foundry room solids (301 of the 407 mean entities at swarm12 are typed station).
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md stage 1 (kept by the critic: stages 1-2 are sound with fixes). Question 3 default: Swarm room solids stay typed `station` (survivalArena.js:2575, 2644; 51 files read entityIndex.stations; 301 of the 407 mean entities at swarm12). Grow `state.entityIndex` in place with insertion-ordered census sets (deterministic; every consumer here is order-free: a count, an existence test or an id-sorted array) and make `src/core/entityQuery.js` their only API: `liveShips`, `taggedSet(tag)`, `activeCombatants` (declared here, populated in job 29b).
  - This job moves `actions` (0.433 ms, mostly walking 301 inert stations) and `core.lifetimeSweep` (0.607) onto the sets. Replay-exact: an oracle test counts per-system visits before and after on swarm12 and asserts identical visited ids for the order-sensitive consumers.
- **Build:**
1. Census sets and entityQuery accessors.
2. Move actions and lifetimeSweep; oracle test over 600 ticks of swarm12.
- **Files:** src/core/entityQuery.js, src/core/coreSystem.js, src/systems/actions.js, test/census-active-sets.test.mjs (new). **Lane:** sim
- **Deletes:** Per-system full entity-list walks in the moved consumers.
- **Done means on:** On: the sets are the one census on the ordinary route. No flag, no default-off switch.
- **Check:** node --test test/census-active-sets.test.mjs; npm run -s check:sim and lock through own-tree (replay-exact); budget row `actions` and `core.lifetimeSweep` re-baselined down. Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
