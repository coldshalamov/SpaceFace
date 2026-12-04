# T4 retained static-batch geometry pair — idle eviction ownership

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Tape: `design/program/vm-fixtures/reference-round12-seed73311-600.json` (`9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`)
Viewport: fixed 1280x720, device scale 1, high preset, transfer transport
Arms: frozen all-runtime source overlays, exact commits `ada3a8c92df90f5f95fa427f48cd76a37139be32` (baseline) and `fd51404ed37adbb7143e59ecc2d45b0b4148ebfe` (candidate). The isolated source difference is `src/render/staticBatchGeometryCache.js` idle eviction ownership.
Raw evidence kept on VM disk: `.devshots/vm-lanes/t4-retained-ada-fd514/report.json`, arm screenshots, and `.devshots/vm-lanes/t4-retained-ada-fd514.log`

## Verdict

The short same-tape retire/return sequence did **not** exercise the 48-idle eviction bound: both arms report zero static-batch evictions at every capture. It also did not reproduce a missing or incorrectly retained visible hull, Brood chunk, or opening asteroid specimen. At the matched post-fight and second-launch populations, the candidate retained more cache keys but fewer live WebGL geometry objects; because the first active captures landed at different ticks, that geometry difference is not attributed to eviction ownership.

`performance.memory.usedJSHeapSize` below is Chromium's broader JS heap estimate, not OS process memory. `renderer.info.memory.geometries` is the live WebGL geometry-object count and is reported separately from cache keys.

| capture | arm | tick | live entities | asteroids / ships / wrecks | WebGL geometries | cache keys (admissions/hits/evictions) | JS heap MB |
|---|---|---:|---:|---|---:|---|---:|
| first active | baseline | 239 | 56 | 26 / 10 / 0 | 2365 | 36 (36/12/0) | 484.81 |
| first active | candidate | 97 | 45 | 19 / 6 / 0 | 2086 | 27 (27/12/0) | 622.61 |
| post-fight active | baseline | 781 | 95 | 46 / 15 / 13 | 2393 | 39 (39/24/0) | 543.83 |
| post-fight active | candidate | 765 | 96 | 46 / 15 / 13 | 2122 | 45 (45/27/0) | 513.18 |
| after title return | baseline | 878 | 79 | 46 / 15 / 12 | 2427 | 54 (54/36/0) | 596.35 |
| after title return | candidate | 852 | 79 | 46 / 15 / 12 | 2137 | 60 (60/39/0) | 556.68 |
| second launch active | baseline | 101 | 45 | 19 / 6 / 0 | 2243 | 57 (57/81/0) | 725.63 |
| second launch active | candidate | 106 | 45 | 19 / 6 / 0 | 2146 | 63 (63/81/0) | 701.25 |

Population is matched where the tape workload is matched: post-fight rows have 46 asteroids, 15 ships, 13 wrecks in both arms; second-launch rows have 19 asteroids, 6 ships, and no wrecks in both arms. The first-active rows are evidence of the first captured picture only, not an equal-workload comparison, because the asynchronous read landed at tick 239 in baseline and tick 97 in candidate.

## Object continuity census

Scene-object substring census at the matched second launch:

| arm | meshes | visible meshes | hull-marked | Brood-marked | asteroid-marked |
|---|---:|---:|---:|---:|---:|
| baseline | 2101 | 1013 | 710 | 43 | 49 |
| candidate | 2016 | 932 | 709 | 43 | 50 |

No new late, vanished, or incorrectly retained hull, Brood chunk, or opening asteroid specimen was identified by the census or the matched arm screenshots. The census is a broad object-name/userData substring census, not proof that every individual subtree is the same object instance.

## Match and timing context

Both arms used the real backend `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. All 161 recorded inputs were applied in both arms. The deterministic comparison hash is identical (`7bce5a54d500727385754299490a432b468fadc589cf9133aad677f52bc723e7`), census matches, and observed art responses match exactly.

Timing was not the purpose of this pair and is not a production performance claim. Baseline had 10.205 world submissions/s, 0.785 world pace, and 203.3/401.0 ms p95/p99 submission gaps; candidate had 12.059/s, 0.7135 pace, and 166.7/396.9 ms gaps. Capture and retirement probing are inside the measured route.

## Owner boundary

This route is too short to validate the intended 48-idle reclamation: idle keys never visibly exceeded the bound and eviction count stayed zero in both arms. It does rule out a gross same-route visual continuity regression in the candidate, but it does not prove the owner fixture's 96-retire/48-reclaim behavior in native flight. A longer wave-retirement sequence is needed only if this cache owner still lacks native evidence.
