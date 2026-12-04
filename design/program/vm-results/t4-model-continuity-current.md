# T4 ordinary Adventure model-continuity witness — current master

Run: 2026-12-04T01:09:18Z probe report on `7272fb70` (`Keep still asteroids drawn across pool admission changes`), ordinary Adventure seed 4242, headless Chrome on the NVIDIA T4 VM. Raw evidence remains at `.devshots/asteroid-appear/2026-12-04T01-09-18-361Z.json` plus the matching `-shot0` … `-shot5` PNGs; stdout log is `.devshots/vm-lanes/model-continuity-current.log`.

This is the post-fix witness for the merged cached-submission correction. The witness ran 5,088 sampled frames. Its GL ground-truth wrapper validated (`drawStamps=196`, `stampedObjects=184`, no context loss in the report).

## Case families

| family | current result | interpretation |
|---|---:|---|
| same-life actual draw loss after a prior draw | **present, dominant residual** | `rock:ast_rescue_rock` live entity 317 drew, then had 385 consecutive undrawn frames on one continuous on-screen stint before drawing again (~9.787 s late). Every frame was attributed `poolNotRegistered`; root chain remained visible, `geometryPending=false`, `pipelinesPending=false`, `sfAdmittedOnce=true`, authored state `authored`. |
| first-draw delay after promotion/admission | present but separate | metallic entity 1351 was undrawn 14 frames (~1.359 s) with `poolNotRegistered`, `pipelinesPending=true`, authored state `awaiting-authored-admission`; metallic entity 118 left/was removed undrawn after 6 frames (~305 ms) with `rootHidden` + `geometryPending`; these are first-admission/root-latch cases, not the same-life loss above. |
| dormant-ledger first reveal | present, bounded | common-rock dormant rows produced 68 `noMesh` reason frames. The largest first-draw delays were about 944 ms (ids 53/55), 754 ms (ids 30/36/44), 587 ms (id 16), 512 ms (ids 19/24), and 343 ms (id 13). These rows had no mesh/root and idle lane state, matching the locally investigated dormant-ledger first-reveal family. |
| pool batch handoff after mesh exists | much smaller residual | entity 63 accumulated 12 `poolNotSubmitted` frames after its initial no-mesh interval, inside a total ~1.676 s late episode. This is not the dominant residual. |
| ID reuse | not proven for the dominant residual | the probe does not record occupant generation in blink rows. However entity 317's loss was inside one continuous on-screen stint, did not close as `rowOrEntityGone`, kept the same bound mesh/root evidence, and later drew again; that is evidence for same-life loss rather than a clean ID-reuse artifact. Exact generation proof still requires a probe instrumentation follow-up. |

Aggregate counts: 5,983 on-time episodes, 20 late, 2 left undrawn, 2 removed undrawn. Reason frames were `poolNotRegistered=404`, `noMesh=68`, `poolNotSubmitted=12`, `rootHidden=10`. The blink counter is dominated by `rock:ast_rescue_rock|live` (`n=385`, all `poolNotRegistered`); `rock:ast_metallic|live` has 8 blink frames, 6 within one second of promotion.

## Owner assessment

The merged master fix does not eliminate the already-visible rescue-rock loss. Its evidence shape is not the ordinary promotion/root-latch family (no pending latch) and not the dormant-ledger first-reveal family (live, bound, previously drawn mesh). The highest-value remaining owner is the keyed asteroid-instance membership/direct-leaf handoff for an already admitted authored asteroid: the probe cannot find current pool membership while the previously drawable subtree stops producing real GL draws.

I am not shipping a production patch from this run alone because the report still lacks generation and leaf-level visibility provenance needed to distinguish a true orphaned pool record from a probe attribution blind spot. The bounded next instrumentation should record occupant generation, body-leaf `visible/adopted/poolLeafVisible`, and pool map key ownership in blink rows; if that confirms an orphaned adopted leaf with no `byEntity` record, the production fix belongs in asteroid pool membership lifecycle/re-registration, separate from the two families already under local investigation.
