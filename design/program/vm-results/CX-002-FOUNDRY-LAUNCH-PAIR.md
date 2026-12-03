# CX-002 Foundry cold-launch pair — VM lane 1 result

Measured 2026-12-03 on the lane-1 Windows VM.

## Verdict

Dormant-leaf shader grouping **did not improve the player-visible cold critical path** on this VM. Across three matched dwell pairs, mean Launch → first controlled submitted thrust changed from **56.88 s baseline** to **57.58 s candidate** (703 ms). The shader cohort itself improved sharply: compile calls fell from **314** to **40.7**; minted programs were essentially unchanged (**32.3** vs **33.3**) and first-use programs stayed in the same band (**65** vs **66.3**). The remaining longest stage is still **render-pipelines / exact current-sector cook**, dominated by the live Foundry cook and its flight-reserve staging rather than the grouped dormant-leaf compile cohort.

## Controlled setup

| Field | Value |
|---|---|
| Baseline | `372b72acf163f892db64c78b4ceed86fba8d010b` |
| Candidate | `f135badfa38bb4383b470c128f7dc2bfa99ee333` |
| Route | ordinary title → Swarm setup → Launch round 1, Madame Kiln's Foundry |
| Resolution | 1280 × 720 |
| GPU / driver | NVIDIA Tesla T4, 15 GiB, NVIDIA GRID 596.86 |
| Renderer | ANGLE (NVIDIA Tesla T4 Direct3D11 vs_5_0 ps_5_0, D3D11), headless Chromium hardware WebGL |
| Input | Playwright trusted click on Launch round 1, then KeyW |
| Cache/profile | fresh disposable browser profile per run; same settings in both arms |
| Matched dwell | 6 s title, 4 s setup; pair order alternated baseline/candidate |

## Matched dwell results

| Pair | Arm | Dwell | First picture | Reveal | First control | Compile calls | Minted programs | First-use programs |
|---|---|---|---:|---:|---:|---:|---:|---:|
| 1 | baseline | 6 s title + 4 s setup | 52.60 s | 53.81 s | 55.57 s | 313 | 39 | 66 |
| 1 | candidate | 6 s title + 4 s setup | 52.74 s | 53.98 s | 55.41 s | 42 | 26 | 63 |
| 2 | candidate | 6 s title + 4 s setup | 54.73 s | 56.08 s | 57.87 s | 38 | 38 | 72 |
| 2 | baseline | 6 s title + 4 s setup | 53.29 s | 54.56 s | 56.65 s | 313 | 34 | 63 |
| 3 | baseline | 6 s title + 4 s setup | 55.30 s | 56.70 s | 58.41 s | 316 | 24 | 66 |
| 3 | candidate | 6 s title + 4 s setup | 56.50 s | 57.69 s | 59.46 s | 42 | 36 | 64 |
| immediate | baseline | immediate | 66.72 s | 68.02 s | 69.56 s | 309 | 26 | 69 |
| immediate | candidate | immediate | 56.52 s | 57.87 s | 59.51 s | 39 | 21 | 64 |

Means over the three dwell pairs; deltas are candidate − baseline.

| Metric | Baseline mean | Candidate mean | Delta | Baseline values vs candidate values, s |
|---|---:|---:|---:|---|
| Launch → first controlled thrust | 56.88 s | 57.58 s | 703 ms | 55.6/56.7/58.4 vs 55.4/57.9/59.5 |
| Launch → reveal | 55.02 s | 55.91 s | 895 ms | 53.8/54.6/56.7 vs 54.0/56.1/57.7 |
| Launch → first playable picture | 53.73 s | 54.65 s | 926 ms | 52.6/53.3/55.3 vs 52.7/54.7/56.5 |
| cook.touchCompile | 13.57 s | 12.60 s | -971 ms | 12.8/13.8/14.1 vs 11.7/12.4/13.8 |
| exact.current-sector | 50.30 s | 51.14 s | 841 ms | 49.0/50.0/51.9 vs 49.4/51.2/52.8 |
| live.cook | 42.11 s | 41.83 s | -280 ms | 41.4/42.3/42.6 vs 41.0/42.0/42.6 |
| live.foundryFlightReserve | 27.57 s | 28.85 s | 1.27 s | 26.3/27.5/29.0 vs 26.7/29.9/29.9 |

| Shader count | Baseline mean | Candidate mean | Delta | Values baseline vs candidate |
|---|---:|---:|---:|---|
| cook.touch subjects / compile issues | 392.7 | 379.7 | -13 | 392/393/393 vs 353/393/393 |
| compile calls | 314 | 40.7 | -273.3 | 313/313/316 vs 38/42/42 |
| programs minted | 32.3 | 33.3 | 1 | 24/34/39 vs 26/36/38 |
| first-use programs | 65 | 66.3 | 1.3 | 63/66/66 vs 63/64/72 |

## Stage placement

| Run | Authored visuals gate | Render-pipelines gate | GPU resources gate | exact.current-sector | live.cook | live.foundryFlightReserve |
|---|---:|---:|---:|---:|---:|---:|
| cx002-p1-baseline-dwell | 441 ms | 50.27 s | 30 ms | 48.97 s | 41.42 s | 26.26 s |
| cx002-p1-candidate-dwell | 551 ms | 50.69 s | 25 ms | 49.43 s | 40.97 s | 26.75 s |
| cx002-p2-candidate-dwell | 453 ms | 52.85 s | 33 ms | 51.23 s | 42.56 s | 29.94 s |
| cx002-p2-baseline-dwell | 244 ms | 51.35 s | 30 ms | 50.04 s | 42.31 s | 27.52 s |
| cx002-p3-baseline-dwell | 358 ms | 53.20 s | 29 ms | 51.90 s | 42.61 s | 28.95 s |
| cx002-p3-candidate-dwell | 532 ms | 54.21 s | 28 ms | 52.76 s | 41.97 s | 29.86 s |

The outer wall-clock stage is render-pipelines. Inside the cook ledger, exact current-sector admission is the long pole; live.cook and live.foundryFlightReserve account for most of it. The candidate's compile-call reduction is real but overlaps with work that still keeps the shell closed.

## Immediate-click pair

| Arm | First picture | Reveal | First control | Compile calls | Minted programs |
|---|---:|---:|---:|---:|---:|
| baseline | 66.72 s | 68.02 s | 69.56 s | 309 | 26 |
| candidate | 56.52 s | 57.87 s | 59.51 s | 39 | 21 |

## First playable frame inspection

Every valid run produced a 1280 × 720 Foundry frame with the player present and the probe's landmark check passing: gatehouse PASS, press throat PASS, throwables PASS, hearth rim PASS. No missing actor or surface was detected by the route probe.

## Required upstream compatibility repairs

The exact upstream SHAs did not boot unaided. Both arms used the same local compatibility repairs, so arm-to-arm comparison remains matched, but absolute results are for the repaired tree:

- added identical compatibility shims for missing `src/audio/massAwareSound.js`, `src/core/pickupKind.js`, and `src/ui/swarmArenaArt.js`;
- moved the accidentally nested `finishComposedShip` declaration out of `composeYield` in `src/render/partsLibrary.js`;
- removed the malformed, unreachable stale-continue fragment in `src/runtime/laneSimulationService.js` so the simulation worker parses and boots.

Without the last two repairs the ship composition failed closed and the sim worker fell back to the main thread. Without the missing-module shims the ordinary route 404ed before title.

## Raw captures

Raw per-run reports, screenshots, stdout and the machine-readable matrix are outside Git in the attached capture archive: [cx002-raw-captures.zip](https://app.devin.ai/attachments/3196d4d6-0524-4dd1-9ab2-78581ce60c7c/cx002-raw-captures.zip).
