# src/observability/

Player diagnostics use the pure report here. Offline semantic snapshots and hashes live in
[`src/testing/lab/checkpoint.js`](../testing/lab/checkpoint.js).

- `sessionReport.js` is the pure transform `src/systems/telemetry.js` uses. Funnel timestamps are
  milliseconds; targets in `FUNNEL_TARGETS_S` are seconds. Unreached steps stay `-1`.
- No network and no PII. Focused test:
  `test/session-report.test.mjs`.
