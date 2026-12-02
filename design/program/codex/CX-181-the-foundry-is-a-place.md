# CX-181: The Foundry is a place. The same hall, relit with stored light, with machines that kill and a first screen that shows one

Chunk: H/B/A · Wave 2 · Director's cut · 2026-12-02 · Track B, second (after CX-019) · Conflicts: CX-001 stage 1 and
CX-182 share `src/render/arenaSets/foundrySet.js`; this plan lands first

Owners: `src/data/foundryHall.js` (the one description of the hall), `src/render/arenaSets/foundrySet.js`,
`src/render/arenaSets/foundryLevelArchitecture.js`, `src/systems/survivalArena.js` (builds the solids),
`src/systems/stageKillers.js` + `src/data/stageKillers.js` (the one room-kill owner), `src/systems/swarmSafety.js`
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
| `foundry_start_press` | The start press ("the Left Hand"); its throat is 92 WU wide and runs up and down the screen | `(0, 520)`, yaw 0 | above the pilot |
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

Then open the frame at first control and check this sentence is true: *"I can see where they come from, something
to throw, and a machine that kills."*

## 2. Decided: the Foundry's kill machines (extend `stageKillers`; do not add a second room-kill system)

Every machine cycles on its own, with a tell. That is an advertised cycle, allowed under R11. A kill is **credited**
by the existing stamps (`stageKillers.js:68`) and pays the existing 2.5× bounty. An uncredited kill pays nothing.

| Machine | Kill volume | Cycle | Tell (≥ 0.5 s before) | Effect |
|---|---|---|---|---|
| **Press** (every `press` in the hall, 20+) | The **throat**: the middle 92 WU of the press's long axis, open on both long sides. The footprint becomes two end columns, each 16 × 76 WU. Bodies fly and are thrown through the throat. | Stamps on the bar: one stamp every 4 beats of the Swarm track (CX-174), about every 1.9 s. Neighbouring presses stamp 2 beats apart. Ram down 0.12 s, held 0.20 s, up 0.6 s. Lethal while down and held. | The ram's shadow on the die bed grows over 0.5 s; the two column lamps turn red; a rising hydraulic hiss. | Light bodies (mass ≤ 32) die. Heavier bodies take 45% hull and are flattened into a tumble along the throat. The player takes 35% hull, never a kill from above 35%. |
| **Hearth** | The grate: the square of half-size 70 WU at `(0, 0)` | Vents every 9 s for 1.5 s; never in the first 20 s of a round | The grate brightens from dull red to white over 1.5 s; the fire light layer swells; a low roar builds. | Fire status (CX-154) on everything in the disc; light bodies die at the end of the vent if still inside. Player: fire status only. |
| **Smelter mouth** (every `smelter`) | A notch 44 WU wide × 30 deep in the mouth face | Always hot | The mouth is the brightest thing on that machine, always | Any body that enters is destroyed if mass ≤ 70; heavier takes 30% hull and fire. Player: 30% hull and fire, thrown back out. |
| **Freight line** | exists (`src/systems/freightLane.js`) | unchanged | unchanged | unchanged |
| **Wall guns** | exist (`src/data/swarmFloor.js`) | unchanged | unchanged | unchanged |

Floor paint marks every kill volume with the same yellow-and-black hazard stripes the gatehouse apron and the
freight strip already have (`LEVEL_COLORS.hazard`), painted into the floor batch. No ring, no
floating icon. Enemy steering treats a throat as open floor: packs will sometimes lose a ship to a press on their own.
That is intended. It is the room showing off.

Sim change: the press footprint and three kill volumes change the recorded flight. Re-record the golden in the same
commit and say so.

## 3. Decided: surfaces (Balanced setting; one material family for the whole static room)

| Surface | Base | Detail | Note |
|---|---|---|---|
| Floor | `assets/background/foundry-worn-steel-v2.png`, darkened so an unlit plate reads at 6-8% brightness | plate seams every 130 WU; scrape arcs near machines; hazard paint at kill volumes; lane lines along the centre axis and the freight strip | The floor has a gloss term (§4.4) |
| Machine bodies | cast iron, 10-14% | a lighter worn edge on every top edge (2 WU bevel strip, 22%); one accent panel per machine kind in its own colour from `LEVEL_COLORS` | Tops are lighter than sides so a machine reads as a volume from above |
| Walls and partitions | riveted plate, 9% | a row of amber marker lamps at 160 WU spacing along the top | The far wall and the side walls must be visible as walls when the camera is within 500 WU |
| Pillars | 12% at the floor fading to black by y = 140 | — | They rise past the camera. They are the room's depth |
| Kill parts (ram face, hearth grate, smelter mouth) | emissive, from the fire palette | — | The only self-lit surfaces besides lamps |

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
   - `b` flickers ±8% always, and swells +60% during a hearth vent.
   - `c` follows the gatehouse door: 0 closed, 1 open, over the 0.9 s grind.
8. The additive round discs (`poolMaterial` in `foundrySet.js`) and the per-pixel loop over static lamps are
   **deleted** on every setting. High may add real-time extras on top; it never replaces the stored layers.

## 5. Grounding
Every moving body and every loose rock has a shadow on the floor (CX-182). The Foundry frame is not done without it.

## 6. The door reveal (round 1, and every gatehouse arrival)
Timeline from the round plate: lamps spin up red for 1.0 s (`FOUNDRY_GATE_LAMP_S`); the leaves grind for 0.9 s
(`FOUNDRY_GATE_GRIND_S`) while `c` rises; the wedge of light crosses the floor and the first three Wasps' shadows are
inside it, long, pointing at the pilot, before the hulls clear the door. The pack holds just inside the room until
the pilot acts (R11, already built).

## 7. Kiln's tally board
The gatehouse roof faces the camera and already carries a lit chevron sign (visible in `04b-swarm-run-over.png`).
Keep the sign. Beside it, add a lamp board: the round number in digits 110 WU tall, and one small
lamp per enemy still owed this round (up to 40, in two rows). A lamp goes dark when its enemy dies. One quad, one
canvas texture, redrawn only when the count changes. No words on it.

## Build order
1. Read `foundryHall.js`, `foundrySet.js`, `foundryLevelArchitecture.js`, `stageKillers.js`. Write down in the
   receipt what already exists against the tables above.
2. Layout: the start court (§1, built; add its first-screen test) and the press throat (§2, built) in `foundryHall.js`; solids in `survivalArena.js`.
3. Kill machines (§2) in the `stageKillers` table and runtime, with focused sim tests: one per row, both the kill and
   the credit rule.
4. The stored-light bake (§4.1-4.3) as a pure function with a test on a 3-obstacle fixture (a shadow falls where it
   should; cached result is identical).
5. The room batch and shader (§3, §4.4-4.6), meeting CX-001 stage 1's draw count.
6. The dials and the door reveal (§4.7, §6), the tally board (§7).
7. Frames: the start at rest, the door reveal as 8 frames, a press stamping as 6 frames, the hearth venting as 6
   frames, and a wide shot from a far wing. One sentence per frame in the receipt.

## Targets
| Target | Measure |
|---|---|
| The first-screen sentence is true | the frame at first control, opened and described |
| Three room kills within 700 WU of the start are possible and credited (the start press, the hearth 260 WU below the start, the nearest smelter mouth at about 670 WU) | sim tests: a Wasp shoved into the press throat on a stamp, onto the venting hearth, into a smelter mouth |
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
