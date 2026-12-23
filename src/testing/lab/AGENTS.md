# src/testing/lab/

The offline deterministic scenario runtime. Schema: `src/contracts/simScenarioSchema.js`. CLI: `scripts/sf-lab.mjs`. Examples:
`src/testing/scenarios/`. Limits: [`KNOWN_GAPS.md`](./KNOWN_GAPS.md). Reference: `docs/VALIDATION_WORKFLOW.md`.

- Start from the nearest existing scenario. Fixed seed and ticks, tick-indexed input, `state.rng` and `state.simTime`.
- A single-arm scenario uses `sf lab run`. Claims across runs belong to `repeat`, `saveLoadCompare` or `differentialReplay`.
- The public APIs choose their own systems and judge their own equivalence. Callers can't inject systems, results or skipped assertions, and
  every declared assertion is consumed exactly once. A change to that boundary needs a false-positive test (`lab-false-positive-guards`).
- Focused runs are not `production-fixture`, and detached Chromium is not `public-route`: the lab doesn't render what a player sees.
- A scenario that needs a live system goes through the registry; fixtures don't copy a second update order.
