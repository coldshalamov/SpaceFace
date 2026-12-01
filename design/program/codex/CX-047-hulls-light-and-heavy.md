# CX-047: Hulls. Light, medium and heavy ships play differently on the same rope, and each hull has an identity

Chunk: F/H · Wave 4 (after CX-010) · Owners: the hull data (`src/data/ships*`), the hull GLBs (`assets/ships/**`, the
Forge kit), and the shipyard UI

## The truth
There are 15 hulls with holo renders: atlas, bastion, colossus, drifter, hawser, hornet, ironback, kestrel, leviathan,
mule, pelican, ranger, saucer, warden and wasp (`assets/ui/renders/hulls/`). The owner's design: light hulls orbit
(hummingbird), heavy hulls tow (wrecking ball). Law 1.

## Build
1. **The hull identity table:** for each hull, its mass class (light ≤ 8 t, medium 8-20 t, heavy > 20 t), handling
   (turn rate, thrust, boost), Line mounts (1-3), hardpoints, its signature trait (one rule) and its build fit (which
   destination builds use it). Write it in `design/overhaul/06_PROGRESSION_AND_ECONOMY.md` §Hulls (generated from the
   data).
2. **Feel separation, measured with the CX-007 Rigger on each hull** latched to a 6-tonne rock:
   - a light hull orbits it (the hull's angular velocity around the rock is higher than the rock's linear speed);
   - a heavy hull tows it (the rock's speed is close to the hull's).
3. **Signature traits** (one rule each, no stat soup). Examples to implement:
   - Hitch: the Line reels 30% faster;
   - Atlas: a second Line mount;
   - Ironback: a ram plate (collision damage outward);
   - Wasp: a dash with i-frames;
   - Leviathan: a tractor (Pull radius +50%).

   Fill all 15, using the existing hull roles as the guide (`src/data/ships*`).
4. **Visual identity:** each hull's silhouette is unique at the top-down camera (a silhouette test: binarise the
   top-down render at 64 px; pairwise IoU between hulls ≤ 0.7), and it has lit trims (memory
   `forge-lit-identity-trims`).

## Targets
| Target | Measure |
|---|---|
| The orbit-versus-tow classification matches the mass class for 15 of 15 hulls | the bot test |
| Silhouette IoU ≤ 0.7 for every pair | the silhouette test |
| Each hull's signature trait has a test | `node --test` |

## Don'ts
- No hull that is just "the same with +10% stats".

## Input from RED-TESTS-2 (2026-12-01)
Read `.devshots/director/marathon/RED-TESTS-2.REPORT.md` → "The open reds, by cause" #1. Today's ship-ladder rebalance
left the tow law and its content doors inconsistent:
- doors require a tonnage the roster cannot reach (240 t);
- a Warden out-tows a Colossus.

Resolve it as part of this plan's identity table. The mass classes and the Line's mass law decide who tows whom, and
every tow-gated door must be reachable by at least one buyable hull.
