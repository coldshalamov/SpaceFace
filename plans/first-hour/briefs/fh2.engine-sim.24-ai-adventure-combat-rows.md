# fh2-engine-sim-24: Adventure raiders and fodder think on the core

- **Player gets:** Adventure traffic and raider fights cost less (Adventure is 20.27 ms mean today, the slowest scene), keeping Helios and the open sector smooth.
- **Feel / skill / environment:** Feel: the living system stays alive without dragging. Skill: nemesis counters keep reading your habits. Environment: lanes, stations and wrecks.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 3, first half (production bench: tacticalAI 3.87 ms and classify 1.46 ms at adventure, the slowest scene). engine.adventure-sim-early (agent adv-sim-early) already trims spin rebuilds, 6 Hz plants and the witness cap; this job starts after that lands and does not repeat it.
  - Rows for the Adventure combat kinds in the behaviour table; fodder-cohort formations (src/ai/fodderCohort.js) and squad-frame recipes become table rows. Nemesis, senses and counterplay stay on the old facade until job 24b.
  - Replay-moving: the Adventure replays and the 47-A golden; the lead re-records.
  - Do not start until job 22b has a green gate.
- **Build:**
1. Admit Adventure combat kinds as rows; fodder cohorts and squad frames to table rows.
2. Test: a raider ambush in a lane closes and strikes; a fodder river keeps spacing.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/ai/fodderCohort.js, src/ai/squad.js, src/systems/tacticalAI.js, test/ai-core-adventure-combat.test.mjs (new). **Lane:** sim
- **Deletes:** The stack's Adventure combat path.
- **Done means on:** Adventure combat on rows on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-adventure-combat.test.mjs; node scripts/engine/behaviour-lock.mjs check --dir=<private> for the adv replays; bench adventure reads tacticalAI. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-24), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-23, fh2-engine-sim-22b
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
