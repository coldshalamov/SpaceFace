## Summary.

Reduce fixed-step simulation CPU and allocation costs while preserving exact results, fidelity, population, AI cadence, physics accuracy, and save shape. Base: master `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Branch: `pro/sim-hotpath`.

- [ ] H1: import exactly the two requested deterministic counter commits.
- [ ] H2: publish fixed-seed before profiles and top-15 tables.
- [ ] H3: remove steady-state allocation in the measured top allocators.
- [ ] H4: audit spatial consumers and share a grid with exact query order.
- [ ] H5: optimize the three measured most expensive systems, one commit each.
- [ ] H6: preserve the replay hash, Swarm counters/fingerprint, and focused 3,600-tick owned-state equality after every change.
- [ ] H7: publish after profiles, ten interleaved A/B runs per arm/scenario, and acceptance results.

## What the player feels (one paragraph, plain words).

The intended change is a steadier fight with the same enemies thinking, shooting, moving, and colliding on the same ticks. No player-visible improvement is claimed until measured. This machine cannot establish the owner's laptop frame pacing.

## H2 tables (before).

Pending: Swarm round 20 / 3,600 ticks, busy Adventure / 720 ticks, and 47a input replay / 7,200 ticks. Each will list the top 15 owners by CPU and measured allocation.

## Changes (for each: system, technique, equivalence test).

Pending measurement. Only the two requested counter commits will be imported from `pro/sim-dormancy`.

## Allocation per tick (before/after).

Pending. Target: at least 80% reduction over Swarm ticks 600–3,600. The report will state the V8 heap-delta method, flags, instrumentation overhead, and limitations.

## CPU A/B medians (before/after).

Pending. Alternate master and branch for ten runs each, per scenario, in one session; report median and IQR. Swarm target: at least 35% lower median simulation CPU per tick.

## p99/max tick (before/after).

Pending matched Swarm measurements; p99 must improve.

## check:sim (master vs branch).

Required unchanged SHA-256: `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`. No golden will be re-recorded.

## Swarm counters and fingerprint (before/after).

Pending fixed-seed fight benchmark captures and exact comparison.

## Not done.

Implementation and measurements are in progress. Failed equivalence candidates and unmet targets will be reported here, including failure output.

## Not verified (real laptop frame pacing: no GPU).

No GPU is available. Actual 30 fps pacing, presentation latency, and laptop performance remain unverified. Shared-CPU single-run timings are not performance evidence.

## Follow-ups.

Run the requested acceptance suite and report unrelated baseline failures without changing them. Validate final behavior and frame pacing on the owner's laptop.
