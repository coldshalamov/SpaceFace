# Architecture guard

The one ratchet tool for the repository: `scripts/engine/check-arch.mjs`. Its baseline lives in
`scripts/engine/ratchets.json`. It keeps the simulation deterministic and the page/sim boundary
honest before a player meets a broken frame or a drifting replay.

## Generated inputs

Run `node scripts/fresh.mjs --write` (or `npm run generate`) after changing inputs to a
generated file. The ordered table in `scripts/fresh.mjs` declares every generated file the
game or its build reads with its inputs, and `scripts/fresh-manifest.json` records the
input/output hashes from the last successful write. The default check (`node scripts/fresh.mjs`)
compares hashes only — about two seconds, no generator runs. For one group, pass
`--only=save-schema` to the check or use `npm run generate -- --only=save-schema`. `--head`
checks committed content instead of the working tree; `--head --write` rebuilds stale rows
from a clean export of HEAD and copies only the rebuilt outputs back. The bark catalog,
pickup geometry and baked flight programs are authored elsewhere; the check verifies their
hashes and headers and leaves their contents alone. The flight-program bake needs a browser
(`world-stills programs --bake`) and reports BROWSER instead of failing.

Both bundle modes refresh cheap stale rows (ten seconds or under) before bundling; slower
stale rows print a one-line warning naming their rebuild command. The landing gate checks
the table in the committed export, then runs the architecture and source reachability guards
against the same revision. A stale product fails the gate and names the command to repair it.

Builders catch those refusals before reporting done with `node scripts/fleet/precheck.mjs
--commit=<sha>`: it runs the architecture ratchet (`--export-commit`) and the generated-products
check (`fresh.mjs --check` in the committed export) against that commit's Git blobs, never
the shared working tree, prints each failure with its fix command, and exits non-zero. The gate itself judges a candidate by
that candidate's own exported `gate.mjs` — its stage list, validator and stage limits — so a
working-tree `gate.mjs` mid-edit can never change what a commit must pass; the working-tree
file is only the launcher.

## 1. What the player meets

Nothing on screen directly. The guard keeps the shipped game stable: the simulation never imports
Three.js or touches the DOM, never reads a raw clock, stays below the giant-file ceiling, keeps page
modules from importing registered simulation systems, shrinks raw run-kind comparisons, and
`src/core` stays free of import cycles. A change that breaks one of these rules fails before it
reaches the player.

## 2. How it works

`node scripts/engine/check-arch.mjs` (wired as `npm run check:arch`) reads every tracked `src`
file from `git ls-files src` once and compares the current scan with `ratchets.json`. Every
ratchet may only stay the same or shrink.

The legacy sets are `threeDomAllowlist` (sim files allowed to reference the global DOM or
`three`) and `coreCycles` (allowed `src/core` import cycles). Raw clocks are ratcheted in `rows`
(the former `rawClockPerFile` legacy ratchet folded into `rawClockReads`).

The three/DOM scan parses each sim file with `@babel/parser` and tracks lexical scopes. It counts
only unbound global `window`, `document` and `navigator` references (a function parameter, local
variable, `for` binding, property name or object key named `window` does not count) plus `three`
module imports, `export ... from 'three'`, dynamic `import('three')` and `require('three')`.
Comments and string literals are ignored; a parse failure falls back to the stripped lexical scan.
`threeDomAllowlist` holds only the remaining files with real global references for STRUCT to
relocate; it shrank from 49 entries to 24 in FND-SIM-27.

`rows` holds the newer row ratchets, keyed by row id:

- **`absent`** rows have `entries`, each a path or `path:symbol`. The row fails when the path is
  still in the checked tree, or when the file still contains the symbol text. Registry deletes use
  these rows; a job lists its row ids in its `ratchets` field.
- **`count`** rows have `kind: "count"`, an optional `allow` list of file names, and `counts`
  (file -> count). Growth in an existing file, or a count in a file with no entry, fails. A lower
  count in a file passes and prints the `--tighten` command. The integrator runs
  `node scripts/engine/check-arch.mjs --tighten` once per batch to lower those baselines; it
  refuses to write while any violation is present.

`largeFiles`, `presentationBoundary` and `rawRunKindCompare` are count rows:

- **`largeFiles`** holds one ceiling per source file over 3,500 lines (`path -> line count`).
  Growth over the ceiling, a new file over 3,500 lines, or a file crossing the threshold fails;
  a lowered line count (or a file falling below 3,500) prints the `--tighten` command.
- **`presentationBoundary`** counts imports per page file (under `src/ui/`, `src/render/` or
  `src/audio/`) into a module `src/sim/schedule.js` registers as a non-glass system. Glass owners
  are the registered HUD, voice, platform and render systems; static imports, re-exports and
  literal dynamic imports all count. A failure prints each edge and the registered system id.
- **`rawRunKindCompare`** counts raw comparisons of `kind` against `'survival'` and `ruleset`
  against `SWARM_RULESET` (equality or inequality, either operand order) outside the predicate
  owner `src/core/runKind.js`. A failure prints the line and the matched comparison.

The landing gate and `fh2-status.mjs` read the same [delivery rows](../../plans/first-hour/fh2-jobs.json).
A `[FND:id]` or `[fh2:id]` subject claims a row. Older packet tags are recognized through
`tagAliases`. The newest claim or revert decides, then the gate checks each `deletes` path
or literal `path:symbol` and each named ratchet. A claim with surviving code stays open.
Where `supersededBy` is set, the successor owns the remaining work.

`scripts/engine/behaviour-lock.mjs` checks three replay promises alongside the recorded digests.

- Adventure compares canonical snapshots immediately before and after each save, including
  47-A in `scripts/sf-sim-cli.mjs`, rollback copies and individual autosave slices. The
  comparison hashes the sim snapshot together with the world ledgers (records, resource
  bodies, resident sectors), NPC jobs, the RNG continuation and live attachment rows, so a
  save that writes any of them is caught. A write
  reports the replay, simulation tick and first changed path. A capture `todo` applies only
  to its named subtree at its specified tick. Other writes in that same save still fail.
  Swarm has no campaign capture.
- `swarm-restart` compares the first 300 ticks of the cold start with the first 300 ticks
  after Again. Each leg starts its own event digest after launch. The whole replay still
  checks the death and restart sequence. A manifest `todo` names the job responsible for
  a known mismatch. The deletes stage rejects that job while the marker survives.
- At each `swarm-r1` checkpoint, three or more nearby hostiles within 900 units require
  a pace target of 0.88. Otherwise the target is 1. Replays pin the crowd pace target;
  the pace-assist unit tests pin its application. The replay reads `paceAssistTarget`
  without setting a time effect, and must reach a crowded checkpoint.

The first count row is `testsReadingSource`. It counts calls in `test/**/*.{mjs,js,cjs}` that read
`src/`, `styles/`, `*.md` or `package.json` as text (for example `readFileSync('src/...')`), per
file. It resolves constant paths and local readFile wrapper helpers through the parser, and falls
back to a direct call scan if the parser is unavailable. Names in its `allow` list are exempt:
`scripts/check-plain-words.mjs` over the generated en-US catalogue, future guards that use the real
source-graph or generator API (`test/source-entry-roots.test.mjs`, `test/generated-inputs.test.mjs`),
the gate's `CONTRACTS` files in `scripts/fleet/gate.mjs`, and the owner-ruling contracts
(`test/no-new-off-switches.test.mjs`, `test/tab-lock.test.mjs`, `test/f-line-toggle.test.mjs`,
`test/f-aim-over-hud.test.mjs`, and the `test/pace-assist*.test.mjs` tests). GATE-17 and test
triage never delete an allowed file.

The UI frame host is `src/ui/uiFrameClock.js`. Its callbacks receive the browser frame timestamp and
one shared `uiDt` in seconds (0 on the first frame, clamped to 0.1 s), and `uiFrameNow()` returns the
last host timestamp. Recurring foreground UI and presentation animators ride that clock — the title
signal remix, the loading terminal artwork, the Swarm teaching veil watch and the asteroid interior
preview lab — and drop their pending callback when their screen loses ownership. One-shot
after-layout and focus requests stay as `requestUiFrame` calls.

The clock and pump rows folded the former one-world-clock scan and one-frame-loop allow-list into
the same shrink-only per-file ratchet:

- `rawClockReads` counts raw `performance.now`, `Date.now`, `Math.random` and `new Date` in `src`
  outside `src/testing`, `src/core/wallNow.js`, `src/render/gpuTimers.js` and the frame host
  `src/core/presentationRunner.js`. It replaces the legacy `rawClockPerFile` sim ratchet.
- `rawFramePumps` counts `requestAnimationFrame` and `setInterval` calls across `src` outside the
  two parts of the browser frame host, `uiFrameClock.js` and `presentationRunner.js`.
  Cold boot starts one pending callback. Title input runs before the shell. The runner claims
  that same callback when ready, samples controls, pumps the shell with the browser timestamp,
  then presents the world and HUD only when uncovered and due. Loading and cancellation keep
  running on skipped frames. The load service retains its independent task wake.
- `presentationSimTimeReads`, `renderTimeScaleReads` and `renderRawFrameDtReads` count those clock
  reads in `src/render` per line; a `one-clock: <reason>` comment on the line or the line above
  exempts the read. They keep the world-clock rules the deleted script enforced.
- `privateDt` counts private `(now - last) / 1000` derivatives in the page folders (`src/render`,
  `src/ui`, `src/audio`, `src/runtime`, `src/features`, `src/presentation`, `src/core`).
- `pacingScaleReads` counts reads of `easedPacingScale`, `isTimedPacing` and `samplePacingRamp`
  outside their defining file `src/core/timeEffects.js`.
- `runnerAlphaReads` counts `.interpolationAlpha(...)` calls (the runner's positional alpha);
  `accumulatorReads` counts reads of `state.accumulator` (writes are ignored).
- `getGamepads` counts lines that poll or feature-test a `.getGamepads` member outside
  `src/core/inputCapture.js`.
- `globalKeyListeners` counts `keydown`/`keyup` `addEventListener` registrations on
  `window`/`document` (and their `win`/`doc` aliases) outside `src/core/inputCapture.js`.

The former `npm run check:one-clock` script, its inventory/overlay loader and their focused tests
are deleted; the row baselines in `ratchets.json` are the only clock ratchet. Later TIME jobs lower
the rows they own instead of editing `ratchets.json` by hand; the lead re-tightens once per batch.

Both depths of `scripts/fleet/gate.mjs` run these contracts on a committed export. The stage
table sets the time limit for each check and determines which passes a receipt must contain.
Release requires every landing check on that same commit, even when the verified build is
reusable. The cache key covers the Git objects in `BUNDLE_INPUTS` from
`scripts/release-candidate.mjs` and the build toolchain. A cache hit still checks the bytes
before and after the hardware player smoke. Only local passes advance the green ledger.

`--record` rewrites the baseline from the current tree (including the count rows); use it only to
establish or re-establish a baseline, never to hide growth.

## 3. Rules and numbers in force

- Sim folders: `src/core/`, `src/systems/`, `src/sim/`, `src/ai/`, `src/combat/`.
- `threeDomAllowlist`: 24 files with real global DOM references (FND-SIM-27 removed the page
  globals from `stationBroadcast.js`, `sectorSim.js` and `flightV3.js`).
- `largeFiles`: 49 source files over the 3,500-line giant threshold; each file's line ceiling is
  its entry in the `largeFiles` count row.
- `presentationBoundary`: 111 page files and 181 imports into registered non-glass systems at the
  current baseline.
- `rawRunKindCompare`: 291 files and 480 raw run-kind comparisons at the current baseline.
- `testsReadingSource`: 944 files and 1,761 source-reading calls at the current baseline; the
  source-file allow list is the `allow` array in `scripts/engine/ratchets.json`.
- Clock and pump rows: `rawClockReads`, `rawFramePumps`, `presentationSimTimeReads`,
  `renderTimeScaleReads`, `renderRawFrameDtReads`, `privateDt`, `pacingScaleReads`,
  `runnerAlphaReads`, `accumulatorReads`, `getGamepads`, `globalKeyListeners`; per-file baselines
  are in `scripts/engine/ratchets.json` and may only shrink.
- `--tighten` only lowers count rows; it fails without writing when any row or legacy ratchet has
  a violation.

## 4. Decided, not yet built

- Every domain adds its own rows in its first job.

## 5. Traps

- A count row's measurer lives in `COUNT_ROW_MEASURERS` in `scripts/engine/check-arch.mjs`; a new
  row id needs a measurer or check-arch throws and fails closed.
- `presentationBoundary` resolves imported specifiers against `SYSTEM_DECLARATIONS` in
  `src/sim/schedule.js`; glass owners are the systems whose declared clock is `glass`. A registered
  module is never both glass and non-glass today, and if it ever is, it counts as non-glass.
- `--record` still rewrites the legacy sets from the current tree, so it can loosen them; use
  `--tighten` for ordinary batch maintenance.
- A test-file source read inside a loop over an object map of path strings can still be missed by
  the path evaluator; keep direct `readFileSync`/`readFile` calls visible in tests that must be
  counted.
- `testsReadingSource` reads test files from committed blobs at `HEAD` (`git grep` then `git cat-file --batch`), never from the working tree, so an uncommitted test edit cannot move the count.
- The parsed `testsReadingSource` scan takes several seconds on the full test tree; it runs only on
  test files that contain a `readFileSync` or `readFile` call.
- The three/DOM scan is scope-aware: a local identifier named `window` is not a DOM reference,
  while `typeof window`, `window.foo`, `document.body` and `navigator.*` are when unbound.

## System bindings

Declare each owner once in `src/sim/schedule.js`. The id identifies its schedule row.
Set `registryName` when the initialized object's name differs and list any other names in
`aliases`. For example, `aiSlot` initializes `tacticalAI` and also answers to `ai`.
An init-only owner has a null update and still participates in subscription order.

Run `node scripts/generate-system-bindings.mjs` after changing a binding. Generation and
both live registries check init order and reject duplicate names and invalid alias targets.
The worker resolves each definition once, then looks up its initialized instance by name.

The worker and synchronous Node hosts share `src/runtime/workerSystemFactoryTable.js`.
The schedule marks `plants` as deferred. At world creation the lane awaits the group
for the init message's `door` before creating any systems. Missing imports reject init.
Swarm uses `swarm`. Adventure, campaign and lab use `flight`. The current title sends
no door and needs both groups. Synchronous fixtures use the same two groups through
`src/runtime/nodeSystemFactoryTable.js`.

Add standalone children to `scripts/lib/plantOrder.mjs` in subscription order and regenerate
the bindings. Untagged children belong to flight. Use both names in `modes` for both doors.
`setupDoors` can require initialization in another door without widening its event or tick
scope. Generated ranks preserve order and deduplicate shared children in the union.
Keep helpers used by traffic and radio outside the lazy child modules.

## 6. Where to change X

- Row kinds, measurers and CLI flags: `scripts/engine/check-arch.mjs`.
- Baseline counts and the `testsReadingSource` allow list: `scripts/engine/ratchets.json`.
- In-memory fixtures for the guard: `test/check-arch.test.mjs`.
- Gate contract test names: `CONTRACTS` in `scripts/fleet/gate.mjs` (copy new names into the
  `testsReadingSource` allow list).
