// M6 corrupted-save recovery: transactional previous generation + Continue failover.
// Run: node --test test/m6-corrupt-save-recovery.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { save } from '../src/save/saveSystem.js';
import { slotBadges } from '../src/ui/screens/saveLoad.js';

function makeEnvelope({ slot = 'quick', savedAt, playtimeS = 60, version = CURRENT_VERSION } = {}) {
  const when = savedAt || '2026-07-12T00:00:00.000Z';
  const data = {
    meta: { seed: 47, playtimeS, createdAt: when, lastSavedAt: when },
    player: {
      credits: 1200,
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
    version,
    savedAt: when,
    playtimeS,
    slot,
    checksum: fnv1a(JSON.stringify(data)),
    data,
  };
}

function makeStorage() {
  const values = new Map();
  const operations = [];
  let corruptNextPrimary = false;
  let failNextRecovery = false;
  let failAllRecovery = false;
  return {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { key = String(key); operations.push(['get', key]); return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      key = String(key);
      value = String(value);
      operations.push(['set', key]);
      if (failAllRecovery && key.startsWith('sf.recovery.')) {
        const error = new Error('quota');
        error.name = 'QuotaExceededError';
        throw error;
      }
      if (failNextRecovery && key.startsWith('sf.recovery.')) {
        failNextRecovery = false;
        const error = new Error('quota');
        error.name = 'QuotaExceededError';
        throw error;
      }
      if (corruptNextPrimary && key === 'sf.save.quick') {
        corruptNextPrimary = false;
        values.set(key, value.slice(0, Math.max(1, value.length >> 1)));
        return;
      }
      values.set(key, value);
    },
    removeItem(key) { key = String(key); operations.push(['remove', key]); values.delete(key); },
    clear() { values.clear(); },
    corruptNextPrimaryWrite() { corruptNextPrimary = true; },
    failNextRecoveryWrite() { failNextRecovery = true; },
    failAllRecoveryWrites() { failAllRecovery = true; },
    operations() { return operations.slice(); },
    clearOperations() { operations.length = 0; },
  };
}

function installHarness(storage) {
  const previousStorage = globalThis.localStorage;
  const original = {
    state: save.state,
    bus: save.bus,
    restore: save._restore,
    serialize: save.serialize,
    hasPlayer: save._hasPlayerEntity,
    scheduleAutosaveWork: save._scheduleAutosaveWork,
    autosavePending: save._autosavePending,
    autosaveInFlight: save._autosaveInFlight,
    lastAutosaveAt: save._lastAutosaveAt,
    lastAutosavePlaytime: save._lastAutosavePlaytime,
    playerDead: save._playerDead,
    restoring: save._restoring,
  };
  const events = [];
  globalThis.localStorage = storage;
  save.state = {
    meta: { playtimeS: 900, lastSavedAt: '' },
    save: { currentSlot: null },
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
  return {
    events,
    restore() {
      save.state = original.state;
      save.bus = original.bus;
      save._restore = original.restore;
      save.serialize = original.serialize;
      save._hasPlayerEntity = original.hasPlayer;
      save._scheduleAutosaveWork = original.scheduleAutosaveWork;
      save._autosavePending = original.autosavePending;
      save._autosaveInFlight = original.autosaveInFlight;
      save._lastAutosaveAt = original.lastAutosaveAt;
      save._lastAutosavePlaytime = original.lastAutosavePlaytime;
      save._playerDead = original.playerDead;
      save._restoring = original.restoring;
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
    },
  };
}

// Scheduled callbacks now suspend inside awaited paced hops (worker roundtrips,
// frame-yield setTimeout fallbacks) and push their next step from a continuation —
// an awaited drive must pump the macrotask queue when the queue runs dry.
async function drainScheduled(scheduled) {
  for (let idle = 0; idle < 3;) {
    if (scheduled.length) { await scheduled.shift()(); idle = 0; }
    else { idle++; await new Promise((resolve) => setTimeout(resolve, 0)); }
  }
}

test('autosave request returns before serialization, coalesces duplicates, then completes with recovery', async () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  const scheduled = [];
  try {
    const oldEnvelope = makeEnvelope({ slot: 'auto', savedAt: '2026-07-12T00:00:00.000Z', playtimeS: 100 });
    const nextEnvelope = makeEnvelope({ slot: 'auto', savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 700 });
    const oldRaw = JSON.stringify(oldEnvelope);
    storage.setItem('sf.save.auto', oldRaw);
    let serializeCalls = 0;
    save.serialize = () => { serializeCalls++; return nextEnvelope; };
    save._hasPlayerEntity = () => true;
    save._restoring = false;
    save._playerDead = false;
    save._autosavePending = null;
    save._autosaveInFlight = false;
    save._lastAutosaveAt = -Infinity;
    save._lastAutosavePlaytime = 0;
    save._scheduleAutosaveWork = (callback) => { scheduled.push(callback); return scheduled.length; };

    const started = performance.now();
    assert.equal(save.requestAutosave('test', { force: true }), true);
    const requestMs = performance.now() - started;
    assert(requestMs < 8, `autosave admission should be sub-frame, got ${requestMs.toFixed(2)}ms`);
    assert.equal(serializeCalls, 0, 'request must return before serialization starts');
    assert.equal(scheduled.length, 1, 'one deferred job should be queued');
    assert.equal(save.requestAutosave('duplicate', { force: true }), false, 'forced duplicate must coalesce');
    assert.equal(scheduled.length, 1, 'duplicate request must not queue another job');

    await scheduled.shift()();
    assert.equal(serializeCalls, 1);
    assert.equal(scheduled.length, 1, 'snapshot and transactional write must run in separate tasks');
    nextEnvelope.data.player.credits = 999999;
    storage.clearOperations();
    await drainScheduled(scheduled);
    assert.equal(storage.getItem('sf.recovery.auto'), oldRaw, 'autosave overwrite must preserve prior generation');
    assert.equal(JSON.parse(storage.getItem('sf.save.auto')).data.player.credits, 1200,
      'task B must write the frozen task-A snapshot, not later state/object mutation');
    const writes = storage.operations().filter(([kind]) => kind === 'set').map(([, key]) => key);
    assert.deepEqual(writes.slice(0, 3), ['sf.recovery.auto', 'sf.save.auto', 'sf.save.index'],
      'transaction must preserve recovery then primary then index ordering');
    assert.equal(h.events.filter((event) => event.name === 'save:completed').length, 1);
    assert.equal(h.events.filter((event) => event.name === 'save:error').length, 0);
    assert.equal(save._autosavePending, null);
    assert.equal(save._autosaveInFlight, false);
    const completion = h.events.find((event) => event.name === 'save:completed').payload;
    assert(Number.isFinite(completion.elapsedMs));
    assert(Number.isFinite(completion.totalCpuMs));
    assert(Number.isFinite(completion.maxBlockingSliceMs));
  } finally { h.restore(); }
});

test('failed deferred autosave reports once and remains immediately retryable', async () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  const scheduled = [];
  try {
    save._hasPlayerEntity = () => true;
    save._restoring = false;
    save._playerDead = false;
    save._autosavePending = null;
    save._autosaveInFlight = false;
    save._lastAutosaveAt = -Infinity;
    save._scheduleAutosaveWork = (callback) => { scheduled.push(callback); return scheduled.length; };
    save.serialize = () => { throw new Error('synthetic serialize failure'); };

    assert.equal(save.requestAutosave('failure'), true);
    await scheduled.shift()();
    assert.equal(h.events.filter((event) => event.name === 'save:error').length, 1);
    assert.equal(h.events.filter((event) => event.name === 'save:completed').length, 0);
    assert.equal(save._autosavePending, null);
    assert.equal(save._autosaveInFlight, false);

    save.serialize = () => makeEnvelope({ slot: 'auto', savedAt: '2026-07-12T00:20:00.000Z' });
    assert.equal(save.requestAutosave('retry'), true, 'failed autosave must not consume debounce state');
    await scheduled.shift()();
    await drainScheduled(scheduled);
    assert.equal(h.events.filter((event) => event.name === 'save:completed').length, 1);
  } finally { h.restore(); }
});

test('successful overwrite rotates the valid previous generation and emits a backup receipt', async () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const oldEnvelope = makeEnvelope({ savedAt: '2026-07-12T00:00:00.000Z', playtimeS: 100 });
    const newEnvelope = makeEnvelope({ savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 700 });
    const oldRaw = JSON.stringify(oldEnvelope);
    storage.setItem('sf.save.quick', oldRaw);
    save.serialize = () => newEnvelope;
    save._hasPlayerEntity = () => true;

    assert.equal(save.save('quick', { reason: 'manual' }), true);
    await save._lastSaveDurability;
    assert.equal(storage.getItem('sf.recovery.quick'), oldRaw);
    assert.deepEqual(JSON.parse(storage.getItem('sf.save.quick')), newEnvelope);
    const receipt = h.events.find((event) => event.name === 'save:backup');
    assert.equal(receipt?.payload.source, 'previous_generation');
    assert.equal(receipt?.payload.savedAt, oldEnvelope.savedAt);
    assert.ok(h.events.some((event) => event.name === 'save:completed'));
  } finally { h.restore(); }
});

test('corrupt current bytes never rotate over the last known-good recovery generation', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const recovery = JSON.stringify(makeEnvelope({ savedAt: '2026-07-12T00:00:00.000Z' }));
    storage.setItem('sf.save.quick', '{corrupt');
    storage.setItem('sf.recovery.quick', recovery);
    const result = save._writeSlot('quick', makeEnvelope({ savedAt: '2026-07-12T00:20:00.000Z' }));
    assert.equal(result.ok, true);
    assert.equal(result.backupCreated, false);
    assert.equal(storage.getItem('sf.recovery.quick'), recovery);
  } finally { h.restore(); }
});

test('read-back verification rolls a truncated primary write back to the previous bytes', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const oldRaw = JSON.stringify(makeEnvelope({ savedAt: '2026-07-12T00:00:00.000Z' }));
    storage.setItem('sf.save.quick', oldRaw);
    storage.corruptNextPrimaryWrite();
    const result = save._writeSlot('quick', makeEnvelope({ savedAt: '2026-07-12T00:20:00.000Z' }));
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'write_verify_parse');
    assert.equal(storage.getItem('sf.save.quick'), oldRaw);
    assert.equal(storage.getItem('sf.recovery.quick'), oldRaw);
  } finally { h.restore(); }
});

test('backup quota failure retries once and still lands the save', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const oldRaw = JSON.stringify(makeEnvelope({ savedAt: '2026-07-12T00:00:00.000Z' }));
    storage.setItem('sf.save.quick', oldRaw);
    storage.failNextRecoveryWrite();
    const next = makeEnvelope({ savedAt: '2026-07-12T00:20:00.000Z' });
    const result = save._writeSlot('quick', next);
    // A transient quota refusal frees the stale recovery and retries: the backup still
    // lands, and the new primary is written — a lost backup must never cost the save.
    assert.equal(result.ok, true);
    assert.equal(result.backupCreated, true);
    assert.equal(storage.getItem('sf.recovery.quick'), oldRaw);
    assert.equal(storage.getItem('sf.save.quick'), JSON.stringify(next));
  } finally { h.restore(); }
});

test('persistent backup quota sacrifices the recovery copy but never the save', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const oldRaw = JSON.stringify(makeEnvelope({ savedAt: '2026-07-12T00:00:00.000Z' }));
    storage.setItem('sf.save.quick', oldRaw);
    storage.setItem('sf.recovery.quick', oldRaw);
    storage.failAllRecoveryWrites();
    const next = makeEnvelope({ savedAt: '2026-07-12T00:20:00.000Z' });
    const result = save._writeSlot('quick', next);
    assert.equal(result.ok, true);
    assert.equal(result.backupCreated, false);
    assert.equal(storage.getItem('sf.recovery.quick'), null);
    assert.equal(storage.getItem('sf.save.quick'), JSON.stringify(next));
  } finally { h.restore(); }
});

test('synchronous autosaves retain the latest three distinct generations', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const generations = [0, 1, 2, 3].map(minute => makeEnvelope({
      slot: 'auto', savedAt: `2026-07-12T00:0${minute}:00.000Z`, playtimeS: (minute + 1) * 60,
    }));
    let result;
    for (const generation of generations) {
      result = save._writeSlot('auto', generation);
      assert.equal(result.ok, true);
    }
    assert.equal(storage.getItem('sf.save.auto'), JSON.stringify(generations[3]));
    assert.equal(storage.getItem('sf.recovery.auto'), JSON.stringify(generations[2]));
    assert.equal(storage.getItem('sf.recovery.index'), JSON.stringify(generations[1]));
    assert.equal(result.mirrorPatch['sf.recovery.index'], JSON.stringify(generations[1]));

    storage.setItem('sf.recovery.auto', '{damaged');
    assert.equal(save._writeSlot('auto', makeEnvelope({ slot: 'auto', playtimeS: 300 })).ok, true);
    assert.equal(storage.getItem('sf.recovery.index'), JSON.stringify(generations[1]),
      'a damaged first rollback cannot displace the last older recovery');
  } finally { h.restore(); }
});

test('a worker relay quota failure for optional history cannot roll back the primary', async () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const current = JSON.stringify(makeEnvelope({ slot: 'auto', playtimeS: 300 }));
    const previous = JSON.stringify(makeEnvelope({ slot: 'auto', playtimeS: 240 }));
    const historyKey = 'sf.recovery.index';
    storage.setItem('sf.save.auto', current);
    storage.setItem('sf.recovery.auto', previous);
    const retired = [];
    storage.checkSaveCommit = async patch => ({
      ok: false,
      quotaKeys: [historyKey],
      snapshot: { ...patch, [historyKey]: null },
    });
    storage.restoreSaveSnapshot = snapshot => {
      assert.deepEqual(snapshot, { [historyKey]: null });
      storage.removeItem(historyKey);
    };
    storage.retireFailedSavePatches = patches => retired.push(...patches);
    const next = makeEnvelope({ slot: 'auto', playtimeS: 360 });
    save.serialize = () => next;
    save._hasPlayerEntity = () => true;
    assert.equal(save.save('auto'), true);
    assert.equal(await save._lastSaveDurability, true);
    assert.equal(storage.getItem('sf.save.auto'), JSON.stringify(next));
    assert.equal(storage.getItem('sf.recovery.auto'), current);
    assert.equal(storage.getItem(historyKey), null);
    assert.deepEqual(retired, [{ [historyKey]: previous }]);
    assert.ok(h.events.some(event => event.name === 'save:completed'));
  } finally { h.restore(); }
});

test('Continue discovers the oldest valid autosave, promotes it, and deletes all copies', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  const queueMirror = save._queueSharedStoreMirror;
  try {
    const oldest = makeEnvelope({ slot: 'auto', playtimeS: 365 });
    const oldestRaw = JSON.stringify(oldest);
    storage.setItem('sf.save.auto', '{current-damaged');
    storage.setItem('sf.recovery.auto', '{backup-damaged');
    storage.setItem('sf.recovery.index', oldestRaw);
    const mirrored = [];
    save._queueSharedStoreMirror = (patch) => mirrored.push(patch);
    const restored = [];
    save._restore = (data, slot) => restored.push({ playtimeS: data.meta.playtimeS, slot });
    assert.deepEqual(Object.keys(save.listSlots()), ['auto']);
    assert.equal(save.listSlots().auto.integrity, 'recovery');
    assert.equal(save.exportSlot('auto'), oldestRaw);
    assert.equal(save._prepareNewGamePlusSlot('auto')?.data.meta.playtimeS, 365);
    assert.equal(save.load('latest'), true);
    assert.deepEqual(restored, [{ playtimeS: 365, slot: 'auto' }]);
    assert.equal(storage.getItem('sf.save.auto'), oldestRaw);
    assert.ok(h.events.some(event => event.name === 'save:recovered' && event.payload.promoted));

    save.deleteSlot('auto');
    assert.equal(storage.getItem('sf.save.auto'), null);
    assert.equal(storage.getItem('sf.recovery.auto'), null);
    assert.equal(storage.getItem('sf.recovery.index'), null);
    assert.equal(save._latestSlot(), null);
    assert.equal(mirrored.at(-1)['sf.recovery.index'], null);
  } finally {
    save._queueSharedStoreMirror = queueMirror;
    h.restore();
  }
});

test('paced Continue selects the oldest autosave only while the nearer copies stay unchanged', async () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  const prepare = save._prepareEnvelopeStringAsync;
  const sequence = save._restoreSequence;
  try {
    save._restoreSequence = 0;
    const oldestRaw = JSON.stringify(makeEnvelope({ slot: 'auto', playtimeS: 365 }));
    const nearerRaw = JSON.stringify(makeEnvelope({ slot: 'auto', playtimeS: 425 }));
    storage.setItem('sf.save.auto', '{current-damaged');
    storage.setItem('sf.recovery.auto', '{backup-damaged');
    storage.setItem('sf.recovery.index', oldestRaw);
    const restored = [];
    save._restore = data => {
      restored.push(data.meta.playtimeS);
      save._restoreSequence++;
      return { restored: true };
    };
    save.listSlotsIndexCards();
    await save._slotIndexValidationInFlight?.promise;
    assert.equal(save.listSlotsIndexCards().auto.integrity, 'recovery');
    assert.equal(await save.exportSlotAsync('auto'), oldestRaw);
    assert.equal((await save._prepareNewGamePlusSlotAsync('auto'))?.data.meta.playtimeS, 365);
    save._prepareEnvelopeStringAsync = async function (raw) {
      const prepared = await prepare.call(this, raw);
      if (raw === oldestRaw) storage.setItem('sf.recovery.auto', nearerRaw);
      return prepared;
    };
    assert.equal(await save.loadAsync('latest'), false);
    assert.deepEqual(restored, []);
    assert.equal(storage.getItem('sf.save.auto'), '{current-damaged');
    save._prepareEnvelopeStringAsync = prepare;
    assert.equal(await save.loadAsync('latest'), true);
    assert.deepEqual(restored, [425]);
    assert.equal(storage.getItem('sf.save.auto'), nearerRaw);

    storage.setItem('sf.save.auto', '{current-damaged');
    storage.setItem('sf.recovery.auto', '{backup-damaged');
    assert.equal(await save.loadAsync('latest'), true);
    assert.deepEqual(restored, [425, 365]);
    assert.equal(storage.getItem('sf.save.auto'), oldestRaw);
  } finally {
    save._prepareEnvelopeStringAsync = prepare;
    save._restoreSequence = sequence;
    h.restore();
  }
});

test('named load recovers a corrupt primary without publishing a false load error', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const backup = makeEnvelope({ savedAt: '2026-07-12T00:05:00.000Z', playtimeS: 300 });
    const backupRaw = JSON.stringify(backup);
    storage.setItem('sf.save.quick', '{corrupt');
    storage.setItem('sf.recovery.quick', backupRaw);
    let restored = null;
    save._restore = (data, slot) => { restored = { data, slot }; };

    assert.equal(save.load('quick'), true);
    assert.equal(restored?.slot, 'quick');
    assert.equal(restored?.data.meta.playtimeS, 300);
    assert.equal(storage.getItem('sf.save.quick'), backupRaw, 'valid backup self-heals the primary');
    assert.equal(h.events.some((event) => event.name === 'save:error'), false);
    const receipt = h.events.find((event) => event.name === 'save:recovered');
    assert.equal(receipt?.payload.failedReason, 'parse_failed');
    assert.equal(receipt?.payload.promoted, true);
  } finally { h.restore(); }
});

test('Continue resolver skips an unrecoverable newest slot and selects the newest playable save', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    storage.setItem('sf.save.quick', JSON.stringify(makeEnvelope({
      slot: 'quick', savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 600,
    })));
    storage.setItem('sf.save.auto', '{newest-but-corrupt');
    storage.setItem('sf.save.index', JSON.stringify({
      quick: { slot: 'quick', savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 600 },
      auto: { slot: 'auto', savedAt: '2026-07-12T00:20:00.000Z', playtimeS: 1200 },
    }));
    assert.equal(save._latestSlot(), 'quick');
    assert.deepEqual(Object.keys(save.listSlots()), ['quick']);
  } finally { h.restore(); }
});

test('Continue uses full restore preparation, not checksum-only slot metadata', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const oldGood = makeEnvelope({ slot: 'quick', savedAt: '2026-07-12T00:10:00.000Z', playtimeS: 600 });
    const deadNewest = makeEnvelope({ slot: 'auto', savedAt: '2026-07-12T00:20:00.000Z', playtimeS: 1200 });
    delete deadNewest.data.entities.player;
    deadNewest.checksum = fnv1a(JSON.stringify(deadNewest.data));
    storage.setItem('sf.save.quick', JSON.stringify(oldGood));
    storage.setItem('sf.save.auto', JSON.stringify(deadNewest));
    storage.setItem('sf.save.index', JSON.stringify({
      quick: { slot: 'quick', savedAt: oldGood.savedAt, playtimeS: oldGood.playtimeS },
      auto: { slot: 'auto', savedAt: deadNewest.savedAt, playtimeS: deadNewest.playtimeS },
    }));
    assert.equal(save._latestSlot(), 'quick');
    assert.equal(save.listSlots().auto, undefined, 'checksum-valid but non-restorable primary stays hidden');

    const autoRecovery = makeEnvelope({ slot: 'auto', savedAt: '2026-07-12T00:15:00.000Z', playtimeS: 900 });
    storage.setItem('sf.recovery.auto', JSON.stringify(autoRecovery));
    assert.equal(save._latestSlot(), 'auto', 'same slot becomes playable through its prepared recovery');
    assert.equal(save.listSlots().auto.recoveryAvailable, true);
  } finally { h.restore(); }
});

test('backup-only slots remain discoverable, identify recovery status, and delete atomically', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    storage.setItem('sf.recovery.auto', JSON.stringify(makeEnvelope({ slot: 'auto', playtimeS: 480 })));
    const slots = save.listSlots();
    assert.equal(slots.auto.recoveryAvailable, true);
    assert.equal(slots.auto.integrity, 'recovery');
    assert.deepEqual(slotBadges('auto', slots.auto, null, 'auto'), ['Recovery', 'Latest', 'v' + CURRENT_VERSION]);
    assert.equal(save._latestSlot(), 'auto');
    save.deleteSlot('auto');
    assert.equal(storage.getItem('sf.save.auto'), null);
    assert.equal(storage.getItem('sf.recovery.auto'), null);
    assert.equal(save._latestSlot(), null);
  } finally { h.restore(); }
});

test('double corruption fails closed without touching the running world', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    storage.setItem('sf.save.quick', '{corrupt');
    storage.setItem('sf.recovery.quick', '{also-corrupt');
    let restoreCalls = 0;
    save._restore = () => { restoreCalls += 1; };
    assert.equal(save.load('quick'), false);
    assert.equal(restoreCalls, 0);
    const error = h.events.find((event) => event.name === 'save:error');
    assert.equal(error?.payload.reason, 'parse_failed');
    assert.equal(error?.payload.recoveryReason, 'parse_failed');
  } finally { h.restore(); }
});

test('export never returns a corrupt primary when a validated recovery generation exists', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    const backupRaw = JSON.stringify(makeEnvelope({ savedAt: '2026-07-12T00:05:00.000Z' }));
    storage.setItem('sf.save.quick', '{corrupt');
    storage.setItem('sf.recovery.quick', backupRaw);
    assert.equal(save.exportSlot('quick'), backupRaw);
    assert.ok(h.events.some((event) => event.name === 'save:exportRecovery'));
  } finally { h.restore(); }
});
