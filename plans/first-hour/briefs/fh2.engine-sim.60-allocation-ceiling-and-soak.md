# fh2-engine-sim-60: The allocation rate and a twenty-minute soak have ceilings that tighten, so the long session stays smooth

- **Player gets:** The thirtieth minute plays like the third: no growing stalls from garbage collection or a swelling entity list.
- **Feel / skill / environment:** Feel: no hitching in minute 3 of a Swarm run or minute 45 of an Adventure session. Skill: none. Environment: long Adventure sessions and Swarm runs of many rounds.
- **Design call:**
  - Advisor call 4 keeps an allocation owner second after the burst jobs; the evidence is about 88 GC pauses a minute, worst 13 to 55 ms, and 1.6 to 2.0 MB allocated per tick. Jobs 01, 02, 03, 04, 07, 33, 34 and 46 each remove one allocator; job 10 gates `allocBytesPerTick` once. What no job owns is the ratchet over time and the long-session counters. Rejected, as job 10 rejected it: a standalone 'pool the top allocators' investigation job; this job adds counters and a ceiling that tightens, and the pooling lands in the jobs above where each allocator is owned.
  - Add to `design/program/engine/budget.json`: (1) `allocBytesPerTick` ceiling per scene set to the measured value after jobs 01-04, 07, 33, 34 and 46 plus 10%, rewritten downward by each later job that lowers it (the comparator refuses a raise); (2) a soak row from a new headless mode `bench-sim-fight --soak=20min` (counters only, no boot, deterministic seed): at ticks 3,600, 36,000 and 72,000 record entity count by type, pending spawn ledger length, event-bus listener count, heap delta over a 60-tick window and cached-table sizes (render table, reply tail, hitch ring). The check fails if any of these at tick 72,000 exceeds its tick 3,600 value by more than 15% (growth over time, not machine speed).
  - The soak reports the longest single step across the run so far as an advisory row; the hard gate is growth.
  - Replay-exact: counters only.
- **Build:**
1. `--soak=20min` mode in the bench: fixed seed, scripted waves, the three sampling ticks and the counters above.
2. budget.json soak and ceiling rows; comparator rules (ceiling may only lower; growth over 15% fails).
3. Test lines in test/budget-check.test.mjs with synthetic outputs (within, over, missing row, growth).
- **Files:** scripts/bench-sim-fight.mjs, scripts/engine/budget-check.mjs, design/program/engine/budget.json, test/budget-check.test.mjs. **Lane:** sim
- **Deletes:** nothing; it closes the loop on allocation and long-session growth.
- **Done means on:** Part of the always-on budget check; no flag.
- **Check:** node --test test/budget-check.test.mjs; node scripts/engine/budget-check.mjs against a saved bench JSON; one run of `--soak=20min` through game-lock on any machine.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-10, fh2-engine-sim-46, fh2-engine-sim-34
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Name the numbers: swarm12 at most 150 KB per tick, at most 6 GC pauses a minute, 20-minute soak with a flat heap (tick 72,000 within 15 percent of tick 3,600). Run bench-sim-fight under the shell semi-space flags (electron/main.cjs:514-526). Every sim job also runs check:sim-budget and commits --lower for any row it cut.
- **Depends on (current):** fh2-engine-sim-10, fh2-perf-binary-vitals

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `npm run -s check:sim-budget; node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): allocBytesPerTick 1,816,709 (swarm12) in budget.json.
- Target: At most 150 KB per tick; at most 6 GC pauses a minute.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
