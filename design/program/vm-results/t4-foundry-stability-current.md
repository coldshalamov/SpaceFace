# T4 Foundry sustained stability — current master witness

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Base when started: `968ba569` plus probe-only soak instrumentation on this branch
Route: `node scripts/fleet/game-lock.mjs run -- node scripts/soak.mjs --mode=swarm --minutes=60 --seed=4242 --swarm-route=quick --out=.devshots/vm-lanes/foundry-stability-current/soak.jsonl`
Raw evidence kept on VM disk: `.devshots/vm-lanes/foundry-stability-current/soak.jsonl` and `.devshots/vm-lanes/foundry-stability-current.log`

## Verdict

The 60-minute route completed without a fatal stall, worker-lane closure, WebGL context loss, console error, or restart. The stability verdict is **FAIL** because the broader Chromium JavaScript heap series exceeded the growth ceiling.

- Chromium `performance.memory.usedJSHeapSize`: 494.56 -> 649.21 -> 834.05 MB, slope **+4.605 MB/min** over 120 samples (cap +3.00/min).
- CDP JS heap: 223.92 -> 314.21 -> 350.10 MB, slope +1.251 MB/min, watch only.
- Geometries: 1834.33 -> 2420 -> 3371, slope +24.950/min, watch only.
- Textures: 206.17 -> 302 -> 316, slope +1.926/min, watch only.
- Entities: 52.33 -> 143 -> 332, slope +3.892/min, watch only.
- DOM nodes and JS event listeners did not grow.

Both heap counters measure JavaScript usage. Chromium's page memory estimate and CDP's target counter can have different scopes. The run leaves OS resident memory and GPU memory unmeasured. Compare the two series and resource counts at matched population, then measure what remains after leaving the fight.

## Frame, pose, and worker-terminal evidence

Final active sample (wave 9, simTime 3390.833 s):

| field | value |
|---|---:|
| fps | 29.4 |
| frame last / p95 | 34.04 / 50.47 ms |
| native rAF max gap | 1766 ms in final sample; run maximum 6466 ms |
| rAF gap EMA | 41.13 ms |
| worker step | 10 ms |
| reply age | 34.815 ms |
| applied pose age | 34.715 ms |
| worker-live applied command watermark | 105006 |
| main published command sequence | 105007 |
| worker command in flight / wall age | true / 35.715 ms |
| lane closed / lane error | false / none |

Run maxima in sampled rows: applied pose age 15645.565 ms, worker command wall age 112.415 ms, native rAF max gap 6466 ms. The pose-age maximum is an early/boot or transition sample; by the middle and final samples pose age was 25.8 ms and 34.715 ms.

The probe now preserves worker-live command watermark, command sequence/flight age, pose age, lane terminal state, and the bounded freeze/reply-lag episode objects in every JSONL sample. Exact rAF gap entries are still bounded to the recorder's >10 s stall list; this run's worst gap was 6466 ms, so no >10 s exact-entry rows exist. The exact cumulative native maximum is retained per sample as `rafMaxGapMs`.

## Freeze/stall episodes

Two bounded freeze episodes were preserved with opening state, worker-live heartbeat sample, and closing state. Both ended without lane closure:

1. Opened at 175728.395 ms after a 774.740 ms pose-write gap, duration 288.510 ms. Opening state: worker active, no directive in flight, command in flight age 0.975 ms (`dom,ui,bus,dom,camera`), no backpressure/awaiting ACK. Worker-live sample: active scale 1, 4768 steps, applied command watermark 4781, wake pending, 2 unacked replies, reply sequence 5261. Closing state: command wall age 73.235 ms, awaiting ACK true, worker steps 4775.
2. Opened at 619653.225 ms after a 780.180 ms pose-write gap, duration 271.030 ms. Opening state: worker active, no directive in flight, command in flight age 1.075 ms (`dom,ui,bus,dom,camera`), shedEvents 17. Worker-live sample: active scale 1, 28367 steps, applied command watermark 20756, wake pending, 2 unacked replies, reply sequence 26736. Closing state: command wall age 42.575 ms, awaiting ACK true, worker steps 28373.

Neither episode is a terminal worker failure. The common shape is a brief main-side command/ACK or pose-write stall while the worker remains live and advancing; no worker lane close/error occurred.

## Other warnings

Console warnings included repeated authored GPU-residency owner deactivation notices for several entities and one 407.8 ms `GPU brick` in `bloomScene` with no owners resolved. There were 12 distinct warnings and zero console errors.

## Probe scope

The only production-tree change in this PR is probe instrumentation in `scripts/soak.mjs`: it exports the already-existing worker command watermark/live-heartbeat, freeze/reply-lag episodes, pose age, lane terminal fields, and bounded rAF gap list into the JSONL samples. It does not alter simulation or rendering behavior.
