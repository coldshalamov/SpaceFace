# Cargo

The hold, the bag you see, the weight it puts on the hull, and the crates you throw overboard.
Read this before changing how goods are stored, how heavy they make the ship, or how they leave it.

## 1. What the player meets

In Adventure the ship has a hold. One key opens the bag: a small grid of slots at the right edge
of the screen. It does not pause a calm flight. Mined ore, bought goods and picked-up crates land
in the slots. Like goods stack to 20 per slot (bulky goods 10, story items and the like one per
slot). A full bag refuses more.

Drag a stack out of the bag, or press the jettison key, and the goods leave aft as a real crate in
space. The crate collides, can be roped and towed, and can be picked up again after a short delay.
Dumping sealed contract freight asks one confirmation question first.

A loaded ship flies worse. Past the hull's design mass the ship keeps less of its acceleration,
and the market shows the "-N% thrust" a load will cost before you buy it. Docking too fast spills one or two crates at the berth.
Kill loot goes to a separate salvage bay (the bag's Salvage tab) that is cashed in at the dock, not
into the trade hold. The bag has three tabs: Cargo, Gear, Salvage.

## 2. How it works

**One owner.** `src/systems/cargo.js` (the `cargo` system object) is the only writer of
`state.player.cargo` and `state.player.salvageBay`. Everything else sends an event or calls its
exports. One exception is by design: the `moisture` record inside the cargo object belongs to
`src/systems/moistureLoss.js` (Drift's sun-sublimation), and the save carries it with the cargo.

State shape (`state.player.cargo`, default in `src/core/gameState.js`):
`slots` (dense list of `{commodityId, qty}`), `slotCount`, `items` (a derived commodity-to-total
mirror), `usedVolume`, `usedMass`, `capVolume`, `capMass`, optional `richLots`, `dockSpill`,
`moisture`. The slot list is the truth. `items`, `usedVolume` and `usedMass` are caches re-derived
by `recompute` and `syncItemsFromSlots`.

**Mutation funnel.** `addCargo`, `removeCargo`, `removeCargoFromSlot`, `splitCargoStack`,
`mergeCargoStacks`, `moveCargoStack`, `sortCargoBag`, `ensureSlots`. Slots are the only hard
admission cap. Volume and mass are readouts. Persistent story items (`PERSISTENT_CARGO` from
`src/data/narrative.js`) can never be refused; they land as an over-cap tail.

**Slot law.** `src/data/cargoSlots.js`: `CARGO_SLOTS`, `slotCountForCargoCap`, `unitsPerSlotForDef`,
`packItemsIntoSlots`, `fillSlots`, `slotUnitsFit`. The slot count derives from the hull's
`cargoCap` in `src/systems/ships.js` (`cargoSlots` in the derived stats).

**Goods tables.** `COMMODITIES` in `src/data/commodities.js` (columns `volPerU`, `massPerU`,
`stack`, `legality`). `src/data/cargoIdentity.js` (`cargoIdentityOf`, `reactionForSpill`) stamps
owner and legality on crates. `src/data/commodityVolatileClasses.js` (`volatileClassOf`) scales the
throw speed of volatile goods. Reservations for sealed contract freight live in
`src/systems/cargoReservations.js` (`reservedCargoQuantity`, `sellableCargoQuantity`,
`isUnsellableCargo`); shipment custody helpers in `src/systems/cargoCustody.js`.

**Events it listens to** (all via `subscribe` in `cargo.init`): `pickup:collected` (player only;
kinds `ore` and `cargo`; writes `acceptedAmount` and `rejectedAmount` back on the payload; kill loot
goes to the bay through `addSalvage`),
`cargo:persistentAdded`, `cargo:splitStack`, `cargo:mergeStacks`, `cargo:moveStack`,
`cargo:sortBag`, `cargo:jettisonStack`, `drill:break`, `dock:docked` (hot-dock spill and salvage
cash-in), `save:loaded`, `game:new`, `game:newGame`, and its own `cargo:changed`.
The main thread sends the bag intents across the worker boundary; they are listed in
`src/core/mainToSimEventSurface.js`.

**Events it emits:** `cargo:changed` (every write), `cargo:full`, `cargo:massSettled` (once per
cargo update after any number of writes), `cargo:jettisoned`, `cargo:jettisonSealed`,
`cargo:sealedFreightJettisoned`, `cargo:hotDockSpill`, `cargo:parkedHoldSwapped`,
`cargo:parkedTransfer`, `salvage:changed`, `salvage:bayCashedIn`. Other owners emit the loss
events `cargo:fragileLost` (`src/systems/fragileCargo.js`) and `cargo:caughtByNet`
(`src/systems/lootShards.js`).

**Weight on the hull.** `src/systems/ships.js`: `derivedForOwned` reads `player.cargo.usedMass`,
adds it to `dryMass`, and publishes `cargoMass`, `operationalMass` and `mass`. `massLoadFactor` and
`MASS_LOAD_LAW` turn operational mass into the share of acceleration kept; `buildDerivedPropulsion`
multiplies every key in `MASS_SCALED_PROFILE_KEYS` by it. The ships system listens for
`cargo:changed` (marks dirty) and `cargo:massSettled` (runs `flushCargoMassRefresh`), which
rebuilds the derived stats, copies thrust, turn rate, flight model and mass onto the ship entity
(`copyOperationalMassOntoEntity`, which also syncs physics mass and inertia) and emits
`ship:massChanged`. The ship body's mass is therefore hull plus hold.

**Jettison.** `cargo.jettison(commodityId, qty, options)` removes the goods first, then calls
`spawnJettisonedCargoPod` in `src/systems/lootShards.js`, which builds a payload body of type
`JETTISONED_CARGO_PAYLOAD_TYPE` (`src/data/cargoPayloadTypes.js`) with `flags.persistent`. Pod mass
comes from `cargoPodMassForContents`. Units a pod could not take return to the hold as stacks.
Input: the `jettisonLot` and `jettisonLotAll` actions are read in `cargo.update`; when a bore mouth
is open the same verb stows the lot behind the cap (`src/systems/boreDeadDrop.js`).
`selectedJettisonLot` picks the lot.

**Hot dock.** `cargo._spillHotArrival` jettisons pods beside the hull when the ship arrives faster
than a fraction of its governed cruise speed, and emits `cargo:hotDockSpill` plus a
`presentation:cue` (`cargo.spill.berth`).

**Salvage bay.** `SALVAGE_BAY`, `salvageBayCap`, `addSalvage`, `cashInSalvage`,
`removeSalvageBayCargo`. Same slot shape as the hold; created lazily at the first kill pickup.

**UI.** `src/ui/cargoBag.js` (`createCargoBag`, `bagModel`, `BAG_TABS`) is mounted from
`src/ui/hud.js` and opened by `ui:toggleCargo`. It only emits intents and re-renders on
`cargo:changed`, `cargo:massSettled` and `cargo:jettisoned`. The thrust forecast for a load is
`loadHandlingForecast` in `src/ui/market/tradeLogic.js`.

**Save.** `_serializeCargo` and `_restoreCargo` in `src/save/saveSystem.js`. Saved: `items`,
`capVolume`, `capMass`, `slots`, `slotCount`, `richLots`, `moisture` and `salvageBay` (`items`,
`slots`). Not saved: `usedMass` and `usedVolume`. After load, `cargo.recompute()` rebuilds them
before ship stats are derived. An older save with only `items` packs into slots on first touch
(`ensureSlots`); nothing is dropped, and an over-cap load stays aboard as the over-cap tail.
Live crates are world bodies and ride the world save, not the cargo record.

## 3. Rules and numbers in force

- Slots: `CARGO_SLOTS` = 20 volume per slot, rows of 4, min 8, max 96 slots; `stackOrdinary` 20,
  `stackBulky` 10, bulky when `volPerU` is above 1.2 (`bulkyVolume`).
- Mass law (`MASS_LOAD_LAW` in `ships.js`): `exponent` 0.65, `floor` 0.30, `ceiling` 1. At or under
  the hull's design mass the factor is 1. Past it the factor is `(designMass / operationalMass)^0.65`,
  never below 0.30. `designMassForHull` uses the hull's `designMass`, else its dry `mass`.
- Cargo mass is `massPerU` per unit from the goods table, summed over the slot list.
  Operational mass is dry mass (hull plus fitted modules) plus cargo mass.
- Jettison: `JETTISON_POD_RADIUS` 3, `JETTISON_EJECT_SPEED` 60 (aft, scaled by the volatile class
  `throwRangeMult`), `JETTISON_CLEARANCE` 4, `JETTISON_PICKUP_EMBARGO_S` 2 seconds before the
  player can scoop the crate back.
- Pods: `JETTISONED_CARGO_MASS_FLOOR` 20 (a pod is never lighter), `MAX_JETTISONED_CARGO_PODS` 48
  live per sector (oldest evicted by `enforceJettisonedCargoPodCap`).
- Hot dock: `HOT_DOCK_CRUISE_FRACTION` 0.2 of governed cruise speed; 1 crate above it, 2
  (`HOT_DOCK_MAX_PODS`) at 1.25 times it. Only unsealed goods spill; one unit per crate.
- Salvage bay (`SALVAGE_BAY`): cap is `capMult` 5 times the hold volume, floor `capFloor` 600;
  `saleRate` 0.6 of reference price at cash-in.
- Sealed freight: a dump that reaches into reserved units is refused and answered with
  `cargo:jettisonSealed` until the caller repeats with `confirmSealed: true`.
- Scale 4 (Kessler) deck: a stopped pilot's jettison inside that ring is a gentle set-down
  (`kesslerCargoRelease`); it refuses with a toast when there is no clear room.

## 4. Decided, not yet built

- Cargo shows as pods clipped to the hull's cargo points, one pod per 3 t up to 6 visible, so you
  see your load (CX-176-cargo-has-mass).
- Crossing a mass-class boundary on the Rope shows a one-time card, "Loaded. You're the heavy one
  now." (CX-176-cargo-has-mass).  Not built.
- A thrown jettisoned pod counts its mass when the Rope throws it as a weapon (CX-176). Pod bodies
  already carry their mass; nothing yet names or tunes the throw as a weapon.

- CX-176 also said Swarm is unaffected by cargo mass; nothing in the code gives Swarm a trade hold.

Dropped from the candidate: its handling formula (hull mass over total mass to the 0.5 power, capped
at a 45% slowdown) and its "1 t per unit" mass. The code uses `MASS_LOAD_LAW` and per-commodity
`massPerU`, and nothing in the rulings asks for the old numbers. No candidate decision contradicts `design/overhaul/00_RULINGS.md` (R22 is the
bag ruling and the code follows it).

## 5. Traps

- Never write `usedMass`, `usedVolume` or `items` by hand. They are caches of the slot list;
  `recompute` overwrites them. Use `addCargo` and `removeCargo`.
- `usedMass` is not saved. Any new load path must call `cargo.recompute()` before ship stats are
  derived, or the ship loads weightless.
- Mass reaches the ship through `cargo:massSettled`, not `cargo:changed`. A caller that reads
  `derived.cargoMass` in the same tick as a write sees the old value.
- `cargo:changed` carries the whole `cargo` object. Do not mutate it in a listener.
- `jettison` removes goods before spawning crates. A crate that fails to spawn must hand its units
  back (the `finally` block does); keep that path whole when you edit it.
- Persistent story items have volume 0 and slot size 1, so they never fill a hold, but they do add
  mass and sit as an over-cap tail when the bag is full.
- Crate mass is the contents mass or the 20 floor, whichever is larger. A one-unit crate weighs 20,
  not the unit's `massPerU`.
- Kill loot and trade goods are separate stores. Changing which store a pickup lands in changes
  what the dock cashes in.
- `cargo:jettisonStack` is the one sim command for dumping a stack. The bag must emit it, and the
  main-to-sim surface list must name it, or the click does nothing in the worker.

## 6. Where to change X

- Slot count, stack sizes, packing: `src/data/cargoSlots.js` (`CARGO_SLOTS`).
- A commodity's weight, volume, stack size or legality: its row in `src/data/commodities.js`.
- How much weight slows the ship: `MASS_LOAD_LAW`, `massLoadFactor` and `MASS_SCALED_PROFILE_KEYS`
  in `src/systems/ships.js`; a hull's rating is its `designMass` in `src/data/ships.js`.
- Add or remove goods from the hold: only `addCargo` and `removeCargo` in `src/systems/cargo.js`.
- How a crate leaves the ship (speed, delay, position): `jettison` and the `JETTISON_*` constants in
  `src/systems/cargo.js`; crate body, mass and cap in `spawnJettisonedCargoPod` in
  `src/systems/lootShards.js`.
- Hot-dock spill: `HOT_DOCK_*` and `_spillHotArrival` in `src/systems/cargo.js`.
- The bag panel and its gestures: `src/ui/cargoBag.js`; the market's thrust forecast:
  `loadHandlingForecast` in `src/ui/market/tradeLogic.js`.
- What is saved: `_serializeCargo` and `_restoreCargo` in `src/save/saveSystem.js`.
