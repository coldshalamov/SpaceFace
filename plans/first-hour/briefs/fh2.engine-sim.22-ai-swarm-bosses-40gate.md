# fh2-engine-sim-22: Every Swarm boss, champion and wing is a core row

- **Player gets:** Bosses, champions and wings fight as before while thinking on the shared core.
- **Feel / skill / environment:** Feel: huge fights stay smooth. Skill: bosses keep their authored tricks. Environment: boss arenas keep their laws.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 2 plus critic fix 14: "every swarm12 ship is a core row" was asserted not checked. Round 5 fields dreadnought_boss (swarmMode.js:471, 737); round 10 stamps brawler_commit on champion corsairs (:430); capital-score bosses carry Swarm replays: mirrorjaw_foreman, forge_regent, the_anvil, yardmaster, corsair_wing. Use job 15's census exclusion list to put every remaining Swarm kind on rows.
  - The 40-ship crowd gate, the kill line and the budget rows moved to job 22b (critic: 22 packed too much for 90 minutes).
  - Replay-moving: 14 Swarm and boss lock replays; the lead re-records.
- **Build:**
1. Admit boss and champion kinds as rows with their phase tables; mirrorjaw copies ranks via job `fh2-feel-swarm-curve-20` hook (read only).
2. Test: every kind in the census is a row; each boss kind strikes within its authored phase windows.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/data/swarmMode.js, src/systems/swarmBossTricks.js, test/ai-core-bosses.test.mjs (new). **Lane:** sim
- **Deletes:** The Swarm branches of the stack (the stack still serves Adventure until job 28).
- **Done means on:** All of Swarm runs on the core on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-bosses.test.mjs; node scripts/engine/ai-event-gate.mjs; Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-22), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-21, fh2-engine-sim-15
- **Wave:** 2
