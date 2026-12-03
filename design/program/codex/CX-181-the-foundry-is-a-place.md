# CX-181: The Foundry is a place. The same hall, relit with stored light, with machines that kill and a first screen that shows one

Chunk: H/B/A · Wave 2 · Director's cut · 2026-12-02 · Track B (order: `PRIORITIES.md`) · Conflicts: CX-001 stage 1 and
CX-182 share `src/render/arenaSets/foundrySet.js`; this plan lands first

Owners: `src/data/foundryHall.js` (the one description of the hall), `src/render/arenaSets/foundrySet.js`,
`src/render/arenaSets/foundryLevelArchitecture.js`, `src/systems/survivalArena.js` (builds the solids),
`src/data/foundryArenaPlan.js` (the room's toys, the crusher among them), `src/systems/swarmSafety.js`
(arrivals). It supersedes the Foundry rows of CX-136 and decides the Foundry rows of CX-118 and CX-050 for the
Balanced setting. Space arenas are not touched here (their packets are `SPACE-ARENA-1` and `SPACE-ARENA-2`).

## What is right, and what is wrong, from the real frames

**Right, and kept (the owner's directions of 2026-11-30):** the hall is one enclosed level, 5,200 × 4,000 WU, with
walls, partitions, 166 machines, authored racks, gantries and conveyors, a freight line, and a gatehouse beside the
start so that round 1's door opens on camera. None of that layout changes here.

**Wrong:** the light. `02-swarm-flight-a.png` and `03-swarm-flight-b.png` in
`.devshots/play-route/source-720-d3d11-after-cook-receipt/` (2026-12-02) and the bench background in
`.devshots/ui-bench/crucibleHud.png`: every surface is one orange wash. The floor, the machines and the ships sit at
the same brightness. The player's grey hull over the hearth grate is hard to find. Nothing casts a shadow. On the
owner's chip the code takes the `cheapMat` branch (`foundrySet.js`): Lambert steel, and the light on the floor is a
batch of additive round discs. And the first screen shows open floor, a grate and some rocks: nothing says press.

**The ruler for every number below** (measured off the round-1 frame with the hearth grate, 156 WU across): the play
camera shows about **570 WU across and 390 WU deep**, at about 2.2 px per WU. So "on the first screen" means within
about 270 WU left or right of the start and 180 WU up or down. `keepClearSpots` keeps a 400 WU court round the start
clear of fixed machines on purpose; the gatehouse is its one exception, and this plan adds one more.

## The picture we are making (say this sentence over every frame you check)

**Night shift in a foundry that never closes.** A dark steel floor, worn bright where things have been dragged.
Sodium floods make amber pools with long soft shadows of machines lying in them. Furnace mouths spill white-orange
light across the plates. Where there is no lamp there is near-black, and pillars rise out of it past the top of the
screen. The ships are the brightest, cleanest things in the room. Danger is the only saturated red.

Value order, darkest to brightest, and it never inverts: **floor in shadow < machines < floor in a pool < bodies <
fire and weapons.**

## 1. Decided: the first screen shows a door, things to throw, and a machine that kills

Hall-local coordinates (`FOUNDRY_HALL_START` is `(0, 260)`; +z is up the screen, +x is screen left).

**Built already (2026-12-02, `src/data/foundryHall.js`, `START_COURT_OBSTACLES` and `START_COURT_ROCKS`). Keep these
ids; do not rebuild them:**

| Id | What | Hall-local | Where it should read on the first screen |
|---|---|---|---|
| `FOUNDRY_GATEHOUSE` (existed) | Round 1's pack comes out of its blast door | centre `(-360, 260)`, door face `x = -280` | right edge |
| `foundry_start_press` | The start press ("the Left Hand"); its throat is 92 WU wide and runs up and down the screen | `(0, 430)`, yaw 0 | above the pilot |
| `foundry_start_ingots_1…3` | Pallets of ingots | `(250, 200)`, `(300, 290)`, `(240, 360)` | left |
| four opening rocks | Loose throwables | `(194, 184)`, `(279, 151)`, `(354, 267)`, `(248, 416)` | left |
| the hearth (existed) | The grate, half-size 70 | `(0, 0)` | below the pilot |

**The check that decides the numbers (build it; it is a test, not an opinion).** Add `test/foundry-first-screen.test.mjs`.
With the run at first control and the camera settled at 1280×720, project each point below with the game's own
`worldToScreen`, and require it to land inside the **clear rectangle**: x from 48 to 1232, y from 132 to 440. That
rectangle is the picture minus the HUD's measured boxes (round plate and chain chip down to y = 119; the instrument
panel from y = 452 on the left 663 px; the minimap from y = 510 on the right 333 px).
- the gatehouse door face, `(-280, 260)`;
- the centre of the start press's throat;
- at least three throwables (pallets or rocks);
- any part of the hearth's rim.

If a point fails, move **only that piece**, toward the start, in steps of 20 WU, until it passes, and write the new
number in this table. By the director's ruler (§ "What is right, and what is wrong") the press at 260 WU above the
start is at or past the top edge and will probably need to come down to about z = 420-440. The test decides.
An earlier draft of this section moved the press to `(250, 260)`, quarter-turned. **That draft is withdrawn**; the
press stays above the start, where it is built.

**Decided (2026-12-03): z = 430.** At first control (1280 × 720, the opening camera) the throat centre projects to
about `(589, 140)`, inside the clear rectangle; `z = 450` projects to about `y = 128` and fails the top bound. The
press is `FOUNDRY_START_PRESS_ID` at hall-local `(0, 430)`, yaw 0. The independent proof is
`test/foundry-opening-camera.test.mjs` (the real hall through the game's own chase camera); the browser receipt
is `FOUNDRY_FIRST_SCREEN` in `npm run check:play-route`.

Then open the frame at first control and check this sentence is true: *"I can see where they come from, something
to throw, and a machine that kills."*

## 2. Decided: a press is the crusher with a body (one law for a machine that kills; the one Swarm already has)

### What exists today (read from the code, 2026-12-02)

| Thing | Where | State |
|---|---|---|
| The freight string | `src/systems/freightLane.js`: lane at z = 1,680, from round 4 | Complete: a 3 s warning, a foghorn, amber lane dashes, credit to the pilot. **Keep** |
| The crusher | toy `foundry_crusher` in `src/data/foundryArenaPlan.js`: mouth `(330, 0)`, anvil `(366, 0)`, pull radius 72, strength 720, cycle 2 s warning / 3.5 s surge / 6.5 s calm, **every tenth round** | It works and it is fair: the bite is `_crushBody` in `src/systems/survivalArena.js`, damage is `terrainCrumpleDamage(speed, mass)`, and the kill belongs to whoever last shoved the body. **It has no drawn machine in the Foundry.** The jaws in `src/render/lawArenaDressing.js` are installed only for the law arenas. The only thing a player sees is the bite flash |
| The furnace | a solid block of radius 34 and a push field of radius 430 at the hall's centre, the hearth, in phases `furnace_active` (round 2) and `boss`; the `furnace_flare` card doubles it | No damage of its own. Its field covers the start |
| Shutters, mines, wall guns | `foundryArenaPlan.js`, `src/data/swarmFloor.js` | **Keep** |
| The presses | static obstacles; throats and painted die beds are built in the working tree | They look like machines and do nothing |
| `stageKillers` | `src/systems/stageKillers.js` | Does **not** run in Swarm (`updateStageKillers` returns when the run is a survival run). Do not extend it for this |
| Pay for a room kill | `SWARM_ROOM_KILL_PAY = 2.5` in `src/systems/survivalRewards.js` | A kill the pilot owns with a physical cause pays 2.5× Scrap and XP. A body the room closed on by itself is nobody's bounty, and an enemy the pilot did not place takes only a capped bump (`collisionConsequences.js`). **Keep this law** |

### What is weak, and why
1. **The room's signature machine is invisible.** A field you cannot see pulls a body sideways and it dies. That is
   the least professional hazard in the game.
2. **The machines you can see are furniture.** Forty presses, none of which presses.
3. **Rounds 1 to 3 have no machine that kills on the first screen.** The freight line starts in round 4, 1,420 WU
   away; the crusher wakes in round 10. The room is not a weapon in the minutes that decide whether a player stays.

### The fix: the crusher gets a body, and the start press gets the crusher's law
An earlier draft of this section ordered a new stamping rule on every press, a hearth that vents fire, and killing
smelter mouths, all in the `stageKillers` table. **That draft is withdrawn. If any of it was built, remove it.**
One kind of toy (`crusher`), one bite (`_crushBody`), one credit rule (the shipped one).

**A. The start press bites, from round 1.** In `foundryArenaPlan.js`, where `foundry_crusher` is pushed, also push
`foundry_start_press_ram` on every round (not only the tenth):

| Field | Value |
|---|---|
| `kind` | `'crusher'`, with a new flag `ram: true` |
| `anvil` | the centre of `foundry_start_press`'s throat (read it from `foundryHall.js`; do not retype the number) |
| `pos` (the mouth) | 46 WU from the anvil along the throat, on the pilot's side |
| `dir` | from the mouth to the anvil |
| `radius`, `strength` | 60 and 240: a third of the crusher's pull. A body thrown within 20° of the throat is drawn in; the pilot can fly out of it at half throttle |
| `anvilRadius` | 22 |
| `cycle` | the same shape as `CRUSHER_CYCLE`: 1.5 s warning, 1.0 s surge, 4.5 s calm. In round 1 the first warning starts 12 s after first control |

**Under way (2026-12-02):** `stepCrusher` in `src/data/arenaModuleLibrary.js` already reads `ram` and `ramSpeedWuS`,
and `foundryArenaPlan.js` already pushes `foundry_start_press_ram` with `START_PRESS_RAM_SPEED_WU_S`. Keep those
names. For a `ram` toy the verdict is: surge phase and the body's centre inside `anvilRadius`. The damage is
`terrainCrumpleDamage(ramSpeedWuS, mass)` through the same kernel call, with the last shover as the attacker.
Set `START_PRESS_RAM_SPEED_WU_S` by test to the lowest value at which **a Wasp dies in one stamp and the pilot at
full hull keeps at least 55%**. Write the number here. **Decided (2026-12-03): 45 WU/s** — a level-one Wasp
survives 44 and dies at 45, where a full-hull Hitch keeps 55%+ (`test/foundry-machine-kills.test.mjs`). The shipped
Swarm rule stands: the jaws catch the pilot too.

**The ram's neighbours (sim tests; each must pass before this lands):**
- The ram's pull reaches down the screen to about z = 324 with the press at z = 430. The furnace's push field
  (radius 430 from the hearth) runs up the same line through the start in rounds 2 and 5. A pilot at rest at the
  start, hands off, for 30 s of round 2 and of round 5, is never carried inside the ram's `anvilRadius`.
- The optic fuse's default origin is hall-local `(0, 402)` (`src/data/swarmOpticArenas.js`). No fuse cell lies
  inside the ram's pull cone. If one does, shorten the cone (`radius`) until it does not; do not move the fuse.
- The opening rocks are not swept into the throat by themselves: 60 s of round 1 with no input ends with every
  opening rock still outside `anvilRadius`.

**B. The ram is drawn.** In `src/render/arenaSets/foundrySet.js`, a live press has a ram: one instanced box in
`LEVEL_COLORS.piston`, the width of the throat, that rests 30 WU above the die bed. It is driven from the toy's
cycle in `frame()`, beside the door leaves:
- **The lamps.** Today a press draws two piston columns (the two `LEVEL_COLORS.piston` rows in the `press` case of
  `obstacleRows`, `foundryLevelArchitecture.js`) and one lamp at the centre of its top. On a live press, the centre
  lamp is replaced by two, one on top of each piston column, and they are dynamic rows like the door lamps.
- **Warning:** the two lamps blink hazard red at 6 Hz (the door lamps' own code); the ram shudders down 3 WU; a
  rising hydraulic hiss.
- **Surge:** the ram drops in 0.12 s, holds, and rises over the last 0.6 s of the surge. A flat clang on the drop.
  Sparks at the bed only if something was under it.
- **Calm:** the lamps are steady amber.
**The rule a player learns: lit lamps mean a live machine.** A press with no toy keeps its lamps dark and its ram
up. Never animate a ram that cannot kill.

**C. The tenth-round crusher gets the same body.** Add one press fixture to `foundryHall.js`,
`foundry_crusher_press`, at hall-local `(348, 0)`, turned so its throat lies along the crusher's `dir` (the x
axis). The crusher's field and numbers do not change. Its ram and lamps are drawn by B, from `foundry_crusher`'s
own cycle. On the nine rounds in ten when the crusher sleeps, its lamps are dark. It is a permanent solid, and the
seeded bank plates sit 240 to 310 WU from the centre (`foundryArenaPlan.js`): the plate placement must keep clear of
it. Add it to the keep-clear list the plates already obey and run the placement over seeds 1 to 200: no plate
overlaps the press, and no seed loses a plate. If a seed does, move the press and the crusher's mouth and anvil
together along +x in steps of 20 WU until none does, and write the numbers here.

**D. The hearth is the furnace. Show its push; add no new hazard.** Step 1: photograph round 2 at the hearth and
write down what a player can see of the block and the field. Then, drawn only: while the furnace field is on, the
grate's strips brighten from dull red to white in proportion to the field's strength, light layer B swells with it
(§4.7), and a low roar holds under the music. The block that stands on the grate in those rounds must look like a
furnace core rising out of the pit, not an untextured cylinder: if the photograph shows a plain primitive, give it
the smelter's materials (`LEVEL_COLORS.rust`, `smelterTop`) and a hot crown.

**E. Smelter mouths and the other presses are not in this plan.** When A to D are proven on film and in the bot's
numbers, more live presses are one table row each.

Floor paint marks each live throat with the hazard stripes already painted on the die beds (`LEVEL_COLORS.hazard`).
No ring, no floating icon.

Sim change: two toys and one fixture change the recorded flight. Re-record the golden in the same commit and say so.

## 3. Decided: surfaces (Balanced setting; one material family for the whole static room)

| Surface | Base | Detail | Note |
|---|---|---|---|
| Floor | `assets/background/foundry-worn-steel-v2.png`, darkened so an unlit plate reads at 6-8% brightness | plate seams every 130 WU; scrape arcs near machines; hazard paint at kill volumes; lane lines along the centre axis and the freight strip | The floor has a gloss term (§4.4) |
| Machine bodies | cast iron, 10-14% | a lighter worn edge on every top edge (2 WU bevel strip, 22%); one accent panel per machine kind in its own colour from `LEVEL_COLORS` | Tops are lighter than sides so a machine reads as a volume from above |
| Walls and partitions | riveted plate, 9% | a row of amber marker lamps at 160 WU spacing along the top | The far wall and the side walls must be visible as walls when the camera is within 500 WU |
| Pillars | 12% at the floor fading to black by y = 140 | — | They rise past the camera. They are the room's depth |
| Hot parts (ram face, hearth grate, smelter mouth) | emissive, from the fire palette | — | The only self-lit surfaces besides lamps |

Never one flat colour per box. Every box face gets the plate texture in world-space and its stored light.

## 4. Decided: stored light (this is the look and the frame rate at once)

The game is 2.5D, so the room's light can be solved in plan view once and stored. Compute it at load in a worker,
cache it by a hash of the hall layout, and never recompute during play.

1. **Three light layers,** 1,040 × 800 texels over the hall (5 WU per texel; the bake is budgeted at 400 ms on the
   owner's laptop at this size, so do not raise it). Each layer has one colour family, so the preferred store is
   **one RGBA8 texture with one layer per channel** and the colour restored in the shader from a two-stop ramp per
   layer. If three RGB textures are already built and inside the budget, keep them: this is a saving, not a
   correction.
   - **A (red channel), the house:** sodium floods (`#ffb061`) on a 650 × 460 WU grid above the bay centres, plus one flood over
     the start pocket.
   - **B (green channel), fire:** the hearth, every smelter mouth, the ram faces (white-orange `#ffd9a0` at the source falling to
     `#ff7a2a`).
   - **C (blue channel), the gatehouse door:** the wedge of furnace light that spills from the open door across the floor toward
     the start, 420 WU long, 30° wide, plus the door's lamps.
2. **Each texel:** sum the lamps of its layer with distance falloff, and **shadow them in plan view** against the
   obstacle footprints of `FOUNDRY_OBSTACLE_KINDS`. Shadow softness grows with the distance from the obstacle to the
   texel (penumbra half-width = 8% of that distance). Shadow length = obstacle top height × 3 for a flood, × 8 for a
   low fire source. This gives long soft shadows of presses and pillars lying in the pools.
3. **A light-direction field,** 260 × 200 texels: for each cell, the direction and strength of the strongest lamp.
   CX-182 uses it to lay each moving body's shadow away from the light.
4. **The floor shader** reads `A·a + B·b + C·c + ambient(2%)`, where `a`, `b`, `c` are three numbers the game sets.
   It adds one gloss term: a second read of the same layers offset 40 WU toward the camera, multiplied by the worn-
   steel texture's smoothness, so lamp pools stretch into streaks on the worn paths (the first reference still).
5. **Walls and machine sides** take the same lamps per vertex, with the face normal. Tall faces get a second row of
   vertices so they fade upward into dark.
6. **Moving bodies sit in the room:** each body samples the three layers at its own position (one read per body, in
   the vertex stage) and is tinted by it. A Wasp crossing the furnace glow turns orange; one in a dark aisle is lit
   only by its own engine and trim.
7. **The three dials:**
   - `a` rises 0 → 1 at run start, swept from the far wall toward the pilot over 1.2 s (**the house lights come
     up**). It pulses +15% for 150 ms on a credited room kill or a chain step (CX-159's applause).
   - `b` flickers ±8% always, and swells by up to +60% with the furnace field's strength (`furnace_active`, `boss`,
     the `furnace_flare` card).
   - `c` follows the gatehouse door: 0 closed, 1 open, over the 0.9 s grind.
8. The additive round discs (`poolMaterial` in `foundrySet.js`) and the per-pixel loop over static lamps are
   **deleted** on every setting. High may add real-time extras on top; it never replaces the stored layers.

## 5. Grounding
Every moving body and every loose rock has a shadow on the floor (CX-182). The Foundry frame is not done without it.

## 6. The door reveal (round 1, and every gatehouse arrival)
**Built and right:** the pack is seated behind the closed door; lamps warn for 1.0 s (`FOUNDRY_GATE_LAMP_S`); the
leaves slide for 0.9 s (`FOUNDRY_GATE_GRIND_S`); the pack holds 95 WU inside the room until the pilot acts or 20 s
pass (`src/systems/foundryGate.js`). Keep every number.

**Weak (read from the code):**
1. **The door opens in silence.** No sound cue exists for it (searched `src/audio` and the bus for a door or gate
   cue), and the door emits no event. Add `foundry:gate` on the bus with a phase (`lamp`, `grind`, `open`), emitted
   by `foundryGate.js`, and three sounds: a klaxon of two notes on `lamp`; a heavy grind that lasts the 0.9 s; a
   seat-thud on `open`. Positioned at the door, so it pans right at the start.
2. **No light comes out of it.** The only light at the door is a static floor pool that is on whether the door is
   open or shut. Light layer C (§4) follows the door: 0 closed, 1 open, over the grind. The wedge of light crosses
   the floor and the first three Wasps' shadows are inside it, long, pointing at the pilot, before the hulls clear
   the door.
3. **The sign over the door is a blank lit box.** §7 gives it something to say.

## 7. Kiln's tally board
The box over the gatehouse door is a plain emissive block with no text (`foundryLevelArchitecture.js`, the lift-sign
row). No board, counter or sign with a reading exists anywhere in the arena sets. Make the box the board: the round
number in digits about 40 WU tall, and one small lamp per enemy still owed this round (up to 40, in two rows). A
lamp goes dark when its enemy dies. One quad, one canvas texture, redrawn only when the count changes, fed by the
events the HUD already reads (`swarm:roundSlam`, `swarm:roundClear`, the kill event). No words on it. It must be
readable at the play camera: check the digits are at least 18 px tall in the first-control frame, and enlarge the
box if they are not.

## Build order
1. Read `foundryHall.js`, `foundrySet.js`, `foundryLevelArchitecture.js`, `foundryArenaPlan.js`, `survivalArena.js`
   (`stepCrusher`, `_crushBody`). Write down in the
   receipt what already exists against the tables above.
2. Layout: the start court (§1, built; add its first-screen test) and the press throat (§2, built) in `foundryHall.js`; solids in `survivalArena.js`.
3. The start press's ram and the crusher's body (§2 A to C), with focused sim tests: a Wasp thrown into the throat
   on a surge dies and pays 2.5×; a Wasp that drifts in by itself is nobody's bounty; the pilot keeps 55% hull.
4. The stored-light bake (§4.1-4.3) as a pure function with a test on a 3-obstacle fixture (a shadow falls where it
   should; cached result is identical).
5. The room batch and shader (§3, §4.4-4.6), meeting CX-001 stage 1's draw count.
6. The dials and the door reveal (§4.7, §6), the tally board (§7).
7. Frames: the start at rest, the door reveal as 8 frames, a press stamping as 6 frames, the furnace field on in round 2 as 6
   frames, and a wide shot from a far wing. One sentence per frame in the receipt.

## Targets
| Target | Measure |
|---|---|
| The first-screen sentence is true | the frame at first control, opened and described |
| A Wasp thrown into the start press on a surge dies, and the pilot is paid the room bounty | the sim tests in build step 3 |
| A player can see every machine that can kill: each has a body, lamps and a tell of at least 1.5 s | the press strip and a round-10 strip of the crusher, opened |
| The door reveal has sound and light | the 8-frame strip; the three cues heard in a capture |
| Room-or-throw share of kills in rounds 1-5 ≥ 50% for the bot | the scoreboard (`CX-080`), today 0% |
| The static room costs ≤ 12 draws and `?sfx=world0` ≤ 1.5 ms | CX-001's ledger |
| Value order holds | sample five named points in the start frame: unlit floor < machine top < pool centre < the player's hull < the hearth grate |
| The bake runs ≤ 400 ms in a worker and is cached | a timing line in the receipt; second boot reads the cache |

## Don'ts
- No additive glow disc, no halo, no billboard, no ring. Light is stored on surfaces or comes from the four live
  lights (CX-001 stage 4).
- No fog sheet and no full-screen tint to "add mood".
- Do not shrink the hall, thin the machines or remove pillars to save draws. The batch makes them free.
- Do not hand-place lights per frame of reference; the lamp grid above is the lamp list.

## How this was chosen
- **Contextualise:** a top-down brawler on an integrated chip, a fixed camera pitch that never yaws, a static hall.
- **Diverge:** (A) keep runtime lights and tune them; (B) author the hall in Blender and bake there; (C) solve the
  light in plan view at load; (D) hand-painted floor art; (E) screen-space tricks.
- **Cross-pollinate and amplify:** C gives B's look without an art pipeline, plus the three dials, which turn the
  room's light into a performer (house lights, fire, the door).
- **Anchor:** *Hades.* Its chambers arrive with their light already painted in, and the characters are lit to sit
  inside that painting. We compute the painting instead of drawing it by hand.
