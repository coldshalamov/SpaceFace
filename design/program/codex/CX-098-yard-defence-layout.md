# CX-098: Yard defence. Turrets, traps and choke points you lay out, tested by raids you fight in

Chunk: F/E · Wave 5 (after CX-033/034) · Owners: CX-033's rules engine (the Turret building), CX-034's raids, and CX-016's
totems

## The owner's words
"a raid is a named Swarm round fought on your ground with your lane, your traps and your turrets."

## The lead's call
Defence is part of the asteroid puzzle:
- **turrets** need power and get range from adjacent iron (CX-033);
- **traps** are placed on the rock's surface: a mine field, an Arc Coil pylon (a fixed CX-016 coil), a gravity snare
  (a small well) and a crusher gate at a tunnel mouth;
- **choke points:** raiders path toward your Silo, so tunnels you carve funnel them.

The player defends in person, and the yard's layout decides how hard the raid is.

## Build
1. **Trap buildings** in the rules engine with power needs and adjacency bonuses.
2. **Raider pathing** toward the Silo through open blocks (carved tunnels are paths), deterministic.
3. **A defence score preview:** `Survey` (CX-033) shows threat paths and coverage as thin lines, never rings.

## Targets
| Target | Measure |
|---|---|
| A well-defended yard (the greedy optimiser's layout) holds a round-15-equivalent raid without the player in ≥ 70% of seeded sims | a sim test |
| Raider paths follow carved tunnels in tests | the tests |

## Don'ts
- No tower-defence screen separate from the world. Defence is placed in the asteroid view.
