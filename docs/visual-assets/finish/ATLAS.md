# Field atlas

Use this when a brief says “all ships”, “the other rooms”, “check its neighbours” or “compare the next case”. The IDs, gates and production routes below come from the December 28 checkout. `scope.json` is the current roll call. The last column in each table proposes a **test or an art choice**. It does not assert a problem with every item or prescribe new gameplay. Paths beginning `data/`, `render/`, `systems/` or `ui/` are under `src/`. Work across a family in one comparison. Some of the most useful examples should be left alone.

## Fifteen tools in the pilot's hands

Adventure `data/newGameDefaults.js` supplies actual fitted modules for starter_hitch, starter_mule and starter_wasp. Fresh Swarm offers Hitch, Mule and Shiv too. `SWARM_DEFAULT_HULL_ID` is a fallback. A Hornet in a developer run proves little about first impressions. See `ui/screens/crucible.js`, `ui/crucibleLaunch.js` and `data/survivalUnlocks.js`. Hornet, Drifter, Hawser, Ironback, Atlas, Pelican and Ranger appear in the unlock schedule at finished-run positions 2, 8, 13, 18, 21, 27 and 32. History and purchases can change the door. More → Hangar uses banked bounty for 14 hulls. The seven practice options are a subset. The in-run Bench has different money and fitting rules. Clearing Swarm R10 earns Saucer crossover. Trial, outline, ownership and first free Adventure issue are separate states.

Drop `ship_` on hull IDs and `engine_` on definition defaults below. Resolve the fitted drive on the actual entity. The file for Hitch is `wholeships/kestrel.glb`, Hawser uses `yard_tug.glb`, the remaining base names use `<id>_production_v1.glb` in the whole-ship selection. Match `data/ships.js` and `data/wholeShipVisualIdentity.js` to `render/partsLibrary.js`, `render/fittedGuns.js`, `render/fittedGunMotion.js` and the current package. Several fittings only appear on the player or with fitted-gun display enabled.

| Hull and ID | Default effect | Distinctive action, comparison or invitation |
|---|---|---|
| Hitch · kestrel | ion_small | Find the tow rig by its wear crescent. Keep Borrowed Time recognisable when smoking. A purchased replacement should lose the original decal. Compare the first latch and the first miss. |
| Pelican · pelican | ion_twin | Use the pair as a ruler on roll. Find the same outrigger on the intact model, on the damage seam and tumbling away after a break. Run D07. |
| Shiv · wasp | vector | Check the gap between tips on a sideways pass. Adventure fits two autocannons, opening Swarm can fit one. Strip slot 0 while preserving 1. Show the empty mount honestly. |
| Mule · mule | industrial | A ram that has repeatedly met freight. Let the pressure face take the hit. Judge confidence on a loaded launch, release and recovery. Guard rotational inertia. |
| Drifter · drifter | ion_small | Separate the hearse fitting from its load. Read the lid joint in low light. Do the different stock barrels announce two distinct hits? |
| Hornet · hornet | vector | Look aft at the two main weapons and flak. Keep the geometry between jet tracks dark enough to read the bank. Catch a lateral flick the instant thrust changes. |
| Ironback · ironback | ion_twin | The crusher should look replaceable. Give the teeth a bright contact face and the socket a dark root. Throw rock into rock with the nose across the frame. |
| Hawser · hawser | industrial | Let cable eyes explain the trawl. Watch the first loaded swing against a stationary landmark. The rotating motor and visible rope need one anchor. |
| Bastion · bastion | plasma_ring | Follow rail fire through the mixed battery. Separate fast reports from the rail kick. Keep the annular exhaust behind the breech silhouette. |
| Atlas · atlas | industrial | Park the flak sweep next to the bridge. Use a numbered service deck to suggest scale. The plates should carry similar abrasion across the entire cargo path. |
| Ranger · ranger | ion_small | Pan a narrow survey head past the dish. Check turret clearance and keep the far tip readable against a star lane. |
| Warden · warden | plasma_ring | Two beams can frame the target. Preserve the window between them and the warmed shoulder at the emitters. Distinguish this hull from a champion sharing a name. |
| Colossus · colossus | plasma_ring | One linked battery under a long bridge. Check alternating rail recoil in a full broadside and distant identity when three smaller mouths disappear. |
| Leviathan · leviathan | plasma_ring | Preserve enough quiet deck for a siege discharge to light it up. Zoom out after the shot and count which sockets survived. Avoid confusing it with Triton's deep swimmer. |
| Saucer · saucer | field_sprint | Identify the direction of a sprint by a leading compression and a trailing break. Check the intrinsic emitters, trial state and reload. Leave the ordinary gun shelf off. |

**Seven engine signatures.** `render/vfxProfiles.js` resolves from the installed engine slot and entity or drive data. A whole ship can bypass modular engine meshes. The effect still needs valid mouths. Prefer altering an existing profile, atlas phase or pressure envelope in `render/thruster/`. A small change should survive a thumbnail. Try these one at a time against [B02](FIGHT.md).

- **ion_small** — a hard blue needle with a short white pilot flame. A single luminous notch travels out when the pilot punches it.
- **ion_twin** — two separate steady cores. A common attack gives the pair authority. Let the faint edge flutter disagree.
- **vector** — an incisive chisel of light, a fine shear line on a hard bank, two pale shards at full pressure.
- **industrial** — a thick throat with a locked row of hot shock cells. A blunt flash pushes off the collar like a heavy tool biting. Keep the metal between nozzles.
- **plasma_ring** — a white inner rim and a space-blue center channel. A compressed ring moves once at ignition. Avoid an endless stack of bright hoops.
- **resonator** — check gravimetric or field-sail lookup. Bring an almost invisible branched crevasse into phase for an instant under sustained load.
- **field_sprint** — a crescent grips the hull before peeling backward. Keep the motion bound to the Saucer's real sprint and stop. An exotic drive earns an unusual shape.

Keep player thrust predominantly saturated blue and blue-white. Save violet for a hairline discontinuity deep inside the jet. Prefer a single frame of hard white spall at speed over soft ropes of gel. No visual wind-up before input response. Trace the old track through a turn and stop emitting at cutoff. Preserve other technologies' own colours. See `kestrel-production-thruster-bind`, `thruster-continuity`, `rcs-jet-mapping` and `retro-thruster-integration`.

**The fit the player was promised.** Compare poster, Rig hover, selection, launch, empty slot, damage and return on the same hull. Keep cosmetic portraits kessler, rook, voss, hale, mira, slate, drift and quinn distinct from their loadouts. Check `assets/ui/renders/hulls/manifest.json`, `ui/hullPosters.js`, `ui/swarmHullPoster.js` and `ui/shipPreviewMount.js`. The source comparison found 15 matching base GLB hashes, 45 basic views, 78 rig variants and all 42 starter gun mappings. A generic top poster on the Bench can hide a missing weapon. Compare the actual gun and fitting at launch. Exercise `ship-preview-authored-admission`, `fitted-guns`, `rig-preview`, `purchased-hull-identity` and `captured-hull-identity`.

## Swarm is the densest part of the game

The public ladder and `data/survivalArenas.js` tell different stories. Seven registrations include four retired rooms. Review the three actual routes. Use `data/swarmLadder.js` for the door, `data/swarmCourse.js` for the scripted questions and `data/swarmRoomCourses.js` for substitutions. Confirm what spawned. Ignore a supposed seventh button in a fixture. Opening Ten Wasps is the first review and the last regression test.

| Place | How it opens and what to follow | Three things to catch at speed |
|---|---|---|
| Madame Kiln's Foundry · helios_core | Starting room. `data/foundryArenaPlan.js` → `render/arenaSets/foundrySet.js` and `foundryPressMachinery.js` | One freight item crosses a light gap, one shutter changes the throw window, one piece lands and skids under its own weight. |
| Lagrange Rift · lagrange_crucible | Earn from Iron Maw. `data/lagrangeLevel.js` → `lagrangeSet.js` | Open repair rack, rim and keels make bad and good trajectories distinct. Check the R2 pulse laser, R3 railgun and a full approach toward the core. |
| Cryo Graveyard · cryo_drift | Earn by clearing R15. `data/cryoLevel.js` → `cryoSet.js` | West, middle and east channels, liner and warm wreck, pressure of the front. Compare R2 shunt, R3 beam, cold crossing and arrival at the forge. |

The open rooms share `data/swarmSpaceLevels.js` and `render/arenaSets/spaceStageSet.js`. Compare the three optics `optic_swarm_helios_fuse`, `optic_swarm_lagrange_bank` and `optic_swarm_cryo_fuse`. Cross-check `swarm-ladder`, `swarm-course-twists`, `lagrange-core-swallows`, `cryo-weather-read` and `crucible-swarm-optic`. Cinder Sluice, Storm Lattice, Asteroid Mill and the Hive have no current Swarm door. Adventure can still use family members.

### Thirty distinct questions

These are short direction notes to use with the actual round scripts. **One pass** can cover several columns or compare a mechanic shared by many rounds. Use seeded checkpoints for late material and verify the real opening independently. An eligibility list is never proof of a live spawn.

| Round | Focal action and one visual test |
|---|---|
| 1 · Ten Wasps | Spot the one throwable before the first hit. Count the first and reinforcing hull shapes. Can a novice see the catch, the first dent, payout and the surviving weapon? |
| 2 · Second Helpings | Recognise a returning lane, then see the Corsair's different mass before it opens fire. |
| 3 · Hot Potato | Track a Dart against the pilot's radial Shove. Show the instant its trajectory actually changes, including behind the ship. |
| 4 · Mind the Gap | Read a single Bruiser against a growing haul. Let the breadth of the load make the risk obvious before it snags. |
| 5 · Iron Maw | Broadside, last departing round, opening to throw. Give the player a quiet gap to take the shot. Compare Tidal Engine and Manifold Warden identities in the other rooms. |
| 6 · The Charge | A dead Bruiser becomes the heavy end. See the weight shift, slow shutter closing and real release. |
| 7 · Long Shots | Trace the sniper lane to the rock that interrupts it. Find the loose plate without a full-screen cue. |
| 8 · Breadcrumbs | The moving load crosses the mine pattern. The first broken bead and the closing lane need different timing. |
| 9 · Tug of War | Distinguish enemy pull, the player's live line and an absorbent screen. Can the player see which link will break on release? |
| 10 · Corsair Wing | Five aces should read as a formation before a crush hazard splits the composition. Count actual survivors and inspect crossover reward. |
| 11 · The Umbrella | Remove one Warden. The connected defence should peel off the actual protected ships, leaving intact opponents elsewhere. |
| 12 · Delivery | Follow one moving container through a commitment point. If it stops or changes owner, the motion cue must agree. |
| 13 · Lights Out | Preserve guidance, the companion, hostile shots and one vital silhouette. Keep the rest dark enough to be a change of rules. |
| 14 · Pinned Down | Show a pin holding the toy against the outgoing throw. A free object beside it is the explanation. |
| 15 · Mirrorjaw Foreman | Watch a gun fail and a rock work. A material-specific glance and a physical collapse should teach that lesson without extra labels. |
| 16 · Rush Hour | Follow the fastest crossing across two streams. Check the moment traffic becomes a weapon and when the path clears. |
| 17 · No Small Change | Compare screen defence against a small shot and a big thrown mass. Preserve one readable path through the volume. |
| 18 · Highway Robbery | Make the escaping thief readable among payout trails and alternating shutters. Only confirm a real loss or recovery. |
| 19 · The Law | A pilot should be able to exploit the Law's stop. Check braking jets, released load inertia and the first move after the stop. |
| 20 · The Yardmaster | Just before the change of flow, which moving part gives it away? Inspect a player carrying a load across the reversal. |
| 21 · The Wall | Make frontal rejection different from a flank hit. A slung Wasp should remain identifiable across the furnace light. |
| 22 · Chain Gang | Trace one link pulling the next. Share visual styling within the chain while reserving a separate treatment for the player's rope. |
| 23 · The Choir | Find the singer with sound off. A staggered pressure flicker should stop at the source once the connection breaks. |
| 24 · Everything Must Go | Price change, short window, crowd. Confirm the purchase visually without losing a dangerous incoming heading. |
| 25 · The Anvil | Give the fixed heavy one reliable registration against the world. Moving debris and rebounding loads prove what refuses to move. |
| 26 · The Umbrella, Again | Two defence groups. Break one and verify the other remains legible. Include first machine-family eligibility. |
| 27 · Tailgate | Follow an enemy riding freight and hit from the lane. Its local exhaust must move with the body when the support goes. |
| 28 · Black Friday | Distinguish real bonus merchandise, automatic payout and throwable cargo under furnace and crusher. One reward group should not hide a hostile shot. |
| 29 · Quiet | Let the lull be unnerving. Check for orphan warnings and hums. Then count the first simultaneous gate openings and measure the hitch. |
| 30 · The Forge Regent | The pilot feeds and dodges the furnace while fighting a capital. The machine's cadence, boss counter-window and final physical aftermath must each have a turn. |

Check **all nine substitutions per open room**. R1 rock, R10 wing exits into core or cold, R12 delivery overtaken by local force, R13 rim lights or warm wreck, R16 local traffic, R19 stopping cue, R20 reversal cue, R27 rider and firing line, R30 local feeding hazard. A Foundry line about a crate, deck flare, traffic signal or crusher can survive in the wrong room through an unrelated effect owner. Check names, geometry, sound and tutorials together.

### The cast, including unlikely guests

`data/enemies.js` → `systems/enemySpawnSpec.js` → `data/wholeShipVisualIdentity.js` and `render/partsLibrary.js`. `data/swarmMode.js`, `swarmCourseCast.js` and `systems/survivalWavePlanner.js` decide actual seats. Numbers in parentheses are earliest eligibility in the inspected data.

| Job | Shipping IDs | The first second should communicate |
|---|---|---|
| Mass | wasp_swarmer (1), choir_zealot (6) | The first breaks formation at the last instant. Find the other by its relationship to the singer. |
| Pressure | reaver_pirate (3), detonator_dart (3) | Chase versus a straight committed threat. Can I tell a live Dart from its spent shell? |
| Disruption | load_tug (4), mine_layer_jackal (8), customs_cutter (19) | Where the grab, trail of mines or stop will happen. |
| Reach | lancer_sniper (7), quiet_ghost (13) | A visible source for the long line. Let the Ghost give itself away by action. |
| Support | warden_escort (11), pd_screen_escort (17) | Who protects whom and what kind of attack can get through. |
| Elite | corsair_raider (2), patrol_lawman (19) | An ace turning out of a lane versus a patrol committing to a rule. |
| Control | tether_control_raider (9) | An invasive line with an unambiguous owner. |
| Anchor | bruiser_brawler (4), field_anchor_controller (14) | A heavy opponent that can move versus a source that pins things. |

The boss course uses `dreadnought_boss`, five `corsair_raider` aces, `mirrorjaw_foreman`, `yardmaster`, `the_anvil` and `forge_regent`. Confirm `arenaBossIdentities.js` before treating a shared chassis as a poor copy. From R35 through R100, every fifth round in order, inspect Iron Maw, Mirrorjaw Foreman, Forge Regent, Corsair Wing, The Anvil, Quiet Choir (three ghosts and controller), `brood_queen`, `brood_tendril`, `nest_carrier`, `casket_worm`, `furnace_maw`, Yardmaster, `adjudicator_44c` and `hive_hulk`. R105 repeats. Check `swarm-boss-tricks`, `swarm-brood-bosses` and `fb-120-swarm-champion-rooms`.

The two Krakens use ordinary-wave seats. Inspect `enemy_iron_kraken_colossus` at R31/79 and `enemy_iron_kraken` at R37/43/49. The raw cadence alone would give a false R7 or R55 expectation. Follow `data/ironKraken.js` into the dedicated visuals, motion, attack and wreck files in `render/`. The best recognition test may be whether the broken silhouette belongs to the attacker.

In Adventure check the legal encounter deck, especially `convoy_departure` and `trader_run` for `mule_trader`, `scissorwake_intro` in ambush, mining-belt or outlaw lanes, `kilnback_intro` at Ceres, `mothlight_intro` at Io, and `pallet_jack_intro` at Ceres/Tethys. `last_argument_passage` is externally scheduled after at least 1,200 seconds in Sker, Charon or Ashfall. Use the actual gates. Distinguish a staged meeting with `last_argument` from a chance encounter. See `data/encounters/` and `data/lastArgument.js`. Together with the table and champions these cover all 36 enemy definitions.

### The second population

Review as motion families outside the ship quota. Use `data/swarmBrood.js`, `swarmBroodLate.js`, `swarmMachine.js`, `systems/swarmBrood.js`, `render/broodPresentation.js` and `broodRemainGeometry.js`. Test birth, active threat, rejection, interrupt and remains. A single hand-authored still will miss most of this.

- Mite 1, spitter 3, spore drift 5, charger 7, lantern cyst 9, leecher 11, glassback 13, wake eel 15, bellows 17. Compare the translucent ones against hard machinery. Preserve the animal inside the optical surface. A Queen flood needs a mass read.
- Burrower 19, splitter 21, brood mother 23, remora 31, gloomcap 37, ashwisp 43, keelback 49, undertow 55, mirebulb 61, clutchstone 67 and poxsac 75. Compare attached to free, half-hidden to emerged and parent to child. Separate real children from cosmetic motes.
- Formation drone 26, sawblade 32, repair drone 38, magnet sentry 44, shield linker 52, assembler 58 and beam turret 64. Let a dangerous edge, a repair direction or an open emitter tell us the function. A dead rotor loses spin. A severed link stays off.
- Inspect all six purchased services (Smart Bomb, Orbital Lance, Turret Drop, Drone Wing, Shield Dome and Decoy) against their wheel icon, real effect and spend. Compare the seven room legendaries `domino`, `echo`, `graviton_heart`, `second_sun`, `volatile_hulls`, `bumper_walls`, `chain_feeder` and ordinary draft choices. Even a dramatic chain needs a first cause and an end.
- The eight actual bonus IDs are `full_rack`, `heavy_hands`, `dead_weight`, `magnet`, `big_bang`, `double_scrap`, `loose_cannon` and `free_forge`. A twelfth credited kill and R28 merchandise are particularly useful. Pay from `combat:rewardPaid` has its own flight animation. Never imply a rare gun sits unclaimed because a trade hold is full.

## Adventure by approach

Use `data/sectors.js`, `sectorAnchors.js`, frontier definitions and `sectorVisualProfiles.js`, then `render/sectorArrival.js`, `sectorPaletteRig.js`, `partsLibrary.js` and `ui/chart/chartScreen.js`. Choose one identifiable approach and one interaction or change of direction per family. Compare similar skies on the same screen. The inspected 24 conventional regions use ten base skies. The Bolus uses a viscera treatment. A strong silhouette seen through a shared sky can carry more local identity than a fresh painting.

All stations are included below. For compact lookup add `sector_`, `station_` and `poi_` respectively. The third column is one real chart or world lead per sector. Use `scope.json` for the others. A second landmark in the last column can be elsewhere in the same sector. Verify the actual target before shooting. These are location-specific art prompts, conditional on observation and existing gameplay.

| Sector | Stations | POI | Arrival, interruption or low-cost accent |
|---|---|---|---|
| helios_prime | helios, coalition | tutorial | On the first unassisted turn distinguish provisions, hazmat and the scrap cage from harbour scenery. A tug's lamp can briefly pick out a scuffed grab eye. |
| ceres_belt | ceres, beltout | driller | Frame the old driller against the cut. Cross to the moving workfleet, then let the far side of VIGIL vanish around a structural rib. Repeated scrape widths can make the same tool feel responsible. |
| tethys_junction | tethys, customs | blackmkt | Follow an orderly freight path into an illicit interruption. A derailed load should leave the useful lane legible. Check which cable or bracket visibly failed. |
| vesta_forge | forge, depot3, vesta_outlying_yard | freighter | Let a cold service throat cross a hot Furnace Crown. Take control during the Helios arrival frame. The Resonant Cathedral has its own place and purpose. |
| pallas_drift | drift, smuggler | ravel | Approach the Quiessence buoy, follow a signal to a decision, then find its receipt. Repeat a tiny cut-corner mark where the source can be recognised. |
| io_reach | reach, io_merc | merc | Frame the cruiser wreck from the broadside and rotate to show the true thickness of the cut. Compare the Mothlight encounter against that dark backing. |
| charon_expanse | expanse | colony | Passing the colony service barge should prepare you to recognise what is wrong at Cinder Nursery. Echo an ordinary access label on the contaminated side. |
| sker_haven | sker | bounty | Hold the crest of the throne against moving stars at idle. Look for a deliberately repeated scratch from Ceres. Leave premium material near the seat and a miserably cheap repair below. |
| veil_nebula | veil | anomaly | Keep one seam on the rock discernible as the fog closes. Only a lamp or a real active state should make the entire path apparent. |
| ashfall_reach | ashcache | boss | Approach across the ash. Place the threat against the coolest quiet gap, then turn across the bright side. A distant cinder should never read as an incoming shot. |
| nyx_march | nyx_march | nyx_cache | Cross the wind lane behind the Cut-Runner. Find which bridge section is free by its unsupported end. Inspect the actual path between colliders. |
| hyperion_cut | hyperion_cut, hyperion_claim | hyperion_driller | A caved shaft should have a mouth and a direction of collapse. Keep one clean bore wall opposite torn support brackets. |
| kepler_scar | kepler_scar | kepler_hulk | Let the liner bow resolve into floors and pressure doors. Sweep across a bent deck and follow its orientation into an exposed bay. |
| orcus_shadow | orcus_shadow | orcus_anomaly | Use the Shadow Plinth as a black reference. Watch the Last Lantern repair from the dark approach and on return. A single reflection can announce that power has returned. |
| rhea_cinder | rhea_cinder | rhea_slag | A slag hauler near a hot transfer should look heated on one side. Keep the socket face and clean cold side readable through the ashwall. |
| haumea_rift | haumea_rift | haumea_fissure | Track one opening through the crystalline layers. Where a Harp chord leaves its seat, expose a short, clean attachment scar. |
| eris_margin | eris_margin | eris_drop | Test parallax around the metronome comms array. Make its timing feel insistently manufactured. A missing matching element may explain a broken rhythm. |
| phoebe_echo | phoebe_echo | phoebe_echo | Compare the shard sphere under a moving key and backlight. A gap or offset cluster should tell depth before the light hits the material. |
| nereid_shoal | nereid, nereid_claim | nereid_wreck | Keep the Ice-Hull recognisable under the frozen material. The exit route to shore should remain visible as the keel moves. Compare it with Cryo. |
| proteus_well | proteus | proteus_stash | Orbit outside the funnel and drift back across the lip. Let the player see the gradient of danger in moving debris. Never paint a false pull on a safe lane. |
| triton_wake | triton | triton_anomaly | Hold a dark interval under the aperture monolith. A deep swimmer passing beneath the flight plane should feel enormous and unaddressed by the target UI. |
| eunomia_gulf | eunomia | eunomia_hulk | Watch the Stepwell work from both cameras. If two sockets read as one, inspect actual interaction coordinates before placing a new arrow. |
| sedna_dark | sedna | sedna_vault | The ringworld arc should dwarf a buoy then fall out of view. Follow the cadence group from working rig to sheared plate. Keep its navigation light separate from weapon colours. |
| dione_lane | dione, dione_customs | dione_relay | Pass the same relay facing each way. Compare inspection to ordinary traffic. A regular sequence of numbered collars gives speed and a reason to notice one interruption. |
| the_bolus | bolus_rib | bolus_charon_buoy | Enter through the Charon side, compare Ashfall. A membrane should move at its attachments. Use the existing cable and canal as near-depth references for the living wall. |

For the Bolus see `data/theBolus.js`, `systems/theBolus.js`, `render/bolusView.js`, `bolusCanal.js`, `bolusSilhouettes.js` and `bolusCable.js`. Compare the public routes to `bolus-play`. The sector identity capture helper only covers Helios and Ceres. The four landmark stills `landmark-driller-ceres`, `landmark-freighter-vesta`, `landmark-cut-runner-nyx` and `landmark-ice-hull-nereid` can fall back to the pilot. Verify subject and mode. Compare `helios-berth` to the real launch and `tethys-switchyard` to `tethys-switchyard-derailed`.

### Eleven places the player can change

The **site** and the nearby POI are different records. Add `world_site_` to the first column. Start at `data/worldSiteManifests.js`, `worldSiteAssetBindings.js` and `sectorWonders.js`. Follow `systems/worldSiteRuntime.js`, `worldSiteKernel.js`, `worldSiteReadiness.js`, the actual action owner, `render/worldSitePresentation.js`, `entityViewMotion.js`, `worldObjectPicking.js` and `ui/worldSiteMapLayer.js`. Check the approach, cold state, first legal change, in-between state, last operation, return and restore. Mark permission, physical reach and visual clarity separately. The six wonders share an amber-to-mint status treatment. Giving every stage a new mesh would miss the opportunity to show **what just moved**.

| Resolver | Staged action | Read that must change |
|---|---|---|
| helios_relay | Approach the compact Recovery Relay. Find core, coupler, brace, cradle, coil and beacon. | Indicate the local part receiving work. Six close centres can visually collapse into a single marker. |
| ceres_cinder_sluice | Repair regulator, cut clamp, deliver ballast. | The place that opened should receive the object. Keep the nearby flare rack independent. |
| ceres_second_measure | Inspect long plate, crossbeam, keel, five proxies and the moving clamp cycle. | While steel slides, the cut, socket and hit surface stay in agreement. |
| wreck_cathedral | Dark, stabilised, opened and archived. Seven components and seven proxies. | Preserve the chase corridor, clock and box. A lamp passes behind a rib. Return to the same place in a later state. |
| charon_cinder_nursery | First discover at the proper range. Check five stages on a shared barge. | Power bus, relay, box, cyst. A lit panel by itself cannot tell us which body was removed. |
| nyx_unwritten_bridge | Cut and release two spans under crosswind. | An unsupported crossbeam and a long plate leave visibly different holes. Check nearby Cut-Runner geometry. |
| orcus_last_lantern | Supply power, focus, then light. | A dim filament deep in the housing, a moving aperture and a useful local wash can be three distinct answers. |
| rhea_red_sun_engine | Repair the bleed valve. Cut hot core. Transfer to the cold socket. | Carry the heat with the part. The final socket and the empty original answer the same question from opposite sides. |
| haumea_glass_harp | Release keel, crossbeam and long plate. | Count the remaining tensions in silhouette, then feel the last release as an absence. Preserve the real fissure interaction. |
| nereid_ship_in_ice | Release the keel and tow it into the shore cradle. | The warm attachment and fresh cold cut must stay readable against the separate Ice-Hull. |
| eunomia_stepwell | Extract and seat port, then starboard. | At one initial seed the two extraction points coincided, as did the receivers. Check reach, solid neighbour and cancellation before trying to distinguish them artistically. |

`sector-wonders-4242` places payloads directly. Use `world-site-operation-reachability`, `world-site-fixture-picking`, `world-site-persistence`, `world-site-render-admission` and a real tow for the suspect arrangement. See also `data/adventureArenaSites.js`. The five family echoes are Foundry at Vesta Forge, Lagrange at the Coalition station, Cryo at Vesta slag, Cinder at the Ceres Sluice and Storm at the Helios Relay. Read a real encounter separately from the Swarm arena.

## Nine small discoveries that stills can conceal

Use one or two when the camera is already there. The aim is to make a repeated action feel inhabited.

1. **A traveller underneath.** In Triton, `systems/plants/pl96SomethingBig.js` and `render/adventurePropStories.js`. Natural window `floor(simTime / 300) % 3 = 1`. Slow to ≤16 world units/s near UNKNOWN MASS. Let the upper ridge catch the light while the underside almost disappears. Check `plants:pl96:passedClose`.
2. **Someone has been here.** `systems/plants/pl16TwelvePointFour.js`. Compare the 12.4 scratch at Ceres (−1520, 1340) and Sker (−1380, −1520). Keep the cuts identical, change only the light. An observant pilot should recognise the same hand.
3. **A tank has a past.** `render/berthTank.js`, `berthTankGeometry.js`, `ordnanceMotionPresentation.js`. Carry a chipped paint stripe across the cradle and the surviving foot. Check full, damaged and blown. The last state should still be seated.
4. **Shift work.** `render/stationSideEventVfx.js`, `render/vfx/stationOperationVfx.js`, `render/infrastructureMotion.js`. Compare hauler, patrol, tractor, drone, sweep and quiet dock. Rebase the camera. Even with reduced motion the paint on the business end should predict the reach.
5. **Other people's wars.** `render/farPlaneLife.js`. Compare distant mining or combat with an identical nearby action. Softer distant beam ends should let a sharp threat cross without ambiguity. Test pool sleep and return.
6. **Light stays in the room.** `render/nocturne/wreckLightField.js`. Carry a threshold stripe across the frame at VIGIL and at the Cryo infirmary. Verify the pool stays with its room through rebase, step-out and return.
7. **Somebody got out.** `render/vfx/survivorEjectRead.js`. Watch the short burn and longer cold vent of `survivorPod:ejected`. Find the escape direction on the fading edge of the kill flash. Check that Continue cannot relaunch the pod.
8. **A decision leaves a receipt.** `ui/signalInvestigationPrompt.js`, `ui/recoveryEncounterPrompt.js`, `ui/promptDeck.js`. Track `signal:scanResults` through investigation. Compare a Pallas cache choice to the resulting message. Retain the noun and a tiny clipped-corner glyph when the buttons disappear.
9. **The lights come back on.** `ui/runtimeFailurePresenter.js`. Stage `runtime-reconnecting`, `runtime-failure` and `startup-failed`. A quiet waiting plate and a single hard keyline for the actionable state. Keep the copy fallback selectable at large text. No deliberate live outage.
