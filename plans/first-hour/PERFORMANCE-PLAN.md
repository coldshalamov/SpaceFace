# SpaceFace performance plan

This page holds the reference targets, the laptop pass line and dated readings.
Use [work in progress](../../build_map.md#work-in-progress) for ownership and [Codex E–G](CODEX_FLIGHT.md) for joined rendering and Blood experiments. The [work list](fh2-jobs.json) sets product dependencies. See the [engine map](../../design/program/engine/TARGET.md)
for live ownership and [playable flight](../../design/overhaul/10_ENGINE.md) for the actions to observe.

## Batch scoreboard

Record hardware acceptance measurements here, newest first. Fly the Foundry to round 6 and Helios on one candidate for that claim. Write "not measured" where a reading is missing. A packaged build on the target laptop is the only row that answers the pass line. A source row locates faults. The Blood capacity target is separate from the ordinary flight budget.

| Date | Build | Swarm Launch to control | Adventure Launch to control | Frames per second, average and worst | World pace | Again |
| --- | --- | ---: | ---: | --- | --- | ---: |
| 20 Dec 21:20 | source 6d0a22e80e (frozen overlay), hardware Chromium, Intel 7D45, 1280×720, six builders running | 33.6 s (render pipelines 27.6 s: 69-program table 18.5 s) | 26.5 s (render pipelines 16.8 s, sim worker 7.0 s) | not measured; world draw 10.7/21.7 ms (Swarm) and 14.1/27.6 ms (Adventure) p50/p95, Adventure 157 draws and 124 material switches a frame | Swarm 0.884, Adventure 0.887 | not measured |
| 20 Dec 02:12 | source, hardware Chromium, 1280×720 | 20.6 s | 16.9 s | not measured | not measured | not measured |
| 19 Dec | source c7286c5933 | 28.7 s | 19.3 s | not measured | Swarm 0.877, Adventure 0.944 | not measured |
| 19 Dec | source 143991ae7b | 31.8 s | 30.9 s | not measured | Swarm 0.828, Adventure 0.522 | not measured |
| 15 Dec | packaged 69e076d9ba3c, Foundry through round 6 | not measured | not measured | 20.4 average, 350 ms worst gap | 0.879 | loaded, not timed |

The source rows ran on a machine busy with builders and with different preparation. They show the range and do not show a speedup. The pass line and the loading targets are under [Target](#target).

<a id="measure-flight-first"></a>
## When to measure flight

Use [small checks first](../../docs/AGENT_FAST_LOOP.md#land-a-change). Reuse a representative trace to locate the expensive stage. Verify changed work counts or an isolated case as you build. Reserve the paired flights for a meaningful candidate, a suspected interaction or a performance claim.

Run `npm run flight -- HEAD` for local edits or substitute the starting commit. One game lock covers
both builds, with the source order randomized. Each plays the Swarm and Adventure openings under fire
for 20 seconds apiece on the same hardware GPU and fixed 720 Balanced settings.

Check world seconds per real second and picture age alongside the combined draw rate. A lower p95 gap
helps even on a capped display. The frame table identifies the largest page cost and the reply table
samples worker turns. The page can drain several turns per frame. Earlier builds may lack worker samples.
These are submitted pictures in the openings. Use the round 6 route below for sustained combat.

On Windows, exit 75 means this machine needs room. The flight pair needs 11.5 GiB available including
the reserve, plus Windows commit and disk space. Let one agent run it when the host is ready.
`SF_LOCK_ROOM_WAIT_S=0` skips waiting for memory and keeps the safety limits.

## Reading the fight benchmark

Run `npm run fight` for ordinary Swarm 12. Add `-- --scene=adventure` for the Adventure fight
or `-- --crowd=30` for sustained Swarm pressure. The command runs 300 warmup steps and measures 520.
Use `-- --profile` to see which systems and operations account for the time.

To isolate a hitch, choose one probe. Use `--gc` to correlate pauses with ticks,
`--alloc-profile` for V8 allocation sites, `--alloc-by-system` for approximate heap deltas,
or `--walks` for direct entity list traversals. For a save spike, run
`npm run fight -- --scene=adventure --warm=900 --steps=900 --save-profile --gc`.
The save rows time the synchronous capture and name the expensive sections. Zero captures
means the measured window missed the save. Remove the probes for the speed comparison.

For a before/after comparison append `--source-baseline=<commit>`. The runner captures changed JavaScript under
`src/` once, handles additions, moves and deletions, and randomizes the first side then alternates for three pairs with two seconds between runs.
Use `--rounds=1 --cooldown-ms=0` for a quick comparison. It reports a throughput
ratio only when final state and population agree. Add `--source-modules=src/core/physics.js,src/core/csrGrid.js`
to isolate an edit. Named modules must exist and load on both sides. Both versions share the current runner,
assets, native binaries, fixtures and unchanged files. Keep those fixed for the run. Use a separate process per
test file when checking native physics or AI, since some of those suites install global providers.

- `meanMs`, `p95`, `p99` and `over16` cover worker commands, including reply packing. Compare the final hash and fight census before drawing timing conclusions.
- `wallS` and `measuredSimS` cover the same interval. `simTime` includes setup and warmup. The pressure run calls the wave materializer between steps to replace losses. Its time is in `crowd.topUpMs` and `wallS`. Ordinary wave arrivals still count against their step.
- These measurements exclude drawing and input-to-display latency. A faster refill can dominate the crowded benchmark while leaving frame times nearly unchanged.

## December 19 integration check

Source 143991ae7b, hardware Chromium, Intel 7D45 D3D11, 1280×720, one session. Both doors accepted thrust, produced moving frames and paused. Swarm retired to title. No console warnings or errors. Canvas comparisons suppress the HUD. These are source observations, not retail FPS or physical-phone acceptance.

| Door | Launch | Render pipelines span | Simulation over 20.04 s | Thrust speed |
| --- | ---: | ---: | ---: | ---: |
| Swarm | 31.81 s | 25.2 s | 16.58 s (0.828×) | 10.6 → 193.9 |
| Adventure | 30.86 s | 22.5 s | 10.45 s (0.522×) | 0.3 → 182.4 |

At c7286c5933, the same hardware route with an added HUD frame after each timed window passed movement, pause and Swarm return in both launches. Swarm revealed in 28.67 s (21.4 s pipelines), advanced 17.60 s in 20.06 s (0.877×) and reached 191.2. Adventure revealed in 19.31 s (15.0 s pipelines), advanced 18.93 s in 20.06 s (0.944×) and reached 192.9. No console or page errors. The first probe attempt read a missing adapter before initialization. The later failure frame identified native D3D11, so the probe now allows the renderer to initialize and still strictly verifies the adapter. HUD frames show the Foundry gate competing with the hull and coincident Adventure minimap labels. Use PLAY-GATE and FX-51. Host conditions and preparation differ. These samples do not isolate a speedup.

Adventure still falls behind. Keep authored time scale separate from lost steps. LOAD-16/21/22 should split enumeration, environment, upload, shadows and compile before blaming shader links. Compare retry reuse and replacement-device invalidation. Keep first-use variants ready.

The short Adventure fight profile at 47c9cc3a54 averaged 20.09 ms, p95 32.48 ms, with 109 of 180 steps over 16.7 ms. Physics 4.63 ms includes native solve 0.94 ms. Tactical AI 3.88 ms includes classification 1.37 ms. Flight 1.25 ms. Snapshot packing 0.05 ms. Profiled step timings and transient allocations are diagnostic, not retail cadence or a leak. Prioritize SIM-32–35. A membership-only shortcut loses unstamped deaths and body swaps. Keep the sweep until writers publish those changes. Existing traffic, law and job offsets are already staggered.

## Target

Measure the **retail build** in the desktop shell on the **Core Ultra 7 155U**
with Intel integrated graphics (0x7D45, ANGLE D3D11), AC power, a 1920×1080
60 Hz display, **Balanced**, and the default **720p world raster**. Keep the
drawing-buffer size separate from the content raster. Source Chromium, headless
simulation, frozen stills and a T4 can isolate costs. Only the moving retail route
on this machine answers the laptop question.

**Laptop pass line.** At swarm12 on the default launch, **simStepP99Ms ≤ 16 ms**
and worst rolling ten-second **worldPace ≥ 0.99**. `scripts/engine/read-proof.mjs`
prints those fields from the session report. `src/core/hitchRecorder.js` divides
the worst active tick rate by 60. At full speed the line is 59.4 ticks/s.
During authored slow time, report that raw value and the fraction of requested
game time delivered separately. A steady 0.88× request yields 52.8 ticks/s at
full delivery. The raw reading alone cannot distinguish that case from lost time.

### Foundation frame budget

The [foundation decisions](foundation/FOUNDATION.md) set one working budget for
Balanced on the laptop. In Swarm round 6 and Adventure flight, aim for **60 fps**,
no frame over **100 ms** in two minutes, Play Again under **3 s**, and zero
programs linked or resources uploaded for the first time after reveal on both doors.

| Where the work runs | Foundation budget |
|---|---|
| Main thread | Prepare ≤ 1.5 ms, submit ≤ 5 ms, HUD script + style + paint ≤ 1.5 ms per frame |
| Simulation worker | Complete step p99 ≤ 12 ms, allocation per tick near zero |
| GPU | ≤ 12 ms per frame |

### Playable-flight and headroom goals

The laptop threshold, working budget and finish goals measure different things.
A passing session can still miss the headroom needed for a burst.

| What the player gets | Finish goal |
|---|---|
| A steady picture | 60 fps at authored quality and zero game-caused gaps ≥ 50 ms. The 12-02 reference over 120 s specifies picture interval p50 ≤ 16.7 ms, p95 ≤ 18 ms and p99 ≤ 33.4 ms. |
| A world at the chosen speed | At least 0.99× of requested pace over the worst active ten seconds in Swarm and Adventure. Include game-caused stalls. |
| Immediate control | Physical input to the correct visible result ≤ 50 ms p95 and ≤ 75 ms p99. No lost or repeated press. |
| Simulation headroom | Fixed 60 Hz. At swarm12 the headless goal is ≤ 8 ms p99 and ≤ 33 ms max for the complete step, ≤ 150 KiB allocated per step and ≤ 6 GC pauses per minute. |
| Display headroom | The original 10 ms frame allocation was 1.5 prepare, 4 submission, 1 VFX, 3 UI and feel, 0.5 input and audio. The foundation measures HUD script, style and paint separately. |
| Native raster | Balanced at native 1080 needs ≤ 11 ms GPU per frame before it becomes the default. Preserve explicit player choices. |
| First picture | Every visible body has its authored shape, fit and textures when it first appears. No stand-ins or late shader compilation. The two doors and jump share a planned pop-in check (target, LOAD-36). |
| Loading | A smooth loading movie, title in ≤ 10 s and a new run in ≤ 5 s per [the game](../../design/overhaul/01_THE_GAME.md). No deferred gameplay hitch. |

## Settings and clock today

`src/core/videoSettingsDefaults.js` sets `DEFAULT_WORLD_RESOLUTION` to 720.
`chooseFirstRunPreset` selects Balanced for integrated and unknown GPUs.
Balanced uses `DEFAULT_VIDEO_FRAME_CAP` of 60 and disables dynamic resolution.
High performance and Phone cap at 30. The separate Integrated GPU preset enables
dynamic resolution.

The worker has free-run since 12-13. `src/core/flightPacing.js` sets the
heavy-fight request to 0.88× for at least three hostiles within 900 world units,
eased over 440 ms. `src/core/clock.js` limits catch-up to four steps per turn.
A late display and a late simulation step can cause different failures.
Read the clock named in each historical result before comparing rates.

## What the checks measure

| Reader | Scope and limits |
|---|---|
| `scripts/engine/budget-check.mjs` | Compares allocations, entity walks, systems, AI thinks and projectile hits per tick against `design/program/engine/budget.json`. A counter above 1.10× its recorded row fails. Step and burst milliseconds are advisory. |
| `scripts/engine/read-proof.mjs` | Prints session timing, draw misses and load timeouts. A missing field leaves the corresponding result unknown. |
| `scripts/engine/world-stills.mjs` | The time and gpu modes measure CPU preparation and submission or GPU passes on prepared scenes. They miss first use during movement. |
| `scripts/ui-bench.mjs` | The flight-hud-fight tape times the HUD callback and counts DOM writes and forced layout reads. It isolates part of the HUD budget. |
| `scripts/probe-player-build.mjs` | Measures the two-door route, including reveal, thrust and pause. Record the actual build root and GPU backend. Source flight cadence and retail timings belong to separate samples. |
| `scripts/check-backend.mjs` | Compares a moving round 6 capture with `design/overhaul/backend-budgets.json`. The 11-30 reference at 0db5461353 used the old 30 fps Auto cap. Its tolerances measure regression against that capture. They cannot establish the 60 fps goal. |

`src/render/opaqueStateSort.js` separates program switches, material switches
and distinct lit and effect materials per opaque list. Compare the same pass and
camera. Keep CPU preparation, submission, GPU time, uploads, actual picture gaps
and world pace separate. A lower draw count can still cost more per frame.

## Dated readings

### December 19 two doors in one session

Source 6fe8f0a1ed, 1280x720, hardware Chromium on Intel 0x7D45 via ANGLE D3D11, one session on the shared development laptop. Swarm retired to title before Adventure. These figures locate active faults. They do not establish retail FPS or a speedup over the older run.

| Route | Launch to veil lift | Within that, render pipelines | Simulation before thrust | Control |
|---|---:|---:|---:|---|
| Swarm | 20.03 s | 16.3 s | 17.52 s in 20.03 s | Thrust, first Escape, retire and return worked |
| Adventure | 19.26 s | 14.1 s | 13.43 s in 20.07 s | Thrust and first Escape worked, simulation pace failed |

In Swarm the program table took 9.25 s across 1,212 bindings, 55 programs and 15 issued. The exact submission took 2.41 s. Nested cook times overlap. One item remained at the 500 ms reveal drain. Adventure reported a missing fitted GPU receipt during background admission. Identify which work was still required by the live picture. Never improve this reading by revealing early, moving the same stall to the first turn or discarding a late command.

### 12-14 retail and warm loads

The [foundation baseline](foundation/FOUNDATION.md) records the following on a
quiet machine. The warm replay measurement came after the candidate.

| Build or change | Observation |
|---|---|
| rc-b0918b9f38cb, Swarm | 31.6 fps unprofiled. Frame work 745 ms/s, including draw 359, preparation 150 and DOM HUD 83. Program and material changes took 144 ms/s. About 123 draws/frame used about 120 distinct material/program keys. |
| Same candidate, Adventure | About 32 fps. Worst frame 1.57 s, 103 frames over 100 ms in two minutes, 69,501 buffer uploads/min and 8 program links after reveal. |
| Same candidate, loading | Round 1 took 55 s and Play Again 50 s. |
| After LOAD-4 | Play Again took 2.1–2.8 s. First Continue took 46 s. |

### 12-13 and the preceding night

| When | Build, machine and clock | Reading | Notes |
|---|---|---|---|
| 12-13 04:11 | Retail player bundle, desktop shell, native D3D11, reference laptop, display-driven clock | Swarm veil lifted after **63.7 s**. No thrust, GPU process crash and a “document is not defined” bundle error. | Before the worker boot and free-running clock fixes. Capture director-1213-bundle-electron-hw. |
| 12-13 02:20 | Source headless Chromium, native D3D11, reference laptop, display-driven clock | Swarm veil 58.1 s with 51.6 s in render-pipelines (258 programs), world 0.877×. Warm Adventure veil 21.6 s, world **0.710×, 42.6 Hz of 60**. | Capture director-batch-s-aapgz. |

The owner reported 180–300 s on successful loads. These readings did not reproduce
that combination of executable, save and storage path.

### Source route through 12-12

Adventure, source Chromium on Intel D3D11 in the shared checkout. After fixing the pre-flight link queue and retired batch handling, Launch to veil lift took 66.17 s then 72.13 s. The latter also spent 8.78 s reaching title and 6.27 s from the Adventure chooser to setup. Both accepted thrust. World time advanced 10.37 s in 20.04 s and 14.02 s in 20.10 s. After overlapping desktop actor requests within the existing decode limit, another launch took 62.83 s and advanced 15.38 s in 20.09 s (0.766×). It passed the route smoke check. All three miss the world-speed target and none establishes a repeatable timing improvement. A watchdog timeout and a null indirect texture were separate failures.

The first combined route failed on a ship with no bound mesh after returning from Swarm. With stageOpeningMeshes driving the required queue prefix in slices, the next run reached both doors. The title took 6.90 s. Swarm took 80.63 s after launch at 0.887× in the following sample. Warm Adventure took 30.16 s after launch at 0.763×. Pause worked in each. The warm library gate alone was 1 ms.

On this Swarm launch 70.38 s was inside render-pipelines. The rockPools label includes ship variants. The stage spent 12.67 s issuing work, 1.07 s draining, 0.74 s touching. Of 3,834 subjects, 3,339 were already covered and 226 were linked. 197 of the remaining 269 belonged to SF_CrucibleBoundedWarm. The 7.70 s post-opening pipelines overlapped the 9.07 s census.

On 12 December, a scoped 420-step swarm12 profile at 867823eb10b after 120 warm steps took 24.27 ms median and 59.77 ms p95, with 384 steps over a 16.67 ms frame and about 1,804 KiB allocated per step. This was a loaded host and a headless simulation. A render preset cannot repair that tick. The source-browser Swarm route subsequently took 83.6 s from the real setup button to veil lift on Intel D3D11.

The raw module worker failed at 6% on a bare Three import through the HUD and
residency manager. In the simulation profile, tactical AI averaged 9.34 ms,
including 2.21 ms classification and 1.93 ms sensor batching. An eight-death step
took 155 ms and an arrival took 63 ms.

### Subsequent Swarm and Adventure readings

After grouping colour links for up to eight adjacent leaves per issue, one Launch took 72.16 s including 64.38 s under render-pipelines. Cast decode occupied 8.34 s. Initial colour issue took 9.69 s. The buffer stage took 8.39 s, field stock 6.50 s, rockPools 10.66 s including 8.43 s of issue, and the post pass 8.98 s. Stages overlap. The simultaneous 9.91 s census label says skipped. The size correction and steel pass later saw 79.81 s and 69.05 s respectively. These are individual source runs.

The material correction made the first throw visible and removed 26,278 transferred
asset bytes before HTTP compression with the same texel count.

The integrated Intel D3D11 source run after the Helios seating and graphics lease fixes (director-crossing) went from Swarm through Run over into Adventure. Swarm needed **77.00 s** from Launch to reveal and ran at **0.885×** world speed. Adventure on that warm renderer needed **30.21 s** and ran at **0.965×**. Both accepted thrust and pause. The pilot stayed at (1400, −520) at zero speed through the opening idle sample, nearest edge 49 WU away. A previous attempt had lost the required jump ring's external owner.

After the worker-wait change a cold Adventure-only source run (director-cold-guard) took **65.37 s** from Launch to reveal. It advanced 18.50 s in 20.03 s (0.924×). The current sector occupied 42.14 s, including 25.13 s inside the required picture.

The subsequent Helios traffic check (director-depart) ran concurrently with two headless replay workers. It reached Adventure in 64.28 s, held the pilot still and showed Kessler on first thrust without the ramming warning. **Cadence failed** at 13.20 s in 20.07 s (0.658×).

Swarm spent 45.75 s in live.cook. Of 3,859 rockPools subjects, issue already merged 3,356, skipped 228 ready ones and submitted 275. That took 11.38 s of the group's 13.64 s. Touch took 0.62 s. The remaining issue set includes 195 under SF_CrucibleBoundedWarm. Buffer preparation took 9.35 s with 114 textures. These intervals overlap.

**12 December follow-up.** A later 420-step swarm12 sample after 120 warm ticks on the same Intel 155U measured 18.15 ms median, 34.52 p95, 46.29 p99 and 247 steps over budget. AI averaged 6.33 ms including classification 1.47 and sensor batching 1.25. Physics averaged 4.62 ms. Throws and population changed, and host load varied. In one source run Swarm took 71.75 s to reveal and advanced at 0.882×. Adventure after Swarm took 28.26 s and ran at 0.689×. A cold Adventure run took 66.79 s and ran at 0.484×.

A required Pelican lost its mesh during staging. A later Adventure gate reported
unavailable and then loaded on a subsequent run. In another departure the pilot
entered a truss before they could accelerate.

## 2. Budgets and dated observations

The historical swarm6 headless comparison used a mean of about 7 ms
(AI 1.5, physics 2.2 against Rapier's 0.95, tail 0.5, fields 0.4, rest 2.5)
and p99 ≤ 14 ms as intermediate budgets. Keep the swarm12 goals and laptop
pass line above distinct from this VM comparison.

| Sample | Reading |
|---|---|
| swarm6 headless VM | 17.8 ms mean, p99 46 ms, max 128 ms. Physics 4.5, tactical AI 4.3, reply tail 3.1, fields 1.1, rest 4.8 plus 1.4 untimed. 1.63 MB per tick and 88–124 GC pauses per minute in plain Node. |
| 11-07 main-thread ledger | Draw 15.75 ms, prepare 8.19 ms, setProgram 5.72 ms, 152 draws. Round 12 task 100 ms (49 before draw, 28 inside, 23 after). UI p95 11–18 ms. |
| Earlier GPU comparison | High colour pass 19.8 ms at 1080p. The 2.25× pixel increase with a 1 ms change was CPU-bound at 0.33–0.75 MP. |
| 12-11 composite pass merge | Foundry 1080 GPU capture incomplete under backpressure at 240/240 frames. Composite and total p50 unavailable. |
| 12-11 01:50 native check | Balanced foundry-r12-t300 at 1080 with three builders running. Total p50 15.6 ms (scene 8.95, bloom 0.90, composite 5.74), p95 27.5 ms. |

### CPU frame bench, 2026-12-10

The serial run used 240 frozen frames per still after settling and 30 warmup
frames on the laptop iGPU, Balanced at a 1920×1080 viewport. The earlier
four-browser run shared the CPU and GPU queue and recorded preparation medians
of 4.5–7.9 ms versus 2.0–6.4 ms serially. The table excludes the warmup draws.
Counters held steady within each run. Heap growth after GC was 0 B per frame.
Both rasters used a 1920×1080 drawing buffer. Across launches, foundry-r1-t900
had 82–120 calls and foundry-r12-t300 had 440–596 scene objects.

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

### GPU frame bench, 2026-12-10

Balanced on Intel Graphics via ANGLE D3D11, 1920×1080 display buffer, based on
ba9e86b4f57 with the GPU bench change. One browser at a time, 240 draws per row
after warmup. Values are p50 / p95 GPU milliseconds. Totals sum the timed passes
within each frame before computing percentiles.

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

### Native-default check after bloom sizing and edge AA

Intel iGPU, 1080p display, Balanced, foundry-r12-t300. The 720 raster measured
14.458 ms total p50 and 21.78 ms p95. The 1080 raster measured 13.268 ms p50
and 24.70 ms p95. Both exceeded the 11 ms line. The default stayed at 720.

### Fight HUD tape, 2026-12-10

Headless Chromium at 1920×1080, seeded 600-frame swarm6 tape, six hostiles and
two rocks. Hull, shield, heat, boost and selection changed each frame. Damage
and telegraph events woke floating text and damage arcs. The test discarded
30 warmup frames. Timings cover the HUD callback alone. DOM counts cover the
whole presented interval ending at that callback.

| Run | ui.frame p50/p95 ms | ui.frame mean/max ms | DOM writes/frame mean (p95) | Forced-layout reads/frame mean (p95) |
|---|---|---|---|---|
| 1 | 1.755 / 2.990 | 1.802 / 5.855 | 20.803 (33) | 35.673 (52) |
| 2 | 2.325 / 4.035 | 2.531 / 38.505 | 20.938 (33) | 35.677 (52) |

DOM writes differed by less than 0.7% and layout reads matched. Run 2 included
a 38 ms spike on the shared machine. Bounding rectangle and scroll height reads
accounted for 11,317 and 11,315 calls including warmup, about 18 pairs per frame.
Client width and height each accounted for 21 calls.
