# fh2-engine-sim-24b: Nemesis and counterplay still read the world through the new brain

- **Player gets:** A nemesis still counters your habits and specialists still counterplay; they now cost less.
- **Feel / skill / environment:** Feel: a hunter that learns you. Skill: your habits are read, so varying your play beats it. Environment: lanes and stations.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 3, second half, with critic fix 17: `nemesis.js` (150, 325) and `counterplay/live.js` (113) call `aiSensors.frameFor`, not `liveFrameFor`, and read visible, valid and confidence (nemesis.js:331-335); `liveFramesFor` and `disabledNonlethalTargetFor` (aiPorts.js:166-174) are also callers; `counterplay/adapterPatch.js` imports sg03ActionPort.js. The facade keeps `frameFor` over the world view; actions.js starts combat actions through the same owner sg03ActionPort.start calls.
  - Nemesis counter-maneuver and Adventure senses (adventureSenses.js) become steer inputs on rows. Replay-moving (Adventure).
- **Build:**
1. frameFor facade over worldView with visible, valid and confidence; liveFramesFor and disabledNonlethalTargetFor kept.
2. actions.js on the core; nemesis and senses as steer inputs.
3. Test: a nemesis counter-maneuver still picks the habit-matched response; a specialist counterplay fixture runs.
- **Files:** src/ai/core/actions.js (from fh2-engine-sim-16b), src/ai/core/worldView.js (from fh2-engine-sim-16b), src/ai/adventureSenses.js, src/systems/nemesis.js, src/ai/counterplay/live.js, src/ai/counterplay/adapterPatch.js, src/ai/sg03ActionPort.js, src/systems/aiPorts.js, test/ai-core-nemesis.test.mjs (new). **Lane:** sim
- **Deletes:** The stack's Adventure sensor and nemesis path.
- **Done means on:** On for Adventure. No flag, no default-off switch.
- **Check:** node --test test/ai-core-nemesis.test.mjs; lock adv replays into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-24b), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-24
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
