# T4 Adventure front continuity witness

Date: 2026-12-04
Source SHA: `6a09827aebbd967ff98ffc63b4e22f0322e0756a`
Route: ordinary title `New Game → Launch`, Adventure, native headless Chromium on Windows/T4
Viewport: 1280x720
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Command shape: one locked `probe-asteroid-appear --headless --ordinary-title --width=1280 --height=720 --flight-ms=175000` run
Raw artifact kept on VM disk: `.devshots/asteroid-appear/2026-12-04T05-55-41-084Z.json` plus screenshots in the same folder

## Scope note

This run completed before the later `d56861a9` first-flight-hold fix and before mobile probe commit `57b2f093`. It already included `ce90cc3b` direct-authored admission diagnostics and `6cd5c34c` post-yield visibility prioritization. Treat it as preserved pre-first-flight-fix evidence, not as the final verdict on that newer fix.

## Verdict

Dormant common rocks were clean in this route: 3999/3999 dormant episodes drew on time with zero late, left-undrawn, or removed-undrawn cases. The remaining front-continuity defect moved to direct-authored rescue rock presentation: rescue rock `315` had two single-frame `authoredDirectNotDrawn` exits and one 187 ms late draw, despite the mesh being bound, resident, not pending, not geometry/pipeline pending, admitted once, and urgent at the contact horizon.

No promotion occurred in this run, so live-promotion root continuity remains unproven.

## Key evidence

- accepted frames: 2119
- context losses: 0
- sampler errors: 0
- counts: 6558 on time, 2 late, 2 left undrawn, 0 removed undrawn
- rescue rock live: 35/38 on time, 1 late (187 ms), 2 left undrawn; reason `authoredDirectNotDrawn` in 4 frames
- rescue wall live: 466/467 on time, one 117 ms late `poolNotSubmitted`, then drew
- common rock dormant/live: all episodes on time

For rescue rock `315`, the first miss had:

- `authoredAssetState=authored`, `authoredGeologySkin=true`
- `sfAdmittedOnce=true`, `geometryPending=false`, `pipelinesPending=false`, `residencyHeld=false`
- mesh bound and resident, queue idle or draining urgent batch preparation
- `authoredPath.contract=direct-authored`, `firstBlocker=null`
- mesh scan: 7 meshes, 2 visible, 5 hidden; visible `LOD1_Stone` mesh present (`bodyLeafPresent=false` is intentional for authored geometry and is not a blocker)
- urgency: `urgent=true`, reason `contact-horizon`

## Owner boundary

This is no longer dormant pool admission or a missing mesh root. In the two captured true color-pass transitions, the root is mounted/visible and layer-compatible, while the effective-visible `LOD1_Stone` leaf is layer-compatible but `frustumCulled=true`, `inFrustum=false`, and `drawn=false`. The archived coarse `firstRoot.frustum` check still records the root in-frustum. Therefore the preserved evidence separates coarse root eligibility from exact leaf frustum intersection; it does not prove an authored body-leaf submission failure. Per-leaf evidence exists only on miss-transition frames 31 and 45, not on every episode sample.

## ID 315 raw receipt

The compact extraction is `design/program/vm-results/t4-adventure-id315-receipt.json`; the frame-31 tied image is `design/program/vm-results/evidence/t4-adventure-id315-frame31.png`. It preserves the three same-occupant (`id=315`, `generation=71`) `authoredDirectNotDrawn` episodes, their first projection/root/blocker fields, elapsed missed frames, the two captured color-pass transitions, and the accepted prior-draw receipts. No separate `acceptedColorReceipts` array exists in the original archive. The original full raw receipt remains only on VM disk at `.devshots/asteroid-appear/2026-12-04T05-55-41-084Z.json`.

## Promotion gap

The flyby/cluster route timed out before a live promotion (`promotions: []`). Therefore this run does not satisfy the root-continuity-across-promotion requirement; that must be checked after the first-flight-hold fix on current master.
