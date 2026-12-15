import { SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { economy } from '../src/systems/economy.js';
import { drill, CHARGE_COST_CR } from '../src/systems/drill.js';
import {
  decodeSaveEnvelopeText,
} from '../src/save/saveWorker.js';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

const HARD_SLICE_MS = 12;

function playerEntity() {
  return {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    factionId: 'faction_free',
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    mass: 18,
    hull: 100,
    hullMax: 100,
    shield: 40,
    shieldMax: 40,
    cap: 30,
    capMax: 30,
    flags: { isPlayer: true },
    data: {
      defId: 'ship_kestrel',
      fittings: ['weapon_pulse_laser', null],
      weapons: [{ id: 'weapon_pulse_laser' }],
    },
  };
}

function makeState() {
  const state = createGameState(47);
  const entity = playerEntity();
  state.mode = 'flight';
  state.jump.state = 'IDLE';
  state.tick = 72_000;
  state.simTime = 1200;
  state.meta.playtimeS = 1200;
  state.playerId = entity.id;
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  state.player.ownedShips = [{
    defId: 'ship_kestrel',
    fittings: ['weapon_pulse_laser', null],
    appearance: { paintId: 'factory_ochre', wear: 0.2 },
    livingHull: { kills: 4, lastWashAt: 800, marks: ['ceres'] },
  }];
  state.player.activeShipIndex = 0;
  return state;
}

function costlyModule(index) {
  const defId = index % 2 ? 'weapon_pulse_laser' : 'module_shield_booster_s';
  const entry = { instanceId: `module-${index}` };
  Object.defineProperty(entry, 'defId', {
    enumerable: true,
    get() {
      const until = performance.now() + 0.006;
      while (performance.now() < until) { /* deterministic clone cost */ }
      return defId;
    },
  });
  return entry;
}

async function installHarness(t, count) {
  const h = await campaignFlight(t);
  h.state.player.ownedShips = makeState().player.ownedShips;
  h.state.player.moduleInventory = Array.from({ length: count }, (_, index) => costlyModule(index));
  const tasks = [];
  h.save._scheduleAutosaveWork = fn => tasks.push(fn);
  return { ...h, step: () => tasks.shift()(), async drain() {
    while (tasks.length) await tasks.shift()();
  } };
}

test('one atomic player read reports the full cost of a slow inventory without losing possessions', async t => {
  // These synthetic getters alone take at least 30ms. The atomic snapshot must
  // report the 12ms miss honestly, even when the writer runs in another task.
  const { save, events, drain } = await installHarness(t, 5000);
  assert.ok(save.requestAutosave('player_budget_regression', { force: true }));
  await drain();
  const completed = events.filter(entry => entry.name === 'save:completed');
  assert.equal(completed.length, 1);
  const receipt = completed[0].payload;
  const reads = receipt.serializerTimings.filter(row => row.key === 'player');
  assert.equal(reads.length, 1);
  assert.ok(reads[0].ms > HARD_SLICE_MS);
  assert.equal(receipt.observedHardLimitMet, false);
  assert.ok(receipt.maxBlockingSliceMs >= reads[0].ms);
  const stored = JSON.parse(await save.exportSlotAsync('auto'));
  assert.equal(stored.data.player.moduleInventory.length, 5000);
  assert.equal(stored.data.player.ownedShips.length, 1);
});

test('a module pickup after acceptance belongs only to the next save', async t => {
  const { save, events, bus, step, drain, state } = await installHarness(t, 1000);
  assert.ok(save.requestAutosave('player_mutation_regression', { force: true }));
  await step();
  const first = save._activeAutosaveJob.capture.data.player.moduleInventory;
  const pickup = { pickupId: 42, collectorId: state.playerId, kind: 'module', amount: 1,
    commodityId: 'module_targeting_computer', pos: { x: 50, z: 10 } };
  bus.emit('pickup:collected', pickup);
  assert.equal(pickup.acceptedAmount, 1);
  const granted = state.player.moduleInventory.at(-1);
  const current = save._serializePlayer().moduleInventory;
  assert.equal(current[0], first[0], 'an unchanged loose component keeps its immutable version');
  assert.ok(Object.isFrozen(first[0]));
  assert.equal(first.length, 1000);
  await drain();
  assert.equal(events.filter(entry => entry.name === 'save:completed').length, 1);
  const stored = JSON.parse(await save.exportSlotAsync('auto'));
  assert.equal(stored.data.player.moduleInventory.length, 1000);
  assert.equal(await save.saveAsync('quick'), true);
  const next = JSON.parse(await save.exportSlotAsync('quick'));
  assert.deepEqual(next.data.player.moduleInventory.at(-1), granted);
  assert.equal(save._capturePins.size, 0);
});

test('a paid drill blast, cargo pickup and station buy after capture first appear in the next slot', async t => {
  const { sim, state, save, bus, cargo } = await campaignFlight(t, [economy, drill]);
  const market = sim.registry.get('economy');
  const rig = sim.registry.get('drill');
  const station = 'station_helios', good = 'cmdty_ore_iron';
  const book = market.ensureMarket(station);
  market.ensureMarket('station_ceres');
  const bought = market.execute(station, good, 'buy', 2, { intentId: 'first-lot' });
  assert.ok(bought.ok, bought.reason);
  const credits = state.player.credits - CHARGE_COST_CR;
  const rock = sim.spawn({ type: 'asteroid', radius: 8, mass: 200, pos: { x: 90, z: 10 },
    data: { yieldU: 20, chargeStock: 0 } });
  const blasts = [];
  bus.on('drill:chargeBlast', event => blasts.push(event));
  state.ui.screenStack.push('drill');
  assert.ok(rig.begin(rock.id, { requestId: 7, asteroidGeneration: rock.occupantGeneration }));
  assert.ok(rig.armCharge());
  assert.ok(rig.plantCharge());
  const charge = structuredClone(state.drill.charge);
  const prices = () => [book[good].lastMid, book[good].lastBuy, book[good].lastSell, book[good].stock];
  const oldPrices = prices();
  const tick = state.tick;
  const tasks = [];
  save._scheduleAutosaveWork = fn => tasks.push(fn);
  save.beginSaveStep();
  assert.ok(save.requestAutosave('interval', { force: true }));
  save.finishSaveStep();
  const pinned = save._activeAutosaveJob.capture.data;
  const rows = pinned.economy.markets[station];
  const listing = data => data.economy.markets[station].find(row => row[0] === good);
  assert.equal(save._capturePins.size, 1);
  assert.ok(Object.isFrozen(rows) && Object.isFrozen(listing(pinned)[4]));
  assert.ok(Object.isFrozen(pinned.cargo.slots));
  assert.equal(market.serialize().markets[station], rows);

  state.tick++;
  rig.end({ requestId: 7 });
  assert.equal(blasts.length, 1);
  assert.equal(cargo.addCargo('cmdty_ice_water', 1), 1);
  const trade = market.execute(station, good, 'buy', 10, { intentId: 'second-lot' });
  assert.ok(trade.ok, trade.reason);
  const latest = market.serialize();
  assert.notEqual(latest.markets[station], rows);
  assert.equal(latest.markets.station_ceres, pinned.economy.markets.station_ceres);
  assert.notDeepEqual(prices().slice(0, 3), oldPrices.slice(0, 3));
  const count = state.player.cargo.items[good];
  assert.ok(count > 2);
  await tasks.shift()();
  assert.equal(save._capturePins.size, 0);
  const old = JSON.parse(await save.exportSlotAsync('auto')).data;
  assert.equal(old.entities.tick, tick);
  assert.deepEqual(listing(old).slice(6), oldPrices);
  assert.equal(old.player.credits, credits);
  assert.equal(old.cargo.items[good], 2);
  assert.equal(old.cargo.items.cmdty_ice_water, undefined);
  assert.equal(old.drill.charge.paid, true);
  assert.equal(old.drill.charge.fuse, charge.fuse);
  assert.deepEqual(old.drill.charge.pattern, charge.pattern);
  assert.ok(old.economy.committedIntents['first-lot']);
  assert.equal(old.economy.committedIntents['second-lot'], undefined);

  assert.equal(await save.saveAsync('quick'), true);
  const next = JSON.parse(await save.exportSlotAsync('quick')).data;
  assert.equal(next.entities.tick, tick + 1);
  assert.deepEqual(listing(next).slice(6), prices());
  assert.deepEqual(next.cargo.items, state.player.cargo.items);
  assert.equal(next.cargo.items[good], count);
  assert.ok(next.cargo.items.cmdty_ice_water >= 1);
  assert.equal(next.player.credits, credits - trade.total);
  assert.equal(next.drill, null);
  assert.ok(next.economy.committedIntents['second-lot']);
  assert.equal(save._capturePins.size, 0);
});

test('production bundled worker source reconstructs chunked player arrays in the v14 shape', async () => {
  let listener = null;
  let response = null;
  const workerSelf = {
    addEventListener(name, callback) { if (name === 'message') listener = callback; },
    postMessage(value) { response = value; },
  };
  Function('self', 'performance', SAVE_WORKER_SOURCE)(workerSelf, globalThis.performance);
  const send = (data) => listener({ data });
  send({ id: 81, type: 'encode_begin', payload: { descriptor: { fmt: 'spaceface-save', version: 14 } } });
  send({
    id: 81,
    type: 'encode_player_begin',
    payload: { base: { credits: 44 }, ownedShipsLength: 2, moduleInventoryLength: 3 },
  });
  send({
    id: 81,
    type: 'encode_player_part',
    payload: { collection: 'ownedShips', start: 0, items: [{ defId: 'ship_kestrel' }, { defId: 'ship_bastion' }] },
  });
  send({
    id: 81,
    type: 'encode_player_part',
    payload: { collection: 'moduleInventory', start: 0, items: [
      { instanceId: 'm1', defId: 'module_a' },
      { instanceId: 'm2', defId: 'module_b' },
      { instanceId: 'm3', defId: 'module_c' },
    ] },
  });
  await send({ id: 81, type: 'encode_finish' });
  assert.equal(response.type, 'encoded');
  const decoded = await decodeSaveEnvelopeText(response.json);
  assert.equal(decoded.ok, true);
  const player = JSON.parse(decoded.text).data.player;
  assert.deepEqual(player, {
    credits: 44,
    ownedShips: [{ defId: 'ship_kestrel' }, { defId: 'ship_bastion' }],
    moduleInventory: [
      { instanceId: 'm1', defId: 'module_a' },
      { instanceId: 'm2', defId: 'module_b' },
      { instanceId: 'm3', defId: 'module_c' },
    ],
  });
});

test('rich player data round-trips through the v14 player serializer without shape drift', () => {
  const state = makeState();
  state.player.ownedShips.push({
    defId: 'ship_bastion',
    fittings: ['weapon_heavy_beam', 'module_targeting_computer', null],
    appearance: { paintId: 'ash_black', decals: ['47-A', 'CERES'] },
    livingHull: { kills: 19, lastWashAt: 111, graffiti: ['NO KINGS'] },
  });
  state.player.moduleInventory = Array.from({ length: 32 }, (_, index) => ({
    instanceId: `roundtrip-${index}`,
    defId: index % 2 ? 'weapon_pulse_laser' : 'module_shield_booster_s',
  }));
  state.player.researchedNodes = ['tech_basic_weapons', 'tech_shields'];
  state.player.loadoutPresets = [{
    id: 'preset-rich',
    hullDefId: 'ship_bastion',
    fittings: ['weapon_heavy_beam', 'module_targeting_computer', null],
  }];
  const original = { state: save.state };
  save.state = state;
  try {
    const serialized = save._serializePlayer();
    state.player.ownedShips = [];
    state.player.moduleInventory = [];
    state.player.researchedNodes = [];
    state.player.loadoutPresets = [];
    save._restorePlayer(structuredClone(serialized));
    assert.deepEqual(save._serializePlayer(), serialized);
    assert.ok(Array.isArray(serialized.ownedShips));
    assert.ok(Array.isArray(serialized.moduleInventory));
  } finally {
    save.state = original.state;
  }
});

test('quota rejection preserves the last good slot and emits an observable warning payload', async t => {
  const { save, events, request } = await campaignFlight(t);
  assert.ok(await save.saveAsync('quick'));
  const previous = await save.exportBrokenSlot('quick');
  events.length = 0;
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('synthetic quota');
    return request(op);
  });
  assert.equal(await save.saveAsync('quick', { reason: 'quota_regression' }), false);
  assert.equal(save._capturePins.size, 0);
  assert.deepEqual(await save.exportBrokenSlot('quick'), previous);
  assert.ok(events.some(e => e.name === 'save:error' && e.payload.reason === 'quota'));
  assert.ok(!events.some(e => e.name === 'save:completed'));
});
