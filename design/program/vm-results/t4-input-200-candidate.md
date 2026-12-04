# T4 CX-005 200-attempt input latency series

Measurement harness source: `73149b7d5833ba92cc9a0216902d511f167c7a65` (PR #1220 witness diagnostics; game code unchanged)  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, ANGLE/D3D11  
Raw archive: [t4-input-200-candidate.zip](https://app.devin.ai/attachments/3bdf8ce3-855e-4968-8603-f88538b13006/t4-input-200-candidate.zip)

## Results

| requested cap | submitted | timeouts | median accepted latency | p95 | observed accepted-draw cadence | timeout classification |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 30 | 185/200 | 15 | 127.920 ms | censored by timeouts | 29.88 Hz median / 49.985 ms p95 gap | 14 saturated nozzle, 1 no-brighter |
| 60 | 165/200 | 35 | 165.565 ms | censored by timeouts | 30.62 Hz median / 50.375 ms p95 gap | 34 saturated nozzle, 1 no-brighter |

Both boots completed all 200 trusted attempts with zero unattempted rows and no witness interruption. Accepted latencies ranged 56.81-287.76 ms at 30 Hz and 67.165-346.81 ms at 60 Hz.

## Timeout owner evidence

The diagnostics added in PR #1220 show these are not missing trusted keydowns or dead rendering:

- At 30 Hz, the sole `no-brighter-nozzle-submission` row still advanced accepted frames 243 -> 255 with `acceptedMoveZ: 1`; glow only moved from baseline 0.881844 to max 0.899678, short of the 0.025 witness threshold.
- At 60 Hz, the sole `no-brighter-nozzle-submission` row advanced accepted frames 1689 -> 1702 with `acceptedMoveZ: 1` and reached max glow 0.9999997 from baseline 0.9749916, but too late/after the held-input qualification window.
- The other 48 timeouts are explicitly `saturated-nozzle-baseline`.

The input path is therefore alive during the timeout rows. The measured user-visible failure is slow accepted presentation/nozzle response: even at the 60 cap the accepted world draw cadence remains about 30.6 Hz, and median brightening latency is 165.6 ms.

## Harness note

The first 60 Hz boot in the paired run failed before measurement with the recurring title-stage `Native backend observation did not respond`; the isolated retry above completed. There were no console errors, page errors, or failed requests in the measured boots.
