# SpaceFace renderer checks

[Goal](GOAL.md) · [Work cards](WORK.md) · [Existing performance targets](../PERFORMANCE-PLAN.md). Commands use PowerShell at the repository root. The kit adds no dependency, GPU flag, CI trigger, game import or player setting.

## Spend the smallest useful check

```powershell
$base = git rev-parse HEAD
$port = 'scripts/engine/render-port'
node "$port/queue.mjs" --list
node "$port/queue.mjs" --job=R0
node --max-old-space-size=1024 "$port/queue.mjs" --ref=$base --lane=effects --page=1
node "$port/queue.mjs" --ref=$base --file=src/render/vfx/gpuParticlePool.js
npm test -- scripts/engine/render-port/pixels.mjs test/render-port-pixels.test.mjs
```

Set `$base` once before changing runtime code. Recover it from the first sprint commit on resumption. Use a base with the intended art and no mixed runtime edits. `git rev-parse HEAD` does not include uncommitted changes. If other builders share a file, use the repository's own-commit helper and compare the exact integrated candidate in isolation. For a focused test supply the changed modules alongside the chosen test, for example `npm test -- src/render/textureBank.js test/texture-bank-dedupe-residency.test.mjs`. Use a small assertion for new behavior in the closest existing test. Keep one terminal line per result. Save full output only on failure in ignored scratch.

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
gh workflow run all-tests.yml --ref $candidateBranch -f "tests=test/glb-prepass.test.mjs test/gltf-glb-body-range.test.mjs"
gh workflow run all-tests.yml --ref $candidateBranch -f probe=residency
gh workflow run all-tests.yml --ref $candidateBranch -f probe=controls
```

Use only the applicable line when an automatic push job is not already covering it. Existing controls and residency probes use the shipped selection unless explicitly wired to a development build. The runner can check numerical equivalence, software rendering and recovery. Only target hardware determines real GPU speed. On local exit 75 give the slot back and advance another card.

## Decision rule

This is the initial engineering rule for the sprint. It does not predict the outcome. Keep the existing project quality and performance budgets. At 60 Hz there are 16.67 ms per frame. Track the CPU, worker and GPU independently. They overlap. The existing targets include main preparation ≤1.5 ms, submission ≤5 ms, HUD ≤1.5 ms, simulation p99 ≤12 ms and GPU ≤12 ms. Native 1080 needs its existing ≤11 ms GPU budget. Never add independent percentiles together.

1. For a cheap test use one matched pair. For a real winner use paired A/B and B/A order on the same machine with equal workload, stable clocks and matched cache state. Separate cold launches and warm play. Keep all samples, including hitches. If the sign reverses or the improvement is within reference variation, call it inconclusive. One tie-breaker only when the decision is actionable.
2. Record both modes. Require correct visual and behavior results, full authored coverage, fallback and reload, no new runtime errors, preserved memory limits and no lost simulation pace. Check elapsed launch to first controllable picture, p95/p99 presented gaps, count of gaps ≥50 ms, critical-path CPU/GPU time, per-frame uploads and peak memory. Never infer display scanout from accepted draws. Retain absolute figures even when an improvement is real.
3. For this sprint, require the candidate to improve the limiting p95 frame cost by at least 15% in a representative troubled route, **or** bring a previously failing route inside its actual budget with materially fewer hitches. Require the same direction in both orders. No material regression on the other route, no new ≥50 ms game-caused stall, no new first-use upload hitch, no fewer visible objects and no regression in input or time to control. Investigate any ≥5% regression before switching. A cold-load-only win can justify adopting that loader optimization separately.
4. If parity passes but neither backend meets the target, retain the fastest safe improvements. Identify the next measured ceiling. Never hide failures behind a weighted average, a small synthetic fixture or a different quality preset.
