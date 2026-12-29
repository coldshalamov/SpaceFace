import assert from 'node:assert/strict';
import test from 'node:test';

import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore, campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save as saveDefinition } from '../src/save/saveSystem.js';
import { ACHIEVEMENTS_STORAGE_KEY, parseAchievementBag } from '../src/systems/achievements.js';

function vec(x = 0, z = 0) {
  return {
    x, y: 0, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny || 0; this.z = nz; return this; },
    copy(other) { this.x = other.x || 0; this.y = other.y || 0; this.z = other.z || 0; return this; },
  };
}

function makeHarness({
  failFirstDeserialize = true,
  failEveryDeserialize = false,
  failNativeRestore = false,
  failRollbackSerialize = false,
  queueTransitionOnDeserialize = false,
} = {}) {
  const state = createGameState(73);
  state.mode = 'flight';
  state.save.currentSlot = 'original-slot';
  state.meta.playtimeS = 31;
  state.simTime = 31;
  state.tick = 1_860;
  state.world.currentSectorId = 'sector_helios_prime';
  state.economy.marker = 'original';

  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: vec(120, -35),
    vel: vec(8, -2),
    rot: 0.35,
    prevRot: 0.35,
    hull: 88,
    hullMax: 100,
    shield: 42,
    shieldMax: 50,
    cap: 12,
    capMax: 20,
    radius: 6,
    team: 0,
    factionId: 'faction_free',
    flags: {},
    data: {
      defId: 'ship_kestrel',
      weapons: [{ id: 'wpn_pulse_laser_s' }],
      fittings: [],
    },
  };
  state.playerId = player.id;
  state.nextEntityId = 2;
  state.entities.set(player.id, player);
  state.entityList.push(player);

  const events = [];
  let deserializeCalls = 0;
  let save;
  const economy = {
    serialize() {
      if (failRollbackSerialize && save && save._rollbackCaptureActive) {
        throw new Error('synthetic rollback snapshot failure');
      }
      return { marker: state.economy.marker };
    },
    deserialize(data) {
      deserializeCalls++;
      state.economy.marker = data && data.marker;
      if (queueTransitionOnDeserialize) {
        save.deferRunTransition(() => {
          state.fixtureRoute = 'newer-route';
          state.mode = 'loading';
          state.economy.marker = 'newer-route';
          return { route: 'newer-route' };
        });
      }
      if (failEveryDeserialize || (failFirstDeserialize && deserializeCalls === 1)) {
        throw new Error('synthetic economy restore failure');
      }
    },
  };
  let nativeRestoreCalls = 0;
  const physics = {
    completeRestore() {
      if (failNativeRestore && ++nativeRestoreCalls === 1) throw new Error('synthetic native restore failure');
    },
  };
  save = Object.create(saveDefinition);
  save.state = state;
  save.bus = { emit(name, payload = {}) { events.push({ name, payload }); } };
  save.registry = { get(name) { return name === 'economy' ? economy : name === 'physics' ? physics : null; } };
  save.helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const spawned = {
        ...spec,
        id,
        alive: spec.alive !== false,
        pos: vec(spec.pos && spec.pos.x, spec.pos && spec.pos.z),
        vel: vec(spec.vel && spec.vel.x, spec.vel && spec.vel.z),
        prevPos: vec(spec.pos && spec.pos.x, spec.pos && spec.pos.z),
        prevRot: Number.isFinite(spec.rot) ? spec.rot : 0,
        flags: { ...(spec.flags || {}) },
        data: spec.data || {},
      };
      state.entities.set(id, spawned);
      state.entityList.push(spawned);
      return spawned;
    },
    getEntity(id) { return state.entities.get(id); },
    player() { return state.entities.get(state.playerId); },
  };
  save._restoring = false;
  save._pendingRunTransition = null;
  save._restoreSequence = 0;
  save._runEpoch = 0;
  save._lastAutosaveAt = 0;
  save._lastAutosavePlaytime = 0;
  save._rollbackCaptureActive = false;
  save._rollbackInProgress = false;

  return {
    save,
    state,
    events,
    get deserializeCalls() { return deserializeCalls; },
  };
}

function targetEnvelope(harness) {
  const envelope = harness.save.serialize('target-slot');
  envelope.data.economy = { marker: 'target' };
  // The test exercises restore transactionality, not checksum rejection.
  delete envelope.checksum;
  return envelope;
}

function liveSnapshot(state) {
  const player = state.entities.get(state.playerId);
  return {
    mode: state.mode,
    simTime: state.simTime,
    tick: state.tick,
    currentSlot: state.save.currentSlot,
    economyMarker: state.economy.marker,
    player: {
      pos: { x: player.pos.x, z: player.pos.z },
      vel: { x: player.vel.x, z: player.vel.z },
      hull: player.hull,
      shield: player.shield,
      cap: player.cap,
    },
    entityIds: state.entityList.map((entity) => entity.id),
  };
}

test('mutating deserialize failure rolls back the target load and returns false', () => {
  const harness = makeHarness();
  const before = liveSnapshot(harness.state);
  const ok = harness.save.loadEnvelope(targetEnvelope(harness), 'target-slot');

  assert.equal(ok, false, 'a thrown restore must not report a target success');
  assert.deepEqual(liveSnapshot(harness.state), before, 'rollback must restore the prior live snapshot');
  assert.equal(harness.state.save.currentSlot, 'original-slot', 'rollback must preserve the prior slot');
  assert.equal(harness.save._restoring, false, 'restore ownership must settle after rollback');
  assert.equal(harness.save._rollbackInProgress, false, 'rollback guard must settle');
  assert.equal(harness.events.filter((event) => event.name === 'save:loaded' && event.payload.slot === 'target-slot').length, 0);
  const errors = harness.events.filter((event) => event.name === 'save:error');
  assert.equal(errors.length, 1, 'one truthful load error must be emitted');
  assert.deepEqual(errors[0].payload, {
    slot: 'target-slot',
    reason: 'load_failed',
    rollback: 'restored',
    error: 'synthetic economy restore failure',
    // SFQ-B228: the restore walk names the region whose deserialize threw.
    region: 'economy',
  });
});

async function installProfileStorage(t, h) {
  const { store } = await campaignStore(t);
  const profile = openPlayerProfile(store, 'test');
  await profile.ready;
  const bus = createBus();
  for (const name of ['save:error', 'save:loaded', 'save:restoreCommitted', 'save:profile-imported']) {
    bus.on(name, payload => h.events.push({ name, payload }));
  }
  h.save.init({ state: h.state, bus, registry: h.save.registry,
    helpers: { ...h.save.helpers, saveFileStore: store, playerProfile: profile } });
  t.after(() => profile.flush());
  return profile;
}

function importedEnvelope(harness) {
  const envelope = targetEnvelope(harness);
  envelope.profile = { achievements: {
    schemaVersion: 1,
    unlocked: { into_the_crucible: { at: '2026-06-01T00:00:00.000Z' } },
    counters: { kills: 37 },
  } };
  return envelope;
}

for (const lane of ['sync', 'async']) {
  const load = (h, env) => lane === 'sync'
    ? h.save.loadEnvelope(env, 'imported')
    : h.save.importString(JSON.stringify(env), 'imported');

  test(`${lane} import commits profile records after its world and stays additive on retry`, async t => {
    const h = makeHarness({ failFirstDeserialize: false });
    const values = await installProfileStorage(t, h);

    const envelope = importedEnvelope(h);
    assert.equal(await load(h, envelope), true, JSON.stringify(h.events.filter(e => e.name === 'save:error')));
    const first = parseAchievementBag(values.getItem(ACHIEVEMENTS_STORAGE_KEY));
    assert.ok(first.unlocked.into_the_crucible);
    assert.equal(first.counters.kills, 37);
    assert.equal(h.state.economy.marker, 'target');
    const names = h.events.map(row => row.name);
    assert.ok(names.indexOf('save:profile-imported') > names.indexOf('save:restoreCommitted'),
      'profile acceptance follows native world commit, not validation or save:loaded');
    assert.equal(await load(h, envelope), true);
    assert.deepEqual(parseAchievementBag(values.getItem(ACHIEVEMENTS_STORAGE_KEY)), first,
      'retry cannot multiply achievements or counters');
  });

  test(`${lane} failed native adoption rolls back world without importing profile records`, async t => {
    const h = makeHarness({ failFirstDeserialize: false, failNativeRestore: true });
    const values = await installProfileStorage(t, h);
    const priorBag = JSON.stringify({ schemaVersion: 1, unlocked: {}, counters: { kills: 5 } });
    values.setItem(ACHIEVEMENTS_STORAGE_KEY, priorBag);

    const before = liveSnapshot(h.state);
    assert.equal(await load(h, importedEnvelope(h)), false);
    assert.deepEqual(liveSnapshot(h.state), before);
    assert.equal(values.getItem(ACHIEVEMENTS_STORAGE_KEY), priorBag,
      'even a failure after save:loaded must not merge an uncommitted import');
    assert.equal(h.events.filter(row => row.name === 'save:profile-imported').length, 0);
    assert.equal(h.events.at(-1).payload.rollback, 'restored');
  });

  test(`${lane} import superseded by a queued route cannot publish medals afterward`, async t => {
    const h = makeHarness({ failFirstDeserialize: false, queueTransitionOnDeserialize: true });
    const values = await installProfileStorage(t, h);

    assert.equal(await load(h, importedEnvelope(h)), lane === 'sync',
      'direct slot supersession stays handled; the async import UI must not claim it imported');
    assert.equal(h.state.fixtureRoute, 'newer-route');
    assert.equal(values.getItem(ACHIEVEMENTS_STORAGE_KEY), null);
    assert.equal(h.events.filter(row => row.name === 'save:profile-imported').length, 0);
  });
}

test('rollback failure is fail-closed and does not recursively retry rollback', () => {
  const harness = makeHarness({ failEveryDeserialize: true });
  const ok = harness.save.loadEnvelope(targetEnvelope(harness), 'target-slot');

  assert.equal(ok, false);
  assert.equal(harness.deserializeCalls, 2, 'exactly one target attempt and one rollback attempt are allowed');
  assert.equal(harness.save._restoring, false, 'target and rollback restore ownership must settle');
  assert.equal(harness.save._rollbackInProgress, false, 'rollback guard must not remain armed');
  const errors = harness.events.filter((event) => event.name === 'save:error');
  assert.equal(errors.length, 1, 'rollback failure must still emit one error receipt');
  assert.deepEqual(errors[0].payload, {
    slot: 'target-slot',
    reason: 'load_failed',
    rollback: 'failed',
    error: 'synthetic economy restore failure',
    // SFQ-B228: the restore walk names the region whose deserialize threw.
    region: 'economy',
    rollbackError: 'synthetic economy restore failure',
  });
  assert.equal(harness.events.filter((event) => event.name === 'save:loaded').length, 0,
    'a failed target and failed rollback must not publish a loaded success');
});

test('a newer transition queued during restore error runs once and wins over rollback', () => {
  const harness = makeHarness({ queueTransitionOnDeserialize: true });
  let transitionRuns = 0;
  const originalDefer = harness.save.deferRunTransition.bind(harness.save);
  harness.save.deferRunTransition = (callback) => originalDefer(() => {
    transitionRuns++;
    return callback();
  });

  const before = liveSnapshot(harness.state);
  const ok = harness.save.loadEnvelope(targetEnvelope(harness), 'target-slot');

  // The destructive load did fail, but its error was superseded by a drained newer route, so
  // the request reports the supersession (true), not a load failure — the contract introduced
  // by 5672c0f1d ("there is no failure to report"). save:loaded for the dead target must still
  // never fire; that is asserted separately below.
  assert.equal(ok, true, 'a superseded failing restore reports the drained newer route');
  assert.equal(transitionRuns, 1, 'the newer queued transition must run exactly once');
  assert.equal(harness.state.fixtureRoute, 'newer-route', 'the newer route must remain authoritative');
  assert.equal(harness.state.mode, 'loading', 'the newer transition result must not be rolled back');
  assert.notEqual(harness.state.economy.marker, before.economyMarker,
    'the winning transition must not be replaced by the old live snapshot');
  assert.equal(harness.save._restoring, false, 'restore ownership must settle');
  assert.equal(harness.events.filter((event) => event.name === 'save:loaded' && event.payload.slot === 'target-slot').length, 0);
});

test('rollback serializer failure rejects before target deserialize or mutation', () => {
  const harness = makeHarness({ failRollbackSerialize: true });
  const before = liveSnapshot(harness.state);
  const ok = harness.save.loadEnvelope(targetEnvelope(harness), 'target-slot');

  assert.equal(ok, false, 'a missing rollback copy must reject the load');
  assert.equal(harness.deserializeCalls, 0, 'target deserialization must not begin');
  assert.deepEqual(liveSnapshot(harness.state), before, 'pre-destructive rejection must preserve live state');
  assert.equal(harness.save._rollbackCaptureActive, false, 'strict serializer mode must settle');
  const errors = harness.events.filter((event) => event.name === 'save:error');
  assert.equal(errors.length, 1, 'rollback preparation failure must emit one error receipt');
  assert.deepEqual(errors[0].payload, {
    slot: 'target-slot',
    reason: 'restore_prepare_failed',
    rollback: 'unavailable',
    // 5a5bd8803d3 keeps the serializer exception as the cause and reports the capture failure.
    error: 'Save section capture failed',
  });
});

// NXI-234: the load generation is captured when the async prepare starts — a load whose
// prepare completes after a newer run already committed is superseded at the destructive
// boundary and cannot overwrite it.
test('a late-completing load cannot overwrite a newer accepted run', async () => {
  const harness = makeHarness();
  // Warmup: the harness's first deserialize always throws, so this load exercises its
  // rollback and leaves the live world on marker 'original'.
  assert.equal(harness.save.loadEnvelope(targetEnvelope(harness), 'warm-slot'), false);
  assert.equal(harness.state.economy.marker, 'original');
  assert.equal(harness.deserializeCalls, 2, 'warmup is one failed target + one rollback');

  // Load A captures the generation while its async prepare is still in flight.
  const aSeq = harness.save._restoreSequence;

  // Load B is accepted later and commits its world first.
  const bEnvelope = targetEnvelope(harness);
  bEnvelope.data.economy = { marker: 'world-b' };
  assert.equal(harness.save.loadEnvelope(bEnvelope, 'b-slot'), true);
  assert.equal(harness.state.economy.marker, 'world-b');
  assert.ok(harness.save._restoreSequence > aSeq, 'committing B must advance the load generation');

  // A's stale completion reaches the destructive commit — superseded, and B survives.
  const aEnvelope = targetEnvelope(harness);
  aEnvelope.data.economy = { marker: 'world-a' };
  const preparedA = harness.save._prepareEnvelope(aEnvelope);
  assert.equal(preparedA.ok, true);
  const late = await harness.save._restorePreparedEnvelopeAsync(preparedA, 'a-slot', { acceptSeq: aSeq });
  assert.equal(late, true, 'a superseded load reports handled, not failed');
  assert.equal(harness.state.economy.marker, 'world-b', 'the newer run must survive the stale load');
  assert.equal(harness.state.save.currentSlot, 'b-slot');
  assert.equal(harness.deserializeCalls, 3, 'a superseded load never reaches deserialize');
  assert.equal(harness.events.filter((e) => e.name === 'save:error').length, 1,
    'supersession emits no error receipt (only the warmup failure is logged)');

  // Neighboring legitimate success: a request stamped with the current generation still loads.
  const preparedC = harness.save._prepareEnvelope(aEnvelope);
  const fresh = await harness.save._restorePreparedEnvelopeAsync(
    preparedC, 'a-slot', { acceptSeq: harness.save._restoreSequence });
  assert.equal(fresh, true);
  assert.equal(harness.state.economy.marker, 'world-a', 'a current-generation load still restores');
});

// D4 blocked/corrupt save integrity on actual temporary disk: a save blocked
// before its commit step must leave the previous valid slot readable and
// byte-identical; a corrupt envelope must leave live state and the disk slot
// untouched. Durable keys are explicit: credits, simTime clock, slot bytes.
async function listSlotFiles(root, dir = root, out = []) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) await listSlotFiles(root, p, out);
    else out.push(p.slice(root.length + 1));
  }
  return out;
}
async function quickSlotBytes(t, root) {
  const rel = (await listSlotFiles(root)).find(x => x.endsWith('quick.sfs'));
  assert.ok(rel, 'quick slot file exists on temporary disk');
  return { rel, bytes: await readFile(join(root, rel)) };
}
for (const step of ['write', 'verify']) {
  test(`D4 blocked save at ${step} leaves the previous slot byte-identical and readable`, async t => {
    const { save: saver, state, root, store } = await campaignFlight(t);
    assert.equal(await saver.saveAsync('quick'), true);
    const savedSimTime = state.simTime;
    assert.equal(state.player.credits, 2000);
    const { rel, bytes: before } = await quickSlotBytes(t, root);
    const host = createSaveFileHost(root, { afterStep(at) { if (at === step) throw new Error('injected interruption'); } });
    saver.helpers.saveFileStore = createSaveFileStore(host.request);
    state.player.credits = 9001;
    assert.equal(await saver.saveAsync('quick'), false, `save blocked at ${step} must report failure`);
    saver.helpers.saveFileStore = store;
    const after = await readFile(join(root, rel));
    assert.ok(before.equals(after),
      `D4 ${step}: previous slot byte-identical after blocked save (before=${before.length}B actual=${after.length}B)`);
    assert.equal((await listSlotFiles(root)).some(x => x.endsWith('.tmp')), false, 'no temp file left behind');
    state.player.credits = 0;
    state.simTime = savedSimTime + 500;
    assert.equal(await saver.load('latest'), true, 'previous slot still readable');
    assert.equal(state.player.credits, 2000, 'durable credits field=credits expected=2000');
    assert.equal(state.simTime, savedSimTime, 'durable clock field=simTime');
  });
}
test('D4 blocked save at backup leaves the previous slot byte-identical in .bak and readable', async t => {
  const { save: saver, state, root, store } = await campaignFlight(t);
  assert.equal(await saver.saveAsync('quick'), true);
  assert.equal(await saver.saveAsync('quick'), true, 'second completed save leaves a .bak');
  const { bytes: before } = await quickSlotBytes(t, root);
  const host = createSaveFileHost(root, { afterStep(at) { if (at === 'backup') throw new Error('injected interruption'); } });
  saver.helpers.saveFileStore = createSaveFileStore(host.request);
  state.player.credits = 9001;
  assert.equal(await saver.saveAsync('quick'), false, 'save blocked at backup must report failure');
  saver.helpers.saveFileStore = store;
  const bakRel = (await listSlotFiles(root)).find(x => x.endsWith('quick.bak'));
  assert.ok(bakRel, 'previous slot preserved as .bak');
  const bakBytes = await readFile(join(root, bakRel));
  assert.ok(before.equals(bakBytes),
    `D4 backup: previous slot byte-identical in .bak (before=${before.length}B actual=${bakBytes.length}B)`);
  state.player.credits = 0;
  assert.equal(await saver.load('latest'), true, 'previous slot still readable through the backup');
  assert.equal(state.player.credits, 2000, 'durable credits field=credits expected=2000');
});
test('D4 corrupt envelope load leaves live durable state and the disk slot untouched', async t => {
  const { save: saver, state, root } = await campaignFlight(t);
  assert.equal(await saver.saveAsync('quick'), true);
  const { rel, bytes: before } = await quickSlotBytes(t, root);
  const tampered = JSON.parse(JSON.stringify(saver.serialize('quick')));
  tampered.data.player.credits += 777; // stale checksum: a corrupt candidate
  state.player.credits = 424242;
  state.simTime = 999;
  assert.equal(saver.loadEnvelope(tampered, 'quick'), false, 'corrupt envelope must be rejected');
  assert.equal(state.player.credits, 424242, 'live credits untouched field=credits');
  assert.equal(state.simTime, 999, 'live clock untouched field=simTime');
  const after = await readFile(join(root, rel));
  assert.ok(before.equals(after),
    `D4 corrupt: disk slot byte-identical (before=${before.length}B actual=${after.length}B)`);
  assert.equal(await saver.load('latest'), true, 'disk slot still readable after the corrupt attempt');
  assert.equal(state.player.credits, 2000, 'durable credits field=credits expected=2000');
});
