# CX-033: The asteroid build puzzle. Build inside a rock, where what is next to what decides everything

Chunk: F · Wave 5 (after CX-032) · Owners: new `src/systems/asteroidWorks/**` (check for an existing Asteroid Works:
memory `asteroid-works-rebuild-2026-08-21`, `spaceface-asteroid-sites`), the build UI, and saves

## The owner's words (01 §9, condensed but faithful)
"when you build something on or adjacent to a material block in the asteroid, it has persistent and permanent effects
on whatever you build... the generator has to be next to a gas pocket... if you've mined the block then it's empty and
it has no properties... the physical layout of the asteroid becomes a type of strategy puzzle... kind of like mindustry
... without as complex of a conveyer belt thing... some things would have to feed into other things... you have to build
a coal mine on a coal field and a belt to a power plant and power lines to the wall and towers etc."

## Creative call (made)
- **Contextualize:** the puzzle is adjacency on a procedural board, with a few chains (power, material, defence). No
  belt spaghetti.
- **Approaches considered:**
  - (A) belts like Factorio;
  - (B) adjacency-only like a board game (Islanders);
  - (C) pipes and power lines drawn as edges between buildings;
  - (D) a tile-tag system where each building reads its 8 neighbours' material tags;
  - (E) a rooms model.
- **Chosen:** D + light C. Each building reads its 8 neighbours' materials for bonuses and needs. Chains are drawn as
  **conduits** that connect buildings in straight lines through *empty or dirt* blocks only: a conduit through ore
  wastes ore, and that is the trade-off. No belts.
- **Amplified:** **the asteroid shows its own potential.** Hold `Survey` and every empty site glows with the best
  building it could host, given its neighbours. A brilliant layout is visible as a constellation of bright sites.
  Mining carelessly visibly kills sites.
- **Anchor:** Islanders' adjacency scoring and Mindustry's ore-bound drills, at a 9×9 to 15×15 grid scale.

## The rules (exact, v1)
| Building | Needs (adjacent) | Bonus | Output |
|---|---|---|---|
| Drill | on an ore block | +25% per same ore adjacent | ore/min to the Silo |
| Gas Generator | next to a gas pocket | +15% per extra gas pocket | power 10 per pocket |
| Silo | on dirt | +1 slot per adjacent dirt | storage |
| Refinery | power, next to a Silo | ×1.5 next to crystal | refined material |
| Turret | power | +range next to iron | defence |
| Drone Pad | on dirt, power | 1 drone per 2 adjacent dirt | transport/security (CX-034) |

**Conduits:** a straight line through empty or dirt blocks connecting power or material between buildings. Max length
6.

## Build
1. A deterministic grid model, the rules table above as data, and a full test suite of every rule.
2. **The build UI:** an isometric or top-down view of the rock's interior grid, place, rotate, conduit-draw, and
   `Survey`. Keyboard, mouse, controller, touch.
3. **Income ticks** in sim time, landing in the Silo. Drones (CX-034) move it.
4. **Persistence and migration:** saves keep the grid and the buildings.

## Targets
| Target | Measure |
|---|---|
| The rules engine: 100% of table rows have a passing test, including a "mined block kills a bonus" test | `node --test` |
| A good layout (the bot's greedy optimiser) earns ≥ 2.5× a naive one on the same rock | a sim test |
| The build UI passes the bench at 1280×720 and on a phone | the bench |
| Filmstrip: the Survey glow, a placed chain lit by power | the frames |

## Don'ts
- No belts. No empire-management dashboard (a refusal). Never more than 6 building types in v1.
