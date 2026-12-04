# T4 Nocturne local-light shading pair

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Tape: `design/program/vm-fixtures/reference-round12-seed73311-600.json` (`9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`)
Viewport: fixed 1280x720, device scale 1, high preset, transfer transport + delivery trace
Arms: scoped one-file source overlays for `src/render/illustratedSurface.js`, exact commits `331c45688f507b165985441a91afb69c317f713b` (baseline) and `0d64b3450ee3a972da48a39a6a2cf8f0d52367a7` (candidate)
Raw evidence kept on VM disk: `.devshots/vm-lanes/t4-local-light-shading/`, including `round12-1/report.json`, active color frames, ordinary Foundry report, and `summary.md`

## Verdict

Mixed. The isolated color GPU pass improved substantially in the candidate, but the same fixed-tape cadence/arm timing regressed. Because the production change is shader-only and the authoritative worker did not improve, do not interpret this as a whole-game cadence win. The evidence supports the candidate's local-light GPU-cost reduction, while the frame-gap/input-age regression needs a repeated arm-order comparison before any production decision.

Deterministic outcome and observed art responses match exactly. All 161 tape inputs applied in both arms; hash `7bce5a54d500727385754299490a432b468fadc589cf9133aad677f52bc723e7`.

## Round 12 cadence and age

| measure | baseline `331c4568` | candidate `0d64b345` | direction |
|---|---:|---:|---|
| world submissions/s | 11.00 | 7.12 | candidate worse |
| absolute world pace | 0.738 | 0.671 | candidate worse |
| worst sampled 10 s pace | 0.736 | 0.738 | equal within noise |
| active submission gap p95 | 165.6 ms | 305.5 ms | candidate worse |
| active submission gap p99 | 204.8 ms | 727.7 ms | candidate worse |
| packet age p95 at accepted world submission | 211.4 ms | 286.3 ms | candidate worse |
| sample→submit p50 / p95 / max | 77.3 / 244.4 / 410.9 ms | 105.0 / 867.2 / 2001.9 ms | candidate worse |
| covered submissions | 36 | 36 | same |
| worker complete-step p50 / p95 / p99 | 16.1 / 31.1 / 59.4 ms | 17.1 / 31.6 / 50.6 ms | mixed |
| worker steps over 8 ms | 596/601 | 588/601 | candidate slightly fewer |

Both arms used `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`.

## Isolated active color GPU-pass witness

The probe enabled the existing asynchronous GPU timers only after the fixed input tape completed, keeping the measurement outside the cadence trace. It measured the live active render-graph passes for about 2.5 wall seconds in each arm. Seven final in-flight queries per arm were disabled at shutdown; completed queries had zero rejected or pending rows.

| GPU pass | baseline avg / max | candidate avg / max | direction |
|---|---:|---:|---|
| `graphScene` color | 12.214 / 22.530 ms, 39 samples | 8.833 / 20.124 ms, 36 samples | candidate mean -27.7% |
| `graphComposite` | 1.402 / 12.212 ms | 0.708 / 6.031 ms | candidate lower |
| `graphNormal` | 0.906 / 5.085 ms | 1.552 / 10.029 ms | candidate worse |

`baseline-color.png`/`candidate-color.png` and the later `baseline.png`/`candidate.png` show active Round 12 combat with player hull/rim, beam or hit flashes, HUD, and hall lighting. They are matched route/tape evidence but not exact same-displayed-tick captures because the timer witness runs in wall time after tape completion.

## Ordinary launch and Adventure boundary

The candidate ordinary Foundry door reached the first 1280x720 screen and submitted thrust on the real T4 backend. It took 60,769 ms to submitted thrust; input-to-motion was 124.46 ms; no console/page/request errors were recorded. This is a cold-route witness, not evidence that the shader candidate caused the launch cost.

The lane runner's populated Adventure authority comparison completed with matching hash `75d646a0` and matching entity census. It is an authority/simulation check only; it does not exercise `illustratedSurface.js` or prove Adventure pixels. A graphical populated Adventure continuity check remains queued separately.

## Direct-light fixture warning

The existing direct-light native fixture was attempted with the candidate overlay as `t4-local-light-direct`. The first attempt hit the Windows short-name temp-profile guard (`C:\Users\ADMINI~1` did not realpath-match `C:\Users\Administrator`). Retrying with long `TEMP`/`TMP` passed that guard but `probe-main-thread-profile` boots its isolated Electron evidence app with SwiftShader (`ANGLE (... SwiftShader Device ...)`), and the fixture correctly refused because it requires native WebGL2 GPU timers. No direct-light pixel/candidate warning or fidelity result was produced. This is a harness/backend limitation, not evidence against the candidate.

## Owner boundary

Render stage: candidate reduces active world-color GPU time. Physics/authority stage: unchanged shader cannot explain cadence regression, and worker timing is mixed rather than cleanly worse. Next decision needs the requested alternating confirmation pair or a run without the additional color-witness capture before treating the cadence regression as candidate-owned.
