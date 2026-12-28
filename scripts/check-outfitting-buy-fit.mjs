import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { collectionHandle, ownsStationGear } from '../src/systems/stationGear.js';
import { shipworksSlotComparison } from '../src/ui/station/screens/shipworks.js';
import {
  describeOutfittingPurchase,
  statSnippet,
} from '../src/ui/station/outfittingGuidance.js';
import {
  MASS_LOAD_LAW,
  buildSlotList,
  designMassForHull,
  findMasslineHeadConflict,
  fittingsFromDefaultModules,
  getDerivedStats,
  massLoadFactor,
  outfitBudgetBlocker,
  outfitBudgetForFittings,
  ships,
} from '../src/systems/ships.js';

function createBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
  };
}

function eventPayload(events, name) {
  const event = events.find((entry) => entry.name === name);
  return event && event.payload;
}

const shipDef = SHIPS.find((entry) => entry.id === 'ship_kestrel');
const slots = buildSlotList(shipDef);
const moduleById = (id) => MODULES.find((entry) => entry.id === id);
const weaponById = (id) => WEAPONS.find((entry) => entry.id === id);

const ramPlate = moduleById('mod_ram_plate');
assert.equal(statSnippet(ramPlate), '+80% ram dmg',
  'the shop describes the Ram Plate combat verb before purchase');
assert.equal(getDerivedStats(shipDef.id, fittingsFromDefaultModules(shipDef.id, [ramPlate.id])).ramDamageDealtMult, 1.8,
  'a fitted Ram Plate reaches the live derived ship state');
assert.equal(getDerivedStats(shipDef.id, []).ramDamageDealtMult, 0,
  'ordinary craft contact remains non-damaging without a Ram Plate');

for (const hull of SHIPS) {
  assert.ok(Number.isFinite(hull.outfitSpace) && hull.outfitSpace > 0, hull.id + ' authors outfitSpace');
  assert.ok(Number.isFinite(hull.weaponCapacity) && hull.weaponCapacity >= 0, hull.id + ' authors weaponCapacity');
  assert.ok(Number.isFinite(hull.engineCapacity) && hull.engineCapacity >= 0, hull.id + ' authors engineCapacity');
}

const starterFittings = fittingsFromDefaultModules('ship_kestrel', [
  'wpn_pulse_laser_s',
  'mod_mining_laser_s',
  'mod_engine_ion_m',
  'mod_shield_booster_s',
]);
const starterBudget = outfitBudgetForFittings(shipDef, starterFittings);
assert.equal(starterBudget.fits, true, 'the shipped starter fit remains inside all nested budgets');
assert.equal(outfitBudgetBlocker(shipDef, starterFittings), null);

const overloadedStarter = fittingsFromDefaultModules('ship_kestrel', [
  'wpn_autocannon_s',
  'mod_shield_booster_s',
  'mod_engine_fusion_m',
  'mod_smuggler_hold',
  'mod_mining_laser_s',
  'mod_ram_plate',
]);
assert.equal(outfitBudgetBlocker(shipDef, overloadedStarter)?.reason, 'outfit_space',
  'a slot-compatible heavy build is still rejected by the master pool');

const waspDef = SHIPS.find((entry) => entry.id === 'ship_wasp');
const waspSlots = buildSlotList(waspDef);
const stockPair = fittingsFromDefaultModules(waspDef.id, waspDef.stockGuns);
const stockBudget = outfitBudgetForFittings(waspDef, stockPair);
assert.equal(stockBudget.weaponUsed, stockBudget.weaponCapacity, 'both stock guns use the exact weapon allowance');
assert.equal(stockBudget.fits, true);
assert.equal(describeOutfittingPurchase(weaponById('wpn_autocannon_s'),
  { credits: 10000, researchedNodes: ['tech_combat_basics'] }, waspSlots,
  fittingsFromDefaultModules(waspDef.id, ['wpn_autocannon_s']), waspDef).fitSlotIndex, 1);
const oneHeavyGun = fittingsFromDefaultModules(waspDef.id, ['wpn_debris_orbit_s']);
assert.equal(oneHeavyGun[0], 'wpn_debris_orbit_s');
const secondGunPurchase = describeOutfittingPurchase(
  weaponById('wpn_autocannon_s'),
  { credits: 10000, researchedNodes: ['tech_combat_basics'] },
  waspSlots,
  oneHeavyGun,
  waspDef,
);
assert.equal(secondGunPurchase.state, 'inventory', 'an over-cap second gun is not promised as Buy & Fit');
assert.equal(secondGunPurchase.fitBlocker?.reason, 'weapon_capacity');
assert.match(secondGunPurchase.title, /Weapon capacity exceeded \(9\/8 t\)/);
let guidance = describeOutfittingPurchase(moduleById('mod_shield_capacitor_m'), {
  credits: 100000,
  researchedNodes: [],
}, slots, []);
assert.equal(guidance.state, 'locked');
assert.equal(guidance.disabled, true);
assert.equal(guidance.label, 'Research Deflector Theory');
assert.match(guidance.title, /requires Deflector Theory/);

guidance = describeOutfittingPurchase(moduleById('mod_shield_booster_s'), {
  credits: 500,
  researchedNodes: [],
}, slots, []);
assert.equal(guidance.state, 'funding');
assert.equal(guidance.disabled, true);
assert.equal(guidance.label, 'Need 5,500 cr');

guidance = describeOutfittingPurchase(moduleById('mod_shield_booster_s'), {
  credits: 10000,
  researchedNodes: [],
}, slots, []);
assert.equal(guidance.state, 'fit');
assert.equal(guidance.disabled, false);
assert.equal(guidance.label, 'Buy & Fit');
assert.equal(guidance.fitSlotIndex, 1);

guidance = describeOutfittingPurchase(moduleById('mod_shield_booster_s'), {
  credits: 10000,
  researchedNodes: [],
}, slots, [null, 'mod_shield_booster_s']);
assert.equal(guidance.state, 'inventory');
assert.equal(guidance.label, 'Buy once');
assert.match(guidance.title, /compatible slot is full/);

guidance = describeOutfittingPurchase(moduleById('mod_cargo_pod_m'), {
  credits: 10000,
  researchedNodes: [],
}, slots, []);
assert.equal(guidance.state, 'inventory');
assert.equal(guidance.hasSlot, false);
assert.equal(guidance.label, 'Buy once');
assert.match(guidance.title, /No compatible cargo M slot/);

// Swing Drive M rides the first station's rack: Helios stocks it at first-haul price with no
// Drive Tuning stop; the catalog price and the research gate stand everywhere else.
const swingDrive = moduleById('mod_swing_drive_m');
assert.equal(swingDrive.price, 19000, 'the catalog keeps the Swing Drive price');
assert.equal(swingDrive.requiresTech, 'tech_drive_tuning', 'the Swing Drive stays on its tech node');
assert.match(statSnippet(swingDrive), /dash swings around a taut line/i,
  'the shop describes the Swing Drive pendulum verb before purchase');
assert.doesNotMatch(statSnippet(swingDrive), /%/, 'the shop sentence carries no percentage');
guidance = describeOutfittingPurchase(swingDrive, {
  credits: 12000,
  researchedNodes: [],
}, slots, [], shipDef, { stationId: 'station_helios' });
assert.equal(guidance.unlocked, true, 'the first-station listing waives the research stop');
assert.equal(guidance.price, 12000, 'one starter-field haul pays the listing price');
assert.equal(guidance.disabled, false, 'the first station sells it to an unresearched pilot');
guidance = describeOutfittingPurchase(swingDrive, {
  credits: 12000,
  researchedNodes: [],
}, slots, [], shipDef, { stationId: 'station_tethys' });
assert.equal(guidance.state, 'locked', 'off the first station the research gate still stands');
assert.equal(guidance.price, 19000, 'off the first station the catalog price stands');

const bus = createBus();
const state = {
  tick: 17,
  playerId: 1,
  entities: new Map(),
  player: {
    credits: 10000,
    activeShipIndex: 0,
    ownedShips: [{ defId: 'ship_kestrel', fittings: new Array(slots.length).fill(null) }],
    moduleInventory: [],
    researchedNodes: [],
    efficiencyMods: {},
    cargo: { usedVolume: 0, capVolume: 40, items: {} },
  },
};
state.entities.set(1, {
  id: 1,
  alive: true,
  type: 'ship',
  data: { defId: 'ship_kestrel' },
  hull: 120,
  hullMax: 120,
  shield: 40,
  shieldMax: 40,
  cap: 80,
  capMax: 80,
});

const sys = Object.create(ships);
sys.init({ state, bus, helpers: {} });
bus.on('economy:chargeCredits', ({ amount }) => { state.player.credits -= amount; });

const ok = sys.buyModule({ defId: 'mod_shield_booster_s', fitSlotIndex: 1 });

assert.equal(ok, true, 'buyModule should accept a valid buy-and-fit request');
assert.equal(state.player.ownedShips[0].fittings[1], 'mod_shield_booster_s',
  'buy-and-fit should equip the purchased module into the requested slot');
assert.equal(state.player.moduleInventory.length, 0,
  'buy-and-fit should not leave a duplicate inventory item after equipping');
assert.equal(eventPayload(bus.events, 'economy:chargeCredits').amount, 6000,
  'buy-and-fit should still route credits through the economy charge event');
assert.equal(eventPayload(bus.events, 'module:purchased').fitSlotIndex, 1,
  'module:purchased should report the fitted slot for UI/probe confidence');
assert.equal(eventPayload(bus.events, 'module:equipped').defId, 'mod_shield_booster_s',
  'buy-and-fit should emit the canonical module:equipped event');
assert(bus.events.some((entry) => entry.name === 'toast' && /Purchased and equipped Shield Booster S/.test(entry.payload && entry.payload.text)),
  'buy-and-fit should tell the player the module was equipped immediately');

assert.equal(state.player.credits, 4000);
assert.ok(ownsStationGear(state.player, 'mod_shield_booster_s'));
const ownedQuote = describeOutfittingPurchase(moduleById('mod_shield_booster_s'),
  state.player, slots, state.player.ownedShips[0].fittings, shipDef);
assert.equal(ownedQuote.state, 'owned');
assert.equal(ownedQuote.price, 0);
bus.events.length = 0;
assert.equal(sys.buyModule({ defId: 'mod_shield_booster_s', fitSlotIndex: 1 }), false);
assert.equal(eventPayload(bus.events, 'module:fitRefused').reason, 'already_owned');
assert.equal(eventPayload(bus.events, 'economy:chargeCredits'), undefined);
assert.equal(eventPayload(bus.events, 'module:purchased'), undefined);
bus.events.length = 0;
assert.equal(sys.buyModule({ defId: 'mod_shield_liner_s', fitSlotIndex: 1 }), true,
  'buy-and-fit can replace the selected occupied compatible slot');
assert.equal(state.player.ownedShips[0].fittings[1], 'mod_shield_liner_s',
  'replacement keeps the purchased module in the selected slot');
assert.equal(state.player.moduleInventory.length, 1,
  'replacement returns the removed module to inventory');
assert.equal(state.player.moduleInventory[0].defId, 'mod_shield_booster_s',
  'replacement inventory record is the displaced fitting');
assert.equal(eventPayload(bus.events, 'module:purchased').fitSlotIndex, 1,
  'replacement purchase receipt retains the selected fitting slot');
assert.equal(state.player.credits, 1600);
bus.events.length = 0;
assert.equal(sys.fitModule({ slotIndex: 1, instanceId: collectionHandle('mod_shield_booster_s') }), true);
assert.equal(state.player.ownedShips[0].fittings[1], 'mod_shield_booster_s');
assert.equal(eventPayload(bus.events, 'economy:chargeCredits'), undefined);
assert.equal(eventPayload(bus.events, 'module:purchased'), undefined);
assert.equal(state.player.credits, 1600);

const drifterDef = SHIPS.find((entry) => entry.id === 'ship_drifter');
const drifterSlots = buildSlotList(drifterDef);
const utilitySlotIndexes = drifterSlots.filter((slot) => slot.type === 'utility').map((slot) => slot.index);
const tractor = moduleById('mod_tractor_beam_m');
const elasticWhip = moduleById('mod_elastic_whip_m');
const drifterFittings = new Array(drifterSlots.length).fill(null);
drifterFittings[utilitySlotIndexes[0]] = tractor.id;
assert.equal(findMasslineHeadConflict(drifterFittings, utilitySlotIndexes[1], elasticWhip), tractor,
  'a second Massline head in another utility slot is an exclusive-fit conflict');
assert.equal(findMasslineHeadConflict(drifterFittings, utilitySlotIndexes[0], elasticWhip), null,
  'replacing the head in its current slot remains valid');

guidance = describeOutfittingPurchase(elasticWhip, {
  credits: 100000,
  researchedNodes: ['tech_tractor_systems'],
}, drifterSlots, drifterFittings);
assert.equal(guidance.fitSlotIndex, -1, 'compatibility Outfitting must not promise a second head will fit');
assert.equal(guidance.state, 'inventory', 'a conflicting head remains an explicit inventory-only purchase');

const conflictBus = createBus();
const conflictState = {
  tick: 18,
  playerId: 1,
  entities: new Map(),
  player: {
    credits: 100000,
    activeShipIndex: 0,
    ownedShips: [{ defId: drifterDef.id, fittings: drifterFittings.slice() }],
    moduleInventory: [],
    researchedNodes: ['tech_tractor_systems'],
    efficiencyMods: {},
    cargo: { usedVolume: 0, capVolume: 40, items: {} },
  },
};
const conflictSystem = Object.create(ships);
conflictSystem.init({ state: conflictState, bus: conflictBus, helpers: {} });
assert.equal(conflictSystem.buyModule({ defId: elasticWhip.id, fitSlotIndex: utilitySlotIndexes[1] }), false,
  'a rejected second-head Buy & Fit must fail atomically');
assert.deepEqual(conflictState.player.ownedShips[0].fittings, drifterFittings,
  'failed Buy & Fit must preserve the loadout');
assert.equal(conflictState.player.moduleInventory.length, 0,
  'failed Buy & Fit must not deposit an unwanted inventory item');
assert.equal(conflictBus.events.some((entry) => entry.name === 'economy:chargeCredits'), false,
  'failed Buy & Fit must not charge credits');
assert.equal(conflictBus.events.some((entry) => entry.name === 'module:purchased'), false,
  'failed Buy & Fit must not publish a purchase receipt');

const capacityBus = createBus();
const capacityState = {
  tick: 19,
  playerId: 1,
  entities: new Map(),
  player: {
    credits: 10000,
    activeShipIndex: 0,
    ownedShips: [{ defId: waspDef.id, fittings: oneHeavyGun.slice() }],
    moduleInventory: [{ instanceId: 'capacity_gun', defId: 'wpn_autocannon_s' }],
    researchedNodes: ['tech_combat_basics'],
    efficiencyMods: {},
    cargo: { usedVolume: 0, capVolume: 15, items: {} },
  },
};
const capacitySystem = Object.create(ships);
capacitySystem.init({ state: capacityState, bus: capacityBus, helpers: {} });
assert.equal(capacitySystem.fitModule({ slotIndex: 1, instanceId: 'capacity_gun' }), false,
  'inventory fitting cannot exceed the weapon sub-pool');
assert.deepEqual(capacityState.player.ownedShips[0].fittings, oneHeavyGun,
  'a rejected capacity fit preserves the installed loadout');
assert.deepEqual(capacityState.player.moduleInventory,
  [{ instanceId: 'capacity_gun', defId: 'wpn_autocannon_s' }],
  'a rejected capacity fit preserves inventory');
assert.match(eventPayload(capacityBus.events, 'toast').text, /Weapon capacity exceeded \(9\/8 t\)/,
  'the runtime explains the exact over-cap budget');

capacityBus.events.length = 0;
assert.equal(capacitySystem.buyModule({ defId: 'wpn_autocannon_s', fitSlotIndex: 1 }), false,
  'Buy & Fit rejects the same over-cap loadout before mutation');
assert.equal(eventPayload(capacityBus.events, 'module:fitRefused').reason, 'weapon_capacity');
assert.equal(capacityState.player.credits, 10000, 'a rejected capacity Buy & Fit does not spend credits');
assert.equal(capacityState.player.moduleInventory.length, 1, 'a rejected capacity Buy & Fit does not add inventory');
assert.equal(capacityBus.events.some((entry) => entry.name === 'economy:chargeCredits'), false);
assert.equal(capacityBus.events.some((entry) => entry.name === 'module:purchased'), false);

// A smaller replacement fits the socket and the mass budget, but would strand four
// slots of real freight. The chooser, free mount and paid transaction must agree.
{
  const mule = SHIPS.find(hull => hull.id === 'ship_mule');
  const muleSlots = buildSlotList(mule);
  const fittings = fittingsFromDefaultModules(mule.id, ['mod_cargo_pod_m']);
  const index = fittings.indexOf('mod_cargo_pod_m');
  assert.equal(muleSlots[index].type, 'cargo');
  const part = moduleById('mod_smuggler_hold');
  const cargo = { slots: Array.from({ length: 44 }, () => ({ commodityId: 'cmdty_silicate', qty: 20 })) };
  const player = {
    credits: 100000, activeShipIndex: 0, cargo, researchedNodes: [], efficiencyMods: {},
    ownedShips: [0, 1].map(() => ({ defId: mule.id, fittings: fittings.slice() })),
    moduleInventory: [{ instanceId: 'spare', defId: part.id }],
  };
  const state = { tick: 20, playerId: 1, entities: new Map(), player };
  const bus = createBus();
  const system = Object.create(ships);
  system.init({ state, bus, helpers: {} });
  const compare = shipIndex => shipworksSlotComparison(state, mule, player.ownedShips[shipIndex].fittings, index, shipIndex);
  const offered = compare(0);
  const blocked = offered.compareFit(part).budgetBlocker;
  assert.equal(blocked?.reason, 'cargo_overflow');
  assert.deepEqual([blocked.needed, blocked.capacity], [44, 40]);
  assert.match(offered.compareFit(part).chips, /Free 4 slots to fit/);
  assert.deepEqual(offered.compareFit(part, true).budgetBlocker, blocked);
  assert.equal(offered.removalBlocker.reason, 'cargo_overflow');
  assert.equal(compare(1).compareFit(part).budgetBlocker, null, 'parked hull ignores the active hold');
  assert.equal(system.buyModule({ defId: part.id, fitSlotIndex: index }), false);
  assert.equal(eventPayload(bus.events, 'module:fitRefused').reason, blocked.reason);
  assert.equal(eventPayload(bus.events, 'toast').text, blocked.text);
  assert.equal(system.fitModule({ slotIndex: index, instanceId: 'spare' }), false);
  assert.equal(system.unfitModule({ slotIndex: index }), false);
  assert.deepEqual(player.ownedShips[0].fittings, fittings);
  assert.deepEqual(player.moduleInventory, [{ instanceId: 'spare', defId: part.id }]);
  assert.equal(ownsStationGear(player, part.id), false);
  assert.equal(eventPayload(bus.events, 'economy:chargeCredits'), undefined);
  assert.equal(eventPayload(bus.events, 'module:purchased'), undefined);
  assert.equal(system.buyModule({ defId: part.id }), true, 'buy for later even when completely full');
  assert.equal(eventPayload(bus.events, 'module:purchased').fitSlotIndex, null);
  assert.equal(ownsStationGear(player, part.id), true);
  assert.deepEqual(player.ownedShips[0].fittings, fittings);
  assert.equal(cargo.slots.length, 44);
  assert.equal(system.fitModule({ slotIndex: index, instanceId: collectionHandle(part.id) }), false);
  cargo.slots.length = 40;
  cargo.slots.push({ commodityId: 'cmdty_munitions', qty: 100 });
  assert.equal(compare(0).compareFit(part).budgetBlocker, null, 'ship stores and gear cost no freight slots');
  assert.match(compare(0).compareFit(part).chips, /Hold 44 → 40/);
  assert.equal(system.fitModule({ slotIndex: index, instanceId: collectionHandle(part.id) }), true);
  assert.equal(bus.events.filter(e => e.name === 'economy:chargeCredits').length, 1, 'later refit is free');
  assert.equal(player.ownedShips[0].fittings[index], part.id);
}

// ---------------------------------------------------------------------------------------------
// PQ-176.00 — mass is the law. The migration clause of the leaf's done-when: adding a drive rating
// to every hull may not invalidate a single fit that was legal before it, and may not silently move
// a ship that was already at or under its rating (that is what keeps every bare-hull bench, every
// unfitted NPC and every default-fit golden tape bit-identical).
for (const hull of SHIPS) {
  const design = designMassForHull(hull);
  assert.ok(Number.isFinite(hull.designMass) && hull.designMass > 0,
    hull.id + ' authors a positive designMass (the operational mass its drive is rated for)');
  assert.ok(design >= hull.mass,
    hull.id + ' cannot be rated below its own dry hull: an empty hull would fly worse than new');
  assert.ok(design <= hull.mass + hull.outfitSpace,
    hull.id + ' rating must be reachable and exceedable — a rating above hull + full outfit space '
    + 'would make module mass free forever');

  // The empty hull and the hull loaded exactly to its rating keep 100 % of the authored drive.
  assert.equal(massLoadFactor(hull, hull.mass), 1,
    hull.id + ' bare hull must keep its authored acceleration exactly (no golden may move for this law)');
  assert.equal(massLoadFactor(hull, design), 1,
    hull.id + ' at its design rating must keep its authored acceleration exactly');

  // One tonne over the rating already costs something, and the loss is monotone in mass and floored.
  const overOne = massLoadFactor(hull, design + 1);
  const overTen = massLoadFactor(hull, design * 10);
  assert.ok(overOne < 1, hull.id + ' must lose acceleration the moment it is heavier than its rating');
  assert.ok(overTen < overOne, hull.id + ' overload loss must be monotone in operational mass');
  assert.ok(overTen >= MASS_LOAD_LAW.floor,
    hull.id + ' can never be loaded into being unsteerable — the floor is the safety net');

  // Every hull can still be filled to its own outfit space and remain a legal, flyable fit.
  const maxLoad = massLoadFactor(hull, hull.mass + hull.outfitSpace);
  assert.ok(maxLoad > MASS_LOAD_LAW.floor,
    hull.id + ' fully outfitted with an empty hold must stay well above the acceleration floor');
}

// The shipped starter fit is exactly what the Hitch is rated for: a new game flies bit-identically.
const starterDerived = getDerivedStats('ship_kestrel', starterFittings, null);
assert.equal(starterDerived.massLoadFactor, 1,
  'the shipped starter fit must sit at or under the Hitch rating — a new game may not fly slower for this law');
assert.equal(
  starterDerived.propulsion.mainAccel,
  getDerivedStats('ship_kestrel', [], null).propulsion.mainAccel,
  'the shipped starter fit and the bare hull must publish the same main acceleration',
);

// A loaded hold reaches the propulsion profile — the one thing that was broken before this leaf.
const loadedStarter = getDerivedStats('ship_kestrel', starterFittings, {
  cargo: { usedMass: 400 },
});
assert.ok(loadedStarter.operationalMass > starterDerived.operationalMass,
  'cargo mass must reach the derived operational mass');
assert.ok(loadedStarter.propulsion.mainAccel < starterDerived.propulsion.mainAccel,
  'a loaded hold must cost main acceleration — mass enters through the propulsion profile, never a drag write');
assert.equal(loadedStarter.propulsion.combatSpeed, starterDerived.propulsion.combatSpeed,
  'mass costs acceleration, never the governed speed the pilot is allowed to reach');
assert.ok(!('drag' in loadedStarter.propulsion),
  'the mass law may never introduce a drag term into the propulsion profile');

console.log('Outfitting buy-and-fit checks OK');
