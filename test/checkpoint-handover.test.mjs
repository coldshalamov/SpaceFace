// A checkpoint queued before a new-game handover belongs to the old run: after the
// handover, draining it must not overwrite the new run's exit save (or any other slot).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { save } from '../src/save/saveSystem.js';

function flightState(credits = 4242) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 900;
  state.meta.playtimeS = 900;
  state.world.currentSectorId = 'sector_helios_prime';
  state.economy.credits = credits;
  state.player.credits = credits;
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  for (const key of ['claims', 'aceMemory', 'lossLedger', 'aftermathWrecks', 'fieldDepletion',
    'livingPoiBehaviors', 'signalInvestigation', 'recoveryEncounters', 'regionalEcology']) {
    state[key] = { history: [] };
  }
  state.careers.origins = { history: [] };
  state.careers.ladders = { history: [] };
  return state;
}

function harness(t) {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k),
  };
  t.after(() => {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  });
  const state = flightState();
  const bus = createBus();
  const instance = Object.create(save);
  instance.init({ state, bus, helpers: {
    getEntity: id => state.entities.get(id),
    player: () => state.entities.get(state.playerId),
    spawnEntity(spec) {
      const body = makeEntity({ ...spec, id: state.nextEntityId++ });
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
  }, registry: { get() { return null; } } });
  return { state, bus, instance, storage: globalThis.localStorage };
}

test('a queued pre-handover checkpoint cannot overwrite the new run exit save', async t => {
    const { state, bus, instance, storage } = harness(t);
    const queue = [];
    instance._scheduleAutosaveWork = (callback) => { queue.push(callback); return queue.length; };

    assert.equal(instance.save('keep', { reason: 'seed' }), true);
    assert.equal(instance.requestAutosave('handover', { force: true }), true);

    bus.emit('game:new', {});
    bus.emit('game:newGame', {});
    bus.emit('game:started', {});
    state.player.credits = 7777;
    state.economy.credits = 7777;
    assert.equal(instance.save('auto', { reason: 'exit' }), true);

    const autoBytes = storage.getItem('sf.save.auto');
    const keepBytes = storage.getItem('sf.save.keep');
    assert.ok(autoBytes && keepBytes);

    for (const run of queue.splice(0)) await run();
    assert.equal(queue.length, 0, 'the queued callbacks settle');
    assert.equal(storage.getItem('sf.save.auto'), autoBytes, 'stale checkpoint kept its hands off the exit save');
    assert.equal(storage.getItem('sf.save.keep'), keepBytes, 'stale checkpoint kept its hands off unrelated slots');
});

test('a delayed worker rescue after New Game cannot put the old career back into the auto slot', async t => {
  const { state, bus, instance, storage } = harness(t);
  await instance._saveBootPrime;
  const key = 'sf.save.auto';
  const old = new TextEncoder().encode(JSON.stringify(instance.serialize('auto')));
  const receipt = { key, gen: 1 };
  const read = Promise.withResolvers(), started = Promise.withResolvers();
  instance._blobStoreRealmOk = () => true;
  instance._blobStoreRequest = async type => {
    if (type === 'store_list') return { type: 'blob_list', receipts: [receipt] };
    if (type === 'store_get') { started.resolve(); return read.promise; }
    return null;
  };
  const priming = instance._primeSaveBlobStoreOnce();
  await started.promise;
  bus.emit('game:new', {});
  bus.emit('game:newGame', {});
  bus.emit('game:started', {});
  state.player.credits = state.economy.credits = 99;
  assert.ok(instance.save('auto'));
  const fresh = storage.getItem(key);
  read.resolve({ ok: true, buffer: old.buffer, gz: false, receipt });
  await priming;
  assert.equal(storage.getItem(key), fresh);
  assert.equal(JSON.parse(instance._rawForBlobKey(key)).data.player.credits, 99);
});

test('a verified same-slot write retires a previous pointer, even if its old read finishes later', async t => {
  const { state, instance, storage } = harness(t);
  await instance._saveBootPrime;
  const old = new TextEncoder().encode(JSON.stringify(instance.serialize('auto')));
  const key = 'sf.savepointer.v1.auto';
  const pointer = { slot: 'auto', bytes: old.byteLength, generation: 1, sha256: 'a'.repeat(64) };
  storage.setItem(key, JSON.stringify(pointer));
  const read = Promise.withResolvers();
  instance._blobStoreRequest = () => read.promise;
  const priming = instance._primePointerBodies();
  state.player.credits = state.economy.credits = 7000;
  assert.ok(instance.save('auto'));
  read.resolve({ ok: true, buffer: old.buffer });
  await priming;
  assert.equal(storage.getItem(key), null);
  assert.equal(JSON.parse(instance._rawForBlobKey('sf.save.auto')).data.player.credits, 7000);
});

test('manual load during a pending write cannot publish that capture over the selected career', async t => {
  const { state, instance, storage } = harness(t);
  await instance._saveBootPrime;
  assert.ok(instance.save('keep'));
  const original = storage.getItem('sf.save.keep');
  state.mode = 'paused';
  state.player.credits = state.economy.credits = 12;
  const queue = [];
  instance._scheduleAutosaveWork = cb => queue.push(cb);
  const writing = instance.saveAsync('auto', { reason: 'exit' });
  assert.ok(await instance.load('keep'));
  for (const run of queue.splice(0)) await run();
  assert.equal(await writing, false);
  assert.equal(storage.getItem('sf.save.keep'), original);
  assert.equal(storage.getItem('sf.save.auto'), null);
  assert.equal(state.player.credits, 4242);
});
