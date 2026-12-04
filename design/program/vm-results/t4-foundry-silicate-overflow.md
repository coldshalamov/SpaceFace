# T4 Foundry silicate overflow comparison

## Verdict

The candidate is supported by the pinned native Round 12 pair and is included in this PR. It preserved exact deterministic output and art revisions while improving the live frame tail in the measured arm: submission gap p99 improved from 798.1 ms to 326.3 ms, worker step p99 from 63.8 ms to 45.9 ms, and worst worker step from 94.8 ms to 64.1 ms. The candidate also produced more real displayed submissions (132 versus 119) in a slightly shorter wall-clock window.

This is one matched pair, so the timing size is evidence rather than a proven constant. Submission gap p95 moved against the candidate (162.9 ms to 172.7 ms), and the existing comparison harness does not expose separate color/depth draw-call counters. The draw-count claim therefore comes only from the mechanism and focused unit proof, not from a new hardware counter.

## Run

- Machine: Windows VM, NVIDIA Tesla T4, ANGLE/D3D11.
- Measured source: `review/foundry-silicate-overflow` at `b2fc13d67a8f7f60bca1e7f825ed4a9194e330db`.
- Tape: `design/program/vm-fixtures/reference-round12-seed73311-600.json`.
- Command: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-adaptive-combat-pace.mjs --hardware --transfer --full-buffer --silicate-overflow-comparison --tape=design/program/vm-fixtures/reference-round12-seed73311-600.json --out=.devshots/vm-lanes/t4-foundry-silicate-a`.
- Raw output: `.devshots/vm-lanes/t4-foundry-silicate-a/report.json`, plus `baseline.png` and `candidate.png`.
- Both arms completed with no page errors, native T4 D3D11, high quality, render graph enabled, shadows and bloom enabled, 60 FPS cap, scale 1, dynamic resolution off.
- Captured screenshots are the same 1920 × 1080 raster. They are post-tape captures, not same-tick image comparisons.

## Deterministic and content parity

| Check | Baseline | Candidate |
|---|---:|---:|
| Runtime switch | off | on |
| Start tick / hash | 92 / `b4a7b488…81af` | same |
| End tick / hash | 692 / `7bce5a54…23e7` | same |
| Relative ticks | 600 | 600 |
| Final live entities / enemy ships | 412 / 13 | 412 / 13 |
| Births / retirements | 197 / 127 | 197 / 127 |
| Fires / projectile hits / collision consequences | 139 / 145 / 84 | 139 / 145 / 84 |
| Observed asset revisions | 294 common, 0 changes | same set |

## Timing comparison

| Metric | Baseline | Candidate | Direction |
|---|---:|---:|---|
| Timed window | 12.296 s | 12.168 s | candidate shorter |
| Absolute world pace | 0.8133× | 0.8218× | candidate higher |
| Displayed submissions | 119 | 132 | candidate higher |
| Submissions / second | 9.678 | 10.848 | candidate higher |
| Submission gap p95 | 162.9 ms | 172.7 ms | worse |
| Submission gap p99 | 798.1 ms | 326.3 ms | better |
| Submission gaps ≥50 ms | 105 | 104 | slightly better |
| Covered submissions | 41 | 25 | fewer covered frames |
| Worker step p50 | 16.0 ms | 15.2 ms | better |
| Worker step p95 | 29.5 ms | 28.4 ms | better |
| Worker step p99 | 63.8 ms | 45.9 ms | better |
| Worker step max | 94.8 ms | 64.1 ms | better |
| Unpublished steps / publication failures | 0 / 0 | 0 / 0 | unchanged |

## Handoff and Plow safety proof

The focused authored-admission suite passed 29/29 after the candidate was cherry-picked onto current master (`a61426a5`). The silicate-specific test proves the intended ownership boundaries:

- an overflow copy cannot create a pool by itself;
- while the shared slots are pending, the overflow remains on its direct leaves;
- when the backing chunks are already admitted, two eligible overflow leaves join them and `joining publishes no new draws`;
- a leaf whose layer cannot use the shared caster/color route remains direct;
- marking Plow on the overflow restores its meshes to direct draws, removes all overflow pool slots, does not mark sibling rocks, and does not change existing chunk counts;
- unpooling the ordinary siblings returns the shared chunks to direct draws.

## Interpretation

The production candidate is narrow: only overflow copies of `place_rock_silicate_monolith` can join an already admitted matching static-prop chunk, and Plow rim activation hands the affected overflow back to direct drawing. The measured pair supports shipping that candidate: exact simulation/census parity, identical observed art revisions, no harness errors, no missing visual regression in the same-raster captures, and better worst-frame behavior. The unresolved measurement gap is separate color/depth submission telemetry; if that is required before enablement, the harness needs a new pass-level counter rather than another inference from motion timing.
