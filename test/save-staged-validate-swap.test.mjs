// 36a — staged validate, then swap: a damaged newest autosave falls back to the
// previous good generation and says so; a corrupt only-save never touches the
// live world. Run: node --test test/save-staged-validate-swap.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { save } from '../src/save/saveSystem.js';

function makeEnvelope({ slot = 'auto', savedAt, playtimeS = 60, credits = 1200 } = {}) {
  const when = savedAt || '2026-07-12T00:00:00.000Z';
  const data = {
    meta: { seed: 47, playtimeS, createdAt: when, lastSavedAt: when },
    player: {
      credits,
      activeShipIndex: 0,
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
    },
    cargo: { items: {}, capVolume: 40, capMass: 40 },
    economy: {},
    factions: {},
    world: {
      currentSectorId: 'sector_helios_prime',
      sectors: { sector_helios_prime: { id: 'sector_helios_prime', name: 'Helios Prime' } },
    },
    entities: {
      player: {
        id: 'saved-player',
        type: 'ship',
        defId: 'ship_kestrel',
        pos: { x: 10, z: 20 },
        vel: { x: 0, z: 0 },
        rot: 0,
        angVel: 0,
        hull: 100,
        shield: 100,
        cap: 100,
        flags: {},
        data: {},
      },
      persistent: [],
      simTime: playtimeS,
      tick: playtimeS * 60,
    },
    missions: { active: [], completed: [], story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 } },
    automation: {},
    settings: { gameplay: {}, video: {}, audio: {}, controls: {} },
  };
  return {
    fmt: 'spaceface-save',
    version: CURRENT_VERSION,
    savedAt: when,
    playtimeS,
    slot,
    checksum: fnv1a(JSON.stringify(data)),
    data,
  };
}

// A save whose payload no longer matches its checksum: parsed fine, refused whole.
function damagedRaw(options) {
  const env = makeEnvelope(options);
  env.data.player.credits = 999999;
  return JSON.stringify(env);
}

function makeStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { key = String(key); return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); },
  };
}

function installHarness(storage) {
  const previousStorage = globalThis.localStorage;
  const original = {
    state: save.state,
    bus: save.bus,
    restore: save._restore,
    hasPlayer: save._hasPlayerEntity,
  };
  const events = [];
  globalThis.localStorage = storage;
  save.state = {
    meta: { playtimeS: 900, lastSavedAt: '' },
    save: { currentSlot: null, lastRecovery: null },
    player: { credits: 1200, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }] },
    world: {
      currentSectorId: 'sector_helios_prime',
      sectors: { sector_helios_prime: { id: 'sector_helios_prime', name: 'Helios Prime' } },
    },
    nav: {},
    missions: { active: [] },
    story: { beatIndex: 0 },
    ui: {},
    mode: 'flight',
    jump: { state: 'IDLE' },
  };
  save.bus = { emit(name, payload) { events.push({ name, payload }); } };
  // Title-route load shape: no live run to roll back, so the swap is the only writer.
  save._hasPlayerEntity = () => false;
  return {
    events,
    restore() {
      save.state = original.state;
      save.bus = original.bus;
      save._restore = original.restore;
      save._hasPlayerEntity = original.hasPlayer;
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
    },
  };
}

test('damaged newest autosave loads the previous generation and announces the repair', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const backupRaw = JSON.stringify(makeEnvelope({
      savedAt: '2026-07-12T00:05:00.000Z', playtimeS: 300, credits: 777,
    }));
    storage.setItem('sf.save.auto', damagedRaw({
      savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 600, credits: 555,
    }));
    storage.setItem('sf.recovery.auto', backupRaw);
    let restored = null;
    save._restore = (data, slot) => { restored = { data, slot }; };

    assert.equal(save.load('auto'), true);
    assert.equal(restored?.slot, 'auto');
    assert.equal(restored?.data.meta.playtimeS, 300, 'the previous generation is the world that loads');
    assert.equal(restored?.data.player.credits, 777);
    assert.equal(h.events.some((event) => event.name === 'save:error'), false,
      'a repaired load is not reported as a failure');
    const receipt = h.events.find((event) => event.name === 'save:recovered');
    assert.equal(receipt?.payload.source, 'previous_generation');
    assert.equal(receipt?.payload.failedReason, 'checksum', 'the receipt names why the newest copy was refused');
    assert.equal(storage.getItem('sf.save.auto'), backupRaw, 'the good generation self-heals the damaged primary');
  } finally { h.restore(); }
});

test('corrupt only-save leaves the live world byte-identical', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    storage.setItem('sf.save.auto', damagedRaw({
      savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 600, credits: 555,
    }));
    let restoreCalls = 0;
    save._restore = () => { restoreCalls += 1; };
    const liveBefore = JSON.stringify(save.state);

    assert.equal(save.load('auto'), false);
    assert.equal(restoreCalls, 0, 'nothing was swapped into the live world');
    assert.equal(JSON.stringify(save.state), liveBefore, 'the running world is untouched, byte for byte');
    assert.equal(h.events.some((event) => event.name === 'save:recovered'), false);
    const error = h.events.find((event) => event.name === 'save:error');
    assert.equal(error?.payload.reason, 'checksum');
    assert.equal(error?.payload.recoveryReason, 'no_save');
  } finally { h.restore(); }
});
