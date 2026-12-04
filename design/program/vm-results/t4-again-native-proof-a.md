# T4 Again native Tap proof witness

## Result

On clean published master `57b2f0933e709dd34b82175db217e2f8d14b9f7e`, one ordinary 720p native ANGLE/D3D11 Foundry Again still did **not** activate selected-program reuse. Both slurry-tank pads repeated full detached preparation, then completed their own attached native draws before first playability. The ten-restart series was therefore not started.

First accepted thrust was submitted **3,858.765 ms** after the ordinary Again click. There were zero console errors, page errors, or failed requests. Raw archive: <https://app.devin.ai/attachments/c506ff5b-b2de-4756-9193-0c9d269157fb/t4-again-native-proof-a.zip>

## Ordinary clean run

Route: ordinary title → Swarm launch → Run over → Again, under `scripts/fleet/game-lock.mjs`, 1280×720, native Tesla T4 D3D11. Command used the established `--again-pad-trace` probe with label `t4-again-native-proof-a`; no compatibility shims or source edits were present.

| Receipt | Time |
|---|---:|
| Again click | 74,740.645 ms page time |
| first playable frame receipt | 77,780.275 ms |
| reveal observed | 78,477.475 ms |
| first accepted thrust | 78,599.410 ms |
| click → first accepted thrust | 3,858.765 ms |

| Pad | detached prepare | attached draw | publication | native draw receipt | reuse verdict |
|---|---:|---:|---:|---|---|
| `foundry-tap-west` / `place_slurry_tank.glb` | 189 ms renderer chain | requested 75,803.550 ms | 75,803.820 ms | ok at 75,806.765 ms; native draw observed; 9 leaves | no reuse: no `reused-native-preparation`; full detached preparation ran |
| `foundry-tap-east` / `place_slurry_tank.glb` | 188 ms renderer chain | requested 75,803.830 ms | 75,804.025 ms | ok at 75,807.230 ms; native draw observed; 9 leaves | no reuse: no `reused-native-preparation`; full detached preparation ran |

Both pad publications preceded the first playable frame receipt by about 1.98 s, and both attached draws also preceded it by about 1.97 s. No ordinary fallback or resource error was recorded.

## First mismatch evidence

The clean production trace has no strict-key dump because the production decline path returns before exposing which dependency failed. I therefore ran two local diagnostic repetitions with temporary probe-only logging in `src/render/foundryTapPreparation.js`, `src/render/visualOverrides.js`, and `scripts/probe-player-build.mjs`; those files were restored afterward and are not part of the measured clean arm.

The first explicit dependency failure captured was during the opening cohort admission, before Again: both Tap pads were in `mode=loading` but had `cookedSectorSame=false` (`currentSectorId=sector_helios_prime`, `cookedSectorId=null`) and `requiredOpening=false`. Despite that ineligible reuse gate, the exact native draw proof did later record two 9-leaf slurry-tank proofs. In the diagnostic Again attempt, the Tap boundaries decoded and detached-built but did not reach a reuse verdict/publication before the witness serialized control, so the strict selected-program comparison never emitted a first divergent program field.

Consequently the precise current blocker is still upstream of a strict program-key mismatch: the run reaches full pad preparation without ever emitting `reused-native-preparation`. The strongest exact facts are the missing reuse verdicts, repeated 188–189 ms detached renderer chains, and completed per-pad native draws above.

## Still unverified

- No ten-restart series: reuse was inactive.
- No claim that the exact selected-program proof is wrong; the diagnostic did not reach a strict key comparison.
- The remaining Again latency target is still unmet: 3.859 s versus the 3.0 s probe target.
