# fh2-engine-sim-15: The first AI-core landing proves the enemies still fly and fight

- **Player gets:** Swarm enemies behave as before (they close, telegraph and strike) while the AI cost falls; a broken enemy cannot slip through because the old checks only counted hashes.
- **Feel / skill / environment:** Feel: the fight reads the same, with more of the tick left for the player. Skill: tells stay at least 36 ticks before dangerous attacks, so dodging stays learnable. Environment: enemies still route round the Foundry walls.
- **Design call:**
  - Critic of plans/first-hour/briefs/rebuild.A-ai-core.md, fix 3 and fix 4: the stage-1 checks only require replays to move and repeat, which cannot tell "plays the same" from "broken"; and the pack brain already costs 0.97 ms at swarm12 (about 100-120 us per ship, not the brief's 18 us), so the real after-value is 1.2-1.8 ms with a kill line at 2.0 ms (1.0 stays a stretch). PR 1365 (lane1/rebuild-a-ai-core, open, "do not merge before the show") is stage 1a: pack kinds on rows in src/ai/core/brain.js, steer and write in the aiPorts slot after flight on every step (fixes 1, 2), csrGrid.js, bench --crowd=40 (fix 5), and the 19-row and write-path tests.
  - This job adds what 1a lacks. `scripts/engine/ai-event-gate.mjs`: on swarm-r1 to r4 and swarm-r12-tape it counts `ai:telegraph`, `ai:doctrinePhase`, `ai:flee`, damage taken by the player and the round-clear tick, for HEAD-before-1365 and for the working tree, and fails if any count differs by more than 25%. Event counts for HEAD are cached in `design/program/engine/ai-gate-baseline.json` so the gate runs the working tree once.
  - Early kill check after the pack port: `aiDiag.coreUsPerShip` (pack-kind rows only, from a hrtime pair around the decide and steer passes) is printed by the bench and the gate fails if it exceeds 35 us per ship. Stage-0 split: the bench prints pack bucket parts (units thinking, hazard queries, request allocations) so the lead sees where the rest sits.
  - Also adds `aiCensus` exclusion reasons at swarm12 (fix 14): which ships are not rows and why (boss, doctrine kind, champion stamp), written to the gate output, so jobs 17-22 know exactly what remains.
  - Replay-exact in itself (tooling); it measures the 1a landing, whose own replay moves are re-recorded by the lead.
  - Serial on scripts/bench-sim-fight.mjs: this job runs after the previous bench-editing job in the chain 05, 09, 15, 39, 40 so the file has one writer.
- **Build:**
1. Write ai-event-gate.mjs and the baseline file generator; run the HEAD arm through the existing revhook-style source overlay (scripts/lib/simBenchSourceOverlay.mjs).
2. Add coreUsPerShip to the core brain's diag and the bench output; add the census exclusion list.
3. Test the comparator on synthetic counts (inside, outside, missing event).
- **Files:** scripts/engine/ai-event-gate.mjs (new), design/program/engine/ai-gate-baseline.json (new), scripts/bench-sim-fight.mjs, src/ai/core/brain.js (from fh2-engine-sim-16b), test/ai-event-gate.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** The lead runs the gate once per AI-core landing (jobs 17-22, 24-28). No flag, no default-off switch.
- **Check:** node --test test/ai-event-gate.test.mjs; node scripts/engine/ai-event-gate.mjs through game-lock once. Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-16b, fh2-engine-sim-09
- **Wave:** 1
