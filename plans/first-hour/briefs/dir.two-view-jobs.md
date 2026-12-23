# The two-view set · twelve jobs and six fights that make each view the smart one

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. **The jobs and fights stand, without their radio lines.** The Needle is at [Vesta](../../../design/overhaul/world/blocks/vesta.md) with falling gates in place of the two missiles. The Sweep comes after the first cave. The four habits in [being jumped](../../../design/overhaul/world/blocks/dogfights.md) replace named rivals.

**What the player gets.** On a board or on the lane, the situation in front of the pilot makes one view plainly better:
overhead when the problem is many bodies, timing and routing; behind the ship when it is pursuit, threading, closeness
and evasion. The pilot changes view on their own, wins, and feels clever. The game never switches view for them.

**Touches.** New: `src/systems/plants/tethysViewJobs.js` (The Switchyard and The Escort bodies), six encounter files
`src/data/encounters/1410-1415`. Edited: the three mission files of world recipe 1, `src/data/encounters.js`
(`ENCOUNTER_BARKS`), the generated plant and encounter indexes. Builder jobs: group `two-view-set` in
`plans/first-hour/fh2-jobs.json` (spec `.devshots/fleet/lead-1220/specs/DIRECT-TWO-VIEW-SET.spec.mjs`).

**Check in play.** At Tethys take The Switchyard, wheel out until both loops fit, box the small cans as the short loop's
cars come round. Then take The Escort and cross Gate 3 dead astern of the Doughty Ann, behind the ship, with the lot
trailing straight: the post lamp vanishes behind her hull and the scale reads clean. On the Ceres lane meet The Noose and
win it from overhead; on the Tethys lane meet The Flyby and win it from behind the ship.

Director DIRECT-TWO-VIEW-SET, 21 December 2026.

## 1 · What makes a view the smart one (the rule every job here obeys)

Measured from the 20 Dec play-route frames (05-06 Adventure, 02-03 Foundry) and `docs/systems/camera.md`:

| | Overhead (74°, opens at zoom 144 in Adventure, 184 in Swarm, wheel out to 720) | Behind the ship (45 back, 18 up, 21 ahead) |
|---|---|---|
| Sees | A disc round the ship: about 135 × 240 wu at 144, 670 × 1,190 wu at 720. In frame 06 two Reavers 590 and 840 away are only edge marks. | A long wedge down the nose, far past 1,000 wu; almost nothing beside or behind the ship (edge ticks, PLAY-CHASE-SIGHT). |
| Hands | The cursor reaches anywhere in the frame; the telekinesis box takes a crowd; a Pull lands where you point. | One sight: guns converge on it, powers land on it, telekinesis takes the one body under it; the break roll's clamp tell sits on the horizon. |
| A job belongs here when | **the answer is in several places at once**: more than four bodies to manage over more than 300 wu, or two streams moving on different clocks. | **the information is far down the nose and the precision is near the hull**: a threat or target 500+ wu ahead while the pilot holds a 20-30 wu line. |

The other view must lose honestly: overhead loses the far read or the closeness; behind the ship loses the crowd. Never
make a view better by hiding things on purpose.

**Teaching.** No card, icon or line names a view. The clerk's brief describes the situation ("Eight cans loose", "Ride
her shadow") and the pilot works out the rest. Tradeoff: some pilots will grind a job in the wrong view the first time;
the "aha" on the second try is worth more than a hint, and the wheel makes the switch one notch.

## 2 · The twelve jobs

Sixteen single-view jobs were already written (two built at Helios, fourteen in open rows). This set adds the two that
give Tethys Junction its pair and changes two existing jobs so no two jobs share a shape (section 5). The twelve below are
the set, six for each view; six more open jobs stay as written.

| View | Job | Sector · station | Shape (what it asks) | Row |
|---|---|---|---|---|
| Overhead | Glass freight — be the wall | Helios | screen a convoy from two raiders | built |
| Overhead | The Sweep | Ceres | thirty mines into a derelict before a convoy | CONTENT-TWO-VIEW-JOBS |
| Overhead | Crown Feed | Vesta | six skips on a current, feed the Crown not the Pour | CONTENT-CORE-VIEW-PAIR |
| Overhead | **The Switchyard** | Tethys · station_tethys | **eight cans onto moving cars of the right loop: routing between two clocks** | CONTENT-TETHYS-VIEW-JOBS (new) |
| Overhead | The Calving | Nereid | blocks into berg shade before the squeeze | CONTENT-NEREID-JOBS |
| Overhead | Ceiling Freight | Kepler | crates into a mouth that takes **one at a time** (changed: section 5) | CONTENT-KEPLER-JOBS |
| Chase | Catch Joss on the blind side | Helios | come up on a ship's blind side | built |
| Chase | The Needle | Vesta | courier down the slag trench, two seekers, a gap under a crane arm | CONTENT-TWO-VIEW-JOBS |
| Chase | The Kettle Line | Ceres | ram a skiff or rope its core off through the ribs | CONTENT-CORE-VIEW-PAIR |
| Chase | **The Escort** | Tethys · station_tethys | **cross Gate 3 dead astern of a hauler so its hull hides your lot from the scale: closeness** | CONTENT-TETHYS-VIEW-JOBS (new) |
| Chase | Dark Running | Nyx | trail a runner that **looks back** (changed: section 5) | CONTENT-NYX-JOBS |
| Chase | Hook and Go | Kepler | swing on the Hook across the scar to catch a skiff | CONTENT-KEPLER-JOBS |

Also open and unchanged: Cold Run (Nereid), The Auction Floor and The Quiet Bell (Pallas), Lamplighter's Grid (Nyx),
Clear the Ring and Plate Run (Sker).

**The seeds.** The Switchyard and The Escort are built here. The Herd's one-gate-one-pod rhythm goes into Ceiling
Freight; The Tail's look-back goes into Dark Running; The Door is The Needle (two missiles behind, a closing gap
ahead) and is not built twice; The Wake goes to DIRECT-LIVING-WORLD as a capital passage event (section 5).

### 2a · The Switchyard (overhead) · Tethys Junction, station_tethys

| Part | The call |
|---|---|
| Pay | 110 cr per can loaded; 1,000 cr if all eight. |
| Setup | The yard's interlock spat eight cans into the gap between its two live loops; put each on a moving car of its own loop. |
| Place | The live Tethys Switchyard (`TETHYS_SWITCHYARD`, src/data/environmentalMachinery.js:2069): main loop centre local (620, 600), 560 × 160, three cars at 26 wu/s; spur loop centre (620, 915), 440 × 130, two cars at 22 wu/s; two yard tugs shuttle the main loop's centreline. Junction J = halfway between the two loop centres, local (620, 757.5). The whole yard fits one overhead frame at zoom 520. |
| Bodies | When the pilot first comes within 600 wu of J after accepting (the clock starts then), eight cans spawn on a ring of radius 40 round J at angles i × 45° (i = 0..7), each moving outward at 4 wu/s, so an untouched can reaches the 700 wu loss line after about 165 s. Even i: **big cans** for the long (main) loop, `mass 180, radius 14`, scanLabel `BIG CAN`. Odd i: **small cans** for the short (spur) loop, `mass 60, radius 8`, scanLabel `SMALL CAN`. Size is the colour code: no new art. |
| Loading | A can that touches (a `physics:impact`) a railed car (`data.switchyardDerailed !== true`) of its own loop is loaded: removed, a `vfx:burst` kind `impact` at the contact, counted. Any speed counts, so a throw loads. A can that hits a car of the other loop just gets batted. |
| Fails | A can more than 700 wu from J is lost. The job settles at 180 s or when every can is loaded or lost. Ramming a car at 26 wu/s or more derails it (live rule: `ramDerailSpeed`); its loop then queues and takes nothing until the crew re-rails it 100 s later. |
| Flourish | Box all three small cans and throw them across the short loop as both its cars come round: two or three loads in one throw. |
| Lines | Brief (board): "Eight cans loose. Big go long, small go short." · All eight (radio, sender `Tethys Yard`): "Yard's square. Interlock owes you a drink." · Fewer: "{n} on rails. Rest goes on gravity's tab." ({n} as a word, One to Seven; for none: "Nothing on rails. Gravity's tab.") · First derail during the job: "You hit my train. That's on your slip." |
| Why not behind the ship | Two loops, five cars, two tugs and eight cans over 560 × 460 wu: behind the ship you see one car and lose the other four, and the timing of a can against a car 26 wu/s away is a relative motion you can only read from above. |
| Tradeoff | Eight bodies, not forty: the Herd's "forty pods" would cost a third of the sector's 30-body budget for no new decision. Spectacle comes from the yard that is already running. |

### 2b · The Escort (behind the ship) · Tethys Junction, station_tethys, crossing Gate 3

| Part | The call |
|---|---|
| Pay | 1,300 cr. A failed read costs the live Gate 3 fine (the lot is 30 t: 1,140 cr, REF 44-C), filed by Hale as today. |
| Setup | Carry an unpapered lot through Gate 3's weir while the hauler Doughty Ann's hull stands between the lot and Hale's scale. |
| Place | Gate 3 (`GATE_THREE_WEIR`, src/data/gateThree.js: post P, weir radius 180, loose freight within 260 wu of the hull is read, a mass-shadow body on the post-to-freight line hides it: src/characters/gateThreeRules.js:70-82, `weighingRead` in src/data/massSignature.js:325). All positions below are offsets from P in the same coordinates the weir uses. |
| Bodies | The **Doughty Ann**: `makeShipEntitySpec('ship_atlas', …)` passive civilian MTS hauler (radius 30), `data.massShadow = true`, name `Doughty Ann`, waiting at P + (1100, 40) facing -x. The **lot**: prop `mass 30, radius 9`, `data: { tetherable: true, nonHostile: true, cargoBody: true, scanLabel: 'SEALED LOT' }`, at rest 50 wu astern of her, at P + (1150, 40). Two bodies. |
| Run | 5 s after the pilot first ropes the lot, the Ann sets off along -x at 60 wu/s on the line z = P.z + 40 and pulls into the weir's own hold point H = P + (120, 40) (`holdOffset`, src/data/gateThree.js:81; the spot the weir walks flagged haulers to, so it is clear of the Customs Gate station that stands on P), where she brakes and waits. |
| The read | The live weir weighs the pilot on crossing its 180 ring. Seen from the post, the Ann near H covers a cone about 28° wide; cross the ring inside that cone, astern of her, with the lot trailing behind you, and the lot is in her mass shadow. Checked against the live rule (`gateThreeWeigh`): pilot at P + (175.5, 40), Ann at H, lot 80 or 140 wu astern of the pilot, up to 60 wu off her line: clean; the same with no Ann: over mass. Cross ahead of her, or wide of her cone, and the scale sees the lot. |
| Done | The weir's `gateThree:weighed` for the pilot says `clean` or `blind` (a maintenance blind window is the honest scale's one gap: a patient pilot may wait for it) while the lot is roped by the pilot. The lot is lifted 3 s later (`vfx:burst`, removed). |
| Fails | `fined` or `waived` while the lot is within 260 wu of the pilot (impounded: removed); the lot enters the ring while the pilot is outside it ("stray"); the lane census flags the Ann because the lot sat exposed beside her (`gateThree:laneWeighed`, her id, `flagged`). The Ann is destroyed before the read. Returned to the board, no cost: the Ann has waited at H for 20 s with no crossing by the pilot, or the pilot leaves the sector. |
| Flourish | Tuck in 40 wu astern and cross on her wake as she brakes: Hale's lamp goes dark behind her hull the moment you enter the ring. A heavy hull (radius 26 or more) casts its own shadow and can hide the lot behind itself: allowed, mass decides. |
| Lines | Brief (board): "Sealed lot. Ride the Doughty Ann's shadow past Hale." · Ann rolls (radio, sender `Doughty Ann`, sentence case): "Ann rolling. Stay in my lee and keep it straight." · Clean (sender `Tethys Desk`): "Hale weighed a hauler. Paid in full." · Fined: "Lot's in Hale's drawer now. So's your fine." · Stray: "Lot walked in alone. Customs keeps strays." · Ann flagged: "They pulled the Ann for your lot. She's not happy." · Ann destroyed: "No hauler, no shadow, no job." · Returned: "Ann's through without you. Lot waits for the next one." |
| Why not overhead | Shadow is occlusion, and behind the ship occlusion is something you see: the Ann fills the sight and Hale's post lamp, straight down the nose, is either hidden behind her hull or it is not. If you can see the lamp, the lamp sees you. Overhead shows the same three bodies but the pilot has to draw the post-to-lot line in their head while matching a hauler's speed and braking with her. Honest margin: overhead can win it; behind the ship it reads at a glance. |
| Tradeoff | Uses the live weir and Hale's real fine instead of a job-only scanner: one scale in the game, and failure costs real money (1,140 against 1,300). The cone is generous on purpose: the skill is the timing of the crossing behind a braking hull, not a pixel line. The blind window is a safe way through for a patient pilot. |

## 3 · The six fights

Lane fights met on the ordinary route, picked by the encounter director like any ambush (`script: 'ambush'`, files
`src/data/encounters/1410-1415`). Each one's cast and ranges come from live archetype numbers (src/data/enemies.js), so
the view advantage is real, not scripted. Lines are enemy radio, sentence case: `bark` opens (one line), `springBark`
springs (two variants).

| # | Fight | View | Cast (squad) | Where | Why this view | Flourish | How it goes wrong |
|---|---|---|---|---|---|---|---|
| 1410 | **The Noose** | Overhead | `tether_control_raider` anchor + 7 `wasp_swarmer`, size [8, 8], formation `ring`, clusterRadius 260, doctrine `scavenger` | `mining_belt`, `derelict_field`; tier 1+ (Ceres, Tethys, Vesta onward) | Eight hulls spring from all round a rock field (spawned up to 260 wu from its centre) and close to the Wasps' 180 wu preferred range: behind the ship you face one and seven shoot your back. Overhead, the pack and the rocks are one frame. | Box three rocks on one side and throw them across the field into the far side's Wasps. | Run for open space and the raider's rope reels you back in. |
| 1411 | **The Crossfire** | Overhead | 3 `lancer_sniper` (anchor + `archetypes: ['lancer_sniper']`), size [3, 3], formation `loose`, clusterRadius 300, minSeparation 260, doctrine `balanced` | `derelict_field`, `outlaw_zone`; tier 2+ | Three lances spawn at least 260 wu apart round the field, stand off at 280 wu and show their charge lines: overhead sees all three lines cross the room; behind the ship you see one. | Slide so one Lancer's line runs through another: they shoot each other. Or hold a rock on a line. | Stand where two lines cross. |
| 1412 | **The Brawlers** | Overhead | 2 `bruiser_brawler` (anchor + `archetypes: ['bruiser_brawler']`), size [2, 2], formation `loose`, clusterRadius 320, minSeparation 320, doctrine `balanced` | `refinery_approach`, `mining_belt`; tier 1+ | Two heavy commits (mass 70, terrain class) spawned at least 320 wu apart come from two directions: you need to see both run-ups to step out and let them meet. | Step aside at the last moment: the two Bruisers meet head-on. | Watch one Bruiser and the other flattens you on a rock. |
| 1413 | **The Long Bearing** | Behind the ship | 2 `quiet_ghost`, anchor `quiet_ghost`, size [2, 2], formation `loose`, clusterRadius 400, doctrine `balanced`; actor `faction_quiet` | `nebula_fog`, `ambush_lane`; tier 2+ | Ghosts stand off at 620 wu with 1,050 wu rails: behind the ship you see the charge glint down the nose and run straight at it; overhead at 620 the ship is a speck. | Roll the rail at the glint, close inside its band, guns on the sight. | Run sideways: the second ghost has a clean line. |
| 1414 | **The Flyby** | Behind the ship | 2 `corsair_raider`, anchor `corsair_raider`, size [2, 2], formation `wedge`, clusterRadius 200, doctrine `balanced` | `trade_lane`, `patrol_corridor`; tier 1+ | Corsairs (147 wu/s, interceptor flyby) wait on the lane ahead and make passes at 250+ wu/s closing: behind the ship you see them from 1,000 wu with a lead mark; overhead at zoom 144 a pass is on screen for half a second. | Meet the first pass nose to nose on the lead mark, roll off its burst, and turn onto the second's tail. | Turn away: they pass behind you twice. |
| 1415 | **The Jackal Run** | Behind the ship | `mine_layer_jackal` anchor + 2 `reaver_pirate`, size [3, 3], formation `column`, clusterRadius 220, doctrine `scavenger` | `ambush_lane`, `outlaw_zone`; tier 1+ | The Jackal drops mines in its wake on every pass (doctrine `mine_layer_wake`): to catch it you thread its own trail at speed, and the mines come at you down the nose. | Rope a mine out of its trail and let it go ahead of you into the Jackal. | Chase it wide of the trail and the Reavers take your tail. |

| Fight | `bark` id: line | `springBark` id: two lines |
|---|---|---|
| The Noose | `noose_tele`: "Eight of us round the rocks. Count us, courier." | `noose_spring`: "Close the ring. Nobody leaves the middle." / "Pull it tight. She can't watch all eight." |
| The Crossfire | `crossfire_tele`: "Three lances on the shelf. Pick a line." | `crossfire_spring`: "Lances hot. Cross her in the middle." / "Somebody's standing in a line. Hope it's her." |
| The Brawlers | `brawlers_tele`: "Two big lads coming. Mind your corners." | `brawlers_spring`: "Bruisers in. Flatten her on something." / "Both at once. She can't step two ways." |
| The Long Bearing | `bearing_tele`: "You're on the bearing. Lance is warm." | `bearing_spring`: "Lance up. Hold still for us." / "Second lance. Can't run at both." |
| The Flyby | `flyby_tele`: "Two Corsairs on the lane. Hope you like it head-on." | `flyby_spring`: "Pass one. Turn and burn." / "Pass two. Look her in the nose." |
| The Jackal Run | `jackal_tele`: "Jackal's laying a trail. Follow it if you're stupid." | `jackal_spring`: "Mines out. Chase me through those." / "Reavers, take her tail. I'll pave the road." |

## 4 · Calls and their tradeoffs

| Call | Tradeoff, and why this side |
|---|---|
| Two new jobs, not six: the other four seeds change existing jobs or go to their owner. | Fewer new things; in exchange no two jobs ask the same thing (three "ram or rope it off" and two "stay in the band" were already open). Variety over count. |
| Both new jobs live in Tethys, the only first-shift sector with no view pair. | Tethys gets busier; Books 1-3 of Contract 47-A pass through it, so a version-1 pilot meets both views' jobs early. |
| Both jobs reuse running machinery (the Switchyard, Gate 3's weir and Hale's fine). | Two live owners gain a dependent; in exchange no second rail system and no second scanner (one of each). |
| Fights are data-only shapes on the live ambush script, cast from live archetype numbers. | Less authored geometry than a scripted set piece; in exchange six fights cost six small files, carry no new system, and can be retuned by one number. |
| Fights spread over tiers: four meet a pilot in the first shift (tier 1), two wait for tier 2 (hours 6+). | The Long Bearing and The Crossfire are the most dangerous; saving them keeps a new kind of fight arriving after the first hours. |
| Eight cans, two Escort bodies, at most eight hostiles per fight. | Density against frame rate on an Intel laptop: every body here is touchable and lit; none is filler. |
| No view hint on any card, line or screen. | Some pilots fight the wrong view once; discovering the switch is the reward (hook 3). |

## 5 · Disagreements and changes to existing rows (the lead applies these)

**Disagreements, built on anyway.**
- The packet asks for six jobs per view; with the sector sheets there are already seven of each. This set adds two and
  reshapes two instead of adding six more of the same shapes.
- The seed "fly close under a freighter's belly" needed height, which used to exist only inside marked places. Since 22 December it works anywhere behind the ship, so the seed is open again.
  The Escort keeps the closeness in the plane: dead astern in the hauler's mass shadow.

**Changes to existing rows.**

| Row | Change |
|---|---|
| CONTENT-NYX-JOBS | In Dark Running, after "the pilot must stay between 120 and 300 wu for 75 s total (the JOBS band counter).", add: "The runner looks back: every 7 s for 1.2 s, with two blinks of its tail lamp in the second before. During a look-back the band counter pauses, and if the pilot is inside the band but more than 10° off the runner's dead-astern line (the angle between the runner's reversed heading and the runner-to-pilot vector), the counter loses 15 s (never below 0) and the runner says (comms:popup, sender 'Quiet runner'): 'Someone's in my wake.' Inside 10° its own exhaust blinds it." This makes it the Tail (sightline) instead of a second Quiet Bell (distance band). |
| CONTENT-KEPLER-JOBS | In Ceiling Freight, after "is taken (removed).", add: "The mouth takes one crate at a time: after each take it is shut for 4 s (each take fires `vfx:burst` kind 'impact' at the mouth, so the clank starts the count); a crate that comes within 50 wu of the shut mouth faster than 25 wu/s cracks (removed, counts as left: minus 110). Clerk line on the first crack (sender 'Scar Bazaar'): 'Mouth was shut. Crate wasn't.'" This makes it the Herd's rhythm problem instead of a fourth push-into-a-zone. |
| DIRECT-LIVING-WORLD | Add to its packet's seeds: "The Wake: once a game day a capital (SCN, ship_colossus) crosses Io Reach's lane at 40 wu/s; every unroped loose body within 400 wu behind it is steered toward its speed (vel eased 20 % per second), so salvage streams after it; a pilot pulls what they want out of the wake before it leaves the sector (overhead)." |
| DIRECT-TWO-VIEW-SET | Done by this brief, group `two-view-set`, ten rows: SIM-GATE-THREE-GLOBAL-POST (Gate 3's post was stored sector-local, so the live weir measured Tethys pilots against a point in Helios Prime and never weighed anyone; it becomes global, and The Escort depends on it), CONTENT-SWITCHYARD-CANS and CONTENT-ESCORT-ANN (the bodies, in `src/systems/plants/tethysViewJobs.js`), CONTENT-TETHYS-VIEW-JOBS (the two board jobs), and the six fights CONTENT-FIGHT-NOOSE, CONTENT-FIGHT-FLYBY, CONTENT-FIGHT-BRAWLERS, CONTENT-FIGHT-JACKAL-RUN, CONTENT-FIGHT-CROSSFIRE, CONTENT-FIGHT-LONG-BEARING. |
