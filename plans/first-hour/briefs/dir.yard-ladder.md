# The yard ladder: from the first drill to an empire

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. **Where you let go of something is where it stands** ([your rock](../../../design/overhaul/world/blocks/your-rock.md)): machines and walls arrive as crates that you tow in, and there is no panel. A raid is one kind of raider and more of them. Extra defences and most of the late ships come later.

**Player gets:** every machine bolted to the claim changes what the pilot does next. The second machine turns the Rope into a crane. The third leaves hot slag to throw. Raiders who come for the pile become scrap for the smelter. By hour ten the yard earns three times what labour pays, and it builds the ships and fittings that money alone cannot buy.

**Files:** this brief touches no source. Its 25 jobs (groups `yard-ladder-loop` and `yard-ladder-top`, section 8) name their own files. Most of them put their logic in new `src/systems/yard*.js` modules and give `src/systems/asteroidSites.js` thin hooks, chained by dependsOn so that file never has two writers.

**Check in play (the lead, once per batch):** stake the Helios claim. Build the Winch. Rope a rock chunk home and let go at the hook. Watch the Smelter pour, then throw a hot slag puck into the first raider of *Knock Knock*. Reel its wreck into the Winch. The dock receipt should name the scrap.

Designed by DIRECT-YARD-LADDER, 21 December 2026. It keeps every call in build map §"The whole game", 05_ADVENTURE §3-6 and §9A.6, rulings R4 and R9, and the hull sheets (`docs/worldbuilding/sheets/ships/hull-sheets.md`).

## 0. Calls this brief keeps, and where it disagrees

- **The prize hulls are three, not two.** Hull sheets §5 fixed the Loom (hour 12), the Anvil (hour 20, also earned in Swarm round 25) and the Tally (hour 32) as parts-only, with their bills, and their rows exist. This brief adopts them unchanged. The packet's hour thirty becomes hour 32 for the Tally.
- **There is no "coil" good.** 9A.6 names plate, coil and a refined core. The yard's build parts are goods that already exist and that the hull rows already use: Hull Plate `cmdty_comp_hullplate`, Composite Alloys `cmdty_alloys` and Machine Control Unit `cmdty_control_unit`. Refined Metals, Circuitry, Microchips, Polymers and Quantum Cores fill the fitting bills.
- **Fortify comes back as hazard totems, not as Fortify code.** 9A.6 deletes the Swarm Fortify code (STRUCT-SWARM-LEFTOVERS) and brings the devices back after version 1. Towable bodies with a power around them already exist (`src/data/hazardTotems.js`, `src/systems/hazardTotems.js`), and they already work at Adventure sites. The five yard defences are totem rows. The Fortify numbers are copied into those rows below. No `swarmFortify*` file is read or kept.
- **Glossary names.** "Gravity Beacon" is the existing **Gravity Core** totem (one name in both doors). "Repulsion Pylon" becomes **Shove Pylon**. "Line Core" becomes **Claim Spike**.
- **Raids extend what exists.** The encounter director already spawns a squad at a claim (`claimThreat`), and it has a forcing seam (`encounterDirector.requestAuthoredEncounter`). Raids are five direct-only encounter shapes run by one new script. They are fired by PLAY-YARD-ALARM, not by a fourth raid system.
- **One disagreement, kept anyway.** Off-ladder machines stay installable in old saves until STRUCT-YARD-RETIRE-SAVES deletes them. For one batch that is two catalogues. Deleting 11 save-stable rows in the same job as the ladder would put a save migration on an ember job.

## 1. The ten machines, in the order a pilot builds them

Prices use the existing `cost` shape. The credit figure is that bill at Helios base prices (Regocrete 91, Control Unit 215, Refined Metals 91, Electronics 109, Composite Alloys 143, Circuitry 172, Hull Plate 109).

| # | Machine (id) | Body on the rock, and its one motion | In → out | Price | The decision it adds |
|---|---|---|---|---|---|
| 1 | **Drill** (`sm_extractor`) | A three-legged bore rig spiked into the face. A fluted bit turns a quarter turn every 0.5 s, each step a pawl click and a puff of grey dust. | The cells it touches → their ore and silicate into the yard stock (the contact law, unchanged) | Comes with the 600 cr stake. A second one costs Regocrete 2 and Control Unit 1 (≈400 cr) | Which face it sits against. Next to a vein it pays that ore forever. Dig the vein out and it pays once. |
| 2 | **Winch** (`sm_winch`, new) | A squat drum on a swivel boom at the rock's lip, with a hazard-striped hook. The boom swings to face an incoming load, and the drum reels with a ratchet clatter, 4 clicks a second. | Any rock chunk or ordinary wreck the pilot is not holding that drifts inside its catch (140 wu around the hook, under 220 wu/s). The hook stands 30 wu off one face of the rock, so the pilot has to bring loads in on the hook side. A chunk gives its ore at full mass, a wreck gives Scrap Metal (mass ÷ 4, 1 to 40) | Regocrete 2, Control Unit 1, Refined Metals 1 (≈490 cr) | **The Rope becomes a crane.** The pilot stops cutting rock with the beam and starts hauling: which chunk or wreck is worth dragging home? The yard takes a chunk at full mass, with no 6 % refinery fee and no trip to a refinery. |
| 3 | **Smelter** (`sm_refinery`) | A bell furnace in a crane frame. Its mouth breathes orange on a 4 s pulse. Each batch the crucible tips 30° forward and pours (1.2 s). | Ore, or Scrap Metal through the new recipe *Melt Scrap* (3 Scrap Metal → 1 Refined Metals) → Refined Metals or Composite Alloys, plus **one slag puck for every 4 units made** | Regocrete 4, Control Unit 1, Refined Metals 2 (≈760 cr) | **Slag.** Pucks roll onto the slag apron, and at 10 pucks the smelter stops. A puck is an 8 t body. For 30 s after the pour it is hot, and it sets burning whatever it hits. Clear the apron by throwing pucks, or keep a stack by the approach as raid ammunition. |
| 4 | **Press** (`sm_fabricator`) | A two-column stamping press. The ram drops in 0.25 s with a clank and rises in 1.5 s, one stroke per batch. | Refined Metals and Silicate → Hull Plate, Regocrete, Control Units, Electronics, Circuitry (its existing modes) | Regocrete 3, Control Unit 1, Electronics 2 (≈710 cr) | Stamp for the ship (Hull Plate toward a parts bill) or for the yard (Regocrete and Control Units toward the next machine). |
| 5 | **Shuttle Pad** (`sm_shuttle_dock`) | A cradle whose two arms hold a boxy hauler. The arms swing open 90° in 0.8 s and the shuttle lifts for 2 s on four puffs. | Goods set to sell → credits at the station, half of them spent on return goods (unchanged) | Regocrete 5, Control Unit 1, Refined Metals 2, Electronics 1 (≈960 cr). A lost shuttle costs 1,500 cr | Sell or keep the parts. Fly escort or let the shuttle go alone (the escort-window row). |
| 6 | **Gas Tap** (`sm_gas_tap`) | A wellhead with a red valve wheel and a three-section flare stack. The flare breathes, 1.5 s in and 1.5 s out. | A sealed gas pocket it touches → power (8 MW per contact) or hydrogen (unchanged) | Regocrete 2, Control Unit 1, Refined Metals 1 (≈490 cr) | Power for more machines, or hydrogen for fuel cells. **The stack is a trap.** Shoot the valve wheel and the stack throws a 3 s flame jet along its facing (220 wu, 30° cone); it reseals after 20 s. The face it is seated on decides where the jet points. |
| 7 | **Robot Bay** (`sm_robot_factory`) | A hangar mouth whose roll door ratchets up in four steps. Small four-legged diggers leave on a launch rail. | Refined Metals 2, Electronics 1 and Control Unit 1 per robot → ore dug from wild rocks within 1,100 wu (unchanged) | Regocrete 4, Control Unit 1, Refined Metals 2, Electronics 1 (≈870 cr) | What is in range. Tow a rich rock inside the 1,100 wu and the robots strip it. Raiders shoot robots first. |
| 8 | **Mass Driver** (`sm_mass_driver`) | A 120 wu rail of nine coil rings off the rock face. The rings light in a 0.6 s ripple, then a slug leaves. | Needs a second claim within 2,600 wu joined by a material line. Every 20 s, while the pilot is in the sector, it fires a slug (30 t, 400 wu/s) straight at the linked claim. The slug is the visible carrier of the link's existing transfer, which runs the same whether or not anyone watches | Regocrete 5, Control Unit 2, Composite Alloys 3 (≈1,310 cr) | **The line.** A slug kills what it hits. The line is the pilot's shipping lane and also a gun across the yard's approach. Aim it where raiders come in, and never across the shuttle lane. |
| 9 | **Lattice Synth** (`sm_deep_synthesizer`) | A glass column seated on the rock. A lattice inside turns once every 6 s and flashes white at each batch. | Silica, copper, crystal and circuitry → Microchips, Polymers, Medical Supplies, Quantum Cores (unchanged) | Regocrete 4, Control Unit 2, Circuitry 2 (≈1,140 cr) | The crystal vein. Seat the Synth against it and it runs on the contact bonus toward Quantum Cores, the rarest bill part. Or cut the vein out and sell it now (Phosphor Crystal, 85 cr a unit). |
| 10 | **Gantry** (`sm_gantry`, new) | A skeletal cradle frame 90 wu off the rock, with two arms carrying welding heads. The heads spark in 0.3 s bursts every 2 s. The frame holds the pilot's marked goal as bare ribs, and the ribs plate up as the yard holds more of its bill. | Parts bill plus yard fee → the six prize fittings and three dream hulls. Only a pilot with a Gantry on a claim can build them | Regocrete 12, Control Unit 6, Composite Alloys 16, Hull Plate 40 (≈9,000 cr) | What to build first, and whether to hold parts instead of selling them. A pilot can fly up and see the next ship half-built. |

**Not on the ladder.** These are hidden from the build palette. An installed one keeps working until STRUCT-YARD-RETIRE-SAVES refunds it:

- **Cargo Port:** kept in the palette after the ten rungs, unnumbered. Template claims are seeded with one (asteroidSites.js:2630) and the Standing Order contract needs one. It is plumbing, not a rung.
- **Rate-only machines, retired:** Auto-Bore Head, Site Relay, Cryo-Coolant Condenser, Radiator Mast, Coolant Loop, Hydraulic Pillar Brace, Subterranean Capacitor Bank, Battery Bank, Geodesic Vein Exciter, Charge Press. Cooling becomes geology only: leave ice and solid rock around hot machines.
- **Bank Plate:** stays in the palette after the rungs, unnumbered, until the Reflector Fin (§4) lands. Then STRUCT-YARD-RETIRE-SAVES turns each installed plate into a Reflector Fin at the same bearing.
- **Line Core:** renamed **Claim Spike** (short "Spike"). It comes with every stake and is not a rung.

**The palette reads as a ladder.** Ladder machines show in ladder order. The first ladder machine the pilot has not yet installed on any claim carries a 2 px `#ffb45e` (sodium amber) underline under its key and the tip "Next: <name>". Nothing is locked. The Mass Driver key, while the sector holds fewer than two of the pilot's claims, shows at 40 % opacity and its tip ends: "Needs a second claim on a line." (A Gas Tap without gas already reports it after install.)

## 2. The parts bills

Shown on the shipworks card as "Plate 4 of 40" (CONTENT-WORKS-FEED-SHIPS item 5). A parts-only row keeps its `price` as catalogue and resale value. It carries `partsOnly: true`, `partsBill` and `yardFee`. It can be built only while one anchored claim holds an installed `sm_gantry`.

**Six prize fittings** (replaces "the builder picks the six" in CONTENT-WORKS-FEED-SHIPS):

| Fitting (id) | Build it makes | Credit price today | Parts bill | Yard fee | Why it is a prize |
|---|---|---|---|---|---|
| Capital Line Spool (`mod_massline_spool_l`) | Rigger, Wrecking Train | 220,000 | Hull Plate 30, Composite Alloys 20, Control Unit 4 | 90,000 | The Rope tows six times the mass: a capital wreck becomes the wrecking ball |
| Battering Ram S (`mod_battering_ram_s`) | Juggernaut, Snowplough | 60,000 | Hull Plate 16, Refined Metals 12, Control Unit 2 | 24,000 | The boost is the ram (×1.8 ram damage) |
| Transverse Snare M (`mod_transverse_snare_m`) | Rigger | 52,000 | Composite Alloys 10, Circuitry 4, Control Unit 2 | 20,000 | The clothesline: the first fast hostile across the kept anchor tumbles |
| Storm Carom (`mod_storm_carom`) | Bruiser, Pool Shark | 96,000 | Circuitry 8, Composite Alloys 8, Control Unit 3 | 38,000 | Bank shots chain arcs (it is already a Swarm card, so it is in the shop window) |
| Shroud Cloak Mk2 (`mod_cloak_mk2`) | Ghost, Undertaker | 120,000 | Microchips 10, Polymers 8, Control Unit 4 | 48,000 | Goes dark; the Synth makes its bill |
| Fire Lance S Mk2 (`mod_fire_lance_s_mk2`) | Conjurer, hull burst | 72,000 | Quantum Cores 2, Composite Alloys 10, Control Unit 2 | 30,000 | The rank-two lance; Quantum Cores come only from a Synth |

**Three dream hulls**, adopted from hull sheets §5 and unchanged: the Loom (Plate 40, Alloys 24, Control Units 6, plus 60,000), the Anvil (Plate 120, Refined Metals 80, Control Units 10, plus 150,000, and the Anvil earned in Swarm) and the Tally (Plate 200, Alloys 60, Control Units 16, plus 250,000).

The clerk's refusal at the shipworks when no Gantry stands: **"Parts-only. Needs a Gantry on one of your rocks."** When the bill is short (CONTENT-WORKS-FEED-SHIPS owns that check): **"Short 12 Plate. The yard knows where to find it."**

## 3. The raids: named rounds on the pilot's ground

**Yard worth** is the base-price value of every good waiting at the claim (lane stores plus export buffer), plus 400 cr for each installed machine. When PLAY-YARD-ALARM starts a raid, the claim gets the highest round whose threshold its worth meets. *Condemned* also fires early, at 80,000, if the pilot is Wanted. Every round anchors on the claim's rock, uses the yard's machines, slag and defences as cover and ammunition, and leaves its wrecks where they die, for the Winch.

| Worth | Round (shape id) | Crew (canon) | Ships (`src/data/enemies.js` ids) | What it asks of the pilot | Arrival line (radio, one line) | Held | Lost (one machine switched off, never deleted) |
|---|---|---|---|---|---|---|---|
| ≥ 1,500 | **Knock Knock** (`yard_knock_knock`) | Claim Jumpers, the opener's crew | `reaver_pirate` ×1, `wasp_swarmer` ×3 | The crew closes on the rock from a ring 700 wu out. Kill all four inside 240 s without leaving the rock. It is the first test of slag as ammunition: the pucks are already on the apron | JUMPER: "Nice rock. Somebody should mind it." | "Rock held. Their wrecks are yours." | "Jumpers got in. Ledger has it." |
| ≥ 6,000 | **Ash Wednesday** (`yard_ash_wednesday`) | The Ashwalkers (Captain Corvus) | `mine_layer_jackal` ×1, `reaver_pirate` ×2, `wasp_swarmer` ×3 | The Jackal leads the wedge and seeds mines across the approach as the crew closes on the rock. A mine on the Rope is a bomb on a string | CORVUS: "Condemned rock. Salvage rights are ours." | "Rock held. Ashwalker plate, free to a good hook." | "Ashwalkers stripped a machine. Ledger has it." |
| ≥ 15,000 | **Towing Assistance** (`yard_towing_assistance`) | The Tetherers | `tether_control_raider` ×2, `corsair_raider` ×1, `wasp_swarmer` ×2 | The Wranglers run their own doctrine: they cut the pilot's Rope when it holds a load (`specialistPlans.js` tether_cutter). The round asks the pilot to fight with a load on the Rope (a slag puck, a chunk) and swing it past the cutter's committed pass | TETHERER: "Towing assistance. The fee's on the invoice." | "Rock held. Nothing left on their lines." | "Tetherers towed off stock. Ledger has it." |
| ≥ 35,000 | **The Collection** (`yard_the_collection`) | Crimson Reach corsairs | `corsair_raider` ×3, `lancer_sniper` ×1, `pd_screen_escort` ×1 | The Lancer keeps its distance and snipes; the Point-Defence Screen holds its escort slot between the pilot and its ward. Get a thrown body around the Screen onto the Lancer. The Mass Driver line is the other answer | REACH: "Every rock pays once. Today's yours." | "Rock held. Reach paid instead." | "Reach collected. Ledger has it." |
| ≥ 120,000, or ≥ 80,000 while Wanted | **Condemned** (`yard_condemned`) | Concord clerks under REF 44-C | `adjudicator_44c` ×1, `customs_cutter` ×2, `patrol_lawman` ×2 | The law reclassifies the rock as ABANDONED - ENVIRONMENTAL HAZARD. The pilot chooses: **Pay the levy** (10 % of yard worth; nothing fires) or **Fight it** (the law system treats it as fighting the law, so Wanted rises the usual way) | CLERK: "REF 44-C. This rock is a hazard. Vacate." | "Reclassification withdrawn. Pending review." | "Rock sealed pending review." |

The levy-paid receipt reads: **"Levy filed. The rock is safe until it isn't."**

**What a lost round costs, exactly:** the claim loses a fifth of each stocked good (rounded down; the existing `RAID_RULES.lootShare` 0.2), and its highest-rung installed machine (never the Spike) is switched off for 600 s of sim time. Nothing is deleted. The ledger line names both, in the clerk's voice: **"Jumpers took 38 Refined Metals. Smelter is off for now."** (the crew word is Jumpers, Ashwalkers, Tetherers, Reach or Concord, and the good named is the largest one taken). When the 600 s are up: **"Smelter's back on."**

**Timing:** a 3 s arrival breath (as `claimThreat`), then the fight. The round is lost if the pilot leaves the 2,400 wu ring for 12 s or if 240 s pass. It is held when every raider is dead or gone. Wrecks stay.

**Never:** a raid while the pilot is docked, during a story fight, or within 600 s of the last raid on the same claim. An absent raid stays PLAY-YARD-ALARM's seeded resolution. Defences fight without the pilot and nothing is destroyed unseen.

## 4. Defences: bodies the pilot tows into place (after version 1)

These are hazard totems owned by the yard. The pilot orders a kit from the claim's own screen (a "Defences" block at the end of the claim's site panel). The order drops the totem body 600 wu out from the rock, on the side facing the pilot's ship as the pilot enters the sector, the next time the pilot is in the sector: "Shove Pylon dropped off. Tow it in." The pilot ropes it into place. Let go within 400 wu of the rock at under 40 wu/s and the yard adopts it: "Shove Pylon set." From then on it is saved on the claim, re-placed where it was left on every sector entry, and defends dormant when nobody holds it. Rope it to move it, or tow it into the fight to charge it. At most 8 per claim (`SITE_BALANCE.maxDefensesPerSite`).

| Defence | Totem row | Body and its motion | Numbers (Fortify's, on the totem clock) | Kit | Guard (raid check) |
|---|---|---|---|---|---|
| **Gravity Core** | existing `gravity` | Unchanged | Unchanged (dormant reach 160, charged 300) | 6,000 cr | 20 |
| **Shove Pylon** | new `shove`, effect `pulse` | A banded steel post, 16 radius, 70 t. Its collar ratchets up 3 clicks before each pulse, then slams down | Every 1.5 s (90 ticks) an 0.3 s (18 ticks) outward pulse, reach 150, strength 180, falloff 1.3, up to 8 bodies. Each pulse adds 42 heat; heat cools 0.22 per tick; at 100 it overloads for 150 ticks. Charged: reach 210 | 8,000 cr | 20 |
| **Tesla Pair** | two `arc` coils plus new combo `tesla_pair` (standing, effect `arc_line`) | Two Arc Coils. When they stand within 220 wu of each other, an arc runs between them | Every 1.2 s the arc strikes every hostile within 20 wu of the segment for 45 energy damage. It needs no Rope to start | 10,000 cr for the pair | 25 |
| **Kinetic Turret** | new `turret`, effect `turret` | A squat drum with a twin barrel on a ring mount. The barrel turns at 3 rad/s to the target and recoils 4 wu per shot | Every 0.5 s (30 ticks): the nearest hostile within 420 wu takes 8 kinetic damage and a 6 wu/s kick along the shot. Magazine 32; reloads 1 round every 2 s while not firing. Charged: every 0.25 s | 12,000 cr | 25 |
| **Reflector Fin** | new `fin`, effect `bank` | The Bank Plate slab (half-width 48, reference radius 26), 90 t | Towable. Let go under 20 wu/s and it **sets**: it holds its position, and its face is its heading at that moment. Bank-capable fire banks off it (the foundry plate proxy). Rope it again to move it | 7,000 cr | 15 |

Totem guard counts in the belt raid check through `yardTotemGuard(site)` (SIM-YARD-DEFENCE-PLACE), which PLAY-YARD-ALARM adds beside the `site.defenses` rating.

## 5. The money curve, hours 5 to 30

The labour rate is ECONOMY_MODEL's phases (`src/economy/economyModel.js`: foothold 6,000, specialist 10,000, operator 18,000, captain 30,000, industrial 48,000, enterprise 72,000 cr/hr). The yard column is the target the lead reads once on the economy bench. Nobody tunes against it.

| Hour | The yard | Yard earns (cr/hr) | Labour (cr/hr) | What the pilot buys |
|---|---|---|---|---|
| 1 | Claim staked (600), Drill | 400 | 6,000 | — |
| 3 | + Winch, Smelter | 2,500 | 6,000 | The Wasp a third off with parts (CONTENT-WORKS-FEED-SHIPS) |
| 5 | + Press, Shuttle Pad. First raid, *Knock Knock* | 6,000 | 10,000 | Defence kits (after version 1) |
| 8 | + Gas Tap, Robot Bay; second claim at Belt Outpost | 15,000 | 10,000 | Gantry (≈9,000); Battering Ram or Transverse Snare |
| 10 | + Mass Driver between the two claims | 30,000 | 10,000 | Three times labour (05 §5 asks three to five) |
| 12 | Two claims, nine machines each | 36,000 | 18,000 | **The Loom** (60,000 plus bill) |
| 16 | Third claim in a danger-3 sector, Synth | 45,000 | 18,000 | Storm Carom, Shroud Cloak Mk2 |
| 20 | *The Collection* is the common raid | 48,000 | 18,000 | **The Anvil** (150,000 plus bill, plus Swarm round 25) |
| 25 | | 60,000 | 30,000 | Capital Line Spool (90,000 plus bill), Fire Lance Mk2 |
| 30-32 | *Condemned* has come at least once | 72,000 | 30,000 | **The Tally** (250,000 plus bill) |

**What large funds buy at the top:** the Tally, the full prize set, a third and fourth claim in dangerous sectors (stake 40,000 each at the Belt Outpost desk), and the *Condemned* levy paid without blinking. Hours 5 to 30 add up to about 1.1 million cr earned, and the purchases above are about 1 million.

## 6. Voice lines placed by the jobs

- Clerks write the receipts and ledger lines, in under ten words, with one concrete object.
- Raid crews speak on the radio in sentence case.
- Nothing says "successfully", "congratulations" or "units".

| When | Line |
|---|---|
| The Winch takes a load | "Hook took 22 Iron Ore." · wreck: "Hook took 14 Scrap Metal." |
| The Winch refuses (too fast) | nothing; the load flies through. The miss is the lesson |
| The apron is full | ledger "Slag to the lip. Smelter's waiting." · status `stalled` |
| A hot puck kills a raider | nothing new (the kill credit already speaks) |
| The gas flare fires | nothing (its picture and sound say it) |
| A slug kills | nothing new |
| A kit is dropped off | "<Defence> dropped off. Tow it in." |
| A defence is adopted | "<Defence> set." |
| A defence is towed out past 400 wu | "<Defence> left the rock." |

## 7. Changes to existing rows (the lead applies these)

- **CONTENT-WORKS-FEED-SHIPS** item 3 (and its shortfall refusal reads "Short <n> <good>. The yard knows where to find it."): change "the builder picks the six strongest behaviour-changing modules" to "the six in plans/first-hour/briefs/dir.yard-ladder.md §2, with those bills and fees". Also change "the two largest hulls can only be built with parts" to the hull-sheets wording already noted in hull-sheets.md:301. Add item 7: a `partsOnly` row is built only while an anchored claim holds an installed `sm_gantry`. SIM-YARD-GANTRY adds that check. The field names are `partsBill`, `partsOnly` and `yardFee`.
- **FX-YARD-IS-A-PLACE**:
  - Item 1's "one working motion" for each machine is the body-and-motion column of §1 in this brief.
  - The Winch, the Gantry and the slag apron are drawn by FX-YARD-WINCH-BODY, FX-YARD-GANTRY-FRAME, FX-YARD-TOTEM-BODIES (the three new totems) and FX-YARD-PROP-BODIES (the slag pucks, the slug and the gas valve), not here.
  - Lamps are sodium amber `0xffb45e` against the black Helios sky, so a claim reads as a warm cluster from the gate.
  - The pilot's own smiley stencil is sprayed on the rock face beside the claim number.
- **PLAY-YARD-ALARM**:
  - Item 2: "arriving in time starts the round" means calling `startYardRaid({ state, director }, siteId)` from `src/systems/yardRaid.js` (SIM-YARD-RAID-ROUND) when the pilot comes within 1,200 wu of the claim's rock during the alarm.
  - Add `dependsOn: SIM-YARD-RAID-ROUND`.
  - The alarm line stays "Raiders at Claim 7."
- **fh2-homestead-site-export-shuttle-needs-escort-window**: the "small Swarm round" that replaces the shuttle-loss roll is `startYardRaid({ state, director }, siteId, { roundId: 'yard_knock_knock' })` on the shuttle's home claim. Add `dependsOn: SIM-YARD-RAID-ROUND`.
- **STRUCT-SWARM-LEFTOVERS**: delete every Fortify file, with one exception found here. `buildSiteBankPlateVisual` (the claim's Bank Plate body) lives in `src/render/swarmFortifyVisuals.js:545` and is called from `src/render/visualFactory.js:9028`. Move that function and the `makeHardware('reflector_fin')` geometry it uses into a new `src/render/siteBankPlateVisual.js` before deleting the file, or every Bank Plate on a claim renders as a bare beacon. The yard defences are hazard totems and read nothing from Fortify.
- **FX-YARD-IS-A-PLACE**, second note: build bodies for the ten ladder machines, the Spike and the Cargo Port only. Skip the rate-only machines, which are hidden and later deleted. Skip `sm_winch` and `sm_gantry`, whose bodies are sim beacons drawn by FX-YARD-WINCH-BODY and FX-YARD-GANTRY-FRAME.
- **PLAY-YARD-ALARM**, second note: the absent-raid guard adds `yardTotemGuard(site)` from `src/systems/yardDefences.js` (SIM-YARD-DEFENCE-PLACE) beside the `site.defenses` rating once that row lands. A lost round's cost is applied by SIM-YARD-RAID-LOSS (`yard:raidLost`), so the alarm's absent rule should emit the same event rather than deduct stock itself.

## 8. Jobs, in order

| Priority | Job | What it lands |
|---|---|---|
| 22 | CONTENT-YARD-LADDER-NAMES | Names and ladder numbers |
| 23 | SIM-YARD-WINCH | The Winch, hook body, reel and take |
| 24 | PLAY-YARD-LADDER-PALETTE | The palette as a ladder |
| 25 | SIM-YARD-SLAG | Slag pucks, Melt Scrap, the stall |
| 26 | SIM-YARD-RAID-ROUND | `yardRaid` script, *Knock Knock*, `startYardRaid` |
| 27 | SIM-YARD-RAID-LOSS | What a lost round costs |
| 29 | FX-YARD-WINCH-BODY | Drum, boom, hook, cable |
| 30 | FX-YARD-SOUNDS | Ratchet, clank, hiss |
| 34 | CONTENT-YARD-RAID-ROSTER | Ash Wednesday, Towing Assistance, The Collection |
| 38 | PLAY-YARD-CONDEMNED | The levy-or-fight round |
| 40 | SIM-YARD-GANTRY | Gantry, the parts-only refusal, the goal frame |
| 43-45 | SIM-YARD-GAS-FLARE, FX-YARD-GAS-FLARE-JET, FX-YARD-GANTRY-FRAME, SIM-YARD-MASS-DRIVER-SLUG | Ladder breadth |
| 46-49 | SIM-YARD-TOTEM-SHOVE-TURRET, SIM-YARD-TOTEM-FIN-TESLA, SIM-YARD-DEFENCE-PLACE, PLAY-YARD-DEFENCE-ORDER | Defences (after version 1) |
| 50 | FX-YARD-TOTEM-BODIES, FX-YARD-PROP-BODIES | Pictures for the pylon, turret and fin; for the slag puck, slug and gas valve |
| 62-63 | STRUCT-YARD-RETIRE-SAVES, STRUCT-YARD-RETIRE-READERS, STRUCT-YARD-RETIRE-READERS-2, STRUCT-YARD-RETIRE-PUZZLE | Rate-only machines deleted with a refund |

`src/systems/asteroidSites.js` is shared by most of these jobs. They are chained through `dependsOn`, so it never has two writers at once.
