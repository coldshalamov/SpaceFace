# CX-001: 60 fps in Swarm round 20 and crowded Helios on the owner's laptop, preset Low, with nothing dumber

Chunk: A · Wave 2 (after CX-006/007) · Conflicts: CX-002 (both touch the renderer: run sequentially or split by file)

## The truth today (measured 2026-12-01)
The owner's laptop: Intel Core Ultra 7 155U, Intel integrated graphics (ANGLE D3D11), 14 cores, 31.5 GB RAM, a 60 Hz
display. The Auto quality policy picks preset **Low** with a **fixed 30 fps cadence** on integrated GPUs
(`autoPresentationCapFor` in `src/render/adaptiveQuality.js`; `src/core/presentationRunner.js` around lines 1688-1698).
The game holds 30. The bar in `01_THE_GAME.md` §8.5 is **60** in Swarm round 20 and in crowded Helios.

## Method (the A-list way, never by removing things)
Read `design/overhaul/10_ENGINE.md`, `19_PERFORMANCE_EXECUTION_GUIDE.md`, `23_BACKEND_PROGRAM.md` and
`28_PERFORMANCE_TARGETS.md` first.
1. **Profile both loads at an uncapped frame rate.** Add a dev flag `?uncap=1` that removes the 30 cap for
   measurement only. Use Swarm round 20 (CX-007 bot, seed 73311) and Helios at peak traffic. Produce:
   - a CPU flame profile (main thread and sim worker);
   - GPU frame timings (`EXT_disjoint_timer_query_webgl2`, or WebGPU timestamp queries if the renderer has a WebGPU
     path);
   - draw calls, programs, triangles, texture bytes, and per-pass time.
2. **Rank the costs.** Fix the top three, one commit each, re-measuring after each. Expected wins, in the order to
   test them:
   - instancing every repeated prop and debris body (one draw per material);
   - shadow cascades sized for a top-down camera (one cascade, a tight frustum);
   - the post chain at half resolution, with the bloom mip chain built by downsample/upsample (never a blur blob);
   - culling: a frustum plus distance cull for particles and decals;
   - CPU: no per-frame allocation in the render loop, and shared spatial queries.
   - Then merge or finish PR #1139 (CX-003) for the sim worker.
3. **When the uncapped p95 frame time is at or below 15.5 ms** in both scenes, change `autoPresentationCapFor` so
   integrated GPUs get 60 when the boot probe (a 3 s warm-up render of the title scene) measures p95 ≤ 13 ms. Pick
   this ONCE at boot. Never switch during play (the owner's rule).

## Targets
| Target | Measure |
|---|---|
| Swarm round 20, 50+ bodies: p95 ≤ 16.7 ms, p99 ≤ 20 ms over 120 s | `probe-owner-baseline --capture=swarm --start-round=20` frame-pacing lines |
| Crowded Helios: p95 ≤ 16.7 ms over 120 s | the Adventure capture at the Helios approach |
| No look loss: frames of both scenes at the same camera before and after, side by side in the receipt. The lead must not be able to say which is cheaper. | the filmstrip |
| `npm run check:sim` unchanged | sha256 |

## Don'ts
- Never lower the particle count, shadow quality, render scale or entity count to hit the number (R14).
- Never add runtime dynamic resolution or a quality governor that changes mid-play (owner rule).
- Never trade smoothness for load time (R27). Prewarm everything you introduce.

## Lead note (2026-12-01 evening): the sim worker is part of the 60 fps problem
Pro's measurements (CX-003): the sim costs 12.3 ms per tick (Swarm r20) and 16.8 ms per tick (busy Adventure) of CPU
on the owner's laptop, a 15 W Core Ultra 7 155U. Busy Adventure exceeds the 16.67 ms budget of a 60 Hz step, so the
worker falls behind. Two consequences for this plan:
1. Profile **both** threads, and record the worker's per-tick time in the same capture as the frame times.
2. CX-003's targets (≤ 8 and ≤ 7 ms per tick) are prerequisites for an honest 60. Run CX-003 first, or in parallel on
   separate files.

## The frame budget, decided (60 fps on the owner's laptop at preset Low; every plan's feature must fit its line)
| Owner | CPU (main) | CPU (sim worker) | GPU |
|---|---:|---:|---:|
| Sim step (CX-003) | — | ≤ 7 ms (Swarm r20), ≤ 8 ms (busy Adventure) | — |
| Snapshot apply + interpolation | ≤ 1.5 ms | — | — |
| Scene update (transforms, instancing, culling) | ≤ 2.5 ms | — | — |
| Opaque world (ships, rocks, arena, stations) | — | — | ≤ 6.5 ms |
| Lights and shadows (one shadowed key + the pool) | — | — | ≤ 2.0 ms |
| Effects (CX-135; ≤ 1,500 particles, ≤ 40 draws) | ≤ 0.8 ms | — | ≤ 2.0 ms |
| Post (tonemap, mip bloom at half-res, the lens when active) | — | — | ≤ 1.5 ms |
| Sky and backdrop (CX-088) | — | — | ≤ 0.5 ms |
| HUD and UI (DOM; no per-frame layout) | ≤ 1.0 ms | — | ≤ 0.3 ms |
| Audio mixing | ≤ 0.5 ms | — | — |
| Headroom (GC, spikes) | ≥ 2.5 ms | ≥ 8 ms | ≥ 3.5 ms |
| **Total** | ≤ 8.8 ms of 16.7 | ≤ 8 ms of 16.7 | ≤ 13.2 ms of 16.7 |

A feature that does not fit its owner's line ships only after another line is reduced by the same amount (measured).
The owner performance overlay (CX-082) shows these lines live.
