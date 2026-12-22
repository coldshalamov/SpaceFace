# Swarm between runs: twenty unlocks, Kiln's thirty dares, the Nightly, marks of mastery

**What the player gets.** Every finished run opens one new thing to try, shown on Run Over as an object
and waiting at the door, so the next run's first minute is different: a new body on the ring, a card
held from launch, a room rule, a gun Kiln has stocked in the Crate, a legendary for the deal. Once the
pilot has killed the Iron Maw, Madame Kiln starts offering a dare before each drop, in eight words or
fewer, and keeping one earns a mark for the pilot's card. Once a night everyone flies the same seed
under the same dare, and the board shows how far each pilot got and how, never a rank.

**Files it touches.**
- Data: `src/data/survivalUnlocks.js`, `src/data/achievements.js`, `src/data/swarmDraft.js`, new `src/data/swarmDares.js`.
- Systems: `src/systems/survivalUnlocks.js`, `src/systems/runSession.js`, `src/systems/swarmFloor.js`,
  `src/systems/survivalRecords.js`, `src/systems/survivalDraft.js`, `src/systems/achievements.js`,
  `src/systems/survivalResults.js`, new `src/systems/swarmDares.js`, `src/sim/schedule.js` (and the two binding tables
  `node scripts/generate-system-bindings.mjs` regenerates from it).
- Launch: `src/ui/crucibleLaunch.js`, `src/ui/sandbox/sandboxSetup.js`.
- Screens: `src/ui/screens/crucible.js`, `src/ui/orrery/cruciblePreparation.js`, `src/ui/swarmDoorTraits.js`,
  `src/ui/screens/mainMenu.js`, `src/ui/orrery/menuSlip.js`, `src/ui/screens/shareCode.js`,
  `src/ui/pilotCards.js`, `src/chronicler/recordsWall.js`, new `src/ui/swarmNightly.js`, and the bench overlay in
  `tools/ui-bench.js`.

**What to check in play.**
1. A fresh profile: finish run 1 by dying in round 2. Run Over reads "New starting card: Long Reel." with
   the card face. Press Again: the run starts with Long Reel held (the held-ranks strip shows it), and the
   Rope reaches further on the first latch. Back at the door, the Start card row shows Long Reel chosen.
2. Finish run 2: "New at the door: Hornet." Press Change ship: the ring now has four hulls, with the Hornet
   chosen. Finish run 3: the Crate pad reads "Stocked: Arc Caster" from the first second of the next run.
3. Kill the Iron Maw once. The next Launch opens Kiln's slip with three dares and "No dare". Take
   "No guns. I'll know." and fire once in round 2. The breath after round 2 says "Saw that." and Run
   Over says "Dare broken in round 2."
4. More, then the Nightly. One room, one hull, one gun and one dare are fixed for tonight. After a run
   the board line reads like "KV · Round 9 · Mule · Wrecking Ball · Dare kept · Threw the Maw into its
   own spit". It shows no number in front of a line, no points and no countdown.

---

## Part A. The calls, each with its tradeoff

| # | Call | Tradeoff |
|---|---|---|
| A1 | **The unlock queue is one fixed order of forty rows** (Part B, then its tail). One row per finished run. A row whose content has not been built yet is skipped and dealt as soon as it is ready. The debt rule that PLAY-BETWEEN-RUNS built (`evaluateUnlocks` re-derives debt from banked history) stays as it is and walks the new queue. | One fixed order means every new pilot sees the same first eight runs, which can be authored and tested. In exchange, a veteran gets no say in the order. |
| A2 | **Every unlock reaches the door or the floor.** The COMBAT_LAB starter kits, Pact mutators and trials in today's first eight are taken out of the queue. The front door shows none of them. | Old catalog ids stay valid, so saves keep loading. The Pact row behind More keeps its earned mutators for pilots who already have them. |
| A3 | **Unlocks widen a pool, they never add power.** A fresh profile's Crate deals 12 plain guns. Its deal has 4 legendaries. Its ring has 3 hulls. | The fresh Crate is narrower than today's, which deals every gun that fits. A new pilot learns the plain guns first. Veterans catch up one row per run through the debt rule. |
| A4 | **The new thing is waiting at the start of the next run.** Hulls, start cards and room rules come back already chosen on the next door visit. A gun stocks the Crate: the pad reads "Stocked: Arc Caster" from spawn, and the first Crate bought deals it. A legendary is guaranteed in the next run's round-5 boss hand. Which run is "newest" is read from the newest history row's `unlocksEarned`, never from the seed: the front flies the room's fixed Course seed. | The door overrides the remembered pick once. The pilot can see this and change it. A legendary cannot change the first minute without handing out power early, so the legendary rows sit at 9, 11, 16 and 20, after the first eight, and new pilots who don't reach round 5 meet hulls, cards, rules and guns first. |
| A4b | **Again (Enter on Run Over) keeps the pilot's own choices** (hull, gun, start card, room rule, dare) and picks up everything new in the pools. If the run just unlocked a start card or a room rule and the last launch had none of that kind, Again adds it. A new hull is never swapped in by Again: it waits at the door, and "Change ship" sits beside Again. Again never opens the dare slip; it re-flies the last dare. | Again stays a five-second return. The hull is the pilot's identity choice, so a new hull costs one press of Change ship. |
| A5 | **One launch field, `swarmTerms`**, built by one function (`swarmTermsForLaunch`) that the front, the More setup and Again all call, carries everything the door decided for this run's content: `{ crate: [defId], legendaries: [id], stock: defId\|null, firstLegendary: id\|null, startCard: id\|null, roomRule: mutatorId\|null, dare: dareId\|null }`. It reaches `run.telemetry.swarmTerms`. If the field is absent, today's full pools are used, so replays, bots, practice and old share codes are unchanged. | One field instead of seven means the plumbing is laid once, and a resume restores it for free, because telemetry is restored wholesale. The cost is that the field holds two different things: content (the pools) and a rule (the dare). |
| A6 | **A starting card is held from launch and paid for with the first level-up.** `run.telemetry.startCardDebt = 1` (telemetry, because a resume restores it wholesale), and the first level that would bank a pick banks nothing. | The run's card count is unchanged. The first minute changes, because the card is held from launch. The cost is that on that run the first level-up deals no hand. |
| A7 | **A room is earned by a deed. A room *rule* is unlocked.** Lagrange and Cryo open as 04_SWARM §10A.5 says. The "room" unlock kind is a room rule: a launch mutator that redresses whichever room is picked. These six are Wreck Ballast, Alternating Shutters, Reef, Gravity Slalom, Heavies Only and Hull Accretion. A room-rule run still counts for the ladder, for room earns and for the queue. It is kept out of `compact.mutators` the way pact mutators already are. | A room rule is reachable from run 4. A new room takes a boss kill. The weekly rotation's mutators become room rules, so the Weekly card goes. |
| A8 | **Dares are watched, not enforced.** Firing a gun under "No guns" is allowed. It breaks the dare, and Kiln says so in the next breath. Five dares fold in today's Threats and do change the room: Thick Pack, Fast Lane, Armoured Elites, No Re-rolls and Draftless. Thin Purse is cut, because every run already starts at zero. | The pilot keeps their agency, and a broken dare becomes a story rather than a lockout. A dare is never a cage. |
| A9 | **One dare per run, picked from three that Kiln offers.** Those three rotate through the eligible thirty in a fixed order (finished-run count × 3), so a player meets all thirty without randomness. The slip only appears after the pilot's first Iron Maw kill. | One rule stays readable in a fight. Stacking dares is left out on purpose. The Threat popup no longer interrupts a fresh pilot's first launches. |
| A10 | **Dares pay only marks.** No Scrap, no bounty, no hangar credits. A kept dare stamps a mark, once. | This holds to §9: nothing makes the next run stronger. The cost is that doc 17's Scrap pay is dropped (see Disagreements). |
| A11 | **Marks reuse the mastery-feat bag** (`MASTERY_FEATS` in `src/data/achievements.js`, stored in the achievements bag's `feats` map). That gives one system and one store, with no new save field. A mark has a room, a stencil word and a tag colour. | Marks inherit the feat bag's earn-once rule, so there is no count of repeat wins. The card shows the marks earned this run plus the total. |
| A12 | **The Nightly replaces Daily and Weekly.** It has one seed from the UTC date and Foundry only, because rooms are earned. It uses one hull from the starting three, one of the three opening guns, the fresh-profile pools, and one compulsory dare, all picked from the date. The board line shows how far the pilot got and how. It never shows a rank, points or time pressure. There is no 150 cr bonus and no weekly bounty. | Everyone is equal and nothing earned is spoiled. Lagrange and Cryo are not part of the Nightly. |

**Hooks.** A dare changes how the pilot kills, which feeds hook 1 ("Everything you kill, you must have
thrown"). Hulls feed hook 2. Kiln's paperwork, the slip, the stencilled marks and the board line feed
hook 5.

---

## Part B. The twenty unlocks, in order

The run column means the row is granted when that numbered finished run is banked, so it is in play from the
next run. The line column is the Run Over text, exact. The door column is what the next door visit shows. The
id column is the catalog id written in `src/data/survivalUnlocks.js`. The ready column says when the queue may
grant the row. A row that is not ready yet is skipped and keeps its place.

| Run | Kind | Line on Run Over (exact) | What the next run's first minute gets | Catalog id and grant | Ready when |
|---|---|---|---|---|---|
| 1 | card | New starting card: Long Reel. | The door's Start card row appears with Long Reel chosen. The Rope reaches further from the first latch. | `unlock_card_long_reel` → `startCards: ['rigger_long_reel_rank']` | the id is in `PILOT_LIVE_NODE_IDS` |
| 2 | hull | New at the door: Hornet. | A fourth hull joins the ring and is chosen. It is the lightest body with three gun mounts. | `unlock_hull_hornet` → `hulls: ['ship_hornet']` | `ship_hornet` is in `SHIPS` |
| 3 | gun | New in the Crate: Arc Caster. | The Crate pad reads "Stocked: Arc Caster" from spawn, and the first Crate bought deals it. One hit jumps to two more hulls. | `unlock_gun_arc_caster` → `crate: ['wpn_arc_caster']` | the def is in `WEAPONS` with no `retiredInto` |
| 4 | room | New room rule: Wreck Ballast. | The door's Room rule row appears with Wreck Ballast chosen: dead hulls where the rocks were. | `unlock_rule_wreck_ballast` → `roomRules: ['wreck_ballast']` | the id is in `SURVIVAL_MUTATOR_BY_ID` |
| 5 | room | New room rule: Alternating Shutters. | Room rule is chosen. The room's shutters open and close on the room's own clock. | `unlock_rule_shutters` → `roomRules: ['shutter_alternating']` | in catalog |
| 6 | card | New starting card: Bounce. | Bounce is chosen at the door. The opening gun's first shots bounce. | `unlock_card_bounce` → `startCards: ['gunner_bounce']` | live |
| 7 | gun | New in the Crate: Mass Driver. | The first Crate bought deals Mass Driver. | `unlock_gun_mass_driver` → `crate: ['wpn_mass_driver']` | in `WEAPONS` |
| 8 | hull | New at the door: Drifter. | Drifter joins the ring and is chosen. It has two gun mounts and swings what it catches. | `unlock_hull_drifter` → `hulls: ['ship_drifter']` | in `SHIPS` |
| 9 | legendary | New in the deal: Second Sun. | Second Sun is one of the three cards in the round-5 boss hand. | `unlock_legend_second_sun` → `legendaries: ['second_sun']` | the id is in `SWARM_ROOM_LEGENDARIES` |
| 10 | gun | New in the Crate: Glaive. | The first Crate bought deals Glaive. | `unlock_gun_glaive` → `crate: ['wpn_glaive_s']` | in `WEAPONS` |
| 11 | legendary | New in the deal: Drumfire. | Drumfire is in the round-5 boss hand. | `unlock_legend_drumfire` → `legendaries: ['echo']` | `echo` is in `SWARM_ROOM_LEGENDARIES` and its `name` is `Drumfire` (CONTENT-LEGEND-REWORK) |
| 12 | card | New starting card: Knockback. | Knockback is chosen. Every hit shoves from the first shot. | `unlock_card_knockback` → `startCards: ['bruiser_knockback']` | live |
| 13 | hull | New at the door: Hawser. | Hawser is chosen. It has one gun mount and is built to tow what it catches. | `unlock_hull_hawser` → `hulls: ['ship_hawser']` | in `SHIPS` |
| 14 | gun | New in the Crate: Disc Launcher. | The first Crate bought deals Disc Launcher if the hull has a medium mount. Otherwise the stock waits for a hull that does. | `unlock_gun_disc_launcher` → `crate: ['wpn_disc_launcher_m']` | in `WEAPONS` |
| 15 | room | New room rule: Reef. | Reef is chosen. The room is rock, and every shot banks off it. | `unlock_rule_reef` → `roomRules: ['reef']` | in catalog |
| 16 | legendary | New in the deal: Freight Drop. | Freight Drop is in the round-5 boss hand. | `unlock_legend_freight_drop` → `legendaries: ['freight_drop']` | in `SWARM_ROOM_LEGENDARIES` (CONTENT-LEGEND-FREIGHT-STATIC) |
| 17 | card | New starting card: Strong Mind. | Strong Mind is chosen. The first right-click lifts heavier bodies. | `unlock_card_strong_mind` → `startCards: ['conjurer_strong_mind']` | live |
| 18 | hull | New at the door: Ironback. | Ironback is chosen. It has one gun mount, thick plate, and hits like a dropped crate. | `unlock_hull_ironback` → `hulls: ['ship_ironback']` | in `SHIPS` |
| 19 | gun | New in the Crate: Snarl Webcaster. | The first Crate bought deals Snarl Webcaster. | `unlock_gun_snarl` → `crate: ['wpn_snarl_s']` | in `WEAPONS` |
| 20 | legendary | New in the deal: Static. | Static is in the round-5 boss hand. | `unlock_legend_static` → `legendaries: ['static']` | in `SWARM_ROOM_LEGENDARIES` (CONTENT-LEGEND-FREIGHT-STATIC) |

**First eight: cards, hulls, guns and room rules, two of each.** These change what is in hand or on the floor in the first
minute. Legendaries start at row 9.

**Catalog fields for rows 1 to 20.** The catalog `kind` is the Kind column, except that a "room" row is written
`room_rule`. The `label` is the name in the Run Over line (Long Reel, Hornet, Arc Caster, Wreck Ballast,
Alternating Shutters, Bounce, Mass Driver, Drifter, Second Sun, Glaive, Drumfire, Knockback, Hawser, Disc Launcher,
Reef, Freight Drop, Strong Mind, Ironback, Snarl Webcaster, Static). The `blurb` is the "What the next run's first
minute gets" column, exact.

**The tail, runs 21 to 40, in this order.** Every tail row uses the Run Over line format of its kind.

| Run | Catalog id | Kind | Label | Grant | Blurb (exact) | Ready when |
|---|---|---|---|---|---|---|
| 21 | `unlock_hull_atlas` | hull | Atlas | `hulls: ['ship_atlas']` | Atlas joins the ring and is chosen. Two gun mounts; it drags whatever it catches. | in `SHIPS` |
| 22 | `unlock_gun_plasma_cone` | gun | Plasma Cone | `crate: ['wpn_plasma_cone_s']` | The first Crate bought deals Plasma Cone. | in `WEAPONS` |
| 23 | `unlock_rule_gravity_slalom` | room_rule | Gravity Slalom | `roomRules: ['gravity_slalom']` | Gravity Slalom is chosen. Three wells to thread a hull through. | in catalog |
| 24 | `unlock_card_pierce` | card | Pierce | `startCards: ['gunner_pierce']` | Pierce is chosen. Every shot passes through one ship. | live |
| 25 | `unlock_legend_hot_streak` | legendary | Hot Streak | `legendaries: ['chain_feeder']` | Hot Streak is in the round-5 boss hand. | `chain_feeder` is named `Hot Streak` (CONTENT-LEGEND-REWORK) |
| 26 | `unlock_gun_debris_orbit` | gun | Debris Orbit | `crate: ['wpn_debris_orbit_s']` | The first Crate bought deals Debris Orbit. | in `WEAPONS` |
| 27 | `unlock_hull_pelican` | hull | Pelican | `hulls: ['ship_pelican']` | Pelican joins the ring and is chosen. One gun mount, a wide hold, steady in a crowd. | in `SHIPS` |
| 28 | `unlock_rule_heavies_only` | room_rule | Heavies Only | `roomRules: ['heavies_only']` | Heavies Only is chosen. No wasps; the room sends its heavies. | in catalog |
| 29 | `unlock_card_flame` | card | Flame | `startCards: ['gunner_flame']` | Flame is chosen. Every shot sets ships alight. | live |
| 30 | `unlock_legend_slipstream` | legendary | Slipstream | `legendaries: ['slipstream']` | Slipstream is in the round-5 boss hand. | in `SWARM_ROOM_LEGENDARIES` (CONTENT-LEGEND-SLIP-MUTINY) |
| 31 | `unlock_gun_thermal_cooker` | gun | Thermal Cooker | `crate: ['wpn_thermal_cooker']` | The first Crate bought deals Thermal Cooker. | in `WEAPONS` |
| 32 | `unlock_hull_ranger` | hull | Ranger | `hulls: ['ship_ranger']` | Ranger joins the ring and is chosen. Three gun mounts, heavy enough to stand its ground. | in `SHIPS` |
| 33 | `unlock_rule_hull_accretion` | room_rule | Hull Accretion | `roomRules: ['hull_accretion']` | Hull Accretion is chosen. Rubble you gather sticks to the hull. | in catalog |
| 34 | `unlock_card_plating` | card | Plating | `startCards: ['juggernaut_plating']` | Plating is chosen. The hull starts the run with 14 more hull. | live |
| 35 | `unlock_legend_mutiny` | legendary | Mutiny | `legendaries: ['mutiny']` | Mutiny is in the round-5 boss hand. | in `SWARM_ROOM_LEGENDARIES` (CONTENT-LEGEND-SLIP-MUTINY) |
| 36 | `unlock_gun_grav_anchor` | gun | Grav Anchor | `crate: ['tool_grav_anchor']` | The first Crate bought deals Grav Anchor. | in `WEAPONS` |
| 37 | `unlock_gun_singularity_mortar` | gun | Singularity Mortar | `crate: ['wpn_singularity_mortar_m']` | The first Crate bought deals Singularity Mortar if the hull has a medium mount. | in `WEAPONS` |
| 38 | `unlock_card_shield` | card | Shield | `startCards: ['juggernaut_shield']` | Shield is chosen. The hull starts the run with 12 shield. | live |
| 39 | `unlock_legend_deposit` | legendary | Deposit | `legendaries: ['kiln_deposit']` | Deposit is in the round-5 boss hand. | in `SWARM_ROOM_LEGENDARIES` (CONTENT-LEGEND-DEPOSIT) |
| 40 | `unlock_gun_micro_barrage` | gun | Micro-missile Barrage | `crate: ['wpn_micro_barrage_m']` | The first Crate bought deals Micro-missile Barrage if the hull has a medium mount. | in `WEAPONS` |

A legendary row is ready only when its id is in `SWARM_ROOM_LEGENDARIES` and that row's `name` equals the label.

**The fresh pools.** These are what a profile with zero queue rows has.

| Pool | Members |
|---|---|
| Crate | `wpn_pulse_laser_s`, `wpn_autocannon_s`, `wpn_flamethrower_s`, `wpn_concussion_cannon_s`, `wpn_flak_turret_s`, `wpn_pulse_laser_m`, `wpn_autocannon_m`, `wpn_concussion_cannon_m`, `wpn_beam_laser_m`, `wpn_railgun_m`, `wpn_plasma_cannon_m`, `wpn_missile_rack_m` |
| Legendaries | `domino`, `graviton_heart`, `volatile_hulls`, `bumper_walls` |
| Hulls | the door trio from `NEW_GAME_STARTERS` (Hitch, Mule, Wasp) |
| Start cards | none (the Start card row is not drawn) |
| Room rules | none (the Room rule row is not drawn) |

The Crate's existing fit check still decides what can roll for the hull being flown. The pool only removes defs
from the catalogue the Crate rolls over. The round-4 Tumbler offer (`SWARM_TUMBLER_OFFER`) stays outside the pool
and is dealt as today.

**Door cards for the unlocked hulls.** These are new rows in `src/ui/swarmDoorTraits.js`. Every hull launches
with the opening gun the door already offers. Each line describes the body as it is today. A hull-signature line
replaces the summary when its PLAY-HULL-* row lands.

| Hull id | Name | Role word | Summary (one line, exact) |
|---|---|---|---|
| ship_hornet | Hornet | Gunship | Light and quick. Three gun mounts to fill. |
| ship_drifter | Drifter | Middleweight | Two gun mounts. Swings light ships, tows heavy ones. |
| ship_hawser | Hawser | Tug | One gun mount. Built to tow what it catches. |
| ship_ironback | Ironback | Brawler | One gun mount, thick plate. Hits like a dropped crate. |
| ship_atlas | Atlas | Hauler | Two gun mounts. Drags whatever it catches. |
| ship_pelican | Pelican | Carrier | One gun mount. Wide hold, steady in a crowd. |
| ship_ranger | Ranger | Long gun | Three gun mounts. Heavy enough to stand its ground. |

The More setup's full hull list shows every other hull locked with the line "Opens after more finished runs." (the Saucer keeps its own earn line), so a hull unlock means the same thing on both launch paths.

**How the object is drawn on Run Over.** This sits in the existing "New in the next run" row, above the line.

| Kind | What is drawn |
|---|---|
| hull | The same hull art the door ring draws, from the door's `sheetFor` for that ship. |
| card | The card face `src/ui/pilotCards.js` draws in the level-up hand. |
| gun, legendary, room rule | A riveted tag in Kiln's colour `#FF3FA4` with the name in the Impact stencil face, caps allowed on the tag only. |

If a room opens on the same run, the room line comes first ("Lagrange is open."), then the queue line.

---

## Part C. Madame Kiln's thirty dares

**The rules.**
- **Kiln's line.** It is eight words or fewer, exact. It is shown on the slip and spoken once on launch.
- **Watched.** The dare breaks on the named event. The run goes on, and Kiln says one break line in the next
  breath.
- **Count.** A goal. If the total is not reached by the "won at" round clear, the dare is lost.
- **Set.** The dare applies today's Threat row of that id to the run. It is won by reaching the round, and it
  never breaks.
- **Won at.** The round whose clear keeps the dare. A run that ends before that round has not kept it, and Run
  Over says "Dare not finished."
- **Where.** `any` means every room. A room dare is only offered in that room. A hull dare is only offered with
  that hull chosen.
- **Facts.** The round facts are SIM-ROUND-LEDGER's `swarm:roundFacts {wave, arenaId, facts}`. Room kill
  counts come from SIM-ROUND-LEDGER-ROOMS.

| # | id | Kiln's line (exact) | Class | Breaks / counts on | Won at | Where | Mark (stencil word) |
|---|---|---|---|---|---|---|---|
| 1 | `no_guns` | No guns. I'll know. | watched | `combat:fire` whose owner is the player | 10 | any | Clean Hands |
| 2 | `thrown_only` | Everything you kill, you must have thrown. | watched | a round's facts with `gunKills > 0` or `ordnanceKills > 0` | 10 | any | Bowler |
| 3 | `one_hull_point` | One hull point. Don't bleed on my floor. | watched | `combat:damage` to the player with `hullDamage > 0` | 5 | any | Glass Jaw |
| 4 | `rope_only` | Rope only. Call it a hobby. | watched | the player fires (`combat:fire`), casts (`telekinesis:cast`) or deploys a field (`fields:deployed` with `isPlayer`) | 10 | any | Hobbyist |
| 5 | `quiet_five` | Five rounds. Not one shot. | watched | `combat:fire` by the player | 5 | any | Patience |
| 6 | `buy_nothing` | Buy nothing till ten. | watched | any `swarm:floorPadBought` | 10 | any | Tight Fist |
| 7 | `maw_by_room` | The Maw dies by the room. | watched | round 5's facts: the `killOrder` entry with `boss: true` has `by === null` | 5 | Foundry | Housekeeper |
| 8 | `one_tap` | One Tap. Choose well. | watched | a second `swarm:floorPadBought` with `kind: 'tap'` | 10 | any | Last Call |
| 9 | `no_repeats` | No power twice in a row. | watched | two `run:pilotCardChosen` in a row whose cards share a `branch` | 10 | any | Magpie |
| 10 | `maw_last` | The Maw goes last. Manners. | watched | round 5's facts: any `killOrder` entry after the one with `boss: true` | 5 | Foundry | Manners |
| 11 | `no_rope` | No Rope. See how you like it. | watched | `tether:latched` whose `sourceId` is the player | 10 | any | Unplugged |
| 12 | `pocket_cards` | Keep your cards in your pocket. | watched | any `run:pilotCardChosen` | 5 | any | Pocketed |
| 13 | `freight_five` | Five by freight. I'm counting. | count | sum of `freightKills` ≥ 5 | 10 | Foundry | Teamster |
| 14 | `crusher_three` | Feed my crusher three. | count | sum of `crusherKills` ≥ 3 | 10 | Foundry | Feeder |
| 15 | `no_repairs` | No repairs. Scars are cheaper. | watched | `swarm:floorPadBought` with `kind: 'repair'` | 10 | any | Scarred |
| 16 | `no_crate` | Leave my Crate alone. | watched | `swarm:floorPadBought` with `kind: 'crate'` | 10 | any | Hands Off |
| 17 | `crate_only` | Guns from the Crate. Nowhere else. | watched | `swarm:floorPadBought` with `kind: 'wall_gun'` | 10 | any | Lucky Dip |
| 18 | `no_mind` | Keep your mind to yourself. | watched | `telekinesis:cast` by the player | 10 | any | Thoughtless |
| 19 | `clocked` | Five rounds inside five minutes. | count | sum of `timeS` over rounds 1 to 5 ≤ 300 when round 5 clears | 5 | any | Clocked |
| 20 | `fast_lane` | Faster ships. Same pay. | set | Threat `fast_lane` | 10 | any | Fast Lane |
| 21 | `thick_pack` | More of them. Same door. | set | Threat `thick_pack` | 10 | any | Crowded |
| 22 | `armoured_elites` | Champions wear plate tonight. | set | Threat `armoured_elites` | 10 | any | Can Opener |
| 23 | `deal_stands` | The deal is the deal. | set | Threat `no_rerolls` | 10 | any | Dealt |
| 24 | `draftless` | Fly what you brought. Nothing else. | set | Threat `draftless` | 10 | any | Travel Light |
| 25 | `ten_thrown` | Ten thrown before round six. | count | sum of `roomKills` over rounds 1 to 5 ≥ 10 | 5 | any | Pitcher |
| 26 | `throat_three` | Three down the throat. Feed it. | count | sum of `swallowed` ≥ 3 | 10 | Lagrange | Tide Feeder |
| 27 | `sling_three` | Sling three round the well. | count | sum of `slingKills` ≥ 3 | 10 | Lagrange | Slinger |
| 28 | `shatter_five` | Shatter five. Mind the frost. | count | sum of `shatterKills` ≥ 5 | 10 | Cryo | Ice Pick |
| 29 | `shock_three` | Hot, then cold. Three times. | count | sum of `shockKills` ≥ 3 | 10 | Cryo | Quench |
| 30 | `mule_thirty` | In a Mule. All thirty. Go on. | count | the run clears round 30 | 30 | hull `ship_mule` | Mule Driver |

**Kiln's other lines.** Each is exact and spoken by the Kiln voice. CONTENT-KILN-LINE-BANK owns the bark bank, and
until it lands these lines are text only.

| When | Line |
|---|---|
| Watched dare breaks (the next breath, in Kiln's breath strip; index = round % 3) | "Saw that." / "Noted." / "That's the dare gone." |
| A count or round dare is kept (the breath after the won-at round) | "Fine. Wear it." |
| The slip opens | "Pick one. Or don't." |
| The pilot picks "No dare" | (silence) |

**Run Over line.** This is one line under the verdict, exact per state:
- "Dare kept: No guns. I'll know." and, under it, the mark tag.
- "Dare broken in round N."
- "Dare not finished."

**Where the dare shows in the fight.** Nowhere. No icons, no counters and no units appear on the fight glass (C1).
The dare lives on the slip, in the breath and on Run Over.

**Offer rule.**
- Eligible dares are the rows whose `where` fits the chosen arena and hull.
- `n` is the count of finished Swarm runs in `profile.history`.
- The slip shows `eligible[(3n + i) % eligible.length]` for i = 0, 1 and 2, plus "No dare".
- The slip is offered only when `applySwarmRoomFacts` reports `ironMawKilled`. Until then Launch drops straight
  in.

**Threats folded in.** Thick Pack, Fast Lane, Armoured Elites, No Re-rolls and Draftless are now set dares 20 to
24. Thin Purse is cut. The slip has no bounty line. The `swarmThreats` launch field stays the carrier: a set dare
sends `[threatId]`, and every other dare sends `[]`.

---

## Part D. The Nightly

| Field | Call |
|---|---|
| Name on the door | **The Nightly** (replaces the Daily card and the Weekly card). Sub line, exact: "Same seed for everyone tonight. One dare." |
| Seed | `dailySeedForDateKey(dateKey)` over the UTC date. This is today's function, unchanged. |
| Room | The Foundry, every night. |
| Hull | `NEW_GAME_STARTERS[h % 3]` |
| Opening gun | `swarmOpeningGuns(hull)[g % that list's length]` |
| Dare | the `any`- or Foundry-eligible dare at index `d % eligible.length`, excluding `mule_thirty` |
| The three draws | `h`, `g` and `d` are three different byte slices of `dailySeedForDateKey(dateKey)`: bits 0–7, 8–15 and 16–23. |
| Pools | `swarmTerms` uses the fresh pools from Part B, with no stock, no start card and no room rule. |
| Board line, exact shape | `<initials> · Round <highest round entered> · <the sentence, "412 YEARS"> · <hull name> · <build name> · <Dare kept \| Dare broken \| Dare not finished> · <best moment line>`. The build name comes from `buildNameFor`. The best moment comes from `runOverBestMomentLine`. A part that is missing is dropped along with its separator. |
| Board order | By highest round entered, then by the earlier finish. The board is this machine's runs only. A friend is raced through the existing ghost and share code, which already carry the date (`d`). |
| Opening | Zero Scrap and the free opening gun, like every Swarm run. Today `begin` refuses the zero-Scrap opening when a date key is set; PLAY-NIGHTLY lifts that for the Nightly. |
| Saved shape | The board reads `buildName`, `bestMoment`, `dareKept` and `dareBroken` off the history row. History rows are copied whole by `migrateProfile` in `src/systems/survivalRecords.js`, so no migration is needed; an older row without them prints a shorter line. |
| The board must never show | a rank number or position, points or score as a number (the score is always the sentence, in years: PLAY-SCORE-IN-YEARS), a percentile, a streak, days played, a countdown or "time left", a missed-day mark, Scrap, a reward or bonus amount, the seed number, or any unit inside the line. |
| Pay | Nothing. A kept Nightly dare stamps its mark like any dare. The 150 cr daily bonus and the weekly bounty are deleted. |
| Share | The share code keeps its `d` key. The door rebuilds tonight's terms from the date, so the code carries no terms. |

The tradeoff is that the Nightly never shows earned rooms or unlocked content. In return it is the same run for
everyone, and it is a fresh pilot's fair fight against a veteran.

---

## Part E. Marks of mastery

**How a mark looks.**
- A riveted steel tag 96×40 px on the card.
- Its stencil word is in the Impact face. Caps are allowed on the tag only.
- A 6 px stripe on its left edge in the room's colour:

| Mark group | Stripe colour |
|---|---|
| Foundry | sodium `#FFB000` |
| Lagrange | tidal `#3FE0C5` |
| Cryo | frost `#8FD8FF` |
| Dare marks | Kiln `#FF3FA4` |

- A dare tag also carries a small sprayed smiley in its corner: `smiley-wink`, once FX-PUNK-SMILEY-SHEETS has landed. Before then there is no smiley.

**Where marks show.**
1. **Run Over.** A "Marks" row shows the tags earned this run.
2. **The share card.** The run card SVG from `runCardSvg` shows this run's tags, up to four, along the bottom
   right, and "N marks" for the total.
3. **The door plate.** It shows the three newest tags under the pilot's initials.

**Room marks.** These are fifteen new `MASTERY_FEATS` rows. The id is `mark_<id>`. Each is earned the first time.
The "facts" source is `swarm:roundFacts` with the given `arenaId`.

| Room | id | Stencil word | Earned when |
|---|---|---|---|
| Foundry | `foundry_maw_fed` | Maw Fed | Round 5's boss `killOrder` entry has `by !== null` (the room killed the Iron Maw). |
| Foundry | `foundry_crusher_crew` | Crusher Crew | One round's facts show `crusherKills >= 3`. |
| Foundry | `foundry_freight_forward` | Freight Forward | One round's facts show `freightKills >= 3`. |
| Foundry | `foundry_yard_paid` | Yard Paid | Round 20 clears in the Foundry. |
| Foundry | `foundry_regent_down` | Regent Down | Round 30 clears in the Foundry. |
| Lagrange | `lagrange_tide_turned` | Tide Turned | Round 5 clears in Lagrange. |
| Lagrange | `lagrange_throat_fed` | Throat Fed | One round's facts show `swallowed >= 3`. |
| Lagrange | `lagrange_slingshot` | Slingshot | One round's facts show `slingKills >= 3`. |
| Lagrange | `lagrange_twenty` | Lagrange Twenty | Round 20 clears in Lagrange. |
| Lagrange | `lagrange_thirty` | Lagrange Thirty | Round 30 clears in Lagrange. |
| Cryo | `cryo_warden_thawed` | Warden Thawed | Round 5 clears in Cryo. |
| Cryo | `cryo_glasscutter` | Glasscutter | One round's facts show `shatterKills >= 5`. |
| Cryo | `cryo_hot_and_cold` | Hot and Cold | One round's facts show `shockKills >= 3`. |
| Cryo | `cryo_twenty` | Cryo Twenty | Round 20 clears in Cryo. |
| Cryo | `cryo_thirty` | Cryo Thirty | Round 30 clears in Cryo. |

**Dare marks.** There are thirty, one per Part C row. Each is generated from `SWARM_DARES`: the id is
`dare_<dare id>`, the name is the dare's mark word, and the event is `swarm:dareKept`.

The existing mastery feats keep their ids and simply show as tags too: First Rope, Razor Release and the others.
Their stripe is `#B7B4A6`.

---

## Part F. The jobs

| id | Board | What it builds | Depends on |
|---|---|---|---|
| CONTENT-META-QUEUE | design | The queue, the new catalog rows, the ready check, `swarmTermsFor(profile)` | PLAY-BETWEEN-RUNS, CONTENT-CARD-WORDS |
| SIM-SWARM-TERMS | engine | Laying the `swarmTerms` launch field from the door to `run.telemetry` | CONTENT-META-QUEUE, STRUCT-SWARM-LEFTOVERS, PLAY-BEND-SLOT |
| PLAY-CRATE-DEAL-POOLS | engine | The Crate and the legendary deal read the pools, plus the stock and the first legendary | SIM-SWARM-TERMS, PLAY-ROUND-LAST-ORDERS, CONTENT-LEGEND-FREIGHT-STATIC, CONTENT-LEGEND-DEPOSIT, CONTENT-RELIC-BENDS |
| SIM-START-CARD | engine | The card held from launch, and its debt | SIM-SWARM-TERMS |
| SIM-ROOM-RULE | engine | The room rule as a launch mutator that still counts for the ladder | SIM-START-CARD, SIM-PILOT-DEEDS, CONTENT-BOSS-SPOILS-FIGHT |
| PLAY-DOOR-HULLS | ui | Unlocked hulls on the ring, and the More list locks the hulls not yet opened | CONTENT-META-QUEUE, CONTENT-STAKE-WORDS-ONE-SOURCE, FX-R-FIRSTREAD-SWEEP |
| PLAY-DOOR-TERMS | ui | The Start card and Room rule rows, the pools sent with Launch, and the new thing preselected | PLAY-DOOR-HULLS, SIM-ROOM-RULE, PLAY-CRATE-DEAL-POOLS |
| PLAY-RUN-OVER-OBJECT | ui | Run Over's object line and art for the five kinds | PLAY-DOOR-TERMS, FX-PUNK-RUN-OVER-MOOD |
| CONTENT-DARES-THIRTY | ember | `src/data/swarmDares.js` from Part C | (none) |
| SIM-DARE-WATCH | engine | The sim system that watches the dare and emits broken or kept | CONTENT-DARES-THIRTY, SIM-SWARM-TERMS, SIM-ROUND-LEDGER, SIM-ROUND-LEDGER-ROOMS, SIM-DOOR-SYSTEMS, SIM-CAST-NOTICES, STRUCT-CUT-DOORLESS-MODES |
| SIM-DARE-STAMP | engine | The run's break and keep stamps, the dare on the result, and a set dare's threat | SIM-DARE-WATCH, SIM-ROOM-RULE |
| PLAY-KILN-DARE-SLIP | ui | The Threat popup becomes Kiln's slip, plus the dare line on Run Over | SIM-DARE-STAMP, PLAY-RUN-OVER-OBJECT, STRUCT-CUT-DOORLESS-MODES |
| PLAY-KILN-DARE-BREATH | ui | Kiln's dare line in the breath | SIM-DARE-STAMP, FX-LEGEND-EMBLEMS, CONTENT-EVO-RESHAPE, FX-R-PITCH-TEMPO |
| CONTENT-MARKS | design | The room marks and dare marks in the feat bag | CONTENT-DARES-THIRTY, SIM-ROUND-LEDGER-ROOMS |
| FX-MARK-CARD | ui | Tags on Run Over, the share card and the door plate | CONTENT-MARKS, PLAY-KILN-DARE-SLIP |
| PLAY-NIGHTLY | ui | Daily and Weekly become the Nightly door card, launch and board line | FX-MARK-CARD, SIM-DARE-STAMP, SIM-ROOM-RULE |
| SIM-NIGHTLY-RECORDS | engine | The Nightly's zero-Scrap opening, the bounties deleted, and the history fields the board line reads | PLAY-NIGHTLY, SIM-DARE-STAMP |

---

## Changes to existing rows

- **PLAY-BETWEEN-RUNS.** Keep everything it builds. Its queue contents (`SURVIVAL_FIRST_EIGHT_UNLOCKS`: COMBAT_LAB kits, Pact
  mutators, One Hull) are replaced by CONTENT-META-QUEUE's `SWARM_META_QUEUE`. If it lands first, CONTENT-META-QUEUE swaps
  them. If it has not landed, it should still land as written. Its `runOverNewThingLine` gains five kinds in
  PLAY-RUN-OVER-OBJECT.
- **STRUCT-SWARM-LEFTOVERS.** Also delete the Threat bounty readout (`Banked Bounty ×…` in `openSwarmRunCard`) only if
  PLAY-KILN-DARE-SLIP has not already replaced that popup. The hangar bounty banking path stays its job.
- **The SWARM-06 Threat wager (`src/data/swarmThreats.js`).** `thin_purse` is no longer offered. The `bounty` fields
  stop being shown or paid. `SWARM_AFFIXES` and the pressure, speed and elite fields stay, read by the set dares.
- **The Daily and Weekly door cards and `CRUCIBLE_WEEKLY_ROTATION`.** They are replaced by the Nightly. `weapons_cold`
  leaves the rotation, because the `no_guns` dare covers it. The other four rotation mutators become room rules.
- **Kiln's breath bets (`KILN_WAGERS` in `src/ui/pilotCards.js`: clean, chain, sigil).** They stay as they are, a side bet on one round. The dare's breath line shares their strip and gives way to a live bet; the dare result always reaches Run Over.
- **CONTENT-KILN-LINE-BANK.** Add the Part C lines to the Kiln bark bank under a `dare` context.

## Disagreements (each one line; the existing call was built on anyway)

- The hull sheets say every hull but the Saucer and the Anvil is pickable at the Swarm door. I open hulls one per
  queue row instead, because 04_SWARM §10A.5 names a hull as an unlock.
- Doc 17 §5 pays dares in Scrap. I pay marks only, because §9 says nothing makes a run stronger, and Scrap earned
  in a run is power in that run.
