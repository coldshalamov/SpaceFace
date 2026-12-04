# T4 native model-continuity reproduction

Lane 2 owner evidence for the report that models arrive late and already-visible models vanish while the camera moves.

## What a player now gets

The native T4 reproduction confirms both classes, but they are not one bug:

1. **First-visible deadline misses are real and frequent enough to see.** In the ordinary Adventure moving-camera probe, 18 of 2,062 frustum-entry episodes drew late; five left the frustum before ever drawing and three were removed before drawing. The worst clustered cases were ordinary rocks projected near the center of the screen with no mesh at all.
2. **Already-visible loss is real but rarer.** Rescue rock entity `317`, occupant generation `70`, had already drawn as a subtree, then issued no real color-pass draw for frames 36–43 (about 334 ms) while its root remained in the frustum. The first failing reason was `poolNotRegistered`, not occlusion, a missing pose, GPU-context loss, or a visibility-flag-only inference.
3. **Promotion/admission handoff is the concrete owner for the longest measured hole.** Common rock entity `411`, occupant generation `1051`, was projected near the player at 22–28 WU for 39 consecutive presented frames (about 1.74 s) with no GL draw. Its root was in the frustum, its pose matched the entity, it was adopted into the asteroid instance pool, but it was not submitted while admission was in a pipeline-compile batch (`compile:760`). It first drew on frame 3218 through the subtree path.

No art, fog, culling, population, input, resolution, or simulation setting was changed.

## What was checked and what it showed

Checkout: `6da7e81af4e572b177bc3f2975ad99667215e4c9` (`master` after PR #1147).

Renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`.

### Foundry tape screen

Command:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/probe-adaptive-combat-pace.mjs --hardware --full-buffer --arrival-witness --tape=design/program/vm-fixtures/reference-round12-seed73311-600.json --out=.devshots/vm-lanes/t4-current-model-continuity
```

with `SF_CHROMIUM=C:\devin\chrome\chrome-win64\chrome.exe` because the Playwright Chromium executable is not installed on this VM.

Result: completed. The player Hornet and both Wasps drew on their first eligible frames. Three rocks remained `unknown-authored-admission` in that harness; this is a probe-provenance limitation for instanced rocks, not proof of absence. The witness also stops tracking a life after its first authored draw, so it cannot answer disappearance/reappearance. That is why the moving-camera ground-truth probe below owns the verdict.

Raw output preserved at:

- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-current-model-continuity\report.json`
- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-current-model-continuity\steady-arrival-25.png`
- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-current-model-continuity\steady-arrival-66.png`
- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-current-model-continuity\steady-arrival-230.png`

### Ordinary Adventure moving-camera segment

Command:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/probe-asteroid-appear.mjs --headless --seed=4242 --flight-ms=175000
```

with `SF_PROBE_BROWSER=C:\devin\chrome\chrome-win64\chrome.exe`.

The probe boots the real game route, moves the camera through diamond and cluster passes, wraps the presented color pass and real WebGL draw functions, and separates an actual GL draw from a visibility flag. Ground truth was valid: 558,106 draw stamps, 4,758 sampled frames, no context loss.

Totals:

| Outcome | Count |
|---|---:|
| on-time episodes | 2,036 |
| late episodes | 18 |
| left frustum undrawn | 5 |
| removed undrawn | 3 |
| peak simultaneously on-screen but undrawn | 11 |

Important cases:

| Entity/life | Recipe | Evidence | First concrete reason | Owner reading |
|---|---|---|---|---|
| `317` gen `70` | `ast_rescue_rock` | Already drawn, then no GL draw frames 36–43 (~334 ms); root still in frustum; distance 75 WU | `poolNotRegistered` while authored | asteroid instance registration/leaf handoff |
| `411` gen `1051` | `ast_common_rock` | 39 frames (~1.74 s) at 22–28 WU before first draw; adopted but `submittedIndex=-1`; first draw frame 3218 | `poolNotSubmitted` with `pipelinesPending`; lane stage `compile:760` | live geometry admission compile backlog / keyed-pool submission handoff |
| `442` gen `1075` | `ast_common_rock` | First drew frame 3352, hidden again frames 3353–3354 (~79 ms), 66 ms after promotion | `rootHidden` with `geometryPending` | promotion replacement hidden before the prior visible representation is preserved |
| `453` gen `1074` | `ast_common_rock` | First drew frame 3352, hidden frame 3353 (~20 ms), 66 ms after promotion | `rootHidden` with `geometryPending` | same promotion admission latch |
| `63` | `ast_common_rock` | projected center-screen at 33 WU for 10 frames (~733 ms), then left without drawing | `noMesh`; no bound mesh; lane idle | nearby ledger/mesh materialization did not admit the rock before glass |
| `13` | `ast_common_rock` | dormant, center-screen at 73 WU, drew 620 ms late | `noMesh`; lane idle | same first-arrival materialization owner |

Two nearby preserved frames for the longest center-screen hole:

- frame 3181: `C:\Users\Administrator\repos\SpaceFace\.devshots\asteroid-appear\2026-12-03T15-54-46-467Z-shot1.png` — entity `411` projected at screen `(764,460)`, distance 22 WU, no GL draw.
- frame 3205: `C:\Users\Administrator\repos\SpaceFace\.devshots\asteroid-appear\2026-12-03T15-54-46-467Z-shot2.png` — same life projected at `(920,379)`, distance 24 WU, still no GL draw.

In both frames the ship, nearby large rocks, HUD, weapon fire, and other asteroid instances are visible; the projected position of entity `411` is empty. This is actual-draw evidence, not a visible-flag reading.

Raw report: `C:\Users\Administrator\repos\SpaceFace\.devshots\asteroid-appear\2026-12-03T15-54-46-467Z.json`.

## What is still wrong or unverified

- I did not ship a production patch in this evidence pass. The small visibility-gate change would be the wrong fix: the measured long hole is admission/readiness work (`pipelinesPending` plus a large compile batch), and simply overriding the gate would move shader/upload cost back into the presented frame.
- The concrete next owner is the live geometry admission/keyed asteroid-instance handoff: an on-glass promoted rock can wait behind a compile batch while neither its instanced submission nor its direct leaf is eligible. The short `rootHidden` promotion blinks also need a same-envelope stand-in or delayed source-leaf retirement, not a visibility-flag hack.
- The first-arrival `noMesh` cluster is a separate owner: dormant/common rows can project inside the readable glass before the nearby-ledger walk has materialized any mesh, with the admission lane idle.
- Entity ids recycle. The probe keys first draws by occupant generation, but its episode/blink grouping is still id-based; the generation-stamped cases above are the reliable evidence.
