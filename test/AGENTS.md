# Tests

Use the [focused test command](../AGENTS.md). Its isolation
redirects module loads for other tracked edits to HEAD. Direct `fs` reads still see the working tree.
Trace failures before changing shared code. Fix regressions and adapt tests to intentional
behavior changes without skipping or weakening coverage.

- Exercise behavior with seeded state, simulation time and real producer payloads.
  Keep source-text assertions out of new tests.
- Compare connected Three.js objects by id or `assert.ok(mesh.parent === expected, 'wrong parent')`.
  Formatting an entire scene on failure can exhaust memory.
- Record `*.expected.json` with the relevant recorder. Never hand-edit a golden to pass.

For push failures use `gh run list --workflow all-tests.yml` and `gh run download <id>`.
