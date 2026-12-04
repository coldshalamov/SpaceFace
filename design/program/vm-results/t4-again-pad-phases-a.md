# T4 Again pad-admission phase trace

## What a player now gets

One ordinary Foundry Again on published source `aa64d0ff9ed570042dea7dc2f8896e970049ec32` still misses the 3 s control target: click to first submitted thrust was **3393.59 ms** on native Windows T4 Chrome ANGLE/D3D11 at 1280x720 under one game lock. The first controlled picture was captured at `.devshots/play-route/t4-again-pad-phases/04c-again-controlled.png`; it shows the opened Round 1 door, live hull/HUD, incoming Wasp warnings, and 20 m/s player motion.

## Exact blocker and phase split

The first seal walk that still had pending authored upgrades was at page time **66185.875 ms**. The exact blocker pads were the two slurry-tank shop pads, both in `compiling-pipelines`:

| blocker pad | entity/root/file |
|---|---|
| `foundry-tap-west` | entity 304, root `d201f1db-997d-4da8-bcaf-105f3159ce5f`, `places/place_slurry_tank.glb` |
| `foundry-tap-east` | entity 305, root `b798f787-43e1-4078-9cae-67a1da64dcbb`, `places/place_slurry_tank.glb` |

The same measured request-to-native-draw shape applied to all four opening pads. Times are milliseconds inside `swarmAgainEvidence.padAdmissionTrace`:

| pad | decode | detached build | GPU compile/residency | first native draw after attach request | total request → native draw |
|---|---:|---:|---:|---:|---:|
| `foundry-crate` / `pods/pod_cargo_container.glb` | 8.5 | 99.6 | 964.6 | 6.8 | 1079.5 |
| `foundry-tap-west` / `places/place_slurry_tank.glb` | 8.2 | 99.7 | 964.7 | 6.5 | 1079.1 |
| `foundry-tap-east` / `places/place_slurry_tank.glb` | 8.0 | 99.7 | 964.7 | 6.3 | 1078.8 |
| `foundry-forge` / `places/place_drill_platform.glb` | 7.8 | 98.5 | 964.8 | 7.3 | 1078.4 |

The shared `detached-prepared` receipt recorded `policiesMs: 0`, `rendererChainMs: 963–964`, and `followupResidencyMs: 0`, so the measured blocker is the renderer GPU compile/residency chain rather than GLB decode or detached scene construction. Last native draw completed at **66620.015 ms**; first playable frame arrived at **67424.720 ms**, leaving **804.705 ms** of post-draw/published wait. Last `published` receipt was at **66613.780 ms**, or **810.940 ms** before first playable frame. Reveal followed at **68054.495 ms**, input dispatch at **68064.005 ms**, and motion submit/control at **68130.945 ms**.

## Receipts and errors

All four attached draw results were present and successful: `ok: true`, `nativeDrawObserved: true`, five to ten drawn leaves, and `reason: null` only as the normal no-error field. No pad admission job was dropped or missing; `dropped` was 0. The browser run had zero console errors, zero page errors, and zero failed requests. Page WebGL evidence recorded three `createProgram` calls and six `compileShader` calls in the Again leg.

## Still wrong or unverified

- This is one ordinary Again sample, not a repetition distribution.
- The phase trace identifies the blocking pads and the large compile/residency leg, but it does not yet split shader compilation from texture/buffer residency inside `rendererChainMs`.
- The target failure text (`3394 ms` vs 3000 ms) is expected measurement output for this probe, not a probe malfunction.

[Raw capture archive](https://app.devin.ai/attachments/66535394-0d5a-4622-9b54-e05a4e5fdf26/t4-again-pad-phases.zip)
