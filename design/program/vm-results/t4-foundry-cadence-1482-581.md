# T4 Foundry Round 12 cadence pair — batched lookup / zero-yaw candidate

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Tape: `design/program/vm-fixtures/reference-round12-seed73311-600.json` (`9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`)
Viewport: fixed 1280x720, device scale 1, high preset, transfer transport + delivery trace
Arms: frozen all-runtime source overlays, exact commits `1482aaa9f931d10d2294b3712b45cb352390332c` (baseline) and `581a6da5b74782e09e1a3939f35f12a68edfeefa` (candidate). The candidate already landed and combines reuse of unchanged batch instance lookup uploads with skipping the native torque command for zero yaw.
Raw evidence kept on VM disk: `.devshots/vm-lanes/t4-foundry-cadence-1482-581/report.json`, `baseline.png`, `candidate.png`, and `.devshots/vm-lanes/t4-foundry-cadence-1482-581.log`

## Verdict

This one 600-tick pair favored the candidate on displayed cadence, world pace, and sampled picture delay. Both runs missed the 60 submissions/s and 0.99 world-pace targets. The timing includes covered submissions, which occurred at different rates. The pair does not isolate the contribution of either change or measure first visible input response.

| measure | baseline `1482aaa9` | candidate `581a6da5` | direction |
|---|---:|---:|---|
| world submissions/s | 13.644 | 14.569 | candidate +6.8% |
| absolute world pace | 0.6688 | 0.7248 | candidate better |
| submission gap p95 | 164.3 ms | 144.2 ms | candidate -20.1 ms |
| submission gap p99 | 246.8 ms | 217.8 ms | candidate -29.0 ms |
| submission gaps >50 ms | 155 | 114 | candidate -41 |
| covered submissions | 69 | 24 | candidate better |
| sample→submit p50 | 80.0 ms | 44.7 ms | candidate better |
| sample→submit p95 | 1115.7 ms | 213.3 ms | candidate much better |
| sample→submit max | 1757.5 ms | 1380.0 ms | candidate better |
| commit→submit p95 | 1379.7 ms | 506.8 ms | candidate much better |
| commit→submit max | 2021.5 ms | 1635.1 ms | candidate better |
| worker complete-step p50 | 16.4 ms | 13.8 ms | candidate better |
| worker complete-step p95 | 29.2 ms | 29.2 ms | same |
| worker complete-step p99 | 48.7 ms | 49.0 ms | same within noise |
| worker complete-step max | 1875.2 ms | 1522.1 ms | candidate lower |
| worker steps over 8 ms budget | 592/601 | 575/601 | candidate fewer |

Both arms used the same real backend: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. Both used 1280x720 buffers, high particles, bloom, graph rendering, shadows, 60 fps cap, and no dynamic resolution.

## Determinism, input, and art

Matching input and world outcome:

- All 161 recorded input commands were applied in both arms.
- Deterministic comparison hash is identical: `7bce5a54d500727385754299490a432b468fadc589cf9133aad677f52bc723e7`.
- Census is identical: 197 births, 84 collision consequences, 139 fires, 145 projectile hits, 127 retirements, 412 live entities, 13 live enemy ships.
- Weapon entropy and RNG state match.
- Observed art response comparison: 294 common responses, zero baseline-only/candidate-only responses, zero changed or unversioned responses.

## Normal-frame evidence

`baseline.png` is a normal uncovered Round 12 flight frame. `candidate.png` shows the same route and art, but its capture landed during a covered/loading hold; that capture timing is a limitation, not evidence of a visual difference. The machine-readable picture census still records the player attached, visible, authored, and layer-compatible in both arms. Observed art responses are exactly unchanged.

## Remaining owner boundary

The candidate improves median worker completion cost but does not remove the large tail: both arms still have most authoritative steps over the 8 ms budget and multi-hundred-ms sample→submit tail cases. The next owner is not established by this pair. GPU timerEXT was available but not enabled/issued, and rigid-normal draws were zero in both arms, so this result does not separate GPU pass cost from the remaining authority/main-thread cost.
