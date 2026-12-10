# fh2-engine-sim-25: A saved Adventure game restores its fighters on the new brain

- **Player gets:** Old saves and new saves both load into a sector with the right ships in the right moods.
- **Feel / skill / environment:** Feel: reloading never resets a fight into nonsense. Skill: none. Environment: persistent sector.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 3 (src/ai/core/save.js): tactical payload version 2 holds only what rows need (doctrine record id and phase, think slot, grudge target, flee flags). Rule (AGENTS.md): saves must keep loading; v1 payloads from the stack migrate on load by rebuilding rows from the entities' doctrine fields, discarding stack-only memory. Add the version to the save chain with a fixture of a v1 payload.
  - Autosave captures the v2 payload in the existing section table (src/save registry); no change to the 5-minute autosave cadence.
- **Build:**
1. src/ai/core/save.js write and read; migration from v1; hook into the save registry section for tacticalAI.
2. Test: round-trip a mid-fight state; load a v1 fixture; fight resumes with rows admitted.
- **Files:** src/ai/core/save.js (new), src/ai/core/brain.js (from fh2-engine-sim-16b), src/systems/tacticalAI.js, src/save/saveSystem.js, test/ai-core-save-v2.test.mjs (new), test/fixtures/tactical-v1.json (new). **Lane:** sim
- **Deletes:** The stack's tactical payload writer.
- **Done means on:** Saves written on the ordinary route are v2; v1 saves load. No flag, no default-off switch.
- **Check:** node --test test/ai-core-save-v2.test.mjs; npm run check:save-schema through own-tree. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-25), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 70 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-24, fh2-engine-sim-24b
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
