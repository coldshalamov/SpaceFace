# T4 accepted-color Adventure continuity witness

Date: 2026-12-04
Lane: VM Lane 2, native Windows/T4 Chrome WebGL through ANGLE D3D11
Probe base: published `dd11ed889241fce9cd8156cc8e6e22e741ada370` plus probe-only viewport/title-route arguments on this branch
Viewport: fixed 1280x720
Raw evidence kept on VM disk:

- Developer-launch witness: `.devshots/asteroid-appear/2026-12-04T03-44-06-301Z.json`, log `.devshots/asteroid-appear-current.log`, five screenshots beside the JSON.
- Ordinary-title verification: `.devshots/asteroid-appear/2026-12-04T03-52-15-380Z.json`, log `.devshots/asteroid-appear-ordinary.log`.

## Result

The remaining long rescue-rock loss was **not reproduced** on either route with accepted world-color submissions as ground truth.

| route | launch | rescue-rock on-time episodes | same-life loss | blink/miss transition |
|---|---|---:|---|---|
| bounded moving-camera witness | developer `game:new` event | 27/27 on time, 0 undrawn | none | none for rescue rock |
| verification | ordinary title New Game -> Launch | 43/43 on time, 0 undrawn | none | none |

The rescue target was same-life in each route (`317` in the developer-launch seed-4242 witness, `321` in the ordinary-title random seed `3793767400`). Every tracked on-screen rescue episode closed `onTime`; no same-life draw gap occurred, so there was no transition at which to sample leaf mask/frustum/upload readiness. `rescuePassTransition` is null in both reports.

The actual GPU/backend in both runs was `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. Probe ground truth passed: real GL draw functions and `renderBufferDirect` were wrapped, stamped objects were in the presented scene, and the run counts only engine-accepted world-color submissions.

## Accepted consecutive-frame coverage

For rescue rock, accepted coverage inside tracked on-screen episodes was 100%: 27/27 episodes in the developer-launch run and 43/43 episodes in the ordinary-title run had `undrawnFrames=0`. No consecutive-frame loss episode, miss transition, or rescue color-pass transition was recorded.

Across all developer-launch asteroid/optic entries, 12671 episodes closed on time, 24 closed late, five left the frustum undrawn, and none were removed undrawn. The dominant families were clean: rescue rock 27/27, metallic dormant 221/221, optic stone live 4486/4486, optic diamond live 1139/1139, optic stone dormant 213/213.

## Residual non-rescue cases

The developer-launch witness still has narrower non-rescue residuals:

- One same-life live metallic blink: entity `1350`, generation `437`, one frame at 26.664 s, reason `poolNotRegistered`; authored asset state was still `loading`, pipelines were pending, and the body leaf was absent.
- Worst first-draw delay: metallic entity `1348` remained undrawn for 1822 ms before leaving the frustum; first reason `poolNotRegistered`, admission queue draining `batch-prepare:1/1`, and its projected center was off-screen even though the radius intersected the frustum.
- Dormant common-rock first reveals still paid `noMesh`/first-authoring delay: worst entity `63` 1792 ms; it promoted during the episode with reason `unknown` and left before first draw.

The ordinary-title verification did not reproduce these non-rescue residuals, but it also did not reach the same metallic/common-rock population because the moving-camera legs timed out far from the cluster. Therefore those residuals remain developer-route evidence, not ordinary-route-confirmed production defects. No fix is shipped from this witness.

## Promotion continuity boundary

The developer-launch route observed four dormant-to-live promotions (`63` common rock, `121` and `118` metallic, `272` optic stone), all with reason `unknown`; none was a rescue rock. The ordinary-title route observed no promotions. The current probe records id/kind/time and generation-aware same-life tracking, but it does not yet prove object-root identity continuity across those promotions. Root continuity across promotion therefore remains unexercised/unproven by this run rather than passing evidence.

## Probe scope

The only code change is probe-only: `scripts/probe-asteroid-appear.mjs` now accepts explicit viewport dimensions and can enter through the ordinary title New Game -> Launch route. Default behavior remains the prior developer event launch. The ordinary arm uses the public UI through Launch, then stages the monitored Ceres encounter through probe world calls and relocation. The flight evidence covers that staged segment.
