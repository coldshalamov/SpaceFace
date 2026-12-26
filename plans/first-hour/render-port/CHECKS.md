# SpaceFace performance checks

[Goal](GOAL.md) · [CPU and loading](CPU.md) · [Renderer](WORK.md) · [Targets](../PERFORMANCE-PLAN.md). PowerShell at the repository root. Choose the one command that answers the current question.

## Start once and stay small

```powershell
$port = 'scripts/engine/render-port'
$base = git rev-parse HEAD
node "$port/queue.mjs" --start --ref=$base
```

Recover `$base` from the first sprint commit after a reset. Use `--job=A3` to read one card. The startup smoke uses eight files once, then 30 warm and 60 measured Swarm 6 steps. No browser. A failure stops the command. Read A0 separately and isolate the failed step. Quick commands request a 15-second wait for memory or an open game slot by default. Active play and headless queues have separate protections. Exit 75 or an occupied game slot means defer and move to another job.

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

## Sonnet checkpoints and promotion

Move future sprint work to one **dedicated checkout** on `foundation/ember-<id>` based on current published master. Never switch branches under another builder. If you need a fresh checkout, use `git worktree add -b foundation/ember-perf ../SpaceFace-ember-perf origin/master` with a free name and location. Use its repo root for all three agents. Install its dependencies once. Preserve any unfinished owned changes separately and transfer only their named paths. Keep existing gameplay comparisons and the original measurement BASE. Pin `$start` to the full commit immediately before the first new packet on this branch. This review start stays fixed across sessions. Do not mark previously published changes as reviewed.

A packet is one coherent implementation change and its direct check, committed together. The reviewer uses the diff from the last accepted review, with a hard 48,000-byte limit. Keep individual changes much smaller. Preview before pushing. If a batch is getting large, finish reviewing the previous pushed batch early. Split oversized or unrelated edits before committing. In a new shell recover the same start from your first packet's parent. Do not send private material, raw saves, logs or secrets.

```powershell
$port = 'scripts/engine/render-port'
$candidateBranch = git branch --show-current
$sha = git rev-parse HEAD
$range = @("--base=$start","--ref=$sha","--branch=$candidateBranch")
node "$port/review.mjs" @range
# Lead pushes this exact, checked candidate to the dedicated branch only.
# Reviewer runs the following once after the push.
node "$port/review.mjs" @range --run
node "$port/ci.mjs" --ref=$sha --branch=$candidateBranch
```

`--run` calls local Claude Code with `--model sonnet --effort xhigh` at five commits, 30 KB or a sensitive boundary. It sends the committed text diff with tools disabled. Use `--run --final` sooner for the first use of a new architecture, changes to game authority, GPU cutover, a tricky regression, or the last short batch. Use this only when the steering prompt authorizes the review. Never use a paid review to poll CI.

A clear Sonnet PASS advances a private local Git ref keyed by branch and start. Changes since then need review. BLOCK or INCOMPLETE keeps the old checkpoint. Reproduce a finding, make the smallest correction, and recheck the corrected range. Include the earlier failed change. No repeated model calls on an unchanged diff. If the CLI, access or context is missing, advance independent work and leave promotion blocked.

```powershell
# Recompute $sha and $range after any new commit.
node "$port/review.mjs" @range --run --final
node "$port/review.mjs" @range --ready
```

Only `--ready` checks both the reviewed remote tip and its GitHub results. It never pushes. The exact tip also needs relevant A6/R10 device and visual evidence. Hold integration if any required result is missing or failed. Keep working on independent packets. Preserve unrelated baseline failures and identify their owners. Never relax a test, change the pinned comparison build, bypass review or push directly to master to clear a blockage. Leave the checked candidate for integration. If master moves, verify the actual integrated revision again.

## GitHub loop

Use the existing push jobs. After each isolated push hand the reviewer the actual full SHA and branch. A local commit can differ from the published one. Run once at a useful checkpoint and move on while queued.

```powershell
node scripts/engine/render-port/ci.mjs --ref=$sha --branch=$candidateBranch
gh run view $run --json jobs --jq '.jobs[] | select(.conclusion=="failure") | [.databaseId,.name] | @tsv'
gh run view $run --job $job --log-failed | Select-String 'FAIL|diverging tick|not ok|Error:' | Select-Object -First 4
```

The first line reads push runs only. Use the other two only for the first relevant failure. Exit 0 requires the six expected checks and other reported push jobs to succeed. Exit 1 means a failure. Exit 2 means incomplete, including missing, cancelled or skipped work. Use an exact GitHub commit page if `gh` is unavailable. Never infer success from a different push. Superseded queued suites may never run. Use the integrated tip for the final decision.

| Automatic check | What the reviewer checks |
|---|---|
| Gameplay parity | Independent Swarm and Adventure machines compare the candidate with the fixed entry build using the same scripts and seeds. Inspect the first differing tick, event, count or reload. A failed reference means the comparison is unavailable. |
| Boot | Actual keyboard and pointer launch into Swarm and Adventure plus a saved Adventure through Continue on software Chromium. Triage launch, shader and missing asset failures separately. |
| Architecture and check | Dependency boundaries, controls, simulation, scenarios and browser checks. |
| All-tests and endurance | Sharded tests, longer campaigns, residency and visuals. For many failures use the combined `failures-all` artifact. Compare exact cases with the starting commit. |

Gameplay parity runs on master, main and foundation pushes. The workflow holds master at `4f4c27974e` before CPU changes and the isolated repair line at `95e53603e3`. It records only the reference in temporary storage. The candidate must match. Never refresh expected results from the candidate to get green. The two QA branches run parity alone. They cannot earn a complete push verdict.

Swarm checks tether latch, release, whip impact, kills, restart sequencing and a boss encounter over 2,300 ticks. Adventure checks 900 ticks of sector traffic including combat, saving at tick 450, repeated reload and cargo retention. The existing LIFE-W10 exception can leave a difference between uninterrupted and reloaded play. Inspect its TODO. A passing comparison establishes repeatability against the reference only for these cases.

Return one line per actionable issue with SHA, run ID, failing case or tick, affected owner and smallest next check. Keep pre-existing failures visible. Fix new regressions before building on them. Never assume an old red job explains a new red case. Use the same-SHA `boot.yml` five-attempt Continue dispatch when the intermittent save route changes. Reserve target hardware for motion, latency, GPU and speed decisions.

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

## Decision rule

This is the initial engineering rule for the sprint. It does not predict the outcome. Keep the existing project quality and performance budgets. At 60 Hz there are 16.67 ms per frame. Track the CPU, worker and GPU independently. They overlap. The existing targets include main preparation ≤1.5 ms, submission ≤5 ms, HUD ≤1.5 ms, simulation p99 ≤12 ms and GPU ≤12 ms. Native 1080 needs its existing ≤11 ms GPU budget. Never add independent percentiles together.

1. For a cheap test use one matched pair. For a real winner use paired A/B and B/A order on the same machine with equal workload, stable clocks and matched cache state. Separate cold launches and warm play. Keep all samples, including hitches. If the sign reverses or the improvement is within reference variation, call it inconclusive. One tie-breaker only when the decision is actionable.
2. Record both modes. Require correct visual and behavior results, full authored coverage, fallback and reload, no new runtime errors, preserved memory limits and no lost simulation pace. Check elapsed launch to first controllable picture, p95/p99 presented gaps, count of gaps ≥50 ms, critical-path CPU/GPU time, per-frame uploads and peak memory. Never infer display scanout from accepted draws. Retain absolute figures even when an improvement is real.
3. For this sprint, require the candidate to improve the limiting p95 frame cost by at least 15% in a representative troubled route, **or** bring a previously failing route inside its actual budget with materially fewer hitches. Require the same direction in both orders. No material regression on the other route, no new ≥50 ms game-caused stall, no new first-use upload hitch, no fewer visible objects and no regression in input or time to control. Investigate any ≥5% regression before switching. A cold-load-only win can justify adopting that loader optimization separately.
4. If parity passes but neither backend meets the target, retain the fastest safe improvements. Identify the next measured ceiling. Never hide failures behind a weighted average, a small synthetic fixture or a different quality preset.
