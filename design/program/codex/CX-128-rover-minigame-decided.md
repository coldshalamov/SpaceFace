# CX-128: The rover minigame, decided. Two minutes, exact blocks, fuel and depth (implements CX-032)

Chunk: F · Wave 4 · Owners: the rover (memory `drill-minigame-audit`; read what exists first, and keep any working
pieces), the asteroid grid (CX-032), and the hold

## The game
- **The view:** the same cross-section grid as CX-127, scrolled to the surface. The rover is a small tracked vehicle
  icon (from the kit, or a simple outline in the player trim hue).
- **Movement:** the rover drives left and right along the surface and digs down. Each dig removes the block below or
  beside it.
- **Time and fuel:**
  - a session has 120 s and 100 fuel;
  - moving costs 1 fuel per cell;
  - digging costs by depth (surface 2, mid 4, core 8 fuel);
  - the session ends when either runs out, or the player surfaces (`Surface` button).
- **Extraction:** every dug block goes to the hold if there is space (its tonnage: 1 t per cell). Dirt is discarded
  automatically unless the player toggles `Keep dirt` (for replenishment, CX-041).
- **Hazards** (no new art): a gas pocket dug into vents for 3 s, pushing the rover up 2 cells. An ice block dug
  without the Ice skill (CX-116 Industry) shatters to nothing.
- **Skill unlocks** (CX-116 Industry tier 1, Rover fuel): +6% fuel.

## Feel
- Digging takes 0.25 s per block with a short drill sound (CX-119 family `machines`).
- The camera follows the rover with a slight lead downward when digging.
- No timers on screen other than fuel and time, as two thin bars in the finish style.

## Targets
| Target | Measure |
|---|---|
| A rover session nets ≥ 2.5× the laser's value per minute once 4 materials are unlocked (CX-032) | the bot |
| All actions reachable by keyboard, pad and touch | the input test |
| A session never exceeds 120 s, and leaving early always banks the hold | tests |
