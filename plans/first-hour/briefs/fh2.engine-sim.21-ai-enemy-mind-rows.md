# fh2-engine-sim-21: Enemy morale and plans run on the core without disturbing the random stream

- **Player gets:** Enemies still lose heart, regroup and choose plans; fights stay the same length because the shared random stream is not shifted.
- **Feel / skill / environment:** Feel: enemies show morale (they break and flee at critical hull). Skill: pressure that breaks morale is learnable. Environment: none.
- **Design call:**
  - Critic fix 13: Enemy Mind is enabled for every stack ship (tacticalAI.js:217-227) and draws seven `state.rng` values per new pilot (enemyMind/runtime.js:37). Dropping the draws shifts the shared stream and so changes the swarm12 fight itself; `updateMorale` and `choosePlan` need inputs and peer reports built by observation.js, which stage 5 deletes.
  - Traits come from `hashUnit(seed, entityId, traitIndex)` (stateless, no stream draws), inputs from the row's pooled frame, peers are flight mates by squad id. The bench and the gate report ship and entity means within +-10% of HEAD (critic fix 13) or compare ms per ship so a changed fight length does not look like a speed-up.
  - Delete `enemyMind/observation.js` callers for rows; the file itself goes in job 28.
- **Build:**
1. Port updateMorale and choosePlan inputs to the row frame; hashUnit traits.
2. Test: same traits for the same entity id across runs; morale drops under pressure and a row flees at critical hull; the rng stream position after spawning 20 pilots equals the position without Enemy Mind draws replaced (documented difference).
- **Files:** src/ai/enemyMind/runtime.js, src/ai/core/brain.js (from fh2-engine-sim-16b), src/ai/core/worldView.js (from fh2-engine-sim-16b), test/ai-core-enemy-mind.test.mjs (new). **Lane:** sim
- **Deletes:** Row-side use of observation.js and the per-pilot rng draws.
- **Done means on:** On for rows. No flag, no default-off switch.
- **Check:** node --test test/ai-core-enemy-mind.test.mjs; node scripts/engine/ai-event-gate.mjs. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-21), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-20
- **Wave:** 2
