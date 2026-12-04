# Input presentation CPU attribution — Windows T4

Measured source: `8fe5092c8b88251a8c8e196c392abe469e812905`.
Route: ordinary native Windows/T4 Chrome ANGLE D3D11 Swarm input-cadence profile at 1280x720 under one game lock. The embedded V8 CPU profile covers 10.0 s of the same Round 1 measurement used for `t4-input-cadence-profile.md`. This is attribution evidence, not a new latency trial.

## Player-visible meaning

There is no single small JavaScript leak whose removal explains the 30 Hz accepted-presentation cadence. The main-thread frame is a broad composition of scene raster/draw submission, render preparation, HUD, VFX, and simulation application. Profiler overhead also slows the sampled run, so use the distribution inside the callback rather than these absolute frame times as a cadence claim.

## Profile facts

- 231 frame callbacks in 10.0 s while profiling (23.0/s under profiler overhead).
- Callback time: median 34.4 ms, p95 46.1 ms, max 130.4 ms.
- GC is not the owner: about 0.08 ms/frame inside callbacks and 0.02 ms/frame outside.
- Work outside the frame callback is dominated by unattributed `(program)` native/browser time at 6.69 ms per frame. This is a measurement boundary, not proof of a compositor or GPU owner.

Inclusive callback slices per frame:

| slice | median/all-frame cost | share of callback |
|---|---:|---:|
| whole callback | 34.34 ms | 100% |
| presentation render update | 30.78 ms | 89.6% |
| draw prepared frame | 14.60 ms | 42.5% |
| bloom render route | 12.82 ms | 37.3% |
| core scene raster | 12.12 ms | 35.3% |
| render `prepareFrame` | 7.26 ms | 21.1% |
| HUD/UI update | 4.93 ms | 14.4% |
| VFX update | 3.12 ms | 9.1% |
| simulation application | 2.17 ms | 6.3% |

Inside the core scene raster, `renderObjects` is 9.07 ms/frame and `WebGLRenderer.renderBufferDirect` 7.02 ms/frame. `setProgram` accounts for 5.53 ms/frame inclusive. By self time, `vendor/three.module.js` is the largest file at 8.57 ms/frame, with `vendor/three.core.js` another 2.13 ms/frame. Scene traversal and matrix maintenance are real but secondary: `projectObject` is 2.27 ms/frame inclusive and presented matrix updates are 1.40 ms/frame.

## What this rules out

- Not a GC hitch pattern.
- Not simulation alone.
- Not one HUD widget alone.
- Not a single VFX owner. The `npcJobLiveUpdate` frame in the profile is the monkey-patched wrapper around the whole VFX update, not evidence that NPC job signatures themselves cost 3.12 ms/frame.
- Not proof that the draw guard itself costs 8.62 ms/frame. `unreadyDrawGuard` wraps the real `renderBufferDirect`; most of that inclusive time is the actual draw/program/uniform submission beneath it. Its own self time is about 0.79 ms/frame, meaningful but not the primary owner.

## Decision consequence

The next implementation should not be another rendering-mode toggle. Packed HDR, exact presented-program selection, and scene MSAA were already falsified as cadence fixes. This CPU attribution says the worthwhile implementation owner is structural reduction of per-frame draw/uniform/matrix work or a separately proven HUD/VFX slice. Any candidate needs the same matched input-cadence measurement before it can be called a shipping optimization.

## Artifacts

CPU profile and frame analysis: https://app.devin.ai/attachments/ebb36822-8b4b-4c79-9ae8-2f0be54cb797/t4-input-cpu-attribution.zip
