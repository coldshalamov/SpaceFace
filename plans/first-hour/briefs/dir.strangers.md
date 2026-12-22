# DIRECT-STRANGERS: twenty roadside scenes

> **22 December 2026.** **Retired. Build none of it.** The owner, 22 December: "Nobody really cares about these squawk things or pilot names." What happens on an empty road now is [being jumped](../../../design/overhaul/world/blocks/dogfights.md), and [what you can do between places](../../../design/overhaul/world/blocks/open-space.md).

**What the player gets.** The lane stops being dead quiet. Between jobs the pilot flies past a
customs printer loose in the lane and still printing, a tug pilot floating outside his own airlock
saying he's "just out stretching", a Pitborn riveter who needs a plate held straight, and Pallet
Jack waiting for a push start. Nobody offers a menu. Each scene starts because the pilot flew near
it. It is solved with one verb (the Rope, a throw, the hull, or keeping still), runs two to four
minutes, and ends one of two ways depending on what the pilot actually did. Each ending has a
punchline. The pay is a person (a letter that comes later), a part with a story on its tag, a
place (a pin on the map), or a look (a keepsake on the cockpit shelf). Walk away and the stranger
lets you go with one line, then is there again ten minutes later. Finish it and it never repeats.

The bar is Red Dead Redemption 2's strangers (build_map first-shift bar): small, local, funny,
human, and remembered. Every scene uses the verbs the game already has. That makes the lane a
playground for the Rope ("mass decides who moves"), which is hook one.

**Files touched.**
- `src/systems/livedWorldDirector.js` and `src/data/dustLane.js` (the stranger lane)
- `src/systems/vignetteInterpreter.js` (race phase, new step kinds, pay verbs)
- `src/systems/mail.js` (the `lived` letter trigger)
- `src/render/partsLibrary.js`, `src/render/visualOverrides.js` and `src/render/authoredAdmissionPolicy.js`, plus a new `src/render/storyPropBodies.js` (prop bodies)
- `src/data/mail.js` (thirteen letters)
- twenty new `src/data/encounters/1600-1619-stranger-*.js` files and the two generated encounter indexes
- one test per row, and a shared harness `test/support/stranger-world.mjs`

**The check in play.**
1. Undock in Helios after the opening and fly up the Customs Corridor toward (-420, 1460).
2. The printer hails, glowing Concord yellow in the black lane, and the pilot ropes it to the tender.
3. Two lines land, and a pin appears on the Tethys gate.
4. Fly away from a second scene mid-way. One line, then it's gone, then it's back ten minutes later.

## System calls (made; builders do not reopen them)

1. **The stranger lane (SIM-STRANGER-LANE).** Strangers are placed, not rolled.
   - Each encounter body carries `stranger: { sectorId, at: {x, z} sector-local, noticeR: 700, minSimS }`.
   - A one-second stranger pass runs inside `tickLivedVignettes` ahead of its six-second zone scan, so a mark needs no authored zone. A pilot crossing the notice band at speed is still caught; twenty distance checks a second cost nothing.
   - The nearest unresolved stranger whose mark is between 400 and 700 from the pilot fires, anchored at the mark, with `force: true`, through the same `requestAuthoredEncounter` door as the lived lane. The 400 inner ring keeps the cast from popping in on screen or on top of the ship.
   - Every existing skip still applies: docked, opening settling, survival, a live encounter, the 90 s gap, a fight in progress.
   - Resolved means never again (`livedSeen`).
   - Fired but not resolved (timeout, walked away) means it comes back after 600 s (`dir.stats.strangerRetryAt`, on the durable stats bag).
   - Helios strangers also wait for sim time 900 s, so the opening owns the harbour.
   - The dust lane excludes strangers. Without that, each would leak in as an uninvited hail.
   - 700 matches the 720 offset the lived lane already uses to place scenes just off the overhead frame.
   - A pilot already inside 400 (say, undocking next to a mark) meets the scene the next time they come back through the band.
2. **The race phase (SIM-VIGNETTE-RACE).** "Two ways to end" means the scene watches and the first finished ending wins. Today an await has one path, and choices come only from an offer menu, which is the menu fault build_map names.
   - A `race` phase holds `branches: [{ steps, next }]`. Each branch keeps its own hold timer. Array order breaks ties.
   - `timeoutS` 180-240, with a `timeoutLine`.
   - `leaveR` 1500, with a `leaveLine`.
   - Five new step kinds:
     - `flung` (prop off the Rope and moving at least minSpeed: a launch or a throw)
     - `adrift` (prop at least dist from where it started, by any means)
     - `nearPoint` (subject at an offset from the mark)
     - `heldAt` (prop on the Rope, at a role, and steady for holdS: the hold verb. There is no tension term, because `tether.load` is 0 whenever the line goes slack and a hovering hold goes slack all the time; `computeTetherLoad`, `src/systems/tetherGameplay.js` ~:4255)
     - `buzz` (player passes a role at speed)
   - Any step may carry a `line`, spoken when that step completes.
   - Spoken lines get a 2.5 s beat between them (a `motion` hold phase), including before the punchline. A scene reads as people talking, not a stack of toasts.
3. **The pay verbs (SIM-VIGNETTE-PAYS).** One event each, to the sole owner. None writes player state directly.
   - `part` → `ships:grantModule`, with a provenance label: the part has a story.
   - `keepsake` → `history:trinket`, which goes on the cockpit shelf. The id dedupes.
   - `pin` → a nav waypoint with `markerKind: 'stranger-pin'`. It never replaces a mission objective, and it is not `markEncounter`, which resolve puts back.
   - Letters use a new mail trigger `{ type: 'lived', id, outcome }` reading `livedSeen`.
   - A "look" is a keepsake, not a hull decal. `historyWear` re-derives the decal from the deed ledger at every dock (`src/systems/historyWear.js` ~:90) and would paint over any stranger decal within minutes. The player still repaints at Shipworks.
4. **The moved thing is the prop, never a ship.**
   - Each scene has at most one prop (a tetherable `payload`, the existing vignette prop) and at most two passive cast hulls, which the race holds on their marks.
   - No new bodies per frame and no scripted positions: the Rope, a throw or the hull moves the prop under real physics.
   - Rams and thrown impacts do not break a payload prop. `collisionConsequences` damages payloads only for the station fuel tank (~:111), which the existing tow scenes already rely on. If a prop dies anyway, every branch reads "gone" and the scene aborts. Each prop spawns clear of its cast hulls (60 wu or more), so an overlap ejection never trips `flung`.
   - Cost per scene is at most three bodies, and only one scene runs at a time (the lane needs `dir.live` empty).
5. **Props are their objects (FX-STRANGER-PROP-BODIES).**
   - One table, `storyPropKind → release GLB`, replaces the two hard-coded kinds (kiln, bell) in the two render files.
   - Payload story props reach the glass the way the runaway kiln (also a payload) already does: the compact pictures skip them, and `isWorldPlaceProp` admits them to the place builder. `adventurePlacePicture.ownsPlaceVisual` names the kiln too, but it only admits fx/prop rows, so it is left alone.
   - Each body is fitted to the physics radius the Rope pulls on, through `declaredPlaceTargetRadius`, for `stranger_` kinds only.
   - The play-route frames (`.devshots/play-route/dir-2door-6d0a22e80e/05`, `06`) show the lane black and nearly empty. Props therefore get an emissive accent in their own place's palette (call C2): Helios Concord yellow, Ceres flare orange, Vesta slag red or cooling teal, Tethys glass cyan.
6. **Voice.**
   - Radio people talk in sentence case, at most 12 words a line, at most three lines per beat.
   - Clerks use one concrete object.
   - No thanks, congratulations or "successfully"; no ids, no units in a fight.
   - The Rope is "rope" in speech.
   - No NPC names another NPC.
   - The Memorial Thief is the same Candle Fleet scavenger as `src/systems/memorialThief.js` (scan label `CANDLE FLEET SCAVENGER`), not a second thief.
   - Pallet Jack is the same forklift thief as encounter 371.

## Verbs and pays across the twenty

| Verb | Scenes |
|---|---|
| the Rope: tow | 1600 receipt, 1605 locked out, 1612 chain slip (heavy, 150), 1616 one berth |
| the Rope: hold (`heldAt`) | 1601 hold the ladder, 1606 lean on it, 1610 crooked seam |
| throw (right mouse) | 1602 smell ticket, 1611 paperweight, 1617 dropped crate |
| shove / ram with the hull | 1603 second rinse, 1607 the bit, 1614 slag plug, 1615 push start |
| fling (let go at speed) | 1608 last shift (and the second ending of 1609, 1613, 1618) |
| tow or fling (two verbs, two endings) | 1609 flare out, 1613 smile, 1618 one credit |
| keep still / fly between | 1604 quiet hymn, 1619 brochure |

Forty endings pay 13 letters (person), 7 parts, 7 pins (place) and 13 keepsakes (look).
Credits and reputation ride along as seasoning, never as the pay. The parts are cheap,
early-hour modules with a story on the tag:
- `mod_hull_patch_kit_s`
- `mod_cargo_net_s`
- `mod_harbor_brake_s`
- `mod_shield_liner_s`
- `mod_cargo_scanner_s`
- `mod_ram_plate`
- `mod_winch_hd` (Brass Neck's "loan")

Every pin stays in its own sector: it points the pilot at a real place there.

## Scenes

Columns: the mark is sector-local and the cast/prop offsets are from the mark. Lines are exact.
The full scene file text, including every phase, is in each CONTENT-STRANGER-* row. These tables
are the same data, generated from `.devshots/fleet/lead-1220/specs/DIRECT-STRANGERS.spec.mjs`
`SCENES`. A prop offset is never exactly 0: the vignette prop verb reads `phase.dx || 40` and
`phase.dz || -24`, so a 0 would silently move the prop to that default.

### Helios

| # | Scene | Mark (sector-local) | Verb | Cast | Prop (body, mass, radius) | Hail |
|---|---|---|---|---|---|---|
| 1600 | **THE LONG RECEIPT**: a loose printer is still printing | (-420, 1460) patrol_corridor, after 900 s | the Rope: tow | CUSTOMS 7 TENDER (customs_cutter, 260, 120) | CUSTOMS PRINTER 7: place_utility_module, 40, 9, at (-140, -60) | "CUSTOMS 7: Printer came off the pylon. Still printing." "CUSTOMS 7: Bring it here. Do not read the receipt." |
| 1601 | **HOLD THE LADDER**: the Memorial Thief wants one more plate | (1560, -700) anomaly_deep, after 900 s | the Rope: hold | CANDLE FLEET SCAVENGER (quiet_ghost, 60, -40) | NAME PLATE: place_aftermath_frag_plate_curl, 30, 8, at (-60, 40) | "SCAVENGER: Last bolt. Hold the plate steady for me." "SCAVENGER: Or put it back. Plates are heavy." |
| 1602 | **SMELL TICKET 4471**: a burst ration crate needs to go anywhere but here | (1080, -120) civilian_core, after 900 s | throw (right mouse) | SCRAP HOPPER (mule_trader, 280, 160) | BURST RATION CRATE: place_cargo_pod_standard_breached, 20, 7, at (-60, -40) | "BAY 7: Ration crate burst. Ticket 4471. It smells." "BAY 7: Hopper's open. Throw it in." |
| 1603 | **SECOND RINSE**: Hasp's brush drum rolled off the wash rig | (-1780, 1240) trade_lane, after 900 s | shove (nose it home) | SECOND RINSE (mule_trader, 0, 0) | BRUSH DRUM: place_slurry_tank, 70, 10, at (220, 80) | "HASP: Drum rolled off. Nose it home. Free rinse." |
| 1604 | **THE QUIET HYMN**: the Choir-Tender sings the relief hymn and needs silence | (-560, 760) civilian_core, after 900 s | hold still | CHOIR-TENDER (choir_zealot, 0, 0) | RELIEF POD: place_habitat_pod, 60, 10, at (90, 30) | "CANTOR: Relief hymn. Cut your drive. Be still." |

### Ceres

| # | Scene | Mark (sector-local) | Verb | Cast | Prop (body, mass, radius) | Hail |
|---|---|---|---|---|---|---|
| 1605 | **LOCKED OUT**: a tug pilot locked out of his own airlock, too proud to say so | (620, -640) mining_belt | the Rope: tow | BRASS NECK (mule_trader, -160, 80) | TUG PILOT, OUTSIDE: place_47a_rescue_capsule, 20, 6, at (-60, 40) | "TUG: Just out stretching. Don't come over." "TUG: Hatch is fine. I'm fine." |
| 1606 | **LEAN ON IT**: a miner wants his skip weighed light | (160, -160) mining_belt | the Rope: hold | MERIDIAN SCALE (mule_trader, 62, -63); ORE SKIP 12 (mule_trader, -160, 80) | ORE SKIP LOAD: place_ore_bulk_container, 90, 11, at (-40, 40) | "MINER: Skip's heavy. Lean on it while it weighs." "SCALE: Load onto the plate. Then let go." |
| 1607 | **THE BIT**: a cutter head came off its drill | (920, 860) mining_belt | shove (nose it home) | DRILL RIG 4 (mule_trader, 0, 0) | CUTTER HEAD: place_ceres_breaker_cutter_head, 80, 10, at (240, -120) | "RIG 4: Cutter head came off. Nose it back." "RIG 4: Gently. It's still spinning." |
| 1608 | **LAST SHIFT**: a Drift crew sends a cask out to the vein | (-280, -400) mining_belt | fling (let go of the Rope at speed) | DRIFT CREW (mule_trader, -100, 60) | SHIFT CASK: place_cold_locker, 15, 6, at (40, -20) | "DRIFT: His last shift. Send him toward the vein." "DRIFT: Hard. He liked things hard." |
| 1609 | **FLARE OUT**: a flare stuck lit is blinding the lane | (1460, -980) mining_belt | the Rope: tow, or fling | FLARE RACK (mule_trader, 84, -87) | STUCK FLARE: place_lane_beacon, 25, 7, at (-120, 80) | "FLARE TECH: Flare stuck lit. It's blinding the lane." "FLARE TECH: Rack it. Or throw it far." |

### Vesta

| # | Scene | Mark (sector-local) | Verb | Cast | Prop (body, mass, radius) | Hail |
|---|---|---|---|---|---|---|
| 1610 | **CROOKED SEAM**: a Pitborn riveter needs a plate held on the frame | (-200, 560) refinery_approach | the Rope: hold | RIVET GANG (mule_trader, 0, 0) | HULL PLATE: place_aftermath_deb_liner_hull_panel, 45, 10, at (150, 60) | "RIVETER: Hold the plate on the frame. Don't wobble." |
| 1611 | **PAPERWEIGHT**: a slag bead dropped hot from a tender | (-540, -560) radiation_field | throw (right mouse) | COOLING BATH (mule_trader, 220, 140) | HOT SLAG BEAD: place_rock_slag_pebble, 25, 6, at (-40, 30) | "TENDER: Bead's still hot. Throw it in the bath." |
| 1612 | **CHAIN SLIP**: an ore skip jumped the Crown Feed chain | (300, 160) mining_belt | the Rope: tow (heavy) | CROWN FEED (mule_trader, -260, 0) | ORE SKIP 9: place_ore_bulk_container, 150, 12, at (120, 60) | "CROWN FEED: Skip nine jumped the chain. Heavy one." "CROWN FEED: Tow her home slow." |
| 1613 | **SMILE**: a tagger sprayed a smiley on a Choir billboard | (-1000, 200) refinery_approach | the Rope: tow, or fling | TAGGER (mule_trader, -80, -60); CANTOR (choir_zealot, 200, 120) | CHOIR BILLBOARD: place_station_billboard, 60, 14, at (60, 20) | "TAGGER: Look, I improved it. Show the forge." "CANTOR: Throw it out of Vesta. Now." |
| 1614 | **SLAG PLUG**: a cooled slag plug jammed an ore chute | (540, 1060) mining_belt | shove (ram) | ORE CHUTE 3 (mule_trader, 0, 0) | SLAG PLUG: place_rock_slag_boulder, 120, 12, at (70, 6) | "CHUTE 3: Plug's jammed in the mouth. Ram it out." "CHUTE 3: Not too hard." |

### Tethys

| # | Scene | Mark (sector-local) | Verb | Cast | Prop (body, mass, radius) | Hail |
|---|---|---|---|---|---|---|
| 1615 | **PUSH START**: Pallet Jack wants a push start | (-300, -820) border_checkpoint | shove (push start) | PALLET BAY (mule_trader, -170, -180); CUSTOMS DOCK (customs_cutter, -340, -360) | PALLET JACK: place_power_skid, 50, 9, at (40, 40) | "JACK: Engine's cold. Give us a push." "JACK: Toward my bay. Not customs." |
| 1616 | **ONE BERTH**: two haulers, one berth, each paying you to move the other | (700, 640) civilian_core | the Rope: tow | MERIDIAN HAULER (mule_trader, -200, 60); FRONTIER HAULER (mule_trader, 200, 60) | BERTH BUOY 6: place_nav_buoy, 30, 7, at (6, -80) | "MERIDIAN: Move the Frontier hull. Forty credits." "FRONTIER: Move the Meridian hull. Fifty." |
| 1617 | **DROPPED CRATE**: a smuggler dumped a crate as customs came by | (-1100, -900) border_checkpoint | throw (right mouse) | NO NAME SKIFF (mule_trader, -220, 140); CUSTOMS 2 (customs_cutter, 220, -140) | JETTISONED CRATE: place_cargo_pod_hazmat, 25, 7, at (6, 6) | "CUSTOMS 2: Crate in the lane. Bring it here." "SKIFF: That's mine. Throw it back." |
| 1618 | **ONE CREDIT**: a lane shrine slipped its pin | (420, 1380) trade_lane | the Rope: tow, or fling | OLD SPACER (mule_trader, -160, 80) | LANE SHRINE: place_tally_post, 35, 8, at (120, -40) | "SPACER: Shrine slipped its pin. Bad luck's loose." "SPACER: Bring it here. Leave one credit." |
| 1619 | **BROCHURE**: Meridian is shooting a brochure | (1380, 120) civilian_core | hold still, or fly between | MERIDIAN PR (mule_trader, -150, 0); SPOKESHULL (mule_trader, 150, 0) | none | "MERIDIAN PR: Beside the spokeshull, please. Hold. Smile." |

### Endings

Branch order is the tie-break on the same tick. Timeout lines are spoken when the race runs out (the scene then returns in ten minutes); leave lines when the pilot flies 1,500 away.

| # | Ending | Steps (race predicates, in order) | Lines on win | Pays | Punchline (receipt) |
|---|---|---|---|---|---|
| 1600 | a: Bring it in | latched → parked (at tender, dist 40, maxSpeed 4, holdS 2) (on latched: "CUSTOMS 7: Mind the paper.") | "CUSTOMS 7: Logged. The paper is also logged." "RECEIPT: Scale 4, Tethys. Reads light. Always has." | pin: Tethys gate (2388, 1592); 60 cr; rep scn +1 | The printer is back on its pylon. The rumour is yours. |
| 1600 | b: Keep it | latched → clearOfActors (of tender, dist 700) | "CUSTOMS 7: That is Concord paper. Was." | keepsake "A kilometre of customs receipt"; rep scn -1 | The printer rides with you. It has not stopped. |
| 1601 | a: Hold the ladder | heldAt (of thief, dist 70, maxSpeed 6, holdS 6) | "SCAVENGER: Steady hands. Dead men don't need patches." | part mod_hull_patch_kit_s | The plate left with the scavenger. The patch kit stayed. |
| 1601 | b: Put it back | latched → nearPoint (subject prop, dx 120, dz -120, dist 50) (on latched: "SCAVENGER: Steady. Steady.") | "SCAVENGER: It's a name. They have thousands." | letter: MEMORIAL WATCH | The plate is back on the Array. The scavenger logs you as weather. |
| 1602 | a: In the hopper | near (subject prop, of hopper, dist 45) | "BAY 7: Ticket closed. The smell stays open." | pin: The yard hulk (-1760, -1260); 30 cr | The hopper took it. The yard takes the hopper. |
| 1602 | b: Out the lane | flung (minSpeed 90) → adrift (dist 600) | "BAY 7: Now it's the whole lane's smell." | keepsake "Smell ticket 4471, stuck to the canopy" | Ticket 4471 followed you home. |
| 1603 | a: Home | near (subject prop, of rig, dist 50) → settled (maxSpeed 4, holdS 2) | "HASP: Free rinse. Hold still. Freshener's on the house." | keepsake "A star-shaped air freshener from Second Rinse" | Second Rinse is open again. Your canopy smells of stars. |
| 1603 | b: Lost to the lane | adrift (dist 650) | "HASP: Drum's a free agent now. Tell it to write." | letter: HASP, SECOND RINSE | The drum rolls on toward Ceres. |
| 1604 | a: Still | meet (of tender, dist 160, maxSpeed 3, holdS 10) | "CANTOR: You kept still. That was the hymn." | rep choir +2; letter: THE CHOIR-TENDER | The relief pod went out quiet. |
| 1604 | b: Wake | buzz (of tender, dist 60, minSpeed 70) | "CANTOR: The hymn has your wake in it now." | keepsake "A hymn sheet, scorched at one edge" | The relief pod went out to engine noise. |
| 1605 | a: His own hatch | latched → parked (at tug, dist 35, maxSpeed 3, holdS 2) (on latched: "TUG: Hands off the suit. Fine. Gently.") | "TUG: Hatch was sticky. I was fixing it." | part mod_winch_hd | Brass Neck is back aboard. Nobody saw. You saw. |
| 1605 | b: The dock | latched → nearPoint (subject prop, dx 100, dz -190, dist 140) → released | "TUG: Not the dock. Everyone's on the dock." | rep dmc +2; letter: BRASS NECK | Brass Neck walked home past the whole Beltout dock. |
| 1606 | a: Lean | heldAt (of scale, dist 60, maxSpeed 6, holdS 6) | "MINER: Light as a promise. Drinks on me." | part mod_cargo_net_s | The scale read light. The miner paid in netting. |
| 1606 | b: Let go | latched → released → parked (at scale, dist 50, maxSpeed 3, holdS 3) | "SCALE: Full weight. Rare. Logged." | rep mts +2; letter: MERIDIAN SCALE, BELT POST | The skip read full weight. The miner is not speaking to you. |
| 1607 | a: Home | near (subject prop, of driller, dist 50) | "RIG 4: Good nose. Keep a tooth." | keepsake "A cutter tooth from Rig 4" | Rig 4 bites rock again. |
| 1607 | b: Lost | adrift (dist 650) | "RIG 4: It's the dead field's bit now." | pin: The old driller (-840, -1180) | The cutter head is drifting toward the old driller. |
| 1608 | a: Hard | flung (minSpeed 70) → adrift (dist 400) | "DRIFT: Good throw. He'd have hated it." | keepsake "A shift tag, name scratched off" | The cask is out past the vein. The crew is laughing. |
| 1608 | b: Slow | latched → released → settled (maxSpeed 3, holdS 12) | "DRIFT: He always was slow." | rep dmc +2; letter: DRIFT CREW | The cask hangs where you left it. The crew stays with it. |
| 1609 | a: Rack it | latched → parked (at rack, dist 40, maxSpeed 3, holdS 2) | "FLARE TECH: Racked. Lane's dark again." "FLARE TECH: Skiffs like it dark. Down there." | pin: The dark lane (-400, -2400) | The flare is racked. Somewhere south, the skiffs are glad. |
| 1609 | b: Comet | flung (minSpeed 90) → adrift (dist 700) | "FLARE TECH: Now it's a comet. Fine." | keepsake "A flare-orange lens cap" | A new comet crosses the Ceres belt. |
| 1610 | a: Straight | heldAt (of riveter, dist 50, maxSpeed 6, holdS 10) | "RIVETER: Straight seam. Heavy is honest." | part mod_shield_liner_s | The seam is straight. The gang added a liner. |
| 1610 | b: Crooked | near (subject prop, of riveter, dist 50) → released | "RIVETER: That seam will sing crooked forever." | keepsake "A crooked rivet" | The seam sings crooked. The gang kept the plate anyway. |
| 1611 | a: Bath | near (subject prop, of bath, dist 45) | "TENDER: Hiss. Good. Now it's a paperweight." | keepsake "A slag paperweight, still warm" | The bath hissed. The tender kept the steam. |
| 1611 | b: Away | flung (minSpeed 90) → adrift (dist 600) | "TENDER: Hot gravel in the lane. Lovely." "TENDER: More beads at the relay." | pin: Slag relay (-980, 420) | The bead is a glowing speck heading out of Vesta. |
| 1612 | a: Home | latched → parked (at feed, dist 45, maxSpeed 3, holdS 3) (on latched: "CROWN FEED: Slow. She outweighs you.") | "CROWN FEED: Heavy is honest. So's your rope." | rep pitborn +2; 80 cr; letter: CROWN FEED | Skip nine is back on the chain, a little crooked. |
| 1612 | b: The slag | adrift (dist 700) | "CROWN FEED: Slag's got her. Slag always gets it." | keepsake "A link of Crown Feed chain" | Skip nine is the slag field's now. |
| 1613 | a: Show the forge | latched → nearPoint (subject prop, dx 520, dz 520, dist 220) | "TAGGER: Whole forge saw it. Art." "CANTOR: The Choir does not grin." | keepsake "A spray can, half full" | The forge grins back at the billboard now. |
| 1613 | b: Throw it out | flung (minSpeed 90) → adrift (dist 600) | "CANTOR: Gone. The hymn resumes." "TAGGER: I have more paint." | rep choir +2; letter: THE CANTOR | The billboard tumbles out of Vesta, smiling. |
| 1614 | b: Too hard | flung (minSpeed 60) | "CHUTE 3: That plug is a meteor now." | letter: ORE CHUTE 3 | The plug left Vesta faster than ore ever has. |
| 1614 | a: Out | adrift (dist 160) | "CHUTE 3: Plug's out. Ore's flowing. Keep the plate." | part mod_ram_plate | Ore runs down Chute 3 again. |
| 1615 | a: Overshoot | flung (minSpeed 40) → near (subject prop, of customs, dist 120) (on flung: "JACK: She's catching! She's—") | "JACK: Started! Wait. Customs!" "CUSTOMS DOCK: Contents of the sled?" | letter: PALLET JACK, CUSTOMS HOLDING | Pallet Jack is in customs. He looks happy. |
| 1615 | b: Just right | near (subject prop, of bay, dist 60) → settled (maxSpeed 4, holdS 2) | "JACK: Caught! Take this brake. Didn't need it." | part mod_harbor_brake_s | Pallet Jack is home. So is a brake that was not his. |
| 1616 | a: Meridian's berth | latched → parked (at meridian, dist 40, maxSpeed 3, holdS 2) | "MERIDIAN: Berth is here. Obviously. Lawful." "FRONTIER: Lawful's a word for slow." | 40 cr; part mod_cargo_scanner_s | You moved the berth, not the hulls. Meridian docked first. |
| 1616 | b: Frontier's berth | latched → parked (at frontier, dist 40, maxSpeed 3, holdS 2) | "FRONTIER: Possession's the whole law." "FRONTIER: Customs naps at shift change. Free tip." | 50 cr; pin: Customs dock (-640, -1180) | You moved the berth, not the hulls. Frontier docked first. |
| 1617 | a: Customs | near (subject prop, of customs, dist 50) | "CUSTOMS 2: Seized. Receipt in the post." | rep scn +2; letter: CUSTOMS 2, TETHYS | The crate is evidence now. |
| 1617 | b: The skiff | near (subject prop, of skiff, dist 50) | "SKIFF: Never saw you. Market's that way." | pin: The market (-1380, 420) | The crate went home. Customs is writing something down. |
| 1618 | a: Home | latched → parked (at spacer, dist 40, maxSpeed 3, holdS 2) | "SPACER: One credit. Luck's square." | -1 cr; letter: AN OLD SPACER | The shrine is back on its pin. Your credit is in it. |
| 1618 | b: Fling it | flung (minSpeed 90) → adrift (dist 600) | "SPACER: Bad luck's yours now. All of it." "SPACER: Forty-seven credits fell out. Keep them." | 47 cr; keepsake "An unlucky credit" | The shrine is gone. The luck stayed with you. |
| 1619 | a: Pose | meet (of yacht, dist 80, maxSpeed 3, holdS 6) | "MERIDIAN PR: Perfect. You're page three." | keepsake "Meridian brochure, page three: you" | You are in a Meridian brochure. Page three. |
| 1619 | b: Photobomb | gapCross (of camera+yacht, within 60) | "MERIDIAN PR: You're in every frame now. Lawyers notified." | letter: MERIDIAN LEGAL | Every frame of the brochure has your hull in it. |

| # | Timeout line | Leave line | Race timeout |
|---|---|---|---|
| 1600 | "CUSTOMS 7: Printer stays loose. The paper keeps coming." | "CUSTOMS 7: Fine. It prints alone." | 210 s |
| 1601 | "SCAVENGER: Plate stays. I come back with a ladder." | "SCAVENGER: Suit yourself. The bolt can wait." | 200 s |
| 1602 | "BAY 7: Ticket stays open. So does the smell." | "BAY 7: Noted. You fled the smell." | 180 s |
| 1603 | "HASP: Rinse is closed. Drum went touring." | "HASP: No rinse for you, then." | 200 s |
| 1604 | "CANTOR: The hymn ends. Nobody was still." | "CANTOR: Go, then. Quietly." | 180 s |
| 1605 | "TUG: Still stretching. Air's getting thin. Fine." | "TUG: Good. Nothing to see." | 210 s |
| 1606 | "SCALE: No load, no reading. Shift ends." | "MINER: Coward. Fair enough." | 210 s |
| 1607 | "RIG 4: Rig's down for the shift. Lovely." | "RIG 4: Right. We'll wait." | 210 s |
| 1608 | "DRIFT: We'll send him ourselves. Slowly." | "DRIFT: Go on, then." | 200 s |
| 1609 | "FLARE TECH: Lane stays blind. Haulers stay angry." | "FLARE TECH: Wear shades, then." | 200 s |
| 1610 | "RIVETER: Seam waits. Rivets don't." | "RIVETER: Off you go, wobbler." | 200 s |
| 1611 | "TENDER: Bead cooled on its own. Ugly." | "TENDER: Leave it glowing, then." | 180 s |
| 1612 | "CROWN FEED: Chain runs short a skip. Again." | "CROWN FEED: Light hulls always leave." | 240 s |
| 1613 | "CANTOR: It grins at us all shift." | "TAGGER: Coward. It's still beautiful." | 240 s |
| 1614 | "CHUTE 3: Chute stays plugged. Ore stays put." | "CHUTE 3: Plug wins again." | 200 s |
| 1615 | "JACK: Engine's dead. I'll walk." | "JACK: Nobody pushes anymore." | 200 s |
| 1616 | "MERIDIAN: Still disputed. Filed." | "FRONTIER: Coward. Fifty was good money." | 210 s |
| 1617 | "CUSTOMS 2: Crate unclaimed. Lane closed." | "SKIFF: Never saw you either." | 180 s |
| 1618 | "SPACER: Luck stays loose. Mind Tuesdays." | "SPACER: Never jump on a Tuesday." | 200 s |
| 1619 | "MERIDIAN PR: Light's gone. Brochure ships without you." | "MERIDIAN PR: Shy. Noted." | 180 s |

## Letters

| Scene / ending | From | Subject | Body |
|---|---|---|---|
| stranger_hold_the_ladder / b | MEMORIAL WATCH | PLATE 1,204 | Plate 1,204 is back on the Array, bolted twice. The Watch does not know who put it there. The Watch has decided it was you. |
| stranger_second_rinse / b | HASP, SECOND RINSE | FOUND MY DRUM | Drum turned up at the Ceres gate wearing somebody else's paint. Rinse is still free. Bring your own drum. |
| stranger_quiet_hymn / a | THE CHOIR-TENDER | THE RELIEF HYMN | You held still for the whole of it. The relief crew went out quiet. There is a seat at the berth for anyone who can do that twice. |
| stranger_locked_out / b | BRASS NECK | ABOUT THE DOCK | For the record, I was stretching. For the record, the whole dock laughed. Hatch is fixed. Don't bring it up. |
| stranger_lean_on_it / b | MERIDIAN SCALE, BELT POST | A FULL READING | Your skip read full weight on the belt post. The post reads every skip full weight now. The miners blame you. The scale does not. |
| stranger_last_shift / b | DRIFT CREW | HE GOT THERE | He drifted the whole shift and got there in the end, same as always. The roll has one more name, and your callsign in pencil beside it. |
| stranger_chain_slip / a | CROWN FEED | SKIP NINE | Skip nine runs the chain again, a little crooked from your tow. The gang calls the kink by your callsign. It is a compliment. Mostly. |
| stranger_smile / b | THE CANTOR | THE BILLBOARD | The billboard is gone and the grin with it. A new one goes up on the tenth. The Choir watches it now, day and night. |
| stranger_slag_plug / b | ORE CHUTE 3 | INVOICE: ONE PLUG | Plug left the chute at speed and has not been seen since. Chute 3 bills you nothing. Chute 3 would like you to know it could. |
| stranger_push_start / a | PALLET JACK, CUSTOMS HOLDING | GOOD PUSH | Great push. Engine caught first time. Customs also caught first time. Sled is impounded, I am fine, food is free. Do it again sometime. |
| stranger_dropped_crate / a | CUSTOMS 2, TETHYS | RECEIPT OF SEIZURE | One crate, recovered at the checkpoint by a passing hull. Contents: forty bottles marked engine wash. Engine wash is now evidence. This is your receipt. |
| stranger_one_credit / a | AN OLD SPACER | ONE CREDIT | Shrine is back on its pin with your credit in it. Never jump on a Tuesday. Never use airlock three. You knew that already. |
| stranger_brochure / b | MERIDIAN LEGAL | USE OF LIKENESS | Your hull appears in every frame of the new brochure. Meridian asks that you stop being in frames. The brochure sells well. We remain displeased. |


## Props

The table goes in `src/render/storyPropBodies.js`, built by FX-STRANGER-PROP-BODIES. Every file is
a tracked release GLB in `assets/ships/release/parts/places/`. Where a scene line asks for
something the GLB lacks, the line carries it. The receipt ribbon, the spray smiley and the
glowing bead read through the emissive accent and the voice. No render-only spectacle job is cut,
because a ribbon or a decal sheet would be a second system to keep in step with the prop. If the
look pass shows the printer does not read as a printer, the next call is a ribbon, and the lead
makes it.

## Tradeoffs (named)

- **One prop, two hulls, one scene at a time.** It keeps the laptop frame (Intel integrated) and
  determinism trivially safe. It costs spectacle: there is no crowd of mourners and no fleet of
  haulers in a queue. The voice carries the crowd.
- **Any method counts.** The predicates read where the prop went, not how. A player who ropes
  the cutter head home instead of shoving it still gets "Good nose". Enforcing the verb would
  punish creativity, which is the game's whole point. The hail teaches the verb, the physics
  allows the rest.
- **Keepsakes, not decals.** A decal would be the more visible look, but the deed ledger owns
  the hull paint and would overwrite it at the next dock. The shelf keeps every keepsake.
- **Walking away is not an ending.** The scene returns in ten minutes rather than closing. The
  owner call in sector-play is that walking away keeps a want open. The cost is that a player
  who hates one scene meets it again. They can end it in one throw.
- **Letters over credits.** Thirteen endings pay a person. Letters are cheap to write, cost
  nothing at runtime, and are the thing RDR2 strangers are remembered for. Credits stay small,
  so strangers never become a farm.
- **Helios waits 900 s.** The opening and first freight own the harbour. Ceres, Vesta and
  Tethys strangers are live from arrival.

## Disagreements with the packet

1. The packet names `docs/worldbuilding/story/SIDE-STORIES.md` among its files. This job may
   only write brief files, so the canon addendum is below for the lead to paste.
2. The packet says builder jobs follow world recipe 1 (an Adventure mission through
   `embodiedMissions.js`). Strangers are not missions. They have no board entry, no objective
   tracker and no step list in the mission log; they are encounters on the lived lane. Recipe 1
   would put them back behind a menu, which is the fault this row exists to remove. The rows
   follow the lived-vignette recipe (401 / 1301 shape) plus the three engine rows instead. The
   12-word comms cap from recipe 1 is kept.
3. Canon places Pallet Jack as a Vesta resident (sector-wonders). The code gates encounter 371
   to Ceres and Tethys. The packet's punchline needs customs. The scene sits at the Tethys
   customs checkpoint, which agrees with the code. The canon list should move him to Tethys.
4. `373-the-berth-vows.js` (Choir, menu offer) already uses "two hulls, one berth". 1616 keeps
   the seed but solves it differently: the pilot moves the berth buoy, not either hull. The
   lead may retire 373 if two berth jokes feel like one.
5. The seed "the print is a rumour" does not name the rumour. 1600's says Scale 4 at Tethys
   reads light. That agrees with Kessler's 0.94 skim on ordinary freight. It does not reveal
   the 47-A crate, which reads heavy.

## Canon addendum (for the lead to paste into SIDE-STORIES.md, as a new section)

> **ROADSIDE STRANGERS.** People and machines met in passing, never through a board.
>
> - **Helios:** Customs Printer 7 (fell off its pylon; prints the Scale 4 rumour), the Candle
>   Fleet scavenger at the Array (one more plate), Bay 7's smell ticket 4471, Hasp of Second
>   Rinse (free rinse, star freshener), the Choir-Tender's relief hymn.
> - **Ceres:** Brass Neck (tug pilot, "just out stretching"), Ore Skip 12 and the Meridian belt
>   scale, Drill Rig 4, a Drift crew's last-shift cask, the flare tech.
> - **Vesta:** the Rivet Gang ("heavy is honest"), the cooling-bath tender, Crown Feed and Skip
>   Nine, the Tagger and the Cantor, Ore Chute 3.
> - **Tethys:** Pallet Jack's push start into customs, Berth Buoy 6 between a Meridian and a
>   Frontier hauler, Customs 2 and the No Name Skiff, the Old Spacer's lane shrine ("leave one
>   credit"), Meridian PR's brochure and Meridian Legal.
>
> Each wants one thing done with one verb. Each ends two ways. None repeats once finished.

## Changes to existing rows

- **CONTENT-HELIOS-WANTS** (and any other row adding encounters): encounter orders 1600-1619
  belong to DIRECT-STRANGERS. Do not use them.
- **CONTENT-HELIOS-WANTS:** its residents (Orla Fenn, Dace Holm, Ketty Brask) stay staged
  scenes on its own path. Do not route them through `stranger:` marks. Their marks must sit at
  least 600 from 1600-1604's marks (table above), or the nearest-wins pick hides one.
- **LIFE-18** lists `vignetteInterpreter.js`. If it is still open when SIM-VIGNETTE-RACE starts,
  the race row lands first. LIFE-18 rebases onto the new `holdCast` helper rather than
  duplicating the cast-hold loop.
- **The mail test** `test/pulse-435-mail.test.mjs` pins the allowed trigger types. CONTENT-STRANGER-LETTERS adds `lived` to it as a real occurrence. That rewrites a test that pins an old rule; it does not weaken it.
- **LIFE-55** lists `src/systems/mail.js`. SIM-VIGNETTE-PAYS adds one `case 'lived'` there. The
  two edits do not overlap, so neither waits.
- **CONTENT-FIGHT-*** and every other row that runs `build-encounter-index.mjs` rewrites the two
  generated encounter files. The scene rows form a single chain (each depends on the one
  before). A fight row and a stranger row should not hold those two files at the same time; the
  lead serializes them when dispatching.

## Jobs

| Board | Rows |
|---|---|
| engine | SIM-STRANGER-LANE (p16), SIM-VIGNETTE-RACE (p17), SIM-VIGNETTE-PAYS (p18) |
| art | FX-STRANGER-PROP-BODIES (p19) |
| ember | CONTENT-STRANGER-LETTERS (p20); twenty CONTENT-STRANGER-* scene rows, Helios p26-30, Ceres p30-34, Vesta p34-38, Tethys p38-42 |

Scene rows do not wait for the prop row. Until FX-STRANGER-PROP-BODIES lands, a stranger prop draws as the generic payload, which is today's look. Every scene check also runs behaviour-lock against the shared goldens. Ceres, Vesta and Tethys marks are live from second 0, so if a moved replay shows up, it means a mark fired on a recorded route: the builder names it and stops, and the lead re-records.

The scene rows are data. Each carries the exact file text and the exact test text, so a small
model copies, rebuilds the index and runs the test. The judgement lives in this brief and the
engine rows. `fh2-status.mjs --lint` and `fnd-next.mjs 6 --explain` see these rows only after the
lead adds the spec.
