<!-- LIFETIME: STABLE -->
# Find, change and measure game code

Find the first file to open before running anything. The lookup uses the current checkout, including local edits.

| Question | Command |
|---|---|
| Run my chosen tests with just my edits | `npm test -- src/core/gameState.js test/activity-quiet-walls.test.mjs` shows failures and totals. Append `--verbose` for full logs and stacks. |
| Compare Swarm and Adventure flight against a commit | `npm run flight -- HEAD` measures 20 seconds under fire in each opening, with both sources frozen. Check frame gaps and simulation pace beside draws per second. |
| Run selected Node tests on GitHub while the laptop is busy | After pushing your checked commit, run `gh workflow run all-tests.yml --ref <branch> -f tests="test/entity-column-transforms.test.mjs test/ci-failures-report.test.mjs"`. Add `-f source_only=true` when only src, scripts, test, styles, vendor and the workflows are needed. Push checks still run the full suite. |
| Compare worker cost on GitHub | After pushing, run `gh workflow run fight.yml --ref master -f before=<commit>`. Each scene gets a runner with both revisions. The summary withholds ratios if the game state or populations differ. |
| Compare the same worker fight against a commit | `npm run fight -- --source-baseline=HEAD` with local edits, or add `--scene=adventure` |
| Check a shared scenario fixture | `npm test -- test/helpers/salvageTenderFixture.mjs` |
| Pick a few direct tests from the live imports | `npm test -- flight` or `npm test -- src/render/compilePresentSlice.js` |
| Who owns flight, when does it update, and in which modes? | `node scripts/sf.mjs where flight` |
| Which modules and tests import this code? | `node scripts/sf.mjs where src/core/spatialQuery.js` |
| Where is a function or data table defined and referenced? | `node scripts/sf.mjs where getRenderActivityFrame` |
| Where is the event emitted or consumed? | `node scripts/sf.mjs where entity:killed` |

Use `HEAD` for uncommitted changes or a commit ID for a series of changes. The flight comparison needs
the desktop GPU and room for one Electron session. It counts submitted frames over two equally long flights.
Read each mode's pace and picture age before claiming a speedup. A faster renderer can still be showing old
simulation data. Use the slowest frame and reply groups to choose where to dig. The worker fight isolates
simulation cost and checks matching state. It cannot tell you how quickly new pictures reach the screen.

The first twelve hits per group are shown. Add `--all` for the full list. A caller here is a direct JS import
or re-export. If the only test coverage goes through a shared fixture, `viaFixture` marks those tests. A JavaScript name finds exports, local declarations, and files that mention the same name.
These references can include independent definitions. Use the file lookup to follow renamed imports.
Event sites are literal matches. Check `otherReferences` for wrappers and indirect dispatch.
Pick the check that exercises your change. Nothing in the lookup runs the game.

Use `scripts/agent-loop.mjs` to batch scenario lab and screen bench runs.

```sh
# Suggest small checks for changed files. Advice only, runs nothing.
node scripts/agent-loop.mjs plan --files=src/systems/flightV3.js,styles/station.css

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
- Each run reports the code it executed. Concurrent commits do not cancel the run. Use an isolated build for release measurements.
- For a new control question, add a scenario in `src/testing/scenarios/`; for a missing screen, add a fixture to the bench.

For focused tests use the [shared test command](../AGENTS.md#protect-the-checkout-and-laptop) with `test/agent-loop.test.mjs` and `test/agent-loop-cli.test.mjs`.
