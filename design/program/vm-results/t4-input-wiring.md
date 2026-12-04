# T4 CX-005 input-latency wiring witness

Date: 2026-12-04
Source SHA: `e5b3f1a5356cef41a086ab6df39492adc4ddcfdf`
Command: `node scripts/measure-input-latency.mjs --chromium-hardware --samples=10 --label=t4-input-wiring`
Route: ordinary 720p Foundry/Swarm door, native Windows Chromium hardware WebGL
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Raw artifacts kept on VM disk:

- `.devshots/play-route/t4-input-wiring-30/report.json`
- `.devshots/play-route/t4-input-wiring-60/report.json`
- `.devshots/vm-lanes/t4-input-wiring.log`

## Verdict

Wiring is present but incomplete: both Settings rates installed the accepted-world-draw witness and produced one accepted submission each. Neither cap reached its target world-submission cadence, and both runs stopped after the first sample with `released-baseline-timeout`. Per the lane rule, the full default 200-attempt run was not started.

The clock boundary is trusted browser `KeyW` keydown to accepted world submission of a brighter player nozzle. Compositor, display and physical-input latency remain outside this clock.

## Results

| requested/effective cap | attempted | submitted | timeouts | unattempted | observed draw cadence | draw p95 | sole accepted latency | interruption |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 30 / 30 | 1 | 1 | 0 | 9 | 22.0 Hz median 45.495 ms | 86.075 ms | 104.990 ms | `released-baseline-timeout` |
| 60 / 60 | 1 | 1 | 0 | 9 | 27.5 Hz median 36.395 ms | 83.270 ms | 128.590 ms | `released-baseline-timeout` |

Both runs used world raster 1280x720 through the bloom path at medium quality. Neither run had console errors, page errors, or failed requests. The 30 Hz boot reached flight veil lift in 53,756 ms; the 60 Hz boot in 55,208 ms.

## Interpretation

This is not an input-target pass or fail verdict. The first trusted keydown did reach an accepted brighter-nozzle world submission in both caps, so witness installation and accepted-draw plumbing work. The incomplete trial count is caused by failure to regain a released neutral baseline after the first submission while observed world-submission cadence stayed far below both caps. The next owner is graphics/world-submission cadence or nozzle-state settling, not the trusted-key plumbing itself.
