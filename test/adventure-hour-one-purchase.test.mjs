import assert from 'node:assert/strict';
import test from 'node:test';

import { compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { createSimulation } from '../src/core/sim.js';
import { MODULES } from '../src/data/modules.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { CONTRACT_47A_B0_TAG, CONTRACT_47A_SAMPLE_ID } from '../src/systems/missionShared.js';
import { addCargo, cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { buildSlotList, makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { describeOutfittingPurchase } from '../src/ui/station/outfittingGuidance.js';

const HELIOS = 'station_helios';
const COUPLER = 'mod_line_head_coupler';
const TWIN_MOUNT = 'mod_twin_mount_mk1';
const BANK_SHOT = 'mod_bank_shot';

function openShipworks(t) {
  const sim = createSimulation({ seed: 4242, systems: [missions, economy, cargo, ships], updateOrder: [] });
  t.after(() => sim.dispose());
  const { bus, state, registry } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = NEW_GAME.startingSectorId;
  state.player.credits = NEW_GAME.credits;
  registry.get('ships').newGame();
  const owned = state.player.ownedShips[0];
  const hull = SHIPS.find(({ id }) => id === owned.defId);
  const slots = buildSlotList(hull);
  const utilitySlot = slots.findIndex(({ type }) => type === 'utility');
  const ship = sim.spawn(makeShipEntitySpec(hull.id, {
    isPlayer: true, player: state.player, fittings: owned.fittings,
  }));
  state.playerId = ship.id;
  state.ui.docked = true;
  state.ui.dockedStationId = HELIOS;

  function settleFirstTicket() {
    state.missions.starterJobStep = { starter_hitch: 1 }; // the rope job is behind them
    const board = registry.get('missions').ensureBoard(HELIOS);
    const offer = board.slots.find(row => row.source === 'starterJob' && row.params.starterStep === 2);
    assert.ok(offer, 'Helios posts the Hitch iron ticket');
    bus.emit('ui:acceptMission', { missionId: offer.id });
    const ticket = state.missions.active.find(row => row.sourceOfferId === offer.id);
    assert.ok(ticket, 'the pilot accepts the live board offer');

    state.ui.docked = false;
    bus.emit('mining:yield', {
      minerId: ship.id, commodityId: ticket.params.cmdtyId, qty: ticket.objectiveTarget,
      pos: { x: 450, z: 0 },
    });
    assert.equal(ticket.status, 'completed');
    assert.equal(state.player.credits, NEW_GAME.credits + offer.reward_cr);
    state.ui.docked = true;
  }

  function quote(defId) {
    const def = MODULES.find(({ id }) => id === defId);
    return describeOutfittingPurchase(def, state.player, slots, owned.fittings, hull, { stationId: HELIOS, state });
  }

  function buyAndFit(defId, price) {
    bus.emit('ui:buyModule', {
      defId, shipIndex: 0, fitSlotIndex: utilitySlot, expectedPrice: price, hullDefId: hull.id,
      expectedOccupantDefId: owned.fittings[utilitySlot] || null,
    });
  }

  return { state, bus, missions: registry.get('missions'), ship, owned, utilitySlot, settleFirstTicket, quote, buyAndFit };
}

test('the Hitch iron ticket pays for both a Coupler and one extra shot at Helios', (t) => {
  const { state, ship, owned, utilitySlot, settleFirstTicket, quote, buyAndFit } = openShipworks(t);
  const coupler = quote(COUPLER);
  const twin = quote(TWIN_MOUNT);
  assert.ok(coupler.unlocked && coupler.price > 0 && coupler.price <= 5_000);
  assert.equal(twin.unlocked, true);
  assert.equal(twin.price, 1_200);

  settleFirstTicket();
  const paidBalance = state.player.credits;
  assert.ok(paidBalance >= coupler.price + twin.price);
  buyAndFit(TWIN_MOUNT, twin.price);
  assert.equal(owned.fittings[utilitySlot], TWIN_MOUNT);
  const twinAttack = compileFittedAttackSpec(state, ship, 'wpn_pulse_laser_s');
  assert.equal(twinAttack.ok, true, JSON.stringify(twinAttack.issues));
  assert.equal(twinAttack.spec.emitter.rootCount, 2);
  buyAndFit(COUPLER, coupler.price);
  assert.equal(owned.fittings[utilitySlot], COUPLER);
  assert.equal(ship.data.lineHeadId, 'head_coupler');
  assert.ok(state.player.moduleInventory.some(({ defId }) => defId === TWIN_MOUNT));
  assert.equal(state.player.credits, paidBalance - twin.price - coupler.price);
  assert.deepEqual(state.player.researchedNodes, []);
});

test('47-A opens Bank Shot on the same Helios turn-in, before any hull job', t => {
  const { state, bus, missions, ship, quote, buyAndFit } = openShipworks(t);
  missions._installContract47aColdStart();
  const ticket = state.missions.active.find(row => row.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(ticket);
  state.ui.docked = false;
  ticket.params.sampleRecovered = true;
  assert.equal(addCargo(state, CONTRACT_47A_SAMPLE_ID, 1), 1);
  assert.equal(quote(BANK_SHOT).unlocked, false, 'carrying the sample is too early');
  bus.emit('dock:docked', createDockIntent(state, { stationId: HELIOS }, ship));
  state.ui.docked = true;
  assert.equal(ticket.status, 'completed');
  assert.equal(state.story.flags.contract_47a_b0_delivered, true);
  assert.equal(state.missions.starterJobStep?.starter_hitch || 0, 0);
  const bank = quote(BANK_SHOT);
  assert.equal(bank.unlocked, true);
  assert.equal(bank.price, 1500);
  const balance = state.player.credits;
  buyAndFit(BANK_SHOT, bank.price);
  assert.equal(state.player.credits, balance - bank.price);
  assert.equal(compileFittedAttackSpec(state, ship, 'wpn_pulse_laser_s').spec.trajectory.bounces, 1);
});

test('Piercing Core needs both research steps, then a separately paid Utility fit', t => {
  const { state, bus, ship, owned, utilitySlot, quote, buyAndFit } = openShipworks(t);
  const rig = 'mod_piercing_core';
  const research = id => bus.emit('ui:unlockTech', { nodeId: id });
  state.player.credits = 20000;
  state.player.researchPoints = 6;
  research('tech_attack_topology');
  assert.deepEqual(state.player.researchedNodes, []);
  assert.equal(quote(rig).unlocked, false);
  research('tech_combat_basics');
  assert.equal(quote(rig).unlocked, false);
  research('tech_attack_topology');
  assert.equal(state.player.researchPoints, 0);
  assert.equal(state.player.credits, 20000 - 1200 - 3333);
  assert.equal(quote(rig).unlocked, true);
  assert.equal(quote(rig).price, 14000);
  assert.ok(!owned.fittings.includes(rig));
  buyAndFit(rig, 14000);
  assert.equal(state.player.credits, 20000 - 1200 - 3333 - 14000);
  assert.equal(owned.fittings[utilitySlot], rig);
  const attack = compileFittedAttackSpec(state, ship, 'wpn_pulse_laser_s');
  assert.equal(attack.ok, true, JSON.stringify(attack.issues));
  assert.equal(attack.spec.propagation.pierce, 1);
});

test('the legacy hull ticket also opens rank-one Bank Shot for 1,500 credits', (t) => {
  const { state, ship, owned, utilitySlot, settleFirstTicket, quote, buyAndFit } = openShipworks(t);
  assert.equal(quote(BANK_SHOT).unlocked, false);
  buyAndFit(BANK_SHOT, 1_500);
  assert.equal(state.player.credits, NEW_GAME.credits);
  assert.equal(owned.fittings[utilitySlot], 'mod_drill_amp');

  settleFirstTicket();
  const bank = quote(BANK_SHOT);
  assert.equal(bank.unlocked, true);
  assert.equal(bank.price, 1_500);
  const paidBalance = state.player.credits;
  buyAndFit(BANK_SHOT, bank.price);
  assert.equal(owned.fittings[utilitySlot], BANK_SHOT);
  const bankAttack = compileFittedAttackSpec(state, ship, 'wpn_pulse_laser_s');
  assert.equal(bankAttack.ok, true, JSON.stringify(bankAttack.issues));
  assert.equal(bankAttack.spec.trajectory.bounces, 1);
  assert.equal(state.player.credits, paidBalance - bank.price);
  assert.deepEqual(state.player.researchedNodes, []);
});
