# Lane 1 production sim bench — b4fde745950

Measured on the quiet Windows/T4 VM at `b4fde74595030dbb6b363265ef95d2ab0ad3d753` with `NODE_ENV=production` and no game process running. CPU: Intel Xeon Platinum 8259CL @ 2.50 GHz.

Commands:

```sh
NODE_ENV=production node scripts/bench-sim-fight.mjs --scene=swarm6 --profile
NODE_ENV=production node scripts/bench-sim-fight.mjs --scene=swarm12 --profile
NODE_ENV=production node scripts/bench-sim-fight.mjs --scene=adventure --profile
```

## Results

| Scene | Wall / sim time | Step mean ms | Step p99 ms | Max ms | Frames over 16.7 ms |
|---|---:|---:|---:|---:|---:|
| swarm6 | 64.46 s / 76.55 s | 17.83 | 46.24 | 127.62 | 1779/3600 |
| swarm12 | 71.85 s / 76.55 s | 19.89 | 49.32 | 128.07 | 2728/3600 |
| adventure | 73.32 s / 75.68 s | 20.27 | 43.72 | 59.99 | 3099/3600 |

## Top 8 profile buckets

Values are mean ms per simulation step over the measured span. Nested rows are shown exactly as the bench reports them.

### swarm6

| Bucket | Mean ms | p50 ms | p95 ms | Max ms |
|---|---:|---:|---:|---:|
| physics | 4.469 | 5.757 | 8.624 | 26.950 |
| tacticalAI | 4.328 | 4.742 | 7.158 | 21.220 |
| physics.authority | 3.655 | 4.963 | 7.412 | 16.054 |
| physics.worldStep | 2.619 | 3.510 | 4.779 | 13.826 |
| tacticalAI.think | 1.950 | 2.535 | 3.763 | 16.264 |
| fields | 1.136 | 1.343 | 1.625 | 27.847 |
| tacticalAI.apply | 0.928 | 0.951 | 1.326 | 12.413 |
| tacticalAI.stack.sensorBatch | 0.927 | 1.221 | 2.121 | 15.559 |

### swarm12

| Bucket | Mean ms | p50 ms | p95 ms | Max ms |
|---|---:|---:|---:|---:|
| tacticalAI | 5.354 | 4.160 | 6.837 | 44.615 |
| physics | 5.013 | 4.788 | 7.766 | 36.547 |
| physics.authority | 4.146 | 4.080 | 5.480 | 36.069 |
| physics.worldStep | 3.000 | 2.954 | 3.580 | 35.043 |
| tacticalAI.think | 2.552 | 1.855 | 3.841 | 37.652 |
| tacticalAI.stack.sensorBatch | 1.141 | 0.935 | 1.587 | 11.673 |
| tacticalAI.apply | 0.967 | 0.785 | 1.248 | 9.229 |
| sg02.worldStep | 0.948 | 0.904 | 1.046 | 13.147 |

### adventure

| Bucket | Mean ms | p50 ms | p95 ms | Max ms |
|---|---:|---:|---:|---:|
| tacticalAI | 3.873 | 3.755 | 5.368 | 38.823 |
| physics | 3.768 | 3.302 | 4.936 | 22.980 |
| physics.authority | 3.068 | 2.801 | 3.888 | 19.065 |
| physics.worldStep | 2.314 | 2.190 | 2.490 | 13.629 |
| tacticalAI.think | 1.530 | 1.545 | 2.844 | 11.564 |
| tacticalAI.classify | 1.462 | 1.429 | 1.712 | 20.309 |
| sg02.worldStep | 0.954 | 0.895 | 1.037 | 3.725 |
| flight | 0.902 | 0.860 | 1.005 | 9.863 |

## Additional bench context

| Scene | Step-only mean ms | Tail mean ms | Entities mean/max | Ships mean/max | Deaths | Spawned | Physics bodies / dynamic |
|---|---:|---:|---:|---:|---:|---:|---:|
| swarm6 | 14.66 | 3.08 | 398/427 | 15/17 | 978 | 1035 | 392 / 93 |
| swarm12 | 16.73 | 3.06 | 419/438 | 19/22 | 952 | 985 | 393 / 94 |
| adventure | 16.06 | 4.12 | 194/213 | 33/34 | 438 | 453 | 153 / 91 |
