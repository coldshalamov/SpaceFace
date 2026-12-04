# T4 cold launch asset-bank check

Measured source: `1b0bf36c1f5859a6d93d68d490f7dfaf7caee626`.

Route: ordinary title -> Swarm setup -> Foundry Round 1, 6 s title dwell and 4 s setup dwell, 1280x720, one game lock, native Windows/T4 Chrome using `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`.

Command shape for each run:

```text
node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --swarm-launch-only --chromium-hardware --title-dwell-ms=6000 --setup-dwell-ms=4000 --label=<run-label>
```

## Result

Both runs reached submitted thrust with zero console, page, and failed-request errors. I opened both saved first controlled frames: the player hull is present and textured, the Foundry floor/gatehouse/press/hearth/throwables are textured, and I do not see a black, missing, or obviously wrong-material package. No missing package is named because none was witnessed.

| run | first flight frame after click | first playable frame after click | first uncovered world picture after click | first submitted thrust after click | console/page/request errors |
|---|---:|---:|---:|---:|---:|
| `t4-cold-bank-1b0bf36c1f5-c` | 26.881 s | 26.969 s | 29.755 s | 30.010 s | 0/0/0 |
| `t4-cold-bank-1b0bf36c1f5-d` | 24.812 s | 24.905 s | 28.440 s | 29.360 s | 0/0/0 |

Comparison with the #1233 validation (`21.023 s` to reveal, `21.440 s` to first submitted thrust):

| run | reveal delta vs #1233 | first-thrust delta vs #1233 |
|---|---:|---:|
| `c` | +8.732 s | +8.570 s |
| `d` | +7.417 s | +7.920 s |

This is a current-master measurement, not attribution to the asset bank alone: the same master also carries the other merged Codex/render/gameplay work.

## Stage timers

The current exact-first-picture route records the rock-pool leg as `live.swarmFirstPictureRockPools`; there is no separate `cook.rockPools` row in these ledgers.

| stage | run c | run d |
|---|---:|---:|
| `render-pipelines` gate | 25.294 s | 23.122 s |
| `exact.current-sector` | 25.292 s | 23.120 s |
| `live.swarmFirstPicture` | 23.325 s | 21.094 s |
| `live.swarmFirstPictureRockPools` | 8.633 s | 8.622 s |
| `live.foundryFlightReserve` | 9.105 s | 6.843 s |
| `exact.residency` | 0.000 s | 0.000 s |

Flight reserve membership was complete in both runs: 41/41 wave targets staged and 12/12 ship targets staged, with zero missing. Run c retained 1 stock row and run d retained 2.

Actual dwells were 6.003/4.001 s in run c and 6.017/4.001 s in run d.

## Visual inspection

Run c first controlled frame:

![run c first controlled frame](artifacts/t4-cold-bank-1b0bf36c1f5/c/02-swarm-reveal.png)

Run d first controlled frame:

![run d first controlled frame](artifacts/t4-cold-bank-1b0bf36c1f5/d/02-swarm-reveal.png)

Both ordinary first-screen landmark checks passed: gatehouse, press throat, throwables, and hearth rim. The frames show the textured Kestrel/player hull, textured floor and stone/metal structures, lit gatehouse stripes, orange press/hearth elements, HUD, radar, and threat labels. No asset-bank visual regression is evidenced in these two frames.

## Evidence files

- Run c: [raw report](artifacts/t4-cold-bank-1b0bf36c1f5/c/report.json), [smoke trace](artifacts/t4-cold-bank-1b0bf36c1f5/c/smoke-trace.log), [first controlled frame](artifacts/t4-cold-bank-1b0bf36c1f5/c/02-swarm-reveal.png)
- Run d: [raw report](artifacts/t4-cold-bank-1b0bf36c1f5/d/report.json), [smoke trace](artifacts/t4-cold-bank-1b0bf36c1f5/d/smoke-trace.log), [first controlled frame](artifacts/t4-cold-bank-1b0bf36c1f5/d/02-swarm-reveal.png)

## Caveats

- Two samples only; the c/d spread is 0.650 s to first submitted thrust.
- The input acceptance after reveal remains fast in wall terms but slower than the earlier 87 ms dispatch/82 ms motion pair: run c was 43 ms reveal-to-input-dispatch and 212 ms input-to-motion-submission; run d was 64 ms and 239 ms.
- `live.pendingPipelines` in run c timed out once while overlapped with other first-picture work, but the exact picture, first frame, landmarks, control receipt, and console-error checks all passed.
