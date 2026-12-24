import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { cargo } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { lootShards } from '../src/systems/lootShards.js';
import { ships, makeShipEntitySpec, buildSlotList, stationShopOffer } from '../src/systems/ships.js';
import { save } from '../src/save/saveSystem.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { WARM_CARGO_CONTRACT as C } from '../src/data/economyContractTemplates.js';
import { campaignStore } from './helpers/campaignStore.mjs';

test('the recommended Ice Volatiles run accepts at Helios and completes once at Ceres', () => {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state, bus } = sim;
  const desk = sim.registry.get('missions');
  try {
    state.mode = 'flight';
    state.simTime = 100;
    state.world.currentSectorId = 'sector_helios_prime';
    state.onboarding = { active: false, finished: true };
    state.player.credits = 5000;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
    state.playerId = sim.spawn({
      type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100, radius: 12, data: {},
    }).id;
    state.ui.docked = true;
    state.ui.dockedStationId = C.stationId;
    bus.emit('dock:docked', { stationId: C.stationId });

    const rows = desk.ensureBoard(C.stationId).slots.filter((offer) => offer.source === C.source);
    assert.equal(rows.length, 1, 'the ordinary Helios board posts the Ice Volatiles run');
    assert.equal(rows[0].preloadedCargo, true);
    assert.equal(rows[0].riskTier, 0);
    assert.equal(desk.acceptMission(rows[0].id), true, 'the posted run accepts from Helios');
    const active = state.missions.active.find((mission) => mission.source === C.source);
    assert.ok(active, 'the run is active after acceptance');
    assert.equal(state.player.cargo.items[C.cmdtyId], C.qty, 'the volatile mass is really aboard');

    state.world.currentSectorId = C.destSectorId;
    state.ui.dockedStationId = C.destStationId;
    bus.emit('dock:docked', { stationId: C.destStationId });
    assert.equal(active.status, 'completed', 'docking at Ceres completes the run');
    assert.equal(state.player.credits, 5000 + C.paysCr, 'the posted price pays in full when handled gently');
    assert.equal(state.player.cargo.items[C.cmdtyId] || 0, 0, 'delivered mass leaves the hold');

    bus.emit('dock:docked', { stationId: C.destStationId });
    assert.equal(state.player.credits, 5000 + C.paysCr, 'redocking cannot complete or pay the job twice');
  } finally {
    sim.dispose();
  }
});

const HELIOS = 'station_helios';
const HOME = 'sector_helios_prime';
const IRON = 'cmdty_ore_iron';
const TWIN_MOUNT = 'mod_twin_mount_mk1';

function memoryStorage(values = new Map()) {
  return {
    values,
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

function bootFirstPilot(store, storage = memoryStorage()) {
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  const sim = createSimulation({
    seed: 4242, updateOrder: [],
    // Production init order: cargo subscribes to pickup:collected before missions reads the
    // finalized acceptance receipt (schedule.js ranks mining 1020, cargo 1040, missions 2230).
    systems: [mining, cargo, lootShards, economy, ships, missions, save],
  });
  const { state, bus } = sim;
  if (store) sim.registry.get('save').helpers.saveFileStore = store;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = HOME;
  state.onboarding = { active: false, finished: true };
  const shipsSys = sim.registry.get('ships');
  shipsSys.newGame();
  const owned = state.player.ownedShips[0];
  const hull = SHIPS.find((row) => row.id === owned.defId);
  const slots = buildSlotList(hull);
  const player = sim.spawn(makeShipEntitySpec(hull.id, {
    isPlayer: true, player: state.player, fittings: owned.fittings, pos: { x: 0, z: 0 },
  }));
  state.playerId = player.id;
  state.player.credits = NEW_GAME.credits;
  sim.registry.get('economy').populateSector({ sectorId: HOME });
  return {
    sim, state, bus, player, owned, hull, slots,
    owner: sim.registry.get('missions'),
    econ: sim.registry.get('economy'),
    cutter: sim.registry.get('mining'),
    saver: sim.registry.get('save'),
    close() {
      sim.dispose();
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
    },
  };
}

function cutIronIntoHold(h, minHeld = 0) {
  const { sim, state, player, cutter } = h;
  for (let rockNo = 0; rockNo < 12; rockNo++) {
    const goal = minHeld > 0
      ? (state.player.cargo.items[IRON] || 0) >= minHeld
      : !state.missions.active.some((m) => m.params?.starterJobId === 'starter_hitch');
    if (goal) return;
    const rock = sim.spawn({
      type: 'asteroid', pos: { x: 450 + rockNo * 20, z: 0 }, radius: 20, mass: 200,
      hull: 60, hullMax: 60, collides: true,
      data: { typeId: 'ast_metallic', oreHP: 60, oreHPMax: 60, yieldU: 30 },
    });
    player.pos.x = rock.pos.x;
    player.pos.z = rock.pos.z;
    for (let i = 0; i < 600 && rock.alive; i++) {
      cutter.applyMining(rock.id, 18, 1 / 60, player.id);
      cutter._updatePickups(1 / 60, state);
      state.simTime += 1 / 60;
      state.tick += 1;
      const done = minHeld > 0
        ? (state.player.cargo.items[IRON] || 0) >= minHeld
        : !state.missions.active.some((m) => m.params?.starterJobId === 'starter_hitch');
      if (done) break;
    }
    // Sweep any loose chips left around the worked face into the hold.
    for (let i = 0; i < 30; i++) {
      cutter._updatePickups(1 / 60, state);
      state.simTime += 1 / 60;
    }
  }
  if (minHeld > 0) assert.ok((state.player.cargo.items[IRON] || 0) >= minHeld, 'mined free iron reaches the hold');
}

test('Cut iron from a pilot past the rope job pays once, survives cold restart and a second dock, and keeps a bought fit', async (t) => {
  const disk = await campaignStore(t);
  const h = bootFirstPilot(disk.store);
  try {
    const { sim, state, bus, owner, econ, owned, hull, slots } = h;
    h.state.missions.starterJobStep = { starter_hitch: 1 };
    const ticket = owner.ensureBoard(HELIOS).slots.find((offer) => (
      offer.params?.starterJobId === 'starter_hitch' && offer.params.starterStep === 2
    ));
    assert.ok(ticket, 'Helios posts Cut iron for a fresh Hitch pilot');
    assert.equal(owner.acceptMission(ticket.id), true);
    const mission = state.missions.active.find((row) => row.params?.starterJobId === 'starter_hitch');
    assert.ok(mission && mission.status === 'active');
    assert.equal(mission.objectiveTarget, 2);
    assert.equal(state.nav.waypoint?.missionId, mission.id, 'the accepted ticket owns the nav arrow');
    assert.equal(state.nav.waypoint?.sectorId, HOME);

    const grants = [];
    bus.on('economy:grantCredits', (p) => grants.push(p));
    cutIronIntoHold(h);
    assert.equal(mission.status, 'completed', 'two iron in the hold settle Cut iron');
    assert.equal(grants.filter((p) => String(p.reason).startsWith('mission:')).length, 1, 'payout is granted once');
    assert.equal(state.player.credits, NEW_GAME.credits + 560, 'ticket pays its 560 cr rate once');
    assert.equal(state.missions.starterJobStep?.starter_hitch, 2);
    assert.equal(state.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length, 1);

    // Bring extra free iron home, dock, sell it, then spend the money on a fitting.
    cutIronIntoHold(h, 1);
    const dock = () => {
      state.ui.docked = true;
      state.ui.dockedStationId = HELIOS;
      state.player.flags = { ...(state.player.flags || {}), docked: true };
      bus.emit('dock:docked', { stationId: HELIOS, playerId: state.playerId });
    };
    dock();
    const creditsAtDock = state.player.credits;
    const ironAboard = state.player.cargo.items[IRON] || 0;
    assert.ok(ironAboard >= 1, 'spare iron is aboard for a market sale');
    bus.emit('economy:marketOpened', { stationId: HELIOS });
    const sale = econ.handleTrade(IRON, 'sell', 1, { intentId: 'first-job-sale' });
    assert.equal(sale.ok, true, JSON.stringify(sale));
    const creditsAfterSale = state.player.credits;
    assert.equal(creditsAfterSale, creditsAtDock + sale.total);
    const replay = econ.handleTrade(IRON, 'sell', 1, { intentId: 'first-job-sale' });
    assert.equal(replay.duplicate, true, 'the same sale intent cannot sell a second unit');
    assert.equal(state.player.credits, creditsAfterSale);

    const utilitySlot = slots.findIndex((slot) => slot.type === 'utility');
    const twin = MODULES.find((mod) => mod.id === TWIN_MOUNT);
    const quote = stationShopOffer(twin, HELIOS, state);
    assert.ok(quote && quote.price > 0, 'Helios quotes the twin-mount fitting');
    const creditsBeforeFit = state.player.credits;
    bus.emit('ui:buyModule', {
      defId: TWIN_MOUNT, shipIndex: 0, fitSlotIndex: utilitySlot,
      expectedPrice: quote.price, hullDefId: hull.id,
      expectedOccupantDefId: owned.fittings[utilitySlot] || null,
    });
    assert.equal(owned.fittings[utilitySlot], TWIN_MOUNT, 'the bought fitting is fitted');
    assert.equal(state.player.credits, creditsBeforeFit - quote.price, 'fitting charged once');

    const before = {
      step: state.missions.starterJobStep.starter_hitch,
      active: state.missions.active.filter((m) => m.params?.starterJobId === 'starter_hitch').length,
      receipts: state.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length,
      credits: state.player.credits,
      cargo: { ...state.player.cargo.items },
      fittings: [...owned.fittings],
      modules: state.player.moduleInventory.map((row) => row.defId),
    };

    // Second dock at the same berth: no second settlement, payout or cargo change.
    dock();
    assert.equal(state.player.credits, before.credits, 'a second dock pays nothing');
    assert.equal(state.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length, 1);
    assert.deepEqual({ ...state.player.cargo.items }, before.cargo);

    assert.ok(await h.saver.saveAsync('first-job'), 'the pilot saves at the berth');
    const campaignId = h.saver._campaignId;
    const restarted = bootFirstPilot(disk.store);
    try {
      // A fresh app boot adopts the existing campaign handle from the slot list before Continue.
      restarted.saver._campaignId = campaignId;
      const loadErrors = [];
      restarted.bus.on('save:error', (p) => loadErrors.push(p));
      assert.ok(await restarted.saver.load('first-job'),
        `a cold restart loads the saved pilot ${JSON.stringify(loadErrors)}`);
      const rs = restarted.state;
      assert.equal(rs.missions.starterJobStep?.starter_hitch, before.step, 'job progress survives the cold restart');
      assert.equal(rs.missions.active.filter((m) => m.params?.starterJobId === 'starter_hitch').length, before.active,
        'no settled ticket revives as active');
      assert.equal(rs.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length,
        before.receipts, 'the completion receipt survives exactly once');
      assert.equal(rs.player.credits, before.credits, 'balance survives the cold restart');
      assert.deepEqual({ ...rs.player.cargo.items }, before.cargo, 'cargo survives the cold restart');
      assert.deepEqual([...rs.player.ownedShips[0].fittings], before.fittings, 'the fitted item survives the cold restart');
      assert.deepEqual(rs.player.moduleInventory.map((row) => row.defId), before.modules);
      assert.equal(rs.world.currentSectorId, HOME);

      // Returning from the cold restart and docking at Helios again still pays nothing and
      // cannot duplicate the ticket or its receipt.
      const creditsRestored = rs.player.credits;
      const cargoRestored = { ...rs.player.cargo.items };
      rs.ui.docked = true;
      rs.ui.dockedStationId = HELIOS;
      rs.player.flags = { ...(rs.player.flags || {}), docked: true };
      restarted.bus.emit('dock:docked', { stationId: HELIOS, playerId: rs.playerId });
      assert.equal(rs.player.credits, creditsRestored, 'dock after cold return pays nothing again');
      assert.deepEqual({ ...rs.player.cargo.items }, cargoRestored, 'dock after cold return changes no cargo');
      assert.equal(rs.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length, 1);
      const next = restarted.owner.ensureBoard(HELIOS).slots.find((offer) => (
        offer.params?.starterJobId === 'starter_hitch' && offer.params.starterStep === 2
      ));
      assert.equal(next, undefined, 'the settled Cut iron ticket does not repost');
    } finally { restarted.close(); }
  } finally { h.close(); }
});

test('old profile recovery: an already-met Cut iron quota saved active settles once at the Helios dock', () => {
  const h = bootFirstPilot(null, memoryStorage());
  try {
    const { owner } = h;
    h.state.missions.starterJobStep = { starter_hitch: 1 };
    const ticket = owner.ensureBoard(HELIOS).slots.find((offer) => (
      offer.params?.starterJobId === 'starter_hitch' && offer.params.starterStep === 2
    ));
    assert.equal(owner.acceptMission(ticket.id), true);
    const legacy = owner.serialize();
    const activeRow = legacy.active.find((m) => m.params?.starterJobId === 'starter_hitch');
    activeRow.objectiveProgress = activeRow.objectiveTarget;
    delete legacy.starterJobStep;
    // The older order posted the iron first.
    activeRow.params.starterStep = 1;
    const packed = JSON.parse(JSON.stringify(legacy).replaceAll('starter-starter_hitch-2', 'starter-starter_hitch-1'));

    const recovered = bootFirstPilot(null, memoryStorage());
    try {
      const rs = recovered.state;
      recovered.owner.deserialize(packed);
      recovered.bus.emit('save:loaded', { slot: 'legacy-fixture' });
      const grants = [];
      recovered.bus.on('economy:grantCredits', (p) => grants.push(p));
      rs.ui.docked = true;
      rs.ui.dockedStationId = HELIOS;
      rs.player.flags = { ...(rs.player.flags || {}), docked: true };
      recovered.bus.emit('dock:docked', { stationId: HELIOS, playerId: rs.playerId });
      const mission = packed.active.find((m) => m.params?.starterJobId === 'starter_hitch');
      assert.equal(rs.missions.active.some((m) => m.id === mission.id), false, 'the old active ticket settles at dock');
      assert.equal(grants.filter((p) => String(p.reason).startsWith('mission:')).length, 1, 'it pays once');
      assert.equal(rs.player.credits, NEW_GAME.credits + 560);
      assert.equal(rs.missions.starterJobStep?.starter_hitch, 1);
      assert.equal(rs.missions.receipts.filter((r) => r.missionId === mission.id && r.outcome === 'completed').length, 1);
      recovered.bus.emit('dock:docked', { stationId: HELIOS, playerId: rs.playerId });
      assert.equal(rs.player.credits, NEW_GAME.credits + 560, 'a repeat dock cannot pay the recovered ticket again');
      const board = rs.missions.boards[HELIOS];
      assert.ok(board?.slots?.some((offer) => offer.params?.starterJobId === 'starter_hitch' && offer.params.starterStep === 2 && offer.type === 'tow_recovery'),
        'the dock already refreshed the board with the next starter posting');
    } finally { recovered.close(); }
  } finally { h.close(); }
});
