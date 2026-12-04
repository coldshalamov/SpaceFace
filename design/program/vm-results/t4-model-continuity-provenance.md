# T4 model-continuity provenance witness

Run: instrumented 175 s ordinary Adventure seed 4242 on merged probe commit `d7d093d6`, NVIDIA T4 VM. Raw evidence remains at `.devshots/asteroid-appear/2026-12-04T01-23-59-069Z.json` and matching screenshots; log `.devshots/vm-lanes/model-continuity-mesh-provenance.log`.

## Verdict

The dominant already-visible loss is **not keyed asteroid-pool registration**. Entity 317 generation 70 (`rock:ast_rescue_rock`) again produced a continuous same-life GL-draw hole: 276 undrawn frames, about 6.91 s, after having drawn and before drawing through `subtree` again. It remained unlatched (`geometryPending=false`, `pipelinesPending=false`), already admitted (`sfAdmittedOnce=true`), authored, and on glass.

The instrumented provenance rules out the earlier attribution: `bodyLeafPresent=false`, so there is no asteroid instance body leaf and `poolNotRegistered` is a probe misattribution for this authored geology root. The same blink rows show seven meshes in the root, five hidden and two visible; `LOD1_Stone` itself was `visible=true` and not pool-adopted. Thus the residual owner is below the root latch and outside the asteroid pool: authored geology LOD/subtree draw submission or frustum/bounds culling. Exact production repair still needs per-mesh effective visibility, `frustumCulled`, world bounds, and material/program state captured in the same blink row.

Other families remained separate: metallic live blinks were mostly short `rootHidden` promotion/root-latch cases (7 of 8 within 1 s of promotion); one common-rock `poolNotSubmitted` frame occurred; dormant first-reveal `noMesh` remained a separate family.

Totals: 18,979 on-time episodes, 21 late, 9 left undrawn, 3 removed undrawn. Blink totals: rescue rock 276 `poolNotRegistered` frames (misattributed as above), metallic 7 `rootHidden` + 1 `poolNotRegistered`, optic stone 2 `rootHidden`, common rock 1 `poolNotSubmitted`.

## Rescue rock bounds follow-up

The probe classified the rescue rock using its 12 WU descriptor radius. The live recipe and authored LOD1 geometry give a native collision hull with a 3.187 WU radial extent and a bulk render sphere of 3.180 WU. Both visible leaf spheres contain the mounted origin. A CPU camera check reproduced positions near the frustum edge where the probe sphere enters the frame while Three culls both leaves. The broader probe sphere leaves open how many frames should contain rescue-rock pixels. Capture the same frame’s rendered leaf bounds, camera layers and draw guard decision before attributing the recorded gap to a player-visible disappearance. The art and collision fit agree.
