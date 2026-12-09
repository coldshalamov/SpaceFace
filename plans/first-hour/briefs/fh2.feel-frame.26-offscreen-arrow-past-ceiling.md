# fh2-feel-frame-26-offscreen-arrow-past-ceiling: A lock too far to frame gets an edge arrow with distance

- **Player gets:** Lock something far across the room and, when the camera stops at the readable limit, an arrow at the screen edge points to it with the distance and the circle colour.
- **Feel / skill / environment:** Feel: the target is never lost. Skill: you can track a far boss. Environment: the scale of the room is legible.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "past it, the off-screen arrow points." The DOM bracket was deleted (fe476e72566); the HUD keeps only the off-screen arrow in src/ui/hudBrackets.js. Call: show the arrow while the locked target is outside the frame inset rectangle (04), coloured by lock class (red, gray, blue), with the distance in the existing format, clamped inside the inset; never drawn when the target is on screen. It reads framing.targetOffFrame from job 02 or its own projection.
- **Build:**
  1. Gate the arrow on the lock class and the inset rectangle in src/ui/hudBrackets.js.
  2. Add the distance label using the shared distance format.
  3. ui-bench shot with a far lock; open it.
- **Files:** src/ui/hudBrackets.js, src/ui/hud.js, test/j07-hud-contract.test.mjs. **Lane:** screens.
- **Deletes:** Any arrow shown while the target is on screen.
- **Done means on:** Every far lock.
- **Check:** node --test test/j07-hud-contract.test.mjs through own-tree; node scripts/ui-bench.mjs --shot=flight opened by eye. Replays must not move.
- **Lead correction (12-09, verified at HEAD — overrides locus/files above):**
  1. **Files corrected:** arrow lives in `src/ui/hud.js:2480-2490,4062-4102` (`sf-target-edge`) with helper `src/ui/flightViewProjection.js:44-62 resolveSelectedTargetMarker` and styles `src/ui/views/hudStyles.js:323-347` — add both to Files. `hudBrackets.js` is CSS-only (54 lines) and needs no edit.
  2. **Gate:** use landed `framing.targetOffFrame` (`src/render/cameraFraming.js:472,1034,1104`, insets-aware) as the arrow gate — NOT raw `|ndc|<=1` (`renderer.js:36384`), which misses targets inside the bottom HUD inset. Arrow hidden whenever targetOffFrame is false; edge-clamp + obstacle avoidance at hud.js:4082-4101 already exist, keep them.
  3. **Colour:** add lock-class colour (hostile/object/friendly per selection sigil palette) replacing fixed class at hud.js:2481.
  4. **Distance:** use shared `formatDistance` (`src/ui/units.js:43-50`, already imported hud.js:65) instead of raw `${Math.round(distance)} m` (:4075).
  5. Test: extend `test/j07-hud-contract.test.mjs` with arrow asserts (gate on/off via targetOffFrame, colour by lock class, formatted distance) through the real resolveSelectedTargetMarker/hud path. hud.js dirty entityIndex hunks outside arrow logic — own-commit begin, commit only yours.
- **Budget:** 60 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-02-lock-two-point-fit, fh2-feel-frame-04-frame-insets-camera
- **Wave:** 3
