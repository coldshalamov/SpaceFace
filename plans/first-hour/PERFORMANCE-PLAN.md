# SpaceFace performance plan (the one performance page, 2026-12-13)

This is the only current performance page: the target, the gates that read it, the dated readings and the design
behind the `fh2-perf-*` jobs. It is not a queue or a schedule. The work list is `plans/first-hour/fh2-jobs.json` and its
dependencies set the build order; every performance job carries `perfStage` (1..7) matching section 3, and stage 5 and
6 jobs also carry `perfSlot` (5a, 5a-prereq, 5b, 6a..6g). No job exceeds 90 minutes. [Engine target](../../design/program/engine/TARGET.md)
owns the architecture and [10 Engine](../../design/overhaul/10_ENGINE.md) the playable-flight acceptance this target
repeats. The owner's performance rulings (S1–S3, R14, R25, R27) and his words are in [the rulings](../../design/overhaul/00_RULINGS.md).
The old targets page (`design/overhaul/28_PERFORMANCE_TARGETS.md`, a fixed 30 fps preset) is retired; it lives in git
history. Every other performance page in `design/overhaul/`, `design/perf/` and `design/program/` is a dated record: where
one disagrees with this page, this page wins.

## Target

The target is what a player gets from the **retail build** (the packaged player bundle, `build/web` in the desktop shell
on the hardware GPU) on the **reference laptop**: Core Ultra 7 155U, Intel integrated graphics (`0x7D45`, ANGLE D3D11),
1920x1080 at 60 Hz, on AC power, the default **Balanced** preset at the default 720 world raster. **Source** runs (the
unbundled checkout in Chromium: about 3,950 module fetches and the dev recorders on), headless Node benches and the T4
VM diagnose a cost; none of them is a target reading.

| What the player gets | Target |
|---|---|
| A steady, sharp picture | 60 fps presented through the busy fight at authored quality and a sharp picture, zero game-caused frame gaps of 50 ms or more. The 12-02 director's cut ([CX-001](../../design/program/codex/CX-001-sixty-on-the-laptop.md)) reads it on the route probe as picture interval p50 at most 16.7 ms, p95 at most 18 ms, p99 at most 33.4 ms over 120 s (`flightCadenceEvidence.<door>.intervalMs`). |
| A world at full speed | at least 0.99x of requested world pace over the worst rolling 10 s, in Swarm and in Adventure; one world clock, nothing moving at a different speed (S1) |
| Immediate control | at most 50 ms p95 and 75 ms p99 from an input to its correct visible result; no lost or replayed press |
| Headroom in the step | Fixed 60 Hz step (16.67 ms of wall time). **Goal:** the complete authoritative step at most 8 ms p99 and 33 ms max at swarm12 on the headless bench (`budget-check.mjs` header, 10 Engine), at most 150 KiB allocated per step and 6 GC pauses a minute. **Laptop pass line:** `simStepP99Ms` at most 16 ms and worst-10 s `worldPace` at least 0.99 at swarm12 (`read-proof`). Section 2's swarm6 bench budgets (mean about 7 ms, p99 at most 14 ms) are interim before-and-after budgets, not the goal. |
| Headroom on the display thread | 10 ms a frame: prepare 1.5, draw submission 4, VFX 1, UI and feel 3, input and audio 0.5 |
| Headroom on the GPU | Balanced at most 11 ms a frame at 1080 (native 1080 becomes the default only under this line) |
| Everything on time | every visible body draws its authored silhouette and textures on its first picture; no shader compiles after the veil lifts; no stand-ins on screen |
| Loading | everything a run can show is prepared before the veil lifts, the loading movie never hitches, and a load gets faster only by doing the same work better (R25, R27). The vision's bar is ten seconds or less to the title and five or less into a new run ([01 The game](../../design/overhaul/01_THE_GAME.md), the bar); no load-time change may cost a gameplay hitch |

## Settings and clock today

- **Presets** (`src/core/videoSettingsDefaults.js`). Balanced (`medium`) is the first-run preset on integrated and unknown
  GPUs and caps presentation at **60 fps** (`DEFAULT_VIDEO_FRAME_CAP`). High performance (`low`) and Phone cap at 30.
  The preset is chosen once and never changes during play (S3). The runtime governors are deleted; the only automatic
  reduction left is the software-renderer emergency profile, and Balanced has no dynamic resolution (the opt-in
  Integrated GPU preset turns it on). The world raster
  defaults to 720 (1280x720 content in the display-size buffer); native 1080 is a player choice until the GPU line holds.
- **Clock.** Since 12-13 the simulation worker free-runs its own 60 Hz clock (`fh2:x-free-run`, `9ea278ce0fd`,
  `1e6623b59a4`): the display draws committed poses and catch-up is bounded to four ticks, so a slow frame lowers the
  frame rate instead of slowing the world. Readings below dated before that ran on older clocks; on 12-12 the worker
  stepped only when a display frame asked, so each slow frame also slowed the world.
- The 30 fps Auto cap that old page 28 called "today" is gone from the code. A page that quotes 30 fps as the current
  target is stale.

## Gates that read it

| Gate | What it reads | What it means today |
|---|---|---|
| `npm run -s check:sim-budget` (`scripts/engine/budget-check.mjs`, rows in `design/program/engine/budget.json`) | exact per-tick counters per scene: allocation, entity walks, systems, AI thinks, projectile hits; step p99/max and burst ms rows | The machine-readable sim budget. A counter over its row x1.10 fails the change. The ms rows are recorded and reported but never set the exit code; the lead tightens them by hand per landed batch. |
| `node scripts/engine/read-proof.mjs` on the reference laptop | `simStepP99Ms` and worst-10 s `worldPace` at swarm12 on the default launch | the laptop sim line in the target table |
| `node scripts/engine/world-stills.mjs time` and `gpu` | CPU prepare and draw, GPU pass milliseconds on frozen stills | before and after for a render job, and the 11 ms GPU line (section 2) |
| `node scripts/ui-bench.mjs --time=flight-hud-fight` | HUD milliseconds, DOM writes and forced layout reads per frame | the 3 ms UI-and-feel lane (section 2) |
| `node scripts/probe-player-build.mjs` | the two-door route: veil time, thrust, world speed, pause, console | Retail: root `build/web` (the default without `--route-only`) with `--electron`; real-GPU timing needs `SPACEFACE_EVIDENCE_HARDWARE_GPU=1`, otherwise evidence runs use SwiftShader (`electron/main.cjs`). Source: `--route-only --chromium-hardware` (the root defaults to the checkout). |
| `npm run check:backend` (`scripts/check-backend.mjs`, budgets in `design/overhaul/backend-budgets.json`) | a moving Swarm round 6 capture (`probe-owner-baseline --capture=swarm --start-round=6 --pin-reference`) | Pinned 11-30 from three quiet captures at `0db5461353` under the retired 30 fps Auto cap. Its exact lines (one world clock, no programs on glass, no page errors, no stand-ins, one frame cap per run, full render scale) still describe the target. Its fps and frame-time lines describe the 30 cap: a dated baseline, not the target, until they are re-pinned at 60. |

Anything that boots the game or a browser (the route probe, `check:backend`, `world-stills` timing, `ui-bench --time`)
runs inside `node scripts/fleet/game-lock.mjs run -- <command>`. Builders boot nothing unless their brief says so; the
lead takes the route and `check:backend` readings once per landed batch.

## Latest readings

Each reading names its build. Numbers from different builds, machines or clocks are not compared with each other.

| When | Build, machine and clock | Reading | Notes |
|---|---|---|---|
| 12-13 04:11 | **Retail** player bundle (`build/web`), desktop shell, real GPU (ANGLE D3D11), reference laptop, display-driven clock | Swarm veil lifted after **63.7 s**; the ship then did not thrust; the GPU process crashed; boot error `document is not defined` from a bundle chunk | Before the 12-13 fixes: the player build's worker no longer runs the page boot (`d30d11f8658`), `fh2:x-load-programs`, `fh2:x-load-memory`, `fh2:x-free-run`. Capture `.devshots/play-route/director-1213-bundle-electron-hw/`. |
| night of 12-12 (12-13 02:20) | **Source**, headless Chromium, native D3D11, reference laptop, display-driven clock | Swarm veil 58.1 s, 51.6 s of it inside the render-pipelines gate (258 programs); Swarm world 0.877x. Adventure after Swarm: veil 21.6 s, world **0.710x, 42.6 Hz of 60** (fails 0.99) | Before `fh2:x-free-run`. Capture `.devshots/play-route/director-batch-s-aapgz/`. |

The owner sees 180–300 s on successful loads of his own build. No reading above has reproduced that with the same
executable, save and storage path.

## Dated readings: the source route, through 12-12

Adventure, source Chromium on Intel D3D11 in the shared checkout. After fixing the pre-flight link queue and retired batch handling, Launch to veil lift took 66.17 s then 72.13 s. The latter also spent 8.78 s reaching title and 6.27 s from the Adventure chooser to setup. Both accepted thrust. World time advanced 10.37 s in 20.04 s and 14.02 s in 20.10 s. After overlapping desktop actor requests within the existing decode limit, another launch took 62.83 s and advanced 15.38 s in 20.09 s (0.766×). It passed the route smoke check. All three miss the world-speed target and none establishes a repeatable timing improvement. The owner sees 180–300 s on successful loads. A watchdog timeout and a null indirect texture were separate failures. Do not subtract these local timings from that report to claim a speedup.

The first combined route failed on a ship with no bound mesh after returning from Swarm. With stageOpeningMeshes driving the required queue prefix in slices, the next run reached both doors. The title took 6.90 s. Swarm took 80.63 s after launch at 0.887× in the following sample. Warm Adventure took 30.16 s after launch at 0.763×. Pause worked in each. Keep the cold Adventure case separate. The warm library gate alone was 1 ms.

On this Swarm launch 70.38 s was inside render-pipelines. The rockPools label includes ship variants. The stage spent 12.67 s issuing work, 1.07 s draining, 0.74 s touching. Of 3,834 subjects, 3,339 were already covered and 226 were linked. 197 of the remaining 269 belonged to SF_CrucibleBoundedWarm. Share the lighting walk across those cold variants and preserve the separate geometry touches. Do not add the 7.70 s post-opening pipelines to the overlapping 9.07 s census.

For one Adventure check use `node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --adventure-only --chromium-hardware --label=first-shift`. Read the split times, incident at reveal, thrust and world speed independently. Use the full route when changing both doors.

On 12 December, a scoped 420-step swarm12 profile at 867823eb10b after 120 warm steps took 24.27 ms median and 59.77 ms p95, with 384 steps over a 16.67 ms frame and about 1,804 KiB allocated per step. This was a loaded host and a headless simulation. A render preset cannot repair that tick. The source-browser Swarm route subsequently took 83.6 s from the real setup button to veil lift on Intel D3D11. Keep launch, world speed and presentation cadence separate.

1. Remove unused main-thread imports from simulation startup. The raw module worker failed at 6% on a bare Three import via masslineHud → frameView → representativeCombatActors → residencyManager. A bundled build can conceal that failure. Preserve the actual setup card between the title and launch in the player route.
2. Tactical AI averaged 9.34 ms in that sample, including 2.21 ms classification and 1.93 ms sensor batching. Share membership and spatial work before enriching the flight records. Keep urgent threats, individual cloak checks and collision response at full fidelity. A zero-member sensor batch still releases stale references.
3. An eight-death step took 155 ms. Do same-tick accounting once per life. Batch the removal and picture work, retaining event order and spatially separate impacts. A 63 ms arrival needs distinct work on preparation. Neither burst is explained by the average AI cost.
4. Drop the proposed same-cell relink and unchanged refresh jobs. presentationWorld already rejects both. Never skip lifetime processing just because a particular producer did not set a dirty flag. The current world still has direct death writers.

### Subsequent Swarm work

After grouping colour links for up to eight adjacent leaves per issue, one Launch took 72.16 s including 64.38 s under render-pipelines. Cast decode occupied 8.34 s. Initial colour issue took 9.69 s. The buffer stage took 8.39 s, field stock 6.50 s, rockPools 10.66 s including 8.43 s of issue, and the post pass 8.98 s. Stages overlap. The simultaneous 9.91 s census label says skipped. The size correction and steel pass later saw 79.81 s and 69.05 s respectively. These are individual source runs. Do not credit a texture, a smaller cast or a shader batch with the spread.

The material correction makes the first throw visible and saves 26,278 transferred asset bytes before HTTP compression. It has the same number of texels. Stop spending opening work on unchanged resources in [the late pass](briefs/fh2-departure-ticket.md) and stop deriving [the same cast](briefs/fh2-resident-course.md) separately. Keep the whole playable run ready before flight. Record title, chooser, Launch to first control and sustained world rate separately. The observed launch times still leave room for a second problem on the owner's normal build or save.

### Where to spend the next loading change

The integrated Intel D3D11 source run after the Helios seating and graphics lease fixes (director-crossing) went from Swarm through Run over into Adventure. Swarm needed **77.00 s** from Launch to reveal and ran at **0.885×** world speed. Adventure on that warm renderer needed **30.21 s** and ran at **0.965×**. Both accepted thrust and pause. The pilot stayed at (1400, −520) at zero speed through the opening idle sample, nearest edge 49 WU away. A previous attempt had lost the required jump ring's external owner. Keep the single current-generation retry on the same mounted actor, and keep bad content terminal.

After the worker-wait change a cold Adventure-only source run (director-cold-guard) took **65.37 s** from Launch to reveal. It advanced 18.50 s in 20.03 s (0.924×). The current sector occupied 42.14 s, including 25.13 s inside the required picture. Profile the first visible actors separately from the remaining world. Preserve the same save, input and authored cast in any comparison.

The subsequent Helios traffic check (director-depart) ran concurrently with two headless replay workers. It reached Adventure in 64.28 s, held the pilot still and showed Kessler on first thrust without the ramming warning. **Cadence failed** at 13.20 s in 20.07 s (0.658×). Keep that failure visible. Do not compare its frame cost to an idle machine or assume the contention explains all of it.

Swarm spent 45.75 s in live.cook. Of 3,859 rockPools subjects, issue already merged 3,356, skipped 228 ready ones and submitted 275. That took 11.38 s of the group's 13.64 s. Touch took 0.62 s. Stop prioritising faster touches. The remaining issue set includes 195 under SF_CrucibleBoundedWarm. Buffer preparation took 9.35 s with 114 textures. Treat ledger entries as nested or overlapping intervals. There is no evidence yet for a total load-time win. A warm second door cannot settle a three-to-five-minute cold launch report.

1. Use the existing manifest to resolve recipe → program key once, including lights, target, clipping, instancing and depth. Let distinct geometry retain its own buffer receipt even where program keys agree. Carry that result into first-frame admission. The late pass should visit changed membership and resources exclusively. Context restoration invalidates GPU receipts.
2. Keep the whole Swarm catalogue covered. The run can change composition at a checkpoint or through a boss escort. A wave-one filter on the warm list would shift a link into combat. Compile shared variants from one representative and bind the other recipe instances to those results. Exercise a cold restore directly into a later round.
3. In Adventure, select the berth, fitted children and reachable moving traffic by destination. Reserve unrelated rooms at the existing transition. Use the current sector's live records even for a visiting Ceres hull. Check a turn back towards the gate at full boost and immediately after Continue.

## 1. Runtime decisions and budgets

[Engine target](../../design/program/engine/TARGET.md) owns the architecture. Read this page for the order of cost reduction, reference workloads and observations. A build order inferred solely from a historical stage number is unreliable.

1. **Get under the tick budget first.** Fixed simulation is 60 Hz, 16.67 ms per step. Aim for 8 ms at p99 on the reference fight, at most 150 KiB allocated per step and six GC pauses per minute. Count inclusive and child timings separately. Keep authoritative collisions, payout and inventory on the tick. Spend bounded slices on optional presentation and disposal. Eliminate redundant work before adding a scheduler.
2. **Agree on one world.** The worker currently runs two picture writers. Capture the exact owner, generation and order once where they coincide. Move omitted-life coverage, player vitals and the structural sequence before deleting the legacy pose transport. Keep reliable transactions ordered even when a picture is skipped. Share the grid implementation across domains. A single new global grid that ignores mid-step moves is unsafe.
3. **Protect the display thread.** Target 10 ms including prepare 1.5, draw submission 4, VFX 1, UI and feel 3, input and audio 0.5. Leave room for compositor and driver. Keep one presentation instant for camera, hardpoints, world labels and motion. Track scene visits and uploaded bytes alongside program switches and draw count. Avoid a new render worker or graphics API port as an opening fix.
4. **Pay once per resource.** Close the selected playable set by content, pass, preset and GPU generation. Overlap independent decode and shader work, reuse finished links and separately touch unique buffers and textures. Never add durations of nested or overlapping waits. The title, arena selection, first input, restart, Continue and sector change are separate workloads. Keep the 720-row Balanced raster with the existing upscale and AA until moving cost supports a higher native preset.
5. **12 December follow-up.** A later 420-step swarm12 sample after 120 warm ticks on the same Intel 155U measured 18.15 ms median, 34.52 p95, 46.29 p99 and 247 steps over budget. AI averaged 6.33 ms including classification 1.47 and sensor batching 1.25. Physics averaged 4.62 ms. Throws and population changed, and host load varied. This is another cost breakdown, not an isolated speedup. In one source run Swarm took 71.75 s to reveal and advanced at 0.882×. Adventure after Swarm took 28.26 s and ran at 0.689×. A cold Adventure run during another check took 66.79 s and ran at 0.484×. The owner's 180–300 s experience still needs reconciliation with the exact executable, save and storage path.
6. **First failure to remove.** A required Pelican lost its mesh during staging. A fixed cast now survives queue reordering. A later Adventure gate reported unavailable, then loaded on a subsequent run. Preserve the actual failure cause and the current generation. An independent departure entered a truss before the pilot could accelerate. Keep the before-input position and nearest bodies in the ordinary two-door check. A motion pass in another seed cannot retire that case.

## 2. Budgets and dated observations

- **12-11 composite pass merge:** The requested Foundry 1080 GPU run returned `incomplete GPU capture (backpressure, 240/240 frames)`; composite and total p50 were not available. No performance conclusion can be drawn from this run.

- **12-11 01:50 1080 flip check (R2):** Balanced foundry-r12-t300 at 1080 on the post graph, taken once with three builders running: total p50 15.6 ms (scene 8.95, bloom 0.90, composite 5.74), p95 27.5 ms. Above the 11 ms line, so the default stays 720; `fh2-perf-native-default-flip` stays open. The pass to cut is the composite (5.7 ms, the largest non-scene pass), then scene.

| Budget | Last dated reading (build named in the row) | Target |
|---|---|---|
| Sim step, swarm6 (headless bench, VM) | 17.8 ms mean, p99 46 ms, max 128 ms; physics 4.5, tacticalAI 4.3, reply tail 3.1, fields 1.1, rest 4.8 plus 1.4 untimed; 1.63 MB per tick, 88-124 GC pauses a minute (plain Node; Electron pins a 128 MB semi-space) | mean about 7 ms (AI 1.5, physics 2.2 against Rapier's own 0.95, tail 0.5, fields 0.4, rest 2.5); p99 at most 14 ms (two times the mean: the tail is bursts and GC, owned by sim-45, sim-48/48b, sim-49 and sim-60) and max at most 33 ms at swarm12. **These are bench budgets for relative before and after only.** |
| Sim step on the laptop (proof record) | No reading exists | The gate that counts: `simStepP99Ms` at most 16 ms and worst-10 s `worldPace` at least 0.99 at swarm12, from `read-proof` on the 155U at the default launch. The stage 1 laptop reading is taken before any stage 2 number becomes a gate; headless ms translate to the laptop only through that reading (Electron semi-space and the hybrid CPU change GC and scheduling). |
| Main thread | 11-07 ledger (stale): draw 15.75, prepare 8.19, setProgram 5.72, 152 draws; round 12 task 100 ms (49 before draw, 28 inside, 23 after); UI p95 11-18 ms. No reading after the 12-08 landings | per lane, 10 ms total: prepare 1.5, draw 4, vfx 1, ui+feel 3, input+audio 0.5 |
| GPU | First Balanced laptop iGPU measurements in the GPU frame bench below. High colour pass 19.8 ms at 1080p. The "2.25x pixels moved 1 ms" slope was taken while CPU-bound at 0.33-0.75 MP | Balanced at 1080 at most 11 ms total |

Treat all historical numbers as baselines from the named build. New forecasts are not measurements.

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
on the counters and the matched batch interval. The layout reads are almost entirely
`getBoundingClientRect` + `scrollHeight` pairs (about 18 elements per frame, 11,317 + 11,315
calls over the run including warmup); `clientWidth`/`clientHeight` are rare (21 each). This
replaces the stale 11-07 ledger figure (UI p95 11-18 ms) for the HUD lane. Raw report:
`.devshots/ui-bench/time-flight-hud-fight.json` (last run).

## 3. What to build next

The numbers above are dated observations. A 100 ms task from November does not identify today's bottleneck. Frozen frames measure submission and shading in a prepared scene. They miss a cold driver link, a newly admitted boss, simulation starvation, slow input and storage work. A backpressured GPU capture is unknown. The moving game on the reference machine settles cadence.

### Keep the player in control

| Failure in play | First structural change | Check that can falsify it |
|---|---|---|
| Start, Continue or sector jump stalls | One generation joins real physics commit, admitted roster and first presentation. [Continue](briefs/fh2-launch-continue.md) and [generation recovery](briefs/fh2-launch-abandon.md) | Resolve the old launch last. Only the current world accepts input. Reject one required asset and reach Retry or Back. |
| Silhouette arrives late or changes under aim | Close the chosen door over its [required variants](briefs/fh2-resident-link.md), including broken parts, material programs and textures. Bind the [first active pose](briefs/fh2-picture-arrival.md) by membership delta. | First visible frame at approach speed, on reversal and after context recovery. No missing geometry or fresh driver link. A hidden live threat is a failure. |
| A throw pauses under a pile of ships | Reuse the actual projectile columns and contact batches. Keep damage, death, ownership and rewards atomic at the deciding tick. Slice only work with no gameplay deadline. | Same cast, input and ending. Compare ordinary steps and the worst spawn, kill and transfer bursts, including allocations and garbage collection. |
| The busy hub or a worksite drags | Replace repeated joins in traffic, ecology and worksite queries with indexes scoped to the live update. Keep idle sites in the existing aggregate world model. | Approach Helios with a tow, then continue a populated Ceres job. Same manifests, same ordered settlements and no duplicate encounter. |
| Smooth sim, slow picture | Retain static roots, use membership and changed spans, and submit each effect family once. Invalidate on membership, camera, rig, light and device changes as applicable. | Compare prepare, draw, uploads and GPU passes for the same moving camera. Motion and newly exposed props must match. |
| Control lags even when average fps looks good | Preserve action edges through sampling, modal handoff, worker consumption and first presented response. Never replay an old button after a stall. | Release a tow while a wave arrives, in slow time and on the first step after pause. One release, correct bearing, no input debt. |
| Saving briefly freezes a mature career | Bound capture by section, validate against one commit boundary, encode off the flight thread and atomically publish the verified generation. | Change cargo during capture, interrupt the write, then Continue. No mixed-tick cargo or lost previous save. |

For independent work choose a lane below by the failure observed. These stage numbers retain the existing manifest vocabulary. They do not reserve days, impose waits or create another queue.

1. **Reference.** Use the existing frame proof, headless sim and HUD fixtures. The old baseline is adequate to start removing a known whole traversal. Only the lead needs the moving batch. Never select the fastest of a series.
2. **Simulation.** Migrate whole loops. Use the existing CSR grid, physics body table, stable actor rows and shared neighbourhood results. Do not thin traffic, throttle AI decisions by display time or postpone a hit to make the graph flatter. Keep mean and p99 separate. Check both the god build and an occupied Adventure sector.
3. **Raster.** The recorded native reading exceeds the 11 ms GPU target. Leave the measured default in place. Use a complete post-merge sample from a normal lead batch, looking at scene and composite together. A fast median with bad tails does not qualify. Preserve explicit settings. Native is a choice, never a compulsory migration.
4. **Continuity.** Use the one load boundary per door and sector. Prepare the known reachable set in parallel there. Reuse cooked products for retry, refit and replay. Keep the in-memory loading movie smooth. No in-flight decode, compile, unbounded hierarchy clone or late replacement. Discard stale completions. Protect the previous save if restore fails.
5. **Presentation.** Continue instance conversion by family. One rock benchmark cannot decide the value of the ship or wreck path. Compare the actual disappearing work and representative picture per family. Keep render submission on the current thread until a moving trace shows a remaining submission bottleneck after the data changes. A second worker does not fix GPU saturation.
6. **Ownership.** Keep one world clock, one committed render table and one set of body identities. Bolt flight and combat columns already exist in ProjectileStore. The remaining order is **11c → 11 sweep → 12 hit receipt → 14 readers and 14c audio/flash → 14b publication → 13 remove plain shells**. 14b can overlap 14c. A missile still owns a body. Never retire a lookup before its last reader migrates.
7. **GPU.** Preserve source lighting, silhouette, specular stability and telegraphs. Spend on fewer full-screen passes, shared materials, bounded overdraw and dirty ranges before adding an effect. A T4 batch can isolate costs. It cannot make a statement about a laptop's integrated GPU.

### Destruction on the reference machine

A broadside may turn a whole pack into bowling balls. Give the live hull a real planar trajectory and signed angular response. Present the end-over-end turn in 3D at that same instant. The player can still fire at it, catch it and change its course. Give a separating hull at most the useful authored halves its current seam supports. At the existing chunk ceiling retain the playable mass and momentum in fewer physical pieces. Tethers, cargo and mission targets have priority. The fine spray is pooled render work with no collider, input or payout. Never allocate a physics actor per shard. A resting wreck wakes before the first real force. A spinning one stays in motion.

### Read the result honestly

For a focused job exercise the live producer through own-tree. Use the representative existing bench for the changed owner. A count proves removal of that work only. A matched moving batch under the game lock tests the effect on the player. Keep the same preset, resolution, cast, camera, workload and machine. Report world pace, presented gaps, worst stall and visible result separately. Intentional pauses and authored time effects are separate from accidental slowdown. Losing the first half of a flight to loading, input loss or missing geometry fails the route even with perfect timing afterward. Do not hold a wired correctness fix for synthetic timing or call noise a speedup.
