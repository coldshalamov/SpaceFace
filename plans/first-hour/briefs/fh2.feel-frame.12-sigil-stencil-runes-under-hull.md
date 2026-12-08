# fh2-feel-frame-12-sigil-stencil-runes-under-hull: The red summoning circle lies under the enemy, cut like a stencil

- **Player gets:** Tab onto a Wasp and a red summoning circle blooms flat on the floor under it, runes cut like spray stencils with a little overspray, the hull standing in the circle, never a hexagram through the hull.
- **Feel / skill / environment:** Feel: diablo/warcraft under-circle with a punk drift (owner: "radial under-circle that has a 3d aspect below the enemy unit"; "drifted slightly" toward the stencilled look). Skill: the circle tells class and size at a glance, so a pilot picks the right thing in a crowd. Environment: on the Foundry floor it sits on plate and grime, in open space on a faint floor of light; the object circle is gray and smaller.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "The sigil gets stencil-cut runes, never the smiley." The 12-07 exception holds: this is the one ring. Call: (a) the glyph layers stay in the SDF shader of src/render/selectionSigil.js but the rune ring is rebuilt as stencil cut-outs: bridges (the gaps real stencils need) every 30 degrees, a hard edge and 6% overspray fringe, 12 rune shapes drawn as SDF segments (no texture, no smiley, no X-eyed mark); (b) the floating rune ring for parallax stays but sits 0.4 to 1.2 WU below the hull's lowest point and the hexagram lies on the ground plane under the hull (dossier weak 9: the hexagram currently crosses the hull in state-hostile-big-default-foundry.png); (c) tint stays hostile red (existing PALETTE), object gray at 0.8 radius, game focus blue; (d) the 0.34 s structural retract is kept; (e) under bloom the runes never exceed 1.0 HDR so the circle reads as lit paint, not a glow ball.
- **Build:**
  1. Rework the rune ring term in the sigil fragment shader (SDF bars with bridges, fringe from a hash of the angle, no texture) and the layer heights so everything is at or below the hull base.
  2. Resolve the hull base height from the presented body radius (sigilRadius) so a big hull gets a bigger circle and a lower rune ring.
  3. Regenerate the lab stills with node scripts/capture-selection-sigil.mjs --out=.devshots/sigil-fh2 (hostile big and small, object, game focus, Foundry and open space, tilt sweep) and open every PNG.
  4. Update the selection sigil tests only where they pin the old rune count; keep the class-by-shape rule.
- **Files:** src/render/selectionSigil.js, scripts/capture-selection-sigil.mjs, scripts/selection-sigil-lab.html, test/selection-circle-follows-frame.test.mjs, test/selection-sigil-reach.test.mjs. **Lane:** render.
- **Deletes:** The through-hull hexagram placement and the old ring-of-glyph rune ring.
- **Done means on:** Every Tab and Shift-Tab lock on the ordinary route.
- **Check:** node scripts/capture-selection-sigil.mjs and look at the PNGs; node --test test/selection-circle-follows-frame.test.mjs, test/selection-sigil-reach.test.mjs through own-tree. Replays must not move (render only).
- **Budget:** 90 minutes. **Seat:** render lane.
- **Depends on:** none
- **Wave:** 1
