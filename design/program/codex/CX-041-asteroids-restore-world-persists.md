# CX-041: Asteroids heal slowly, yards stay forever, and the galaxy never runs out

Chunk: E · Wave 5 · Owners: the asteroid grid (CX-032), the world persistence and saves

## The owner's words
"Asteroids you haven't built in should probably restore themselves to stock state after a while but not immediately,
you don't want to depopulate every asteroid in the galaxy and have none left... but you want the player to have a
feeling of persistence like they're changing the world."

## Build
1. **Restoration:**
   - an asteroid with no player building restores one mined block per 20 in-game minutes, deepest first;
   - the block's material comes from the original seeded grid;
   - restoration pauses while the player is within 2,000 WU, so the player never sees blocks pop back.
2. **Yards are permanent.** An asteroid with any building never restores. Its mined holes stay holes (the puzzle's
   stakes, CX-033).
3. **Visible persistence:**
   - mined asteroids show carved holes on their mesh (a decal plus a geometry cut where the grid is empty);
   - your yards show your buildings' lights from a distance (CX-050: lit places);
   - the starmap marks your yards.
4. **Replenishment** (the owner's "bring materials with you"): a carried block can be placed back into an empty
   grid cell, restoring its adjacency properties.

## Targets
| Target | Measure |
|---|---|
| A fully mined, unbuilt asteroid returns to its seeded state after the expected in-game time, ±1 block | a sim test |
| A built asteroid never restores | a sim test |
| Carved holes are visible on the asteroid mesh. Filmstrip before and after mining, then restoration. | the frames |

## Don'ts
- No restoration in view of the player. No yard decay.
