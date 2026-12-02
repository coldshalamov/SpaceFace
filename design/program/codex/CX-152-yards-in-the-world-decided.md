# CX-152: Yards in the world, decided. How a player's asteroid works and drones look from the cockpit (implements CX-033/034/041 visuals)

Chunk: H/F · Wave 5 · Owners: the asteroid rendering (CX-087), the parts library (`assets/ships/parts/**`, the Forge kit),
and the drone bodies

## Buildings on the rock (built from kit parts only; each lit by its own source, CX-050)
| Building | The kit assembly | Its light (a source on the part) |
|---|---|---|
| Drill | a gantry tripod over a shaft, with a rotating head | an amber work-light down the shaft `#ffb35a` |
| Gas Generator | a squat tank and a vent stack | a soft green-white vent glow (rare; use the token "ready" green if it exists, else amber) |
| Silo | a stacked container rack (the Foundry racks) | none (lit by the others) |
| Refinery | a pour channel and a stack (Foundry parts) | the pour's orange `#ff8a3c` |
| Turret | a gun mount on a pillar (the heavy hardpoint mesh) | a muzzle-ready lamp, red at 30% |
| Drone Pad | a flat pad with a gantry | the pad's edge lights (a pattern of dots, never a ring) |
| Conduit | a pipe run between buildings, on the surface | none |

- **Placement:** buildings sit at their grid cell's surface point on the rock mesh, oriented to the surface normal.
  Interior cells show as a mine-mouth with a light at the entrance.
- **Seen from afar:** a yard is a cluster of warm lights on a dark rock, readable at 2,000 WU (CX-041's "your yards'
  lights from a distance").

## Drones (CX-034)
- **Transport drone:** a small boxy hauler (the Pelican's silhouette, scaled to 0.4) with amber running lights. It
  flies the lane to the station at 0.8 of the Kestrel's speed.
- **Security drone:** the Wasp silhouette at 0.6 scale, painted in your hull's colours. It flies an escort weave beside
  transports.
- Both are physical bodies: they can be towed, hit or destroyed, and they follow CX-120's separation rules.

## Targets
A filmstrip of approaching your yard from 3,000 WU to docking range, showing the lights resolving into buildings. The
drone bodies' tests (they travel the lane, escort, and are interceptable).
