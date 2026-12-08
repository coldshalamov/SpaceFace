# fh2-engine-sim-20: Enemies still go around the factory walls and boxes

- **Player gets:** Swarm enemies in the Foundry route around walls, crates and the press instead of ramming them; heavy hulls still carry their turns.
- **Feel / skill / environment:** Feel: the hall is a place enemies must navigate, not a cardboard set. Skill: you can use walls to break line of pursuit. Environment: the Foundry's walls, pillars and the press.
- **Design call:**
  - Critic fix 9: Swarm runs inside the Foundry hall. Wall routing and box avoidance live in `levelRoute`, `levelBox`, `levelHold` (tacticalAI.js:431-468), applied by the planner (maneuver.js:471-481, 1845-1867) and the pack brain (:511-513, 664-679). The steering shapers chained at tacticalAI.js:546-573: nemesis counter-maneuver, Adventure senses, heavy turn-carry (the warden is a Bastion hull), capital boss, Foundry seat transit.
  - `geometry.js` routes every goal through `levelRoute`; steering uses `levelBox` as the danger map input. Heavy turn-carry becomes per-kind motor columns (turnCarry, maxYawRate) in the behaviour table. Nemesis counter-maneuver, Adventure senses and capital boss shapers are listed per stage: the first two stay on the stack (Adventure, jobs 24-26); capital boss and Foundry seat transit move here because Swarm bosses use them.
  - Motor: critic fix 8, the one motor is `_motor` (desired velocity plus facing) already moved to src/ai/core/motor.js by PR 1365; `geometry.js` turns doctrine goal points into desired velocity. `steerGoalControls` is deleted in job 28; amend invariant I29 in the report.
- **Build:**
1. levelRoute and levelBox inputs in geometry and steer; per-kind turn-carry columns; capital boss and seat transit shapers.
2. Test: a row routes round a wall to reach the player within 400 WU in 10 s; a Bastion carries its turn; a row does not stand in the press box.
- **Files:** src/ai/core/geometry.js (from fh2-engine-sim-16b), src/ai/core/steer.js (from fh2-engine-sim-16b), src/ai/core/motor.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/systems/tacticalAI.js, src/ai/maneuver.js, test/ai-core-routing.test.mjs (new). **Lane:** sim
- **Deletes:** The stack copies of the Swarm shapers.
- **Done means on:** On for Swarm rounds 1-12 in the Foundry. No flag, no default-off switch.
- **Check:** node --test test/ai-core-routing.test.mjs; node scripts/engine/ai-event-gate.mjs. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-20), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-19
- **Wave:** 2
