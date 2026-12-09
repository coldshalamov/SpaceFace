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
