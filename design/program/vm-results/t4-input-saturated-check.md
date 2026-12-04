# T4 CX-005 saturated-nozzle witness validation

Candidate source: `73149b7d5833ba92cc9a0216902d511f167c7a65` (PR #1220)  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, ANGLE/D3D11  
Raw archive: [t4-input-saturated-check.zip](https://app.devin.ai/attachments/423e8a2c-43e1-4a9c-8cc1-c435f67131ad/t4-input-saturated-check.zip)

One isolated 30 Hz ordinary Swarm boot completed 10 trusted KeyW attempts: 8 submitted, 2 timeouts, median accepted latency 126.7 ms, observed cadence 26.3 Hz.

Both timeout rows were correctly reclassified as `saturated-nozzle-baseline` and now retain the deciding evidence:

| keydown ms | baseline glow/frame | max glow | last accepted frame | accepted moveZ |
| ---: | --- | ---: | ---: | ---: |
| 73095.850 | 0.987908 / 45 | 0.9999999 | 55 | 1 |
| 74057.961 | 0.984851 / 67 | 0.9999999 | 79 | 1 |

This validates the harness change from [PR #1220](https://github.com/coldshalamov/SpaceFace/pull/1220): these are saturated nozzle cases, not missing trusted input or missing accepted world frames. The remaining performance failure is still real cadence/latency: even accepted input takes a median 126.7 ms and the 30 Hz cap observes only 26.3 Hz.
