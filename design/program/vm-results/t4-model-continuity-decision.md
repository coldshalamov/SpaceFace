# T4 model continuity decision trace

## Verdict

The dominant already-visible authored-rock loss is now isolated one level deeper: the visible rescue-rock meshes stopped being submitted to Three.js `renderBufferDirect`; they were not rejected by the renderer's residency, texture, program, or presented-detach guards at the first miss.

On the fresh 175 s ordinary Adventure route, rescue rock entity `317` generation `70` had one exact GL draw at probe frame `31`, then no GL draw at frame `32` and stayed undrawn for `308` consecutive probe frames. At that transition the root was still visible and frustum-contained, `sfAdmittedOnce=true`, `geometryPending=false`, `pipelinesPending=false`, and both visible authored leaves (`LOD1_Stone`, `LOD1_Stone_strata`) were effectively visible, layer-compatible with the camera, inside the probe frustum, and had their prior `renderBufferDirect`/GL draw stamps on frame `31`. Their per-leaf decision at frame `32` was `not-submitted`, not a render-guard reason.

That narrows the production owner to the authored-root submission path above the leaf draw guard: scene traversal/project-object visibility state, an ancestor visibility/culling decision, or the authored-root LOD/subtree state transition. The trace did not observe texture refusal, residency refusal, missing/not-ready program, layer mismatch, or leaf-local frustum culling for the long rescue-rock hole.

## Run

- Machine: Windows VM, NVIDIA Tesla T4, ANGLE/D3D11.
- Checkout: probe branch built on master `0f9dd84dea` (`0203dd20` at run time).
- Route: ordinary Adventure developer `game:new` entry, seed `4242`, 175 s moving-camera witness.
- Command: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-asteroid-appear.mjs --headless --seed=4242 --flight-ms=175000` with `SF_PROBE_BROWSER` pointed at the VM Chrome.
- Result: 3,866 probe frames, zero graphics-context losses.
- Raw report: `.devshots/asteroid-appear/2026-12-04T01-37-14-658Z.json`.
- Captured frames: `2026-12-04T01-37-14-658Z-rescue-0.png` plus `-shot1` through `-shot5` in the same directory.

## Exact rescue-rock transition

| Field | Evidence |
|---|---:|
| Entity / generation | `317` / `70` |
| Exact prior draw | probe frame `31`, tape tick `8`, route `subtree` |
| First missing frame | probe frame `32` |
| Consecutive undrawn frames | `308` |
| Recorded blink reason | `poolNotRegistered` (stale coarse attribution; disproved by authored subtree) |
| Root state | visible, in frustum, `sfAdmittedOnce=true`, no geometry/pipeline pending |
| Authored state | `authored` |
| Keyed body leaf | absent (`bodyLeafPresent=false`) |
| Meshes in authored root | 7 total, 2 visible, 5 hidden |
| Visible leaves | `LOD1_Stone`, `LOD1_Stone_strata` |
| Per-leaf bounds/frustum | both intersected the probe frustum |
| Per-leaf layers | matched the camera layer mask |
| Guard outcome | no current-frame `renderBufferDirect` invocation; decision `not-submitted` |

## Other rare-transition families

| Family | Exact outcome | Classification |
|---|---|---|
| Near-promotion live metallic rock | `Asteroid_<id>` ancestor hidden exactly at promotion (`promotedMsAgo=0`) while geometry was pending; entities `110` generation `450` and `118` generation `459` | near-promotion root latch / first-admission family, not the long authored rescue-rock hole |
| Loading authored metallic rocks | `PlaceProp_AuthoredAssetBoundary` hidden while `authoredAssetState=loading`; entities `1362`–`1365` generations `454`–`457` | first-admission/root-latch family |
| Live common/optic rocks | visible meshes in frustum but `not-submitted` while `geometryPending`/`pipelinesPending` and before first admission (`272` generation `491`, `163` generation `694`, `160` generation `821`) | first visible deadline misses / admission readiness, distinct from same-life post-draw loss |
| Live metallic `1354` generation `443` | the authored mesh's transformed bounds were outside the probe frustum at the transition despite the coarse `inGlass` flag | possible camera-edge/bounds case; not a guard failure and not a long loss |
| Dormant rocks | dormant metallic rows had no late episodes; dormant common-rock misses were predominantly `noMesh` before first reveal | dormant first-reveal/admission family, not same-life disappearance |

## Population-level outcome

| Kind/state | Episodes | On time | Late | Left undrawn | Removed undrawn | Dominant residual |
|---|---:|---:|---:|---:|---:|---|
| rescue rock live | 33 | 32 | 1 | 0 | 0 | one long same-life authored-subtree non-submission |
| common rock live | 809 | 804 | 4 | 1 | 0 | first-admission `noMesh`, `poolNotSubmitted`, or non-submission |
| metallic live | 510 | 497 | 9 | 2 | 2 | near-promotion root/admission readiness |
| common rock dormant | 1,629 | 1,618 | 9 | 1 | 1 | dormant first-reveal `noMesh` |
| metallic dormant | 436 | 436 | 0 | 0 | 0 | no late episodes |
| optic stone live | 5,466 | 5,465 | 1 | 0 | 0 | one first-admission readiness miss |
| optic diamond live | 1,982 | 1,982 | 0 | 0 | 0 | none |
| crystalline live | 38 | 38 | 0 | 0 | 0 | none |

## Interpretation for the local repair trace

The exact long blink no longer points at keyed asteroid-pool registration or the low-level draw guard. The authored leaves drew through the subtree path and did not reach `renderBufferDirect` on the next observed frame. The separate animation callback reported compatible bounds, layers, and effective visibility. The renderer can restore temporary layer and visibility masks before that callback samples the graph, so this trace does not establish eligibility at projection time. The repair trace should therefore inspect what mutated the authored root or its ancestors between those frames: promotion/root visibility latches, authored LOD selection, culling state, or object-admission bookkeeping that can remove the root from scene traversal without changing leaf-local visibility.

No production repair is included here. The probe change is diagnostic-only: it records prior exact draws and rare miss-transition leaf decisions; it does not alter scene visibility, pooling, admission, input, simulation, art, fog, or culling.
