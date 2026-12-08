# fh2-feel-frame-33-hail-glyph-and-frame: Hail a ship and it wears the blue circle, and the shot holds you both

- **Player gets:** Press hail (or tap the HAIL chip) on a passing ship: a blue circle blooms under it with a small open-hand glyph inside, and the camera eases out until you and the contact sit in one shot while you talk, then returns when the exchange ends. Dock and trade conversations feel staged, not like a menu over a game.
- **Feel / skill / environment:** Feel: the Adventure counterpart of the two-fighter lock; the world is a place with people in it. Skill: reading the glyph tells you who answers. Environment: a ship hails across a Foundry bay or a belt, and the frame includes the room around both.
- **Design call:** Advisor call 2: "a hailable contact gets a glyph inside the blue sigil; the lock frame holds ship and contact during a hail." Call: while state.player.hailTargetId (job 32) names a ship, (a) selectionSigil draws that contact in the focus (blue) class with an open-hand glyph (SDF: a three-bar palm and a thumb, 40% of the circle radius, cream, 1.5 px dark under-stroke) instead of the hostile hexagram; (b) cameraFraming treats the contact as the second subject through the SAME lock fit (job 02), with the lock's minHullScreenFraction ceiling and the frame insets; a real lock held at the same time keeps priority. The hail needs the contact in reach (CONTACT_HAIL_RANGE), so the fit never exceeds the ceiling in practice. The frame returns over zoomInSettleS 1.05 when hailTargetId clears.
- **Build:**
  1. In src/render/selectionSigil.js add the glyph shape id to the existing SDF and select the blue class when the sigil's id equals hailTargetId.
  2. In src/render/cameraFraming.js make the selection branch take (lockId ?? hailTargetId) as its subject; no new path.
  3. Tests: hailTargetId set draws focus class with the glyph; frame fits both inside the safe rectangle; clearing returns.
  4. Stills with node scripts/capture-selection-sigil.mjs (hail state added to the lab page); open them.
- **Files:** src/render/selectionSigil.js, src/render/cameraFraming.js, scripts/capture-selection-sigil.mjs, test/selection-circle-follows-frame.test.mjs, test/cx-019-camera-framing.test.mjs. **Lane:** render.
- **Deletes:** Nothing.
- **Done means on:** Every hail on the ordinary route in Adventure.
- **Check:** node --test test/selection-circle-follows-frame.test.mjs test/cx-019-camera-framing.test.mjs through own-tree; capture-selection-sigil stills opened by eye. Render-only.
- **Budget:** 75 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-32-hail-target-mirror, fh2-feel-frame-12-sigil-stencil-runes-under-hull, fh2-feel-frame-02-lock-two-point-fit
- **Wave:** 3
