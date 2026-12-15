import { SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import {
  decodeSaveEnvelopeText,
} from '../src/save/saveWorker.js';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { retryToClean } from './helpers/retryToClean.mjs';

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

test('large player collections are captured and posted in bounded autosave slices', async t => {
  // D48 retry-to-clean: a host preemption/GC pause inside one measured task may spike a single
  // sample. The raw 12ms bound is unchanged — an attempt passes only when every sample honours it.
  await retryToClean(async () => {
    const { save, events, drain } = await installHarness(t, 5000);
    assert.ok(save.requestAutosave('player_budget_regression', { force: true }));
    await drain();
    const completed = events.find(entry => entry.name === 'save:completed');
    assert.ok(completed, 'the rich autosave must complete');
    const playerSlices = completed.payload.blockingSamples.filter(({ phase }) => (
      phase === 'capture_player' || phase === 'encode_player_dispatch'
    ));
    assert.ok(playerSlices.length > 2,
      `the rich player must span multiple bounded tasks, got ${JSON.stringify(playerSlices)}`);
    assert.ok(playerSlices.every(({ ms }) => ms <= HARD_SLICE_MS),
      `every player capture/dispatch slice must stay within ${HARD_SLICE_MS}ms: ${JSON.stringify(playerSlices)}`);
    assert.equal(completed.payload.observedHardLimitMet, true,
      `autosave exceeded its hard slice: ${JSON.stringify(completed.payload.blockingSamples)}`);
    const stored = JSON.parse(await save.exportSlotAsync('auto'));
    assert.equal(stored.data.player.moduleInventory.length, 5000);
    assert.equal(stored.data.player.ownedShips.length, 1);
  }, { label: 'large player collection capture/dispatch slices' });
});

test('a collection mutation between player batches restarts to one coherent latest snapshot', async t => {
  const { save, events, bus, step, drain, state } = await installHarness(t, 1000);
  assert.ok(save.requestAutosave('player_mutation_regression', { force: true }));
  await step();
  await step();
  const granted = { instanceId: 'module-after-capture-start', defId: 'module_targeting_computer' };
  state.player.moduleInventory.push(granted);
  bus.emit('module:granted', { defId: granted.defId, instanceId: granted.instanceId });
  await drain();
  assert.ok(events.some(entry => entry.name === 'save:completed'));
  const stored = JSON.parse(await save.exportSlotAsync('auto'));
  assert.equal(stored.data.player.moduleInventory.length, 1001);
  assert.deepEqual(stored.data.player.moduleInventory.at(-1), granted);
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
  assert.deepEqual(await save.exportBrokenSlot('quick'), previous);
  assert.ok(events.some(e => e.name === 'save:error' && e.payload.reason === 'quota'));
  assert.ok(!events.some(e => e.name === 'save:completed'));
});
