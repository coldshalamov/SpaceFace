import assert from 'node:assert/strict';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSaveClient } from '../src/save/saveClient.js';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import {
  freshCounterweightCircuitState,
  installCounterweightCircuitSaveAdapter,
} from '../src/features/counterweightCircuit/persistence.js';
import { save } from '../src/save/saveSystem.js';
import { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';

import { campaignStore } from './helpers/campaignStore.mjs';

async function fixture(t) {
  const disk = await campaignStore(t);
  const requests = [];
  const { host } = saveWriterHarness(t, { transport: disk.request });
  const { port } = host.connect({ kind: 'campaigns' });
  const post = port.postMessage.bind(port);
  port.postMessage = (message, transfer) => {
    requests.push(structuredClone(message));
    post(message, transfer);
  };
  const saveClient = createSaveClient(port);
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 7200;
  state.simTime = 120;
  state.meta.playtimeS = 120;
  state.settings.gameplay.autosaveIntervalS = 120;
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.counterweightCircuit = freshCounterweightCircuitState();
  state.world.counterweightCircuit.discovered = true;
  state.world.counterweightCircuit.attemptCounter = 3;
  state.player.credits = 4180;
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  state.player.activeShipIndex = 0;
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 12, z: 45 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const ward = { version: 1, lampSerial: 'venn-family-lamp:01', history: { installations: 1 } };
  const reward = { version: 1, status: 'settled', credited: 180 };
  const owners = {
    world: { serialize: () => ({ currentSectorId: state.world.currentSectorId, sectors: {} }) },
    npcJobsRuntime: { serialize: () => ({ lanternWard: structuredClone(ward) }) },
    missions: { serialize: () => ({ lanternWardReward: structuredClone(reward) }) },
  };
  const bus = createBus();
  const system = { ...save };
  system._scheduleAutosaveWork = (callback) => setImmediate(callback);
  system.init({ state, bus, helpers: { saveClient }, registry: { get: (name) => owners[name] ?? null } });
  t.after(async () => {
    system._beginRunEpoch('test_cleanup');
    saveClient.close();
  });
  return { system, state, bus, disk, requests, ward, reward };
}

function terminalReceipt(bus) {
  return new Promise((resolve) => {
    const offComplete = bus.on('save:completed', (payload) => {
      offComplete(); offError(); resolve({ event: 'save:completed', payload });
    });
    const offError = bus.on('save:error', (payload) => {
      offComplete(); offError(); resolve({ event: 'save:error', payload });
    });
  });
}

test('interval autosave with the installed production adapter retains a playable ship and ward memory through the page save worker', { timeout: 10000 }, async (t) => {
  const h = await fixture(t);
  // No system serializer: exercises the adapter's owner-bound state fallback exactly as the
  // capture loop calls readers (without binding `this` at the call site).
  const release = installCounterweightCircuitSaveAdapter(h.system);
  t.after(release);
  const done = terminalReceipt(h.bus);
  h.system.update(1 / 60, h.state);
  const result = await done;
  assert.equal(result.event, 'save:completed', JSON.stringify(result.payload));
  const raw = await h.system.exportSlotAsync('auto');
  assert.equal(typeof raw, 'string');
  const decoded = await decodeSaveEnvelopeText(raw);
  assert.equal(decoded.ok, true);
  const envelope = JSON.parse(decoded.text);
  assert.equal(envelope.version, CURRENT_VERSION);
  assert.equal(envelope.data.entities.player.type, 'ship');
  assert.equal(envelope.data.player.credits, 4180);
  assert.equal(envelope.data.world.currentSectorId, 'sector_helios_prime');
  assert.equal(envelope.data.world.counterweightCircuit.discovered, true);
  assert.equal(envelope.data.world.counterweightCircuit.attemptCounter, 3);
  assert.deepEqual(envelope.data.npcJobs.lanternWard, h.ward);
  assert.deepEqual(envelope.data.missions.lanternWardReward, h.reward);
  assert.equal((await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION)).ok, true,
    'stored autosave must pass the production Continue preparation gate');
  assert.ok(h.requests.some(request => request.type === 'file' && request.payload.op === 'write'
    && request.payload.data.entities.player.type === 'ship'));
  assert.equal(h.system._autosaveInFlight, false);
  assert.equal(h.system._lastAutosavePlaytime, 120);
});

for (const [name, plan] of [
  ['generator', function* () { yield ['player', () => ({})]; }],
  ['empty array', () => []],
  ['malformed reader', () => [['player', null]]],
  ['throwing factory', () => { throw new Error('adapter failed'); }],
]) {
  test(`invalid ${name} capture plan reports failure and preserves the previous slot`, { timeout: 10000 }, async (t) => {
    const h = await fixture(t);
    const previous = h.system.serialize('auto');
    const id = h.system._campaignId = crypto.randomUUID();
    await h.disk.seed(id, 'auto', previous);
    const handle = h.disk.store.campaign(id);
    const raw = await handle.raw('auto');
    h.system._saveCapturePlan = plan;
    const done = terminalReceipt(h.bus);
    h.system.update(1 / 60, h.state);
    const result = await done;
    assert.equal(result.event, 'save:error');
    assert.equal(result.payload.failure, 'invalid_capture_plan');
    assert.deepEqual(await handle.raw('auto'), raw);
    assert.equal(h.requests.some(request => request.type === 'file' && request.payload.op === 'write'), false);
    assert.equal(h.system._autosaveInFlight, false);
    assert.equal(h.system._lastAutosavePlaytime, 0, 'failed capture must remain retryable');
    h.system._saveCapturePlan = save._saveCapturePlan;
    h.state.meta.playtimeS = 129.99;
    h.system.update(1 / 60, h.state);
    assert.equal(h.system._autosavePending, null, 'an overdue interval waits after a failed capture');
    h.state.meta.playtimeS = 130;
    const retry = terminalReceipt(h.bus);
    h.system.update(1 / 60, h.state);
    assert.equal((await retry).event, 'save:completed');
    assert.equal((await restorePrepareSaveJsonAsync(await h.system.exportSlotAsync('auto-2'), CURRENT_VERSION)).ok, true);
  });
}

test('periodic captures back off together without delaying a new undock checkpoint', { timeout: 10000 }, async t => {
  const { system, state, bus } = await fixture(t);
  let attempts = 0;
  system._saveCapturePlan = () => { attempts++; return []; };
  function step(playtime) {
    state.meta.playtimeS = state.simTime = playtime;
    system.beginSaveStep();
    system.update(1 / 60, state);
    system.finishSaveStep();
  }
  step(95); // anchor the unload-home timer, due at 125
  step(120);
  assert.equal(attempts, 1);
  for (let i = 1; i < 600; i++) step(120 + i / 60);
  assert.equal(attempts, 1, 'neither timer recaptures a failing world every step');
  step(119);
  step(120);
  assert.equal(attempts, 2, 'rewinding discards the future failure timestamp');
  system._beginRestoreSequence();
  step(120);
  assert.equal(attempts, 3, 'a restored world owns its own retry window');
  system._beginRunEpoch('game:new');
  step(120);
  assert.equal(attempts, 4, 'a new run inherits no delay from the old run');
  system._saveCapturePlan = save._saveCapturePlan;
  const checkpoint = terminalReceipt(bus);
  bus.emit('dock:undocked');
  const result = await checkpoint;
  assert.equal(result.event, 'save:completed');
  assert.equal(result.payload.trigger, 'undock');
});
