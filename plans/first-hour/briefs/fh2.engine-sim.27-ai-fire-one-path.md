# fh2-engine-sim-27: Enemies have one way of deciding to fire

- **Player gets:** Enemy fire discipline (hold fire, aimed shots, no friendly fire) is the same everywhere because one function owns it.
- **Feel / skill / environment:** Feel: consistent threat. Skill: none beyond existing. Environment: none.
- **Design call:**
  - Critic fix 18: `aiFireIntent.js` keeps six importers (counterplay live.js and adapterPatch.js, fireDiscipline.js, adventureSpeedSetPieces.js) beside the new `src/ai/core/fire.js`, so two fire paths survive the rebuild. Stage 5 merges them: core/fire.js is the one; the six importers call it.
  - Replay-moving; the lead re-records with job 28.
- **Build:**
1. Move the six callers to core/fire.js; delete aiFireIntent.js.
2. Test: the fire-intent fixture table (existing aiFireIntent tests) passes against core/fire.js.
- **Files:** src/ai/core/fire.js (from fh2-engine-sim-16b), src/systems/aiFireIntent.js, src/ai/counterplay/live.js, src/ai/counterplay/adapterPatch.js, src/ai/fireDiscipline.js, src/missions/adventureSpeedSetPieces.js, test/ai-fire-one-path.test.mjs (new). **Lane:** sim
- **Deletes:** aiFireIntent.js.
- **Done means on:** One fire path on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-fire-one-path.test.mjs and the existing aiFireIntent tests rewritten onto core/fire.js. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-27), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 60 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-26, fh2-engine-sim-26b
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
