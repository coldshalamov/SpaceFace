# OPTIC-LOOK-1 — the Foundry's optic lattice looks like a machine, not white diamonds and black glass rocks

Seat: Ember (muse) or Devin. Files: src/render/opticCellPresentation.js, the optic cell branch in src/render/visualFactory.js
(~:3051–3055; small Edit-tool hunks only), src/render/precompile.js (warm the new materials), assets (reuse authored
rock/crystal models if any exist), plus tests. NOT the sim (src/systems/swarmArena.js optic lattice logic stays) and
NOT src/render/renderer.js / vfx.js (other lanes). Coordinate with FOUNDRY-HALL-1 (an Opus builder is reshaping the
Foundry; it owns placement — you own the look).

## Why
The owner plays the game in front of developers tomorrow evening; the Foundry is the first Swarm room. A read-only
investigation (lead's subagent, 2026-11-30) traced two "broken-looking" defects in every Foundry frame to the optic
lattice — the "helios fuse" (src/data/swarmOpticArenas.js:41–56, src/systems/opticStructures.js:25–32,
src/systems/opticField.js:15–48): a line of 4 prism cells between 8 absorber-stone cells.
- **White diamonds** = live prism cells: a bare `OctahedronGeometry(1,0)` scaled (0.78, 1.42, 0.78)
  (opticCellPresentation.js:111–116), colour 0xecfaff, flat-shaded; authored as transmission 0.85 but forced to 0 at
  0.70 opacity (:256–259) and nothing reads `spacefaceTransmissionBudget`, so it never refracts — a flat alpha
  octahedron. Spent prisms (:262–292) are the same shape dark grey.
- **Glassy navy rocks** = absorber stone cells: `opticCellBodyMaterial('stone')` (:132–176) — a "basalt" hook
  (:162–171) times colour 0xa6b0bc crushes the rock texture to ~0.05 albedo, so only the Look's blue rim and the cool
  environment light show: navy glass with a fresnel rim.
Frames: `.devshots/perf/check-backend-20261130-101025/frames/012-*.png` and `013-t0063.png`.

## Do
1. Prism cells: an authored crystal body (bevels, internal facets) with a believable cheap refraction — sample the
   opaque scene colour behind it with an offset by the normal, fresnel edge, a little dispersion sparkle — the way
   shipped games fake glass. One material variant, warmed before the veil. A readable "shoot me" cue (these are
   gameplay objects: a pulse of inner light, not a ring/marker).
2. Spent prisms: their own authored look — sooty, cracked, dim — not a dark copy of the live one.
3. Absorber stones: a real rock on the shared common-rock material (`configureCommonRockPbr`) with an albedo floor so
   the key light shapes it; "absorber" reads through matte surface, silhouette and visible scorch where bolts land —
   never a crushed albedo. In the Foundry hall these may become cast basalt baffle blocks — agree the shape with
   FOUNDRY-HALL-1's receipt (`.devshots/director/marathon/FOUNDRY-HALL-1.RECEIPT.md`) if it exists when you start.
4. No ring, halo or circle overlays (owner ban).

## Check (all required)
- `npm run check:backend` (takes the game lock itself — do not wrap): open frames with the lattice (the Foundry round-6
  tape shows it) and describe live prism, spent prism and stone in the receipt; programsOnGlass 0, standIns 0, cbP50
  no worse than noise (22.2 ± 3.3).
- Focused test: the prism and stone materials compile in the warm set; no OctahedronGeometry primitive is the prism body.
- `npm run check:sim` unchanged (presentation only). `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths.
