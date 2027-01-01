# DIRECT-LIVING-WORLD: the world does things when you are not looking

**What the player gets.** Helios, Ceres and Vesta keep their own clock. Twice a game day each sector
does something big without asking: a candle barge crosses Helios at walking pace and every hull
holds still; Concord drags a customs line across the corridor; the Ceres Mill goes unwatched for two
minutes at the long change; rock rain crosses the Throughline; an ingot train crawls to the Helios
gate with Reach on its tail. Each one is announced on the radio, sits on the chart while it happens,
moves a price in a shop afterwards, and is made of bodies the Rope can grab. Join it, rob it, ride it
or fly past. The world remembers the pilot who robbed a coffin.

The bar is Red Dead Redemption 2's world events and Elite Dangerous's system states: things happen on
a schedule the player can learn, and the result shows up in the trade screen.

**Files touched.**
- `src/data/worldEvents.js` (new): the schedule, the radio lines, the chart words and the shop rows for all ten events
- `src/data/worldCalendar.js`: one new export, `stationFirstWatchOffsetS`
- `src/systems/plants/worldEventsPlant.js` (new) and `src/systems/worldEvents/kit.js` (new): the runner
- `src/systems/worldEvents/<event>.js` (new, one per event): the bodies and the outcomes
- `scripts/lib/plantOrder.mjs` and the generated `src/runtime/flightPlants.js`
- `src/ui/chart/chartLayers.js` and `src/ui/chart/chartLegend.js`: the `world-events` layer
- `src/economy/marketModel.js`: the scheduled shop rows
- `src/render/beaconLampLife.js`, `src/render/vfx.js`: event lamps; `src/render/visualFactory.js`: five payload looks
- `src/data/audioRecipes.js`, `src/data/audioCueRecipes.js`, `src/audio/recipeCaptions.js`: three bells

**The check in play.**
1. Start Adventure, play past the opening, and stay in Helios until sim time 1,320 s (day 2, 120 s). The
   radio says "Candle barge out of Coalition for the Array. All lanes hold still till it's by."
2. Open the chart: a clock mark reads "Candle barge · give way" and moves toward the Memorial Array.
3. Fly to it. The haulers near it have stopped. Rope a grave-goods casket off its stern and pull: the
   tender says "You took from a coffin. Helios will know your hull." Your Wanted rises.
4. Dock at Helios: textiles are dearer for four minutes. Next crossing, the tender remembers you.

---

## 1 · The calls

| Call | Why | Tradeoff |
|---|---|---|
| **One schedule, pure.** Every event is a row in `src/data/worldEvents.js`. An occurrence is a function of sim time alone: day `d = floor(t / 600)`, live from `d·600 + offsetS` for `liveS`. Nothing is saved. | Arriving mid-event is exact (bodies are placed by elapsed time), the chart and the shop can read the same schedule without the sim running, and a save needs no migration. | A pilot cannot delay or cancel an event; only its outcome. Absent pilots get the default outcome. |
| **One flight plant runs them all** (`worldEventsPlant`, sectors Helios, Ceres, Vesta, Io Reach), one stager file per event. | One registry row, one retire path, one body cap; ten small files a builder can read whole. | Event rows share the plant's stager table, so they land one at a time. |
| **Every event body is real physics.** Ships are `makeShipEntitySpec(hull, { team: 0, factionId, ai: null })` hulls; loads are `payload`, plates are `wreck`, rain is dynamic `asteroid`. All are steered only through `queuePhysicsImpulse` toward a target velocity, never by writing `pos` or `vel`. A body the pilot has roped is never steered. | The Rope, throws and rams work on every event body exactly as everywhere else. | Steering at the plant's 6 Hz is soft; a procession sways a little. That reads as weight. |
| **Never more than 24 event bodies alive** (`WORLD_EVENT_BODY_CAP`), and one event live per sector at a time. | Frame cost stays inside the ambient budget (8 traffic + 9 pocket cast). | Rock rain comes in volleys of 5, not one sheet of 40. |
| **Calm first.** No event starts before day 2 (sim 1,200 s). The Spine Grab waits for day 5. | R16, and Helios's first optional fight stays CONTENT-HELIOS-WANTS's skiff toll. Every replay ends before 1,200 s, so no golden moves. | A short first session sees at most one event. |
| **Shop changes stack, never replace.** The world's default result is a scheduled row; what the pilot does adds a dynamic row through `mission:forceEvent`. | No new saved field; stacked multipliers already work (a glut times a loss is near even). | A pilot who fully reverses an event leaves prices near normal, not inverted. |
| **Lit lamps on event bodies** (warm white, Concord blue, Meridian amber, Drift rust, Reach red, Choir magenta, Frontier cyan). | The real Helios frames (`.devshots/play-route/dir-2door-6d0a22e80e/` 05, 06) are near black; an unlit barge is invisible at 600 wu. | One small additive bead per body, capped at 24 beads. |
| **Bells, not music.** Helios a toll, Ceres a shift hooter, Vesta a forge bell, on the announce line. | The pilot learns the clock by ear. | Three more recipes to caption. |

**World events against the chains.** `src/data/sectorCausalChains.js` stays the cast's choreography
(a claim day, a feedstock day): scripted moves of the existing traffic, no new bodies, no shop rows.
World events are the calendar's set pieces: their own bodies, a chart mark and a price change. A chain
never spawns bodies; an event never moves cast hulls except to make them give way.

## 2 · Traffic: who is out there, and how you tell them apart

Ambient traffic keeps its owner (`traffic.js`, the pocket casts in `src/data/sectorActivityPockets.js`).
This table states what each faction is doing and the tell that separates it. Hull, speed and pairing are
the ambient traffic's today; the lamps are built here and ride event hulls only (FX-WORLD-EVENT-LAMPS).
Giving ambient traffic the same lamps is a later row for the traffic owner, not this cut.

| Sector | Faction | Doing | The tell |
|---|---|---|---|
| Helios | Concord (#3A78FF) | customs cutters on the Customs Corridor, patrol pairs, the candle barge and its tenders | Kestrels in pairs at 44, never alone, never docking; blue double-flash lamp |
| Helios | Meridian (#F2B233) | contract haulers on the freight spine, Helios to Coalition | Mules at 26, the slowest steady traffic; amber slow lamp; always docking |
| Helios | Drift (#C9772E) | the starter-seam miner taking ore to Helios | Stop-start: parks at rocks, then runs; rust steady lamp |
| Helios | Crimson Reach (#D8334A) | probes off the Ceres gate; the Spine Grab | Hornets at 50+, never dock, unlit until they strike, then red hazard flash |
| Helios | Free Frontier (#4ECBE0) | the salvor, the fence's runners | Drifters around wrecks; the smuggler runs with no lamp at all |
| Ceres | Drift | refinery haulers, seam miners, the Mill watch, refinery hands | Ore barges at 22; two watch wasps circling the Mill clockwise at 330 wu from day 2 (event-built); rust |
| Ceres | Meridian | the contract barge buying refined metal | Waits outside the refinery mouth, amber, does not move |
| Ceres | Reach | the Ambush Run raiders (existing pocket) | Dash the ambush zone, never stop |
| Ceres | Free Frontier | the Cathedral salvor | Works the grave shards, cyan |
| Vesta | Drift | forge haulers, the ingot train, the relay tender, the slag runner | The train: tug and five sleds at 22, the slowest thing in Vesta; rust slow lamp |
| Vesta | Ascendant Choir (#E85FD0) | pilgrims in threes who ride the blow-down | Pelicans in threes at 30, holding a ring at the Forge; magenta slow lamp |
| Vesta | Free Frontier | drift cutters, salvors racing the scrap bell | Pelicans dragging plate, cyan |
| Vesta | Reach | the prowler (existing), raiders on the train's tail | Hornets, red, only near the train |

## 3 · The schedule (`src/data/worldEvents.js`)

A day is 600 s (`CAL_DAY_S`). An event occurs on day `d` when `d >= firstDay` and
`(d - firstDay) % everyDays === 0`. Live window `[d·600 + offsetS, + liveS)`. The announce line plays
`announceS` before live (0 = at live start). The chart shows `soon` for 120 s before live, `live` during,
`after` for `afterS`. Positions are sector-local. Live windows inside one sector never overlap. Paths are polylines: the barge bends round Helios Station and the starter field, the train round the slag field (f_vesta_1). A daily event's shop row lasts 240 s, so the price comes and goes inside the day; scheduled world rows carry no aftermath regime.

| id | sector | firstDay / everyDays | offsetS | liveS | announceS | afterS | anchor / path (local) | speed | view |
|---|---|---|---|---|---|---|---|---|---|
| `helios_candle_barge` | sector_helios_prime | 2 / 4 | 120 | 215 | 20 | 300 | (-820, 1000) to (1700, -100) to (1560, -740) | 16 | behind |
| `helios_customs_comb` | sector_helios_prime | 2 / 2 | 360 | 150 | 15 | 300 | line centre (-2000, 1700) to (2000, 1700) | 30 | overhead |
| `helios_spine_grab` | sector_helios_prime | 5 / 2 | 360 | 150 | 0 | 300 | (180, 330) | – | behind |
| `ceres_long_change` | sector_ceres_belt | 2 / 1 | first watch of station_ceres − 45 (= 251) | 120 | 15 | 300 | the Mill (300, 2150) | – | overhead |
| `ceres_rock_rain` | sector_ceres_belt | 2 / 2 | 420 | 120 | 20 | 300 | (3100, -1900) to (3100, 600) | 50 | overhead |
| `ceres_walkout` | sector_ceres_belt | 3 / 2 | 30 | 180 | 20 | 300 | station_ceres (-1100, 620) | – | overhead |
| `vesta_ingot_train` | sector_vesta_forge | 2 / 2 | 120 | 220 | 20 | 300 | (-480, 500) to (100, -200) to (0, -3300) | 22 | behind |
| `vesta_blow_down` | sector_vesta_forge | 2 / 2 | 370 | 60 | 0 | 300 | station_forge (-480, 720) | – | overhead |
| `vesta_scrap_bell` | sector_vesta_forge | 3 / 2 | 400 | 160 | 20 | 300 | dead freighter (860, -1240) | – | overhead |
| `io_the_wake` | sector_io_reach | 2 / 2 | 180 | 90 | 30 | 300 | (-1300, -700) to (1700, 700) | 40 | overhead |

Ceres's first watch: `stationFirstWatchOffsetS('station_ceres')` is 296, so the long change runs 251 to
371, exactly `rushHourAt('station_ceres')`'s inbound-and-outbound window. Helios events start on the
Directorate Tower's 120 s shift bell. Helios station rush windows (67-187, 267-387, 467-587) cross the
barge on purpose: the jam is the funeral.

### Radio, chart and shop for each event

Sender is the name on the comms card. Chart words are `soon / live / after` (no `soon` mark for the
Spine Grab: it is a surprise). The shop row is the default the world applies at the end of the live
window, whether or not the pilot was there.

| id | sender | announce line | after line | chart soon / live / after | default shop row |
|---|---|---|---|---|---|
| helios_candle_barge | Helios traffic | Candle barge out of Coalition for the Array. All lanes hold still till it's by. | Barge is at the Array. Lanes are open. | Candle barge · leaving Coalition / Candle barge · give way / Memorial Array · candles lit | shortage, station_helios, cmdty_textiles, 240 s (black cloth sells out) |
| helios_customs_comb | Concord customs | Customs line forming off the Ceres gate. Hold your course, open your hold. | Corridor's swept. Carry on. | Customs line · forming / Customs line · sweeping / Customs Corridor · swept | blockade, station_coalition, cmdty_refined_metals, 480 s |
| helios_spine_grab | Meridian hauler | Reach on the spine. They cut my pods loose. | Spine's clear. Freight's short. | – / Freight spine · Reach raid / Freight spine · freight short | convoy_lost, station_coalition, cmdty_food, 900 s |
| ceres_long_change | Ceres refinery | Long change. Watch off the Mill, fresh watch at the turn. | Fresh watch on the Mill. | The Mill · watch changing / The Mill · unwatched / The Mill · watched | boom, station_ceres, cmdty_ore_iron, 240 s (the night shift's ore lands) |
| ceres_rock_rain | Ceres traffic | Rock rain over the Throughline. Loose stone, north to south. | Rain's past. Throughline's open. | Throughline · rock rain coming / Throughline · rock rain / Throughline · stone loose | convoy_lost, station_beltout, cmdty_food, 600 s |
| ceres_walkout | Ceres refinery | Refinery hands are walking. Cranes stop at the bell. | Hands are back. Cranes are turning. | Ceres refinery · walkout called / Ceres refinery · picket / Ceres refinery · short of metal | shortage, station_ceres, cmdty_refined_metals, 900 s |
| vesta_ingot_train | Forge yard | Ingot train for Helios. Five sleds on the line. Give it room. | Train's through to Helios. | Ingot train · forming / Ingot train · to Helios gate / Ingot train · through | boom, station_coalition, cmdty_refined_metals, 240 s (Helios gets cheap metal from Vesta) |
| vesta_blow_down | Forge yard | Blow-down at the bell. Clear the stacks or ride it. | Stacks are clear. | Forge stacks · blow-down / Forge stacks · venting / Forge stacks · clear | boom, station_forge, cmdty_munitions, 480 s |
| vesta_scrap_bell | Forge yard | Bell on the dead freighter. Plate's free to whoever tows it. | Bell's closed. Freighter's picked. | Dead freighter · scrap bell / Dead freighter · salvage rush / Dead freighter · picked | boom, station_forge, cmdty_scrap_metal, 600 s |
| io_the_wake | Io traffic | Concord capital through the lane. Stand off its stern. | Capital's out. Whatever followed it is gone. | Contested Lane · capital due / Concord capital · wake / Contested Lane · quiet | war_front, station_io_merc, cmdty_munitions, 240 s |

Every station named above lists that good (checked against `marketRowsFor`, 21 Dec).

## 3b · Building an event (read this before any event row)

All ten events fly today as stand-ins: one ship or two and a wreck, so that the clock, the radio and the
chart could be tested. Each event row replaces one stand-in with the real thing. This section holds what
is the same in all of them.

**The file.** One new file per event in `src/systems/worldEvents/`:
`export const <name>Stager = Object.freeze({ eventId, TUNING, start(kit, occ), update(kit, occ, dt), stop(kit, occ), onImpact(kit, occ, p), onEvent(kit, occ, name, p), resident(kit, row, dt) })`.
Only `start` and `update` are required. Every number goes in a frozen `TUNING` at the top, every line in
a frozen `LINES`, exactly as the row writes them.

**Putting it in.** `src/systems/plants/worldEventsPlant.js`, table `WORLD_EVENT_STAGERS`: replace the
whole entry of your event with your stager and add the import. What the stand-in did (its `onImpact`, its
`onEvent`, its `resident`) goes with it, unless the row keeps it. Then delete what nothing uses any
more above the table: the event's own const (`candleBarge`, `ingotTrain`, ...) and the helpers
`pathConvoy`, `anchorHolders`, `residentAt`, `giveWayNearLead`, each only when its last user is gone.

**The occurrence.** `occ` is `{ row, day, key, liveStartT, liveEndT, elapsedS, mem }`. `row` is the row of
`WORLD_EVENTS`. `elapsedS` is seconds since it began, and it can be large in `start`: the pilot arrived
late, so put every body where it would be by then. `mem` is yours for this occurrence and is not saved.
When the window ends or the pilot leaves the sector, every body you made that is not a resident is taken
away for you.

**Once means once, also after a load.** A load calls `start` again with an empty `mem`. So a thing that
pays, punishes or gives once per occurrence asks a flag with the day in it: `const k = 'escorted:' + occ.key;
if (!kit.flag(k)) { kit.setFlag(k, true); ... }`. `kit.flag` gives undefined until it is set, never 0: ask
`!kit.flag(k)`. A line that is only said once uses `kit.sayOnce`.

**The kit** (`src/systems/worldEvents/kit.js`) is the only way you touch the world:
- where and when: `kit.now()`, `kit.dt`, `kit.player()`, `kit.at({ x, z })` turns a place in the sector into a place in the world. Every point in `TUNING` (a gate, a station, a vent) goes through `kit.at` before you spawn at it, steer to it or measure to it. A body's `pos` is already in the world.
- make: `kit.ship(hullId, factionId, pos, { scanLabel, lamp, rot, resident })`, `kit.payload(type, { mass, radius, pos, vel, scanLabel, lamp, resident })`, `kit.wreck({ mass, radius, pos, vel, scanLabel, resident })`, `kit.rock({ radius, pos, vel })`. Each can return null: at most 24 bodies at once.
- residents: `resident: '<event id>'` makes a body that stays when the window ends and goes when the pilot leaves the sector. `kit.residentsOf(eventId)` lists them, `kit.scratch(eventId)` is an object that lives as long as they do.
- move: `kit.steer(body, vx, vz, rate)`, `kit.track(body, row)` rides the row's path on its timetable and catches up after a tow, `kit.goTo(body, pos, speed)`, `kit.hold(body, pos, maxSpeed)`, `kit.follow(body, leader, gap)`, `kit.push(body, dvx, dvz)`. All but `push` leave a body alone that the pilot has on the Rope.
- ask: `kit.roped(id)`, `kit.dist(a, b)`, `kit.near(pos, r)`, `kit.traffic()`, `kit.loose(body)`.
- traffic: `kit.giveWay(ent)` stops a hauler, `kit.release(ent)` lets it go, `kit.givenWay` is the set of those stopped, `kit.releaseAll()` frees them all.
- tell and pay: `kit.say(sender, text)`, `kit.sayOnce(tag, sender, text)`, `kit.cue(id, pos)`, `kit.emit(name, payload)`, `kit.pay(amount, reason)`, `kit.stand(factionId, delta, reason)`, `kit.heat(delta, reason)`, `kit.keepsake(id, label)`, `kit.shop(type, stationId, commodityId, durationS)`, `kit.spill(commodityId, amount, pos, vel, ownerName)`, `kit.flag(key)`, `kit.setFlag(key, value)`, `kit.bump(key, n)`.
- end: `kit.retire(id)` takes a body away, `kit.disown(id)` leaves it in the world as anybody's.

**Heat runs from 0 to 1.** One law level is 0.2, and the pilot is wanted from 0.15. A theft is 0.2, robbing a
funeral 0.4. `kit.heat(1)` would be the whole of the law at once.

**Lamps** are `{ color, pattern }`, pattern 'steady', 'slow' or 'hazard'. One lamp to a body. Warm white
0xF2E6C8, Concord blue 0x3A78FF, Meridian amber 0xF2B233, Drift rust 0xC9772E, Reach red 0xD8334A, Choir
magenta 0xE85FD0, Frontier cyan 0x4ECBE0.

**The test.** A new file, `test/world-event-<name>.test.mjs`. Copy `harness()` and its imports from the top
of `test/world-events-runner.test.mjs`: it runs the real plant on the real clock, and `at(seconds)` sets the
time and runs one step. Step forward by 1/6 s for anything that adds up time. Nothing flies there: there is
no physics, so move a body by writing its `pos`. Put one on the Rope with
`state.combat.attachments.byId.a1 = { targetId: body.id, ownerId: 1 }`. Hit one with
`bus.emit('physics:impact', { aId, bId, preSolveClosingSpeed })`. To see what the stager does to a body,
replace `inst.kit.impulse` with a function that writes down `(body, impulse)`.

**The old tests.** `test/world-events-runner.test.mjs` and `test/world-events-clock.test.mjs` know some
stand-ins and some days. Where your row changes a stand-in or a day they name, the row says which test and
what it becomes. Change the expectation, never the clock.

## 4 · The events: join, exploit, ignore

Pay goes through `economy:grantCredits`, standing through `faction:repDelta`, theft through
`heat:add`, keepsakes through `history:trinket`, memory through `state.story.flags.we_*`, the
pilot's shop changes through `mission:forceEvent`. Lines are radio voice: sentence case, no numbers,
no thanks.

### Helios · The Candle Barge (funeral)
Helios carries the day's dead to the Memorial Array. Bodies: the barge (`ship_atlas`, Concord, warm
white lamp, `CANDLE BARGE`), two lamp tenders (`ship_pelican`, 50 wu either side, 40 astern), two
grave-goods caskets (payload `world_event_casket`, mass 40, 30 and 60 wu astern). Every traffic hull
within 450 wu of the barge brakes and holds (traffic reaction lease) until the barge passes.

| Choice | What the pilot does | Result | Line (sender Candle barge) |
|---|---|---|---|
| Join | stays within 150 wu of the barge at 24 wu/s or slower for 60 s in all | Concord +8; first time the keepsake "Candle stub from the Helios barge" | You kept pace with the dead. Take a candle. |
| Exploit | ropes a casket and pulls it 120 wu off the line | it opens into 1 cmdty_art pod; heat +0.4, Concord −20; flag `we_barge_robbed` +1 | You took from a coffin. Helios will know your hull. |
| Disrespect | passes within 90 wu of the barge at 70 wu/s or faster | Concord −5; flag `we_barge_waked` +1 | Wake on a funeral. We'll remember the paint. |
| Ignore | gives way | nothing; the jam clears behind the barge | – |

Remembered: first time within 600 wu on a later crossing, if robbed: "You again. Hands off the dead this
time." Else if waked: "Easy this time. We remember your wake." Else: "Slow past us, pilot. They earned
the quiet."

### Helios · The Customs Comb (sweep)
Five Concord cutters (`ship_kestrel`, blue double-flash) line abreast north to south at z 1300, 1500,
1700, 1900, 2100, sweeping east from x −2000 to 2000 at 30 wu/s. A pilot who crosses the line or
passes within 120 wu of a cutter is scanned once (`patrol:proximity`, the existing scan). At +20 s a
smuggler (`ship_drifter`, Free Frontier, no lamp, `RUNNING SKIFF`) bolts from 500 wu ahead of the line
toward the Tethys gate (2388, 1592) at 70 wu/s and says "Not today, Concord."

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Join | ropes the skiff and drags it within 120 wu of any cutter | 250 cr, Concord +6 | Concord customs: He's ours. Bounty's on your slate. |
| Exploit | ropes the skiff and drags it within 300 wu of the Tethys gate | 300 cr, Concord −10, heat +0.2 | Running skiff: Clean run. Paid, like I said. |
| Ignore | lets him run | he reaches the gate and is taken | Concord customs: Gate's got him. Line's done. |

On the first rope: skiff "Cut me loose at the Tethys gate and you're paid."; 2 s later customs "Bring him
to the line. There's a bounty on him." The pilot chooses by direction of tow alone.

### Helios · The Spine Grab (raid), from day 5
Three Reach hornets (`REACH SKIFF`, red flash) cut three freight pods (payload `world_event_freight`,
mass 30) off a stopped Meridian hauler (`ship_mule`, amber) at the freight spine and run for the Ceres
gate (-2388, 1592) at 60 wu/s, weaving 25 wu/s side to side every 4 s, each pod 30 wu behind its skiff.
At +45 s two Concord rangers arrive at the hauler: "Patrol's on the way. Hold what you've got." Too late
for the skiffs; the law answers in steps.

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Join | rams a skiff (closing 35 wu/s or more) or ropes its pod 120 wu off it; tows a loose pod within 80 wu of the hauler | 120 cr a pod, Meridian +4; 2 or more pods home adds boom on cmdty_food at station_coalition for 300 s | Meridian hauler: That one's mine. Here's your cut. |
| Exploit | keeps a loose pod roped more than 1500 wu from the hauler | it opens into 4 cmdty_food; heat +0.2, Meridian −6 | Meridian hauler: Keep it, then. Meridian keeps a list. |
| Ignore | – | the skiffs leave through the gate with the pods | – |

First ram, sender Reach skiff: "Off my pod, you lunatic."

### Ceres · The Long Change (shift change)
Two Drift field guards (`ship_wasp`, rust, `MILL WATCH`) circle the Mill clockwise at 330 wu, 30 wu/s,
whenever the pilot is within 2,500 wu of it. At the change they fly to station_ceres at 70 wu/s and the
Mill is unwatched; at the end of the window a fresh pair flies out (about 30 s). The outgoing watch
leaves its night skip (payload `world_event_skip`, mass 160, `NIGHT SKIP`) on the orbit, south of the Mill.

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Exploit | throws rocks into the Mill while it is unwatched (`mill:ground` events) | free ore, no cost | – |
| Exploit, watched | grinds while the watch is on | first grind each day: warning only. After: Drift −3 and heat +0.2 per grind | Mill watch: That's Drift stone you're milling. Once. / Told you once. The Collective hears about it. |
| Join | tows the night skip within 250 wu of station_ceres | 120 cr, Drift +4 | Ceres refinery: Night skip's in. Shift's square. |
| Steal | tows the skip more than 900 wu from both the Mill and station_ceres | it opens into 8 cmdty_ore_iron; heat +0.2, Drift −4; the new watch says it | Mill watch: Skip's gone. Somebody's ore is light. |
| Ignore | – | the fresh watch takes the skip | – |

### Ceres · Rock Rain (weather)
Four volleys of five rocks, 25 s apart, spawn along z −1900 between x 2500 and 3700 and fall south at
50 wu/s across the Throughline. Radius 8 to 16, mass 4·r². A food hauler (`ship_mule`, Drift, rust,
`FOOD HAULER`) crosses west to east at z −940 from x 2400 to 3900 at 18 wu/s, starting at +10 s: "I'm
already in it. Keep the big ones off me."

| Choice | What the pilot does | Result | Line (sender Food hauler) |
|---|---|---|---|
| Join | stays within 400 wu of the hauler for 20 s and it crosses with fewer than 4 rock hits | 180 cr, Drift +4; adds boom on cmdty_food at station_beltout for 300 s | Through, and the hold's shut. Supper's on me at Beltout. |
| Exploit | throws rain rocks into the hauler (any hits count, nobody can prove who) | at the 4th hit it spills 3 cmdty_food pods of 3; no penalty | Hold's open. There goes the belt's supper. |
| Ride | ropes rain rock and throws it | rain rock is ammunition anywhere in the sector until it leaves | – |
| Ignore | – | the hauler takes what falls | – |

### Ceres · The Walkout (strike)
Four refinery hands (`ship_pelican`, Drift, rust flash, `PICKET`) hold a line across the refinery mouth
at x −1360, z 500, 580, 660, 740. A Meridian barge (`ship_mule`, amber, `MERIDIAN BARGE`) waits outside
at (-1500, 620). Three crane loads (payload `world_event_crane_load`, mass 90) hang at (-920, 420),
(-880, 620), (-920, 820). Picket: "Line's closed. Nothing in, nothing out." Barge: "Contract's contract.
Somebody load my hold."

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Scab | tows a crane load within 80 wu of the Meridian barge | 150 cr a load, Drift −6, Meridian +3; 2 or more loads adds boom on cmdty_refined_metals at station_ceres for 300 s | Picket: Scab. We'll know the ship. |
| Strike | drags or rams the Meridian barge more than 900 wu from station_ceres | 120 cr strike fund, Drift +8, Meridian −6; adds strike on cmdty_ore_iron at station_ceres for 600 s | Picket: That's how you hold a line. |
| Steal | tows a crane load more than 720 wu from station_ceres | it opens into 4 cmdty_refined_metals; heat +0.2 | Picket: Thief's still not a scab. Barely. |
| Ignore | – | the strike runs its course | – |

### Vesta · The Ingot Train (convoy)
A tug (`ship_hawser`, Drift, rust slow, `INGOT TUG`) pulls five ingot sleds (payload `world_event_sled`,
mass 120), each 40 wu behind the one before, from the Forge to the Helios gate at 22 wu/s. At 60% of the
run two Reach hornets come out of the slag field for the last sled: "Reach on the tail. Somebody shake
them off." (tug). A hornet within 30 wu of a sled for 3 s cuts it and carries it 30 wu behind itself to
the Tethys gate at 55 wu/s.

| Choice | What the pilot does | Result | Line (sender Ingot tug) |
|---|---|---|---|
| Join | rams a hornet (closing 35 or more): it drops its sled, which rejoins the tail; each sled still on the line at the gate pays 90 cr if the pilot rammed at least once | Drift +5 | That's it. Knock them loose. / All sleds at the gate. Your share's sent. |
| Exploit | ropes a sled and pulls it 150 wu off the sled ahead; it and every sled behind it are cut | heat +0.2, Drift −4 per cut; a cut sled cracks into 5 cmdty_refined_metals when it hits anything at 30 or more, or 25 s after the cut | Sled off the line. I saw your paint. |
| Ignore | – | Reach takes the last sled | – |

Any sled lost while the pilot is in Vesta adds convoy_lost on cmdty_refined_metals at station_coalition
for 600 s, so Helios's cheap metal never comes.

### Vesta · The Blow-down (machine)
The Forge vents. At the bell (live start) three Choir pilgrims (`ship_pelican`, magenta, `PILGRIM`) hold a
ring 250 wu from the stacks: "Breathe us out, mother." 30 s later the yard says "Venting." For 6 s every
loose body and ship within 900 wu, the pilot included, is pushed straight out from the stacks: 14·(1 − d/900)
wu/s every second, so up to 84 wu/s at the stacks and 42 at 450. Four cinder crates (payload
`world_event_crane_load`, mass 50, `CINDER CRATE`) are thrown out with them.

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Join | rides it: reaches 90 wu/s during the vent while within 900 wu | Choir +4 | Choir pilgrims: You rode the breath. The Forge knows you now. |
| Return | tows a cinder crate within 150 wu of station_forge | 60 cr a crate | Forge yard: Crate's back. That's paid. |
| Exploit | cracks a crate (hits anything at 40 wu/s or more) | 2 cmdty_munitions pods; no penalty | – |
| Ignore | stays out of range | – | – |

### Vesta · The Scrap Bell (salvage rush)
The dead freighter's hold breaches: eight plates (`wreck`, mass 60, `HULL PLATE`) burst out at 12 wu/s,
45° apart. Three Frontier salvors (`ship_pelican`, cyan, `SALVOR`) arrive and race the pilot: each takes
the nearest free plate, tows it 30 wu behind at 45 wu/s to station_forge, and comes back.

| Choice | What the pilot does | Result | Line |
|---|---|---|---|
| Join | tows a plate within 220 wu of station_forge | 60 cr a plate | Forge yard (first plate): Forge buys plate. Bell's open. |
| Exploit | ropes a plate a salvor is towing, or rams a salvor (35 or more) so it drops its plate | the salvor lets go | Salvors: Hey. That one rang for us. |
| Take the bell | delivers 5 or more plates in one bell | Free Frontier −5 | Salvors: You took the bell. Next time we bring hooks. |
| Ignore | – | the salvors take all eight | – |

### Io Reach · The Wake (capital passage, version 1+)
A Concord capital (`ship_colossus`, blue slow lamp, `CONCORD CAPITAL`) crosses the Contested Lane at
40 wu/s, from the Cruiser Graveyard side. It drags ten graveyard plates (`wreck`, mass 50) loose, 150 to
350 wu behind it. Every unroped loose body within 400 wu behind it is eased toward its velocity, 20% of
the difference per second, so salvage streams after it. When it leaves, it takes everything still in its
wake. A plate towed within 250 wu of station_reach or station_io_merc pays 70 cr: "Graveyard plate. We'll
take it." Best from overhead.

## 5 · Tradeoffs named
- **Learnable over surprising.** Fixed offsets mean a regular learns the clock (the Mill is unwatched at
  the same minute each day). That is the point: knowledge is a tool. Only the Spine Grab has no warning.
- **Density over spectacle.** Two events a sector per 10-minute day, one live at a time. More would drown
  the strangers and staged scenes; fewer and a 20-minute visit sees nothing.
- **Defaults over simulation.** Away from the sector, the world takes the default outcome; Reach never
  "really" takes sleds unless the pilot is there to see it.
- **Theft is cheap to commit and remembered.** Heat and standing, not a fight: the event never turns
  hostile ships on the pilot. Concord's answer is the existing law.

## 6 · Disagreements (built on the call anyway)
- The Wake seed says the capital is Concord's `ship_colossus`; Concord's kit lists no colossus hull. Built
  as given; the kit should gain it.
- `src/systems/plants/pl33FuneralTow.js` (Pallas) is a second funeral system; it should move onto this
  schedule as a Pallas row, then be deleted. Not in this batch.
- The packet names `docs/worldbuilding/story/NPC-ECOLOGY.md`; this job writes only its brief. Every line
  here keeps its rule: no NPC names another.
- dir.deep-places rings the Cathedral Bell "at every shift change (600 s of sim time)" with no phase. It should ring
  at `stationFirstWatchOffsetS('station_ceres')` (world-day second 296), so the Bell and the hooter mark the same
  long change. Not edited here.
- Some older plants steer by writing `vel` directly. Every body here moves only through `queuePhysicsImpulse`
  (one door, roped bodies never steered); the older plants should follow, not this one.

## 7 · Changes to existing rows
| Row | Change |
|---|---|
| fh2-u-lived-in-events | `ev_memorial_convoy` does not run in sector_helios_prime (the Candle Barge is Helios's memorial crossing). `ev_dock_rush_hour` skips station_ceres's first watch (the Long Change owns that moment). |
| SIM-THE-MILL | None. PLAY-LONG-CHANGE reads its `mill:ground { rockId, pos, pods, ore }` and `THE_MILL_GLOBAL_POS`. |
| CONTENT-HELIOS-WANTS | None. The Spine Grab starts on day 5 so the skiff toll stays the first optional fight. |
