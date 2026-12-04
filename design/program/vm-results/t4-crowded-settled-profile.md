# T4 crowded Foundry settled-fight profile

Date: 2026-12-04
Source: master `2d633463918da814ba96cdeb3296f233b69b4307`
Hardware: Windows/T4, driver 596.86, native Chromium `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Evidence copied here: `design/program/vm-results/evidence/crowded-settled-t4-2d633463/`; full raw output remains under `.devshots/crucible-cpu-profile/t4-crowded-cpu-current9` and `.devshots/crucible-cpu-profile/t4-crowded-frame-current` on the VM.

## Verdict

The settled crowded Foundry window is limited by the **main-thread presented render pass**, not the worker simulation and not tactical AI. In the instrumented frame window the mean callback was 15.4 ms, of which `present` was 13.9 ms and the render subphase 10.9 ms; `sim` was only 1.0 ms and UI 2.2 ms. In the separate shipped-default CPU window, the inclusive hot path was `presentationRunner.frame` → `presentLastCompletedSnapshot` → `drawPreparedFrame` → Bloom `renderScenePass` → Three `renderObjects`/`renderBufferDirect`.

The concrete owner that can remove work is the **presented draw-submission path** (`src/render/bloom.js`'s per-draw `unreadyDrawGuard`, `src/render/packageCpuDetach.js`'s `preparePresentedDraw`, and the Three draw/program/uniform work they wrap). The useful optimization is fewer presented draws/material or program switches plus cheaper per-draw readiness checks; worker/AI changes are not the first-order fix for this window.

## Settled window validity

The bare CPU capture used the public title → Customize Swarm → More → seed `4242` → Madame Kiln’s Foundry → preparation → Launch round 1 route. After 75 s of flight settling, the profile began at sim time 77.983 s with all 10 wave-1 survival ships/drones present and ended at 110.667 s still with all 10 present and 56 entities. World pace inside the bare profile was 1.000x (32.683 sim s in 32.665 wall s), so this is a settled crowded fight whose simulation is keeping time.

The current public preparation offered the valid `Launch round 1 without a gun` choice. The probe accepted that current label and therefore this window had zero player projectiles; it is crowded ship/room/render evidence, not projectile-storm evidence. That bound is deliberate in this report rather than hidden.

## Pass timing and census

Instrumented settled window (`frame-report.md`):

| Measure | Result |
|---|---:|
| callback p50 / p95 / mean | 13.7 / 24.2 / 15.4 ms |
| callbacks over 33.4 ms | 65 |
| mean sim phase | 1.0 ms |
| mean present phase | 13.9 ms |
| mean render subphase | 10.9 ms |
| mean UI phase | 2.2 ms |
| mean VFX / feel / admission | 0.4 / 0.1 / 0.0 ms |
| end hostiles / entities / programs | 9 / 45 / 242 |
| visible point / spot / directional lights | 3/3, 4/4, 3/4 |

The current probe's final `draw calls: 0` is a harness artifact: it reads `renderer.info.render.calls` after Three's per-frame reset. It is not used as a zero-draw conclusion. The existing Round 5 draw census from `t4-crowded-stage.md` remains the useful magnitude check: median 92 draw calls in the crowded fight. This report's CPU owner does not depend on the invalid zero counter.

## CPU attribution outside the instrumented interval

The bare CPU profile ran without perf counters, DOM instrumentation, screenshots, or the pixel reader. It sampled at 200 us for 32.665 wall seconds. Whole-machine CPU use was 38.5% of 8 logical cores. Top inclusive rows from `active.cpuprofile` were:

| Inclusive CPU | Function |
|---:|---|
| 5.276 s | `presentationRunner.frame` |
| 4.812 s | `presentLastCompletedSnapshot` |
| 4.676 s | `runRenderUpdatePhase` |
| 2.507 s | `drawPreparedFrame` |
| 2.246 s | Bloom `render` / timed pass group |
| 2.130 s | `renderScenePass` |
| 1.692 s | Three `renderObjects` |
| 1.601 s | `unreadyDrawGuard` |
| 1.233 s | Three `renderBufferDirect` |
| 1.121 s | `prepareFrame` |
| 0.893 s | Three `setProgram` |
| 0.471 s | `syncEntityViews` |
| 0.405 s | `advanceSimulation` |

Self-time attribution agrees with the same owner: Three is the largest attributed source file, with `renderBufferDirect`, `setProgram`, uniform refresh/upload and vertex-array binding prominent. `unreadyDrawGuard` and `preparePresentedDraw` add per-draw readiness cost around that submission. `(program)` is large but unattributed by the V8 profile, so it is not used to name an owner. GC was only 0.3% of the bare profile.

## Harness repairs in this branch

The measurement required narrow harness updates, not production shims:

- `crucibleToArmory` now opens the current Swarm front's **More** view before looking for detailed mode/arena/seed controls.
- Already-selected mode/arena tiles are not clicked again.
- `armoryLaunchWord` strips the current visible `Enter` key hint as well as the older `Esc` suffix.
- The probe uses the current public arena name `Madame Kiln’s Foundry`, accepts the current valid `Launch round 1 without a gun` label, and actually honors `SPACEFACE_CRUCIBLE_SETTLE_MS` in `--bare-active` mode.

The successful seeded public route is itself validation of those harness repairs. No production game code changed.

## Limits and next measurement

- This is not a projectile-heavy window because the current public no-gun opening was used. A follow-up should select/install a free gun through the current armory UI and repeat only if the projectile-heavy owner is in doubt.
- The instrumented frame pass uses the established non-bare probe settings and is therefore timing evidence, while the bare CPU profile is the shipped-default attribution evidence; the two are deliberately separate so the CPU profiler is outside the pass-timed interval.
- A bounded paired comparison is justified only for a change in the presented draw-submission owner (batching/material-program reduction or cheaper readiness checks), not for worker/AI.
