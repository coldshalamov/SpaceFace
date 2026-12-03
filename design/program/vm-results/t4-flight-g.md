# cx-001-round12-flight-pair

Lane 2 · native GPU comparison

- Checkout `00116804cd218a75f3239c8b6fb8b1ace9d957c5`
- Baseline `1d6c53cfa21584a38dcff5697ed34a316a8738b9`
- Candidate `372b72acf163f892db64c78b4ceed86fba8d010b`
- Compared files `src/render/arenaSets/foundrySet.js`, `src/systems/aiPorts.js`
- Host win32 10.0.20348, Intel(R) Xeon(R) Platinum 8259CL CPU @ 2.50GHz, 8 logical cores, 32 GiB RAM, Node v24.22.2
- Adapters IddSampleDriver Device driver 17.57.32.886, NVIDIA Tesla T4 driver 32.0.15.9686

## Recorded Round 12

| Arm | Renderer | Submissions/s | Gap p95 ms | Gap p99 ms | Packet age p95 ms | World pace | Worst sampled 10 s pace |
|---|---|---:|---:|---:|---:|---:|---:|
| round12-1 baseline | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 21.65 | 83.60 | 168.10 | 200.30 | 0.808 | 0.785 |
| round12-1 candidate | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 20.05 | 79.20 | 200.40 | 206.40 | 0.835 | 0.855 |
| round12-2 candidate | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 19.16 | 115.00 | 212.80 | 216.00 | 0.895 | 0.919 |
| round12-2 baseline | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 21.11 | 83.30 | 286.50 | 230.70 | 0.822 | 0.836 |
| round12-3 baseline | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 20.96 | 80.60 | 273.00 | 216.60 | 0.863 | 0.878 |
| round12-3 candidate | ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11) | 19.93 | 84.90 | 157.50 | 223.70 | 0.894 | 0.894 |

Packet age ends at world submission. The tape does not measure physical display timing or input-to-picture response.

## Worker/rendering separation

| Pair | Arm | Worker step p50 / p95 / p99 ms | Steps over 8 ms | HUD scope EMA / max ms | GPU timer |
|---|---|---:|---:|---:|---|
| 1 | baseline | 10.2 / 18.7 / 34.1 | 506/601 | 1.52 / 8.8 | available, disabled, 0 issued |
| 1 | candidate | 9.9 / 18.3 / 31.7 | 476/601 | 1.38 / 9.2 | available, disabled, 0 issued |
| 2 | candidate | 10.9 / 20.7 / 28.6 | 540/601 | 2.94 / 23.8 | available, disabled, 0 issued |
| 2 | baseline | 10.8 / 21.7 / 46.3 | 534/601 | 1.29 / 9.7 | available, disabled, 0 issued |
| 3 | baseline | 10.4 / 21.8 / 32.3 | 526/601 | 1.55 / 8.6 | available, disabled, 0 issued |
| 3 | candidate | 10.3 / 19.1 / 31.3 | 511/600 | 1.40 / 13.0 | available, disabled, 0 issued |

The authoritative worker is the proven over-budget stage in every arm. GPU timer queries were available but not enabled, so these captures do not separate GPU pass cost; the only renderer-side timing captured here is the HUD scope task. The crowded-flight stage profile is the next job for renderer/pass ownership.

## Populated Adventure authority crosscheck

| Arm | Step mean ms | CPU mean ms | p95 ms | p99 ms | Hash |
|---|---:|---:|---:|---:|---|
| baseline source | 17.60 | 24.18 | 25.14 | 30.64 | `75d646a0` |
| worktree/candidate source | 16.34 | 22.83 | 24.73 | 29.22 | `75d646a0` |

The populated Adventure scene is hash-identical with the shared AI change and is 5-7% faster by mean step/CPU time in this crosscheck.

## Other checks

- ordinary-foundry · failed · Process exited 1
- adventure-authority · headless source comparison exited successfully

## Raw reports in the VM checkout

- round12-1 · `.devshots/vm-lanes/t4-flight-g/round12-1/report.json`
- round12-2 · `.devshots/vm-lanes/t4-flight-g/round12-2/report.json`
- round12-3 · `.devshots/vm-lanes/t4-flight-g/round12-3/report.json`
- ordinary-foundry · `.devshots/play-route/t4-flight-g-ordinary-foundry/report.json`
- adventure-authority · `.devshots/vm-lanes/t4-flight-g/adventure-authority.json`

## Conclusion

Round 12 stays far below target on native T4: about 20 displayed submissions/s, frame-gap p95 around 80-115 ms, and worst ten-second world pace 0.785-0.919 versus the 0.99 target. The candidate slightly improves world pace but not displayed cadence, so this is not a release-timing win.

The proven limiting stage is the authoritative worker step: complete-step p95 is 18.3-21.8 ms and 476-540 of about 600 complete steps exceed the 8 ms budget in every arm. Renderer pass cost is not yet separated because GPU timer queries were never enabled; the crowded-flight stage profile is the correct next measurement rather than guessing.

The prerecorded tape does not measure real input-to-visible response. Packet/world age at submission is the closest captured latency and is 200.3-230.7 ms p95, far above the 50 ms target.

The populated Adventure authority crosscheck is hash-identical and slightly faster in the worktree. The ordinary Foundry inspection reached a live D3D11 flight frame, but its required gatehouse, press-throat, throwable and hearth-rim feature checks all failed; keep that as a concrete visual/detector defect instead of letting it absorb the Round 12 comparison.

Harness patches in this PR are limited to making the existing transfer measurement executable: bypassing only the first-run isolation refusal for the deliberate transfer probe, degrading the gameplay-fact writer when SharedArrayBuffer is unavailable, allowing round-entry load outside the measured window, and removing the undeclared `deepPicture` wait. Focused tests cover the transfer route and SharedArrayBuffer degradation.

