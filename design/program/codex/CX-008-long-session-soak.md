# CX-008: Two hours of play, no leak, no hitch growth, no crash

Chunk: A/M · Wave 2 · Parallel-safe with everything except other lock users at measure time

## Why
A stranger plays the web build for an hour. The owner plays Adventure for an evening. Today's checks run 6-12 minutes.

## Build
1. `node scripts/soak.mjs --minutes=120`, through the game lock. It runs a CX-007 bot alternating Swarm runs (Again ×5)
   and Adventure (first hour, then free roam with jobs), and samples every 30 s:
   - JS heap (main and worker);
   - GPU memory estimate (textures, geometries, render targets);
   - DOM node count;
   - listener count;
   - entity count;
   - p95 and p99 frame time;
   - sim step time.
2. Find and fix every monotonic climb. Usual suspects:
   - pooled effects never returned;
   - wrecks and decals never retired;
   - UI listeners on screens re-mounted per round;
   - render targets per resize;
   - audio buffers per play.
3. Add `test/soak-short.test.mjs`: 10 min headless, sim and UI only (no GPU), asserting a flat heap slope.

## Targets
| Target | Measure |
|---|---|
| Heap slope after minute 10 ≤ 0.5 MB per minute | the soak log, a linear fit |
| p99 frame time in minute 110-120 within 10% of minute 10-20 | the soak log |
| 0 crashes and 0 console errors in 120 min | the soak log |
| DOM nodes after five Swarm runs within 2% of after one run | the soak log |

## Don'ts
- Never "fix" a leak by reloading the page between runs.
