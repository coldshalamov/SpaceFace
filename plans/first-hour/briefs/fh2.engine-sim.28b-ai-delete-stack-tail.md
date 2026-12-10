# fh2-engine-sim-28b: The last pieces of the old AI are deleted and the director runs on row events

- **Player gets:** Nothing visible; one AI system remains.
- **Feel / skill / environment:** Feel: same fights. Skill: same. Environment: same.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 5, second half: delete enemyMind/observation.js, `steerGoalControls` and the old sensor frame, move EncounterDirector (src/ai/director.js) onto row events, update scripts/sim-crowd-stress.mjs:158 (reads ai.packBrain) and the I29 invariant text in design/program/engine/INVARIANTS.md (one brain, one motor). Re-baseline the tacticalAI row in budget.json to the measured value.
- **Build:**
1. Delete the files and callers; move the director; fix the stress script.
2. git grep each deleted symbol and attach the empty result.
- **Files:** src/ai/enemyMind/observation.js, src/ai/maneuver.js, src/ai/director.js, scripts/sim-crowd-stress.mjs, design/program/engine/INVARIANTS.md, design/program/engine/budget.json (created by job 10). **Lane:** sim
- **Deletes:** observation.js, steerGoalControls and the old frame.
- **Done means on:** The AI rebuild is closed. No flag, no default-off switch.
- **Check:** node --test on the AI test files of jobs 15-27; npm run -s check:sim; lock into a private dir; the lead re-records all replays. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-28b), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 70 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-28
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
