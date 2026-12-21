import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { session } from './helpers/continueFlight.mjs';
import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { campaignFlight, campaignStore } from './helpers/campaignStore.mjs';
import { pinSaveRevision, resolvePinnedSaveRevision } from '../src/save/store/saveFileStore.js';
import { fnv1a } from '../src/save/checksum.js';

const raw = readFileSync(new URL('./fixtures/saves/continue-v27-tether.json', import.meta.url), 'utf8');
for (const outcome of ['complete', 'superseded', 'lost pilot']) {
  test('Continue after delayed native tow restoration • ' + outcome, async t => {
    const h = await session();
    t.after(() => h.dispose());
    const { state, owner, sim, saver } = h;
    const actions = [], commits = [], errors = [];
    const prepared = await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION);
    assert.equal(prepared.ok, true);
    const token = createRunTransitionGuard().begin('load');
    saver.helpers = {
      ...saver.helpers,
      beginLoadedGameTransition() { actions.push('reserve'); return token; },
      finalizeLoadedGame(args) { actions.push(args.transitionToken === token ? 'finalize' : 'wrong token'); },
    };
    sim.bus.on('save:loaded', () => actions.push('loaded'));
    sim.bus.on('save:restoreCommitted', e => {
      actions.push('commit');
      const pilot = state.entities.get(state.playerId);
      const target = state.entities.get(state.player.tether.targetId);
      commits.push({ ...e, pilotLive: owner._sg02.records.get(pilot.id)?.body.isValid(),
        targetLive: owner._sg02.records.get(target.id)?.body.isValid(),
        tow: target.data.fixtureMarker, mode: state.mode });
    });
    sim.bus.on('save:error', e => errors.push(e));
    const complete = owner.completeRestoreSteps;
    let first = true;
    owner.completeRestoreSteps = function* (...args) {
      if (!first) return yield* complete.apply(this, args);
      first = false;
      actions.push('adopting');
      yield 'waiting-for-native-world';
      const result = yield* complete.apply(this, args);
      actions.push('adopted');
      if (outcome === 'superseded') saver.deferRunTransition(() => actions.push('new route'));
      if (outcome === 'lost pilot') state.entities.get(state.playerId).pos.x = NaN;
      return result;
    };
    const ok = await saver._restorePreparedEnvelopeAsync(saver._prepareEnvelope(prepared.env), 'fixture');
    assert.deepEqual(actions.slice(0, 4), ['reserve', 'loaded', 'adopting', 'adopted']);
    if (outcome === 'complete') {
      assert.equal(ok, true);
      assert.deepEqual(actions.slice(4), ['commit', 'finalize']);
      assert.equal(commits.length, 1);
      const c = commits[0];
      assert.equal(c.mode, 'loading');
      assert.ok(c.pilotLive && c.targetLive);
      assert.equal(c.tow, 'continue-crate');
      assert.notDeepEqual(c.restoredMotion.pos, { x: 0, z: 0 });
      const { x, z } = state.entities.get(state.playerId).pos;
      assert.deepEqual(c.restoredMotion.pos, { x, z });
    } else {
      assert.equal(commits.length, 0);
      assert.deepEqual(actions.slice(4), outcome === 'superseded' ? ['new route'] : ['loaded']);
      if (outcome === 'lost pilot') {
        assert.equal(ok, false);
        assert.equal(errors.at(-1).rollback, 'restored');
        assert.equal(state.mode, 'flight');
        assert.equal(state.entities.get(state.playerId).pos.x, -200);
      }
    }
  });
}

test('LIFE-34: a staged Continue pins its save revision and refuses the next autosave revision', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign('life34pin');
  const header = generation => ({
    kind: 'campaign', campaignId: 'life34pin', gameVersion: 'test', schema: 1,
    savedAt: '2026-12-20T00:00:00Z', generation, playtime: 0, card: { name: 'Pilot' },
  });
  const payload = value => new TextEncoder().encode(JSON.stringify(value));

  await handle.write('quick', header(1), payload({ rev: 1 }));
  const pin = await pinSaveRevision(handle, 'quick');
  assert.deepEqual({ ...pin }, { slot: 'quick', present: true, generation: 1, recovery: false });
  const resolved = await resolvePinnedSaveRevision(handle, pin);
  assert.equal(resolved.header.generation, 1);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(resolved.payload)), { rev: 1 });

  // A concurrent autosave moves the slot to generation 2: the staged
  // candidate must refuse instead of loading bytes it never opened.
  await handle.write('quick', header(2), payload({ rev: 2 }));
  await assert.rejects(resolvePinnedSaveRevision(handle, pin), /Save revision changed/);
  const freshPin = await pinSaveRevision(handle, 'quick');
  assert.equal((await resolvePinnedSaveRevision(handle, freshPin)).header.generation, 2);

  // An absent slot pins to no revision and resolves absent until one lands.
  const absent = await pinSaveRevision(handle, 'manual-1');
  assert.deepEqual({ ...absent }, { slot: 'manual-1', present: false, generation: null, recovery: false });
  assert.equal(await resolvePinnedSaveRevision(handle, absent), null);
  await handle.write('manual-1', header(1), payload({ rev: 1 }));
  await assert.rejects(resolvePinnedSaveRevision(handle, absent), /Save revision changed/);

  // LIFE-34B: absent and present-but-null-generation are distinct states.
  // The current SFS codec validates generation on write and read alike, so
  // a legacy null-generation header reaches the pin surface only as an
  // already-decoded handle row; exercise that seam directly. It pins
  // present:true, resolves while unchanged, refuses once gone, and refuses
  // behind an absent pin.
  let legacyRow = { header: { generation: undefined }, payload: payload({ rev: 9 }), recovery: false };
  const legacyHandle = { read: async () => legacyRow };
  const legacy = await pinSaveRevision(legacyHandle, 'manual-9');
  assert.deepEqual({ ...legacy }, { slot: 'manual-9', present: true, generation: null, recovery: false });
  assert.equal((await resolvePinnedSaveRevision(legacyHandle, legacy)).header.generation ?? null, null);
  legacyRow = null;
  await assert.rejects(resolvePinnedSaveRevision(legacyHandle, legacy), /Save revision changed/);
  legacyRow = { header: { generation: undefined }, payload: payload({ rev: 10 }), recovery: false };
  const absentLegacy = await pinSaveRevision({ read: async () => null }, 'manual-10');
  await assert.rejects(resolvePinnedSaveRevision(legacyHandle, absentLegacy), /Save revision changed/,
    'a null-generation file appearing behind an absent pin refuses, never resolves');
});

test('LIFE-34B: Continue racing an autosave loads the pinned revision or refuses, never the newer one', async t => {
  const { save, state, events, store } = await campaignFlight(t);
  state.player.credits = state.economy.credits = 4242;
  assert.equal(await save.saveAsync('quick'), true);
  const campaignId = save._campaignId;
  const handle = store.campaign(campaignId);
  const key = campaignId + ':quick';
  assert.equal((await save.listSlots())[key].generation, 1);
  const env2 = JSON.parse(new TextDecoder().decode((await handle.read('quick')).payload));
  assert.equal(typeof env2.data.player.credits, 'number');
  env2.data.player.credits = 7777;
  env2.checksum = fnv1a(JSON.stringify(env2.data));
  const header2 = { kind: 'campaign', campaignId, gameVersion: 'test', schema: env2.version,
    savedAt: env2.savedAt, playtime: env2.playtimeS || 0, generation: 2, card: { name: 'Pilot' } };
  const payload2 = new TextEncoder().encode(JSON.stringify(env2));
  const loadedCredits = () => events.filter(e => e.name === 'save:loaded').at(-1)?.payload.restoredEconomy?.credits;

  // Untouched attempt: the pinned revision loads exactly.
  state.player.credits = state.economy.credits = 9999;
  events.length = 0;
  assert.equal(await save.loadAsync('latest'), true, 'pinned revision loads');
  assert.equal(loadedCredits(), 4242);

  // Racing autosave: generation 2 lands after slot selection (the pin mint)
  // and before restore opens. The attempt refuses; the live world is intact.
  state.player.credits = state.economy.credits = 9999;
  events.length = 0;
  const entitiesBefore = state.entities;
  const modeBefore = state.mode;
  const seqBefore = save._restoreSequence;
  const originalList = save.listSlots;
  let injected = false;
  save.listSlots = async function (...args) {
    const cards = await originalList.apply(this, args);
    if (!injected) {
      injected = true;
      await handle.write('quick', header2, payload2);
    }
    return cards;
  };
  t.after(() => { delete save.listSlots; });
  assert.equal(await save.loadAsync('latest'), false, 'a moved slot refuses the attempt');
  assert.equal(injected, true, 'the autosave landed inside the attempt window');
  assert.equal(events.filter(e => e.name === 'save:loaded').length, 0, 'no newer revision loaded');
  const refusal = events.filter(e => e.name === 'save:error').at(-1);
  assert.equal(refusal?.payload.reason, 'save_changed');
  assert.ok(String(refusal?.payload.slot).endsWith('quick'));
  assert.equal(state.entities, entitiesBefore, 'old world intact on refusal');
  assert.equal(state.mode, modeBefore);
  assert.equal(state.player.credits, 9999);
  assert.equal(save._restoreSequence, seqBefore, 'restore never opened behind the refusal');

  // The successor attempt pins the moved revision and loads exactly it.
  delete save.listSlots;
  events.length = 0;
  assert.equal(await save.loadAsync('latest'), true, 'successor attempt loads the new revision');
  assert.equal(loadedCredits(), 7777);
  assert.equal((await save.listSlots())[key].generation, 2);
});

test('exit disarms late worker success or failure before the next Continue', () => {
  const bus = createBus(), actions = [], guard = createRunTransitionGuard();
  const { track, take } = installWorkerContinueTransition(bus, {
    workerActive: () => true, isCurrent: guard.isCurrent,
    finalize: e => actions.push(e.slot),
  });
  installGameStartRecovery(bus, { workerContinue: { take }, failRestore: () => actions.push('failed'),
  });
  const first = guard.begin('load');
  track(first);
  bus.emit('game:exitToMenu');
  bus.emit('save:restoreCommitted', { continueAdmission: first.generation, slot: 'stale' });
  bus.emit('save:error', { continueAdmission: first.generation });
  const retry = guard.begin('load');
  track(retry);
  bus.emit('save:restoreCommitted', { continueAdmission: retry.generation, slot: 'retry' });
  assert.deepEqual(actions, ['retry']);
});

import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createContinueAdmissionGate } from '../src/runtime/laneSimulationService.js';
import { createLoadSession } from '../src/core/loadSession.js';
import { createSimEventRing } from '../src/core/simEventRing.js';
import { createLeanTurnPublisher } from '../src/core/leanTurnPublish.js';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { createSimLaneJournal } from '../src/core/simLaneJournal.js';
import { applySpawnInfos } from '../src/sim/runtime/simReadModel.js';
// LIFE-35B: real-lane staged Continue. Both generations are real buildLane
// lanes (createSimLaneRuntime) over fake transports; the reserve shim below
// replicates main.js's reserveWorkerContinueTransition contract (the one
// main-owned seam) while track/take/finalize gating is the REAL
// workerContinueTransition installed against the real host.
import { createSimLaneRuntime, resolveSimLaneFlags } from '../src/core/simLaneMain.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { laneCommandSink } from '../src/core/simLaneCommands.js';
import { createRenderTableWriter } from '../src/core/renderTable.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';

test('LIFE-35: a ready picture waits for its durable turn and epoch, rejects old loaded and publishes once', t => {
  const guard = createRunTransitionGuard(), host = new SimWorkerHost(), bus = createBus();
  const seen = [], inits = [];
  const channelFactory = () => ({
    post(msg) { if (msg.kind === 'init') inits.push(msg); },
    onMessage() {}, onError() {}, terminate() {},
  });
  const a = host.start({ channelFactory });
  a.post({ kind: 'init', seq: 'title' });
  const previous = { entities: new Map(), world: { currentSectorId: 'old' } };
  const state = { ...previous, render: {}, contextRestoreSeq: 4 };
  const facade = host.adopt({}, () => ({
    incarnation: a.incarnation, journal: {}, close: () => a.terminate(),
    runner: { isClosed: () => a.closed, freezeForCandidate() {}, resumeFromCandidate() {}, frame: () => previous },
  }));
  t.after(() => host.dispose());
  const token = guard.begin('load');
  const b = host.stageCandidate({ channelFactory }, 'continue');
  b.post({ kind: 'init', seq: 'title' });
  const projection = b.projection;
  const ready = { ...inits[1], kind: 'ready' };
  let arrivals = 0;
  b.onMessage(() => arrivals++);
  b.receive({ ...inits[0], kind: 'ready' });
  assert.equal(arrivals, 0);
  b.receive(ready);
  b.receive(ready);
  assert.equal(arrivals, 1);
  const journal = createSimLaneJournal();
  t.after(() => journal.close());
  const { producer, consumer } = createSimEventRing({ shared: true });
  const writer = createLeanTurnPublisher(producer);
  const reader = createLeanTransport({ consumer, journal, entities: projection.model.entities, lane: {
    lifecycleGeneration: () => 0, applyOpen() {}, applyPost() {}, closeTurn() {}, pushCompletedTick() {},
    reconcile() {}, applySpawnInfo(info) { applySpawnInfos(projection.model, [info]); },
    applyPre(d) { projection.stageDomains(d.domainUpdates); },
  } });
  const pilot = { id: 9, occupantGeneration: 7 };
  const restored = { tick: 120, playerId: pilot.id, entities: new Map([[pilot.id, pilot]]),
    world: { currentSectorId: 'sector_pallas_drift', enterSerial: 3 } };
  const gate = createContinueAdmissionGate();
  const selected = { slot: 'quick', restoredMotion: { tick: restored.tick } };
  assert.ok(gate.begin(token.generation, selected.slot));
  const loaded = init => ({ ...init, slot: selected.slot, continueAdmission: gate.receiptAdmission('save:loaded', selected, 1) });
  const session = createLoadSession({ generation: token.generation });
  const key = { generation: token.generation, arrival: restored.world.currentSectorId, contextEpoch: state.contextRestoreSeq };
  const assets = session.beginRequirement({ ...key, units: [{ id: 'sector' }] });
  const off = assets.subscribe(() => {});
  t.after(off);
  assets.freeze();
  assets.completeUnit('sector', key);
  assets.markAttached(key);
  assets.noteGpuReceipt(key);
  const turn = writer.publish({ stateTick: restored.tick,
    spawnInfos: [{ entityId: pilot.id, occupantGeneration: pilot.occupantGeneration, type: 'ship' }],
    domainUpdates: [{ segs: ['playerId'], v: pilot.id }, { segs: ['world.currentSectorId'], v: key.arrival }],
  }, true);
  let roster;
  gate.commit(restored, selected, 1, (_, identity) => (roster = {
    ...inits[1], ...identity, requiredDurableSequence: writer.stats.durableSequence, ringSeq: producer.seq,
  }));
  assert.ok(roster);
  const lane = { journal, incarnation: b.incarnation, close: () => b.terminate(), runner: {
    frame: () => roster, isClosed: () => b.closed,
    runPrefixReady: stamp => reader.prefixReady(stamp.requiredDurableSequence, stamp.ringSeq),
  } };
  let receipt = loaded(inits[1]);
  bus.on('session:started', event => {
    assert.equal(event.attempt, host.current.attemptId);
    assert.equal(event.generation, token.generation);
    assert.equal(event.source, selected.slot);
    assert.equal(facade.runner.frame(), roster);
    seen.push('started');
  });
  bus.on('save:loaded', () => seen.push('loaded'));
  assert.ok(host.bindRun(guard, token, { channel: b, kind: 'continue', source: selected.slot, state, bus,
    candidate: { lane },
    readWorld: () => ({ roster, session, loaded: receipt, slot: selected.slot, tick: restored.tick }),
  }));
  const frame = () => guard.commit(token, () => seen.push('flight'));
  reader.drain(Infinity);
  assert.equal(frame(), false, 'picture arrived a frame before its facts');
  reader.receiveDurable(turn);
  reader.drain(Infinity);
  assert.ok(lane.runner.runPrefixReady(roster));
  receipt = loaded(inits[0]);
  assert.equal(frame(), false, 'an old save:loaded cannot discharge this attempt');
  assert.equal(state.entities, previous.entities);
  assert.equal(state.world, previous.world);
  assert.equal(state.world.currentSectorId, 'old');
  assert.equal(facade.runner.frame(), previous);
  receipt = loaded(inits[1]);
  session.invalidateRequirementReceipts();
  assert.equal(frame(), false);
  assets.completeUnit('sector', key);
  assets.markAttached(key);
  assets.noteGpuReceipt(key);
  assert.ok(frame());
  assert.equal(frame(), false, 'duplicate ready');
  assert.deepEqual(seen, ['started', 'loaded', 'flight']);
  assert.equal(host.current, b);
  assert.equal(state.render.loadSession, session);
  assert.equal(state.render.admissionRunGeneration, token.generation);
  assert.equal(Atomics.load(b.writeOwner, 0), BigInt(b.attemptId));
  assert.ok(a.terminated);
  assert.equal(state.entities.get(pilot.id).occupantGeneration, pilot.occupantGeneration);
  assert.equal(state.world.currentSectorId, key.arrival);
});

// ---- LIFE-35B real-lane staged Continue -------------------------------------
function makeTransport(record) {
  const transport = {
    posts: [], receive: null, terminated: false,
    adapter: {
      post(message) { transport.posts.push(message); },
      onMessage(handler) { transport.receive = handler; },
      onError() {},
      terminate() { transport.terminated = true; },
    },
  };
  record.push(transport);
  return transport;
}

function stagedContinueFixture(t) {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  const host = new SimWorkerHost();
  const transports = [];
  const channelFactory = () => makeTransport(transports).adapter;
  const state = {
    entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, mode: 'menu',
    ui: { screenStack: [] }, render: { admissionRunGeneration: 0 },
    world: { currentSectorId: 'sector_a', enterSerial: 1 }, contextRestoreSeq: 4,
  };
  const seen = [];
  const finalizeCalls = [];
  const track = installWorkerContinueTransition(bus, {
    workerActive: () => !!laneCommandSink(),
    currentChannel: () => host.current,
    isCurrent: guard.isCurrent,
    finalize(payload, token) { finalizeCalls.push({ payload, token }); },
  });
  const helpers = {
    // main.js reserveLoadedGameTransition + reserveWorkerContinueTransition,
    // replicated at the helpers seam (main.js needs a DOM to import).
    reserveWorkerContinueTransition(identity, request) {
      const token = guard.begin('load');
      if (state.render) {
        state.render.admissionRunGeneration = token.generation;
        state.render.continueRestoreLoadingGeneration = token.generation;
      }
      if (!host.current?.acceptsNative(identity) || !host.bindRun(guard, token, {
        kind: 'continue', source: request?.slot || 'latest', state, bus,
        readWorld() {
          const restore = state.render.continueAdmission;
          const committed = restore?.committed;
          if (!committed || restore.admission !== token.generation) return null;
          return { session: state.render.loadSession, slot: committed.slot,
            tick: committed.restoredMotion?.tick, loaded: restore.loaded, roster: restore.picture };
        },
      })) throw new Error('Continue worker retired');
      track.track(token, identity, request?.slot || 'latest');
      return token.generation;
    },
  };
  const lane = createSimLaneRuntime({
    host, state, registry: {}, bus, helpers, channelFactory,
    flags: resolveSimLaneFlags('?simLane=worker'), clockMode: 'worker-local',
  });
  t.after(() => { try { host.dispose(); } catch { /* fixture teardown */ } try { lane.close(); } catch { /* already closed */ } });
  const flags = { bus, guard, host, transports, state, lane, helpers, track, seen, finalizeCalls };
  // A is live: ready (combat draw on, so the press reservation runs) with a
  // pilot in sector_a at tick 10, clock requested active.
  const a = transports[0];
  const initA = a.posts.find(m => m.kind === 'init');
  const leanA = createLeanWorkerHarness({ init: initA, host: null });
  a.receive({ kind: 'ready', seq: initA.seq, stateTick: 10, simTime: 10 / 60,
    leanTransport: leanA.ready, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA,
    spawnInfos: [{ entityId: 1, occupantGeneration: 3, type: 'ship', team: 0, isPlayer: true, radius: 14, x: 0, z: 0, data: {} }],
    domainUpdates: [{ segs: ['playerId'], v: 1 }, { segs: ['world.currentSectorId'], v: 'sector_a' }] });
  leanA.publish({ stateTick: 10, tick: 10, simTime: 10 / 60, lifecycleGeneration: 0, commandSequence: 1 },
    { deliver: a.receive });
  pumpLane(lane);
  assert.equal(state.tick, 10, 'A live at tick 10');
  a.posts.length = 0;
  lane.runner.setClockActive(true);
  a.posts.length = 0;
  flags.a = a; flags.initA = initA; flags.leanA = leanA;
  flags.aEntities = state.entities;
  flags.aAttemptId = a.adapter ? host.current.attemptId : null;
  // Press Continue through the real command sink into A's lane enqueue.
  flags.press = () => {
    const sink = laneCommandSink();
    assert.equal(sink, host.send, 'the command sink routes through the host');
    return sink({ kind: 'busEmit', emit: 'game:load', payload: { slot: 'quick' } });
  };
  // Drive a staged candidate transport ready + its lean transport.
  flags.bootB = (slot = 1) => {
    const b = transports[slot];
    const initB = b.posts.find(m => m.kind === 'init');
    const leanB = createLeanWorkerHarness({ init: initB, host: null });
    b.receive({ kind: 'ready', seq: initB.seq, leanTransport: leanB.ready });
    flags.b = b; flags.initB = initB; flags.leanB = leanB;
    flags.bIdentity = { attemptId: initB.attemptId, incarnation: initB.incarnation };
    return flags.bIdentity;
  };
  bus.on('session:started', event => seen.push({ name: 'started', event }));
  bus.on('save:loaded', () => seen.push({ name: 'loaded' }));
  return flags;
}

// B folds its restored world privately (spawn + domains over the lean turn).
function driveBWorld(f) {
  const message = f.leanB.publish({
    stateTick: 120, tick: 120, simTime: 2, lifecycleGeneration: 0, commandSequence: 1,
    spawnInfos: [{ entityId: 9, occupantGeneration: 7, type: 'ship', team: 0, isPlayer: true, radius: 14, x: 0, z: 0, data: {} }],
    domainUpdates: [
      { segs: ['playerId'], v: 9 },
      { segs: ['world.currentSectorId'], v: 'sector_b' },
      { segs: ['world.enterSerial'], v: 3 },
    ],
  }, { deliver: f.b.receive });
  pumpLane(f.lane);
  return message;
}

// B emits withheld loaded, then restoreCommitted (finalize boundary).
function driveBCommitted(f, generation) {
  const loaded = { slot: 'quick', continueAdmission: generation, ...f.bIdentity };
  const committed = { slot: 'quick', continueAdmission: generation, ...f.bIdentity,
    restoredMotion: { tick: 120 } };
  const message = f.leanB.publish({
    stateTick: 120, tick: 120, simTime: 2, lifecycleGeneration: 0, commandSequence: 2,
    events: [{ t: 'save:loaded', p: loaded }, { t: 'save:restoreCommitted', p: committed }],
  }, { deliver: f.b.receive });
  pumpLane(f.lane);
  return message;
}

// The sealed continue picture: table slot written with the receipt, receipt
// delivered over B's pose channel with the real publisher's durable stamp.
// Pose-port delivery is a macrotask, so the drive awaits it before pumping.
async function driveBPicture(f, generation, turnMessage) {
  const receipt = {
    admission: generation, epoch: 2, packetSequence: 1, tick: 120,
    playerId: 9, playerGeneration: 7, sectorId: 'sector_b', enterSerial: 3,
    requiredDurableSequence: turnMessage.sequence, ringSeq: turnMessage.ringSeqEnd,
    ...f.bIdentity,
  };
  const writer = createRenderTableWriter(f.initB.renderTable);
  const journal = { activePoseEntities: () => [], getActiveGeneration: () => 0, getWriteSequence: () => 211 };
  writer.writeTick({
    tick: 120, playerId: 9,
    entities: new Map([[9, { id: 9, occupantGeneration: 7, type: 'ship', alive: true,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, radius: 14,
      hull: 100, hullMax: 100, shield: 0, shieldMax: 0, flags: {}, data: {} }]]),
    world: { currentSectorId: 'sector_b', enterSerial: 3 },
  }, 120, 2, Date.now(), journal, null, receipt);
  f.host.current.simInitParts.poseChannel.port2.postMessage({ kind: 'continuePictureStaged', ...receipt });
  // Port delivery lands on a later macrotask; pump until the lane matches
  // (bounded: a missed delivery fails the caller's picture assertion).
  for (let attempt = 0; attempt < 200; attempt++) {
    await new Promise(resolve => setImmediate(resolve));
    pumpLane(f.lane);
    if (f.state.render.continueAdmission?.picture === receipt
        || f.state.render.continueAdmission?.picture?.tick === receipt.tick) break;
  }
  return receipt;
}

// The live load session prepared under the production requirement key —
// the same key shape bindRun.ready() checks via preparedForRun directly.
function prepareLiveSession(f, generation) {
  const key = { generation, arrival: 'sector_b', contextEpoch: f.state.contextRestoreSeq };
  const session = createLoadSession({ generation });
  session.installPrepared(null, f.state);
  const requirement = session.beginRequirement({ ...key, units: [{ id: 'sector' }] });
  assert.equal(session.preparedForRun(key.generation, key.arrival, key.contextEpoch), false,
    'not prepared before its units complete');
  requirement.freeze();
  requirement.completeUnit('sector', key);
  requirement.markAttached(key);
  requirement.noteGpuReceipt(key);
  assert.equal(session.preparedForRun(key.generation, key.arrival, key.contextEpoch), true,
    'prepared under the production key');
  return session;
}

test('LIFE-35B: title Continue stages B privately through the real lane and commits once at the frame boundary', async t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard } = f;
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  f.press();
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  assert.ok(Number.isSafeInteger(generation) && generation > 0);
  // The press staged a fresh candidate, promoted it to current, and routed
  // the restore descriptor to B only — tagged with B's identity.
  assert.equal(f.transports.length, 2, 'one candidate channel was staged');
  const bChannel = host.current;
  assert.equal(host.pendingAttempt.attemptId, bChannel.attemptId, 'candidate still holds the pending slot');
  assert.equal(host.pendingAttempt.incarnation, bChannel.incarnation);
  assert.equal(state.render.continueAdmission.attemptId, bChannel.attemptId);
  assert.equal(state.render.continueAdmission.admission, generation);
  // A is frozen behind the candidate (its clock requests are recorded, not posted).
  const aPostsAfterPress = f.a.posts.length;
  lane.runner.setClockActive(true);
  assert.equal(f.a.posts.length, aPostsAfterPress, 'no clock traffic reaches the frozen A transport');
  f.bootB();
  pumpLane(lane);
  const bCommands = f.transports[1].posts.filter(m => m.kind === 'clockCommand')
    .flatMap(m => m.commands ?? []);
  const loadCommand = bCommands.find(c => c.p?.emit === 'game:load');
  assert.ok(loadCommand, 'B received the game:load restore descriptor');
  assert.equal(loadCommand.p.payload.continueAdmission, generation);
  assert.equal(loadCommand.p.payload.attemptId, bChannel.attemptId);
  assert.equal(loadCommand.p.payload.incarnation, bChannel.incarnation);
  const aCommands = f.a.posts.filter(m => m.kind === 'clockCommand').flatMap(m => m.commands ?? []);
  assert.equal(aCommands.some(c => c.p?.emit === 'game:load'), false, 'A never received the restore');
  assert.equal(f.bIdentity.attemptId, bChannel.attemptId, 'B init carries the channel identity the press tagged');
  const turn = driveBWorld(f);
  // Private staging: B's world folded nowhere live yet.
  assert.equal(state.entities, f.aEntities, 'live entity map is still A’s');
  assert.equal(state.entities.has(9), false);
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  assert.equal(state.tick, 10);
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId), 'write lease still A’s');
  assert.deepEqual(f.seen, [], 'nothing published before commit');
  assert.equal(bChannel.projection.model.entities.get(9).occupantGeneration, 7, 'B pilot staged privately');
  assert.equal(bChannel.projection.model.domains.get('playerId'), 9);
  const session = prepareLiveSession(f, generation);
  driveBCommitted(f, generation);
  // Finalize boundary: the real take() fence passed (B is current) and the
  // mirror installed for main's waits; loaded stayed withheld; lease unmoved.
  assert.equal(f.finalizeCalls.length, 1, 'workerContinueTransition.take handed the attempt to finalize');
  assert.equal(f.finalizeCalls[0].token.generation, generation);
  assert.deepEqual(f.seen, [], 'save:loaded still withheld, session:started not yet emitted');
  assert.equal(state.playerId, 9, 'mirror installed at the finalize boundary');
  assert.equal(state.world.currentSectorId, 'sector_b');
  assert.equal(state.tick, 120);
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId), 'lease moves only at commit');
  await driveBPicture(f, generation, turn);
  assert.equal(state.render.continueAdmission.picture?.tick, 120, 'sealed picture matched on B lane');
  assert.deepEqual(f.seen, []);
  let entered = false;
  assert.ok(guard.commit(f.finalizeCalls[0].token, () => { entered = true; }));
  assert.equal(entered, true);
  assert.deepEqual(f.seen.map(s => s.name), ['started', 'loaded'], 'started precedes withheld loaded, exactly once');
  const started = f.seen[0].event;
  assert.equal(started.kind, 'continue');
  assert.equal(started.generation, generation);
  assert.equal(started.attemptId, bChannel.attemptId);
  assert.equal(started.incarnation, bChannel.incarnation);
  assert.equal(started.source, 'quick');
  assert.equal(host.publishedSession, started);
  assert.equal(host.current, bChannel);
  assert.equal(host.pendingAttempt, null);
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(bChannel.attemptId), 'lease transferred at commit');
  assert.equal(state.render.loadSession, session);
  assert.equal(state.entities.get(9).occupantGeneration, 7);
  assert.equal(lane.getDiagnostics().incarnation, bChannel.incarnation, 'facade now forwards to B lane');
  assert.equal(guard.commit(f.finalizeCalls[0].token, () => assert.fail('duplicate commit')), false);
  assert.equal(f.seen.length, 2, 'duplicate commit publishes nothing more');
});

test('LIFE-35B: Back during private staging aborts B and leaves A intact through the real lane', t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard, bus } = f;
  f.press();
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  const bChannel = host.current;
  f.bootB();
  driveBWorld(f);
  assert.equal(state.playerId, 1, 'B still private before Back');
  const aPostsBeforeAbort = f.a.posts.length;
  bus.emit('game:exitToMenu');
  guard.begin('menu');
  assert.equal(f.transports[1].terminated, true, 'candidate channel terminated on abort');
  assert.equal(host.current.attemptId, f.aAttemptId, 'host current is A again');
  assert.equal(host.pendingAttempt, null);
  assert.equal(state.entities, f.aEntities);
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  assert.equal(state.tick, 10);
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId), 'lease never moved');
  assert.deepEqual(f.seen, [], 'no session:started, no loaded');
  assert.equal(f.finalizeCalls.length, 0);
  // A resumed: its clock request (recorded behind the freeze) posts again,
  // and a late B turn cannot touch live state.
  pumpLane(lane);
  assert.ok(f.a.posts.length > aPostsBeforeAbort, 'A lane resumed posting after abort');
  assert.equal(lane.getDiagnostics().incarnation, f.initA.incarnation);
  const late = f.leanB.publish({
    stateTick: 999, tick: 999, simTime: 9, lifecycleGeneration: 0, commandSequence: 9,
    spawnInfos: [{ entityId: 42, occupantGeneration: 1, type: 'ship', radius: 1, x: 0, z: 0, data: {} }],
    domainUpdates: [{ segs: ['playerId'], v: 42 }],
    events: [{ t: 'save:restoreCommitted', p: { slot: 'quick', continueAdmission: generation, ...f.bIdentity, restoredMotion: { tick: 999 } } }],
  }, { deliver: f.b.receive });
  assert.ok(late);
  pumpLane(lane);
  assert.equal(state.playerId, 1, 'late candidate turn dropped with its channel');
  assert.equal(state.entities.has(42), false);
  assert.equal(f.finalizeCalls.length, 0);
});

test('Continue failure returns the live presentation feeds and Retry reserves a fresh candidate', t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard, bus } = f;
  const feeds = [state.render.combatActors, state.render.combatLine, state.render.combatBeams, state.weaponVfxProjectiles];
  installGameStartRecovery(bus, { guard, currentGeneration: () => state.render.admissionRunGeneration });
  bus.on('game:load', f.press);
  bus.emit('game:load', { slot: 'quick' });
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  f.bootB();
  driveBWorld(f);
  prepareLiveSession(f, generation);
  driveBCommitted(f, generation);
  bus.emit('game:startFailed', { transitionGeneration: generation, code: 'LOAD_STALLED' });
  assert.equal(host.current.attemptId, f.aAttemptId);
  assert.equal(state.entities, f.aEntities);
  [state.render.combatActors, state.render.combatLine, state.render.combatBeams, state.weaponVfxProjectiles]
    .forEach((feed, i) => assert.equal(feed, feeds[i]));
  bus.emit('game:retryStart');
  assert.equal(f.transports.length, 3);
  assert.ok(state.render.continueAdmission.admission > generation);
  assert.equal(host.pendingAttempt.attemptId, state.render.continueAdmission.attemptId);
});

test('LIFE-35B: abort after the finalize-boundary install restores A’s captured mirror', t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard } = f;
  f.press();
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  const bChannel = host.current;
  f.bootB();
  driveBWorld(f);
  prepareLiveSession(f, generation);
  driveBCommitted(f, generation);
  assert.equal(f.finalizeCalls.length, 1);
  assert.equal(state.playerId, 9, 'mirror installed for finalize waits');
  assert.equal(state.tick, 120);
  guard.begin('menu');
  assert.equal(state.entities, f.aEntities, 'A entity map restored by pointer');
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  assert.equal(state.tick, 10, 'A tick restored from the activation capture');
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId));
  assert.deepEqual(f.seen, []);
  assert.equal(host.current.attemptId, f.aAttemptId);
  assert.equal(f.transports[1].terminated, true);
  pumpLane(lane);
  assert.equal(lane.getDiagnostics().incarnation, f.initA.incarnation, 'facade forwards to A again');
});

test('LIFE-35B: a throw inside publish rolls back to the pre-commit generation coherently', async t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard } = f;
  f.press();
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  const bChannel = host.current;
  f.bootB();
  const turn = driveBWorld(f);
  const session = prepareLiveSession(f, generation);
  driveBCommitted(f, generation);
  await driveBPicture(f, generation, turn);
  assert.equal(state.render.continueAdmission.picture?.tick, 120, 'admission ready before the throw');
  // Fault injection at the real consumer seam: the admitted session's
  // installPrepared throws after the swaps have begun.
  const sessionBefore = state.render.loadSession;
  assert.equal(sessionBefore, session);
  session.installPrepared = () => { throw new Error('injected publish failure'); };
  const aPostsBeforeCommit = f.a.posts.length;
  const token = f.finalizeCalls[0].token;
  assert.throws(() => guard.commit(token, () => assert.fail('commit action must not run')), /injected publish failure/);
  // Full rollback: A generation coherent again, B dead, nothing emitted.
  assert.equal(host.current.attemptId, f.aAttemptId, 'channel pointer restored to A');
  assert.equal(host.publishedSession, null, 'no published session survived the rollback');
  assert.equal(host.pendingAttempt, null, 'candidate slot released');
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId), 'lease restored to A');
  assert.equal(state.entities, f.aEntities, 'A entity map restored');
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  assert.equal(state.tick, 10, 'activation scalar copy rolled back');
  assert.equal(state.render.loadSession, session, 'session pointer restored to its pre-commit value');
  assert.equal(f.transports[1].terminated, true, 'candidate terminated');
  assert.deepEqual(f.seen, [], 'session:started never emitted, loaded never released');
  assert.equal(guard.commit(token, () => assert.fail('burned token cannot recommit')), false);
  // A resumed through B’s cleanup registration.
  pumpLane(lane);
  assert.ok(f.a.posts.length > aPostsBeforeCommit, 'A lane resumed posting after rollback');
  assert.equal(lane.getDiagnostics().incarnation, f.initA.incarnation);
});

test('LIFE-35B BLOCKING-1: a refused candidate profile commit rolls back to A and the next Continue press works', async t => {
  const f = stagedContinueFixture(t);
  const { host, state, lane, guard } = f;
  f.press();
  pumpLane(lane);
  const generation = state.render.admissionRunGeneration;
  const bChannel = host.current;
  f.bootB();
  const turn = driveBWorld(f);
  prepareLiveSession(f, generation);
  driveBCommitted(f, generation);
  await driveBPicture(f, generation, turn);
  assert.equal(state.render.continueAdmission.picture?.tick, 120, 'admission ready before the refusal');
  // The designed refusal: the candidate profile attempt's commit() refuses,
  // so commitPlayerAttempt()===false at publish time (35B review BLOCKING-1:
  // this throw must take the same rollback path as any in-window throw).
  bChannel.attachPlayerAttempt({ commit: () => false, cancel() {} });
  const aPostsBeforeCommit = f.a.posts.length;
  const token = f.finalizeCalls[0].token;
  assert.throws(() => guard.commit(token, () => assert.fail('commit action must not run')),
    /Candidate profile was retired/);
  assert.equal(host.current.attemptId, f.aAttemptId, 'channel pointer restored to A, not wedged on B');
  assert.equal(host.publishedSession, null);
  assert.equal(host.pendingAttempt, null, 'candidate slot released');
  assert.equal(Atomics.load(bChannel.writeOwner, 0), BigInt(f.aAttemptId), 'lease restored to A');
  assert.equal(state.entities, f.aEntities, 'A entity map restored');
  assert.equal(state.playerId, 1);
  assert.equal(state.world.currentSectorId, 'sector_a');
  assert.equal(state.tick, 10);
  assert.equal(f.transports[1].terminated, true, 'candidate terminated');
  assert.deepEqual(f.seen, [], 'nothing emitted on the refused attempt');
  pumpLane(lane);
  assert.ok(f.a.posts.length > aPostsBeforeCommit, 'A resumed posting after rollback');
  // The next Continue press stages a fresh candidate and commits cleanly.
  f.press();
  pumpLane(lane);
  assert.equal(f.transports.length, 3, 'second press staged a fresh candidate');
  const generation2 = state.render.admissionRunGeneration;
  assert.ok(generation2 > generation);
  const b2Channel = host.current;
  assert.notEqual(b2Channel, bChannel);
  f.bootB(2);
  const turn2 = driveBWorld(f);
  prepareLiveSession(f, generation2);
  driveBCommitted(f, generation2);
  await driveBPicture(f, generation2, turn2);
  assert.equal(f.finalizeCalls.length, 2, 'second attempt reached finalize through the real take fence');
  let entered = false;
  assert.ok(guard.commit(f.finalizeCalls[1].token, () => { entered = true; }));
  assert.equal(entered, true);
  assert.deepEqual(f.seen.map(s => s.name), ['started', 'loaded'], 'second press publishes exactly once');
  assert.equal(f.seen[0].event.attemptId, b2Channel.attemptId);
  assert.equal(host.current, b2Channel);
  assert.equal(host.pendingAttempt, null);
  assert.equal(Atomics.load(b2Channel.writeOwner, 0), BigInt(b2Channel.attemptId), 'lease transferred on the retry');
  assert.equal(state.playerId, 9);
  assert.equal(state.world.currentSectorId, 'sector_b');
});
