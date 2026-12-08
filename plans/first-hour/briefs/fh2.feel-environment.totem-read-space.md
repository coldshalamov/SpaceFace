# fh2-feel-environment-totem-read-space: Gravity bends the light, heat lights the frost

- **Player gets:** A towed Gravity Core drags inward dust and a faint lens bend of the starfield around it, tighter when charged. A towed Heat Core lights the ice and hull plates orange around it and melts frost off the nearest hulls, with a heat shimmer you can see from across the room.
- **Feel / skill / environment:** Feel: each totem has its own light and its own air, with a source you can point at. Skill: the visible radius is the effect radius, so the pilot learns the reach by watching bodies move rather than by a drawn ring. Environment: the effects are lighting on the room, not decals over it.
- **Design call:**
  - Pattern: `hazardFireVfx.js` (a kind-specific module registered through `hazardArcVfx.js`) is the template; each new kind is its own module registered by kind id, with its prewarm group so no compile lands in flight (R27).
  - Gravity: instanced inward dust streaks (150 max) falling to the core along the pull falloff, brighter when charged, and a cheap lens bend inside a 260 WU radius around the core (reuse the bullet-time lens uniform; no new full-screen pass).
  - Heat: a warm light from the existing event-light pool (no runtime PointLight mutation), a shimmer quad, and frost melting on hulls in the bubble using the frost layer from `fh2-feel-environment-cryo-warmth-read`.
  - No drawn rings: reach, throat and rim read through bodies, arcs and light (no-rings ruling, 00_RULINGS.md; only the Tab selection circle is exempt). No camera shake on hazard kills (R10: the camera answers your ship and hero beats; the hit lands on the body that was hit).
- **Build:**
  1. Write the two VFX modules and register them; precompile their materials.
  2. Hook dormant and charged states from `hazard:totemMode`.
  3. Shoot stills of each totem dormant and charged in its room; open and judge that the glow has a source and the bend is subtle, not a blur.
- **Files:** `src/render/vfx/hazardArcVfx.js`, `src/render/vfx/hazardGravityVfx.js` (new), `src/render/vfx/hazardHeatVfx.js` (new), `src/render/arenaSets/spaceArenaKit.js`. Read only: `src/data/hazardTotems.js`, `src/render/vfx/hazardFireVfx.js`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Both totems read in their rooms on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills Lagrange and Cryo with each totem (dormant and charged), open and judge; node --test test/hazard-readout-retain.test.mjs. Never a game boot.
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-space-totem-director, fh2-feel-environment-cryo-warmth-read, fh2-feel-environment-heat-core-cryo, fh2-feel-environment-totem-floor-read
- **Wave:** 4
