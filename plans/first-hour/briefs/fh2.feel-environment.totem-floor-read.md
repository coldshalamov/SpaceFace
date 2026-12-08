# fh2-feel-environment-totem-floor-read: The coil grounds its lightning on the plate and leaves scorch where it fought

- **Player gets:** The coil has a real shadow on the steel, its arcs jump to the plate and to the wrecks beside it, and a strike or a room kill leaves a scorch mark on the floor that stays for the round. The brazier lights the plate orange around it and drags a charred wake when towed.
- **Feel / skill / environment:** Feel: impact shows on the thing that was hit, never as a shaking screen (R10). Skill: the scorch trail on the floor is the visible record of where you towed the coil, so a good run draws a line of ruin across the hall. Environment: the floor remembers the fight.
- **Design call:**
  - Advisor call 1 (feel): "add Foundry scorch decals after the show; cap live chunks." That decal work lands here, for totem strikes and room kills, now that totems are on.
  - Scorch uses `floorMarks.js` (the one decal system; do not add a second). Each Arc Coil strike writes a small radial scorch at the hit body's foot, each brazier wake sample writes a char streak, each room kill writes one larger scorch. Hard cap 120 live marks hall-wide, oldest fading first over 40 s.
  - Arcs: the existing ground strikes (`storm.groundStrikesPerS` 4.2) land on the deck plane at `FOUNDRY_FLOOR_TOP_Y` and on resting bodies inside the reach ring, not in mid air. Sparks are blue-white for the coil, orange for the brazier, never red.
  - Contact shadows: the coil and brazier are `prop` bodies under the floor law, so they get a contact shadow from `contactShadowReceivers.js` like rocks. That file is read only here (the switches closeout job owns its edit); assert the shadow in a still, do not special-case.
  - No drawn rings: reach, throat and rim read through bodies, arcs and light (no-rings ruling, 00_RULINGS.md; only the Tab selection circle is exempt). No camera shake on hazard kills (R10: the camera answers your ship and hero beats; the hit lands on the body that was hit).
- **Build:**
  1. Add `scorch` and `char` mark kinds to `floorMarks.js` with the cap and fade above, reusing its batching so a mark is one instance, not one mesh.
  2. In `hazardArcVfx.js` land ground strikes on the deck plane and emit a scorch on each strike that hits; in `hazardFireVfx.js` emit a char streak per sampled wake point (`sampleTicks` 6, `pointLimit` 15).
  3. Emit a scorch from the existing room-kill event so every machine, throw and chain-blast room kill leaves one; `floor-marks-room-kills` must still pin one mark per room kill.
  4. Shoot Foundry stills with a coil mid-tow and a brazier at rest; open them and judge: the shadow reads, the arcs touch the plate, the scorch is worn and dark, never a bright blob. Report before and after.
- **Files:** `src/render/floorMarks.js`, `src/render/vfx/hazardArcVfx.js`, `src/render/vfx/hazardFireVfx.js`. Read only: `src/render/contactShadowReceivers.js`, `src/data/hazardTotems.js`, `src/data/arenaFloorLaw.js`, `test/floor-marks-room-kills.test.mjs`, `design/overhaul/07_LOOK_AND_LIGHT.md`. **Lane:** render
- **Deletes:** Any separate scorch or burn quad the stills show duplicating a floor mark (named in the report).
- **Done means on:** On the ordinary route every coil strike and room kill in the Foundry leaves a scorch mark, with no setting. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/floor-marks.test.mjs test/floor-marks-room-kills.test.mjs test/hazard-totem-hum.test.mjs; scripts/engine/world-stills.mjs Foundry stills, open and judge. Never a game boot.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totems-on
- **Wave:** 1
