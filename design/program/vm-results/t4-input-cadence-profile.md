# T4 CX-005 accepted-presentation cadence trace

Game source: `8fe5092c8b88251a8c8e196c392abe469e812905`  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, Chrome ANGLE/D3D11  
Raw archive: [t4-input-cadence-profile.zip](https://app.devin.ai/attachments/12ae4bdd-0f99-4aaa-be94-93d006cb4b9c/t4-input-cadence-profile.zip)

## Result

The 60 fps cap is not being applied as a 30 fps cap, and the VM/browser compositor is not inherently limited to 30 Hz. A blank-page control in the same native browser and viewport produced median rAF 16.900 ms / 59.17 Hz. In the ordinary Swarm flight, however, accepted world submissions stayed around 24-30 Hz; the completed 200-attempt series in PR #1222 measured 30.62 Hz at the 60 cap.

The bottleneck is the presentation/render-submit path, not simulation, frame-cap debt, or steady-state shader compilation:

| measurement | median |
| --- | ---: |
| whole frame callback | 30.745-33.620 ms |
| frame callback interval | 39.110-42.050 ms |
| presentation phase | 28.010-30.985 ms |
| render phase | 20.385-22.525 ms |
| core HDR scene raster (`bloomScene`) | 10.935-12.030 ms |
| render preparation | 6.460-7.710 ms |
| UI | 3.840-5.150 ms |
| VFX | 3.000-3.295 ms |
| sim frame | 1.735-1.885 ms |

`bloomScene` is the main scene raster into the HDR target, not merely the optional bloom blur chain. The frame is already over one 16.7 ms vsync inside the callback; the measured callback also carries median external/dispatch gaps of roughly 8-12 ms, producing the observed two-vsync-or-worse accepted cadence.

## Load evidence

Across the instrumented baseline window the ordinary Round 1 fight submitted approximately:

- 124.6 draw calls per presented frame;
- 300k triangles per presented frame;
- 2.682 million render-pass pixels per frame, 2.91x the 921,600-pixel 720p screen;
- constant program residency (257 programs at start/end in the tier-1 run), so this was not steady-state program compilation.

The pass-pixel breakdown per frame was 921,600 scene + 921,600 composite + 306,000 bloom downsample + 302,400 bloom upsample + 230,400 weapon distortion.

## Bloom/post diagnostic

Disabling bloom removed the downsample/upsample chains but did not recover 60 Hz or improve the frame: the diagnostic window measured worse/no-better medians (frame callback 36.37 ms, presentation 33.8 ms, core scene raster 13.565 ms). This run still used the offscreen scene/composite route and weapon-distortion pass, and the fight had advanced, so it is not a clean visual-quality proposal. It is enough to rule out the bloom blur chain as the primary owner.

## Harness note

The game code was exactly the source above. The archive includes `input-cadence-probe.patch`, the measurement-only local probe patch used to enable `perfRuntime` render-work/tier-1 counters and collect CDP CPU profiles after the input witness. The measurement checkout was restored afterward. All measured boots completed with zero console errors, page errors, or failed requests. The first profile attempt using the older direct Crucible flight profiler stalled before flight and was killed; it is not evidence.

## Next owner candidates

1. Reduce core scene raster submission cost: 10.9-12.0 ms median CPU-side pass time with ~125 draws / ~300k triangles per frame.
2. Reduce presentation-side preparation and UI/VFX enough to bring the whole callback under 16.7 ms; even a free scene raster would leave the current total near budget.
3. Measure/reduce the median 8-12 ms outside-callback dispatch or compositor cost after the render submit; the blank-page control proves the environment can schedule 59 Hz when the game workload is absent.
