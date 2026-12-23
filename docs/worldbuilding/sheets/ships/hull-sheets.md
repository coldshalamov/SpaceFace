# Hull sheets · fifteen hulls and three dream hulls

**What the player gets.** Every hull in the shop is wanted for one thing only it does, looks like who built it, shows that thing
on the hull at fight distance, and says so in one clerk's line on its shop card. Three dream hulls, built only in the pilot's own
yard, each open a new way to play at hours 12, 20 and 32.

**Touches.** `src/data/ships.js` (a `signature` block, `shopLine`, `signatureLine` per hull), the system that owns each verb (named
per hull below), `src/ui/station/screens/shipworks.js` (the card line), the hull's Forge script under `tools/blender/forge/ships/`.
**Check in play.** Buy a hull at Helios, Tethys or the Forge Foundry, read its card, undock, and do its verb once with keys the pilot
already knows. Director DIRECT-HULL-SHEETS, 20 December 2026. Jobs: group `hull-sheets` in `plans/first-hour/fh2-jobs.json`.

## 1 · The calls and what each one costs

| Call | Tradeoff, and why this side |
|---|---|
| A signature bends a verb the pilot already has (Rope, let-go, ram, guns, Pull, thrust). No new key on any hull. | Fewer "wow, a new button" moments; in exchange every rule works on keyboard, pad and touch on day one, and a pilot discovers it by doing the thing they always do. Teaching is the hull's maker on the radio (PLAY-HULL-ROLLOUT), one line, once. |
| One rule per hull, stated as a verb a pilot can say. Numbers ride the verb, never replace it. | "+20 % damage" hulls are cheaper to build and are what the build map calls *a number going up*. Each rule below changes what the pilot does next. |
| The rule shows as **one big shape or one lamp** at fight distance. The pilot is about 50 px long in a Foundry frame (live frame 02, 6d0a22e80e) and about 150 px in Helios (frame 05). | No greeble. A part that does not read at 50 px is cut. Costs some modelling detail; buys a hull a spectator can name. |
| The Hitch, Pelican, Shiv (today's Wasp) and Hawser rules are CONTENT-HULL-VERBS's; this sheet builds on them unchanged. | — |
| Rules apply to the player's hull only. NPCs flying the same hull keep today's behaviour. | NPC Atlases do not haul at full speed. Keeps Adventure traffic replays still and the AI unchanged; the rule is the pilot's reason to buy. |
| Same numbers in Swarm and Adventure. Every hull but the Saucer and the Anvil (each earned by a Swarm round) is pickable at the Swarm door, the Loom and the Tally included. | Some rules (Ironback, Atlas) shine more with Adventure's big rocks; each still does its thing in the Foundry. |
| Three dream hulls are parts-only: no credit price, built from the claim's goods. | A pilot without a working claim never flies them. That is the point: the yard is how a pilot affords the ship they want (build map, the yard). |

## 2 · How a rule lives in the code (one system, for all eighteen)

Each hull row in `src/data/ships.js` carries:

```js
signature: Object.freeze({ verb: 'Bowl', bowl: true }),   // verb: one word the sheet uses; then the rule's own numbers
shopLine: 'Hits like a debt. Hauls like a mule.',           // the clerk's line on the shop card, under ten words
signatureLine: "Point her at it. She'll argue later.",       // the maker on the radio at first undock, eight words or fewer
```

`computeDerivedStats` (`src/systems/ships.js`, the `return {` at :1778) passes it on as `signature: shipDef.signature || null`
(the frozen authored object, read-only, like `propulsion`). Each owning system reads `player.data.derived.signature` and checks
its own key (`signature.bowl`, `signature.reachMult` …). No system compares a hull id. A rule is the player's only: read it where
`entity.id === state.playerId`.

The `signature` value per hull, exactly (the job that writes each reader is named; Saucer and the four CONTENT-HULL-VERBS hulls are already owned):

| Hull (id) | `signature` | Reader |
|---|---|---|
| Hitch (`ship_kestrel`) | `{ verb: 'Reel', reelRateMult: 1.5, latchKickMult: 2 }` | CONTENT-HULL-VERBS |
| Pelican | `{ verb: 'Drop', podDrop: true }` | CONTENT-HULL-VERBS |
| Shiv (`ship_wasp`) | `{ verb: 'Burn', burnDurS: 1.5, burnCdS: 6, burnTopSpeedPct: 0.4, lockThrust: true }` | CONTENT-HULL-VERBS |
| Mule | `{ verb: 'Bowl', bowl: true }` | PLAY-HULL-BOWL |
| Drifter | `{ verb: 'Spike', bowLock: { maxMass: 144, lockLength: 22, snapSpeed: 180 } }` | PLAY-HULL-SPIKE |
| Hornet | `{ verb: 'Fling', launchMult: 1.8, letGoBoost: 40 }` | PLAY-HULL-FLING |
| Ironback | `{ verb: 'Chip', chip: { minSpeed: 40, minMass: 30, share: 0.15, minBite: 6, maxBite: 40, speed: 220, rearmS: 0.5 } }` | PLAY-HULL-CHIP |
| Hawser | `{ verb: 'Two lines', lines: 2 }` | CONTENT-HULL-VERBS |
| Bastion | `{ verb: 'Dig in', digIn: { plantSpeed: 15, liftSpeed: 25, plantS: 1.0, fireRateMult: 1.6 } }` | PLAY-HULL-DIG-IN |
| Atlas | `{ verb: 'Haul', haul: { maxMult: 5 } }` | PLAY-HULL-HAUL |
| Ranger | `{ verb: 'Reach', reachMult: 1.6 }` | PLAY-HULL-REACH |
| Bailiff (`ship_warden`) | `{ verb: 'Seize', seize: true }` | PLAY-HULL-SEIZE |
| Colossus | `{ verb: 'Feed', bowLock: { maxMass: 400, lockLength: 22, snapSpeed: 260 }, feed: { launchSpeed: 900, recoilShare: 0.25 } }` | PLAY-HULL-SPIKE (lock), PLAY-HULL-FEED (fire) |
| Leviathan | `{ verb: 'Gather', pullRadiusMult: 2 }` | PLAY-HULL-GATHER |
| Saucer | `{ verb: 'Stop dead' }` | built (`saucerVelocity`) |
| Loom (`ship_loom`) | `{ verb: 'Tie', ties: 4 }` | PLAY-LOOM-TIES |
| Anvil (`ship_anvil`) | `{ verb: 'Wind', reelRateMult: 3, launchToLoad: true }` | PLAY-ANVIL-WIND |
| Tally (`ship_tally`) | `{ verb: 'Accrete', accrete: { maxMass: 40, maxSpeed: 80, maxBodies: 12, shedSpeed: 260 } }` | PLAY-TALLY-ACCRETE |

## 3 · The fifteen

Prices are today's (`docs/systems/ships.md` §3). The hour is when a pilot on the ordinary route has the money, from
`ECONOMY_MODEL.phases` (6,000 cr/h to hour 2, 10,000 to hour 6, 18,000 to hour 12, 30,000 to hour 20, 48,000 to hour 30) with the
previous hull sold at half price; a working claim (CONTENT-WORKS-FEED-SHIPS) takes a third off hulls above 28,000 and pulls each
hour about a quarter earlier. Fight distance is the 60° chase at 144 WU.

### 3.1 Hitch · T0 · free at Helios · hour 0
- **Fantasy.** A tug that thinks it is a fighter.
- **Builder.** The Pit's survey slip, the repossessed "Borrowed Time" line Helios still keeps on its own slip. A long conical pressure hull on a drum drive, armoured shoulder sponsons, DIE LAUGHING stencilled on the port plate. Shape language: round pressure vessel, bolted-on armour, everything a little too big for the frame.
- **Rule · Reel.** The Rope reels half again as fast and the latch kick is twice as strong (built).
- **Shows it.** A fat Rope drum on the spine behind the canopy, gunmetal with two cyan-lit flanges: the brightest lamp on the hull.
- **Silhouette at fight distance.** A cone with two shoulders and a bright bump on its back.
- **Fittings that show.** Winch drum (dorsal), mining head (chin), twin bow barrels.
- **Damage reads.** The salvage-green repair pod on the port shoulder goes first, then the radiator combs strip off.
- **Engine.** A rattling drum note: reaction drive with a loose bearing tick under it.
- **Shop card.** "Pulls anything. Complains about nothing."
- **Maker on the radio.** "Short Rope, strong pull."

### 3.2 Pelican · T1 · 12,000 at Helios (15,000 elsewhere) · hour 1
- **Fantasy.** A rock-eating barge that drops its own cargo on your head.
- **Builder.** Drift Miners Collective, Vesta belt yards. Ivory body, safety-orange bill, everything rounded for ore to slide off.
- **Rule · Drop.** Cargo pods come off one at a time as bodies: a weight to rope, a wedge, bait (CONTENT-HULL-VERBS).
- **Shows it.** Eight orange-capped pods racked down the pouch flanks (FX-LOAD-SHOWS builds the racks); a dropped pod leaves a dark empty cradle.
- **Silhouette.** A long orange bill ahead of a round body.
- **Fittings that show.** Twin mining heads in the bill, pod racks, one turret ring on the back.
- **Damage reads.** The bill's upper mandible cracks and hangs open; amber cutter lamp flickers.
- **Engine.** Low, chugging, two drives slightly out of step.
- **Shop card.** "Swallows rock. Drops pods. Smells of both."
- **Maker on the radio.** "Mouth open. Feed her rocks."

### 3.3 Shiv (today's Wasp) · T1 · 28,000 · hour 3 to 4
- **Name.** The player's Wasp becomes the **Shiv** (owner ruling 12-08: the player Wasp gets a new display name; id `ship_wasp` stays). Prison slang for a homemade blade, and never confused with the Wasp packs the pilot fights.
- **Fantasy.** The knife you were not supposed to have.
- **Builder.** Concord patrol surplus, stripped. Graphite arrow between two stinger nacelles, cyan strips down the nacelles.
- **Rule · Burn.** A 1.5 s afterburner on a 6 s cooldown (CONTENT-HULL-VERBS). (ships.md's "no-collision dash" is dropped: the break roll already owns passing through danger.)
- **Shows it.** One fat burner can between the nacelle roots, hazard band round its mouth, glowing white-hot while it burns.
- **Silhouette.** A dark arrowhead with two long prongs.
- **Fittings that show.** Two stinger guns, the burner can, a sensor mast stub.
- **Damage reads.** A nacelle tip shears off; the cyan strip on that side goes dark.
- **Engine.** A thin hot whine that cracks into a roar on the burn.
- **Shop card.** "Nothing in the hold. Everything in the burner."
- **Maker on the radio.** "Light. Mean. Don't look back."

### 3.4 Mule · T1 · 32,000, Tethys only · hour 4 (also a starter)
- **Fantasy.** The freight hauler that wins fights by refusing to stop.
- **Builder.** Meridian Trade Syndicate freight slips at Tethys. Narrow olive spine, blunt cab, two strapped saddle-pods. Shape language: square, strapped, dependable.
- **Rule · Bowl.** Whatever the Mule rams leaves as a thrown body for 4 s: it hits the next thing like a thrown rock, with every Swarm card trait a throw carries. Ram a Wasp into its pack.
- **Shows it.** A riveted kick-plate across the whole front of the cab with two hazard chevrons and two white prow lamps.
- **Silhouette.** A short bar with two fat side bags and a flat front.
- **Fittings that show.** Kick-plate, rear flak turret ring, saddle-pod cargo.
- **Damage reads.** A saddle-pod strap snaps and the pod hangs askew.
- **Engine.** A diesel bark, low and uneven, louder on the dash.
- **Shop card.** "Hits like a debt. Hauls like a mule."
- **Maker on the radio.** "Point her at it. She'll argue later."

### 3.5 Drifter · T2 · 68,000 · hour 7
- **Fantasy.** The frontier ship that wears a rock for a helmet.
- **Builder.** Free Frontier homesteaders. Lopsided weathered-teal hull, cockpit to port, gun arm to port, cargo bay to starboard, plates patched in seven paints.
- **Rule · Spike.** Reel a roped body all the way in (line at or under 22 WU) and, if it weighs up to three Drifters (144 t), it locks onto the drill spike: it rides the nose as a shield and a battering ram until F lets it go with the ordinary launch. A collision at 180 wu/s or more snaps it off. The lock is a spring on both bodies, so a heavy rock slows the Drifter honestly (R12).
- **Shows it.** The chin drill becomes a lance reaching 2.4 m further past the nose, with three hazard-yellow jaw teeth at its root and an amber lamp on the drill bracket.
- **Silhouette.** A crooked hull with a needle out front; with a rock on, a rock with a ship behind it.
- **Fittings that show.** Port twin turret, starboard cargo bay, the spike.
- **Damage reads.** Patch plates peel first, showing bare metal beneath.
- **Engine.** Two drives in different keys, a frontier hum with a cough.
- **Shop card.** "Seven owners. Seven paint jobs. One spike."
- **Maker on the radio.** "Every plate's a story. Add yours."

### 3.6 Hornet · T2 · 78,000, Strike Craft licence · hour 8 · the Swarm default
- **Fantasy.** The interceptor that uses the Rope as a slingshot for itself.
- **Builder.** Concord strike wings. Yellow-jacket livery, needle nose, swept delta, two close-coupled hot drives.
- **Rule · Fling.** The let-go launch is 1.8 times what any other hull gets, and letting go of a loaded line refunds 40 boost. Swing, let go, gone. (Named Fling, not Slingshot: the Rope already has a `slingshot` state for any fast release.)
- **Shows it.** A hazard-yellow launch collar with a black ring and a cyan cap lamp on the spine behind the canopy.
- **Silhouette.** A yellow arrowhead with a black stripe.
- **Fittings that show.** Twin wing guns, a dorsal turret ring, the collar.
- **Damage reads.** The black spine stripe splits; one drive gutters orange.
- **Engine.** A gravimetric hum that rises a fifth on boost.
- **Shop card.** "Lets go fast. Leaves faster."
- **Maker on the radio.** "Let go late. She does the rest."

### 3.7 Ironback · T2 · 78,000 at the Forge Foundry · hour 8
- **Fantasy.** An armoured beetle that turns a rock field into ammunition.
- **Builder.** Drift Miners Collective, Forge Foundry. Overlapping iron carapace, oxide-red mandible hoods, two toothed grinder drums held forward.
- **Rule · Chip.** Ram a rock of 30 t or more at 40 wu/s or more and the drums bite a chunk off it: 15 % of the rock's mass (6 to 40 t) flies out of the far side at 220 wu/s as a thrown body. The same rock can be bitten again after 0.5 s.
- **Shows it.** The two grinder drums and the amber cutting lamp between them (already on the model). No art job.
- **Silhouette.** A broad oval shell with two jaws.
- **Fittings that show.** Four mining heads in the jaws, a turret ring on the shell, ore pods under the last plate.
- **Damage reads.** Carapace plates lift at their edges; the dorsal seam glows.
- **Engine.** A pulse-plate thump, slow, felt more than heard.
- **Shop card.** "Rams a rock, keeps the change."
- **Maker on the radio.** "She chews. You collect."

### 3.8 Hawser · T2 · 72,000 at the Forge Foundry (85,000 book) · hour 7
- **Fantasy.** The yard tug that tows two things at once.
- **Builder.** Forge Foundry yard works. Hammerhead push-bumper, stubby lit cab, a massive twin-drive block. Rust orange, graphite, hazard yellow.
- **Rule · Two lines.** Tows two bodies on two lines (CONTENT-HULL-VERBS).
- **Shows it.** Two winch drums side by side between the drives, each with its own lit fairlead.
- **Silhouette.** A T: wide bumper, thin neck, fat block.
- **Fittings that show.** Twin winches, turret ring on the cab, push-bumper.
- **Damage reads.** The rubber bumper tears and flaps.
- **Engine.** A torch roar with a winch ratchet over it.
- **Shop card.** "Two winches. Twice the trouble, half the trips."
- **Maker on the radio.** "She tows what you can't."

### 3.9 Bastion · T3 · 220,000, Warship licence · hour 14
- **Fantasy.** A warship that digs in and makes the lane hers.
- **Builder.** Concord warship yards. Stacked chamfered slate slabs, two twin turrets forward, stepped bridge.
- **Rule · Dig in.** Hold under 15 wu/s for 1.0 s and the Bastion plants: every gun fires 1.6 times as fast. Above 25 wu/s it unplants at once.
- **Shows it.** Four hazard-footed landing jacks standing out past the hull corners and one big amber lamp on the bridge roof. Being planted reads as the guns' faster rhythm.
- **Silhouette.** A long slab arrowhead with two round turret humps.
- **Fittings that show.** Four turret rings (two side), the jacks, a shield emitter on the bridge.
- **Damage reads.** Side armour belts buckle outward; a turret jams askew.
- **Engine.** A gravimetric drone and a hydraulic thunk when she plants.
- **Shop card.** "Parks and shoots. Moving costs extra."
- **Maker on the radio.** "Plant her and nobody passes."

### 3.10 Atlas · T3 · 240,000, Tethys only · hour 15
- **Fantasy.** The hauler that drags anything at full speed.
- **Builder.** Meridian Trade Syndicate, Tethys. A long navy spine with container stacks in clamp frames, an orange gantry crane across them.
- **Rule · Haul.** While the Rope is taut, the Atlas's forward drive scales with what it tows (1 plus the load's mass over the Atlas's, up to 5 times), so a load up to four Atlases heavy does not slow it. Top speed is unchanged. (ships.md's "second Rope mount" is dropped: the Hawser already tows two.)
- **Shows it.** A hazard-striped tow bitt between the upper drive nozzles, with the Rope socket on it.
- **Silhouette.** A long bar with a crossbar crane.
- **Fittings that show.** Six container stacks, the crane, a rear turret ring.
- **Damage reads.** A container stack spills one box.
- **Engine.** Deep reaction rumble with a freight-train clank under load.
- **Shop card.** "Drags the lot at full speed. Bills by weight."
- **Maker on the radio.** "Hook anything. She won't slow."

### 3.11 Ranger · T3 · 195,000, Long-range Survey · hour 13
- **Fantasy.** The explorer whose Rope reaches what nobody else can.
- **Builder.** Archive survey crews. Slender forest-green dart, a sensor spear out front, ivory endurance pods and a survey dish.
- **Rule · Reach.** The Rope reaches 1.6 times as far (390 WU becomes 624).
- **Shows it.** Two cyan lamp rings on the sensor spear, the brightest lights on the hull.
- **Silhouette.** A thin dart with a very long needle.
- **Fittings that show.** Survey dish, two wing turret rings, the spear.
- **Damage reads.** The spear bends; its cyan lamps go out tip first.
- **Engine.** A field-sail shimmer, almost silent.
- **Shop card.** "Long reach. Long nose. Long way home."
- **Maker on the radio.** "Reach first. Ask after."

### 3.12 Bailiff (today's Warden) · T4 · 340,000, Capital Weapons · hour 18
- **Name.** The player Warden becomes the **Bailiff** (the Swarm Warden is an enemy with shield wings; one name for each thing). A bailiff seizes property; the Directorate builds them.
- **Fantasy.** The gunship that comes to collect.
- **Builder.** Helix Directorate. Navy armour, gold trim, pointed ram bow, four triple turrets down the centreline.
- **Rule · Seize.** Anything on the Bailiff's Rope cannot fire. Rope an enemy gunship and it is a silent shield.
- **Shows it.** Gold writ-clamp jaws at the ram bow and a gold band across the bow.
- **Silhouette.** A long dark spear lined with turrets.
- **Fittings that show.** Four turret rings, eight secondary barrels, the writ clamp.
- **Damage reads.** Gold trim chips to bare steel; the bridge tower lights go out deck by deck.
- **Engine.** A gravimetric choir, two notes a fourth apart.
- **Shop card.** "What it ropes is seized. Paperwork to follow."
- **Maker on the radio.** "Rope it. It's evidence now."

### 3.13 Colossus · T4 · 420,000, Capital Hulls · hour 21 (hour 17 with parts)
- **Fantasy.** A battlecruiser that fires whatever you feed it.
- **Builder.** Concord capital yard. A hammerhead bow, a long neck with a spinal cannon ringed in crimson coils, four drive drums.
- **Rule · Feed.** Reel a roped body up to 400 t into the bow (line at or under 22 WU) and it locks in the breech (the Drifter's spike lock). The next press of fire launches it from the bore at 900 wu/s as a thrown body; the Colossus kicks back a quarter of the shot's push.
- **Shows it.** Breech jaws at the centre of the hammerhead around the glowing bore.
- **Silhouette.** A T with a red-ringed spine.
- **Fittings that show.** Five turret rings, the spinal coils, the breech.
- **Damage reads.** A coil ring blows dark; the hammer's edge plates fold back.
- **Engine.** A torch roar with a rising capacitor whine while something sits in the breech.
- **Shop card.** "Fires whatever you feed it. Rocks preferred."
- **Maker on the radio.** "Feed the gun. Anything fits."

### 3.14 Leviathan · T5 · 720,000, Flagship Command · hour 28
- **Fantasy.** A flagship the fight falls toward.
- **Builder.** Helix Directorate flagship works. Black-blue hull, a lit flight deck, a stepped ivory cathedral tower.
- **Rule · Gather.** Its Pull reaches twice as far (ships.md §4).
- **Shows it.** Six ivory vanes fanned round the tower base, each tipped with a cyan lamp.
- **Silhouette.** A long body with a tall bright tower and broad wings.
- **Fittings that show.** Seven turret rings, the vanes, hangar lights.
- **Damage reads.** Hangar lights fail in a running sequence; a wing nacelle goes dark.
- **Engine.** A cathedral organ drone, two octaves, barely moving.
- **Shop card.** "The room comes to it. So does the bill."
- **Maker on the radio.** "Everything drifts toward her. Let it."

### 3.15 Saucer · T5 · earned by clearing Swarm round 30, then 1,500,000 · hour any (earn) / 40 (credits)
- **Fantasy.** It does not obey your momentum. It obeys you.
- **Builder.** Nobody admits it. Lit-rim gunmetal disc, no nose, no tail.
- **Rule · Stop dead.** Velocity-command flight (built: `saucerVelocity`). A stopped Saucer leaves its load swinging at full speed: the best sling pivot in the game. No new job.
- **Shows it.** The unbroken chain of cyan rim lamps (built).
- **Silhouette.** A circle.
- **Fittings that show.** Three built-in turrets, rim lamps.
- **Damage reads.** Rim lamps go out one arc at a time.
- **Engine.** No drive note. A low field hum and a click when it stops.
- **Shop card.** "Stops on a coin. Nobody knows whose."
- **Maker on the radio.** "Don't ask who built her."

## 4 · The ladder

| From | Next | What the pilot gives up |
|---|---|---|
| Hitch | Pelican (belt), Shiv (fight), Mule (freight and ram), Hawser (tug) | Pelican: speed and the bow guns' reach. Shiv: the hold and the drill. Mule: the turn. Hawser: any dogfight. |
| Pelican | Ironback, Drifter | Ironback: the dash. Drifter: the second mining head. |
| Shiv | Hornet, Drifter | Hornet: nothing but money; it is the Shiv grown up. Drifter: the burner. |
| Mule | Bastion, Atlas | Bastion: the ram. Atlas: the turn, for good. |
| Drifter | Bastion, Ranger, Atlas | Each gives up the spike and the career hinge for one specialism. |
| Hornet | Bastion, Bailiff | The fling, for guns. |
| Ironback | Atlas, Ranger | The chip, for haul or reach. |
| Hawser | Atlas, Ironback | The second line. |
| Bastion / Ranger | Bailiff, Colossus; Ranger also the Loom | Speed. |
| Bailiff | Colossus, Leviathan | Seize, for feed or gather. |
| Colossus | Leviathan | The breech. |
| Atlas | Colossus, Leviathan; also the Anvil | Haul. |
| any T3 with a claim | Loom (hour 12), Anvil (hour 20), Tally (hour 32) | Credits for yard goods. |

The existing `roleSpec.upgradeAdjacency` graph already says all of this except one edge: the Hitch adds `ship_hawser`.

## 5 · Three dream hulls (parts only, built at the pilot's yard)

Yard goods are existing commodities: Hull Plate `cmdty_comp_hullplate`, Composite Alloys `cmdty_alloys`, Machine Control Unit
`cmdty_control_unit`, Refined Metals `cmdty_refined_metals`. No credit price; the bill plus a yard fee in credits.

| | Loom | Anvil | Tally |
|---|---|---|---|
| Hour | 12 | 20 | 32 |
| Fantasy | Ties two things that never met. | It is the anchor; the fight swings round it. | A junk planet that grows as it fights. |
| Builder | Pilot-built from Archive survey drawings of a gate loom; violet-and-bone cradle frame, two Rope heads on outrigger arms. | The Pit's own Anvil, from the pattern a pilot earns by felling it (Swarm round 25), cast at the pilot's yard: a squat smith's anvil with a horn forward and a drive block bolted to its heel. | Pitborn junk-yard build: a riveted ball of a hull covered in tally marks, clamp hooks all over. |
| Rule | **Tie.** The Loom's F is always the Twin Bridle press: F on A, then F on B within 2 s ties A to B, and the Loom flies free. Up to four ties stand at once; a fifth drops the oldest. Each tie breaks the way a bridle already breaks. Tie a gunship to a rock and it is moored; tie two gunships and they fight their own leash. The Loom does not tow. | **Wind.** Mass 2,400 t: nothing it rams or ropes moves it, so everything on its Rope swings round it. It reels three times as fast, and a load reeled in spins faster (real angular momentum). On let-go the launch goes to the load, not the Anvil. | **Accrete.** A body up to 40 t that touches it under 80 wu/s sticks (up to 12), riding the hull, so it takes the shots on that side and its weight is felt. A dash sheds them all outward at 260 wu/s as thrown bodies. |
| Shows it | Two outrigger Rope heads, port and starboard, each with a violet lamp; a lit cable spool between. | The horn and the chain hook at the heel. | Clamp hooks; stuck bodies are the picture. |
| Bill + fee | Plate 40, Alloys 24, Control Units 6 + 60,000 cr | Plate 120, Refined Metals 80, Control Units 10 + 150,000 cr, and the Anvil earned in Swarm | Plate 200, Alloys 60, Control Units 16 + 250,000 cr |
| Stats | T3 · hull 420 · shield 300 · mass 40 · handling 1.25 · drive reaction M | T4 · hull 4,000 · shield 600 · mass 2,400 · handling 0.3 · drive torch XL | T4 · hull 900 · shield 200 · mass 90 · handling 0.8 · drive pulse plate M |
| Shop card | "Ties two things that never met." | "Doesn't move. Everything else does." | "Keeps everything it touches. Count it." |
| Maker on the radio | "Tie it off. Walk away." | "You don't swing. They do." | "Every hull counts. Add yours." |

## 6 · Notes for rows that already own a part of this

- **FX-LOAD-SHOWS** (visible fittings): use the "Fittings that show" line of each sheet as the part set per hull, in that order of priority. The Pelican's eight pods are the Drop rule's picture: a dropped pod empties its cradle.
- **FX-DAMAGE-SHOWS**: the "Damage reads" line names each hull's first part to go at the 70 % stage.
- **FX-ROOM-SOUND-IDENTITY / FX-VERB-SOUNDS-WHOLE**: the "Engine" line is the per-hull character inside the drive family (`ENGINE_FAMILY_AUDIO`, `src/audio/elementaryVoices.js:304`).
- **DIRECT-YARD-LADDER / CONTENT-WORKS-FEED-SHIPS**: the yard's prize hulls are the three dream hulls in §5, with these bills. Their own rows (CONTENT-LOOM-HULL, CONTENT-ANVIL-HULL, CONTENT-TALLY-HULL) mark them parts-only; the Colossus and the Leviathan keep a credit price and take the ordinary one-third-off bill.

## 7 · Changes to existing rows (the lead applies)

- **CONTENT-HULL-VERBS.** Write its four rules as the `signature` block in §2 (`signature: { verb: 'Reel', reelRateMult: 1.5, latchKickMult: 2 }`, `{ verb: 'Drop', podDrop: true }`, `{ verb: 'Burn', burnDurS: 1.5, burnCdS: 6, burnTopSpeedPct: 0.4, lockThrust: true }`, `{ verb: 'Two lines', lines: 2 }`) and add the one pass-through `signature: shipDef.signature || null` to the `computeDerivedStats` return (`src/systems/ships.js:1778`). Its systems read `player.data.derived.signature`. The Wasp rule is the afterburner, not ships.md's no-collision dash.
- **CONTENT-HULL-VERBS** (card line). Its "each rule is one line on the ship's shop card" is the `shopLine` field written by CONTENT-HULL-SIGNATURES from §3; CONTENT-HULL-VERBS writes no shop card text of its own.
- **CONTENT-HULL-VERBS** (art). Its "shown by something on the hull" is built by FX-HITCH-DRUM, FX-SHIV-BURNER, FX-HAWSER-TWIN-WINCH and FX-LOAD-SHOWS (the Pelican's pod racks); the row itself does no Forge work.
- **PLAY-HULL-ROLLOUT.** No change: it reads `signatureLine`, and CONTENT-HULL-SIGNATURES gives every hull one.
- **CONTENT-WORKS-FEED-SHIPS** item 3: "the two largest hulls can only be built with parts" becomes "no existing hull is parts-only; build the parts-only mechanism (a hull row with a bill and no credit price) and leave it unused: the three dream hulls in docs/worldbuilding/sheets/ships/hull-sheets.md §5 use it when their rows land". Every hull above 28,000 cr still takes the one-third-off bill. Field names on a ship row: `partsBill: { <commodity id>: <count> }` for the goods, and for a parts-only hull `partsOnly: true` with `yardFee: <credits>` (price 0). The dream-hull rows write these names.
- **FX-LOAD-SHOWS**, **FX-DAMAGE-SHOWS**: add this file to their brief and read §6.

## 8 · Disagreements, each built on the call anyway

- ships.md §4 gives the Atlas a second Rope mount; the Hawser already tows two (CONTENT-HULL-VERBS), so the Atlas hauls instead.
- ships.md §4 gives the Ironback "more outward collision damage"; a number is the weakest kind of rule, so the Ironback bites rocks into ammunition instead.
- The 12-08 ruling renames only the Wasp. The player Warden shares a name with the Swarm's shield-wing Warden, so it is renamed too (the Bailiff).
- The dream hull "Anvil" shares a name with the Pit boss on purpose: it is the same thing, cast from that boss's pattern.
