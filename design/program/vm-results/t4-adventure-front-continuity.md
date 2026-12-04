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
- mesh scan: 7 meshes, 2 visible, 5 hidden; visible `LOD1_Stone` mesh present, but `bodyLeafPresent=false`
- urgency: `urgent=true`, reason `contact-horizon`

## Owner boundary

This is no longer dormant pool admission or a missing mesh root. The direct-authored path has a visible LOD mesh and a resident bound root, yet the accepted color pass does not stamp a real draw for one to two frames. The next owner is the direct-authored body-leaf/draw submission mapping: the probe cannot identify a first blocker because `firstBlocker=null` even while the accepted-draw stamp is absent.

## Promotion gap

The flyby/cluster route timed out before a live promotion (`promotions: []`). Therefore this run does not satisfy the root-continuity-across-promotion requirement; that must be checked after the first-flight-hold fix on current master.
