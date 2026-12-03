# Easy throw, room-kill and Iron Maw receipts

Lane 2 encounter-receipt result on current `master` (`6da7e81af4e572b177bc3f2975ad99667215e4c9`).

## What a player now gets

The deterministic encounter receipt now preserves the simulation frame around every scored throw miss, kill and death: input seed, exact tick, player/payload/aim-target or victim pose, velocity, hull, shield, life generation and alive state. The current Easy deterministic seed-73311 Swarm run clears rounds 1-5 and beats the ordinary round-5 Iron Maw, but its Easy throw hit rate is low: **3 hits in 16 qualified releases (18.75%)**. Ten of 26 total releases were too slow to qualify. The run produced **zero classified room kills** despite those throws; 81 kills were bullets and 6 were other/unspecified. Iron Maw spawned at 237.333 s, engaged at 242.85 s (5.517 s after spawn) and died at 304.867 s.

## What was checked and what it showed

Route: deterministic headless production Swarm bot, `gunner:ordinary`, Easy/Casual difficulty, seed `73311`, rounds 1-5, fixed-step input. Raw evidence is preserved at `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-encounter-receipts\easy-swarm-round5.json` and `run.log`.

Result envelope:

| Measure | Value |
|---|---:|
| end reason | `swarm-round-5-clear` |
| rounds cleared | 1, 2, 3, 4, 5 |
| sim time | 328.583 s |
| wall time | 200.749 s |
| player alive / hull | yes / 260 of 260 |
| final phase / entities | cleanup / 415 |
| first control to first throw hit | 46.25 s |
| player deaths | 0 |

Throw receipts:

| Measure | Count / rate |
|---|---:|
| total throw releases | 26 |
| qualified releases (payload speed >= 25 WU/s) | 16 |
| slow releases | 10 |
| hits within 2 s | 3 |
| hit rate over qualified releases | 18.75% |
| unresolved | 0 |

Miss causes over the 13 scored misses:

| Cause | Count | Repeatable cases (sim time, approx. fixed-step frame) |
|---|---:|---|
| blocked | 5 | 6.567 s (~394), 120.150 s (~7209), 132.433 s (~7946), 155.117 s (~9307), 186.900 s (~11214) |
| no target | 3 | 140.733 s (~8444), 148.583 s (~8915), 194.850 s (~11691) |
| outside window | 3 | 110.567 s (~6634), 213.917 s (~12835), 317.567 s (~19054) |
| target moved | 2 | 34.633 s (~2078), 311.717 s (~18703) |

Kill receipts:

| Class | Count | Share vs bullets |
|---|---:|---:|
| room | 0 | 0 |
| bullets | 81 | — |
| other | 6 | — |
| total classified ship/drone kills | 87 | — |

The first ten kill receipts are at sim times 11.500, 11.517, 13.933, 14.850, 15.683, 16.617, 26.133, 27.250, 27.750 and 30.033 s; all classify as bullets. The kill payload rows do not carry a cause string (`cause: null`), which weakens the room/bullet attribution owner and may explain why mass-impact kills are absent even where throws hit.

Iron Maw receipt:

| Event | Sim time | Approx. fixed-step frame |
|---|---:|---:|
| spawn | 237.333 s | ~14240 |
| first engagement (`capitalBoss:telegraph`) | 242.850 s | ~14571 |
| death | 304.867 s | ~18292 |

The existing show-route evaluator passes this observation: rounds 1-5 cleared; Iron Maw engaged in 5.517 s and died.

## Owner evidence

- The throw outcome/rate owner is `src/testing/bots/runner.js`: it already records qualified releases, two-second hit resolution, miss causes, sim-time receipts and release speed.
- The gameplay owners for low hit conversion are the massline throw/flight/contact path (`massline:throw` -> `tether:whipImpact` -> kill), especially blocked and outside-window cases.
- The kill-attribution owner needs inspection because `entity:killed` rows in this run had `cause: null`; the bot's classifier therefore cannot distinguish room impact kills reliably.
- The Iron Maw timing owner is the capital-boss encounter path; on this seed it is not stuck.

## Second Easy seed

A follow-up seed-4242 run with the same persona and difficulty also cleared rounds 1-5 and killed Iron Maw. It produced 12 releases, 9 qualified releases, 2 hits within 2 s (**22.22%**), 3 slow releases and again **0 classified room kills** (79 bullet, 11 other, 90 total). Miss causes were 3 blocked, 3 outside window and 1 target moved. Iron Maw spawned at 167.117 s, engaged at 172.633 s and died at 190.033 s. Across the two seeds the combined qualified-hit rate is **5/25 = 20.0%**, with zero classified room kills.

Raw second-seed evidence is preserved beside the first run as `.devshots/vm-lanes/t4-encounter-receipts/easy-swarm-round5-seed4242.json` and `seed4242.log`.

## Frame-preservation receipt

The updated `src/testing/bots/runner.js` schema still reports `spaceface.botMetrics.v1`; it now adds `releaseFrame` to every scored throw miss, `frame` to every exported kill, and a top-level `deaths` array with per-death frames. This is a measurement-harness change only: bot input, difficulty, enemy counts, fixed-step simulation and outcomes are unchanged.

| Seed | Miss frames preserved | Kill frames preserved | Death frames | Raw evidence |
|---|---:|---:|---:|---|
| 73311 | 13/13 | 87/87 | 0 deaths | `.devshots/vm-lanes/t4-encounter-receipts/easy-swarm-round5-seed73311-frames.json` |
| 4242 | 7/7 | 90/90 | 0 deaths | `.devshots/vm-lanes/t4-encounter-receipts/easy-swarm-round5-seed4242-frames.json` |

Example seed-73311 blocked miss: tick **394**, player at (-2065.532, -1916.452) with velocity (-107.74, 129.328), thrown ship `317`/generation 317 at (-2251.582, -2133.182) with velocity (-76.338, 20.564), aimed at ship `319`/generation 319 at (-2290.278, -2138.129). Example first kill: tick **690**, victim ship `319`/generation 319 at (-2294.61, -2130.294), hull 0, with the player at (-1977.672, -2276.741); no impactor id was present.

Focused regression coverage is `node --test test/bot-throw-attribution.test.mjs test/bots-headless.test.mjs test/gate-bot-maw.test.mjs`: **8/8 pass**. The attribution test now pins the exported miss and kill frame rows.

## What is still wrong or unverified

- Two deterministic seed/persona runs are a small sample, not a broad confidence interval.
- These are simulation-frame receipts, not rendered screenshots; the exact visual camera composition around each event remains unverified.
- Hit timestamps are not individually exported by the current metrics schema; only first-hit latency and miss receipts are itemized.
- A low bot hit rate is not automatically a player-facing defect: `gunner:ordinary` aim and release choices are part of the measurement. It is still a repeatable Easy baseline for comparison.
