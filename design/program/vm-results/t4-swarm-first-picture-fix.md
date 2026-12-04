# T4 Swarm first-picture cold launch validation

Measured source: `3300682393a51947dff1cb185aeec3157b710e0a` (`Enable Swarm first-picture lift` branch, two commits over base).

Base: `8fe5092c8b88251a8c8e196c392abe469e812905`.

Route: ordinary 1280x720 New Game launch on native Windows/Tesla T4 Chrome, ANGLE D3D11 (`NVIDIA Tesla T4 ... Direct3D11 vs_5_0 ps_5_0, D3D11`), one game lock, 6 s title dwell and 4 s setup dwell. Label: `t4-swarm-first-picture-fix`.

## Result

The measured default-on first-picture lift completes the ordinary cold route:

| receipt | result |
|---|---:|
| launch click to flight/reveal frame | 21.023 s |
| launch click to first submitted thrust | 21.440 s |
| first submitted thrust movement | 1.266 WU |
| first submitted thrust speed | 20.947 WU/s |
| console/page/request errors | 0/0/0 |

Prior clean-master cold baseline from `t4-foundry-cold-current-a` measured first accepted thrust at 47.854 s and first flight frame at 46.359 s. The matched comparison is **26.414 s faster to first submitted thrust** on this VM run.

The first controlled frame passes the ordinary pre-input landmark probes at 1280x720: gatehouse, press throat, throwables, and hearth rim all PASS. The saved frame shows the player ship, opening HUD, radar, lane/rope cues, and first wave warning without console, page, or request failures.

![First controlled frame](artifacts/t4-swarm-first-picture-fix/02-swarm-reveal.png)

## Admission repair covered by this validation

The first candidate failed strict exact-picture admission on `asteroid:311/PlaceProp_AuthoredAssetBoundary` with:

```text
pipeline=true, residency=true, exactTarget=false, touch=no-selected-color-draw
```

That root was not a missing authored prop: its visible leaves had been claimed by the instance pool, so the root no longer had a direct colour draw left for the publish touch. The source change treats this existing pool-backed shape as covered by the scene-level instanced admission while still failing closed when a direct colour drawable remains. The diagnostic retains the failed leg and entity/root when a genuine admission failure occurs.

## Evidence files

- [raw probe report](artifacts/t4-swarm-first-picture-fix/report.json)
- [native smoke trace](artifacts/t4-swarm-first-picture-fix/smoke-trace.log)
- [first controlled frame](artifacts/t4-swarm-first-picture-fix/02-swarm-reveal.png)

## Deferred-tail cadence check

Two additional ordinary native 720p two-door cadence runs compared the same candidate as written (`swarmFirstPicture` default on) with a one-line diagnostic force-off of that default. The force-off run is a pacing control, not a second product candidate. Both runs completed the ordinary flight, thrust, pause, and Swarm run-over checks with zero console/page/request errors.

Swarm veil lift in these runs was 20.892 s with the lift on and 35.031 s with the lift forced off. The deferred broad arena cook does cost transient early-flight cadence:

| Swarm 20 s window | lift on | diagnostic force-off |
|---|---:|---:|
| accepted world submissions | 1041 | 1170 |
| mean accepted submission rate | 52.05/s | 58.50/s |
| interval p50 | 16.95 ms | 16.71 ms |
| interval p95 | 30.33 ms | 19.88 ms |
| interval p99 | 70.21 ms | 27.25 ms |
| interval max | 149.4 ms | 126.0 ms |
| long animation/task rows | 5 | 1 |
| worker steps over 8 ms budget | 41 | 18 |
| sim advanced | 19.57 s in 21.39 wall s (0.915x) | 20.12 s in 20.10 wall s (1.001x) |

The cost is therefore not a halving of the 60 Hz cap, but it is a real tail of 30-150 ms accepted-presentation intervals while `startupGpuResidency` drains. The first controlled pictures still pass visual review in both arms.

![Lift-on early flight](artifacts/t4-swarm-first-picture-cadence/02-swarm-flight-on.png)

![Force-off early flight](artifacts/t4-swarm-first-picture-cadence/02-swarm-flight-force-off.png)

Cadence evidence files:

- [lift-on raw report](artifacts/t4-swarm-first-picture-cadence/report-on.json)
- [lift-on smoke trace](artifacts/t4-swarm-first-picture-cadence/smoke-on.log)
- [force-off raw report](artifacts/t4-swarm-first-picture-cadence/report-force-off.json)
- [force-off smoke trace](artifacts/t4-swarm-first-picture-cadence/smoke-force-off.log)

## Present-paced tail experiment: rejected

One narrow follow-up candidate (`5d3cd16afbe51894ed3f8225cf5e13bc340c21ea`) passed the deferred tail the same present-aware `yieldAndFlushLiveSectorGpu` pacing helper used by the loading cook. The matched native Swarm window got materially worse, so the candidate was reverted by `34d578c06145a369a47ff2db75194210aa1c0b46` and is not part of the shipping recommendation:

| Swarm 20 s window | unpaced tail | present-paced tail experiment |
|---|---:|---:|
| accepted world submissions | 1041 | 896 |
| mean accepted submission rate | 52.05/s | 44.80/s |
| interval p50 | 16.95 ms | 18.48 ms |
| interval p95 | 30.33 ms | 40.15 ms |
| interval p99 | 70.21 ms | 121.80 ms |
| interval max | 149.4 ms | 163.2 ms |
| sim advanced | 19.57 s in 21.39 wall s (0.915x) | 18.38 s in 20.13 wall s (0.913x) |

The likely mechanism is starvation rather than reduced work: waiting for whole presents makes the broad tail drain later, so more of it is still active inside the measured first-flight window. The evidence does not justify shipping that pacing change.

![Present-paced tail experiment early flight](artifacts/t4-swarm-first-picture-cadence/02-swarm-flight-tail-paced.png)

Experiment evidence files:

- [present-paced raw report](artifacts/t4-swarm-first-picture-cadence/report-tail-paced.json)
- [present-paced smoke trace](artifacts/t4-swarm-first-picture-cadence/smoke-tail-paced.log)

## Still unverified

The Tap Again pair was not re-measured. The mobile/software-GL consequence of the deferred tail is not covered by these native T4 desktop-route runs.
