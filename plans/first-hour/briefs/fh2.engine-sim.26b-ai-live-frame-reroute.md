# fh2-engine-sim-26b: The last callers of the old perception frame move to the new one

- **Player gets:** Nothing visible; the red kite and the ark keep their hazard avoidance.
- **Feel / skill / environment:** Feel: scripted ships still dodge rocks. Skill: none. Environment: Adventure set pieces.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 4 plus critic fix 6: `liveFrameFor` is rerouted onto the core frame; redKite.js:234 and ilexArk.js:289 feed it to the ManeuverPlanner, which builds its obstacle list from HAZARD contacts (maneuver.js:1003, 1464, 1857), so the hazard layer of job 17 must supply them. Delete the sensor-batch path.
- **Build:**
1. Reroute liveFrameFor; callers read HAZARD contacts from the layer.
2. Test: the planner still avoids a rock with the rerouted frame.
- **Files:** src/ai/core/worldView.js (from fh2-engine-sim-16b), src/systems/aiPorts.js, src/systems/redKite.js, src/systems/ilexArk.js, src/ai/maneuver.js, test/ai-core-live-frame.test.mjs (new). **Lane:** sim
- **Deletes:** The old sensor-batch frame path.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/ai-core-live-frame.test.mjs; lock adv replays into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-26b), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 60 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-26
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
