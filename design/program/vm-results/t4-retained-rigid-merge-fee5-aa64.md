# T4 retained rigid-merge geometry pair — eviction ownership

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Tape: `design/program/vm-fixtures/reference-round12-seed73311-600.json` (`9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`)
Viewport: fixed 1280x720, device scale 1, high preset, transfer transport
Arms: frozen all-runtime source overlays, exact commits `fee5bc8000a3855560570d817043b1f43f97871e` (baseline) and `aa64d0ff9ed570042dea7dc2f8896e970049ec32` (candidate). The isolated production difference is cached rigid merged-geometry eviction ownership.
Raw evidence kept on VM disk: `.devshots/vm-lanes/t4-retained-fee5-aa64/report.json`, arm screenshots, and `.devshots/vm-lanes/t4-retained-fee5-aa64.log`

## Verdict

The short native 720p retire/return sequence did **not** hit the 128-key rigid-merge cache eviction limit in either arm: rigid-merge cache size reached 53 and evictions stayed zero. It therefore does not natively reproduce the direct stub-GL witness's one-geometry/four-buffer retirement release. The candidate did show fewer live WebGL geometry objects after title return and second launch at matched live population, with identical visible opening frames and no detected late, vanished, or incorrectly retained hull, Brood chunk, or opening asteroid specimen.

`performance.memory.usedJSHeapSize` below is Chromium's broader JS heap estimate, not OS process memory. `renderer.info.memory.geometries` is the live WebGL geometry-object count and is reported separately from cache keys.

| capture | arm | tick | live entities | asteroids / ships / wrecks | WebGL geometries | rigid-merge keys (builds/hits/evictions) | static-batch keys | JS heap MB |
|---|---|---:|---:|---|---:|---|---:|---:|
| first active | baseline | 98 | 45 | 19 / 6 / 0 | 2336 | 39 (39/139/0) | 31 | 561.90 |
| first active | candidate | 306 | 56 | 26 / 10 / 0 | 2107 | 39 (39/139/0) | 30 | 452.81 |
| post-fight active | baseline | 805 | 97 | 46 / 15 / 13 | 2376 | 39 (39/141/0) | 39 | 626.54 |
| post-fight active | candidate | 816 | 97 | 46 / 15 / 13 | 2127 | 39 (39/141/0) | 36 | 488.80 |
| after title return | baseline | 909 | 79 | 46 / 15 / 12 | 2418 | 53 (53/227/0) | 54 | 703.15 |
| after title return | candidate | 897 | 79 | 46 / 15 / 12 | 2160 | 53 (53/233/0) | 54 | 560.65 |
| second launch active | baseline | 151 | 45 | 19 / 6 / 0 | 2224 | 53 (53/238/0) | 57 | 630.99 |
| second launch active | candidate | 154 | 45 | 19 / 6 / 0 | 2131 | 53 (53/238/0) | 57 | 602.11 |

Population is matched where the tape workload is matched: post-fight rows have 46 asteroids, 15 ships, 13 wrecks in both arms; second-launch rows have 19 asteroids, 6 ships, and no wrecks in both arms. First-active rows are first-picture evidence only, not equal-workload comparison, because the asynchronous read landed at tick 98 in baseline and tick 306 in candidate.

## Visual-object continuity

At matched second-launch population, the broad scene-object substring census changed from 2144 meshes / 713 hull-marked / 43 Brood-marked / 50 asteroid-marked objects in baseline to 863 / 214 / 6 / 49 in candidate. This is not evidence of a visible loss: the matched `baseline-second.png` and `candidate-second.png` opening frames are visually the same uncovered Round 12 scene with the player ship, turret pickup, hall geometry, HUD, minimap contacts, and no missing opening specimen apparent. The object-count difference is consistent with different retained hidden/scene-object ownership after teardown, but this harness does not classify each hidden object root.

No new late, vanished, or incorrectly retained visible hull, Brood chunk, or opening asteroid specimen was identified in the matched active, title-return, or second-launch screenshots/census.

## Match and timing context

Both arms used the real backend `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. All 161 recorded inputs were applied in both arms. The deterministic comparison hash is identical (`7bce5a54d500727385754299490a432b468fadc589cf9133aad677f52bc723e7`), census matches, and observed art responses match exactly.

Timing was not the purpose of this pair and is not a production performance claim. Baseline had 12.064 world submissions/s, 0.7493 world pace, and 146.2/273.2 ms p95/p99 submission gaps; candidate had 9.015/s, 0.6628 pace, and 191.4/369.3 ms gaps. Capture and retirement probing are inside the measured route, so this does not indict the candidate owner without a separate cadence trial.

## Owner boundary

The candidate lowered retained live WebGL geometry objects after title return (2418→2160, -258) and at matched second launch (2224→2131, -93), while rigid-merge cache keys and hit counts remained equal and no eviction fired. This is consistent with changed ownership/disposal timing but does not prove the 128-key eviction path in native flight. A longer or artificially fuller native route is needed only if the exact eviction-release behavior still lacks in-game evidence.
