# SpaceFace performance plan (standing direction, 2026-12-09)

This page is the design behind the `fh2-perf-*` jobs, not a queue or a schedule. The work list is `fh2-jobs.json`; order comes
only from each job's `dependsOn`. Stage numbers name content; "day" and "hour" marks are rough sizes, not deadlines.

Goal: 60 fps, full world speed (at least 0.99x worst 10 s), no hitches, a sharp picture, on the reference laptop
(Core Ultra 7 155U, Intel integrated graphics, 1920x1080 60 Hz, default Balanced preset). The job list is
`plans/first-hour/fh2-jobs.json`; every performance job carries `perfStage` (1..7) matching this page, and stage 5 and 6 jobs also carry `perfSlot` (5a, 5a-prereq, 5b, 6a..6g). No job exceeds 90 minutes.

## 1. Target architecture (the lead's calls, as corrected by review)

1. **Sim data is columns, per family.** Entities are still JS objects in `state.entities` (only pos, prevPos, vel are
   column views) and TARGET.md keeps that shell by decision, so one global store is not reachable for about 230
   systems. The enforceable rule: every family at or above 0.5 ms at swarm12 leaves object iteration (AI enemies
   to rows, bolts to the projectile store, physics bodies to `physicsBodyTable` columns, room solids to a static set),
   and every other system is held by the counter gate (`check:sim-budget`). Hot-loop allocation target: at most
   150 KB per tick at swarm12 and at most 6 GC pauses a minute (today 1.6-2.2 MB per tick). Bursts (wave spawn,
   death payouts, contact fan-out, autosave capture) are time-sliced with cursors.
2. **One grid: `src/core/csrGrid.js`**, arriving with PR 1365. Fields, bolts, loot magnets and target lookups move
   onto it; the sweep admission grid and any Rust grid are not built.
3. **The worker reply is a buffer.** Poses already ride the 8-slot seqlock render table. The remaining half (vitals,
   aux diffs, domain updates, spawn info, acks as a JSON-text object graph) becomes render-table columns plus the
   event ring; the pose-table writer is deleted so the worker walks the world once per step.
4. **The main thread does almost nothing per frame.** Per-lane budgets, sized to a **10 ms total** (not 13.5) so that
   about 6 ms of the 16.7 ms frame is left for GC, the compositor, the driver and the sim worker's core contention on
   a 2P+8E+2LP part: prepare 1.5, draw submit 4, vfx 1, ui plus feel 3, input and audio 0.5. The render lane
   (prepare plus draw) keeps its own 5.5 ms. Draw count is already about 42 colour draws at round 6, so the
   instance layer is judged on prepareFrame ms and scene object count, not draws. Program switches are counted
   in the player build for the first time. **Render submission off the main thread (OffscreenCanvas worker) is a
   stage 1 decision, not a stage 5 afterthought**: the stage 1 proof reading decides it (section 3 gate). The
   instance chain is the prerequisite either way, because a render worker consumes the same flat instance buffers,
   so starting the chain early (stage 5a) loses nothing. TARGET.md section 4 and INVARIANTS I1 disagree; the rule here wins.
5. **No hitch sources in play.** The veil compiles the closed program table (`programKeyTable`) behind the loading
   card; no 20 s compile hold; no build, upgrade or compile in flight; autosave writes leave the main thread.
6. **One clock, INVARIANTS I2.** The display drives it: main writes `targetTick`, the worker steps toward it
   (`Atomics.waitAsync`), main presents at `gameNow - D` between the bracketing pair, clamped to `publishedTick + D`,
   never extrapolating. A main stall pauses the world with the picture. Presets are fixed at launch.
7. **Sharp picture:** edge AA (FXAA) in the final pass and a real sharpening upscale (CAS) whenever the raster is below the
   buffer. The default world raster flips from 720 to 1080 rows (native on a 1080p panel, 1:1, no CAS) only after the
   gpu bench shows Balanced at most 11 ms at 1080 (section 5); until then 720 plus CAS plus FXAA is the shipped picture.

## 2. Budgets and today's numbers

- **12-11 composite pass merge:** The requested Foundry 1080 GPU run returned `incomplete GPU capture (backpressure, 240/240 frames)`; composite and total p50 were not available. No performance conclusion can be drawn from this run.

- **12-11 01:50 1080 flip check (R2):** Balanced foundry-r12-t300 at 1080 on the post graph, taken once with three builders running: total p50 15.6 ms (scene 8.95, bloom 0.90, composite 5.74), p95 27.5 ms. Above the 11 ms line, so the default stays 720; `fh2-perf-native-default-flip` stays open. The pass to cut is the composite (5.7 ms, the largest non-scene pass), then scene.

| Budget | Today (source) | Target |
|---|---|---|
| Sim step, swarm6 (headless bench, VM) | 17.8 ms mean, p99 46 ms, max 128 ms; physics 4.5, tacticalAI 4.3, reply tail 3.1, fields 1.1, rest 4.8 plus 1.4 untimed; 1.63 MB per tick, 88-124 GC pauses a minute (plain Node; Electron pins a 128 MB semi-space) | mean about 7 ms (AI 1.5, physics 2.2 against Rapier's own 0.95, tail 0.5, fields 0.4, rest 2.5); p99 at most 14 ms (two times the mean: the tail is bursts and GC, owned by sim-45, sim-48/48b, sim-49 and sim-60) and max at most 33 ms at swarm12. **These are bench budgets for relative before and after only.** |
| Sim step on the laptop (proof record) | No reading exists | The gate that counts: `simStepP99Ms` at most 16 ms and worst-10 s `worldPace` at least 0.99 at swarm12, from `read-proof` on the 155U at the default launch. The stage 1 laptop reading is taken before any stage 2 number becomes a gate; headless ms translate to the laptop only through that reading (Electron semi-space and the hybrid CPU change GC and scheduling). |
| Main thread | 11-07 ledger (stale): draw 15.75, prepare 8.19, setProgram 5.72, 152 draws; round 12 task 100 ms (49 before draw, 28 inside, 23 after); UI p95 11-18 ms. No reading after the 12-08 landings | per lane, 10 ms total: prepare 1.5, draw 4, vfx 1, ui+feel 3, input+audio 0.5 |
| GPU | First Balanced laptop iGPU measurements in the GPU frame bench below. High colour pass 19.8 ms at 1080p. The "2.25x pixels moved 1 ms" slope was taken while CPU-bound at 0.33-0.75 MP | Balanced at 1080 at most 11 ms total |

All projected sim savings are arithmetic from the recorded breakdown, not measurements of finished work. Stage 1
produces the first current readings and the numbers get written back here.

**Frame bench baseline (fh2-perf-frame-bench, 2026-12-10, serial re-run after review fix).**
`node scripts/engine/world-stills.mjs time --resolution=720,1080`: 240 frozen presented frames per still after
settle and 30 warmup, Balanced preset (`medium`), 1920x1080 viewport, on this laptop iGPU through the game lock,
**one still at a time (`--jobs=1` forced in the time branch)** — the first pass ran the stills four browsers
wide and their shared CPU/iGPU queue inflated every millisecond (prepare p50s 4.5–7.9 ms then, 2.0–6.4 ms
serially now); those contaminated numbers are superseded by this table. p50/p95 CPU ms per frame; counters
(draw calls, opaque program switches counted inside `opaqueStateSort`, opaque draws, matrixWorld recomputes)
were identical within every measured run, and opaque draws are now exact per-frame integers (the sorter
counters reset at the warmup boundary; the first pass divided 270 frames of draws by 240). Heap growth per
frame 0 B in all rows (GC'd sample at both ends of the measured window). The drawing buffer measured
1920x1080 at both resolutions (the display-size buffer; the resolution setting picks the content raster), so
the 720/1080 split is a content-size split, not a buffer split. Scene and call counters still move between
separate boots as async authored admission lands — observed across the two passes: foundry-r1-t900 calls
82–120, foundry-r12-t300 scene objects 440–596 — so judge a job on milliseconds and on counters from the same
pass, not across passes. Reproduce with the same command; JSON lands in
`.devshots/world-stills/time-bench.json`.

| Still | Res | prepare p50/p95 ms | draw p50/p95 ms | calls | switches | opaque draws | scene objects | matrixWorld/frame |
|---|---|---|---|---|---|---|---|---|
| foundry-r12-t300 | 720 | 3.16 / 5.20 | 2.74 / 3.81 | 62 | 11 | 44 | 596 | 78 |
| foundry-r12-t700 | 720 | 2.60 / 3.97 | 2.09 / 2.97 | 70 | 11 | 45 | 646 | 226 |
| foundry-r1-t900 | 720 | 4.53 / 7.37 | 4.68 / 6.88 | 83 | 12 | 28 | 781 | 268 |
| adv-helios-traffic-t800 | 720 | 2.05 / 3.91 | 3.37 / 5.15 | 98 | 12 | 73 | 1152 | 349 |
| foundry-r12-t300 | 1080 | 3.04 / 4.43 | 2.31 / 3.24 | 72 | 13 | 55 | 596 | 78 |
| foundry-r12-t700 | 1080 | 3.47 / 6.02 | 2.51 / 3.73 | 69 | 11 | 45 | 689 | 246 |
| foundry-r1-t900 | 1080 | 6.42 / 8.69 | 6.30 / 9.50 | 117 | 15 | 46 | 799 | 270 |
| adv-helios-traffic-t800 | 1080 | 2.64 / 3.92 | 4.22 / 5.96 | 96 | 11 | 72 | 1090 | 309 |

**GPU frame bench baseline (fh2-perf-frame-bench-gpu, 2026-12-10).**
`node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu` runs both stills at
both resolutions, one browser at a time. Balanced (`medium`), 1920x1080 display buffer, Intel Graphics
through ANGLE D3D11, based on `ba9e86b4f57` with the GPU bench change. The content raster is 1280x720
or 1920x1080. Each row has 240 draws of the prepared scene after the GPU warmup. The pass and total
columns show p50 / p95 GPU milliseconds. The total sums the timed passes for each frame before
computing percentiles. The JSON report is in `.devshots/world-stills/gpu-bench.json`.

| Still | Res | Scene | Bloom downsample | Composite | Total | Draw calls/frame |
|---|---|---|---|---|---|---|
| foundry-r12-t300 | 720 | 7.880 / 16.466 | 0.582 / 9.270 | 2.266 / 8.278 | 13.079 / 19.321 | 80 |
| adv-helios-traffic-t800 | 720 | 4.154 / 5.627 | 0.667 / 0.797 | 2.547 / 2.756 | 7.445 / 9.202 | 188 |
| foundry-r12-t300 | 1080 | 5.705 / 6.518 | 1.324 / 2.834 | 2.820 / 3.274 | 9.890 / 11.936 | 79 |
| adv-helios-traffic-t800 | 1080 | 6.269 / 7.619 | 1.874 / 1.914 | 3.906 / 3.921 | 12.033 / 13.439 | 194 |

Draw calls held steady within all four measurements. Across the three 80-frame windows, the total
medians varied by 5.6–11.3% of the lowest reading in three rows and by 16.7% at Foundry 1080.
Separate browser launches can admit different draws, and these readings do not establish a 720-to-1080
cost ratio. At 1080, both p95 totals exceeded 11 ms.

**Native-default check (fh2-perf-native-default, manager GPU bench, bloom-size-table and edge-aa landed).**
- WS_RESOLUTION=720: total p50 14.458 ms (p95 21.78 ms) — Intel iGPU, 1080p, Balanced, foundry-r12-t300.
- WS_RESOLUTION=1080: total p50 13.268 ms (p95 24.70 ms) — Intel iGPU, 1080p, Balanced, foundry-r12-t300.

Both totals are above the 11 ms line, so the default was not flipped (720 stays the default, no migration stamp); the lead must cut passes before 1080 can be the default.

**Fight HUD tape baseline (fh2-perf-fight-hud-tape, 2026-12-10).**
`node scripts/ui-bench.mjs --time=flight-hud-fight` (through the game lock, HEAD plus the bench
change only) mounts the real flight HUD (the bench crucibleHud mount, real DOM and CSS, headless
Chromium, 1920x1080) and drives `hud.frame(1/60)` over a seeded 600-frame swarm6 fight tape: the
player weaves through six hostiles and two rocks while hull, shield, heat, boost and target
selection change every frame, with real `combat:damage` and `ai:telegraph` bus events waking the
floating-text and damage-arc lanes. Frames are paced on `requestAnimationFrame` like the live
loop (30 warmup discarded), so the HUD's wall-clock cadence families fire at their real rates.
The ms columns time `hud.frame()` alone; DOM writes and forced-layout reads are counted over the
whole presented-frame interval ending at that call. Two runs back to back:

| Run | ui.frame p50/p95 ms | ui.frame mean/max ms | DOM writes/frame mean (p95) | Forced-layout reads/frame mean (p95) |
|---|---|---|---|---|
| 1 | 1.755 / 2.990 | 1.802 / 5.855 | 20.803 (33) | 35.673 (52) |
| 2 | 2.325 / 4.035 | 2.531 / 38.505 | 20.938 (33) | 35.677 (52) |

The counters are exact between runs (DOM writes within 0.7%, layout reads identical); the
millisecond spread is shared-machine load from other seats (run 2 carries a 38 ms spike), so
judge the follow-up HUD job (`fh2-perf-fight-hud-bench`, target ui plus feel at most 3 ms p95)
on the counters and on best-of ms, per section 6 rule 2. The layout reads are almost entirely
`getBoundingClientRect` + `scrollHeight` pairs (about 18 elements per frame, 11,317 + 11,315
calls over the run including warmup); `clientWidth`/`clientHeight` are rare (21 each). This
replaces the stale 11-07 ledger figure (UI p95 11-18 ms) for the HUD lane. Raw report:
`.devshots/ui-bench/time-flight-hud-fight.json` (last run).

## 3. Work stages

The owner's frame is bound by the main thread (drawPreparedFrame 15.75 ms, prepare 8.19, a 100 ms task in round 12). A
17.8 ms sim step costs world speed, but it runs in a worker and does not by itself bind the frame rate. So the plan
runs **two lanes from day 1** and lets the stage 1 reading, not the old order, re-rank them. Stage numbers name
content; they are not a queue.

- **Sim lane** (stage 2): tail first, then the three owners.
- **Render lane**: stage 1 benches, then the early instance chain (5a with its prerequisites) beside stage 3 and the
  stage 4 hitch work; stage 5b follows. The render lane does not wait for stage 2.
- Jobs that gate on a bench are blocked by `dependsOn` edges on `fh2-perf-frame-bench` (time), `fh2-perf-frame-bench-gpu`
  and `fh2-perf-main-lane-bench`, so landing them first is enforced, not hoped for. Every stage 3, 4, 5 and 7 render
  job brief carries a "Bench gate" line saying so.

**Stage 0, no code, one lead session (30 min):** read Settings > Video on the laptop (preset, frame cap, resolution
scale; if the cap is 30, 60 is impossible whatever else lands). Take `node scripts/bench-sim-fight.mjs --scene=swarm6
--profile` once into a private file.

**Stage 1, measure and unblock (hours 0-2, all independent except where noted).** Jobs: `fh2-perf-job-lint`,
`fh2-perf-bench-rows`, `fh2-perf-frame-bench` (world-stills `time`), then `fh2-perf-frame-bench-gpu` (`gpu`, 720 and
1080), `fh2-perf-main-lane-bench`, `fh2-engine-render-gpu-frame-split-lanes` (proof record: percentiles, CPU lanes, world
pace, sim step p99; lands first of the two proof jobs), `fh2-engine-render-gpu-frame-split` (the GPU half),
`fh2-perf-p99-gate`, plus the landed-or-ready `sim-05`, `sim-09`, `sim-10`.

**Stage 1 gate (hour 2-3, the lead, 20 minutes).** Play one 5-minute swarm session on the laptop at the default
launch and run `node scripts/engine/read-proof.mjs`; read the frame bench and GPU bench baselines. That single reading
decides which of three things binds, and the lead re-ranks every stage below by it:
- **Main thread binds** (prepare plus draw p95 above 12 ms, or frames over 16.7 ms with GPU total under 10 ms): the
  render lane takes priority for the lead's attention; the render-worker design brief is written the same day and
  the instance chain stays first on that lane.
- **Sim binds** (`worldPace` under 0.99 or `simStepP99Ms` above 16 ms): stage 2 takes priority.
- **GPU binds** (Balanced GPU total above 11 ms at 1080): stage 3 pass cuts and the stage 7 jobs move up; the 1080
  default waits (see section 5).
Whichever binds, nothing is cancelled: both lanes keep running; only the order of review and landing changes.

**Stage 2, the sim step (days 1-2).** Three owners, no shared files, in parallel. **The tail comes first**, because
it decides p99 and the hitches the player feels, and the allocation owner decides GC:
1. Burst slicing and allocation: `sim-45` (spawn and death bursts, the 457 ms one), `engine-render-sim-garbage`,
   `sim-48`/`48b`, `sim-29`/`29b`, then `sim-49` (after `body-passes`), `sim-60` (allocation at most 150 KB per tick).
2. AI: `sim-a1-land-pr1365-grid` (csrGrid first), `sim-a1-land-pr1365`, then `sim-15`, `16`, `17`, `18`-`22`, `22b`.
   Bench `swarm12 --profile`, tacticalAI.* from 4.3 to at most 1.5 ms; 60-ship crowd at most 3 ms.
3. Physics: `sim-39`, `body-passes-roster`, `body-passes-in-out`, `body-passes` (raw boundary, the 2.3 ms gate),
   `dead-physics`.
4. Reply: the render-lane reader moves `presented-reader`, `feed-combat-groups`, `combat-readers-move`,
   `readers-camera-vfx-move` (they were mistagged stage 6 and `worker-single-publish` needs them), then
   `render-worker-single-publish`, then `binary-vitals-columns` and `binary-vitals` (cold fields onto the ring).
   Bench swarm6 lane.reply.* sum from 3.08 to at most 0.5 ms.
Then: `sim-36` (fields on csrGrid, 1.1 to 0.4; depends only on the grid piece), `sim-33`, `sim-34`/`35`, `perf-classify`,
`sim-50`, `51`. Stage hit: mean step at swarm6 at most 11 ms after the three owners, about 7-8 ms with the rest, judged on
headless relative numbers; **the gate is the laptop proof-record p99 (section 2)**, read once per landed batch.

**Stage 3, sharp picture and the 60 cap (day 1, render lane, beside 5a).** `look-world-texture-sharpness`,
`engine-boot-save-input-40-first-run-graphics-preset` (integrated GPU gets Balanced at 60, never Low at 30),
`render-frame-contract-one-cap`, then **`fh2-perf-bloom-size-table` and `fh2-perf-edge-aa` first, and
`fh2-perf-native-default` last**: the 1080 flip waits on the gpu bench (`frame-bench-gpu`), bloom-size-table and
edge-aa by `dependsOn`, and its first step is the 720 versus 1080 gpu reading. The flip ships only if the Balanced
total is at most 11 ms at 1080; otherwise the default stays 720 with the CAS that already landed (section 5).

**Stage 4, no hitches and one clock (days 2-3).** In order: `render-in-flight-build-queue-delete` (with its load-step
prerequisites `archetype-table-cook`, `load-step-hooks`, `archetype-load-step`, `resident-actor-templates`, `boot-stage-ledger`),
`boot-save-input-09` (no 20 s hold; adventure-opening-load edge removed), `perf-program-table-veil-feed`,
`perf-program-table-gate` (late-link sites retired), `render-residency-fold`, `render-draw-guards-delete` (only after a played
session shows lateCompile 0 and popIn 0), `render-main-lane-delete`, `render-fence-delete`, `perf-display-clock-main`,
`perf-display-clock` (worker side), `perf-save-write-off-main-store`, `perf-save-write-off-main`, then `sim-61` (interval to 120 s
only after the save write leaves the main thread), `render-zero-presented-hidden`, `scene-leave-disposal`, pool caps,
context-loss recovery. Hit (played session per door, read-proof): compile-class hitches 0, lateCompile 0, popIn 0,
autosave main-thread at most 2 ms, six synthetic clock traces pass.

**Stage 5, main-thread structure.** Split in two so the part the owner feels starts on day 1.
- **5a, the early instance chain (render lane, starts day 1, beside stage 2).** Prerequisites tagged `5a-prereq`
  (presented-reader, readers moves, feed-combat-groups, worker-single-publish, main-lane-delete, fence-delete, the
  archetype load-step jobs), then `facade-copy-delete`, `archetype-id-column`, `instance-table-feed`,
  `instance-appearance-channels`, and `instance-rocks`. **The rocks gate is the go or no-go for the whole instance
  chain**: prepare plus draw must fall at least 2 ms at foundry-r12-t700 against the frame-bench baseline. If it does
  not, stop the chain after rocks, revert what is net-neutral, and re-plan with the lead; do not start 5b.
- **5b, the rest of the chain (after the rocks gate):** `ships-crowd`, `pickups-bolts`, `debris-wrecks`, `picking`,
  `micro-motion-offsets`, `ui-adapters`, `flip-delete`, `flip-delete-batchers`, `perf-closed-hull-merge`,
  `flip-delete-hull-merge`, `perf-prepare-spine-wallets`, `perf-prepare-spine-guard`, `perf-prepare-spine`,
  `perf-scene-walk-delete`, the dead-code deletions, HUD binds, `gap-hitch-readout`, `boot-save-input-11`, and in
  parallel on the screens lane `perf-fight-hud-tape` then `perf-fight-hud-bench`.
Bench: world-stills `time` (prepareFrame p50 at most 1.5 ms, p99 at most 3 ms, scene objects under 150, matrix updates
at most the closed-list size) and main-lane-bench (publisher, fence, facade cost 0). Gate after 5b: replay the proof
session and compare with the stage 1 reading; the render-worker decision was already made at the stage 1 gate, and
stage 5 is sized to 10 ms so that it is rarely needed.

**Stage 6, the tail, every job placed by name** (a job with no slot is not performance work and carries no `perfStage`).
Each carries a "Bench slot" block naming its fixed bench:
- **6a AI deletion and Adventure rows:** `sim-23`, `24`, `24b`, `25`, `26`, `26b`, `27`, `28`, `28b`, schedule and cadence `37`, `38`, `42`, `59`. Bench swarm12 profile.
- **6b bolts:** `sim-11`, `12`, `13`, `14`, `14b`, `14c` (per job, not one unmerged branch; capacity 1024 with an explicit fold-at-cap rule; sweep on csrGrid). Bench swarm12 `--load=god`.
- **6c sim counters:** `sim-01`, `03`, `04`, `07`, `08`, `34b`. Bench `check:sim-budget` row, committed with `--lower`.
- **6d lookups:** loot and target `sim-54`, `55a`, `55b`, `56b`. Bench swarm12 profile.
- **6e boot and load:** `adventure-opening-load`, `boot-save-input-10`. Bench read-proof boot-stage ledger.
- **6f render readers:** `readers-hud-move`, `frame-garbage`. Bench world-stills `time` heap growth or the HUD tape.
- **6g conditional, each behind its own gate reading:** `perf-static-solids-query` and `perf-static-solids` (only if the entity-walk counter still shows station walks), `perf-audio-pcm-check` (drops itself under 4 ms), `input-ring-kbm-sampler` (only if inputToPhotonP95Ms is above 50 ms).
- **Untagged on 2026-12-09, not performance work:** `sim-43`, `sim-44`, `sim-56a`, `title-plate`, `pace-assist` and `pace-assist-look` (owner call, see section 4), `hitstop-time-effects`, `one-hitstop-writer`, `screen-stays-awake`, `fonts-ready-before-title`, `leave-page-guard`, `global-listeners-owned`, `save-worker-one-source`. They still land as ordinary jobs; they just are not counted here. `transport-misc-delete` (5b) keeps its tag with a main-lane-bench row as its number.

**Stage 7, GPU extras, each gated by the frozen GPU bench, revert with two lines if inside noise.**
`fh2-perf-graph-no-normal-pass` (now 90 minutes; the scene-sample table moved to bloom-size-table), `post-graph-parity`
(with its table), `post-graph-default` (only if the graph is no slower and no more draws than the bloom route; otherwise
delete the graph AO path and keep one route), wide-receivers, particle-overdraw (octagon first), ship LOD, far-hull
flag-in-instance.

## 4. Explicitly NOT done, and why

- **Rust steering, motor, neighbour and grid jobs** (`sim-52`, `53a/b`, `57a/b`, `58a/b`): rebuild.A computes about
  20k flops at 60 ships, 0.05-0.1 ms in V8; it names Rust only if ai.steer + ai.motor exceeds 0.5 ms at 60 ships. The
  reading is taken at `sim-22b`; if over, reopen as one job. They also built a second grid beside csrGrid.js.
- **sim-40 and sim-41 as standalone swaps** (about 0.3 ms): folded into body-passes. **sim-46 and reply-coalesce**:
  they cached the object graph; replaced by binary vitals. **sim-16b**: duplicate of the PR 1365 landing.
- **Shadow trio and light-pool-uniform**: shadows are High-only and the laptop never runs High; the light pool is
  already fixed-count (`dynamicLightPool.js`). **static-matrices-freeze**: replaced by deleting the walk.
  **frame-budget-one-ledger**: it would govern in-flight work that must not exist; the deletion half moved to
  residency-fold and the prepare spine. **resolution-setting** and **post-chain-preset-plan**: merged.
- **sim-44 as a gate**: its re-recording happens in each job's own commit; it runs standalone.
- **Pace assist (0.88 slow-motion floor)**: conflicts with 0.99x pace; the owner picks. Until then it gates nothing
  (edges from sim-23/42 removed).
- **Render worker built before the stage 1 gate**: it relocates cost rather than shrinking it. It is decided at the stage 1 gate from the proof reading (section 3) and sits on top of the instance chain, which is built either way.
- **TAA and MSAA on integrated GPUs**; **runtime adaptive quality** (owner rule).
- **More trimming of the old paths** (AI, fields, flight tuning): the owner has paid for that already; structure
  replaces it.

## 5. The blur fix

History: the 12-02 fixed 720p buffer was stretched by the browser. That is already fixed in HEAD (12-08: a
display-size buffer honouring devicePixelRatio, CAS from content size to buffer). What is left is two things: the
default raster is still 720 (a 1.5x linear, 2.25x area reconstruction on 1080p) and integrated GPUs get no
anti-aliasing at all. Fix: `fh2-perf-edge-aa` (FXAA in the final pass) and `fh2-perf-bloom-size-table` (cut passes, hold the cost of larger buffers)
land first; then `fh2-perf-native-default` takes the gpu reading at 720 and 1080 as its first step and flips the default
to 1080 (stamped one-time migration of 720 profiles; 720 remains the Settings fallback) **only if the Balanced total is at most
11 ms at 1080**. Above 11 ms the default stays 720 with the CAS that landed on 12-08, the blur is treated as a sharpening
problem (edge AA plus CAS), and the lead decides which passes to cut before 1080 becomes the default. Premise
correction: "the GPU is not binding" is only an upper bound (the 1 ms slope was measured while CPU-bound); the frozen
GPU bench decides. Also check first that the cap is not 30 (stage 0).

## 6. Anti-spin rules (binding on every performance job)

1. Every performance job names ONE fixed bench, run once before and once after, and the number it must move:
   sim jobs `node scripts/bench-sim-fight.mjs --scene=swarm6|swarm12 --profile` (headless, through game-lock);
   render and picture jobs `node scripts/engine/world-stills.mjs time|gpu`; main-lane jobs
   `node scripts/engine/main-lane-bench.mjs`; HUD jobs `node scripts/ui-bench.mjs --time=flight-hud-fight`;
   clock, compile and save jobs a headless trace or fixture test plus one read-proof reading per landed batch.
2. The job lands when the number moves past noise (counters exact; ms best of 3, advisory), or it is reverted with
   two lines on why. No capture campaigns, no tuning loops, no investigation jobs.
3. Structure is replaced, not tuned: the old path is deleted in the same job. Nothing lands behind an off switch.
4. Every sim job runs `npm run -s check:sim-budget` and commits `--lower` for any row it cut.
5. A moved golden is noted (hash, which replay) and not chased past 10 minutes; the lead re-records. Ports are
   judged "plays the same".
6. One review fix round. Budgets are hard. Edge cases off the ordinary route get a note, not a fix.
7. A job whose brief names no bench, row and target fails `fh2-status.mjs --lint`.

## 7. Plan repairs already applied to `fh2-jobs.json`

Dropped 21 unlanded jobs (listed in section 4); added 22 `fh2-perf-*` jobs; changed 48 jobs and their briefs. Ordering
defects fixed: sim-16b duplicate removed; sim-44 removed from every `dependsOn`; sim-39 no longer waits on sim-15;
sim-36 depends only on the PR 1365 landing (was 60 upstream jobs); sim-49 depends on body-passes (was 14 upstream,
including four feel jobs); sim-18 no longer waits on the bolt audio job; adventure-opening-load and load-step-hooks
edges removed from boot-09; draw-guards-delete now waits on the program-table gate. Still open: four `dependsOn` ids
that name no job (`fh2-look-world-foundry-gate-light-shafts`, `fh2-engine-render-archetype-load-step`,
`fh2-converge-audio-legacy-beds-delete`, `fh2-converge-legacy-profile-delete`; job-lint will flag them),
45 of 146 open
engine briefs list files the JSON omits.

### Review amendments (2026-12-09, adversarial critic round)

- Two lanes from day 1; stage 1 gate re-ranks by which of sim, main thread or GPU binds; rocks is the early go or no-go
  for the instance chain (section 3). Stage 5 split into 5a (starts day 1) and 5b.
- Mistagged prerequisites retagged so the stage numbers are true: `presented-reader`, `combat-readers-move`, `readers-camera-vfx-move`,
  `feed-combat-groups` (6 to 2, `worker-single-publish` needs them), `main-lane-delete`, `resident-actor-templates`,
  `archetype-load-step`, `load-step-hooks`, `boot-stage-ledger` (6 to 4), `archetype-table-cook` (6 to 4), `sim-02` (6 to 2),
  `lean-gates-delete-hud` (6 to 5), and `gap-hitch-readout` plus `boot-save-input-11` (4 to 5, they wait on prepare-spine).
  Dropped the `dependsOn` id `render-frame.program-cache` from `archetype-load-step` (a rebuild.D stage name, not a job; it
  would deadlock the early chain).
- native-default waits on frame-bench-gpu, bloom-size-table and edge-aa; ships 1080 only at Balanced at most 11 ms.
- Twelve jobs over 90 minutes were split or trimmed (11 split, 1 trimmed); 13 jobs added, none over 90 minutes, and
  every later piece depends on the earlier one, so two pieces never edit a file at once: body-passes (roster, in-out, raw boundary), binary-vitals
  (columns, ring), prepare-spine (wallets, guard, spine), sim-a1-land-pr1365 (grid, AI core), gpu-frame-split (lanes,
  GPU), frame-bench (time, gpu), static-solids (query, set), program-table-gate (veil feed, late-link retire),
  display-clock (main, worker), save-write-off-main (store, write path), fight-hud-bench (tape, fixes), and
  graph-no-normal-pass trimmed to 90 (its sample-table step duplicated bloom-size-table).
- Stage 6 jobs placed by slot or untagged; every stage 3, 4, 5 and 7 render job depends on frame-bench (and
  main-lane-bench for stage 5 and the fence), and GPU jobs on frame-bench-gpu.
- Rejected in part: the critic asked that the stage 5 chain include prepare-spine in the early start. It depends on
  flip-delete and the residency and build-queue deletions, so it stays in 5b; the early chain is the four jobs that move
  prepare plus draw first (facade-copy-delete, table-feed, appearance-channels, rocks) and their prerequisites.
