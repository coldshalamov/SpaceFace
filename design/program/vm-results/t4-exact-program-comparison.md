# T4 exact presented-program comparison

Measured source: `8fe5092c8b88251a8c8e196c392abe469e812905` on the Windows/Tesla T4 lane, native Chromium ANGLE D3D11, 1280x720, High quality, frame cap 60, worker lane, fixed Round 12 tape `reference-round12-seed73311-600.json`.

## Verdict

Do not enable `exactPresentedProgramSelection` as a steady-frame optimization from this evidence. The candidate exercised the exact path (`exactProgramSeen=true`, `exactProgramCompared=true`) but submitted fewer pictures and had more long gaps on the matched native tape.

| arm | world submissions/s | 50ms+ submission gaps | submission gap p95 | completed tape ticks |
|---|---:|---:|---:|---:|
| ordinary presented-program path | 15.861 | 34 | 100.780 ms | 600/600 |
| exact presented-program selection | 12.379 | 116 | 124.970 ms | 600/600 |

Both arms matched the same observed asset revisions, used the same native backend, reached active Round 12, and completed the input tape with no page errors. The candidate screenshot/report pair is preserved for visual review.

Artifacts: [t4-exact-program-comparison.zip](https://app.devin.ai/attachments/53279745-c187-42b7-89a1-9de493dacbc0/t4-exact-program-comparison.zip) — `report.json`, `baseline.png`, and `candidate.png`.

Related diagnostic: a thirty-sample medium-quality input measurement with scene MSAA ablated to zero produced 45.3 Hz world cadence versus 44.6 Hz for the matched baseline, so MSAA is also not the accepted-presentation owner on this T4 route.
