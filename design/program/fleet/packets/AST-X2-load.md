# AST-X2-load · BUILD: one program table, one honest load, and the game stops eating 8 GB

Budget: 150 minutes
Changes: src/render/renderer.js (cook/readiness ladder only, moved out into its own module), src/render/pipelineReadiness.js, src/render/gpuQueuePace.js, src/render/residencyManager.js (cook/compile parts only), the material/program factory you find, a new src/render/programTable.js, electron/cacheSwitches.cjs, focused tests
Number: Swarm first-playable in the player bundle on the real GPU 63.7 s -> <= 20 s; first-playable shader programs 258 -> <= 48; peak process commit during Swarm load well under 8 GB

## Who is asking and why

You are GPT-6.3 Astra, the owner's engine partner, beside a Claude director. Your own R2 review (.devshots/fleet/runs/AST-R2-render.astra.2026-12-13T08-29-30/RECEIPT.md)
is the design basis; read it first. Read root AGENTS.md (shared checkout, machine safety, commit by path) once.

## Measured today (12-13)

- Player bundle, Electron, real GPU (d3d11, Intel integrated), director run: Swarm veil lifted after **63.7 s**; the GPU process
  then crashed (exit_code=-1073741819) and the Windows job peaked at **8,109 of 8,069 MiB commit**. On an integrated GPU, textures
  and buffers are system memory: this load is a likely contributor to the owner's page-file crashes. Log:
  .devshots/director-1213/probe-electron-hw.log. (A separate job is fixing a boot error in that same bundle; ignore it.)
- Dev-tree route (report .devshots/play-route/director-batch-s-aapgz/report.json, SWARM): gate:render-pipelines 51,582 ms;
  cook.rockPools 19,817 ms (1,568 units, issue 6,578, drain 12,705); cook.touchCompile 14,106 ms (247 issued, 19 compile calls,
  drain 10,532); live.pendingPipelines 4,423 ms ending in TIMEOUT with 81 captured and 81 still remaining (four seconds that achieve
  nothing); live.postOpeningPipelines 6,009 ms compiling 2,327 more roots after the opening; ~400 ms long frames at veil lift
  (240 ms loadingPresenter.js, 130 ms presentationRunner.js). 312 Standard/Physical materials, 88 Shader/Raw, onBeforeCompile in 40
  files, 258 programs at first playable. Ten earlier agents trimmed the cook ladder inside renderer.js (35,004 lines) for 18 hours
  without moving the gate: do not trim; replace.

## Build (design call made)

Part 1 (land it first, separately): **one program table.** A fixed table of <= 48 shader programs (material families x a small set
of defines) built once. Materials are instances of a table entry with uniforms/textures; no per-material onBeforeCompile variants
(fold the 40 onBeforeCompile sites into table entries or uniforms). Compile the whole table once during load with
KHR_parallel_shader_compile (poll completion, never block), then the playable set is ready by construction: delete
live.pendingPipelines' wait, touchCompile's per-object compile pass and post-opening compile roots. The cook/readiness owner leaves
renderer.js for its own module with one state machine. No gl.finish() in or after first-playable (gpuQueuePace stays a load-time
tool only, if at all).
Part 2: **geometry and memory.** Rock pools and archetypes are cooked once and shared (instanced), not 1,568 separate units; cap
GPU-resident texture memory for the integrated GPU (one budget, set at the preset, never adaptive at runtime — owner ruling) and
report peak commit. Verify Electron's GPU program cache (electron/cacheSwitches.cjs) persists programs between launches, so the
second launch skips compiles.
Part 3 only if time remains: the veil-lift long frames in src/ui loadingPresenter.js (presentationRunner.js belongs to AST-X1; leave it).

## Rules

- Checks: focused node --test via own-tree; `node scripts/ui-bench.mjs --shot=<a flight shot>` stills to prove the picture is
  unchanged (open the PNGs). At most two timed boots, each the player bundle on the real GPU through the probe (it takes the game
  lock): rebuild with `node scripts/build-bundle.mjs`, then `SPACEFACE_EVIDENCE_HARDWARE_GPU=1 node scripts/probe-player-build.mjs --electron --label=x2-load`.
  Check nothing else heavy is running first (Get-CimInstance Win32_Process node/electron).
- src/render/gpuQueuePace.js carries an earlier agent's uncommitted edits: `bash scripts/fleet/own-commit.sh begin src/render/gpuQueuePace.js`
  before editing and commit it with own-commit. Others: commit by exact path, tag [fh2:x-load-programs] for part 1 and
  [fh2:x-load-memory] for part 2, line `Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>`.
- Do not touch src/core/clock.js, presentationRunner.js, wholeSimBrowserWorker.js or simSabEnvelope.js (AST-X1 owns them), nor scripts/build-bundle.mjs,
  gameGraphWaves.js, retailFlightChunks.mjs (the player-build job owns them).

**Files:** src/render/renderer.js, src/render/pipelineReadiness.js, src/render/gpuQueuePace.js, src/render/programTable.js, src/render/residencyManager.js, electron/cacheSwitches.cjs
