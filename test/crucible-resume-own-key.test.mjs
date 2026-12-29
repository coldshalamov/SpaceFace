// The Swarm resume slot lives on its own small key: a round break writes that key alone and never
// re-stringifies the whole Crucible profile; old profiles carrying `resume` in the bag migrate on read.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CRUCIBLE_META_STORAGE_KEY,
  CRUCIBLE_RESUME_STORAGE_KEY,
  clearSwarmResume,
  loadCrucibleMeta,
  saveCrucibleMeta,
  swarmResumeFor,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';

function spyStorage() {
  const bag = new Map();
  const writes = [];
  return {
    bag,
    writes,
    getItem: (key) => (bag.has(key) ? bag.get(key) : null),
    setItem: (key, value) => { writes.push({ key, size: String(value).length }); bag.set(key, String(value)); },
    removeItem: (key) => { bag.delete(key); },
  };
}

function record(wave = 4) {
  return {
    wave,
    seed: 4242,
    arenaId: 'helios_core',
    ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [{ slotIndex: 0, defId: 'wpn_pulse_laser_s' }] },
    run: { wave: wave - 1, credits: 900, xp: 40, level: 3, score: 12000, modifiers: ['a', 'b'], telemetry: { startWave: 1 } },
  };
}

test('a practice slot stays practice through both write and read normalization', () => {
  const storage = spyStorage();
  const drill = record();
  drill.run.practice = true;
  assert.ok(writeSwarmResume(drill, storage));
  const restored = swarmResumeFor(null, storage);
  assert.equal(restored.practice, true);
  assert.ok(writeSwarmResume(restored, storage));
  assert.equal(swarmResumeFor(null, storage).practice, true);
  assert.ok(writeSwarmResume(record(), storage));
  assert.equal(swarmResumeFor(null, storage).practice, false, 'normal run replacing the drill');
});

test('a round break writes only the small resume key, under 16 KB, and round-trips', () => {
  const storage = spyStorage();
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-12-08T12:00:00.000Z');
  // A fat profile: the bag must stay untouched by the resume write.
  const fat = loadCrucibleMeta(storage);
  fat.history = Array.from({ length: 40 }, (_, i) => ({ runId: i, score: i }));
  assert.ok(saveCrucibleMeta(fat, storage));
  const bagBefore = storage.bag.get(CRUCIBLE_META_STORAGE_KEY);
  storage.writes.length = 0;

  assert.ok(writeSwarmResume(record(), storage));
  assert.equal(storage.writes.length, 1, 'one storage write');
  assert.equal(storage.writes[0].key, CRUCIBLE_RESUME_STORAGE_KEY);
  assert.ok(storage.writes[0].size < 16 * 1024, 'under 16 KB');
  assert.equal(storage.bag.get(CRUCIBLE_META_STORAGE_KEY), bagBefore, 'the profile bag is not rewritten');

  const back = swarmResumeFor(loadCrucibleMeta(storage), storage);
  assert.equal(back.wave, 4);
  assert.equal(back.run.credits, 900);
  assert.equal(back.savedAt, '2026-12-08T12:00:00.000Z', 'the timestamp comes from the storage side');
  useCrucibleMetaClock(null);
  useCrucibleMetaStorage(null);
});

test('an old profile with resume inside the bag migrates to the small key on first read', () => {
  const storage = spyStorage();
  useCrucibleMetaStorage(storage);
  const old = loadCrucibleMeta(storage);
  old.resume = { ...record(6), schemaVersion: 1 };
  assert.ok(saveCrucibleMeta(old, storage));
  assert.equal(storage.bag.has(CRUCIBLE_RESUME_STORAGE_KEY), false);

  const first = swarmResumeFor(loadCrucibleMeta(storage), storage);
  assert.equal(first.wave, 6, 'the old slot is still offered');
  assert.ok(storage.bag.has(CRUCIBLE_RESUME_STORAGE_KEY), 'copied to the new key');
  assert.equal(loadCrucibleMeta(storage).resume, null, 'cleared from the bag');
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage), storage).wave, 6, 'still resumes after migration');
  useCrucibleMetaStorage(null);
});

test('clearing retires the slot from both places', () => {
  const storage = spyStorage();
  useCrucibleMetaStorage(storage);
  const old = loadCrucibleMeta(storage);
  old.resume = { ...record(3), schemaVersion: 1 };
  saveCrucibleMeta(old, storage);
  writeSwarmResume(record(5), storage);
  assert.ok(clearSwarmResume(storage));
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage), storage), null);
  assert.equal(loadCrucibleMeta(storage).resume, null);
  assert.ok(clearSwarmResume(storage), 'clearing an empty slot is fine');
  useCrucibleMetaStorage(null);
});

test('a worker that never saw the small key still clears the migrated resume', () => {
  const storage = spyStorage();
  const bag = storage.bag;
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-12-08T12:00:00.000Z');
  // The old profile: the live resume sits inside the profile bag and the small key is absent.
  const old = loadCrucibleMeta(storage);
  old.resume = { ...record(6), schemaVersion: 1 };
  assert.ok(saveCrucibleMeta(old, storage));
  assert.equal(bag.has(CRUCIBLE_RESUME_STORAGE_KEY), false);

  // The door's read migrates the slot to the small key and clears it from the bag.
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage), storage).wave, 6);
  assert.equal(loadCrucibleMeta(storage).resume, null);
  assert.equal(JSON.parse(bag.get(CRUCIBLE_RESUME_STORAGE_KEY)).savedAt, '2026-12-08T12:00:00.000Z');

  // The sim worker copied storage at boot: it never saw the small key, and the profile it reads
  // is the migrated one (resume already cleared). Its writes reach the shared bag.
  const bootBag = new Map(bag);
  const workerStorage = {
    getItem: (key) => (key === CRUCIBLE_RESUME_STORAGE_KEY ? null : (bootBag.has(key) ? bootBag.get(key) : null)),
    setItem: (key, value) => { bag.set(key, String(value)); },
    removeItem: (key) => { bag.delete(key); },
  };

  useCrucibleMetaClock(() => '2026-12-08T12:05:00.000Z');
  assert.ok(clearSwarmResume(workerStorage), 'the worker clear lands');
  const cleared = JSON.parse(bag.get(CRUCIBLE_RESUME_STORAGE_KEY));
  assert.equal(cleared.savedAt, '2026-12-08T12:05:00.000Z', 'stamped newer than the migration');
  assert.equal(cleared.data, null, 'the shared bag carries the cleared marker');
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage), storage), null, 'the door offers no resume');
  useCrucibleMetaStorage(null);
  useCrucibleMetaClock(null);
});
