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
