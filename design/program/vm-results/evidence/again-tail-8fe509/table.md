| step | private MB | JS heap MB | DOM elements | entities | programs | geometries | textures | audio voices | frame p95 ms | frame p99 ms | long frames | console errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| boot-title | 2708.6 | 72.2 | 5697 | 0 | 66 | 400 | 42 | 0 | 616.1 | 1764.5 | 28 | 0 |
| title-attract | 2265.2 | 96.2 | 9555 | 0 | 147 | 635 | 107 | 0 | 50 | 399.2 | 16 | 0 |
| swarm1-control | 3104.4 | 162 | 9519 | 32 | 306 | 1905 | 218 | 0 | 84 | 183.4 | 62 | 0 |
| swarm1-after-60s | 3128.8 | 171.9 | 9515 | 31 | 305 | 1901 | 218 | 0 | 50.6 | 84 | 47 | 0 |
| run1-runover | 2829.3 | 171.3 | 9592 | 31 | 305 | 1901 | 218 | 0 | 67 | 149.6 | 48 | 0 |
| again1-control | 3045.1 | 174.2 | 9594 | 28 | 276 | 1888 | 218 | 0 | 50 | 67.2 | 22 | 0 |
| again1-after-60s | 3061.9 | 177.7 | 9597 | 43 | 274 | 1888 | 218 | 0 | 49.9 | 50.9 | 12 | 0 |
| run2-runover | 2842.5 | 176.4 | 9596 | 43 | 274 | 1888 | 218 | 0 | 50.1 | 67.1 | 18 | 0 |

## Transitions

| transition | seconds |
|---|---:|
| title-stock-warm |  |
| boot-title-post-veil-frames |  |
| initial-swarm-launch | 61.83 |
| again1-to-control | 5.28 |

## Again pacing

| sample | rAF gap p99 ms | frame count | flight DOM nodes |
|---|---:|---:|---:|
| initial Swarm | 84 | 263 | 9515 |
| Again 1 | 50.9 | 323 | 9597 |
| Again 2 |  |  |  |
| Again 3 |  |  |  |
| Again 4 |  |  |  |
| Again 5 |  |  |  |

**FAIL** — Again p99 evidence missing for run 2, 3, 4, 5; Run Over DOM evidence missing for run 5
