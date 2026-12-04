# T4 Adventure world pace and asset check

Source `1b0bf36c1f5859a6d93d68d490f7dfaf7caee626`; Windows/T4, NVIDIA driver 596.86; Chrome reports `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. Ordinary title → New Game Adventure → staged Ceres flight, 1280×720, game lock. Raw witnesses remain at `.devshots/asteroid-appear/2026-12-04T12-24-48-438Z.json` (ordinary) and `.devshots/asteroid-appear/2026-12-04T12-30-28-299Z.json` (system-profile attribution) on the VM.

## Result

World pace is close to real time but misses the release target on this T4 run: **0.983×** over the final 60 s (58.917 sim s / 59.990 wall s). This does not reproduce the laptop's 0.48× collapse.

| Metric | Ordinary witness |
|---|---:|
| world pace | **0.983×** |
| accepted-frame gap p50 / p95 / p99 | 38.9 / 55.6 / 69.2 ms |
| worker complete-step p95 | 17.64 ms median window; 19.01 ms worst window |
| worker complete-step p99 / max | 27.45 / 360.73 ms |
| worker steps in final 15 s windows | 889–897 of ~900 owed ticks |

The presentation frame gaps are separately poor (~26 fps median), but the worker is the world-pace owner: its completed-step cost sits at/above the 16.7 ms frame period in the tail, with small shed/deferred counts. In the separate instrumented attribution run (not valid as an uninstrumented timing result), per-system profiling measured 5469 ticks and ranked top-level owners as **physics 23.3%** (mean 3.05 ms/call; nested `physics.authority` 2.828 ms, `physics.worldStep` 2.376 ms), **plants 12.0%** (1.606 ms), and **tacticalAI 12.0%** (1.892 ms; `tacticalAI.classify` 0.953 ms). Render/publication is not the primary world-pace owner in that evidence: projection p95 stayed about 4.2–4.8 ms while worker step p95 was 19.3–21.5 ms in the profiled late windows.

## Asset frames

I opened the first-flight and Ceres start frames in `evidence/adventure-world-pace-t4/`. No missing, black, or obviously wrong asset is visible after the asset-bank landing: the player ship, station geometry, HUD, nebula/starfield, markers, and lighting render. The first Ceres frames are sparse because the camera is pointed into open space; that is composition, not evidence of a missing mesh. One first-flight frame shows a translucent trailing/overlay ship-shaped effect behind the hull; I do not classify it as a defect without a design reference.

## Related continuity residual

The same ordinary witness still had small model-admission residuals, not long loss: 4 late and 4 left-undrawn episodes out of 18752, dominated by short `poolNotSubmitted` episodes (worst 86 ms). The instrumented run had one 406 ms common-rock late episode with the same reason. These are much smaller than the world-pace gap and are not the owner of the 0.983× result.

## Evidence

- Compact extract: `evidence/adventure-world-pace-t4/witness-extract.json`
- First flight: `evidence/adventure-world-pace-t4/2026-12-04T12-24-48-438Z-first-flight-0.png`, `-first-flight-2.png`
- Ceres start: `evidence/adventure-world-pace-t4/2026-12-04T12-24-48-438Z-ceres-start-0.png`, `-ceres-start-2.png`

## Decision

Do not use the laptop 0.48× measurement as a T4 release blocker. The T4 result is a marginal world-pace miss owned by authoritative worker step cost, with physics the largest profiled subsystem and plants/tacticalAI the next tier. Presentation frame rate needs a separate render-owner measurement.
