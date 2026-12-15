# src/observability/

A pure session report and its samplers; not a registered system and not started by `src/main.js`.
These are shipped player diagnostics (used by `src/systems/telemetry.js`), separate from offline
harnesses under `src/testing/` and `scripts/lib/`.

- Samplers are pure reads: no RNG, no bus events, no wall time. Cadence is input every tick, state
  every 3, assets every 6, hash every 60, and only when `tick > 0`.
- `sessionReport.js` is the pure transform `src/systems/telemetry.js` uses. Funnel timestamps are
  milliseconds; targets in `FUNNEL_TARGETS_S` are seconds. Unreached steps stay `-1`.
- No network and no PII. Focused tests: `test/session-samplers.test.mjs`,
  `test/session-report.test.mjs`.
