# The Foundry · a working hall from the first frame

**December 26 flight revision.** Use the [current art direction](../../../design/bible/areas/art-direction.md)
and the [working materials](../../../docs/visual-assets/LOOK.md) for any remaining jobs.
Keep the cold upper hall and the blast shutters. Give the heat a source below the deck.
Reserve the brilliant rings for the lock, engines and moments of discharge.

**Player gets.** Every Swarm run opens in a foundry that is working when the pilot arrives: sodium work-lights pooled over machines, deep blue steel between them, presses stamping in their shops like the hands of a clock, the crane running loads overhead, and the pilot a cool bright shape that the eye finds first. Each bay has its own light, so a glance at the deck tells the pilot where in the hall they are. The view past the far wall changes with the shift, and boss rounds open onto a live pour.

**Files.** This brief touches no source. Its seven jobs (group `foundry-working-hall`) name their own files. Rows already on the board carry the rest; see "Changes to existing rows" at the bottom.

**Check in play.** Play Foundry rounds 1, 5 and 12. In the first second, point to the pilot. Fly into a press shop and time a throw into the press that is glowing red. At the far wall, see a different view in round 5 than in round 1. Nowhere on the deck does paint read as a road.

Designed by DIRECT-FOUNDRY-WORKS, 20 December 2026. Owner rulings, build_map.md and the director's calls take precedence over anything here. Recipes: fight recipe 9 (room machine), world recipe 11 (look), world recipe 9 (sound).

---

## 0. What the real frame shows, and the call

Evidence: `.devshots/play-route/dir-2door-6d0a22e80e/02-swarm-flight-a.png` and `03-swarm-flight-b.png`. Both were taken after PLAY-READ landed (bd6a52a9e0, 05:44 on 20 Dec), so hull rims alone did not fix the read. The deck light is the cause.

| In the frame today | Cause in code | Call |
|---|---|---|
| Light is flat and even, and the deck is warm grey wall to wall | `buildFoundryLightBakeSpec` (src/render/arenaSets/foundryLightBake.js:25-26) lays 36 identical sodium lamps (radius 395, strength 0.87) on a 650 x 460 grid. Their pools overlap, so the whole deck sits in one sodium wash | Lamps go only where work happens, one signature per bay kind (§1). The deck between them falls to the blue fill |
| No blue shadow anywhere | `FOUNDRY_HEMI_SKY = shadeTo(0x9fa0a6, …)` (foundryStoredLightMaterial.js:53) is a neutral grey fill | The fill becomes deep blue `0x2f4f86` at the same luminance (§1) |
| The pilot is the hardest thing to find | The pilot starts in the centre of the start-pocket lamp (radius 390, strength 0.88), the brightest pool on the deck | That lamp moves onto the gate apron and the opening rocks. The pilot sits at its cool edge (§1) |
| Grey zebra bars in front of the gatehouse read as a pedestrian crossing | `GATE_SILL` (foundryLevelArchitecture.js:467): five 10 WU bars at a 16 WU pitch with bare deck between | Door mouths get one dark band and one strip of hazard tape (§2) |
| Paint reads as road paint | Bay outlines are 30 WU dashes with 34 WU gaps (:552-563). Partition thresholds are 14 WU squares with 12 WU gaps (:579-590). Freight-strip edges are 30 WU dashes every 60 WU (:435-437) | Paint is continuous, or it is tape. Bay outlines become corner brackets (§2) |
| 20 press-shop presses stand dead | Only `foundry_start_press` and `foundry_crusher_press` are live (foundrySet.js:176, foundryStencils.js:81, :187) | Every press in a press shop (stamp `P`) runs. Each shop's four presses stamp in turn, one every 2 s (§3) |
| The far end and the hall above are never seen | The camera never yaws. The view is about 650 x 400 WU of a 5,200 x 4,000 WU hall. There is nothing between the deck and the camera | The hall above is sold by caged pendant lamps over each pool, which slide against the deck as the camera moves. The far end is the per-shift view (§4) |

Already built, and kept (packet premise corrected). fh2-x-foundry-works (crane from round 1, Escapement), fh2-x-art-foundry (deck plate, press slats, far works), fh2-look-world-foundry-gate-light-shafts (`src/render/post/hallShafts.js`), fh2-feel-environment-foundry-bridge-crane and fh2-gap-round-backdrops (three shift views, `foundryBackdropForRound`) all landed. This brief builds on top of them.

## 1. The light

**Value structure (one sentence a builder can check).** Pools of warm sodium cover about a third of the deck, over machines and door mouths only. Everything else is blue steel at the fill. Every ship and threat is brighter than the deck under it, so any frame reads as warm islands, blue sea, and bright hulls on top.

The light recipe uses only levers the hall already has: the bake lamp list, `FOUNDRY_LIGHT_RAMP` (unchanged), the hemisphere fill and the per-shift rim. The scene's directional and hemisphere rig is already stripped from hall materials. No new light, pass or draw.

**Work lamps by bay** (`FOUNDRY_BAY_LAMPS`, hall-local offsets about the bay centre before the bay's quarter turn, `[dx, dz, radius, strength]`, layer HOUSE):

| Bay | Lamps | What it reads as |
|---|---|---|
| `P` press shop | `[-150,-100,115,0.95]` `[150,-100,115,0.95]` `[-150,100,115,0.95]` `[150,100,115,0.95]` | four hard pools, one on each die. The brightest work light in the hall, with dark lanes between the presses |
| `F` furnace bay | none | orange only: the smelter FIRE lamps the bake already places (radius 230, strength 0.91) |
| `R` rack aisle | `[-150,0,120,0.55]` `[0,0,120,0.55]` `[150,0,120,0.55]` | a dim amber strip down the aisle, a corridor |
| `C` conveyor | `[-190,0,150,0.7]` `[190,0,150,0.7]` | two long pools on the belts |
| `G` gantry line | `[-160,0,105,0.8]` `[0,0,105,0.8]` `[160,0,105,0.8]` | three pools in a row through the slalom gates |
| `Y` yard | `[0,0,270,0.5]` | one broad dim floodlight |
| `.` open floor | none | blue steel: the killing floors. Muzzle flashes, blasts and the event splat light the fight here |

**Door pools.** Each door except the gatehouse door gets a HOUSE pool at `door.local + door.normal × 70`, radius 140, strength 0.6. A pack arrives into light. The gatehouse door keeps its DOOR-layer cone.

**Start court.** The start-pocket lamp (foundryLightBake.js:29, radius 390, strength 0.88, centred on the pilot) moves to hall-local `(-170, 260)`, radius 200, strength 0.75: over the opening rocks and the gate apron, with the pilot at its rim. The hearth FIRE lamp (0, 0, radius 275) stays.

The Foundry roof now casts desaturated steel blue (`0x4e6272`) over a warm bounce (`0x6b4a38`).
Preserve the open plate value and the contrast against the cyan companion under both light sources.

Tie each steady pool to a fixture above the deck. The moving beams follow the bow.
Impacts can light the ground and nearby steel while the pressure front passes.

**Each lamp has a source** (job FX-FOUNDRY-PENDANTS). Each bay lamp hangs as a caged pendant: an amber lens 8 x 2.4 x 8 WU at y 70, a dark cage pan under it (the level's automatic lamp housing), and a 1.6 WU cable up to y 139. Each door pool comes from a flood lens 24 x 2 x 4 WU on the door lintel at the wall top + 3.

## 2. The deck

| | Call |
|---|---|
| Material | `foundry-hatch.webp` catches the amber grates, cold fill and two bow reflectors. Keep a quiet centre on each plate so the alien can be read against it. |
| Wear | Scorch decals (landed) carry the fight's history. New: **temper fans**, heat-stained steel in front of each of the 12 smelter mouths. Past the hazard band come three flat paint rows, each wider and cooler than the last: straw `0x7a6a44`, bronze `0x6a4a3c`, temper blue `0x3c3f66`. This is how real steel colours near a furnace. It is a fan, never a ring. Each smelter's ingot stack stands on its fan, as stock does in a real shop, so all 36 rows show |
| Paint rule | Paint is **continuous** (a solid line) or **tape** (hazard and black alternating at 12 WU, no bare deck between). It is never a dash with deck showing between. Dashes with gaps are road paint |
| Scale | Tape blocks are 12 WU and a Wasp is about 24 WU, so two blocks make one Wasp. Corner brackets are 60 WU arms, so a bay corner is about two hull lengths. These marks give ships a size without a grid |

| Mark | Today | Becomes |
|---|---|---|
| Gatehouse sill (`GATE_SILL`) | 5 bars, ochre and steel, at a 16 WU pitch | one 10 WU `wornSteel` band at 12 WU out, then a 10 WU tape strip at 28 WU out, worn: `wornOchre` and `wornSteel` at 12 WU |
| Other door sills | 5 alternating bars | one 10 WU `hazardDark` band at 12 out, then a 10 WU tape strip of `hazard` and `hazardDark` at 28 out |
| Bay outlines | dashed `paint`, 30 on, 34 off | four corner brackets per bay: two rows each, arms 60 WU, 5 WU wide, `paint` |
| Partition gap thresholds | 14 WU squares, 12 WU gaps | tape: 12 WU blocks of `paint` and `hazardDark`, 10 WU wide, no gaps |
| Freight-strip edges | 30 WU `hazard` dashes every 60 WU | tape along both edges: 12 WU blocks of `hazard` and `hazardDark`, 5 WU wide, x from -2570 to 2570, in the floor paint batch (2 triangles a row; the old dashes were 18-triangle block rows) |
| Machine bands, chevrons, KEEP CLEAR, bay numbers, smileys | already tape or stencil | keep |

## 3. The machines and the hall's rhythm

Machines sit on the walls and in named bays; the floor between bays stays open. Every machine runs on the hall's machine clock (`foundry.machineStartedAt`, set when the round goes live) on a fixed cycle with no rng. R11 stands: a hull nobody moved is never a free kill.

| Machine | Where | Cycle | Tell | A body thrown into it | Word |
|---|---|---|---|---|---|
| Escapement | (160, 100), first screen | CLACK every 3 s from 5 s (1 s beat: click, click, CLACK) | the pit flares on the CLACK | crushed (bite 46 WU/s): any thrown non-heavy hull dies, a pilot on the teeth loses about two thirds of a starter hull | existing |
| Start press | (0, 430), above the start | 7 s: 1.5 s red warning, 1 s stroke, from 12 s | bed heats red through the slats, lamps blink 6 Hz | PRESSED: a moved hull in the throat at the stroke dies | PRESSED |
| **Press shops** (new) | the 20 presses in the 7 `P` bays (two shops have all four presses, the others two or three) | 8 s each: 1.5 s warning, 1 s stroke, 5.5 s calm. A shop's presses run 2 s apart in corner order, clockwise on screen from the bottom-right die, from 12 s. A missing press leaves a rest in the beat | the same bed heat, blink and amber work-light as the start press | PRESSED, by the same ram law as the start press | PRESSED |
| Bridge crane | rail beside the start, drop at (150, 280) | a load every 20 s from 6 s: 2.5 s run, 3 s hang, the stencil lit for the last 2 s | siren and amber drop stencil | the billet flattens any non-boss hull; rope it off the clamp to swing it yourself | FLATTENED |
| Smelters | 12, in the `F` bays | 9 s, staggered | grate goes from cold to warning to surge; slag spits embers | a wall: a hull thrown into it banks and dies on a hard hit, by the walls' law. The spit is light only, never a hazard | wall kill |
| Hearth | (0, 0) | 9 s from 19.5 s, visual; the furnace toy is live on furnace phases | swell of the FIRE lamp | the furnace takes it (furnace rounds and boss) | FURNACE |
| Crusher | (348, 0) | rounds 10, 20, 30 | existing | CRUSHED | CRUSHED |
| Freight line | z 800, wall to wall | the timetable | lane lights, horn | the train kills what is thrown under it | existing |
| Bay conveyors | 6, in the `C` bays | still | none | a low solid: a thrown hull banks off it, by the walls' law | wall kill |

**The rhythm a player hears in round 1.** Second 3: the Escapement starts its click-click-CLACK. Second 6: the crane's first load whistles out. Second 12: the start press warns. A pilot in a press shop hears its stamps go round the square, one every 2 s, the round closing every 8 s. The Escapement keeps a 3 s bar and the crane drops every 20 s. Nothing in the hall is random, and a pilot who listens can time any throw.

**Why only the press shops (density versus room to fly).** The 8 presses in the gantry lines (`G`) stay cold: they frame the slalom, and a slalom of live presses would close the room. The 12 smelters take no bodies. The bay conveyors stay still: they are low solids at flight height, so a moving belt would be look with no play (see Disagreements). The floor between bays has no machine at all. A pilot who wants the machines flies to them.

## 4. The walls, the far end and the hall above

**The hall above** is the pendants (§1). There are 91 lamps at y 70 with 1.6 WU cables to y 139. At the fight camera's ~880 WU distance, they slide about 8% against the deck as the camera moves, which is enough to feel a roof without hiding a hull. There are **no roof trusses over the floor**: anything wide above the play plane covers the fight from a camera that looks down.

**The far end, by shift** (`foundryBackdropForRound`, src/data/swarmArenaLadder.js:59). The existing three views stay and two are added. The rule, first match wins:

| Rounds | View `id` | `horizon` | `works` | `rim` | `crane` | What the pilot sees over the far wall |
|---|---|---|---|---|---|---|
| 5, 10, 15, 20, 25, 30 (boss) | `pour` | `0xffd08a` | `0x4a1c10` | `0x8a4a14` | true | a white-hot pour lighting the sky behind black works, ladle crane up |
| 21-29 (not boss) | `night-shift` on odd rounds, `ladle-crane` on even | `0x1d2c4a` | `0x3a4e6e` | `0x14233a` | false | the cold night shift: blue-black sky, works lit only by window rows |
| every other round | the existing cycle `gantries`, `second-forge`, `ladle-crane` by `(wave - 1) % 3` | as today | | | | as today |

The far wall, its landmarks and the numbered bays stay FX-R-REFVID-06-FOUNDRY-LANDSCAPE's.

## 5. Sound air (handed to FX-ROOM-SOUND-IDENTITY)

Foundry bed: the existing low plant hum, with the Escapement's 3 s click-click-CLACK and the press shops' stamps going round 2 s apart (the existing press cue, heard within 600 WU) as the hall's own clock. The bed carries no beat of its own.

## 6. Shot list: four frames that prove it

Taken with `node scripts/engine/world-stills.mjs show <id>` inside game-lock, after FX-WORLD-STILLS-MATCH-GAME, at 1280 x 720. Open each PNG.

| # | Still | What it must show |
|---|---|---|
| 1 | `foundry-r1-t000` | The reveal: a warm pool on the gate apron and opening rocks, the pilot cool and bright at its rim, blue steel beyond, pendant lamps hanging over the nearest bay, no zebra at the door |
| 2 | `foundry-r1-t900` | The round 1 fight: every Wasp reads as a bright shape over blue or warm deck. The pilot is found in under a second. Tape at the door mouth, corner brackets on the bays |
| 3 | `foundry-press-shop` (new, added by FX-FOUNDRY-PRESS-SHOP-MOTION, pilot in the bay at (-2225, -1060)) | A press shop from above: four toothed rams with chevron bands at each throat and four sodium pools with dark lanes between. Once SIM-FOUNDRY-PRESS-SHOPS lands, one ram is down on a white-hot bed or one bed is red with its lamp blinking |
| 4 | `foundry-top-wall-r12` and `foundry-top-wall` | The far end: round 12's ladle-crane view against round 1's gantries, different skies over the same wall. No still renders round 5 or 21, so the pour and the night shift are judged by the lead's batch play of round 5 |

## 7. Tradeoffs, settled with numbers

| Tradeoff | Settled at |
|---|---|
| Detail versus frame time (Intel graphics) | **Zero new draw calls, zero new programs.** Pools are bake texels (the bake runs offline and ships as a file; the runtime cost is one existing texture lookup). Pendants, cables, door floods, tape and temper fans are rows in the existing instanced level, lamp and paint batches: about 91 pendants plus 18 floods, about 200 more block rows (the cables) and 172 fewer (the freight dashes become paint), and about 300 more paint rows, all instanced: net about +2,200 triangles against the 320,000 hall budget. The 20 shop rams are rows in the existing `Foundry press rams` instanced mesh (6 → 26 rows). No per-frame scene walk: rams write a matrix only on a phase change. The bake grid, 1,040 x 800 at 5 WU, does not change |
| Sim cost | 20 ram toys scan dynamic bodies only during their 1 s stroke: about 2.5 strokes live at once, each a distance test per body. No new body gather |
| Spectacle versus reading the fight | The deck stays below every hull. Pools reach at most `0.95` strength; ships sit on the blue fill or in pools under their own rim. Machines move only on the telegraphed clock above. Warnings run 1.5 s, and a stroke never comes without a tell |
| Density versus room to fly and throw | No new solid on the floor. 20 presses that already stand become live; the open `.` cells stay empty and dark. The 8 gantry presses stay cold |
| Teaching versus discovering | The start press teaches the stroke in round 1 with its caption, "Press about to drop." The shops repeat the same sound with no caption, and the pilot works them out alone |
| Novelty now versus later | The pour view is saved for boss rounds, and the night shift for rounds 21 to 29, so round 25's pilot sees a sky the first 20 rounds never showed |

## 8. The jobs (group `foundry-working-hall`)

| Id | Board | What it builds |
|---|---|---|
| FX-FOUNDRY-WORK-LIGHT | art | the bay lamp table, the door pools, the start-court move, the blue fill, the rebake |
| FX-FOUNDRY-FLOOR-PAINT | art | tape and corner brackets for every road-paint mark; the temper fans |
| FX-FOUNDRY-PENDANTS | art | the pendant lamps and door floods that are each pool's source |
| FX-FOUNDRY-PRESS-SHOP-MOTION | art | names the 20 shop presses; draws, paints and lights them as live machines; the `foundry-press-shop` still. Lands before the sim row, so a live press is never invisible |
| FX-FOUNDRY-PRESS-SHOP-VOICE | ember | shop cues carry a flag so the shops are heard but never captioned; pins PRESSED for shop kills. Lands before the sim row |
| SIM-FOUNDRY-PRESS-SHOPS | engine | the 20 shop presses as live rams on the hall clock, 2 s apart; Kiln's line on the first shop bite |
| CONTENT-FOUNDRY-SHIFT-VIEWS | ember | the `pour` and `night-shift` views and the round rule |

Kiln, the first time in a run that a shop press bites a hull the pilot sent in: "Shop floor's open. Mind the hands." (seven words, dry; it states a fact and gives no order).

## Changes to existing rows (the lead applies these)

- **FX-ROOM-SOUND-IDENTITY**: add to `design`: "Foundry: the bed carries no beat. The hall's clock is the Escapement's 3 s click-click-CLACK and the press shops' stamps 2 s apart (the existing `audio:foundryPress` cue, 600 WU hearing). Duck the plant hum 3 dB under a press stroke within 300 WU." Add `dependsOn: ['SIM-FOUNDRY-PRESS-SHOPS']`.
- **FX-R-REFVID-06-FOUNDRY-LANDSCAPE**: add `dependsOn: ['FX-FOUNDRY-FLOOR-PAINT', 'FX-FOUNDRY-PENDANTS', 'FX-FOUNDRY-PRESS-SHOP-MOTION']`, since all of them write foundryLevelArchitecture.js and foundryStencils.js. Add to `design`: "The freight-strip edges are tape (FX-FOUNDRY-FLOOR-PAINT), never dashes. The slot recipe sits between the rails, inside the tape. Numbered-bay floor stencils sit clear of the corner brackets."
- **FX-ARENA-REACTS**: add `dependsOn: ['FX-FOUNDRY-PENDANTS', 'FX-FOUNDRY-PRESS-SHOP-MOTION']` (it writes foundrySet.js). In `design` item 4, replace "every lamp in the hall on for two seconds" with "every pendant and door flood lens (the `Foundry machinery` lamp rows) at full white `0xfff2d8` for two seconds, then back to their sodium tint over 1.5 s". The upper gallery lamps sit on the south and side wall caps, never on the far wall's cap in front of the skyline (test/foundry-render-set.test.mjs:371).
- **CONTENT-KILN-LINE-BANK**: add `dependsOn: ['SIM-FOUNDRY-PRESS-SHOPS']` (both write src/data/barks.js). Add to `design`: "Move `KILN_SHOP_PRESS_LINE` ('Shop floor's open. Mind the hands.') into the bank as the first line of the event `foundry:shopPress:first`, beside the crane's 'Mind the load, darling.'"
- **SIM-SPILL-CRATE** and **SIM-WALL-BANK**: no change. SIM-FOUNDRY-PRESS-SHOPS depends on SIM-SPILL-CRATE, because both add toys in planFoundryToys and both move replays. SIM-WALL-BANK also writes src/systems/survivalArena.js; the picker's file reservation runs it apart.
- **fh2 reference rows**: nothing to absorb. `fh2-x-foundry-works`, `fh2-x-art-foundry`, `fh2-look-world-foundry-gate-light-shafts`, `fh2-feel-environment-foundry-bridge-crane` and `fh2-gap-round-backdrops` have landed; this brief's rows extend them, so leave them as they are. `fh2-refvid-04-foundry-opening` stays superseded by PLAY-SWARM, and `fh2-refvid-06-foundry-landscape` by PLAY-SCENE.

## Disagreements (building on the call anyway)

- The packet says all seven fh2 references are unbuilt. Five have landed (fh2-status); this brief builds on them.
- The packet asks for conveyors to move. The bay conveyors are solid low walls at flight height, so a moving belt the pilot cannot touch adds look and no play. The crane and the press shops carry the motion instead, and the conveyors stay still until a job makes their belts carry bodies.
