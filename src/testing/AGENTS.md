# src/testing/

Offline lab harnesses and scenario fixtures; never loaded by the player bundle and not a registered
gameplay system. Shipped player diagnostics are separate modules: `src/render/diagnostics.js`,
`src/ui/diagnosticsReport.js`, `src/ui/startupReportControl.js`, `src/observability/sessionReport.js`.

- `src/testing/lab/` is the deterministic scenario runtime (entry note: `src/testing/lab/AGENTS.md`);
  `src/testing/bots/` holds route bots; `formationScenarios.js`, `formationRig.js` and
  `formationMetrics.js` are formation fixtures.
- `metrics/`, `perf/`, `policies/`, and `scenarios/` support those proofs and do not own player
  outcomes.
- A scenario that needs a live system goes through the registry or the authoritative runtime;
  fixtures do not copy a second update order.
