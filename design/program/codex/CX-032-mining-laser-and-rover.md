# CX-032: Mining. The laser is quick and random, the rover is exact, and the player naturally graduates

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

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

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The laser: `src/systems/mining.js` — header `:12-24` (beam drains ore-HP, weighted ore rolls through `state.rng`, ore dropped as pickups), beam application `:415`, Pilot Tree mods `:512` and `:1571`. Ore and asteroid data: `src/data/mining.js` (`ORES` `:66-101`, `ASTEROIDS` `:120-167`, `deriveAsteroidSeams`, `asteroidSignatureFor`, `hasVolatilePocket`).
- The 2D minigame: `src/systems/drill.js` (2,220 lines) — header `:1-17` ("owns a 2D vein cross-section the player drills into with WASD/Arrow keys"), constants `:34-135` (energy, heat, move cadence, bore bite, charges, cave law), `computeDeepCoreBudget()` `:387-419`, `resolveDrillControlMap` is in `src/ui/screens/drill.js:167`. Grid generation: `src/systems/drillFieldModel.js` — `COLS = 28` `:6`, `ROWS = 45` `:8`, `DIRT_HP = 4` `:10`, `drillTierReqForOre()` `:24`, `stratumForDepth()` `:158` (cap < 0.34, spine < 0.68, heart), `generateDrillField` and `generateFormations`.
- The live screen is `src/ui/asteroid/asteroidScreen.js:2` (it supersedes `src/ui/screens/drill.js` as the live module), with `src/ui/screens/drill.js` still owning `resolveDrillControlMap` (`:167`) and the DOM build (`:1308`).
- Persistence: `src/world/resourceBodyRecords.js:2-22` (`DRILL_PROGRESS_FIELDS` `:18`, `asteroidHasDrillProgress()` `:22`, schema `spaceface.resourceBodyRecords.v2` `:6`, max 256 bodies `:10`) and `src/systems/fieldDepletion.js` (aggregate belt memory).
- Skills: `src/data/pilotTree.js:56` names the branch **`prospector`, "Mining"** (not "Industry"); nodes at `:151-162` (`Steady Beam`, `Deep Bite`, `Ore Magnet`, `Nimble Rig` — "Your asteroid rover moves a quarter faster through tunnels and cools faster" `:155`, `Clean Cut`, `Core Assay`, `Seam Sense`, capstone `Motherlode`). Effects: `src/data/pilotWork.js:108 prospectorRoverSpeedScale()`.
- Tests: `test/asteroid-drive-cadence.test.mjs`, `test/asteroid-controls-recovery.test.mjs`, `test/d245-worker-drill-charge.test.mjs`, `test/d266-mining-quota-fillable.test.mjs`, `test/asteroid-field.test.mjs`.

**What already exists**
- A real 2D top-down grid minigame ships: 28 × 45 cells, surface/mid/core strata, dirt/rock/vein/gas/cave/fault tiles, tier requirements per ore, a rig avatar with tap/hold cadence, energy, heat, scanning, planted charges, cave-roof collapse. It is opened from an asteroid and yields into cargo through the canonical writer.
- The cleared grid persists per asteroid body: `drillCleared`, `drillVent`, `drillScars`, `drillFaults`, `drillRubble`, `drillFill`, avatar position and depletion are durable fields on the resource-body record.
- Deep-core yield is already 4× the surface pool (`DEEP_CORE_YIELD_MULT` `:99`), and the budget is per asteroid, seeded from the surface yield and reduced by richness.
- The laser already rolls ore from the asteroid's own `oreTable`, weighted by type, with seams/signature/volatile pockets and Pilot Tree modifiers.
- The plan's "holes matter" half-exists: the cleared tile set is saved and `src/systems/asteroidInteriorPuzzle.js` + CX-127/CX-033 own what the holes mean for building.

**Current numbers**
- Ores: 27 total, 21 raw (2 refined, 2 components, 2 salvage). Asteroid types: 6. Each asteroid's `oreTable` has **2-3** ores, never 4: `ast_common_rock` 0.7/0.3, `ast_metallic` 0.45/0.35/0.20, `ast_icy` 0.75/0.25, `ast_crystalline` 0.7/0.3, `ast_gas_cloud` 0.75/0.25, `ast_rare_exotic` 0.6/0.25/0.15. The plan's "4 minable materials" has no data row today; the rarest ore's current chance is 15-30%, already in the plan's 20-30% band for three of the six types.
- Grid: 1,260 cells (28 × 45), three strata at 34% / 68% depth. Dirt 4 HP, rock 8 + 0.55×depth HP, veins 5-20+ HP; drill DPS 8 ore-units/s at tier 0.
- Session limits are energy (100, +28 recovery, resume at 24), heat (cools 36/s, resume at 10) and the asteroid's rock budget (`computeDeepCoreBudget`); there is **no 120 s clock and no fuel counter**. Movement is 0.22 s/cell cruise, 0.12 s/cell sprint after a straight run, 0.14 s tap delay.
- Rover speed skill: ×0.75 move interval and ×1.35 cooling (`src/data/pilotWork.js:108-113`).
- Persistence is capped at 256 touched resource bodies (`resourceBodyRecords.js:10`); a mining-only player can touch more than that, and the oldest reclaimable records compact.

**Contradictions**
- LEAD-QUESTION: the grid + rover are already decided in **CX-127** (the cross-section works view, 48/40 px cells, the material table including dirt/iron/copper/silver/ice/gas/crystal) and **CX-128** (the rover: 120 s, 100 fuel, 2/4/8 fuel by depth, 1 t per cell). CX-032 names the same mechanic with a different resource list (dirt, iron, copper, silver, ice, gas, crystal, rare-core) and no fuel model. Which file is the authority? If CX-128 lands first, CX-032's step 3 is already specified and only the laser-to-grid seam is left.
- The plan's laser "yields a random block from the exposed surface" does not exist: the laser drains ore-HP and rolls `oreTable` weights; it never reads `state.drill.field`. Connecting the beam to the grid is the real work, and it changes the mining economy (the current beam can empty a rock without a single cell being cleared).
- "4-8 material types weighted by depth (dirt, iron, copper, silver, ice, gas pocket, crystal, rare-core)": the shipped grid uses the canonical commodity ore ids (21 raw ores across 4 tiers), not that 8-name list. CX-127's table has 7 names. State the mapping; a second material vocabulary would fork the market.
- "The pilot tree's Industry branch": the branch is `prospector` / "Mining" (`src/data/pilotTree.js:56`). CX-116 may call it Industry; the code does not.
- "A rover session nets ≥ 2.5× the value per minute of laser mining": no benchmark or bot measures this today, and the laser has no per-minute value model (ore-HP and weights only). It needs a shared measurement, not a second economy.
- "Fuel limits the dive": there is no fuel. Energy and heat are the current limit; CX-128 proposes fuel. Do not add a third limit.

**Risks and order**
- `src/systems/drill.js`, `src/systems/drillFieldModel.js`, `src/ui/asteroid/asteroidScreen.js` and `src/world/resourceBodyRecords.js` are shared with CX-127, CX-128, CX-041 and CX-033. Settle the CX-127/128 ownership first; then wire the laser to the grid in one owner, with the save migration for any new per-cell state.
- The grid already persists; new fields need a `resourceBodyRecords` schema bump (`RESOURCE_BODY_SCHEMA_VERSION` 2 at `:7`) and a migration, or old rocks lose their holes.
- `src/systems/mining.js` is on the `check:sim` route through asteroid extraction; any change to beam yield must keep the 47a replay identical (the golden does not mine, but the system is registered).
- Order: (1) confirm CX-127/128 own the grid and rover; (2) make the laser consume exposed grid cells and drop that cell's ore; (3) add the 4-material asteroid row and measure the 200-sample deepest-ore rate; (4) only then benchmark rover vs laser value per minute.
