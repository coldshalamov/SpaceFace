# src/observability/

A pure session report and its samplers. Not a registered system and not started by `main.js`.

- Samplers are pure reads. No RNG, no bus events, no wall time. Cadence is input every tick, state every 3, assets every 6, hash every 60, and only when `tick > 0`.
- `sessionReport.js` is the pure transform `systems/telemetry.js` uses. Funnel timestamps are milliseconds. Targets in `FUNNEL_TARGETS_S` are seconds. Do not mix them. Unreached steps stay `-1`.
- No network and no PII. Proof: `node --test test/session-samplers.test.mjs test/session-report.test.mjs`.
