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
