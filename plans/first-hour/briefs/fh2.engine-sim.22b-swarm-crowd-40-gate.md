# fh2-engine-sim-22b: Forty ships cost under 3 ms and the AI rows hold their budget

- **Player gets:** A room of forty ships holds frame rate; the AI no longer eats the tick.
- **Feel / skill / environment:** Feel: huge fights stay smooth. Skill: none. Environment: boss arenas keep their laws.
- **Design call:**
  - Split from job 22 (critic). Acceptance numbers (rebuild.A critic fix 5, adjusted): `--crowd=40` (spawnBudget HARD_MAX is 40); tacticalAI at swarm12 at or under 1.5 ms (5.35 on the production bench), kill line 2.0 ms; 40-ship crowd at or under 3.0 ms; the step-only mean at swarm12 falls by at least 3.0 ms from job 05's baseline. Because the budget file gates on counters (job 10), the rows added here are AI think count per tick and entity walks per tick for the crowd scene; the millisecond figures are printed by the bench and read by the lead.
  - If the kill line trips the job ends with its commit reverted and two lines under "Review folded" in rebuild.A naming the tacticalAI sub-row that kept the time; the lead then makes the next design call (Rust steer and motor, question 1 of the parent brief). That is the 90-minute rule, not a measurement campaign.
  - Jobs 24-28b (Adventure) do not start until this job has a green gate.
- **Build:**
1. Add the 40-crowd scene rows to design/program/engine/budget.json at the measured counters.
2. Test that every Swarm kind in the census is a row; run the bench through game-lock once and put the figures in the report.
- **Files:** design/program/engine/budget.json, scripts/bench-sim-fight.mjs, test/ai-core-crowd-gate.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing; closes the Swarm side of the stack.
- **Done means on:** All of Swarm runs on the core on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-crowd-gate.test.mjs; node scripts/engine/ai-event-gate.mjs; node scripts/bench-sim-fight.mjs --scene=swarm12 --profile --crowd=40 through game-lock. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-22b), name the moved replays in the report, and let the lead re-record.
- **Budget:** 60 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-22, fh2-engine-sim-10, fh2-engine-sim-40
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** The 40 and 60 ship gate is the acceptance. Record ai.steer + ai.motor at --crowd=60 here: the only trigger to reopen the Rust steering move (above 0.5 ms), as one job.
- **Depends on (current):** fh2-engine-sim-22, fh2-engine-sim-10, fh2-perf-body-passes

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); plus the --crowd=60 stress`
- Before number (source): tacticalAI.* rows at swarm12 and the 60-ship crowd step.
- Target: tacticalAI.* at most 1.5 ms at swarm12; 60-ship crowd at most 3 ms.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
