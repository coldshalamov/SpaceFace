# T4 packed-HDR input-cadence check

Measured source: `8fe5092c8b88251a8c8e196c392abe469e812905` on the Windows/Tesla T4 lane, native headless Chromium ANGLE D3D11, 1280x720, ordinary Swarm launch, `qualityPreset=medium`, frame cap 60, seed 0, `helios_core`, round 1.

## Verdict

Packed HDR is **not** a shipping candidate for the accepted-input cadence problem. The matched thirty-sample runs have essentially the same world-submission cadence and per-draw interval; the small remaining difference is inside run-to-run noise. The input-latency median also does not improve.

| arm | submitted | timeouts | median input latency | world cadence | draw interval p50 | draw interval p95 |
|---|---:|---:|---:|---:|---:|---:|
| current RGBA16F baseline | 21/30 | 9 | 96.625 ms | 44.60 Hz | 22.420 ms | 33.205 ms |
| temporary packed-HDR `all` | 23/30 | 7 | 146.230 ms | 45.33 Hz | 22.060 ms | 33.165 ms |

The temporary measurement patch only forced `packedHdr` to `all` outside High quality in `src/render/renderer.js`; it is included in the artifact zip for review and was not committed. The checkout was returned to the exact measured source afterward.

This agrees with the older native packed-HDR experiment recorded in `design/perf/PERF_2026_10_14.md`: the format saves render-target bytes but has not shown a consistent speed gain. Because the performance premise is falsified, no visual-quality risk was taken and no source PR is justified from this experiment.

Artifacts: [t4-packed-hdr-input-check.zip](https://app.devin.ai/attachments/ab04e080-3db4-4028-b5db-50d9e005e329/t4-packed-hdr-input-check.zip) — both `report.json` files, smoke logs, and the temporary patched renderer used for the candidate arm.

Next decision: leave packed HDR opt-in/experimental and look elsewhere in the presentation/render-submit path for the input-cadence owner.
