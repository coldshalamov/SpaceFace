# fh2-feel-frame-14-hard-lead-glyph: A hard glyph shows where your guns are leading the target

- **Player gets:** On a lock, a crisp in-world glyph sits at the lead point where the shots will meet the enemy; the soft white ball and the screen-space dot are gone. Hit ticks flash on it when you land shield, hull and kill hits.
- **Feel / skill / environment:** Feel: precise, a gunsight that belongs to the world. Skill: reading the glyph teaches lead; a master shoots ahead without it. Environment: the lead point drifts with an enemy that is being thrown or tumbling, so the glyph shows where a body is going.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "The soft locked ball is deleted. A hard in-world lead glyph replaces the DOM pip and #aim-reticle." Dossier 01 weak 2 (a big soft white ball, the blurry blob banned in 01_THE_GAME section 7). Call: no core while locked; the particle spark dissolves into the circle at the end of the 0.15 s sweep. A hard glyph (thin cross inside a diamond, 5 px arms, the 1.5 px dark under-stroke from 13) draws at the lead point from the sim's mirrored lead record state.player.aimLead = { targetId, dx, dz, valid } (published by src/combat/aimPoint.js publishAimLead and listed in the snapshot mirror, src/core/simSnapshot.js): glyph position = target presented position + (dx, dz); this job reads it and edits no sim file; no lead (stationary target or non-ballistic gun) means the glyph rides the target centre. Hit feedback moves here from #aim-reticle: shield tick cool white, hull tick red, kill tick lamp-hot, three short tick marks at the glyph for 130 ms (kill 240 ms), driven by the same combat hit events triggerHitTick used in uiRoot.js. Pad stick sight and touch: the free pointer already draws at the stick or touch aim point (the world pointer is the aim), so the free reticle carries the same ticks. The autofire word moves to the weapon readout row of the HUD (job 16).
- **Build:**
  1. Remove the locked core and its halo from src/render/targetReticle.js (the shader core term and the lean-offset core); keep the leash lean on the glyph and tail.
  2. Add the glyph instances to the existing single Points draw (new shape id), positioned from state.player.aimLead through presentedXZ.
  3. Port hit ticks: subscribe in the render realm to the combat hit events and set tick-time uniforms; nothing is deleted in the UI yet (job 16).
  4. Tests: the glyph equals the sim lead within a pixel on a moving target; no lead falls back to the centre; ticks last 130 and 240 ms; a combat:damage event from the player flashes the glyph diamond (hit confirm stays visible at the aim point once job 16 deletes the DOM ticks).
- **Files:** src/render/targetReticle.js, test/reticle-runs-in-every-hold.test.mjs (aim-point.test.mjs is read-only here). **Lane:** render.
- **Deletes:** The soft locked core ball and the halo term in targetReticle.js.
- **Done means on:** Every lock; free-pointer ticks on every hit.
- **Check:** node --test test/reticle-runs-in-every-hold.test.mjs, test/aim-point.test.mjs through own-tree; one still via node scripts/capture-selection-sigil.mjs of the locked state opened by eye. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 90 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-13-pointer-and-ring-contrast
- **Wave:** 1
