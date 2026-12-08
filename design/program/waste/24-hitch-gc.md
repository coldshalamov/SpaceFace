# 24 — Hitch and GC: swarm6 production bench

D-BENCH-HITCH-0, 2026-12-08. Measurement only; no `src/` change.

## Command and machine

```sh
NODE_ENV=production node scripts/fleet/game-lock.mjs run -- \
  node scripts/bench-sim-fight.mjs --scene=swarm6 --profile --gc \
  --out=.devshots/sim-bench/d-bench-hitch-0.json
```

The packet's command is the same without `--out`; `--out` only redirects the JSON capture so
this run did not overwrite another agent's `swarm6.json`.

Machine: this PC — Intel Core Ultra 7 155U, 31 GiB RAM, Windows, Node v24.15.0. The checkout was
shared and other agents were active; the bench took **205.38 s wall for 76.55 s of sim**, against
64.46 s for the same scene on the quiet T4 reference (`design/program/vm-results/lane1-prod-bench.md`
at HEAD, `b4fde745950`). **Absolute numbers here are not comparable to the T4 table.** The GC
overlap fraction is the number this run exists to produce; the step numbers only say the machine
was busy. `game-lock` reported a peak commit of 1087 MiB against its 8069 MiB limit.

## Long steps

Measured span: 3600 steps (900 warm-up steps not counted).

| Threshold | Steps | Share |
|---|---:|---:|
| over 16.7 ms | 3556 / 3600 | 98.78 % |
| over 33 ms | 2123 / 3600 | 58.97 % |

Step distribution: mean 56.76 ms, p50 40.36 ms, p95 142.1 ms, p99 215.24 ms, max 457.8 ms.
The quiet T4 reference was mean 17.83 ms, p99 46.24 ms, max 127.62 ms; this run is about 3x
slower at the mean and 3.6x at the max, which is the shared machine, not a code change.

## GC overlap

199 GC pauses inside the 205.27 s measured span: 3458.3 ms total (16.8 ms/s, about 1.7 % of
wall), max 265.46 ms, 116 of them 5 ms or more. Kinds: 183 minor/scavenge (`kind 1`), 8 major
(`kind 4`), 8 incremental (`kind 8`). 23 pauses began between step windows (the `setImmediate`
yield / loop gap) and map to no tick; the rest map to the step they landed in. The bench's
existing profiler GC line (`58.17/min`) and this observer (`199` pauses over 3.42 min) agree.

**Of the 2123 steps over 33 ms, 96 contain a GC pause of 5 ms or more: 4.52 % (96 / 2123).**

Verdict: **bursts** (fraction below 0.5). The max-is-a-pause shape is visible — each of the 10
worst steps below is dominated by one system bucket — but on this run only about one long step
in 22 overlaps a significant GC pause. The tail is real work bursts (physics, fields, tacticalAI,
actions), plus external CPU contention from the shared machine; it is not allocation pausing
whichever system happens to be running. The summary's allocation figure (1624 KiB/tick) still
says there is enough churn to produce these pauses, but it is not, by itself, the long-step cause
in this run.

## The 10 worst steps

`tick` is `state.tick` after the measured step. Buckets are the profiler's top 3 by ms for that
tick; nested rows overlap their parent (for example `physics.authority` and `physics.worldStep`
are inside `physics`), so the three rows are not three independent costs.

| Tick | Total ms | Top 3 profile buckets (ms) |
|---:|---:|---|
| 3515 | 457.80 | physics 274.76, physics.authority 271.77, physics.worldStep 269.56 |
| 2795 | 378.91 | physics 58.60, physics.authority 52.07, physics.worldStep 47.55 |
| 1715 | 340.10 | fields 193.33, fields.publish 191.93, core.lifetimeSweep 10.38 |
| 3635 | 339.24 | tacticalAI 62.77, physics 43.79, physics.authority 42.85 |
| 4100 | 333.12 | tacticalAI 101.43, physics 63.34, physics.authority 62.22 |
| 3935 | 301.98 | tacticalAI 46.25, tacticalAI.think 36.35, physics 32.33 |
| 2983 | 300.82 | physics 109.73, physics.authority 87.05, tacticalAI 85.98 |
| 2675 | 299.98 | physics 80.00, physics.authority 78.70, physics.sync 72.72 |
| 3575 | 290.02 | tacticalAI 41.44, survivalWave 36.98, tacticalAI.think 29.95 |
| 2290 | 289.21 | actions 123.96, tacticalAI 87.19, tacticalAI.think 76.96 |

## What "Tail mean ms" measures

"Tail mean ms" is the mean over measured steps of `reply.tailMs`, which the bench copies from
the production lane's reply (`replyClocks.tailMs` in `runArm`). The value is computed by
`projectSimulationTurn()` in `src/runtime/laneSimulationService.js` (line 3488) as
`(boundaryMs * 1e6 - drainNs - stepsNs - packNs) / 1e6`: the whole reply turn from `workStart`
to the boundary stamp, minus the command/RPC drain, minus `stepsNs` (the step batch plus the
journal rebuild and completed-tick bookkeeping measured from `stepsStartNs`), minus the journal
pack. What remains is the reply's unaccounted tail — entity-vitals collection, aux and domain
diff construction (the diff publish), event drain, spawn/ack assembly, and the rest of the reply
before the boundary is read. It is the production worker's reply residual, not the bench's own
bookkeeping and not the finalize snapshot (`handleFinalize` / `snapshotSimState`), which the
measured loop never runs.

## What is left

- Re-run on a quiet machine if a clean max/p95 ratio is wanted; this run's absolute numbers are
  load-dominated.
- The 1624 KiB/tick allocation is worth an allocation owner if the GC pauses matter. This report
  only measures whether the pauses explain the long steps; in this run they mostly do not.
