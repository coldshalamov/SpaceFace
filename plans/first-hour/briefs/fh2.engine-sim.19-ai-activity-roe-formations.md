# fh2-engine-sim-19: Orders from the wave director, rules of engagement and wing formations hold on the core

- **Player gets:** The round-10 corsair wing still flies its wedge, jackals still run the river, hold-fire and flee orders from rounds still work.
- **Feel / skill / environment:** Feel: composed encounters stay composed. Skill: reading a formation (break the wedge by hitting its leader) still works. Environment: Foundry formations in open hall space.
- **Design call:**
  - Critic fix 11: the core ignores `ai.activity` and `ai.roe`. `setEntityDoctrine` (doctrine.js:212-219) is called from 35 files; Swarm callers: survivalWave.js:2107/2168/2237, swarmBossTricks.js:383, swarmFortify.js:942, swarmCourseTwists.js:95-116 (round 12 Delivery riders, `hail_hold`, `forceFlee`). The row reads activity and ROE at each decide: HOLD_FIRE blocks fire; a flee activity or forceFlee sets FLEE mode; `attack_run` with a targetId forces the target.
  - Critic fix 12: formations move into this stage. Corsair wing (round 10) relies on the squad commander's wedge (swarmBossTricks.js:309-314, 377-381, 405-407) and stage 1 dropped the elite exclusion, so the wing left the commander; jackals carry `cohortRecipe = fodder_river` (survivalSwarm.js:186-191); auto squad frames and the squad fire token apply to weapons-free Swarm squads (tacticalAI.js:1541-1553, 1634). Flights with formation slots (wedge, river) are core rows with slot offsets in the behaviour table. The SQUAD FIRE TOKEN is a named balance change: the core replaces it with a per-squad fire-rate cap taken from the same constant, stated in the report so the lead can judge by one play.
  - No new formation shapes; only data rows.
- **Build:**
1. Row decide reads activity, roe, forceFlee; test each against a stack ship with the same orders.
2. Formation slot columns and the wedge/river rows; commander binding from swarmBossTricks; squad fire cap.
3. Test: a 5-ship wedge keeps formation through a turn; a jackal river keeps spacing; HOLD_FIRE rows never fire.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/ai/core/geometry.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/systems/swarmBossTricks.js, src/systems/survivalSwarm.js, src/systems/tacticalAI.js, test/ai-core-orders-formations.test.mjs (new). **Lane:** sim
- **Deletes:** The stack's auto squad-frame path for Swarm squads.
- **Done means on:** On for Swarm rounds 1-12. No flag, no default-off switch.
- **Check:** node --test test/ai-core-orders-formations.test.mjs; node scripts/engine/ai-event-gate.mjs. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-19), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-18
- **Wave:** 2
