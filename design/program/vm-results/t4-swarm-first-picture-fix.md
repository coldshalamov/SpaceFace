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

## Still unverified

This bounded launch proof ends after first submitted thrust. It does not isolate the deferred broad arena cook's effect on later steady-frame cadence; that remains a separate lane measurement. It also does not re-measure the Tap Again pair.
