# fh2-feel-verbs-tk-box-spray-edges: The telekinesis box is spray-painted and its stroke is the cut-out edge

- **Player gets:** The box you drag looks hand-sprayed: stencil-clean spray-stroke edges, bright corner brackets on the box and on every caught body, drawn over crates, never under the HUD.
- **Feel / skill / environment:** Feel: the slight punk drift on the owner's main verb. Skill: a crisp edge shows exactly what the box caught, so a master boxes tight. Environment: the box draws above crates and is clipped to the play area.
- **Design call:** Advisor call 1: "box edges are spray strokes" and "corner brackets, never a ring". This is the ONE box-style job (it replaces the earlier frame-24 brief and a competing version; `fh2-feel-frame-22` and `-35` depend on it by this id). Edge = four strokes of 3 px quads with a rough alpha edge from a hash of the stroke parameter (no texture file), cream (0.9 alpha) over a dark under-stroke, with a 6 px overspray falloff at 720p. The stroke IS the colour cut-out boundary from `fh2-feel-frame-23-tk-colour-cutout-slow-time`: it is drawn on the same rectangle the mask fills, so there is one edge, not a mask edge plus a stroke edge. Corner brackets: 18 px L-shapes at the box corners and on each caught body (brackets stay, never rings). Inside fill 6 percent cream. One cream throughout: no heat colouring (cut as invented). Draw order: after crates and the world, depth test off, render order above, clipped to `getFrameInsets()` (`fh2-feel-frame-04`) so it never runs under the bottom panels. The Rope pill is not touched here (`fh2-feel-frame-18` hides it during aim).
- **Build:**
  1. In `src/render/telekinesisVfx.js` replace the hairline edge quads with spray-stroke quads (hash noise, under-stroke, falloff) and size the brackets.
  2. Fix draw order over crates and clip to the frame-inset rectangle.
  3. Look: stills with two boxes (one tiny, one large) from the `slowtime` stage of `fh2-feel-verbs-verb-stills`; open the PNG.
- **Files:** src/render/telekinesisVfx.js, src/render/frameInsets.js, test/telekinesis-vfx.test.mjs. **Lane:** render
- **Deletes:** The cream hairline edges and under-HUD box drawing.
- **Done means on:** Drag any telekinesis box. Lands switched on, no flag.
- **Check:** node --test test/telekinesis-vfx*.test.mjs through own-tree; world-stills still opened and judged; npm run -s check:sim (must not move). Coordinate with the active tk-render seat on telekinesisVfx.js.
- **Budget:** 60
- **Seat:** lane
- **Depends on:** fh2-feel-frame-23-tk-colour-cutout-slow-time, fh2-feel-frame-04-frame-insets-camera, fh2-feel-verbs-verb-stills
- **Wave:** 3
