# SpaceFace performance checks

[Current assignment](GOAL.md) · [CPU reference](CPU.md) · [Renderer reference](WORK.md). Use PowerShell from the isolated checkout. Run only the check that decides the next edit.

## Optional speed experiments only

Foundation changes use the structural and behavior checks in [GOAL](GOAL.md). No timing threshold, AB/BA run or quiet machine is required to accept a refactor. Inconclusive timings never require reverting one.

### Adventure drawing

Keep the old experiment and the shared checkout intact. Start a dedicated `foundation/` branch at the published game plus the updated tools. Pin the actual SHA once. Never repin after an edit.

```powershell
$base = git rev-parse HEAD
$port = 'scripts/engine/render-port'
node "$port/queue.mjs" --start --ref=$base
```

Startup prints the active foundation assignment and the pinned SHA. It never reserves memory or boots a game. Use the A4 and R6 checks for presentation bindings and GPU timing attribution alongside the test for the actual edit. On exit 75 let the machine recover and use focused GitHub checks. The other cards are references.

**Before one production edit** use the frozen frame. Start at 720p. If a recent comparable timing already exists, use it. The GPU command takes its resolution from the environment. Run it only if it distinguishes a costly pass from CPU work or a driver wait.

```powershell
$scene = 'adv-helios-traffic-t800'
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs time --only=$scene --resolution=720 --frames=60
$previous = $env:WS_RESOLUTION
try {
  $env:WS_RESOLUTION = '720'
  node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu $scene
} finally { $env:WS_RESOLUTION = $previous }
```

Use `.devshots/world-stills/time-bench.json` and `gpu-bench.json`. Keep the needed baseline values before rerunning because outputs are reused. Check hardware, settled scene, dimensions, actor count, draw calls, program changes and matrix updates. Compare the identical pass or CPU stage after the edit. Disjoint or absent timestamps are unknown. Time inside a draw call may include waiting. Do not add independent p95 values.

- High GPU time in one pass → identify redundant work inside it. Preserve output resolution, sampling, depth and order.
- Expensive CPU draw with GPU headroom → profile the hot submission stack, then remove repeated work or batch a compatible opaque group. Keep transforms, material variation, transparent order and object identity.
- Cheap frozen drawing but slow flight → sample a live frame ledger. Inspect preparation, HUD and picture age before chasing shaders. Never base a fix on a different scene's cost.
- Timing unavailable → use a matched 720/1080 diagnostic and a CPU profile. Give the result its actual scope. If attribution remains ambiguous, make one reversible experiment tied to a measured stack.

**After a promising cheap comparison** judge the matched visual at play size and use the moving route below. A is the pinned commit and B is the isolated working tree. The command compares both openings on the same machine and locks itself. No concurrent builders changing B or running games. Only run the second pair if the first shows a possible win. Never substitute a historical number for A.

```powershell
npm run flight -- $base --order=AB
# Only for a credible candidate, with the same source, settings and device
npm run flight -- $base --order=BA
```

Compare Adventure p95 and p99 submission gaps, stalls, pace, input and visible work in each order. Use the printed run directories with `costs.mjs` for stage details. An improvement smaller than the spread between like arms is inconclusive. Require the same direction in both orders and no material Swarm regression. Reject wins caused by different settings, missing objects, synthetic pacing or less simulation. Do not keep repeating until a noisy run looks good.

## Small checks

```powershell
node "$port/check.mjs" A1 A4 -- src/core/renderTable.js src/render/presentationWorld.js
node "$port/check.mjs" A1 --wide -- src/core/renderTable.js test/render-table-history.test.mjs
node "$port/check.mjs" -- src/core/renderTable.js test/render-table-history.test.mjs
node "$port/check.mjs" A1 --since=$green
```

- Use the first form for a group of edits, the second before integrating a changed boundary, the third for just the failed file. Substitute **all** your changed modules and new or edited tests after `--`. With no paths the runner tests committed HEAD. `--base=$sha` selects a different snapshot. Own-tree redirects tracked module imports. Raw file reads, assets and newly added files still see disk. Use an isolated checkout or CI when those differ.
- A0–A6, C0 and R0–R9 select one nearby test file each. `--wide` adds related cases, with a 12-file local limit. Include a test for the actual change. R10/R11 need integration evidence. A green smoke cannot certify a port or a worker pool.
- Start at 2–4 related edits. Grow the batch after two green runs. Save `$green = git rev-parse HEAD` after a passing commit. For an uncommitted failure keep the direct test and halve the owned module list with its dependencies. Leave other builders' files untouched. Test the smallest suspect edit, fix it and rerun the original group.
- For a **committed** red group, `--since=$green` with no working paths rechecks the first failing file alone at both ends, then probes up to four midpoints. It prints adjacent passing and failing snapshots and stays red. It assumes a repeatable regression within 16 linear commits modifying existing JS modules. Changed test, fixture, merge, timeout or conflicting result means no attribution. Check the named case directly. Never reset the checkout.

## GitHub loop

Use a separate candidate branch matching `foundation/**`. The lead pushes checked, owned changes only. Keep other builders' unpublished history out. Assign one independent reviewer to the actual gameplay or rendering risk. Preserve the existing five-launch Continue procedure for changes to that route.

```powershell
$sha = git rev-parse HEAD
$candidateBranch = git branch --show-current
node "$port/ci.mjs" --ref=$sha --branch=$candidateBranch --focus
node "$port/ci.mjs" --ref=757a11e0de --branch=master
```

Use the branch and SHA that ran the reference jobs. For the historical baseline use `--ref=757a11e0de --branch=master`. The focused result covers boot, gameplay parity and architecture only. Full status without `--focus` still reports all jobs. Missing, skipped, cancelled and queued jobs are incomplete. Treat the broader results as follows.

1. The starting commit `757a11e0de` already failed check, all-tests and endurance. A matching workflow name does not identify the same defect. Compare the failing test and reason, using the `failures-all` artifact for the full suite. Examine changes in touched systems first.
2. If unclear, rerun just the named case on both revisions under equal conditions. A repeatable identical unrelated failure belongs to the existing backlog. Do not fix the entire backlog in a drawing change.
3. A new failure, a changed symptom in the affected area or an incomplete critical check holds that patch out of integration. Isolate the first regression. Work on an independent hypothesis while GitHub runs. Do not call the entire suite green from a focused result.

```powershell
gh run view $run --json jobs --jq '.jobs[] | select(.conclusion=="failure") | [.databaseId,.name] | @tsv'
gh run view $run --job $job --log-failed | Select-String 'FAIL|diverging tick|not ok|Error:' | Select-Object -First 4
```

## Independent review

Review the structural outcome and direct tests before integration. For speed-only work include matched timings. Use the lead and a second engineer, or the authorized Sonnet reviewer. A separate paid process is optional. Review directly if the CLI is unavailable. Resolve concrete defects before expanding the approach. No new paid sessions without authorization. Never shrink the implementation or delete tests for a review tool.

```powershell
$range = @("--base=$base","--ref=$sha","--branch=$candidateBranch")
node "$port/review.mjs" @range
# Only with authorization for a paid review of this pushed revision
node "$port/review.mjs" @range --run --final
```

The first call is a free preview. Ordinary `--run` triggers at five commits, 30 KB or a sensitive boundary. `--final` requests an early review. The 48,000-byte size applies to a single prompt. A larger diff is paged. One invocation makes at most one paid call. Accepted partial pages resume on the same SHA. A new patch requires fresh review of changed work. If context spans pages, review the whole change directly. The optional `--ready` readout checks the automated Sonnet marker and focused CI only. It cannot establish a speedup, clear a new failure or authorize a push.

| Automatic check | What the reviewer checks |
|---|---|
| Gameplay parity | Independent Swarm and Adventure machines compare the candidate with the fixed entry build using the same scripts and seeds. Inspect the first differing tick, event, count or reload. A failed reference means the comparison is unavailable. |
| Boot | Actual keyboard and pointer launch into Swarm and Adventure plus a saved Adventure through Continue on software Chromium. Triage launch, shader and missing asset failures separately. |
| Architecture and check | Dependency boundaries, controls, simulation, scenarios and browser checks. |
| All-tests and endurance | Sharded tests, longer campaigns, residency and visuals. For many failures use the combined `failures-all` artifact. Compare exact cases with the starting commit. |

Gameplay parity runs on master, main and foundation pushes. The workflow holds master at `4f4c27974e` before CPU changes and the isolated repair line at `95e53603e3`. It records only the reference in temporary storage. The candidate must match. Never refresh expected results from the candidate to get green. The two QA branches run parity alone. They cannot earn a complete push verdict.

Swarm checks tether latch, release, whip impact, kills, restart sequencing and a boss encounter over 2,300 ticks. Adventure checks 900 ticks of sector traffic including combat, saving at tick 450, repeated reload and cargo retention. The existing LIFE-W10 exception can leave a difference between uninterrupted and reloaded play. Inspect its TODO. A passing comparison establishes repeatability against the reference only for these cases.



## Follow the measured delay

```powershell
node "$port/costs.mjs" $capture
node "$port/costs.mjs" $beforeCapture $afterCapture
node scripts/test-kit/own-tree.mjs --base=$base -- node --expose-gc scripts/engine/main-lane-bench.mjs --scene=swarm6 --warm=30 --steps=60 --brief
npm run fight -- --scene=swarm12 --profile
npm run fight -- --scene=adventure --source-baseline=$base
```

Supply a `.devshots/play-route/<label>` directory or its `report.json` for each capture. The reader prints CPU, worker, waits and picture age side by side. Check commit, scene, camera, quality, load, capture duration and hardware before comparing. Choose one suggested probe and run it under game-lock. Match warm-up and steps. The handoff is in-process. Fight compares worker logic, hashes and counts. Neither includes the live main thread and GPU together.

For fresh evidence use a single shared run when the result could change the decision. Pick an unused label and the actual target (`--electron` or `--chromium-hardware`). Start with the cadence run. Use the latency witness for A6 and scheduling changes. A dozen samples can flag broken controls. Use the supported longer sample for a latency decision. Keep profiling separate from final timings.

```powershell
$label = 'cpu-' + (git rev-parse --short HEAD)
node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --electron --flight-cadence=20 --frame-ledger --label=$label
$capture = ".devshots/play-route/$label"
node "$port/costs.mjs" $capture
node scripts/fleet/game-lock.mjs run -- node scripts/measure-input-latency.mjs --electron --rate=60 --samples=12 --label="$label-input"
```

## Find the next drawing family

```powershell
node --max-old-space-size=1024 "$port/queue.mjs" --ref=$base --lane=effects --page=1
node "$port/queue.mjs" --ref=$base --file=src/render/vfx/gpuParticlePool.js
```

The queue reads committed JavaScript under `src`. It groups probable native device calls, WebGL render targets, custom shader constructors and compile hooks. It can miss aliases, multiline calls, wrappers and dynamic dispatch. It can include comments, unused paths or tooling. Use live binding coverage as well. A smaller queue alone earns no credit.

## Four-arm calibration

```powershell
node scripts/fleet/game-lock.mjs run -- node --max-old-space-size=768 scripts/engine/render-port/hull.mjs
```

Run once per engine, adapter or shader-loading change. Reuse unchanged results. The harness serves files inside Playwright routing, loads the release starter GLB, Meshopt and compressed images, and opens one small page at a time. No game boot, game profile, network server, model calls or new package downloads. It uses installed Chrome on the Windows development host, otherwise Playwright Chromium. `SF_PORT_CHANNEL` may select another installed Playwright channel. Treat a missing browser as missing infrastructure.

| Arm | Device | Question |
|---|---|---|
| `shipped` | Patched r184 WebGL2 | Can the actual release asset be drawn through the current engine in this fixture? |
| `stock` | Stock r186 WebGL2 | What changed with version, loaders or local patches? |
| `nodes-gl` | r186 WebGPURenderer forced to WebGL2 | What changed with the renderer and material model? |
| `nodes-gpu` | r186 WebGPURenderer on verified WebGPU | What changed with the graphics API? |

The default run checks all four. Pass just two arm names after `hull.mjs` for targeted iteration. It checks backend, revision, draw input counts, nonempty output and pixel differences. Missing GPU or a silent fallback fails that arm. Save the printed scratch directory if inspecting an error. This fixture uses fixed lights, unmodified glTF materials and the loaded geometry groups. It does not exercise SpaceFace's live finishes, LOD selection, effects, post stack, input, recovery or frame pacing. Never use its wall time as an FPS claim.

### Reuse the first measurement

The starter fixture ran twice on Chrome, Intel Xe-LPG, 384×288 at DPR 1, GLB SHA256 prefix `63931a9225afc36d`. All arms loaded eight mapped meshes and 14,529 triangles. Each arm produced its own byte-identical PNG on both runs. Across arms, shipped → stock changed zero pixels beyond tolerance, stock → nodes-gl changed 12, nodes-gl → nodes-gpu changed 15 and shipped → nodes-gpu changed 13 of 110,592. The worst endpoint tile changed two pixels out of 256. A second machine should calibrate its own reference. These numbers establish repeatability for this fixture only.

## Input and image parity

- Use identical model hashes, resolution, preset, DPR, sample count, camera transforms, near/far, color transfer, AA mode, exposure, dynamic scale, simulation seed, tick, interpolation, effect seed and clock. No background throttling. Keep the original asset/fallback mix. Reject an incomplete frame. Draw calls and program counts may legitimately fall when batching.
- At each sampled tick compare simulation and population digests, live entity IDs and generations, ordered emitted combat and input events. Compare actual presentation after staging. Match world-space poses, camera and projected pointer/target anchors. CPU input and simulation output must match exactly. Allow at most half a physical pixel of camera-projection roundoff. First visible response remains on the same submitted frame. A missing or extra effect fails regardless of frame average.
- `node scripts/engine/render-port/pixels.mjs before.png after.png` compares same-size frames. Add `--roi=x,y,w,h` in physical pixels for HUD text, pointer, tether, muzzle or emissive edges. Exit 0 matches, 1 differs, 2 is invalid or has insufficient contrast. Review the first bad tile. Do not resize, recolor, mask or raise thresholds to turn it green.
- The initial image rule ignores changes up to 4/255 per visible color or alpha channel. It allows ≤0.1% changed pixels overall and ≤1% in each roughly 16×16 tile. This is a screening threshold. A lost sight line, shifted reticle, bad shadow or temporal shimmer still fails. Review one actual moving example per changed family, then the real route. If repeated reference images already disagree, freeze the cause before interpreting a candidate.
- If motion diverges, bisect the sequence by tick. Compare simulation, prepared objects, camera, raw color/depth, effects and final composite in that order. Fix the earliest difference and replay only the failing window.

## Real scenes and real timing

The commands below already exist. They measure whichever renderer the host actually loads. Extend that host in R1/R2 before claiming any candidate comparison. Do not overwrite `design/program/engine/stills` or another builder's reference. `show` uses `.devshots/world-stills`. Copy selected files to a fresh ignored directory before changing arms. The existing show command omits the full state digest from its output. Use R1 for the actual decision.

```powershell
$ids = 'foundry-r12-t300,adv-helios-traffic-t800'
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs show --only=$ids --jobs=1
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs time --only=$ids --resolution=720 --frames=60
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu foundry-r12-t300
npm run flight -- $base
```

Each line answers a different question. Never run the block for every edit. `time` reports CPU work over frozen frames. Start with 60 measured frames after the existing warm-up. Use 240 for a promotion decision. `gpu` uses WebGL queries today. Use delayed GPU timestamps on the candidate, with identical timing scope. A hidden-pass or reduced-resolution run is diagnostic only. `flight` locks itself and compares the two opening routes against local runtime files. Run it on the isolated integrated checkout. Verify the baseline overlay includes the right vendor, module map and candidate bytes. Check the effective device on each arm. A stale vendor overlay invalidates the comparison. Existing stills do not prove HUD, input, worker cadence or cold loading.

Batch independent checks on a pushed, owned ref that contains the workflow. Replace the ref with the candidate branch. Never use source-only for a test reading art, Basis, audio or the packaged release.

```powershell
$files = node "$port/check.mjs" A1 A2 A3 --wide --files
if ($LASTEXITCODE -eq 0 -and $files) { gh workflow run all-tests.yml --ref $candidateBranch -f "tests=$files" }
gh workflow run fight.yml --ref $candidateBranch -f "before=$base"
gh workflow run all-tests.yml --ref $candidateBranch -f probe=residency
gh workflow run all-tests.yml --ref $candidateBranch -f probe=controls
gh workflow run boot.yml --ref $candidateBranch -f doors=continue -f attempts=5
```

Set `$candidateBranch` to your pushed branch. Fight requires an ancestor SHA on that branch and runs Swarm and Adventure in parallel. Use only the applicable line when an automatic push job is not already covering it. Existing controls and residency probes use the shipped selection unless explicitly wired to a development build. The runner can check numerical equivalence, software rendering and recovery. Only target hardware determines real GPU speed. On local exit 75 give the slot back and advance another card.

## Backend cutover rule (only if testing a new backend)

This is the initial engineering rule for the sprint. It does not predict the outcome. Keep the existing project quality and performance budgets. At 60 Hz there are 16.67 ms per frame. Track the CPU, worker and GPU independently. They overlap. The existing targets include main preparation ≤1.5 ms, submission ≤5 ms, HUD ≤1.5 ms, simulation p99 ≤12 ms and GPU ≤12 ms. Native 1080 needs its existing ≤11 ms GPU budget. Never add independent percentiles together.

1. For a cheap test use one matched pair. For a real winner use paired A/B and B/A order on the same machine with equal workload, stable clocks and matched cache state. Separate cold launches and warm play. Keep all samples, including hitches. If the sign reverses or the improvement is within reference variation, call it inconclusive. One tie-breaker only when the decision is actionable.
2. Record both modes. Require correct visual and behavior results, full authored coverage, fallback and reload, no new runtime errors, preserved memory limits and no lost simulation pace. Check elapsed launch to first controllable picture, p95/p99 presented gaps, count of gaps ≥50 ms, critical-path CPU/GPU time, per-frame uploads and peak memory. Never infer display scanout from accepted draws. Retain absolute figures even when an improvement is real.
3. For a full backend switch, require the candidate to improve the limiting p95 frame cost by at least 15% in a representative troubled route, **or** bring a previously failing route inside its actual budget with materially fewer hitches. Require the same direction in both orders. No material regression on the other route, no new ≥50 ms game-caused stall, no new first-use upload hitch, no fewer visible objects and no regression in input or time to control. Investigate any ≥5% regression before switching. A cold-load-only win can justify adopting that loader optimization separately.
4. If parity passes but neither backend meets the target, retain the fastest safe improvements. Identify the next measured ceiling. Never hide failures behind a weighted average, a small synthetic fixture or a different quality preset.
