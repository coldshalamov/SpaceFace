# T4 CX-005 warm-nozzle rearm witness

Date: 2026-12-04
Source SHA: `67446eddb155218fdb88de703faec6f46b8b8344` (includes `40175201c6d711c16e0281f59aacda42ee03f669`)
Command: `node scripts/measure-input-latency.mjs --chromium-hardware --samples=10 --label=t4-input-rearm`
Route: ordinary 720p Foundry/Swarm door, native Windows Chromium hardware WebGL
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Raw artifacts kept on VM disk: `.devshots/play-route/t4-input-rearm-{30,60}/report.json`, `.devshots/vm-lanes/t4-input-rearm.log`

## Verdict

The warm-nozzle rearm correction fixes the prior one-shot failure: both frame caps now complete all 10 trusted press attempts with zero unattempted trials and no witness interruption. It does not hide the slow native submission path: each cap still has one `no-brighter-nozzle-submission` timeout inside the 400 ms response window, and observed accepted-draw cadence remains far below both caps. Because cadence and trial success are still incomplete, the full 200-attempt run was not started.

## Results

| requested/effective cap | attempted | submitted | timeouts | unattempted | observed cadence | draw p95 | median accepted latency | final failure |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 30 / 30 | 10 | 9 | 1 | 0 | 18.74 Hz, median gap 53.360 ms | 103.460 ms | 184.315 ms | `no-brighter-nozzle-submission` |
| 60 / 60 | 10 | 9 | 1 | 0 | 19.80 Hz, median gap 50.500 ms | 90.710 ms | 165.780 ms | `no-brighter-nozzle-submission` |

The timeout rows are retained in the raw samples. Accepted submission latencies are not clamped to the cap target; they range up to 219.800 ms at 30 Hz and 246.090 ms at 60 Hz in this short run.

## Release-baseline details

| cap | keyHeld | lastTrustedKeyupAtMs | lastAcceptedMoveZ | neutralDraws | lastValidGlow | lastAcceptedDrawAgoMs |
|---|---:|---:|---:|---:|---:|---:|
| 30 | false | 99619.420 | 1 | 0 | 0.999999927 | 11.840 |
| 60 | false | 107283.185 | 1 | 0 | 0.999999960 | 10.670 |

Both boots reached flight veil lift slowly (60,282 ms at 30 Hz and 61,589 ms at 60 Hz). Neither run had console errors, page errors, or failed requests.

## Timeout boundary analysis

The saved timeout rows answer the first-missing-link question only partway, but they do eliminate two candidates. In both caps the sole timeout is attempt 10 and its reason is `no-brighter-nozzle-submission` with a concrete trusted `keydownAtMs` (99,139.695 ms at cap 30; 106,812.510 ms at cap 60). The witness emits that reason only after trusted keydown was seen and a valid released baseline existed; otherwise the row would be `trusted-keydown-missing` or `released-baseline-lost`.

Therefore the first proven missing element is an accepted brighter-nozzle world submission inside the 400 ms response window, not the browser key event and not the neutral-axis rearm. The archive does **not** prove whether the final press failed to submit `moveZ` or the plume simply failed to brighten afterward, because timeout rows do not preserve per-frame accepted `moveZ`/glow samples inside that window.

The surrounding evidence points at slow accepted submission rather than input plumbing: both caps ran accepted draws at only 18.74/19.80 Hz, while accepted submissions that did complete took 101.305–246.090 ms. The final cleanup also still showed `lastAcceptedMoveZ=1` with `neutralDraws=0` only 10.670–11.840 ms after the last accepted draw; that is expected immediately after keyup and is not proof of a release failure. Baseline glow was already high before late trials (about 0.955/0.959 on attempt 9), so plume saturation is a plausible contributor, but the archive lacks the timeout-window glow series needed to prove it.

## Interpretation

Trusted key plumbing, neutral-axis rearming, and accepted brighter-plume detection now repeat. The remaining owner is the slow accepted world-submission/rendering path: accepted frames arrive at roughly 19–20 Hz even when the effective cap is 60, so nozzle brightening often lands hundreds of milliseconds after keydown. This is measured evidence of a slow native submission path, not a witness cutoff artifact. Before any 200-per-cap run is meaningful, the witness or renderer evidence needs timeout-window accepted `moveZ` and glow samples so an input-submission miss can be separated from a no-headroom/no-brightening nozzle miss.
