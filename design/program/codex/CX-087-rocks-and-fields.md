# CX-087: Rocks and fields. Asteroids look heavy, varied and lit, because they are the game's ammunition

Chunk: H · Wave 4 · Owners: the asteroid rendering (memory `asteroid-field-batch-20261115`, the instanced asteroid
batch #1138 used for the Plow rim), the asteroid materials, and CX-032's grid

## Why
Rocks are thrown, ploughed, banked and mined. They are on screen in every fight. A rock must read its mass at a
glance: big and dark is heavy, small and bright is light. Its material (iron, ice, crystal) matters to mining.

## The lead's call
- Mass reads through scale and shading: heavier rocks are larger, darker and rougher, and cast real shadows on the deck
  or on other rocks.
- Material reads through surface: iron is rust-banded matte, ice translucent edges, crystal faceted glints, rare-core a
  dull glow in cracks (a source you can point at, CX-050).
- Mined rocks show carved holes (CX-041).
- A field is composed: dense clusters with readable lanes between, never uniform noise.

## Build
1. **Asteroid variants:** 6 base meshes × 4 material shaders, plus per-instance scale, rotation and tint jitter (all
   instanced: one draw per material, CX-001).
2. **The mass to look mapping** as data, with a test: the presentation's darkness and roughness are monotonic in mass.
3. **Field composition:** a generator with clusters, lanes and a density gradient, seeded and deterministic.
4. **Impact on rocks:** chips (debris, CX-051), scrape decals, and cracks at high damage (a rock can split into 2-3
   smaller rocks: sim, golden re-recorded with a reason).

## Targets
| Target | Measure |
|---|---|
| All rocks in a field render in ≤ 6 draws | the renderer counters |
| A frame of mixed rocks: the lead can order 5 rocks by mass from the frame alone (the receipt's look) | the frames |
| Rock splitting conserves mass (the sum of the pieces equals the parent, ±1%) | a sim test |

## Don'ts
- No uniform random fields. No rock glowing without a source.
