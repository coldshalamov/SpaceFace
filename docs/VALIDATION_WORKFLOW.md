<!-- LIFETIME: STABLE -->
# Validation tools

A reference for the tests, lab, CI groups and broker. Root [AGENTS.md](../AGENTS.md) says who checks what: builders run the tests for what they
changed, and one verifier does game boots, replay checks and review once per batch. Nothing here is a checklist. The [task router](TASK_ROUTER.md)
lists fast checks by question; lab work also has [`../src/testing/lab/AGENTS.md`](../src/testing/lab/AGENTS.md).

## Choose a short route

For a task, run `node plans/first-hour/fh2-status.mjs --find=rope` and then `node plans/first-hour/fh2-status.mjs --job=carry-fitted`. Run the focused command the brief prints. `--lint --open` checks open work against the full graph. A job reads landed only while its tag is not reverted, every `deletes` entry is absent from HEAD, and its `ratchets` rows hold; otherwise it reads "claimed, not landed" with the surviving entries, and the gate's deletes stage fails the landing. The deletes stage checks every job tagged from the last green gate base to the candidate, and an `absent` ratchet row fails while any entry in its `entries` list survives. Plain `--lint` also reports historical briefs. `npm run check:arch` reads the test files for `testsReadingSource` from the committed tree, so another agent's uncommitted test edit cannot move that count.
Only the commit that removes the last delete carries `[FND:id]` or `[fh2:id]`; earlier steps use a lettered tag (`[GATE-10B]`).

When the question actually needs a native Adventure launch, use `node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --adventure-only --chromium-hardware --label=first-shift`. This takes the chooser, default setup, flight, thrust and pause in a fresh profile. Read `.devshots/play-route/first-shift/report.json`. The title, setup and launch waits are separate. The report includes the last law incident before the first thrust, when available. The source browser serves the shared working files. A module loader on the Node side cannot isolate HTTP responses. The Swarm counterpart is `--swarm-launch-only`. Leave both door selectors out to check the handoff between modes.

## Player-truth route check

The player-truth harness (`scripts/player-truth/`, `npm run player-truth -- --mode=swarm|adventure|gauntlet|racing [--gate]`)
boots the real route in Chromium and writes a verdict and contact sheet under `scratch/player-truth/`. It is the batch
verifier's tool and runs inside game-lock.
Flags and exit codes are in the header of `scripts/player-truth/run.mjs`; thresholds live in `THRESHOLDS` in
`scripts/player-truth/checks.mjs`, fixture-tested without a browser by `npm run check:player-truth`. Compare two saved runs with `node scripts/player-truth/compare.mjs <before> <after>`.

## Diagnostic probes

`npm run probe:heap-verify`, `npm run probe:main-thread` and `npm run probe:crucible-cpu` name a heap leak, a main-thread owner and a Crucible CPU
owner. `check:playable` (inside game-lock) covers boot, launch, live hull, thrust and save-return, not every Adventure or Crucible action.
The multi-hour playthrough battery (`scripts/run-actual-game-playthrough.mjs`) finds problems that only appear over a long session; for anything else a
focused fixture answers in seconds. Performance claims need a matched before/after on a quiet machine.

## Test tiers and versioned references

One table, `scripts/test-kit/ownerCases.mjs`, says which tests protect which files. Every row names
its owners, risk, whether it needs a game boot and which tier holds it. The landing gate, `agent-loop
plan` and these commands all read that table; there is no second list. The runner checks every path
first, supports `--shard=i/N`, `--json` and `--timeout=<seconds>`, and exits non-zero on a failure or
a missing entry.

```powershell
npm run test:fast                 # measured core behaviour
npm run test:route                # real boot / input / station screens / Electron units
npm run test:reference            # determinism, 47-A gates, save schema/fuzz, baseline
node scripts/test-kit/ownerCases.mjs all --shard=2/3 --json
```

A red file is not removed from the table to make a tier green: fix the stale fixture or report the
product defect.

Reference goldens are re-recorded only through `scripts/reference.mjs`, never by editing
`test/47a.*.expected.json`:

```powershell
npm run ref:list
npm run ref:record -- --from test/47a.telemetry.save-v23.expected.json `
  --reason "why this re-record is intentional and reviewed" --ticket Q5
npm run ref:diff -- --id 47a-save-v23 --to working
```

`record` requires `--reason` (>= 20 chars) and `--ticket`, runs
`sf-sim run ... --hash --repeat <cleanRunCountRequired>`, requires the repeated hashes to agree,
refuses a mismatched seed/tape/scenario, and refuses moved event counts without
`--events-changed`. It writes `test/references/<id>/v<N>.expected.json` plus a gzipped canonical
snapshot, appends `history.jsonl` (`at, hash, prevHash, reason, ticket, cleanRuns, delta`) and
rewrites `index.json`. Old versions are append-only. `diff` reports the hash and field-class delta
(motion vs economy/physics/content) from the stored snapshots, so a reviewer can see what moved
before accepting a new version. A failed run writes nothing.

## Continuous integration: four parallel groups

`.github/workflows/check.yml` runs the repository-wide matrix as **four parallel jobs** instead of
one. It used to be a single sequential job — ~280 commands behind a Playwright Chromium install,
under a 35-minute ceiling — so every run ended cancelled or timed out and a PR's `check` was red for
reasons unrelated to the PR. A gate nobody trusts is the same as no gate.

The matrix source is unchanged: `scripts/check-ci-report.mjs` still expands `package.json`
`scripts.check`. What is new is that it can run one **group** or one **shard** of that expansion.

| Job | Group | Holds | Installs a browser |
|---|---|---|---|
| `static` (sharded) | `static` | pure Node: data refs, schema, source scans, UI/label contracts, asset manifests. Also the thruster-history and visual-continuity quick steps | no |
| `sim` | `sim` | determinism, the 47-A golden envelope, save/reload continuation, massline | no |
| `feel` | `feel` | the FEEL_CONTRACT handling surface, plus `check:feel:scenarios` and `check:fun-bench` as explicit steps (they are not members of the `check` chain) | no |
| `browser` | `browser` | every command that launches Playwright/Chromium, or raw Chrome over CDP | **yes — only here** |

A fifth job named `check` depends on all four and is the single status a push or PR reports. It runs
with `if: ${{ !cancelled() }}` and fails unless every group succeeded, so a failed group reads red
rather than skipped. Each job uploads its `scratch/check-ci-report/` tree as an artifact even on
failure, so a red run can be read instead of guessed at.

Whether the game starts at all is answered apart from the matrix, by `.github/workflows/boot.yml`:
every push to master takes both title doors to flight, and a saved Adventure back through Continue, in
headless Chromium. Read it with `gh run list --workflow=boot.yml`.

### Running one group locally

```powershell
# What is in each group, and whether anything is unclassified. Fast, runs nothing.
node scripts/check-ci-report.mjs --list-groups

# One whole group.
node scripts/check-ci-report.mjs --group=static

# One shard of a group — what the `static` job does on each of its runners.
node scripts/check-ci-report.mjs --group=static --shard=1/3

# Stop at the first failure instead of collecting the whole set.
node scripts/check-ci-report.mjs --group=sim --fail-fast
```

`--shard=<i>/<n>` is 1-based and assigns round-robin by position, so `n` shards cover the selected
list exactly once with no overlap. `--group` and `--shard` compose: the group filter runs first, then
the shard splits what is left. `--smoke` and `--fail-fast` are unchanged. The report JSON records
`group`, `shard`, and `matrixCommandCount`, so an artifact says which slice produced it.

Do not run `--group=browser` casually on a workstation that is already driving headed captures;
those commands each launch a real browser and contend for the machine.

### The partition must stay exact

`test/check-ci-report.test.mjs` asserts the four groups cover the matrix with no overlap and that
**every** command classifies. A command the classifier cannot place is a hard error, not a warning:
unplaced, it would run in none of the four jobs while the gate still went green.

So when you add a check to the `check` chain, run `--list-groups`. If it lands in the wrong group —
or in none — fix the classifier in `scripts/check-ci-report.mjs`, near `COMMAND_GROUPS`. Group
membership is decided from the **resolved leaf command**, not from the script's name: `check:sg06:live-shadow`
and `check:47a:live-branch` read browser-ish and are pure Node, while `probe-authored-assets-live`
launches Chrome without ever mentioning Playwright. Verify by following the leaf script's relative
imports for `load-playwright`, `from 'playwright'`, `chromium.launch`, or a raw
`--remote-debugging-port` spawn — never by the name alone.

## Deterministic gameplay lab

The public CLI is:

```powershell
npm run sf -- lab --help
```

Scenarios use `spaceface.simScenario.v1`. The schema and compiler live at
[`../src/contracts/simScenarioSchema.js`](../src/contracts/simScenarioSchema.js); runnable examples
live under [`../src/testing/scenarios/`](../src/testing/scenarios/).

### Choose the executor from the claim

```powershell
# Validate and compile only.
npm run sf -- lab validate <scenario>

# One execution arm: metrics, invariants, event/holds assertions.
npm run sf -- lab run <scenario>

# Same seed and input across repeated executions.
npm run sf -- lab repeat <scenario> --runs 3

# Uninterrupted versus save/load continuation.
npm run sf -- lab compare <scenario>

# Node versus focused Chromium host. This launches Chromium and is diagnostic unless
# invoked through the broker-managed acceptance route.
npm run sf -- lab compare <scenario> --runtimes node,chromium
```

Use `run` only when every declared assertion can be decided by one execution arm. Equivalences such
as `run-eq-repeat`, `uninterrupted-eq-save-load`, and Node/Chromium parity are owned by their parent
executors. A plain `run` must return incomplete rather than fabricate those results. Use `repeat` or
`compare` for the corresponding claim.

### Fast setup and useful agent readouts already exist

The compiled scenario supplies the seed, tick budget, sector/fixture, entity profiles, starting
positions/fittings, parameter overlays, and tick-indexed tape. `sf lab trace <scenario>` exposes
the executed trajectory; run output names metric values/deltas, the first bad tick, failed
assertions, live systems, and aliases. Use a short local case to compare the actual input → motion
→ contact → consequence that changed, rather than rerunning an entire opening to reach it.

[`../src/testing/motionScenarios.js`](../src/testing/motionScenarios.js) already exposes individual
M1/M2/M3/M8 runs. Its [`motionTelemetry.js`](../src/testing/motionTelemetry.js) reports applied
controls, body trajectories and phases; handling readouts include onset/settle time, stopping
distance, overshoot, gates missed, heading/velocity lag, and collision recovery. Existing
[`verb-bench modules`](../scripts/lib/bench/scenarios/README.md) use production physics and report
seconds, screen depths, hull lengths, and fractions of cruise/hull. Select the affected scenario
through the existing runner's `scenarioIds` seam; the whole fun-bench matrix is not a tuning loop.
Treat those values as observations and design bounds, not a numerical certificate of fun.

The observatory samplers in `src/observability/sessionSamplers.js` are pure reads:
no RNG, no bus events, no wall time. It can record applied input,
state samples, tick/time-stamped events, asset exposure, and frame samples; it does not automatically
observe every live route. Use relevant causal events alongside the changed-owner readout and name
missing hook/coverage gaps. A motion sample is not evidence that a player understood a cue.

The debug-only [`live-route bridge`](../src/testing/lab/liveRouteBridge.js) already provides paused
fixed-tick stepping, raw flight-key events, snapshots, checkpoints, and one render update. Its V1
setup supports player-only flight and explicitly rejects non-player entities, attachments, and
relations. Detached Chromium parity also supports a limited focused flight bundle. Neither is a
complete starter-region/public-UI executor. If a concrete development row needs a missing phase
setup or readout, extend that existing owner narrowly in the same row. State fixture setup and
observation limits explicitly, execute consequences through production systems, and keep ordinary
route reachability as its own claim. Do not build another simulator or generic agent platform.

CLI exit classes are stable:

| Exit | Meaning |
|---:|---|
| `0` | pass |
| `1` | product/assertion failure |
| `2` | blocked |
| `3` | infrastructure failure |
| `4` | invalid or incomplete configuration/claim |
| `5` | nondeterminism/parity failure |

Flags that inject observer or save/load behavior into a direct `run` use an internal
non-certifying path and cannot return a promoting green result. Prefer authored scenario input and
the fixed public parent executors.

### Scenario-authoring checklist

- Copy the closest existing scenario; do not invent field names from prose.
- Use a fixed seed, fixed tick count, tick-indexed input tape, stable aliases, and quantitative
  assertions.
- Exercise real production system modules through the admitted focused bundle.
- Name the smallest system/fixture surface that can prove the behavior.
- Add at least one assertion that can actually fail; zero-consumption and deferred equivalence fail
  closed.
- Use simulation time and seeded RNG. Do not add wall-clock gameplay conditions.
- Validate the document before diagnosing runtime behavior.
- Add or update a focused `node --test` contract when introducing a new scenario capability,
  metric, entity profile, or oracle.

## Evidence classes

Evidence class is derived from what executed, not trusted from the scenario label. The lab may
demote an authored claim when the runtime used a focused or otherwise weaker path.

| Class | Supports | Does not support |
|---|---|---|
| `kernel` | a small pure owner invariant | integrated gameplay or route behavior |
| `focused-fixture` | named production systems under a deterministic focused scenario | full production-manifest behavior |
| `production-fixture` | the Node-safe production manifest under the declared profile | rendering, UI, or ordinary player reachability |
| `browser-parity` | equivalent compiled scenario behavior between Node and a supported Chromium host | rendered presentation or the normal game route |
| `public-input` | public input grammar over an admitted focused system set | whole-game or visual acceptance |
| `public-route` | ordinary live route with the required visible semantics | release/performance claims not captured by that cell |

`browser-parity` is not `public-route` when the host runs with rendering detached. Likewise,
`focused-fixture` cannot claim `production-fixture` merely because its systems are real production
modules. Consult the live runner and `KNOWN_GAPS.md` for the profiles the CLI currently supports.

Seeded soak/fuzz is an execution method, not automatically a stronger evidence class. It retains the
class of the systems and host that actually ran while adding longer or broader input coverage. Do
not claim a new `soak` class until the evidence implementation can derive and enforce it.

When a parent executor returns child-arm detail marked `internal-test`, judge the parent
`repeat`/`compare` result and its bound digests, not an isolated child narration.

## Authoritative runtime manifest

[`../src/runtime/authoritativeSystemManifest.js`](../src/runtime/authoritativeSystemManifest.js) is
the source of truth for production system IDs, initialization order, update order, slot markers,
and Node-safety. Browser registry and authoritative runtime creation resolve from that manifest.

Focused bundles are resolved from
[`../src/testing/lab/systemBundles.js`](../src/testing/lab/systemBundles.js). Do not describe a
focused result as full-game proof. See
[`../src/testing/lab/KNOWN_GAPS.md`](../src/testing/lab/KNOWN_GAPS.md) for the currently available
profiles, limitations, and reproduction commands.

## Expensive acceptance and the validation broker

Use the broker only when the task or candidate-bound acceptance route calls for it. Ordinary
owner checks and route verifications do not need a broker. Broker-managed routes are declared under
[`../scripts/validation-manifests/`](../scripts/validation-manifests/). Use a package command when
one exists. Otherwise invoke the named manifest directly:

```powershell
node scripts/validation-broker-cli.mjs --manifest <manifest-id>
```

The broker:

- runs manifest-declared fast gates before issuing/consuming acceptance authority;
- executes `requiresScenario` as a fresh fast gate and includes its path in the scenario digest;
- binds the claim to candidate, scenario, harness, runtime, and manifest digests;
- persists a one-use claim and disk ledger;
- enforces `maxLaunchesPerCandidate` for that broker-managed claim (not a reviewer or progress quota);
- records failure fingerprints and refuses unchanged repeats;
- owns process timeout/cleanup and launch accounting.

`blocked_repeat`, `cached_unchanged`, exhausted launch quota, stale claim, and failed fast gate mean
**no acceptance launch**. Do not bypass them by calling the probe directly, renaming the cell,
editing unrelated files to perturb a digest, or deleting broker artifacts.

`--diagnostic` is non-promoting. Use it when a diagnostic can materially reduce uncertainty; it does
not turn a direct probe into a broker acceptance claim. Do not repeat an unchanged failure.

If a launch fails, reduce it to a focused test before spending another one.

## Adding or changing validation infrastructure

| Change | Start here | Minimum focused proof |
|---|---|---|
| Scenario/schema/compiler | `src/contracts/simScenarioSchema.js`, `src/testing/scenarios/` | the affected lab tests (`test/lab-runner.test.mjs`, `test/contracts-contracts.review.test.mjs`) |
| Runtime/oracle/checkpoint | `src/testing/lab/` | nearest lab test plus false-positive regression suites |
| System identity/order/profile | `src/runtime/authoritativeSystemManifest.js` | `test/authoritative-manifest.test.mjs` and registry/sim owner tests |
| Broker/claim/fingerprint/process control | `scripts/lib/validation*.mjs` | broker/process-control tests and affected manifest tests |
| New expensive route | `scripts/validation-manifests/` plus a public package command | manifest fast gates, broker claim enforcement, cleanup proof |

Do not create a second simulator, alternate system list, private acceptance launcher, or evidence
class in feature code. Extend the owning schema/runtime/broker surface and document the limitation
until its proof path is real.
