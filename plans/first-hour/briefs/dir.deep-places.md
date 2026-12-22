# Five deep places: what height makes possible

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. **The shared rules in section 1 stand. The five places do not.** The Choir is now [one cave at Ceres](../../../design/overhaul/world/blocks/ceres.md), and it comes first. The Ledger Core is [the freight lifts at Helios](../../../design/overhaul/world/blocks/helios.md), the Cold Floor is [the glass floor at Vesta](../../../design/overhaul/world/blocks/vesta.md), the Upside Market is [the town under the ice](../../../design/overhaul/world/blocks/nereid.md), and the Blue Throat is [the holes in Cryo](../../../design/overhaul/world/blocks/cryo.md) and [the crack at Haumea](../../../design/overhaul/world/blocks/haumea.md). Climbing means pointing the nose up ([shared rules](../../../design/overhaul/world/blocks/ground.md)).

**Player gets:** five places that can only be reached by flying up or down from the lane. Each one teaches one thing height makes possible, and none of it can be done on the flat:

| # | Place | Sector | Hours | What height makes possible | Verb | Reward (9A.4) |
|---|---|---|---|---|---|---|
| 1 | The Ledger Core | Helios | 3-5 | a thing above that can be made to fall | guns or the Rope on a shackle | a part: Sensor Scrambler S |
| 2 | The Cold Floor | Vesta | 6-9 | a drop | ride the slag fall | a look: the Slag Glass coat |
| 3 | The Choir | Ceres | 9-12 | a swing up and over a wall | the Rope, swung | a place: the Bell rings again |
| 4 | The Upside Market | Kepler Scar | 16-20 | a ceiling to pin things to | the Rope against inverted weight | a person: Cass Imre rigs for you |
| 5 | The Blue Throat | Haumea Rift | 22-28 | a current that lifts | clear the vent, ride the updraft | a part: Sensor Array L |

Each place is a first sight. None of them repeats the Mill (minute 58, threading moving halves) or the Morrowglass hatch (minute 105, opening a lid). The hour band is where the ordinary route brings the pilot, not a lock. A pilot who goes looking earlier gets to see the place early.

**Files:** this brief touches no source. Its twenty jobs (group `deep-places`) name their own files, cut in the order the lower deck used: a shared kit, then shell, job and look for each place, oldest hour first.

**What to check in play:** one save per place, parked at the place. Fly down, solve it with only that place's verb, and take the reward. Read the place once in the overhead view and once in the chase view. The overhead view finds the place. The chase view works it. The game never switches view.

## 1. Shared rules

- **Depth is a box.** A place is a `state.depthBoxes` row. Its footprint touches the lane (`ceilingY` 10, so lane bodies can enter it), and everything below the lane lives inside it (SIM-HEIGHT-STATE, landed). Boxes are made by the site and never saved. Each site pushes and removes its own id, which is the convention the relic-site rows already use. The deep-places plant is one more writer by id.
- **A wall has a height.** Today every obb proxy is a tall prism centred on the lane, so no roof, ledge or crust can exist. SIM-DEPTH-BANDS gives an obb an absolute band `y0..y1`. Ships on the lane fly over a band whose top is below them, and a shot on the lane passes over it.
- **Bounded places have weight (R26).** A box may carry `pullY` (wu/s²). It acts on loose bodies only (`FLOOR_LAW_LOOSE_TYPES`). Ships hover. A box may also carry **columns**: round vertical currents with their own loose pull and an optional `craftPullY` that does move ships. The ship-moving column is the only thing in the game that does, and it exists for the drop and the lift.
- **Held bodies.** `data.depthHeld: true` exempts a body from pull. It is how a counterweight hangs, how a delivered bell stays hung, and how the Lantern stays at the Throat's mouth.
- **The table is the truth.** Shell geometry lives in one table (`src/data/deepPlaces.js`). Physics builds colliders from it, and the render and audio sides read it directly, never the sim-only boxes or physics bodies.
- **Puzzle state lives in `state.story.flags`.** Bodies are spawned on approach and removed on leaving. A reload rebuilds the place from its flags, so no migration is ever needed.
- **Signposts.** At 1,500 wu, one radio line names the place, once per save. The Helios one can fire on a recorded Adventure route, so its row is marked as moving replays. There is no chart icon and no rumour row. The place is lit from below, so it shows as a glow in the dark under the lane.
- **Body budget:** at most 40 per place. The most is the Upside Market with 15.

**The tradeoff named once:** columns that move ships break "ships hover". I keep it to two places (Vesta down, Haumea up), each a visible current with its own colour and sound. Without it, "a drop" is just the descend key held for nine seconds.

## 2. The Ledger Core (Helios, hours 3-5): a thing above that can be made to fall

**The place.** The Directorate Tower lies sunk under the lane, its roof at -30 sinking to -260 at the root (FX-DIRECTORATE-TOWER). Its lift core still stands vertical at the root: a square shaft 120 wu across, falling 470 wu past forty floors of lit desks to the Drawer, a stowage vault the Directorate seals. The Post Lift's 6-tonne counterweight still hangs at the top of the core on one shackle. The only thing heavy enough to break the Drawer lid is that counterweight, and it is forty floors up.

**Where:** Helios sector-local (-1705, 2410), on the tower rail line 80 wu past the root at (-1650, 2350). That is 1,066 wu from the Ceres gate and more than 3,000 wu from every recorded route.

**Cutaway (y in wu, lane = 0)**

| y | What is there |
|---|---|
| +10 | box ceiling |
| -30 to -34 | the cap: banded slabs around a 70×70 Post Slot, lit white |
| -50 | the shackle (radius 5, hull 30), on top of the head beam |
| -56 to -64 | the head beam: an 8 wu bar across the shaft, east-west |
| -92 | the counterweight (mass 6,000, radius 26), held, its top 2 wu under the beam |
| -30 to -470 | forty floors of lit desks behind glass, one every 11 wu (look only) |
| -436 to -444 | the Drawer lid, 116×116, stencilled `DRAWER 44 · DO NOT WEIGH` |
| -470 | box floor (body centres). The vault floor is drawn at -496 |

**Way in.** Over the Post Slot, hold descend. At 32 wu/s, the descent past the counterweight is about 2 s. The gaps either side of it are about 34 wu.

**Bodies (7):** 4 shell entities (walls, cap, head, lid), the counterweight, the shackle, and the Drawer crate (after the lid breaks). One visual-only marker carries the chain while the counterweight hangs.

**Puzzle.** Break the shackle and the counterweight falls. It falls under tower weight (`pullY` -150), dropping 318 wu to the lid at about 310 wu/s, and the lid breaks. There are two answers, both verbs the pilot owns:
- shoot the shackle from anywhere in the shaft (hull 30; shots in depth come from SIM-HEIGHT-COMBAT);
- Rope it and pull it more than 30 wu from its post.

Pushing the counterweight down at 32 wu/s cannot do it, because it is held until the shackle goes. The lid breaks when the released counterweight's centre reaches y ≤ -400. It can only get there by falling.

**Reward.** Under the lid is one crate stencilled `REF 44-C`. Touch it to get `mod_sensor_scrambler_s` (a Directorate confiscation, the outlaw's first proper tool). This is a part, through `ships:grantModule`.

**Lines**

| When | Sender | Text |
|---|---|---|
| 1,500 wu | HELIOS PATROL DESK | Tower lift's dead. The shaft's open at the root. |
| counterweight falls | HELIOS PATROL DESK | Something fell forty floors. Filed under gravity. |
| lid breaks | CLERK | Drawer forty-four. Contents weighed by nobody. |
| part taken | KAEL | Directorate scrambler. They confiscate the good ones. |

**Overhead against chase.** Overhead, the shaft is a lit square with floors receding into it, which finds the slot. In the chase view the counterweight hangs above you, and you aim up at the shackle from the floors below. The chase view is the smart choice once inside.

**Look.** Civic white `#F4F1EA` plate, cyan `#7FD6FF` desk glass, warm amber `#FFB45A` desk lamps, one in seven dark. Light key: cold white from the slot above, warm from the floors. Silhouette: a square well of horizontal bands. Hull marks are stencil floor numerals 01-40 on the north wall, and arrows. No rings.

**Sound.** Office hum (a 120 Hz mains bed with fluorescent buzz), a stamp thump as each floor passes, and paper rustle on impact.

## 3. The Cold Floor (Vesta, hours 6-9): a drop

**The place.** The Forge pours its slag off the edge of the world, and under the Pour the slag cools into a crust. Below the crust lies the Cold Floor: a glass floor of everything the Forge has ever poured, frozen mid-fall. A shutter in the crust opens only while the Pour runs.

**Where:** under the lip of the Pour, at the sector-local position FX-SECTOR-WONDER gives it (POUR). If that commit names none, use (1900, -500) and say so in the receipt. That fallback is 566 wu from the Reject Run and clear of Morrowglass at (1660, -1600).

**Cutaway**

| y | What is there |
|---|---|
| +10 | box ceiling |
| -30 to -380 | four walls, slag-red rock |
| 0 to -260 | **the slag fall**: a column r 30 at the centre, loose pull -400, craft pull -110 |
| -256 to -264 | the crust, open at two holes: the shutter slot (60×60 at the centre) and the flue (40×40 at +70,+70) |
| -10 to -380 | **the flue**: a column r 20 at (+70,+70), loose pull +200, craft pull +90 |
| -380 | box floor. The glass floor is drawn at -392 |

**The drop.** The shutter is open for 6 s of every 40 s of sim time (`simTime % 40 < 6`), while the Pour runs. Descending on the key at 32 wu/s, the 260 wu takes about 8.6 s, which is too slow. Riding the slag fall with no key held is about 4.2 s, because the column's -110 beats the assist's 80 brake. Holding descend in the fall is about 1.7 s. So the only way down is to drop. Below the crust the column ends, and the assist brakes the ship to a stop before the floor.

**Way out.** The flue lifts craft at +90. With rise held, the climb takes about 2.2 s. Descending the flue against its lift barely moves, so it is one-way. The shutter jams open while any body is in its slot, so it never closes on a ship.

**Bodies (4):** 3 shell entities (walls, crust, shutter) and the Slag Glass core.

**Reward.** A core of slag glass (mass 120, radius 10) rests on the floor. Touch it to unlock the hull paint `slag_glass` (`#2FE0D0` under a `#E0461E` craze). This is a look, and it shows on the Shipworks rack (CONTENT-EARNED-PAINTS).

**Lines**

| When | Sender | Text |
|---|---|---|
| 1,500 wu | FORGE YARD | Pour's running. Something's under the crust. |
| first time below the crust | MADAME KILN | You jumped in the Pour. Good. |
| core taken | FORGE YARD | Slag glass coat. Shipworks has the tin. |

**Overhead against chase.** Overhead reads the Pour's rhythm: the shutter glows orange when it opens. The chase view reads the fall itself. Both views work here, and that is deliberate: the timing is the skill.

**Look.** Forge amber `#FFC98F` light, slag red `#E0461E` fall, cooling teal `#2FE0D0` glass floor. The light key is from below: the floor glows and the fall is a lit curtain. The silhouette is a vertical ribbon of light into a glowing bowl. Inclusions frozen in the glass: skips, girders, a ship's fin.

**Sound.** Forge bed in E phrygian, slag hiss on the fall, glass ticks as it cools, and a deep horn when the shutter opens.

## 4. The Choir (Ceres, hours 9-12): a swing up and over a wall

**The place.** South of the Cathedral, the Stair drops into the Nave, a cut-rock hall under the keystone with standard weight. A carved Screen wall splits it in two. The Sixty-Year Bell came off the keystone and lies on the wrong side of the Screen. Its cradle is in the Choir bay behind.

**Where:** Ceres sector-local (300, 3020). That is 320 wu south of the Cathedral at (300, 2700) and 870 wu from the Mill ring, so it is clear of both colliders.

**Cutaway** (x offset east from the centre)

| y | What is there |
|---|---|
| +10 | box ceiling |
| -30 to -34 | the Choir roof, over x -30..+150 (the Stair, x -150..-30, is open to the lane) |
| -170 to -340 | the Screen at x +40, 10 wu thick, full width |
| -250 | the cradle point at (+110, 0) |
| -320 | box floor (body centres). The floor is drawn at -340 |
| -320 | the Bell (mass 1,600, radius 20) on the floor at (-90, 0) |

**Puzzle.** The Bell is too heavy to lift straight over (`pullY` -150 on 1,600 mass). Dragged east, it hits the Screen. The answer is a pendulum. Rope it from the Stair, fly west to start a swing, then drive east and up so it arcs over the Screen top at -170 under the roof at -30, with 140 wu of clearance. This uses the 3D Rope cable from SIM-HEIGHT-COMBAT. The Bell is home when its centre is east of +60 and below -280. It then glides to the cradle point at 40 wu/s and hangs there, held.

**Reward.** A place. The Bell rings across Ceres at every shift change (600 s of sim time), and the Choir stays lit from then on.

**Lines**

| When | Sender | Text |
|---|---|---|
| 1,500 wu | CATHEDRAL | The bell came off the keystone. Sixty years it hung. |
| Bell hung | CATHEDRAL | It rings again. Every shift, now. |

**Overhead against chase.** Overhead shows the Screen as a line and the Bell as a dot. The swing is unreadable from there. The chase view, looking east down the Nave, shows the arc. This is the place that teaches the chase view.

**Look.** Dust gold `#F0E2C8` stone, umber `#6B5440` shadow, flare orange `#FF8A3A` lamps along the Screen top. Light key: shafts of lane light down the Stair, and the Choir dark until the Bell hangs, then lit gold. Silhouette: a long hall with a carved wall and a bell. Stencil numerals on the cut faces (the Mill's quarry marks), never runes.

**Sound.** Grit bed in F# aeolian. The Bell is struck by every hit (a low B with a long tail), and a stone grind sounds when it scrapes the Screen.

## 5. The Upside Market (Kepler Scar, hours 16-20): a ceiling to pin things to

**The place.** When the station rolled, its market hall tore off and kept falling, the wrong way up. Inside, weight runs upward (`pullY` +150): every loose thing in the hall lies on the old floor, which is now the ceiling. RECEIPT/PR-8's till is up there with the rest. The place is upside down. The ship flies normally; there is no inverted flight.

**Where:** Kepler sector-local (-120, 1100). That is 552 wu from the bazaar and clear of Cass Imre's skiff at (-620, 900) and her drifting crane jib at (-900, 1300).

**Cutaway** (x offset east from the centre)

| y | What is there |
|---|---|
| +10 | box ceiling. The well x -130..-70 is open to the lane |
| -30 to -40 | the old floor, now the ceiling, over x -70..+130, with the hoist hole at x +70..+130, z -30..+30 (60 wu for a 36 wu till) |
| -40 to -70 | two ceiling beams across the hall at x +20 and x +60 |
| -58 | the Till (mass 2,400, radius 18) pinned to the ceiling at (-30, 0) |
| -110 to -200 | the torn berth: a gap in the wall at x -70 between the well and the hall |
| -250 | box floor (the old roof) |

**Puzzle.** The Till has to go up the hoist. Pinned to the ceiling, it drags along it, and each beam stops it. The pilot Ropes it and pulls it down under the beam against the inverted weight (its centre below -88). Once it is past, it falls back up onto the ceiling. Past both beams and under the hoist hole, it falls up through the hoist to the lane. Twelve market crates (mass 40) are pinned up there too. Knock one loose and it falls up. The pilot learns the ceiling holds what you let go.

**Tradeoff.** The lesson is the ceiling holding things, not the Pin power. Pin already has its relic site (Gate 3), and a second Pin puzzle here would repeat it.

**Reward.** A person. Cass Imre rigs for you, and from then on she hails once per visit to Kepler with one tip. Her first tip is the Blue Throat. The job also pays 900 cr from RECEIPT's till.

**Lines**

| When | Sender | Text |
|---|---|---|
| 1,500 wu | CASS IMRE | Market hall fell off when she rolled. Till's on the ceiling. |
| Till up the hoist | RECEIPT / PR-8 | Till returned. Receipt 0001 reissued. |
| Till up the hoist | CASS IMRE | Hung right way up. I rig for you now. |
| later visits | CASS IMRE | Haumea's got a throat. Lantern's stuck at the bottom. |

**Overhead against chase.** Overhead, the ceiling hides the hall. You see the old floor and the hoist hole. Only the chase view under the ceiling shows the Till and the beams. The well is found from overhead, and the work is done in the chase view.

**Look.** Pale acid green `#C8FFB0` stall lights hang upward, rust `#8A3B1E` plate, magenta `#FF4FB8` berth paint. The light key is from below: lamps on the old roof shine up at the ceiling's junk. The silhouette is a hall full of stalls hung upside down. Spray-smiley tags upside down on the old floor (they were painted right way up). Stencil arrows point "UP" at the floor.

**Sound.** Geiger crackle bed, receipt-printer chatter from the Till, and a soft clunk as crates settle onto the ceiling.

## 6. The Blue Throat (Haumea Rift, hours 22-28): a current that lifts

**The place.** The ice fissure goes down 600 wu. At the bottom, a vent still breathes warm gas, but three blocks of fallen ice choke it, and the Survey Lantern that fell in sits on the vent. Clear the ice and the current lifts the Lantern, 3,000 mass, which nothing else in the game can lift, all the way up the throat.

**Where:** Haumea sector-local (0, 180), the fissure (`poi_haumea_fissure`). HOLDFAST's post at (-140, 300) and its clamps sit outside the 160×160 footprint.

**Cutaway**

| y | What is there |
|---|---|
| +10 | box ceiling. The mouth is open to the lane |
| -30 to -610 | four ice walls |
| -610 to +10 | **the vent current**: a column r 40 at the centre, loose pull +260, craft pull +60, off while choked |
| -590 | box floor (body centres). The vent grate is drawn at -606 |
| -590 | the Lantern (mass 3,000, radius 24) on the vent, and three vent ice blocks (mass 400, radius 16) ringed at 42 wu, just clear of the Lantern |

**Puzzle.** Descend (`pullY` -150 in the throat), Rope each ice block, and drag it out of the vent's 52 wu ring. When none is left within 52 wu, the current runs. The Lantern rises 600 wu in about 2 s and rides at the mouth, where it is held, so it does not sink back when towed out of the current. The pilot can ride the same current up at +60 with rise held. Rope the Lantern out of the current and tow it to the Rift Observatory (station_haumea_rift, 1,050 wu). It is delivered within 160 wu of the station.

**Reward.** A part: `mod_sensor_array_l`, the Lantern's survey array, fitted without the long-range survey tech.

**Lines**

| When | Sender | Text |
|---|---|---|
| 1,500 wu | RIFT OBSERVATORY | Our lantern went down the throat. Vent's choked. |
| current runs | HOLDFAST / AN-1 | VENT CLEAR. HOLDING. |
| Lantern delivered | RIFT OBSERVATORY | Lantern's home. The array's yours. |

**Overhead against chase.** Overhead, the throat is a blue well with a dot at the bottom. That is enough to find the ice. The chase view, looking down, shows the current rising past you. The ride up is the chase view's moment.

**Look.** Ice blue `#9FE6FF` walls lit from within, deep cobalt `#1B3A8C` shadow, and a warm vent `#FFB86B` at the bottom, with shimmer rising when the current runs. The light key comes from the bottom up: the throat gets brighter as you go down. The silhouette is a long vertical ice crack with a glow at its root. HOLDFAST's stencil clamp numerals on the lip.

**Sound.** Wind moan in the throat (low, rising when the current runs), ice creak, and a gas roar from the vent.

## 7. Variety check (director call C2)

| Place | Palette | Light key | Air | Silhouette |
|---|---|---|---|---|
| Ledger Core | civic white, cyan, amber | from above | office hum, stamps | square well of bands |
| Cold Floor | amber, slag red, teal | from below, a curtain | forge bed, hiss | ribbon into a bowl |
| Choir | dust gold, umber, orange | shafts down a stair | grit bed, bell | long hall, carved wall |
| Upside Market | acid green, rust, magenta | lamps shining up | Geiger, printer | stalls hung upside down |
| Blue Throat | ice blue, cobalt, warm vent | from the bottom up | wind moan, roar | vertical crack |

## 8. Jobs (group `deep-places`)

| Priority | Id | Board | What |
|---|---|---|---|
| 51 | SIM-DEPTH-BANDS | engine | obb bands: walls with a height, LOS over them |
| 51 | SIM-DEPTH-PULL | engine | box weight and columns, the ship-moving current |
| 52 | CONTENT-DEEP-PLACES-OWNER | engine | the deep-places table and plant, and the Ledger Core shell |
| 52 | FX-DEEP-PLACE-SHELLS | art | every shell slab drawn lit in its place's palette |
| 53 | FX-DEEP-PLACE-AIR | sound | each place's air, and the Choir bell |
| 53 | CONTENT-EARNED-PAINTS | ui | earned coats on the Shipworks rack (fixes Mirror Rock too) |
| 54 | CONTENT-LEDGER-CORE-JOB | design | shackle, counterweight, lid, Drawer |
| 55 | FX-LEDGER-CORE-LOOK | art | forty floors of desks |
| 56-58 | CONTENT-COLD-FLOOR-SHELL, -JOB; FX-COLD-FLOOR-LOOK | engine, design, art | |
| 59-61 | CONTENT-CHOIR-SHELL, -JOB; FX-CHOIR-LOOK | engine, design, art | |
| 62-64 | CONTENT-UPSIDE-MARKET-SHELL, -JOB; FX-UPSIDE-MARKET-LOOK | engine, design, art | |
| 65-67 | CONTENT-BLUE-THROAT-SHELL, -JOB; FX-BLUE-THROAT-LOOK | engine, design, art | |

## 9. Changes to existing rows

- **FX-BELOW-THE-LANE:** its anchor `src/audio/audioSystem.js _updatePlaceContext (~:10515)` is stale. The body now lives in `src/audio/musicHandoffUpdates.js:89 updatePlaceContext`, and `audioSystem.js:7060` only forwards to it. Its builder should put the below-lane check there, before the early return at :91. FX-DEEP-PLACE-AIR builds on that.
- **FX-SECTOR-WONDER:** name the Pour lip's sector-local position in the commit message (`POUR (x, z)`). CONTENT-CORE-VIEW-PAIR and CONTENT-COLD-FLOOR-SHELL both read it.
- **SIM-HEIGHT-COMBAT:** unchanged. SIM-DEPTH-BANDS depends on it because both edit `src/combat/lineOfSight.js`.
- **CONTENT-UNDERDECK-SHELL:** unchanged. Once SIM-DEPTH-BANDS lands, a later deck pass may give the Morrowglass deck a real roof. That is not required.
- **The relic-site rows (CONTENT-RELIC-SITE-*):** unchanged. They keep pushing their own boxes. With no `pullY`, their sites keep no weight.

## 10. Disagreements (one line each; built on the call anyway)

- Cathedral seed, "the relic above the keystone": there is no ninth relic (dir.relic-sites placed all eight), so the Choir's prize is the Bell ringing again.
- Tower seed, "forty floors up": the tower lies sunk under the lane (FX-DIRECTORATE-TOWER), so the forty floors are counted down the root's lift core, with the counterweight at the top.
- One owner for `state.depthBoxes`: six open relic rows already push their own boxes by id. I keep that convention rather than re-route them.
- The relic pits stay small sites. Their rows are already cut, and making them deep places would repeat Dione and Orcus.
- The 9A.4 "look" reward had no seam (the paint rack ignores `unlockedPaints`, so Mirror Rock's coat has never been visible). CONTENT-EARNED-PAINTS adds the seam instead of skipping the look.
