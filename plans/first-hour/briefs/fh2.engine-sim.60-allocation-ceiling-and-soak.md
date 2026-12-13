# fh2-engine-sim-60 · Keep long fights within memory and allocation limits

A long Swarm run should still feel like the opening fight. A leak can exhaust the worker even if individual frames are fast. A stable heap can still hitch when temporary allocation is high. Check those separately.

## Ordinary development

Use `node --test test/budget-check.test.mjs` for the comparator. Use `node scripts/engine/budget-check.mjs` for a combined simulation batch. The scene baselines in `design/program/engine/budget.json` allow 10% variation on means. Burst caps are exact. `--lower` tightens counters, and `--record` refuses to raise or drop an existing allocation baseline. Use matched workloads to tighten. Time on a busy host is advisory. The engineering target remains 150 KB per tick and six collections a minute in swarm12.

## Long-session check

Run once for a batch that changes retention or publication. No browser or GPU capture is required.

```sh
node scripts/fleet/game-lock.mjs run -- node --expose-gc --min-semi-space-size=128 --max-semi-space-size=128 --max-old-space-size=2304 scripts/bench-sim-fight.mjs --soak=20min --out=.devshots/sim-bench/swarm12-soak.json
node scripts/engine/budget-check.mjs --bench-json=.devshots/sim-bench/swarm12-soak.json
```

The existing seeded fight keeps the pilot alive, runs 72,000 steps and exercises flight publication. At one, ten and twenty simulated minutes, retain the live entity mix, collected heap, spawn backlog, listeners, table capacity, reply tail and hitch ring. An inactive run or incomplete table fails. Each retained total at minute twenty must be within 15% of minute one. Compare entity totals across changing battle phases. Inspect counts by type for an expanding pool even if another type shrank. A 60-step heap difference can be negative, so it and the longest frame are diagnostics.

This checks the headless worker and table writer. It cannot establish browser memory, GPU cadence, or sustained real-time play. Use one integrated two-door review after the larger batch.
