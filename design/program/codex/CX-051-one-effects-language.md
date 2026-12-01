# CX-051: One effects language. Muzzle flashes, thrusters, explosions and sparks are force made visible, the same way everywhere

Chunk: H · Wave 4 · Owners: `src/render/vfx/**`, memories `vfx-next-library`, `vfx-campaign-2026-09-20` and
`weapon-hit-readability-2026-10-03`, and `07_LOOK_AND_LIGHT.md`

## The rule (01 §6)
"Effects are force made visible — cones, sheets, shockwaves on surfaces, arcs, trails, debris — and switching them off
leaves the bodies moving exactly the same way." No billboard stickers, no flat radial halos, no blur blobs.

## The lead's grammar: every effect is built from these 6 primitives only
| Primitive | Used for | Rule |
|---|---|---|
| **cone** | muzzle flash, spark spray, thruster plume | oriented along the force, lit, with a short life (50-200 ms) |
| **sheet** | pressure fronts, shields hit | a thin curved surface, never a full sphere or ring |
| **surface wave** | shock on the deck or hull | a decal on the surface that expands and fades |
| **arc** | electric, the Line, Plow | a procedural polyline with a core and a glow, lighting nearby surfaces |
| **trail** | projectiles, tumbling bodies, launched rocks | a ribbon with velocity-scaled length |
| **debris** | hits, kills, cracks | physics-lite bodies with momentum, pooled |

Each primitive has ONE implementation, pooled and instanced, with a light hook (at most 1 light per effect instance,
through the light pool).

## Build
1. **An audit:** list every effect in `src/render/vfx/**`. Map each to the primitives. Effects that are sprites,
   halos or full-screen get rebuilt from primitives or deleted.
2. **The primitive library:** consolidate duplicates (CX-081). One module per primitive, with a test of
   effects-off equivalence (the sim hash is unchanged with all effects disabled).
3. **Light hooks:** every cone, arc and explosion lights a surface (CX-050). Prove it with frames.

## Targets
| Target | Measure |
|---|---|
| 0 billboard sprites, halos or full-screen flashes on the show route | the audit test |
| Every effect is built from the 6 primitives | the audit table, 100% |
| Effects off: `check:sim` sha256 unchanged | sha256 |

## Don'ts
- No new primitive without the lead. No rings.
