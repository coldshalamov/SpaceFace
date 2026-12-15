# test/ agent notes

Tests cover deterministic simulation, focused contracts, save compatibility, launch/UI behavior, and
regression fixtures. Offline harnesses live under `src/testing/` and `scripts/lib/`; shipped player
diagnostics are the modules in `src/observability/`, `src/render/diagnostics.js` and
`src/ui/diagnosticsReport.js`.

- Proof layers are described in `docs/VALIDATION_WORKFLOW.md`; lab implementation tests also follow
  `src/testing/lab/AGENTS.md`.
- A single test file runs with `node --test`; a broader run happens only after it passes.
- Expected.json goldens are never edited to make a changed simulation pass. A deliberate re-record
  has an explicit gameplay reason and a semantic-delta review.
- Fixtures use seeded state/RNG and simulation time, not wall-clock sleeps or nondeterministic
  ordering.
- Tests check public behavior and ownership seams, not incidental formatting or file-size/count
  facts.
- Adversarial coverage belongs on duplicate events, stale saves, missing assets, unordered payloads,
  pause/resume, and repeated initialization.
- New files stay untracked until exact-path staging; intent-to-add entries can prevent a concurrent
  merge from preserving its state.
- Tests run through `scripts/test-kit/own-tree.mjs` (`--own=` lists the changed files); the whole
  suite is never run. Test payloads come from what the live producer sends; a field set by hand
  proves nothing.
- A visible change is judged by an opened still from `scripts/ui-bench.mjs` or world stills, not by
  a passing test.
