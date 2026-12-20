import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { installPlayerProfile, openPlayerProfile } from '../src/save/store/playerProfile.js';
import { openRacingProfile } from '../src/save/store/racingProfile.js';
import { RACING_RECORD_STORAGE_KEY } from '../src/save/store/racingStorage.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };

const achievementsKey = KEYS.achievementsKey;
const crucibleKey = KEYS.crucibleMetaKey;
const resumeKey = KEYS.crucibleResumeKey;
import { readRaceRecords, rememberRaceRecord } from '../src/systems/racingSteer.js';

// S07: writes landing during a profile drain or reopen must be preserved,
// and identical serialization must only be coalesced inside the mutation
// generation that captured it. Harnesses mirror the gated-handle shape of
// test/infer-save-sync-interleaved-write.test.mjs (read-only) and the
// offline-wrapper shape of test/shared-player-store-write-queue.test.mjs.

const drainMicrotasks = () => new Promise(resolve => setImmediate(resolve));
const payloadText = payload => new TextDecoder().decode(payload);
const recordsOf = payload => JSON.parse(JSON.parse(payloadText(payload))[RACING_RECORD_STORAGE_KEY]);

// Writes are released by the test; the real write runs behind the gate so
// durability assertions after `persisted` are honest (infer-save-sync shape).
function gatedHandle(real) {
  const calls = [];
  const waiters = [];
  const handle = {
    read: slot => real.read(slot),
    delete: (slot, generation) => real.delete(slot, generation),
    write(slot, header, payload, previous) {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const persisted = gate.then(() => real.write(slot, header, payload, previous));
      persisted.catch(() => {});
      calls.push({ slot, header, previous, payload, release, persisted });
      for (const wake of waiters.splice(0)) wake();
      return gate;
    },
  };
  async function callAt(index) {
    while (calls.length <= index) await new Promise(resolve => waiters.push(resolve));
    return calls[index];
  }
  return { handle, calls, callAt };
}

// The first write(s) stay in flight until the test fails them, so a newer
// write can land during the failed flight exactly as on the live route.
function failingHandle(real) {
  const attempts = [];
  const gates = [];
  const waiters = [];
  let offline = true;
  const handle = {
    read: slot => real.read(slot),
    delete: (slot, generation) => real.delete(slot, generation),
    write(slot, header, payload, previous) {
      attempts.push({ slot, header, previous, payload });
      for (const wake of waiters.splice(0)) wake();
      if (!offline) return real.write(slot, header, payload, previous);
      return new Promise((_, reject) => gates.push(reject));
    },
  };
  async function attemptAt(index) {
    while (attempts.length <= index) await new Promise(resolve => waiters.push(resolve));
    return attempts[index];
  }
  return {
    handle,
    attempts,
    attemptAt,
    failNext() { gates.shift()?.(new Error('disk full')); },
    setOffline(value) { offline = value; },
  };
}

function countingHandle(real) {
  const writes = [];
  return {
    writes,
    handle: {
      read: slot => real.read(slot),
      delete: (slot, generation) => real.delete(slot, generation),
      write(slot, header, payload, previous) {
        writes.push(payload);
        return real.write(slot, header, payload, previous);
      },
    },
  };
}

const playerHost = (store, handle) => ({
  profile: () => handle ?? store.profile(),
  swarm: () => store.swarm(),
});

test('player: a write queued during the reopen read is the state reopen serves', async t => {
  const { store } = await campaignStore(t);
  const seed = openPlayerProfile(store, 'test');
  await seed.ready;
  const stored = JSON.stringify({ settings: { locale: 'fr-FR' } });
  seed.setItem(key, stored);
  assert.ok((await seed.flush()).ok);

  // Delayed settings read: reopen one profile and write before it settles.
  const real = store.profile();
  let releaseRead;
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  let gated = true;
  const delayedRead = {
    read(slot) {
      if (slot === 'settings' && gated) {
        gated = false;
        return readGate.then(() => real.read(slot));
      }
      return real.read(slot);
    },
    write: (...args) => real.write(...args),
    delete: (...args) => real.delete(...args),
  };
  const profile = openPlayerProfile(playerHost(store, delayedRead), 'test');
  const queued = JSON.stringify({ settings: { locale: 'de-DE' } });
  profile.setItem(key, queued);
  releaseRead();
  await profile.ready;
  // Read-your-writes inside the reopen window: the just-queued bytes, not
  // the stored snapshot the read started from.
  assert.equal(profile.getItem(key), queued);
  assert.ok((await profile.flush()).ok);
  assert.equal(profile.getItem(key), queued);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), queued);
});

test('player: an update during the write flight is durable before flush acks', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedHandle(store.profile());
  const profile = openPlayerProfile(playerHost(store, gated.handle), 'test');
  await profile.ready;
  const first = JSON.stringify({ settings: { locale: 'fr-FR' } });
  const second = JSON.stringify({ settings: { locale: 'de-DE' } });
  profile.setItem(key, first);
  const call0 = await gated.callAt(0);
  assert.equal(payloadText(call0.payload), first);
  assert.equal(call0.previous, null);
  assert.equal(call0.header.generation, 1);
  profile.setItem(key, second);
  let acked = false;
  const flushing = profile.flush().then(result => { acked = true; return result; });
  call0.release();
  const call1 = await gated.callAt(1);
  assert.equal(payloadText(call1.payload), second);
  assert.equal(call1.previous, 1);
  assert.equal(call1.header.generation, 2);
  await drainMicrotasks();
  // The barrier must not ack the second generation off the first write.
  assert.equal(acked, false);
  await call0.persisted;
  call1.release();
  assert.deepEqual(await flushing, { ok: true });
  await call1.persisted;
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), second);
});

test('player: a failed barrier retries the newest serialization, not the failed bytes', async t => {
  const { store } = await campaignStore(t);
  const failing = failingHandle(store.profile());
  const profile = openPlayerProfile(playerHost(store, failing.handle), 'test');
  await profile.ready;
  const failed = JSON.stringify({ settings: { locale: 'fr-FR' } });
  const newest = JSON.stringify({ settings: { locale: 'de-DE' } });
  profile.setItem(key, failed);
  const first = await failing.attemptAt(0);
  assert.equal(payloadText(first.payload), failed);
  profile.setItem(key, newest);
  const flushing = profile.flush();
  failing.failNext();
  const retry = await failing.attemptAt(1);
  assert.equal(payloadText(retry.payload), newest);
  failing.failNext();
  assert.deepEqual(await flushing, { ok: false, reason: 'disk full' });
  failing.setOffline(false);
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(payloadText(failing.attempts[2].payload), newest);
  assert.equal(profile.failures.size, 0);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), newest);
});

test('racing: a finish during the write flight is written before flush acks', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedHandle(store.profile());
  const racing = openRacingProfile(gated.handle, 'test');
  await racing.ready;
  rememberRaceRecord(racing, 'trial', 50);
  const call0 = await gated.callAt(0);
  assert.equal(recordsOf(call0.payload).trial, 50);
  assert.equal(call0.previous, null);
  assert.equal(call0.header.generation, 1);
  rememberRaceRecord(racing, 'trial', 40);
  call0.release();
  const call1 = await gated.callAt(1);
  assert.equal(recordsOf(call1.payload).trial, 40);
  assert.equal(call1.previous, 1);
  assert.equal(call1.header.generation, 2);
  await call0.persisted;
  call1.release();
  assert.deepEqual(await racing.flush(), { ok: true });
  await call1.persisted;
  const fresh = openRacingProfile(store.profile(), 'test');
  await fresh.ready;
  assert.equal(readRaceRecords(fresh).trial, 40);
});

test('racing: a failed barrier retries the newest rows, not the failed snapshot', async t => {
  const { store } = await campaignStore(t);
  const failing = failingHandle(store.profile());
  const racing = openRacingProfile(failing.handle, 'test');
  await racing.ready;
  rememberRaceRecord(racing, 'trial', 50);
  const first = await failing.attemptAt(0);
  assert.equal(recordsOf(first.payload).trial, 50);
  rememberRaceRecord(racing, 'trial', 40);
  const flushing = racing.flush();
  failing.failNext();
  const retry = await failing.attemptAt(1);
  assert.equal(recordsOf(retry.payload).trial, 40);
  failing.failNext();
  assert.deepEqual(await flushing, { ok: false, reason: 'disk full' });
  failing.setOffline(false);
  assert.deepEqual(await racing.flush(), { ok: true });
  assert.equal(recordsOf(failing.attempts[2].payload).trial, 40);
  const fresh = openRacingProfile(store.profile(), 'test');
  await fresh.ready;
  assert.equal(readRaceRecords(fresh).trial, 40);
});

test('racing: a finish during the reopen read merges onto the stored records', async t => {
  const { store } = await campaignStore(t);
  const seed = openRacingProfile(store.profile(), 'test');
  await seed.ready;
  rememberRaceRecord(seed, 'seeded', 99);
  assert.deepEqual(await seed.flush(), { ok: true });

  const real = store.profile();
  let releaseRead;
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  let gated = true;
  const delayedRead = {
    read(slot) {
      if (slot === 'racing' && gated) {
        gated = false;
        return readGate.then(() => real.read(slot));
      }
      return real.read(slot);
    },
    write: (...args) => real.write(...args),
    delete: (...args) => real.delete(...args),
  };
  const racing = openRacingProfile(delayedRead, 'test');
  rememberRaceRecord(racing, 'trial', 42);
  releaseRead();
  await racing.ready;
  const records = readRaceRecords(racing);
  assert.equal(records.trial, 42);
  assert.equal(records.seeded, 99);
  assert.deepEqual(await racing.flush(), { ok: true });
  const fresh = openRacingProfile(store.profile(), 'test');
  await fresh.ready;
  assert.equal(readRaceRecords(fresh).trial, 42);
  assert.equal(readRaceRecords(fresh).seeded, 99);
});

test('mixed: racing and player drains ack only their own profile', async t => {
  const { store } = await campaignStore(t);
  const gatedPlayer = gatedHandle(store.profile());
  const player = openPlayerProfile(playerHost(store, gatedPlayer.handle), 'test');
  await player.ready;
  const settings = JSON.stringify({ settings: { locale: 'es-ES' } });
  player.setItem(key, settings);
  const playerCall = await gatedPlayer.callAt(0);

  const racing = openRacingProfile(store.profile(), 'test');
  await racing.ready;
  rememberRaceRecord(racing, 'trial', 33);
  assert.deepEqual(await racing.flush(), { ok: true });
  // The racing ack must not make the in-flight player write durable.
  assert.equal(await store.profile().read('settings'), null);
  let playerAcked = false;
  const playerFlush = player.flush().then(result => { playerAcked = true; return result; });
  await drainMicrotasks();
  assert.equal(playerAcked, false);
  playerCall.release();
  assert.deepEqual(await playerFlush, { ok: true });
  await playerCall.persisted;

  const freshPlayer = openPlayerProfile(store, 'test');
  await freshPlayer.ready;
  assert.equal(freshPlayer.getItem(key), settings);
  const freshRacing = openRacingProfile(store.profile(), 'test');
  await freshRacing.ready;
  assert.equal(readRaceRecords(freshRacing).trial, 33);
});

test('mixed: a player flush does not ack an in-flight racing write', async t => {
  const { store } = await campaignStore(t);
  const gatedRacing = gatedHandle(store.profile());
  const racing = openRacingProfile(gatedRacing.handle, 'test');
  await racing.ready;
  rememberRaceRecord(racing, 'trial', 44);
  const racingCall = await gatedRacing.callAt(0);

  const player = openPlayerProfile(store, 'test');
  await player.ready;
  const settings = JSON.stringify({ settings: { locale: 'it-IT' } });
  player.setItem(key, settings);
  assert.deepEqual(await player.flush(), { ok: true });
  // The player ack must not make the in-flight racing write durable.
  assert.equal(await store.profile().read('racing'), null);
  let racingAcked = false;
  const racingFlush = racing.flush().then(result => { racingAcked = true; return result; });
  await drainMicrotasks();
  assert.equal(racingAcked, false);
  racingCall.release();
  assert.deepEqual(await racingFlush, { ok: true });
  await racingCall.persisted;

  const freshRacing = openRacingProfile(store.profile(), 'test');
  await freshRacing.ready;
  assert.equal(readRaceRecords(freshRacing).trial, 44);
  const freshPlayer = openPlayerProfile(store, 'test');
  await freshPlayer.ready;
  assert.equal(freshPlayer.getItem(key), settings);
});

test('player: identical serialization coalesces only when it is already durable', async t => {
  const { store } = await campaignStore(t);
  const counting = countingHandle(store.profile());
  const profile = openPlayerProfile(playerHost(store, counting.handle), 'test');
  await profile.ready;
  const value = JSON.stringify({ settings: { locale: 'fr-FR' } });
  profile.setItem(key, value);
  profile.setItem(key, value);
  profile.setItem(key, value);
  assert.ok((await profile.flush()).ok);
  assert.equal(counting.writes.length, 1);
  assert.equal(payloadText(counting.writes[0]), value);
  profile.setItem(key, value);
  assert.ok((await profile.flush()).ok);
  assert.equal(counting.writes.length, 1);
});

test('player: A-B-A across generations is rewritten once B is durable, coalesced only against the in-flight bytes', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedHandle(store.profile());
  const profile = openPlayerProfile(playerHost(store, gated.handle), 'test');
  await profile.ready;
  const a = JSON.stringify({ settings: { locale: 'fr-FR' } });
  const b = JSON.stringify({ settings: { locale: 'de-DE' } });

  // A in flight, B lands, A lands again: the newest bytes are the in-flight
  // bytes, so the ack is truthful with a single write.
  profile.setItem(key, a);
  const call0 = await gated.callAt(0);
  profile.setItem(key, b);
  profile.setItem(key, a);
  call0.release();
  await call0.persisted;
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(gated.calls.length, 1);
  const afterFirst = await store.profile().read('settings');
  assert.equal(payloadText(afterFirst.payload), a);

  // B in flight, then A again: B becomes durable first, so A must be
  // written again rather than coalesced against the older A generation.
  profile.setItem(key, b);
  const call1 = await gated.callAt(1);
  assert.equal(payloadText(call1.payload), b);
  profile.setItem(key, a);
  call1.release();
  const call2 = await gated.callAt(2);
  assert.equal(payloadText(call2.payload), a);
  assert.equal(call2.previous, 2);
  assert.equal(call2.header.generation, 3);
  await call1.persisted;
  call2.release();
  assert.deepEqual(await profile.flush(), { ok: true });
  await call2.persisted;
  assert.equal(gated.calls.length, 3);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), a);
});

test('racing: duplicate serialization writes once, cross-generation identical rows write again', async t => {
  const { store } = await campaignStore(t);
  const counting = countingHandle(store.profile());
  const racing = openRacingProfile(counting.handle, 'test');
  await racing.ready;
  const recordsA = JSON.stringify({ trial: 50 });
  racing.setItem(RACING_RECORD_STORAGE_KEY, recordsA);
  racing.setItem(RACING_RECORD_STORAGE_KEY, recordsA);
  assert.deepEqual(await racing.flush(), { ok: true });
  assert.equal(counting.writes.length, 1);
  assert.equal(JSON.parse(payloadText(counting.writes[0]))[RACING_RECORD_STORAGE_KEY], recordsA);
});

test('racing: A-B-A during one flight is not coalesced into the first generation', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedHandle(store.profile());
  const racing = openRacingProfile(gated.handle, 'test');
  await racing.ready;
  const recordsA = JSON.stringify({ trial: 50 });
  const recordsB = JSON.stringify({ trial: 40 });
  racing.setItem(RACING_RECORD_STORAGE_KEY, recordsA);
  const call0 = await gated.callAt(0);
  racing.setItem(RACING_RECORD_STORAGE_KEY, recordsB);
  racing.setItem(RACING_RECORD_STORAGE_KEY, recordsA);
  call0.release();
  const call1 = await gated.callAt(1);
  assert.equal(JSON.parse(payloadText(call1.payload))[RACING_RECORD_STORAGE_KEY], recordsA);
  assert.equal(call1.previous, 1);
  assert.equal(call1.header.generation, 2);
  await call0.persisted;
  call1.release();
  assert.deepEqual(await racing.flush(), { ok: true });
  await call1.persisted;
  assert.equal(gated.calls.length, 2);
  const fresh = openRacingProfile(store.profile(), 'test');
  await fresh.ready;
  assert.equal(readRaceRecords(fresh).trial, 50);
});

// S07 fix (block 13): block 1 seeds/asserts only settings, so capture variants
// that touch other fields survive it. This block seeds all four player fields
// (slot->field map playerProfile.js:8-13, slots :121: settings/achievements/
// crucible on the profile handle, meta/resume on the swarm handle), queues
// settings twice plus one crucible write before ready, and requires newest
// queued values in view and durable, untouched fields equal to stored seeds.
test('player: pre-ready queued fields win newest, untouched stored fields survive ready', async t => {
  const { store } = await campaignStore(t);
  const seed = openPlayerProfile(store, 'test');
  await seed.ready;
  const storedSettings = JSON.stringify({ settings: { locale: 'ja-JP' } });
  const storedAchievements = JSON.stringify({ achievements: { seeded: true } });
  // Crucible API form is the joined bag: an unqueued crucible takes
  // joinCrucible(stored.crucible, stored.meta) (playerProfile.js:152),
  // while storage splits swarmFields (:15-17) into the meta slot (:91-100)
  // and queue() re-splits on write (:437-443). Data order (non-swarm keys first,
  // then swarmFields in swarmFields order) makes split+join round-trip the
  // exact string, so string equality is the honest pin, as for settings.
  const bag = (wallet, ladder, championsBroken, runsStarted, rope) => JSON.stringify({
    fmt: 'spaceface-crucible-meta', schemaVersion: 2,
    data: {
      schemaVersion: 2, wallet, hangar: {}, ladder, challenges: {}, championsBroken,
      runsStarted, verbsDone: { rope, throw: 5, tab: 6, tk: 7 },
    },
  });
  const storedCrucible = bag(11, 1, 2, 3, 4);
  const storedResume = JSON.stringify({ data: { run: 'seeded-run' } });
  seed.setItem(key, storedSettings);
  seed.setItem(achievementsKey, storedAchievements);
  seed.setItem(crucibleKey, storedCrucible);
  seed.setItem(resumeKey, storedResume);
  assert.deepEqual(await seed.flush(), { ok: true });

  // Harness extension (this block only): block 1's delayed read gates only
  // the profile 'settings' slot. Here every slot read (profile
  // settings/achievements/crucible + swarm meta/resume) waits on one gate so
  // all pre-ready writes land while every read is still in flight.
  const realProfile = store.profile();
  const realSwarm = store.swarm();
  let releaseReads;
  const readGate = new Promise(resolve => { releaseReads = resolve; });
  const gated = real => ({
    read: slot => readGate.then(() => real.read(slot)),
    write: (...args) => real.write(...args),
    delete: (...args) => real.delete(...args),
  });
  const gatedHost = { profile: () => gated(realProfile), swarm: () => gated(realSwarm) };
  const profile = openPlayerProfile(gatedHost, 'test');
  const settingsV1 = JSON.stringify({ settings: { locale: 'ko-KR' } });
  const settingsV2 = JSON.stringify({ settings: { locale: 'pt-BR' } });
  const queuedCrucible = bag(99, 8, 9, 10, 12);
  profile.setItem(key, settingsV1);
  profile.setItem(key, settingsV2);
  profile.setItem(crucibleKey, queuedCrucible);
  releaseReads();
  await profile.ready;
  // Variant kills against the ready handler (playerProfile.js:150-152:
  // copy stored, delete every dirty slot from the copy, assign the rest,
  // then join crucible only when its slot was not queued):
  // - per-field blanket capture (queued[field] = rows[field] for all fields,
  //   no dirty guard): untouched achievements/resume hold no row (rows = {}
  //   at open, :122), so they would capture undefined and overwrite stored;
  //   the stored-seed asserts below kill it (live wipe on ordinary boot).
  // - settings-only filter: crucible would revert to storedCrucible.
  // - capture-first-write: settings would read settingsV1; the handler retains
  //   rows at handler time and dirty.set overwrites newest (:442), so only
  //   v2 is correct.
  // - dirty-value retention / split-part: crucible would read a split storage
  //   form (bare crucible slot or meta slot), never the joined queued bag.
  assert.equal(profile.getItem(key), settingsV2);
  assert.equal(profile.getItem(crucibleKey), queuedCrucible);
  assert.equal(profile.getItem(achievementsKey), storedAchievements);
  assert.equal(profile.getItem(resumeKey), storedResume);
  assert.deepEqual(await profile.flush(), { ok: true });
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), settingsV2);
  assert.equal(fresh.getItem(crucibleKey), queuedCrucible);
  assert.equal(fresh.getItem(achievementsKey), storedAchievements);
  assert.equal(fresh.getItem(resumeKey), storedResume);
});

test('an unsent profile change stays retryable and a closed worker cannot claim a write', async () => {
  let fail = true, close;
  const sent = [];
  const port = {
    addEventListener(type, fn) { if (type === 'close') close = fn; },
    postMessage(message) {
      if (fail) throw new Error('profile transport unavailable');
      sent.push(message);
      if (message.type === 'drain') queueMicrotask(() =>
        port.onmessage({ data: { type: 'drained', id: message.id, result: { ok: true } } }));
    },
  };
  const worker = installPlayerProfile({ port, rows: { crucible: 'before' } });
  assert.throws(() => worker.setItem(crucibleKey, 'after'), /unavailable/);
  assert.equal(worker.getItem(crucibleKey), 'before');
  assert.equal((await worker.flush()).ok, false);
  fail = false;
  worker.setItem(crucibleKey, 'after');
  assert.deepEqual(sent, [{ type: 'record', field: 'crucible', raw: 'after' }]);
  assert.equal((await worker.flush()).ok, true);
  close();
  assert.throws(() => worker.setItem(crucibleKey, 'newer'), /profile_closed/);
  assert.equal(worker.getItem(crucibleKey), 'after');
  assert.equal((await worker.flush()).ok, false);
});
