<!-- LIFETIME: STABLE -->
# Deterministic gameplay lab

The offline scenario runtime, evidence classes, oracles, checkpoints, replay/equivalence executors,
and focused Chromium parity host. Root policy: root `AGENTS.md`; validation reference:
`docs/VALIDATION_WORKFLOW.md`.

Entry: `src/contracts/simScenarioSchema.js`, CLI `scripts/sf-lab.mjs`, examples in
`src/testing/scenarios/`, ADR `design/lab/adr/0001-deterministic-gameplay-lab.md`, coverage
[`KNOWN_GAPS.md`](./KNOWN_GAPS.md).

## Certification boundary

Public certifying APIs select their own systems, execute their own arms, and evaluate their own
equivalence. Callers cannot inject systems, results, skipped assertions, or seals. `*Internal` /
`nonPromoting` / `internal-test` results are not acceptance evidence. Multi-run claims belong to
`repeat`, `saveLoadCompare`, or `differentialReplay`. Every declared assertion is consumed exactly
once. Focused execution is never `production-fixture` and detached Chromium is never `public-route`.
Certification-boundary changes need adversarial false-positive coverage, not only a happy path.

## Scenario rules

The nearest scenario is the template; `spaceface.simScenario.v1` is the schema. Fixed seed/ticks,
tick-indexed input, `state.rng` / `state.simTime` — never wall-time gameplay control. A single-arm
scenario uses `sf lab run`; declared equivalence uses its parent command. Lab rendering is detached;
player-visible quality needs the live route.

## Verification

The lab tests for a changed seam are the `test/` files named `lab-*` and the matching
schema/runner/checkpoint/parity files; certification-boundary edits also cover the applicable
`holistic-*` and `lab-false-positive-guards` regressions. Direct browser runs are diagnostic. Broker
acceptance uses `scripts/validation-manifests/` and `scripts/validation-broker-cli.mjs`.
