# T4 Again-tail soak witness

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905` (clean master game code)
Route: `node scripts/soak-runloop.mjs --runs=5 --out=.devshots/fleet/soak/t4-again-tail` under one game lock, Electron hardware opt-in requested with `SPACEFACE_EVIDENCE_HARDWARE_GPU=1`
Harness note: master still rejects this VM's 8.3-shortened Windows temp path, so the run used canonical `TEMP`/`TMP` environment values; the small harness fix is separate in PR #1210.
Raw evidence copied here: `design/program/vm-results/evidence/again-tail-8fe509/`; originals remain under `.devshots/fleet/soak/t4-again-tail`

## Verdict

The five-Again series does not complete. The first Again works quickly (5.28 s to control), but the second Again press leaves the game in a non-playable menu state for the full 45 s control timeout:

```json
{"mode":"menu","timeScale":0,"runKind":"survival","runPhase":"active","wave":1,"retireToken":3,"playable":false,"playableAt":null,"hold":false,"speed":null,"alive":null,"screen":null,"runOver":false}
```

That state is important: a new survival run appears to have been accepted (`runPhase=active`, `wave=1`, `retireToken=3`), but the ordinary route never reaches a loading/playable flight frame. The concrete owner is the repeated Again/New Game session lifecycle, not DOM/resource growth and not the first Again button press.

## Completed measurements before the blocker

| Transition | Result |
|---|---:|
| initial Swarm launch → control | 61.83 s |
| first thrust verification | responsive, speed 0 → 89.07 |
| Again 1 → control | 5.28 s |
| initial Swarm rAF p99 | 84.0 ms, 263 frames |
| Again 1 rAF p99 | 50.9 ms, 323 frames |
| Again 2–5 rAF evidence | missing because the run never starts |

## Resource growth before the failure

Run-over 1 → run-over 2 is small and does not explain the lifecycle stall:

| Measure | Run 1 run-over | Run 2 run-over | Delta |
|---|---:|---:|---:|
| private memory | 2829.3 MB | 2842.5 MB | +13.2 MB |
| JS heap | 171.3 MB | 176.4 MB | +5.1 MB |
| DOM elements | 9592 | 9596 | +4 |
| entities | 31 | 43 | +12 |
| programs | 305 | 274 | -31 |
| geometries | 1901 | 1888 | -13 |
| textures | 218 | 218 | 0 |
| console errors | 0 | 0 | 0 |

## Frame/hitch evidence

- boot title: frame p95/p99 616.1/1764.5 ms, 28 long frames
- title attract after 20 s: p95/p99 50/399.2 ms, 16 long frames
- initial control sample: p95/p99 84/183.4 ms, 62 long frames
- after the first 60 s flight: p95/p99 50.6/84 ms, 47 long frames
- after Again 1 flight: p95/p99 49.9/50.9 ms, 12 long frames

The first post-veil initial launch had a 699.8 ms frame whose largest script owner was `src/ui/loadingPresenter.js` at 522.9 ms, followed by repeated `src/core/presentationRunner.js` frame costs. Later Again 1 flight was much smoother, so the measured repeated-run failure is a lifecycle stall rather than progressive frame-rate decay.

## Missing evidence caused by the blocker

- Again 2–5 p99 frame evidence
- Run 5 Run Over DOM comparison
- menu-after-swarm and Adventure portions of the full soak

## Limits

- The soak report does not print the GL renderer string. The run explicitly requested Electron hardware mode on the same Windows/T4 host; the separate crowded witness confirmed that this opt-in reaches the T4/D3D11 backend.
- No production fix is proposed here because the evidence isolates the lifecycle boundary but not yet the exact function dropping the second Again launch.
