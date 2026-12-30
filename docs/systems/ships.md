# Ships

The one reference for hulls, fitting, buying, flight identity and hull ownership.

## 1. What the player meets

In Adventure a new pilot chooses Hitch (balanced), Mule (juggernaut) or Wasp (light) on the New Game screen;
Hitch is the default. At a station with a shipyard the player buys more hulls with credits, subject to
research, one-yard exclusives and yard prices. Fifteen hulls exist, from a scout to the Saucer. Heavy hulls
turn late and carry their wake; light hulls answer the stick fast.

A hull is fitted at Shipworks. Slots have a type and a size (S, M, L); weapon slots also have a facing. A
module must match type, fit the size, and obey the mount rule: a turret ring carries only guns and turrets.
Three capacity budgets (total outfit, weapons, engines) cap the load. The refusal text says which rule
failed. The ship sheet shows six bars: Firepower, Toughness, Speed, Handling, Power, Muscle.

The player may own many hulls; one is active. Selling a hull pays about
half its price, moved by the deeds on the hull's record. In Swarm the player picks a hull at the door
(default Hornet), buys more with banked bounty in the Hangar, and earns the Saucer by felling the Zone 3
boss; the Saucer then answers at any Adventure shipyard.

## 2. How it works

**Hull table.** `SHIPS` in `src/data/ships.js` is pure data. One record per hull: `id`, `name`, `role`, `tier`,
`hull`, `shield`, `mass`, `handling`, `designMass`, `outfitSpace`, `weaponCapacity`, `engineCapacity`,
`driveId`, `thrusterId`, `boost`, `slots`, `price`, optional `buyback`, `requiresTech`, `swarmEarned`,
`shopOffers`, `heavyMotion`, and a `visuals` block. `shipDisplayName(id)` turns an id into a name. The id
`ship_kestrel` is the hull shown as "Hitch"; player-facing text says Hitch only.

**Derived stats.** `src/systems/ships.js` writes derived stats. `getDerivedStats(defId, fittings, player)` is
the one calculator (memoised, 64 entries, cleared by `resetDerivedStatsCache`); `src/ui/ship/shipStats.js`
(`shipStatSheet`, `SHIP_STAT_DEFS`), `src/ui/ship/fitReadout.js`, flight and combat all read it. Do not add a
second one. `makeShipEntitySpec` builds a ship entity, `buildWeaponList` its guns; `recomputeEntity` applies a
recompute to a live entity and emits `ship:statsChanged`, `ship:cargoCapChanged`, `ship:slotsChanged` and
`ship:appearanceChanged`.

**Slots and fitting.** `buildSlotList(shipDef)` gives the stable slot order: weapon, shield, engine, cargo,
mining, utility, thruster (the thruster bay is last so older saves pad cleanly). `fits`, `sizeFits`,
`mountClassOf`, `hardpointClassOf`, `mountRefusal`, `mountOutputFactor` and `fitRefusalText` are the fit law;
`HARDPOINT_ACCEPTS`, `TURRET_RING_OUTPUT` and `WEAPON_MOUNT_CLASSES` live in `src/data/weapons.js`.
`outfitBudgetForFittings` and `outfitBudgetBlocker` enforce the three capacities.
`findMasslineHeadConflict` limits Massline heads. `reconcileIllegalFittings` returns a now-illegal fitting
to inventory.

**Flight identity.** Each hull names a drive in `src/core/flight/propulsionCatalog.js` (`PROPULSION_PROFILES`,
`resolvePropulsionProfile`). The drive owns forward thrust and top speed; the thruster bay owns turn torque,
strafe and brake (`thrusterScaling`). `designMass` is the mass the drive is rated for; `massLoadFactor` and
`MASS_LOAD_LAW` slow acceleration when the ship is heavier. `hullDriveShapeScales` and `driveReferenceForHull`
shape a shared drive by each hull's mass and handling. `flightClassForHull` and `roleOperationalBiases`
(`src/data/shipRoleLattice.js`) set flight class and biases; per-hull helm feel is in
`src/data/flightFeelEnvelopes.js`. `heavyMotion` (slow turn start) is read by `src/systems/tacticalAI.js`.

**Role lattice.** `src/data/shipRoleLattice.js`: one row per hull (`SHIP_ROLE_LATTICE`, `SHIP_ROLE_PATHS`,
`planHullRolePath`, `validateRoleLattice`, `findDominatedSameTierHulls`); it rejects a hull strictly worse than
another of the same tier.

**Buying and owning.** The player's hulls are `state.player.ownedShips[]` with `state.player.activeShipIndex`
(`src/core/gameState.js`). An owned record holds `defId`, `fittings[]` (positional by slot),
`fittedInstances`, `appearance`, `livingHull`, and optionally `cargo`, `parkedBody`, `vesselId`,
`fleetAssignmentId`, `ramPlateHistory`. Methods on the `ships` system: `buyShip`, `buyImpound`, `sellShip`,
`setActiveShip`, `buyModule`, `sellModule`, `grantModule`, `unlockTech`, `isUnlocked`, `setShipName`,
`setShipAppearance`, loadout presets; it listens to the `ui:` intents of the same names (`ui:buyShip`,
`ui:fitModule`, `ui:unlockTech` and so on). Hull and fit intents pass `withShipworksAccess`, which needs a
docked station whose `services` include `shipyard` (hull) or `shipyard`/`module_craft` (outfit); see
`shipworksStationAccess`. It emits `ship:purchased`, `ship:massChanged`, `ship:livingHullChanged`,
`ship:roleContext`, `ship:parkedHoldSwap`, `module:purchased`, `module:granted`, `module:sold`,
`module:fitRefused`, `tech:researched`, and `economy:chargeCredits` / `economy:grantCredits` for money.
Credits are never written here directly.

**Price rule.** `shipyardHullInfo(defId, stationId)` and `shipyardPurchaseQuote(state, defId)` give what a
yard lists. A `shopOffers` entry overrides the catalog price at that station; an entry with `exclusive: true`
means only that yard builds the hull. `isUnlocked` passes when `requiresTech` is researched, or the yard
offers it, or (for `swarmEarned`) the crossover ledger says earned (`swarmCrossoverEarned` in
`src/data/swarmCrossover.js`). `defLockReasonText` writes the refusal.

**Resale.** `deedResaleQuote(owned, shipDef)` prices a sale from `buyback` (else `price`): base half, plus a
renown premium, minus scar discounts, never above base. A tracked vessel is sold only through the shipjack
rules (below).

**Living hull.** `src/core/livingHull.js` keeps scars, renown, patches, trinkets and graffiti per owned hull;
`src/core/shipAppearance.js` keeps livery and decals; `src/data/hullIdentity.js` names an owned hull. Three
committed player rams mint one `mod_ram_plate_scarred` bound to that hull (`normalizeRamPlateHistory`).

**Starters and Swarm.** `NEW_GAME_STARTERS` in `src/data/newGameDefaults.js` is the one starter list
(`starter_hitch`, `starter_mule`, `starter_wasp`; `DEFAULT_STARTER_ID` is Hitch). Both doors read it, as do
`src/ui/screens/newGame.js` and `src/ui/swarmDoorTraits.js`. `SWARM_STARTER_PROFILES` in
`src/data/swarmStarterProfiles.js` scales the trio only for a crucible-profile player so each reaches about
Hornet's budget (read by `swarmStarterProfileFor`). The Swarm door picks from every hull except earn-only
ones; `SWARM_DEFAULT_HULL_ID` is `ship_hornet` (`src/ui/crucibleLaunch.js`). The Hangar
(`src/data/swarmHangar.js`) sells hulls for banked bounty by tier
(`HANGAR_HULL_PRICES`, `hangarHullRack`); `buyHull` refuses any saucer id. At run start `installRunHulls`
(`src/systems/survivalRun.js`) adds the bought hulls and the earned crossover hulls from the ledger
(`swarmEarnedHullDefIds`).

**Saucer.** `src/data/saucer.js` (`SAUCER_ID`, `SAUCER_WEAPONS`, `saucerFittingRefusal`): built-in drive and
boost, three built-in turret weapons, and it refuses engine, thruster and boost-replacement fittings. Its
catalog drive is `drive_inertialess_s` (gravimetric family). The player's disc flies by velocity command:
`saucerVelocity` in `src/core/flight/saucerControl.js` uses `SAUCER_DRIVE` (cruise 340, boost 900), called
from `src/systems/flightV3.js`. Its earn row is `hull:ship_saucer` (`SWARM_SAUCER_EARN_WAVE`); the research
tree does not list it.

**Control transfer (Black Flag).** Boarding another living hull lives in `src/systems/shipControlTransfer.js`
(`captureAndTransfer`, `admitCapturedVessel`) and `src/systems/shipjack.js`; title, custody and component
provenance in `src/shipjack/`. State is the optional `player.shipjack`. Handoff range is
`SHIPJACK_HANDOFF_RANGE_WU` (115). Transfer moves control between two live bodies, keeps each body's damage,
cargo and modules, and never grants clean title. A successful handoff also clears any encounter despawn timer
on the captured hull: a prize taken just after an encounter resolves stays the player's instead of vanishing
when the release deadline lapses. Kill switches: `state.flags.blackFlagControlTransfer` or
`state.settings.gameplay.shipjackHandoff` set to false. A tracked hull cannot be sold by `sellShip` or
switched to unless it sits at the docked berth.

## 3. Rules and numbers in force

- Hull count: 15 in `SHIPS`; tiers T0 to T5. Hitch is `ship_kestrel`.
- Hull / shield / mass / price: Hitch 170/40/18/0; Pelican 180/60/32/15,000; Wasp 90/60/11/28,000; Mule
  560/55/33/35,000; Drifter 320/180/48/68,000; Hornet 260/240/24/78,000; Ironback 480/160/90/92,000;
  Hawser 380/130/68/85,000; Bastion 640/460/80/220,000; Atlas 720/300/200/260,000; Ranger 480/380/60/195,000;
  Warden 1100/820/150/340,000; Colossus 1600/1100/300/420,000; Leviathan 3200/2600/600/720,000; Saucer
  2200/2600/520/1,500,000.
- Tow class (empty fit, `towClassMassFor` in `src/systems/shipCapabilities.js`; cargo lowers the live
  rating, the hull's rated verdict does not move): Hitch 34 t, Pelican 45, Wasp 46, Mule 44, Drifter 69, Hornet 86,
  Ironback no Line load, Hawser 284, Bastion 132, Atlas 38, Ranger 52, Warden 193, Colossus 1,356,
  Leviathan 2,228, Saucer 3,666. Every non-capital fit stays under 400 t. The capital XL-torch tier
  (Colossus, Leviathan) is rated on a 6 s under-way window — its spool is seconds long — and clears the
  Great Tanker's 800 t tow door; the Saucer clears it on its own inertialess drive. The tug tier (any
  hull whose authored role is `tug` — today only the Hawser) is rated on a 2.7 s under-way window, its
  torch spool included, which puts the empty tug at 284 t: its authored yard doors (90–260 t) clear by
  a small margin, and it still refuses the Tanker's 800 t door.
- Research gates (`requiresTech`): Hornet `tech_strike_craft`, Ironback `tech_industrial_mining`, Hawser
  `tech_tractor_systems`, Bastion `tech_warship_license`, Atlas `tech_bulk_logistics`, Ranger
  `tech_long_range_survey`, Warden `tech_capital_weapons`, Colossus `tech_capital_hulls`, Leviathan
  `tech_flagship_command`. Hitch, Pelican, Wasp, Mule, Drifter and Saucer have none.
- Yard offers: Hitch exclusive at `station_helios`; Pelican 12,000 at Helios; Mule exclusive at
  `station_tethys` (32,000); Atlas exclusive at Tethys (240,000); Ironback 78,000 and Hawser 72,000 at
  `station_forge`.
- Drives are named per hull by `driveId` in `src/data/ships.js`. The Saucer's `drive_inertialess_s` profile has
  maxSpeed 240, boost 420, travelCeiling 420; the player's velocity command uses `SAUCER_DRIVE` 340/900.
- Capacities (outfit / weapon / engine tonnes): Hitch 20/4/9, Wasp 22/7/9, Hornet 46/24/18, Saucer 240/96/18.
- `heavyMotion` is authored on Atlas, Warden, Colossus and Leviathan; the Saucer has none by design.
- `MASS_LOAD_LAW`: exponent 0.65, floor 0.30, ceiling 1 (a hull at or under `designMass` is unchanged;
  speeds are not scaled by load). `HULL_DRIVE_SHAPE`: exponents for speed 0.08/0.20, accel 0.15/0.35, turn
  0.15/0.45 (mass/handling), scale clamped 0.35 to 1.35.
- Resale: `RESALE_BASE_FRACTION` 0.5; renown premium 0.02 per act, cap 0.10; open scar discounts 0.01 to
  0.04 by band, patched 0.005, discount cap 0.15.
- Swarm starter multipliers (hull / shield / weapon damage): Hitch 2.40/2.80/1.40, Wasp 2.20/2.00/2.00,
  Mule 1.55/1.80/1.00. `ballastT` 15 / 15 / 17 brings each to its Adventure weight (35 / 30 / 53 t) on the
  Rope and in a crash; the drive never feels it, so free flight is the same with or without it.
- Hangar hull prices by tier 0 to 5: 400 to 3400 (`HANGAR_HULL_PRICES`). Saucer earn wave 30.

## 4. Decided, not yet built

- Each hull carries one signature rule (Hitch reels the Rope half again as fast and is thrown twice as hard by the catch, Atlas holds a second Rope mount,
  Ironback's plate deals more outward collision damage, the Shiv's boost is a 1.5 s burn locked to one line while the nose turns free, the Hornet's let-go throws it 1.8 times harder, Leviathan
  widens Pull radius, and so on for all fifteen). Hitch, Shiv and Hornet are built (`signature` in `src/data/ships.js`). (CX-047, CX-117)
- A feel test checks that light hulls orbit a latched rock and heavy hulls tow it; every tow-gated door is
  reachable by at least one buyable hull, and the Warden does not out-tow the Colossus. (CX-047, CX-117)
- Every hull's top-down silhouette is unique (outline overlap at most 0.7 at 64 px). (CX-047)
- The shipyard shows the owned hull on a lit stand with glowing hardpoints, previews a gun on it, and shows
  three numbers with arrows against current gear (job `ui-screens.shipworks-stage-hull` builds the stage). A free "Try" button runs a 20-second sandbox and returns the shipyard unchanged;
  buying plays a crane swap of the hull on the stand. Not built. (CX-094)
- Hull stat bars on the ship sheet should read relative to a hull class (Skater, Mid, Hauler, Juggernaut).
  The six bars exist and the sheet already names a build from the stat shape (Gunboat, Brawler, Hauler,
  Workhorse, Runner, Skirmisher in `shipStats.js`); the class bands are not enforced. (bible SHIPS)
- Parts show where they mount on the hull: fittings are visible, and the ship wears its fit. (EC-G07)
- Hull value hierarchy and package rows for every hull: jobs `rc.hull-values`, `rc.flip-hulls`.

Older docs disagree with the code on: sixteen hulls, Saucer price (code 1.5 M) and unlock (earned in Swarm),
and the third starter (Mule, not Pelican).

## 5. Traps

- The Hitch is `ship_kestrel`. Saves, assets and tests use the id; every player string says Hitch.
- `getDerivedStats` caches by hull, fittings and a few player fields, not catalog contents. A test that
  patches a `SHIPS` or `MODULES` record in place must call `resetDerivedStatsCache()` before and after.
  Treat the returned nested blocks (`propulsion`, `flightModel`, `roleIdentity`) as read-only.
- `fittings[]` is positional by `buildSlotList` order. Adding a slot type anywhere but the end shifts every
  saved fit. The thruster slot is last for this reason.
- Raising `designMass` above the true loaded mass hides the load penalty; lowering it slows a fitted hull.
- A purchasable drive must not raise the governed combat cap; `DRIVE_SCALED_SPEED_KEYS` is only
  `boostMaxSpeed`.
- Thruster yaw rate scales on a square root (`THRUSTER_RATE_KEYS`), not linearly.
- `swarmEarned` hulls stay out of the Hangar rack and out of research; `buyHull` refuses saucer ids.
- Swarm refits and the Hangar write the Crucible profile only, not Adventure credits or hulls.
- A hull with `vesselId` is tracked by the shipjack module. Selling or switching it outside that module's
  rules loses title and condition.
- Hull strings in `src/data/ships.js` must not start with a registered id prefix (`ship_`, `wpn_`, ...)
  outside real references, or `scripts/check-data-refs.mjs` reads them as ids.

## 6. Where to change X

- A hull's numbers, slots, price, gate or yard: its record in `src/data/ships.js`, its row in
  `src/data/shipRoleLattice.js`, tech unlock in `src/data/tech.js`.
- How a hull flies: `driveId` plus `src/core/flight/propulsionCatalog.js`, `src/data/flightFeelEnvelopes.js`,
  `MASS_LOAD_LAW` and `HULL_DRIVE_SHAPE`.
- Fit rules: `fits`, `mountRefusal`, `outfitBudgetBlocker`; starters: `NEW_GAME_STARTERS`; Swarm hulls:
  `src/data/swarmHangar.js`, `src/data/swarmCrossover.js`; sheet: `src/ui/ship/shipStats.js`; Shipworks:
  `src/ui/station/screens/shipworks.js`; live fit preview: `src/ui/presenters/engineeringPreview.js`
  (`presentModuleFitPreview`); capability band, condition and hull scars: `src/ui/ship/shipBandModels.js`;
  fit rows and module sentences: `src/ui/ship/fitReadout.js`; look: `visuals`, `src/render/visualFactory.js`.
