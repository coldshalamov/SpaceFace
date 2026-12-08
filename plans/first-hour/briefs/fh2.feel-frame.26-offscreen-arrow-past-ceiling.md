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
- **Budget:** 60 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-02-lock-two-point-fit, fh2-feel-frame-04-frame-insets-camera
- **Wave:** 3
