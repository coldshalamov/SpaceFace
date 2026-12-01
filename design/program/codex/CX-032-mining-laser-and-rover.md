# CX-032: Mining. The laser is quick and random, the rover is exact, and the player naturally graduates

Chunk: F · Wave 4 · Owners: the mining systems (grep `mining`, `laser`, `rover`, `drill`), the asteroid materials data,
and memory `drill-minigame-audit`

## The owner's words (01 §9)
"you can mine the asteroids by sending a rover down there, at first it's just a way to be more exact about what
materials you're mining and cherry pick them... once you have the ability to mine 4 materials, that you want the
deepest most expensive one, and you only get it 1/4 of the time when you use the laser, this will naturally phase the
player out of using the laser and becoming more proficient in the mining minigame."

## Build
1. **The asteroid as a block grid.** Each minable asteroid has a deterministic material grid: surface, mid and core
   layers, with 4-8 material types weighted by depth (dirt, iron, copper, silver, ice, gas pocket, crystal,
   rare-core). The grid persists (CX-041).
2. **The laser:** point and hold. It yields a random block from the exposed surface, weighted by the asteroid's surface
   mix. It is fast (1.5 s per block), and **with N materials you can mine, the chance of the one you want is about
   1/N**: the owner's design.
3. **The rover (the minigame):**
   - land the rover on the asteroid;
   - drive a small top-down 2D view of the grid (keyboard, mouse, controller, touch);
   - pick exact blocks;
   - each block costs time by depth, and the rover's fuel limits the dive;
   - extracted blocks go to the hold.

   It is a real minigame with a 2-minute session. Read `drill-minigame-audit` for what exists.
4. **Holes matter:** a mined block is empty forever (until restoration, CX-041). Emptied blocks change what can be
   built there (CX-033). The mining UI shows a ghost of buildable sites lost.
5. **Skills unlock materials** (the pilot tree's Industry branch, Adventure only): at first, dirt and iron only.

## Targets
| Target | Measure |
|---|---|
| With 4 minable materials, the laser yields the deepest one 20-30% of the time over 200 samples | a sim test |
| A rover session nets ≥ 2.5× the value per minute of laser mining for the same asteroid once 4 materials are unlocked | the bot |
| The rover minigame is fully playable by keyboard, mouse, controller and touch | the input-reach test |
| Filmstrip: the rover landing, the grid view, a core block extracted | the frames |

## Don'ts
- No crafting treadmill (a refusal). Materials feed building and selling, not 40-item recipes.
