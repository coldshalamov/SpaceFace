# T4 Round 5 Iron Maw video witness

## Result

A native 720p D3D11 Round 5 `rigger:perfect` flight on clean master `57b2f0933e709dd34b82175db217e2f8d14b9f7e` killed the Iron Maw at sim 62.383 s / tick 3743. The continuous video adds better evidence than the prior single event frames: the dreadnought is visibly present in broadside and close-action frames before death, but the authored jaw/feed moment is still not clearly readable from the ordinary play camera. The exact death screenshot is dominated by the `BOSS DOWN` banner and does not show the boss body.

Raw archive, including the full WebM and selected frames: <https://app.devin.ai/attachments/aa590bc8-411a-4423-b1cb-c1c9f5645036/t4-round5-maw-video-a.zip>

## Evidence

Route: title → authored Round 5 launch through the existing round selector development route, 1280×720, Tesla T4, ANGLE/D3D11, under the game lock. Input was the existing `rigger:perfect` pilot bot through the in-process input lane; this is not a trusted OS-input or continuous-round-progression claim.

- Boss start: sim 1.517 s / tick 91.
- Swallows: sim 23.250, 25.383, 25.783, 43.167, 44.383, 50.667, 62.367, and one final simultaneous receipt at death.
- Boss death: sim 62.383 s / tick 3743.
- The video run recorded no repeated renderer exception. Its only browser error was the same unresolved resource 404 class seen in prior captures.
- The probe timed out before round clear/scrap sweep in this video arm; final phase remained `active`. The prior non-video arm did reach round clear, but it hit repeated `THREE.WebGLAttributes` array-buffer-size frame errors, so it is not clean visual evidence.

## Visual read

- `selected-first-boss-visible-t135.png`: the Iron Maw is visible at the right edge with the incoming warning; small but identifiable.
- `selected-broadside-t164.png`: the long segmented dreadnought body is clearly visible across the upper frame near the player.
- `selected-close-action-t1675.png`: close action beside the hull is visible with latch prompt and crossfire warning. This is the clearest ordinary-camera combat evidence.
- `03-maw-death.png`: the death receipt/banner is clear, but the boss body is not visible in that exact frame.

The visual gap is therefore narrower than before: ordinary play can bring the dreadnought body into clear view, but the mouth/jaw and swallowing action are still not reliably framed at the event moment. This remains a camera/composition proof gap, not evidence that the boss fails to exist or die.
