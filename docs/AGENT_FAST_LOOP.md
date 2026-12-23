<!-- LIFETIME: STABLE -->
# agent-loop: try the real game code without booting it

`scripts/agent-loop.mjs` batches the existing scenario lab and screen bench. It adds no second simulator and is not a gate.

```sh
# Suggest small checks for changed files. Advice only, runs nothing.
node scripts/agent-loop.mjs plan --files=src/systems/flightV3.js,styles/screens.css

# Run lab scenarios in one process. --trace also writes a picture of the motion.
node scripts/agent-loop.mjs sim flight-fixed-input flight-save-load
node scripts/agent-loop.mjs sim flight-fixed-input --trace

# Photograph real screens at several sizes in one browser.
node scripts/agent-loop.mjs ui pause,settings --viewports=960x540,1920x1080 --walk
node scripts/agent-loop.mjs ui mobile-flight --phone

# Compare two handling reports from the same scenario.
node scripts/agent-loop.mjs compare .devshots/agent-loop/BEFORE/001-handling.json .devshots/agent-loop/AFTER/001-handling.json
```

- Output goes to its own folder under `.devshots/agent-loop/`; `summary.json` points at everything else.
- `--trace` exits **4** on success because it is a diagnostic, not a pass. Read `captureOk` and the oracle result.
- `*-handling.html` opens without a server and shows path, speed, acceleration, turning and input changes. Tick zero is sampled after the first
  step, acceleration includes turns and collisions, and decimated traces say so. None of it measures fun, camera feel or frame time.
- `compare` refuses reports whose seed, scenario, input, timestep or sampling differ.
- `--walk` stops at 24 controls by default and reports the rest as untried; raise it with `--max`. Bench state is made up, so it shows the screen,
  not live behaviour. `NOT MOUNTABLE` means that screen needs a real boot.
- Time limits are 60 s per sim batch, 120 s per UI batch and 30 s per screen (`--timeout-ms`, `--cell-timeout-ms`).
- An unchanged failed run is refused. If you fixed something outside the source, pass `--retry-reason="what was repaired"`.
- For a new control question, add a scenario in `src/testing/scenarios/`; for a missing screen, add a fixture to the bench.

Its own tests: `node --test test/agent-loop.test.mjs test/agent-loop-cli.test.mjs`.
