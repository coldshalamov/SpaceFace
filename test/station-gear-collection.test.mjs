import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { defById } from '../src/data/fittings.js';
import { ships, buildSlotList, makeShipEntitySpec, dryRunLoadoutPresetApply } from '../src/systems/ships.js';
import { crafting } from '../src/systems/crafting.js';
import { economy } from '../src/systems/economy.js';
import { addCargo, cargo } from '../src/systems/cargo.js';
import { save } from '../src/save/saveSystem.js';
import { migrateV40ToV41 } from '../src/save/migrations/v40ToV41.js';
import { collectionHandle, ownsStationGear } from '../src/systems/stationGear.js';
import { valuationBreakdown } from '../src/shipjack/market.js';
import { quoteModuleSale } from '../src/shipjack/componentProvenance.js';
import { shipworksLocker } from '../src/ui/station/shipworksLocker.js';
import { describeOutfittingPurchase } from '../src/ui/station/outfittingGuidance.js';

function emptyShip(defId) {
  return { defId, fittings: Array(buildSlotList(SHIP_BY_ID.get(defId)).length).fill(null), fittedInstances: {} };
}

function berth(t) {
  const sim = createSimulation({ seed: 41, systems: [ships, cargo, economy, crafting, save], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const owner = sim.registry.get('ships');
  owner.newGame();
  state.world.currentSectorId = 'sector_helios_prime';
  state.mode = 'station';
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  state.player.credits = 50000;
  const active = state.player.ownedShips[0];
  state.playerId = sim.spawn(makeShipEntitySpec(active.defId, {
    player: state.player, isPlayer: true, fittings: active.fittings,
  })).id;
  const refusals = [];
  bus.on('module:fitRefused', e => refusals.push(e.reason));
  return { state, bus, owner, sim, active, refusals };
}

test('one purchase follows its pilot through a full trade hold, another station, another hull and Continue', t => {
  const { state, bus, owner, sim, active, refusals } = berth(t);
  const p = state.player;
  const bought = 'mod_cargo_scanner_s';
  const slot = active.fittings.indexOf('mod_drill_amp');
  assert.ok(slot >= 0 && ownsStationGear(p, 'mod_drill_amp'));
  p.ownedShips.push(emptyShip('ship_wasp'));
  const parked = p.ownedShips[1];
  const parkedSlot = buildSlotList(SHIP_BY_ID.get(parked.defId)).findIndex(s => s.type === 'utility');
  // A packed hold must not decide which gear can be bought or refitted.
  assert.ok(addCargo(state, 'cmdty_food', 100000) > 0);
  assert.equal(addCargo(state, 'cmdty_food', 1), 0);
  const freight = structuredClone(p.cargo.slots);
  const order = { shipIndex: 0, defId: bought, fitSlotIndex: slot };
  bus.emit('ui:buyModule', order);
  const balance = p.credits;
  assert.ok(balance < 50000);
  assert.equal(active.fittings[slot], bought);
  assert.deepEqual(p.cargo.slots, freight);
  assert.equal(shipworksLocker(p).filter(row => row.defId === bought).length, 1);
  assert.equal(owner.setShopGoal({ kind: 'module', id: bought }), false);
  const first = active.fittedInstances[slot].instanceId;
  bus.emit('ui:buyModule', order);
  assert.equal(refusals.at(-1), 'already_owned');
  assert.equal(balance, p.credits);
  assert.equal(active.fittedInstances[slot].instanceId, first);
  state.ui.dockedStationId = 'station_forge';
  p.credits = 0;
  bus.emit('ui:fitModule', { shipIndex: 1, slotIndex: parkedSlot, instanceId: collectionHandle(bought) });
  assert.equal(parked.fittings[parkedSlot], bought);
  assert.equal(parked.fittedInstances[parkedSlot].stationCopy, true);
  assert.notEqual(parked.fittedInstances[parkedSlot].instanceId, first);
  assert.equal(active.fittings[slot], bought);
  assert.equal(p.credits, 0);
  const query = describeOutfittingPurchase(defById(bought), p);
  assert.equal(query.state, 'owned');
  assert.equal(query.price, 0);
  assert.ok(query.disabled, 'the purchase verb cannot sell this pilot a second copy');
  bus.emit('ui:fitModule', { shipIndex: 0, slotIndex: slot, instanceId: collectionHandle('mod_drill_amp') });
  assert.equal(active.fittings[slot], 'mod_drill_amp');
  assert.equal(quoteModuleSale(state, { instanceId: first }).ok, false);
  assert.equal(p.moduleInventory.filter(m => m.defId === bought).length, 1);
  const saver = sim.registry.get('save');
  const envelope = JSON.parse(JSON.stringify(saver.serialize('collection')));
  assert.ok(saver.loadEnvelope(envelope, 'collection'));
  assert.ok(ownsStationGear(state.player, bought));
  assert.equal(state.player.ownedShips[1].fittedInstances[parkedSlot].stationCopy, true);
  assert.ok(owner.unfitModule({ shipIndex: 1, slotIndex: parkedSlot }));
  assert.ok(owner.fitModule({ shipIndex: 0, slotIndex: slot, instanceId: collectionHandle(bought) }));
  assert.equal(state.player.ownedShips[0].fittedInstances[slot].instanceId, first);
  assert.equal(state.player.moduleInventory.filter(m => m.defId === bought).length, 0);
  assert.equal(state.player.credits, 0);
});

test('a two-gun preset can reuse starter gear without minting sale stock or consuming a recovered twin', t => {
  const { state, owner } = berth(t);
  const p = state.player;
  const gun = 'wpn_pulse_laser_s';
  const parked = emptyShip('ship_wasp');
  p.ownedShips.push(parked);
  const recovered = { defId: gun, instanceId: 'traced', condition: 0.6, provenance: { source: 'salvage' } };
  p.moduleInventory.push(recovered);
  const target = parked.fittings.slice();
  target[0] = target[1] = gun;
  const dry = dryRunLoadoutPresetApply({ shipDefId: parked.defId, currentFittings: parked.fittings,
    targetFittings: target, moduleInventory: p.moduleInventory, player: p });
  assert.equal(dry.ok, true, dry.text);
  p.loadoutPresets = [{ id: 'pair', hullDefId: parked.defId, fittings: target }];
  const apply = () => owner.applyLoadoutPreset({ shipIndex: 1, presetId: 'pair' });
  for (let i = 0; i < 3; i++) {
    assert.ok(apply());
    assert.deepEqual(parked.fittings, target);
    assert.equal(parked.fittedInstances[0].stationCopy, true);
    assert.notEqual(parked.fittedInstances[0].instanceId, parked.fittedInstances[1].instanceId);
    assert.equal(valuationBreakdown({ title: 'clean' }, parked).componentValue, 0);
    assert.equal(owner.takeFittedModuleInstance(1, 0), null);
    assert.ok(owner.unfitModule({ shipIndex: 1, slotIndex: 0 }));
    assert.ok(owner.unfitModule({ shipIndex: 1, slotIndex: 1 }));
    assert.deepEqual(p.moduleInventory, [recovered]);
  }
  assert.equal(quoteModuleSale(state, recovered).ok, true);
});

test('only the original physical part can supply a recipe and its collection entry survives consumption', t => {
  const { state, owner, active, sim } = berth(t);
  const defId = 'mod_shield_booster_s';
  const slotIndex = active.fittings.indexOf(defId);
  const fab = sim.registry.get('crafting');
  assert.equal(fab.countOwnedModule(state.player, defId), 1);
  assert.ok(fab.consumeOneModule(state.player, defId));
  assert.ok(owner.fitModule({ shipIndex: 0, slotIndex, instanceId: collectionHandle(defId) }));
  assert.equal(fab.countOwnedModule(state.player, defId), 0);
  assert.equal(fab.consumeOneModule(state.player, defId), null);
  assert.equal(fab.consumeOneModule(state.player, defId, { instanceId: active.fittedInstances[slotIndex].instanceId }), null);
  assert.equal(active.fittings[slotIndex], defId);
});

test('forged handles, mismatched slots, stale choices, and in-flight attempts cannot grant or replace gear', t => {
  const { state, bus, owner, active, refusals } = berth(t);
  const before = structuredClone(state.player.ownedShips);
  const slotIndex = active.fittings.indexOf('mod_drill_amp');
  const use = (id, fields = {}) => bus.emit('ui:fitModule', {
    shipIndex: 0, slotIndex, instanceId: collectionHandle(id), operationId: 'fit-fail', ...fields,
  });
  use('mod_cargo_scanner_s');
  use('wpn_pulse_laser_s');
  use('mod_drill_amp', { expectedOccupantDefId: null });
  use('mod_drill_amp', { hullDefId: 'ship_mule' });
  state.ui.docked = false;
  use('mod_drill_amp');
  assert.deepEqual(refusals, ['missing_module', 'incompatible_slot', 'hardpoint_changed', 'different_hull', 'station_unavailable']);
  assert.deepEqual(state.player.ownedShips, before);
  assert.equal(owner.buyModule({ defId: 'mod_cargo_scanner_s', shipIndex: 0, fitSlotIndex: 0 }), false);
  assert.equal(ownsStationGear(state.player, 'mod_cargo_scanner_s'), false);
  assert.equal(state.player.credits, 50000);
  owner.newGame({ unfittedHullId: 'ship_wasp' });
  assert.deepEqual(state.player.gearCollection, [], 'a bare Swarm start never inherits Adventure licenses');
});

test('v40 equipment migrates once without unlocking prizes, bound relics or captured hulls', () => {
  const stowed = { defId: 'mod_cargo_scanner_s', instanceId: 'old-spare', condition: 0.75 };
  const combat = { defId: 'wpn_snarl_s', instanceId: 'old-stolen', provenance: { sourceVesselId: 'prize:1' } };
  const quest = { defId: 'mod_ram_plate_scarred', instanceId: 'bound' };
  const data = { player: { moduleInventory: [stowed, combat, quest], ownedShips: [
    { defId: 'ship_wasp', fittings: ['wpn_autocannon_s', 'wpn_autocannon_s'] },
    { vesselId: 'prize:2', defId: 'ship_mule', fittings: ['wpn_concussion_cannon_s'] },
  ] } };
  migrateV40ToV41(data);
  const once = structuredClone(data);
  migrateV40ToV41(data);
  assert.deepEqual(data, once);
  assert.deepEqual(data.player.gearCollection, [stowed.defId, 'wpn_autocannon_s']);
  assert.equal(stowed.stationGear, true);
  assert.equal(stowed.instanceId, 'old-spare');
  assert.equal(stowed.condition, 0.75);
  assert.equal(combat.stationGear, undefined);
  assert.equal(quest.stationGear, undefined);
  assert.deepEqual(shipworksLocker(data.player).map(row => row.instanceId),
    [collectionHandle(stowed.defId), collectionHandle('wpn_autocannon_s'), 'old-stolen', 'bound']);
});

test('v40 retains paid fittings on a registered personal hull without licensing a clean-title prize', () => {
  const paid = { defId: 'wpn_autocannon_s', instanceId: 'mi_400_1', condition: 0.8 };
  const recovered = { defId: 'wpn_snarl_s', instanceId: 'prize-gun', provenance: { sourceVesselId: 'vessel:2' } };
  const pilot = { vesselId: 'vessel:1', defId: 'ship_wasp', originalOwner: 'player', recognizedOwner: 'player' };
  const prize = { ...pilot, vesselId: 'vessel:2', originalOwner: 'unregistered', title: 'clean' };
  const data = { player: {
    shipjack: { version: 1, vesselsById: {
      'vessel:1': pilot, 'vessel:2': prize, 'vessel:3': { ...pilot, vesselId: 'vessel:3' }, 'vessel:4': pilot,
    } },
    ownedShips: [
      { defId: 'ship_wasp', vesselId: 'vessel:1', fittings: [paid.defId, recovered.defId],
        fittedInstances: { 0: paid, 1: recovered } },
      { defId: 'ship_wasp', vesselId: 'vessel:2', fittings: ['wpn_pulse_laser_s'] },
      { defId: 'ship_mule', vesselId: 'vessel:3', fittings: ['wpn_concussion_cannon_s'] },
      { defId: 'ship_wasp', vesselId: 'vessel:4', fittings: ['wpn_pulse_laser_s'] },
      { defId: 'ship_wasp', vesselId: 'vessel:missing', fittings: ['wpn_pulse_laser_s'] },
    ],
  } };
  const expected = structuredClone(data);
  expected.player.gearCollection = [paid.defId];
  expected.player.ownedShips[0].fittedInstances[0].stationGear = true;
  migrateV40ToV41(data);
  assert.deepEqual(data, expected);
  migrateV40ToV41(data);
  assert.deepEqual(data, expected);
});
