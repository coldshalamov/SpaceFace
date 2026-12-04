# T4 CX-019 camera strip current witness

Source: `e8738e89` on `devin/1796410800-again-player-warm` (includes master `1b0bf36c1f5859a6d93d68d490f7dfaf7caee626` plus the player-warm change; no camera or HUD source edit).
Backend: 1280×720 Chromium native ANGLE D3D11 on NVIDIA Tesla T4, driver 596.86.
Command: `node scripts/fleet/game-lock.mjs run -- node .devshots/measure-cx019-camera-strip.mjs t4-cx019-camera-strip-current-a`

## Results

- Capture completed with `ok=true`, 20 screenshots across `opening`, `wall-run-out`, and `wall-run-back`.
- The opening strip kept the player ship, HUD, arena floor, and approaching Wasps visible while ordinary `KeyW` motion moved the ship from about `(-1900,-2200)` to `(-786,-2214)`; the camera followed to `(-821,-2323)` with zoom unchanged at 1.
- No latch target was found by the probe, so the line-swing phase did not capture a series.
- Wall-run frames kept the camera outside the wall and the HUD/radar readable. The clearest miss is visibility/occlusion rather than continuity: in `wall-run-out-04.png` the player hull is partly buried behind the wall face while the line and effects remain visible.
- No console-error channel is recorded by this harness.

## Artifacts

Raw report and frames: `design/program/vm-results/artifacts/t4-cx019-camera-strip-current-a/`.

## Follow-up line-swing strip

A second capture (`t4-cx019-camera-strip-current-b`) waited for an on-screen hostile and completed 28 frames across opening, line-swing, and wall-run phases. The probe selected entity 328 at screen `(833,205)` and distance 123 WU. The line-swing strip then produced real combat, including a wrecked-by-thrown-mass receipt.

Concrete visual misses:

- `line-swing-00.png` begins with the player hull partly hidden behind the large wall/structure while the line/aim beam is visible.
- `line-swing-07.png` shows the long line running off the upper-right edge and the blue mass only partly visible at the edge while the player is low in the frame behind the instrument-panel side. This does not satisfy CX-019's amplified requirement that the camera include both ends of the Line during the swing.
- Camera zoom stayed at 1 through the opening, line swing, and wall-run samples; the large position changes were camera translation only.

Raw report and all 28 frames: `design/program/vm-results/artifacts/t4-cx019-camera-strip-current-b/`.
