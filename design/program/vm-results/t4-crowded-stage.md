# T4 crowded Foundry stage witness

Date: 2026-12-04
Measured tree: master `8fe5092c8b88251a8c8e196c392abe469e812905` plus only the Electron evidence-profile harness fix `be957c86fb` (the fix now in PR #1210; no production code delta)
Route: `probe-owner-baseline --capture=swarm --start-round=5 --rounds=1 --minutes=3 --skip-planned-death`, one game lock, `SPACEFACE_EVIDENCE_HARDWARE_GPU=1`
Raw evidence copied here: `design/program/vm-results/evidence/crowded-stage-t4-be957/`; originals remain under `.devshots/vm-lanes/crowded-foundry-stage-t4`

## Verdict

On the native T4 path, the crowded Round 5 seam is slow but not terminal: first live/control frame arrived 80.59 s after the seam request. The measured fight then ran at only about 21–22 fps. World pace remained near real time (0.955; worst 10 s 0.85), so this is presentation/main-thread/frame cost, not a simulation freeze.

The concrete pre-control owner is still render pipeline/admission work: boot top delta `gate:render-pipelines` was 53.239 s, menu-scene warm compiled only 19/41 stock bodies in 35.036 s, and live flight created more programs after the veil. The in-fight admission backlog is now concrete too: 23 solid undrawn-at-600 ms bodies at census, mostly `pipelinesPending` or `authoredPending`; asteroid boundary submission episodes averaged 462 frames and payload static-merge compile episodes averaged 498.5 frames.

## Hardware and route

- GPU: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- software: false; tier: discrete
- canvas: 1280x720 in a 1536x864 shell, frame cap/display 60 Hz
- control scheme: helm-assist
- seam: direct round-5 `crucibleLaunch.requestCrucibleRun`, not the ordinary round-1 door

## Timing and stage profile

| Measure | Result |
|---|---:|
| app launch → title | 37.01 s |
| seam request → first live/control | 80.59 s |
| reported app boot → first control | 151.6 s |
| live frames, all | 1804 over 84.4 s, 21.4 fps |
| all-frame p50/p95/p99/max | 49.3 / 67.0 / 133 / 1317 ms |
| clean live frames | 573 over 26.2 s, 21.8 fps |
| clean p50/p95/p99/max | 50.0 / 66.9 / 83.0 / 131.3 ms |
| render p50/p95 | 1.6 / 24.4 ms |
| prepare p50/p95 | 1.6 / 10.6 ms |
| draw p50/p95 | 0 / 13.6 ms |
| world pace / worst 10 s | 0.955 / 0.850 |
| worker complete-step p50 / worst-window p95 / max | 12.6 / 106.3 / 111.6 ms |
| worker reply gap p99 / worst | 406.8 / 459 ms |
| long frames over 50 / over 100 | 70 / 2 |
| peak private memory | 3954 MB total; GPU 1590 MB, tab 2161 MB |

## Scene/admission evidence

- fight census: ships median 9, max 11; entities max 106; draw calls median 92
- ships seen 19; late ships 0; stand-ins 0
- solid undrawn-at-600 census: 23, mostly `pipelinesPending`; two asteroid cases also `authoredPending`
- presented-body hidden-again count: 0
- compile/admission episodes: asteroid `PlaceProp_AuthoredAssetBoundary / submitPipelines` mean 462 frames; payload `sf-static-merge / compile` mean 498.5 frames
- programs: 181 created; 24 after veil/live; 29 on glass
- texture lateness: zero bodies/frames; 1 upload request, 109 uploads
- kills: 11, presentation latency p50 0 ms and wall latency p95 36 ms

## Visual receipt

`evidence/crowded-stage-t4-be957/round-5-start.png` is the first Round 5 boss frame. The ship, boss banner, HUD, radar and arena render; the start position is visually tight against foreground geometry, but this measurement does not prove a camera defect.

## CPU-profile boundary

A follow-up Crucible CPU-profile attempt did not reach the settled crowded fight: the existing player-truth route timed out clicking `#screens .sf-crd-mode[data-ruleset="swarm"]` because the resolved mode tile was not visible. That is a harness route blocker, not a new production conclusion.

The incomplete pre-launch CPU profile is still consistent with the pipeline/admission owner. Over 63.780 s of profiled V8 time before the route failure, `vendor/three.module.js` owned 20.585 s (32.3%) of self time; the largest repeated leaves were `WebGLUniforms` entries at 3.648 s, 2.141 s, 1.700 s and 1.167 s. `src/ui/domInstrumentation.js` owned 2.257 s (3.5%), `src/render/packageCpuDetach.js` 1.115 s (1.7%), and GC only 0.526 s (0.8%). This is launch/warmup evidence, not a settled-fight CPU profile. The `.cpuprofile` and summary are preserved in the evidence directory.

## Software comparison boundary

A matched Electron software-WebGL attempt before the hardware opt-in never reached control in 696 s and remained at the 90% “Lighting the scene” seam. That is separate software-CI evidence, not the T4 result.

## Limits

- This is a short opening/fight window, not a long-session stability run.
- The runner's final `ended` text says `round 1 cleared` even though `start-round=5` and the HUD/arena evidence are Round 5; treat that string as runner wording, while `reachedWave=5` is the useful fact.
- GPU pass timers were not part of this owner-baseline capture.
