<!-- LIFETIME: STABLE -->
# Find, change and measure game code

Find the first file to open before running anything. The lookup uses the current checkout, including local edits.

For a remote branch tip use `git ls-remote origin refs/heads/<branch>`. To ask if a commit is **already here**, use `git --no-lazy-fetch cat-file -e <sha>^{commit}` (quote the revision in PowerShell). This partial clone can otherwise download a branch's history on a missing-object lookup. One such probe fetched 193,903 objects and used about 10 GB of RAM. Fetch the named branch explicitly when its contents are needed.

For a picture or a measured play, start with [shared game evidence](GAME_EVIDENCE.md).
`node scripts/ci/look.mjs --find=rope` searches the topics and the GitHub check matrix without starting a game.

## Land a change

Check [active owners](../build_map.md#work-in-progress) before assigning overlapping work. Show the failure or the cost. Fix its owner, exercise the real path and one counterexample, then commit just those paths. Keep building while the queue tests committed work. Reserve the full player route for questions the smaller check cannot answer.

| Change | Start with | Escalate when |
|---|---|---|
| Game rule, event or calculation | A small seeded test through the real producer and consumer | A recorded outcome moves, or two systems disagree. Replay the affected case first. |
| Save, restart, worker or native boundary | Temporary store and old data, one real worker exchange, joined fixture or pinned rebuild as appropriate | A transition, persistence or boot depends on the change. Combine affected steps into one route. |
| Input, presentation, loading or recovery | Real handler with a short input trace, UI bench, captured frame or delayed-resource fixture | A player must see, hear, control or recover something. Inspect the relevant route once on the joined batch. |
| Speed | Work counts and a matched fixture for the costly stage | Use a hardware flight pair for a credible end-to-end claim. GitHub can compare CPU work and correctness. |
| Plan or tool | Preview the generated instructions, run its isolated tests or validate links | The change also affects a running game path. |

Reuse a matching run before dispatching another. When an input changes, test the affected edge again. A result from a parent helps diagnose a regression. Final acceptance still follows the exact candidate, including the [Blood checks](../plans/first-hour/BLOOD_FOUNDATION.md#land-blood). Split only the failing group. Keep a private note of the tested SHA, command or run ID and first failing observation.

Use `node scripts/ci/integration.mjs --status` on main. Local master goes to `foundation/integration` through the queue. Claude can publish checked Blood checkpoints to `foundation/blood-qa`. Check that the **published** ref contains your change and confirm `gh run view <run> --json headSha,status,conclusion` before using the result. A previous batch or a queued run is still missing evidence for a new fix.

## Commands

| Question | Command |
|---|---|
| Run my chosen tests with just my edits | `npm test -- src/core/gameState.js test/activity-quiet-walls.test.mjs` shows failures and totals. Append `--verbose` for full logs and stacks. |
| Compare Swarm and Adventure flight against a commit | `npm run flight -- HEAD` measures 20 seconds under fire in each opening, with both sources frozen. Check frame gaps and simulation pace beside draws per second. |
| Run selected Node tests on GitHub while the laptop is busy | For missing coverage on a published ref use `gh workflow run all-tests.yml --ref <branch> -f tests="test/entity-column-transforms.test.mjs test/ci-failures-report.test.mjs"`. Add `-f source_only=true` only when the sparse checkout includes every dependency. Tests using plans/, including blood-join, need the ordinary checkout. Push checks still run the full suite. |
| Compare worker cost on GitHub | Run `gh workflow run fight.yml --ref <branch> -f before=<commit>` with a reachable baseline. Each scene gets a runner with both revisions. The summary withholds ratios if the game state or populations differ. |
| Try several worker settings or implementations | [Parallel measurements](#parallel-measurements) compare up to 20 pairs per request. Reuse existing tests. |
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

For focused tests use the [shared test command](../AGENTS.md#what-would-show-it-worked) with `test/agent-loop.test.mjs` and `test/agent-loop-cli.test.mjs`.

## Resuming a delegated job

When the owner asks for Zcode Start, use the entitled Start provider from
`zcode models`. For a direct GLM run, include `--keep-going --resume-prompt continue`.
If the CLI exits on capacity, resume its exact session with
`--resume <session-id> -p continue` and the same provider, model and continuation flags.
Wait for the previous process to exit first. A quota reset time means the allowance ran out.

For longer assignments with a completion file, [zcode-loop](../scripts/fleet/zcode-loop.mjs)
already handles continuation after exit. Give each job a distinct name, prompt,
provider and done file. Its job directory holds the session ID and accepts a STOP file.
Use one retry mechanism per running turn.

## Parallel measurements

**Finish the experiment.** Start each batch with `node scripts/ci/measure.mjs pending`. Each real submission leaves a local record shared by worktrees. Use `--owner=name --job=ID` to assign it. Unassigned work belongs to the director. Put the QA request SHA and hypothesis on the job too so another machine can recover it. Preview is free of submissions.

1. Read the latest relevant [Actions evidence](GAME_EVIDENCE.md) and its revision. Identify a measurable cost and one behaviour to preserve. Use a published base and one variable. Include the original and a contrasting scene. Preview before spending jobs.
2. Submit once. Work on independent changes while GitHub runs. At the next commit or handoff read the specific request. Investigate incomplete or divergent results. A failed test needs a fix and recheck.
3. Run `node scripts/ci/measure.mjs confirm SCAN_SHA --preview` then replace `--preview` with `--owner=name --job=ID` to send at most three leads plus the control. This keeps the original cases and tests. A lead must clear the larger of 5% and that scene's control drift, reduce CPU, and avoid a clear loss elsewhere. No lead ends the sweep. Close the scan as superseded with the confirmation SHA once dispatched.
4. Confirm across the affected scenes. If the code changed underneath the result, recheck the finalist against the new published default. Stop on a tie, regression or a second inconclusive comparison. Keep the old value then. For feel or graphics, inspect the matched move in play. CPU replay alone cannot choose the art or prove frame pacing.
5. Land an accepted setting and verify its integrated result. Run `node scripts/ci/measure.mjs close REQUEST_SHA kept|rejected|superseded EVIDENCE` with one verdict and a commit or run link and reason. Keep that decision on the row. Review pending again before leaving. No automatic game edits or unbounded resubmission.


Use this when a game system works and two or more settings could plausibly improve worker cost. Skip it when a small deterministic check answers the question. No new test or workflow is required. Ordinary commits launch zero board jobs.

From the repository root with Node 22.15+ and authenticated Git and GitHub CLI, try a short sweep. Substitute a **published** commit or branch for `master`. Include the current setting as a control. The value after `=` must match the original source. Append `--preview` to check the request without sending it.

```sh
node scripts/ci/measure.mjs tune master src/core/spatialQuery.js:MAX_RELOCATED_ROWS=8 2,4,6,8,10,12,16,20,24,32 wave12-ships20 --tests=test/spatial-hash-coherence.test.mjs
node scripts/ci/measure.mjs read
node scripts/ci/measure.mjs read 52310136263
node scripts/ci/measure.mjs refine 52310136263 4,6,8 wave12-ships20,adventure --mode=confirm
```

The last two commands show a real example. Use your own run ID. `read` also accepts the request SHA printed at submission. Continue working during the run. `refine` reuses the pinned game revision, file, constant and tests, even if the branch has advanced. Give it the best few settings, nearby values and the control. For an expired artifact, submit a new request with the original commit.

For different implementations, supply a base and one or more comma-separated candidate commits. Each job checks out both revisions on the **same runner**. Use the same benchmark driver on both. Examples follow.

```sh
node scripts/ci/measure.mjs compare master foundation/integration quick --preview
node scripts/ci/measure.mjs compare master master adventure,wave12-ships20 --mode=profile
node scripts/ci/measure.mjs list
```

- **Workloads.** One job per setting or commit per scene, up to 20 total, 12 concurrently per request. `quick` checks Adventure and two Swarm loads. `replies` varies the detail sent to the page. `sweep` covers 20 combinations of scenes, crowds and reply policies. `blood` requires published Blood support on both sides. Use only scenes that exercise the change. GitHub may queue jobs.
- **Scope.** Tuning changes one unambiguous nonnegative numeric `const` in a disposable `src/*.js` checkout. For other designs compare existing commits. Optional `--tests=` takes up to eight comma-separated existing Node test files. Choose focused tests that work without browser or art assets. Only the QA request is pushed. Local edits and unpublished branches stay local. Respect each project's push restrictions.
- **Read the board.** Negative deltas are cheaper. Compare paired deltas, never absolute speeds across machines. `scan` uses one pair and suggests at most three leads per scene beyond the larger of 5% or the control swing, with CPU also down. `profile` adds instrumentation to locate expensive systems. `confirm` alternates order across three pairs. Look for consistent p95 improvement, lower CPU, stable p99 and no regression in other important scenes. A fast run with missing evidence, changed behavior or different populations cannot win.
- **Finish.** Treat suggestions as leads. Choose the simplest robust setting and rerun affected gameplay checks on the actual committed code. The board measures worker turns and reply costs. It cannot prove rendered frame rate, player feel, persistence or a global optimum. Use the real device for graphics acceptance. No board result changes game defaults or promotes code.

The [QA branch](https://github.com/coldshalamov/SpaceFace/actions?query=branch%3Aqa%2Fmeasurement-board) runs a read-only workflow on explicit request commits. Detailed artifacts last seven days, summaries fourteen. The deployed workflow comes from `scripts/ci/board/measure.yml`. Keep the host and local model aligned. Only reviewed tooling changes need deployment. If two submissions race, reissue the rejected request against the same pinned inputs. Never force push.

In the [first sweep](https://github.com/coldshalamov/SpaceFace/actions/runs/52310136263), a spatial rebuild threshold of 4 appeared to improve Swarm p95 by 10.88%. The [repeat pairs](https://github.com/coldshalamov/SpaceFace/actions/runs/52310607063) showed a median 5.90% slowdown. We kept 8. Use the median of paired changes for comparison, since each machine has its own baseline.
