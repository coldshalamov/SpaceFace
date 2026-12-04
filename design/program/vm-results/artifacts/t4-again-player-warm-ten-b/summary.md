# cx-024-again-soak

Lane 1 · native GPU restart soak

- Checkout `e8738e893f13ec2ad3c2654a09a5fe10b4ae8556`
- Host win32 10.0.20348, Intel(R) Xeon(R) Platinum 8259CL CPU @ 2.50GHz, 8 logical cores, 32 GiB RAM, Node v24.22.2
- Adapters IddSampleDriver Device driver 17.57.32.886, NVIDIA Tesla T4 driver 32.0.15.9686

## Again in one Foundry session

10 of 10 restarts reached submitted thrust. Median 4612 ms, worst 16709 ms, 0 within 3,000 ms.

| Cycle | Click to reveal ms | Click to submitted thrust ms | Input to submission ms | Asset request starts | Programs created | Shader compile calls | First controlled frame | Result |
|---|---:|---:|---:|---:|---:|---:|---|---|
| 1 | 16550 | 16709 | 129.56 | 19 | 27 | 54 | 04c-again-controlled-01.png | submitted |
| 2 | 5314 | 5384 | 60.48 | 8 | 2 | 4 | 04c-again-controlled-02.png | submitted |
| 3 | 4571 | 4623 | 44.47 | 8 | 2 | 4 | 04c-again-controlled-03.png | submitted |
| 4 | 4522 | 4601 | 71.72 | 7 | 2 | 4 | 04c-again-controlled-04.png | submitted |
| 5 | 4314 | 4396 | 72.95 | 5 | 2 | 4 | 04c-again-controlled-05.png | submitted |
| 6 | 4723 | 4814 | 84.58 | 6 | 3 | 6 | 04c-again-controlled-06.png | submitted |
| 7 | 4012 | 4089 | 67.42 | 5 | 2 | 4 | 04c-again-controlled-07.png | submitted |
| 8 | 4583 | 4664 | 77.12 | 4 | 2 | 4 | 04c-again-controlled-08.png | submitted |
| 9 | 4118 | 4219 | 89.17 | 6 | 0 | 0 | 04c-again-controlled-09.png | submitted |
| 10 | 3958 | 4012 | 47.24 | 6 | 0 | 0 | 04c-again-controlled-10.png | submitted |

Work counters cover click through submitted thrust. Browser request starts include cache-served requests. Shader counts are WebGL API calls.

Inspect the fastest frame (04c-again-controlled-10.png) and the slowest (04c-again-controlled-01.png).

## Raw reports in the VM checkout

- again-soak · `.devshots/play-route/t4-again-player-warm-ten-b-again/report.json`
