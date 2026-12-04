# T4 CX-005 input timeout trace

Source: `8fe5092c8b88251a8c8e196c392abe469e812905`  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, ANGLE/D3D11  
Raw archive: [t4-input-timeout-trace-a.zip](https://app.devin.ai/attachments/86a2aaca-9bf9-4eec-a10b-3a43a275653a/t4-input-timeout-trace-a.zip)

## Verdict

The first missing receipt is not a missing trusted keydown and not a missing released baseline. Both timeout rows are `no-brighter-nozzle-submission`, meaning the witness saw the key and armed a baseline, but no accepted frame brightened the nozzle by the required 0.025 within 400 ms.

The neighboring samples show why that can happen without a lost input: the nozzle is already close to saturation. Before the first timeout, the prior accepted sample had baseline glow 0.960 and submitted glow 0.991. Before the second timeout, the prior accepted sample had baseline glow 0.964 and submitted glow 0.990. Later, after enough release time for the chamber to cool, accepted samples again had baselines of 0.431, 0.536, and 0.579 and passed normally. Thus the timeout mechanism is measuring residual nozzle saturation as well as input latency.

## Fresh samples

| cap | result | median | cadence | note |
| --- | --- | ---: | ---: | --- |
| 30 | 8/10 submitted, 2 timeouts | 141.5 ms | 26.7 Hz | timeouts at attempts 4 and 7, both `no-brighter-nozzle-submission` |
| 60 | 10/10 submitted, 0 timeouts | 175.9 ms | 23.8 Hz | no timeout, but still far below the 60 Hz cap |

The first 30 Hz boot in the paired command failed before measurement with `Native backend observation did not respond` at the title; the isolated 30 Hz rerun above completed the measurement. There were no console errors, page errors, or failed requests in either measured boot.

## Consequence

Do not start the 200-attempt series as a clean latency measurement yet. First change the witness to preserve timeout diagnostics (baseline glow, maximum accepted glow during the window, accepted frame count, and input axis) and preferably use a nozzle/acceptance signal that cannot saturate, or explicitly classify saturated-nozzle timeouts separately from missing world submissions.
