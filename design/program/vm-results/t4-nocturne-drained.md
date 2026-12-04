# T4 Nocturne local-light drained GPU witness

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Checkout: `dd80bea09248e4a811d2786e76fe6b0c470ea333`
Command: `node scripts/run-vm-lane.mjs --job=cx-001-nocturne-local-light-pair --backend=d3d11 --pairs=2 --label=t4-nocturne-drained`
Tape: fixed 600-tick Round 12 seed 73311, 1280x720, transfer transport + delivery trace
Compared source: only `src/render/illustratedSurface.js` at baseline `331c45688f507b165985441a91afb69c317f713b` and candidate `0d64b3450ee3a972da48a39a6a2cf8f0d52367a7`
Raw evidence kept on VM disk: `.devshots/vm-lanes/t4-nocturne-drained/`

## Verdict

The integrated drained GPU witness is now valid: all four arms completed every issued timer query with zero pending, zero dropped, zero rejected, and `captureValid=true`. GPU color timing and cadence must be read separately.

GPU result: inconclusive to slightly favorable, not a clean win. Candidate `graphScene` was worse in pair 1 (13.583 vs 11.591 ms average) and better in pair 2 (8.835 vs 11.524 ms average). Sample-weighted across both pairs the means are close (candidate about 11.209 ms, baseline about 11.557 ms), but arm-order/noise is larger than the shader effect. Do not claim a production color-pass win from this pair set.

Cadence/age result: no candidate win. Pair order and long stalls dominate; candidate does not improve world pace, active submission gaps, or packet age.

Deterministic/art parity is exact: both pairs matched, 294 common observed art revisions, zero only-baseline/only-candidate entries, zero changes, and same observed revisions.

## Zero-drop GPU timer validity

| pair/arm | order | timer queries | graphScene avg / max | frames / ticks / wall |
|---|---|---|---:|---|
| 1 baseline | first | 299/299 completed, 0 pending/dropped/rejected | 11.591 / 20.767 ms, 43 samples | 541 / 153 / 2586.9 ms |
| 1 candidate | second | 302/302 completed, 0 pending/dropped/rejected | 13.583 / 22.330 ms, 44 samples | 520 / 148 / 2558.6 ms |
| 2 candidate | first | 305/305 completed, 0 pending/dropped/rejected | 8.835 / 21.731 ms, 44 samples | 540 / 143 / 2577.9 ms |
| 2 baseline | second | 296/296 completed, 0 pending/dropped/rejected | 11.524 / 22.571 ms, 43 samples | 539 / 153 / 2576.0 ms |

No abandoned or incomplete timer rows were accepted as evidence.

## Cadence, age, and world pace

| pair/arm | submissions/s | active gap p95 / p99 | packet age p95 | world pace | worst sampled 10 s pace |
|---|---:|---:|---:|---:|---:|
| 1 baseline | 11.76 | 180.4 / 399.1 ms | 242.0 ms | 0.735 | 0.738 |
| 1 candidate | 11.66 | 150.6 / 389.3 ms | 226.1 ms | 0.659 | 0.602 |
| 2 candidate | 11.55 | 188.9 / 956.2 ms | 266.4 ms | 0.680 | 0.647 |
| 2 baseline | 9.11 | 152.7 / 1267.5 ms | 339.7 ms | 0.792 | 0.858 |

The very low submissions/s in round12-2 baseline reflects long accepted-frame stalls; it is a measurement of the current route, not evidence that the candidate caused or fixed those stalls.

## Cold ordinary Foundry launch

The ordinary candidate-overlay Foundry boot reached a valid first 1280x720 screen and submitted control on native T4 D3D11.

- Launch click to reveal: 56,629.855 ms
- Launch click to first controlled/submitted thrust witness: 56,794.745 ms
- Trusted input to measured hull motion: 128.215 ms
- Compile witness: 383 subjects, 45 compile calls, 25 minted programs
- Console/page/request errors: none

There is no separate plume-picture timestamp in this harness; the first visible/control thrust number above is the accepted hull-motion control witness, not compositor/display latency.

## Adventure boundary

`adventure-authority` completed successfully. As in the previous local-light run, it is a populated authority/simulation check and does not exercise the shader visually. A graphical Adventure owner check remains part of the separate continuity queue.
