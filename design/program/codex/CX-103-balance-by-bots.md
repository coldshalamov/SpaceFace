# CX-103: Balance by bots. A weekly sweep of every build, gun, power, hull and round, tuned in data within the rulings

Chunk: F/C · Wave 4 (after CX-007/080) · Owners: the data files (weapons, powers, hulls, rounds, economy), the bots, and
CX-080's scoreboard

## Why
Balance changes as fast as content lands. Codex cannot feel balance, but it can measure it from thousands of bot runs
and keep it inside the targets the plans already set.

## Build
1. **`node scripts/balance-sweep.mjs`** runs, headless and seeded, in parallel workers:
   - each of the 8 destination-build personas (CX-022) × 3 skill levels × 5 seeds through Swarm rounds 1-30;
   - each gun family in CX-011's harness;
   - each power in its physics scenario (CX-052);
   - each hull in the Line test (CX-047);
   - the economy simulator (CX-037).
2. **A report** in `.devshots/balance/WEEK-<date>.md` comparing every number against its plan's target (win rates
   from CX-089, round lengths from CX-020, kick laws from CX-011, curves from CX-037, specialisation from CX-045), with
   ▲▼ against the previous week.
3. **Auto-tuning, within guard rails:** for numbers outside target, propose data-only changes (never code). Each
   change moves one constant by at most 15% per week, is re-swept, and is committed only if every other target stays
   green. Write each change and its evidence to the report.
4. **Hard limits Codex may never tune:** enemy HP scaling (the craft floors), screen effects, camera, copy, rulings.

## Targets
| Target | Measure |
|---|---|
| The sweep completes in ≤ 2 h on the laptop | `time` |
| After 2 weeks of auto-tuning, ≥ 90% of balance targets are green | the reports |
| No tuning commit lowers any other target out of range | the sweep |

## Don'ts
- Never "fix" balance by HP scaling or by making enemies dumber (R14). Never tune by feel claims; only by measured
  targets.
