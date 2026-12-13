# test/ agent notes

Tests cover deterministic simulation, focused contracts, save compatibility, launch/UI behavior, and
regression fixtures.

- Choose the proof layer through `docs/VALIDATION_WORKFLOW.md`; lab implementation tests also follow
  `src/testing/lab/AGENTS.md`.
- Run the narrow test file first with `node --test <file>`; broaden only after it passes.
- Never edit `*.expected.json` merely to make a changed simulation pass. A deliberate re-record needs
  an explicit gameplay reason and review of the semantic delta.
- Use seeded state/RNG and simulation time. Avoid wall-clock sleeps and nondeterministic ordering.
- Test public behavior and ownership seams rather than incidental formatting or file-size/count facts.
- Keep adversarial coverage for duplicate events, stale saves, missing assets, unordered payloads,
  pause/resume, and repeated initialization when relevant.
- Preserve foreign fixture changes in the shared working tree. Leave new files untracked until
  exact-path staging; intent-to-add entries can prevent a concurrent merge from preserving its state.
- Run tests through `node scripts/test-kit/own-tree.mjs --own=<files> -- node --test <files>`; never the
  whole suite. Feed what the live producer sends; a field set by hand proves nothing.
- A visible change gets one `ui-bench` or world still (seconds, no boot) that you open and look at.
  Builders boot nothing; the lead boots the game once per landed batch.
