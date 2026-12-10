# fh2-engine-sim-28: The layered AI stack and its class are deleted

- **Player gets:** Nothing visible; one AI system remains and the garbage it made is gone (2.0 MB a tick of allocation at swarm12 was largely the stack).
- **Feel / skill / environment:** Feel: same fights. Skill: same. Environment: same.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 5, first half (critic fix 16: not pure deletion; Adventure replays are re-recorded): delete src/ai/stack.js, the CombatDoctrineRuntime class and snapshot(), and the roster key (aiPorts.js:697-708, 2292-2311, 2351-2369); keep stepCombatDoctrine, CombatDoctrineId, the per-doctrine update functions and tell constants. Production sets freezeResults false (tacticalAI.js:430), so only the :468, :827 and aiPorts.js:402 freezes remain to remove (critic fix 17).
- **Build:**
1. Delete the stack files and callers listed; run git grep for each deleted symbol and attach the empty result.
- **Files:** src/ai/stack.js, src/ai/combatDoctrine.js, src/systems/aiPorts.js, src/systems/tacticalAI.js. **Lane:** sim
- **Deletes:** stack.js, CombatDoctrineRuntime and snapshot(), the roster string key.
- **Done means on:** Only rows run; the job 35 stopgap closes as superseded. No flag, no default-off switch.
- **Check:** node --test on the AI test files rewritten in jobs 15-27; npm run -s check:sim; lock into a private dir; the lead re-records all replays. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-28), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-27
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
