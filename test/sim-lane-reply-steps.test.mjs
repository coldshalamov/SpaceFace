// Frame-cost lane fixes (2026-11-28): the three reply-application hitches on the worker lane.
//   rosterSplit  — a live weapon-VFX projectile used to rebuild state.entityList O(entities)
//                  every reply; the roster list now refills on roster change only.
//   mirrorStep   — the reply's mirror phase (pack, spawnInfos, fold, vitals, aux, domains)
//                  used to land atomically before events; it now applies in ~4 ms stages and
//                  still finishes before that reply's first event replays.
//   drainCap + shedCosmetics — a deep backlog used to drop the wall-clock budget and drain
//                  in one 40 ms task; the budget is now a hard cap and stale replies shed
//                  fire-and-forget cue events.
// These drive the lane through the same injected channel the other sim-lane tests use:
// clockTick replies are fed to the channel handler and frames are pumped with
// prepareWithoutAdvance(), which is the real per-frame drain boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createPoseTableWriter } from '../src/core/simPoseTable.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import {
  REPRESENTATIVE_COMBAT_SCOPE, createRepresentativeCombatActorWriter,
} from '../src/runtime/representativeCombatActors.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import {
  clearWorldHoldPlate, submitWorldHoldPicture, worldHoldPlateVisible, worldHoldPlateWillClearOnSubmit,
} from '../src/render/focusPausePlate.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { bindSabEnvelopeChannel, SAB_ENV_KIND, SAB_ENV_STATUS, sabEnvelopePostReply } from '../scripts/lib/simSabEnvelope.mjs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A proxy on state.entityList counts every `length` write: a refill always writes
// length (the `length = 0` clear plus each push), a skipped reconcile writes nothing.
function makeLane(t, { entityListSpy = false, sabEnvelope = false, combatDraw = false, transport = {} } = {}) {
  const posts = [];
  let receive = null;
  const lengthWrites = [];
  const state = {
    entities: new Map(),
    entityList: entityListSpy ? new Proxy([], {
      set(target, prop, value) {
        if (prop === 'length') lengthWrites.push(value);
        return Reflect.set(target, prop, value);
      },
    }) : [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {},
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const bus = createBus();
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: sabEnvelope, sabEnvelope },
    clockMode: 'worker-local',
    channelFactory: () => ({
      terminate() {},
      ...transport,
      post(msg) { posts.push(msg); transport.post?.(msg); },
      onMessage(h) { receive = h; },
    }),
  });
  assert.ok(lane, 'worker lane runtime installed');
  t.after(() => {
    try { lane.close(); } catch (_) { /* teardown is best-effort */ }
  });
  receive({ kind: 'ready', seq: posts[0].seq, combatDrawPackets: combatDraw ? COMBAT_DRAW_PACKET_SCHEMA : undefined });
  const diag = () => lane.getDiagnostics();
  const pump = () => lane.runner.prepareWithoutAdvance();
  // Any reply may park mid-mirror when the host is contended (node --test runs
  // files in parallel): drain it before asserting the mirror it produced.
  const finish = () => {
    let guard = 0;
    while (diag().replySlices.open && guard++ < 4000) pump();
  };
  return {
    posts, lane, state, bus, lengthWrites,
    pump, finish, diag,
    receive: (msg) => receive(msg),
  };
}

const clockReply = (seq, extra = {}) => ({
  kind: 'clockTick', clockSequence: seq, lifecycleGeneration: 0,
  stateTick: seq, simTime: seq / 60, journalStart: 0, journalEnd: 0,
  pack: { count: 0, start: 0, end: 0 },
  ...extra,
});

test('transfer picture hold follows only the accepted current-lifecycle compatibility pose', (t) => {
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const h = acceptedActorFixture(t, false);
  const restoreDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
  });
  t.after(() => {
    clearWorldHoldPlate();
    if (restoreDocument) Object.defineProperty(globalThis, 'document', restoreDocument);
    else delete globalThis.document;
  });

  const pose = createPoseTableWriter();
  const player = { id: 1, occupantGeneration: 41, pos: { x: 10, y: 0, z: 0 } };
  const source = { playerId: player.id, entityList: [player], tick: 1, simTime: 1 / 60 };
  function writePose(lifecycleGeneration) {
    assert.equal(pose.write(source, { getActiveGeneration: () => 1 }, { lifecycleGeneration }), 1);
    return { kind: 'poseTable', sequence: pose.getStats().writes, buffer: pose.takeTransfer() };
  }

  h.lane.runner.setClockActive(true);
  const first = writePose(0);
  h.receive(first);
  h.pump();
  assert.equal(worldHoldPlateVisible(), false, 'the initial accepted sample is fresh');
  assert.equal(h.diag().poseTable.ageMs, 0);

  now = 250;
  h.receive(first);
  h.pump();
  now = 290;
  h.receive({ kind: 'poseTable', sequence: 99, buffer: new ArrayBuffer(0) });
  h.pump();
  assert.equal(h.posts.filter(post => post.kind === 'poseTableAck').length, 3, 'rejected payloads still return credit');
  now = 301;
  h.pump();
  assert.equal(h.diag().poseTable.ageMs, 201);
  assert.equal(worldHoldPlateVisible(), true, 'duplicates and malformed transfers cannot refresh the old picture');

  now = 310;
  source.tick = 2;
  source.simTime = 2 / 60;
  h.receive(writePose(0));
  h.pump();
  assert.equal(worldHoldPlateWillClearOnSubmit(), true, 'the new accepted picture clears on its first submit');
  assert.equal(worldHoldPlateVisible(), true, 'the cover stays until that submit succeeds');
  submitWorldHoldPicture();
  assert.equal(worldHoldPlateVisible(), false);

  h.state.timeScale = 0;
  now = 900;
  h.pump();
  assert.equal(worldHoldPlateVisible(), false, 'intentional pause disarms the deadline');
  h.lane.runner.setLifecycleGeneration(1);
  h.state.timeScale = 1;
  h.pump();
  assert.equal(worldHoldPlateVisible(), false, 'a resumed lifecycle starts with a new deadline');
  now = 1101;
  h.receive(writePose(0));
  h.pump();
  assert.equal(worldHoldPlateVisible(), true, 'an accepted transfer from the old lifecycle cannot satisfy the new one');
  now = 1102;
  h.receive(writePose(1));
  h.pump();
  assert.equal(worldHoldPlateWillClearOnSubmit(), true);
});

test('held transfer completion stamps the applied window journal generation and exact range', (t) => {
  const h = makeLane(t);
  h.state.timeScale = 0;
  const { journal, runner } = h.lane;
  const completion = {};
  const deliverRebuild = (seq, start, rangeEnd = start + 1) => {
    journal.requestRebuild();
    h.receive(clockReply(seq, {
      stateTick: 117, simTime: 117 / 60,
      journalFullRebuild: true, journalRebuildGeneration: 1,
      journalStart: start, journalEnd: rangeEnd,
      pack: pack(start, [{ kind: 1, entityId: 5, generation: 1 }]),
    }));
    h.finish();
    assert.ok(runner.consumeLatestCompletedTick(completion) > 0);
  };
  h.pump();
  deliverRebuild(1, 10);
  const handbackGeneration = journal.getRebuildGeneration() + 1;
  deliverRebuild(2, 11);
  assert.equal(completion.tick, 117);
  assert.equal(completion.fullRebuild, true);
  assert.equal(completion.rebuildGeneration, handbackGeneration);
  assert.equal(completion.rebuildGeneration, journal.getRebuildGeneration());
  assert.deepEqual([completion.journalStart, completion.journalEnd], [11, 12]);

  deliverRebuild(3, 12, 14);
  assert.equal(completion.fullRebuild, false);
  assert.equal(completion.rebuildGeneration, 0);
  assert.equal(journal.getRebuildGeneration(), handbackGeneration);
  assert.equal(journal.needsRebuild(), true);
});

test('a flight picture source closes on lifecycle or admission change', (t) => {
  const h = makeLane(t, { combatDraw: true });
  const sourceMessages = () => h.posts.filter(message => /^(attach|detach)CombatPicture$/.test(message.kind));
  t.after(() => {
    for (const message of h.posts) if (message.kind === 'attachCombatPicture') message.port.close();
  });
  const runner = h.lane.runner;
  assert.equal(runner.openCombatPictureSource(), null, 'boot has no admitted scene');
  h.state.render.admissionRunGeneration = 7;
  h.pump();
  const first = runner.openCombatPictureSource();
  assert.equal(first.detached, false);
  assert.deepEqual(sourceMessages().at(-1), {
    kind: 'attachCombatPicture', port: sourceMessages().at(-1).port, token: first.token,
    admissionGeneration: 7, lifecycleGeneration: 0,
  });
  runner.setLifecycleGeneration(1);
  assert.equal(first.detached, true);
  assert.deepEqual(sourceMessages().at(-1), { kind: 'detachCombatPicture', token: first.token });
  const next = runner.openCombatPictureSource();
  assert.equal(next.lifecycleGeneration, 1);
  assert.equal(next.detached, false);
  first.close();
  assert.equal(sourceMessages().at(-1).token, next.token, 'a stale lease cannot detach its replacement');
  const replacement = runner.openCombatPictureSource();
  assert.equal(next.detached, true);
  assert.equal(replacement.detached, false);
  const replacementMessages = sourceMessages().length;
  next.close();
  next.close();
  assert.equal(sourceMessages().length, replacementMessages);
  assert.equal(replacement.detached, false);
  h.state.render.admissionRunGeneration = 8;
  h.pump();
  assert.equal(replacement.detached, true);
  assert.deepEqual(sourceMessages().at(-1), { kind: 'detachCombatPicture', token: replacement.token });
});

test('the native window releases player outcomes only after its recovered context draws the matching packet', (t) => {
  const h = makeLane(t, { combatDraw: true });
  const { render } = h.state;
  let contextLost = true;
  render.admissionRunGeneration = 7;
  render.renderer = { getContext: () => ({ isContextLost: () => contextLost }) };
  h.pump();
  const received = [];
  h.bus.on('tether:broken', event => received.push(event));
  const payload = { actorId: 1, targetId: 45, targetGeneration: 2, attachmentId: 'att_1', reason: 'tether_cut' };
  h.receive({
    kind: 'requiredCombatOutcomes', epoch: 1, admissionGeneration: 7, records: [{
      kind: 'tether:broken', tick: 6, gameplayCommit: 8, sequence: 1, admissionGeneration: 7, payload,
    }],
  });
  const runner = h.lane.runner;
  const matched = { epoch: 1, admissionGeneration: 7, lifecycleGeneration: 0, coverageTick: 6,
    gameplayCommit: 8, outcomeSequence: 1 };
  runner.onPictureSubmitted(matched);
  assert.deepEqual(received, []);
  contextLost = false;
  runner.onPictureSubmitted(matched);
  assert.deepEqual(received, [payload]);
});

test('releasing several held clock replies drains the original FIFO once', async (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  });
  const h = makeLane(t);
  const force = globalThis.window.__SF_LANE_FORCE__;
  const observed = new Set();
  force({ holdRepliesMs: 10_000 });
  for (const sequence of [1, 2, 3]) {
    const reply = clockReply(sequence);
    Object.defineProperty(reply, 'clockSequence', {
      enumerable: true,
      get() { observed.add(sequence); return sequence; },
    });
    h.receive(reply);
  }
  assert.equal(h.diag().heldReplies, 3);
  assert.equal(h.diag().workerClockLastReceivedSequence, 0);
  force({ holdRepliesMs: 0 });
  const deadline = Date.now() + 500;
  while (h.diag().heldReplies && Date.now() < deadline) await sleep(5);
  assert.equal(h.diag().heldReplies, 0);
  assert.equal(h.diag().workerClockLastReceivedSequence, 3);
  assert.deepEqual([...observed], [1, 2, 3]);
});

// The nested `data` payload gives canonicalClone real work so a few thousand
// spawnInfos reliably exceed the 4 ms mirror slice on any host.
const spawn = (id, extra = {}) => ({
  entityId: id, type: 'ship', alive: true, team: 1,
  x: id, z: id * 2, rot: 0, radius: 1,
  data: { name: 'n' + id, cargo: { hold: [1, 2, 3, 4, 5], meta: { tag: 'pad'.repeat(12) } } },
  ...extra,
});
const spawnBatch = (base, count) => Array.from({ length: count }, (_, i) => spawn(base + i));

test('the authority captures the ship life when it emits an appearance update', async () => {
  const worker = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
    await worker.init({ profile: 'production', seed: 47, bridgeAll: true, scenarioContract });
    const { bus, runtime } = worker.host;
    const ship = runtime.spawn(makeShipEntitySpec('ship_kestrel', { pos: { x: 40, z: 0 } }));
    const originalLife = ship.occupantGeneration;
    bus.emit('ship:appearanceChanged', { id: ship.id });
    ship.occupantGeneration += 1;
    bus.emit('ship:livingHullChanged', { id: ship.id });

    const reply = await worker.tick({ tick: 1, steps: 0, commands: [] });
    const events = reply.events.filter(event => event.p?.id === ship.id && event.shipAppearanceGeneration != null);
    assert.deepEqual(events.map(event => [event.t, event.shipAppearanceGeneration]), [
      ['ship:appearanceChanged', originalLife],
      ['ship:livingHullChanged', originalLife + 1],
    ]);
  } finally {
    worker.shutdown();
  }
});

test('worker appearance updates cannot target a replacement ship in the same slot', (t) => {
  const h = makeLane(t);
  const seen = [];
  h.bus.on('ship:appearanceChanged', p => seen.push(p.change));
  h.bus.on('ship:livingHullChanged', p => seen.push(p.change));
  h.bus.on('probe:stateFact', p => seen.push(p.change));
  h.receive(clockReply(1, { spawnInfos: [spawn(42, { occupantGeneration: 8 })] }));
  h.finish();
  h.receive(clockReply(2, {
    spawnInfos: [spawn(42, { occupantGeneration: 9 })],
    events: [
      { t: 'ship:appearanceChanged', shipAppearanceGeneration: 8, p: { id: 42, change: 'old paint' } },
      { t: 'probe:stateFact', p: { change: 'ordered gameplay fact' } },
      { t: 'ship:livingHullChanged', shipAppearanceGeneration: 8, p: { id: 42, change: 'old damage' } },
      { t: 'ship:appearanceChanged', shipAppearanceGeneration: 9, p: { id: 42, change: 'new paint' } },
      { t: 'ship:livingHullChanged', shipAppearanceGeneration: 9, p: { id: 42, change: 'new damage' } },
      { t: 'ship:appearanceChanged', p: { id: 42, change: 'unstamped compatibility update' } },
    ],
  }));
  h.finish();
  assert.equal(h.state.entities.get(42).occupantGeneration, 9);
  assert.deepEqual(seen, ['ordered gameplay fact', 'new paint', 'new damage', 'unstamped compatibility update']);
});

const vfx = (id, extra = {}) => ({
  entityId: id, type: 'projectile', alive: true, team: 1,
  x: 1, z: 1, vx: 10, vz: 0, rot: 0, radius: 0.2, weaponId: 'beam',
  ...extra,
});

// Wire pack columns (simLaneJournal layout): 18 scalars per record, kinds 1=SPAWN
// 2=DESTROY 3=TRANSFORM 4=VISUAL.
const pack = (start, records) => {
  const scalars = new Float64Array(records.length * 18);
  const kinds = new Uint8Array(records.length);
  const typeIndex = new Uint16Array(records.length);
  records.forEach((r, i) => {
    const o = i * 18;
    scalars[o] = 1;                 // tick
    scalars[o + 1] = start + i;     // sequence
    scalars[o + 2] = r.entityId;
    scalars[o + 3] = r.generation ?? 1;
    scalars[o + 5] = r.x ?? 0;
    scalars[o + 7] = r.z ?? 0;
    scalars[o + 11] = r.rot ?? 0;
    kinds[i] = r.kind;
  });
  return { count: records.length, start, end: start + records.length, scalars, kinds, typeIndex, typeTable: [] };
};

function acceptedActorFixture(t, shared) {
  const isolation = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: shared });
  let harness;
  try {
    harness = makeLane(t, { combatDraw: true, sabEnvelope: shared });
  } finally {
    if (isolation) Object.defineProperty(globalThis, 'crossOriginIsolated', isolation);
    else delete globalThis.crossOriginIsolated;
  }
  const { posts, receive, lane, pump, finish } = harness;
  const actor = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true,
    flags: { boosting: true }, pitch: 0, bank: 0, vel: { x: 3, y: 0, z: 0 },
  };
  const source = { playerId: 1, entityList: [actor], entities: new Map([[1, actor]]) };
  const poseDescriptor = posts[0].poseTable;
  assert.equal(Boolean(poseDescriptor), shared);
  const pose = createPoseTableWriter(poseDescriptor, { capacity: 2 });
  function publishLegacy(tick, x, { omit = false, lifecycleGeneration = 0, pitch = 0 } = {}) {
    source.tick = tick;
    source.simTime = tick / 60;
    actor.pos.x = x;
    actor.vel.x = 0;
    const committedPitch = actor.pitch;
    actor.pitch = pitch;
    pose.write(source, { getActiveGeneration: () => 1 }, { lifecycleGeneration, omitPose: () => omit });
    actor.pitch = committedPitch;
    if (!shared) receive({ kind: 'poseTable', buffer: pose.takeTransfer() });
  }

  function combatPublisher(epoch, admissionGeneration) {
    const draw = shared ? createSharedCombatDrawPacket(2, { attachmentCapacity: 0, cueCapacity: 0 }) : null;
    const writer = createCombatDrawPacketWriter(draw, { capacity: 2, attachmentCapacity: 0, cueCapacity: 0 });
    const append = createRepresentativeCombatActorWriter();
    if (shared) receive({ kind: 'combatDrawShared', epoch, admissionGeneration, descriptor: draw });
    function deliver(admission = admissionGeneration) {
      const message = writer.takeTransfer();
      assert.ok(message);
      receive({ kind: 'combatDrawPacket', ...message, admissionGeneration: admission });
      assert.equal(writer.returnCredit(posts.at(-1)), true);
    }
    function publish(tick, x, {
      delivery = true, admission = admissionGeneration,
      lifecycleGeneration = lane.runner.getLifecycleGeneration(), commit = tick,
      includeActor = true,
    } = {}) {
      source.tick = tick;
      source.simTime = tick / 60;
      actor.pos.x = x;
      actor.vel.x = 3;
      const sequence = writer.write({
        epoch, schema: COMBAT_DRAW_PACKET_SCHEMA, scope: REPRESENTATIVE_COMBAT_SCOPE,
        contentVersion: 1, admissionGeneration: admission, lifecycleGeneration, coverageTick: tick,
        gameplayCommit: commit, physicsCommit: commit, simTime: source.simTime,
        timeOrigin: performance.timeOrigin, monotonicMs: performance.now(),
        resolvedInputSequence: 0, outcomeSequence: 0, playerId: 1,
      }, columns => ({ rowCount: includeActor ? append(source, columns) : 0 }));
      assert.ok(sequence);
      append.confirmPublication();
      if (!shared && delivery) deliver(admission);
      return sequence;
    }
    publish.deliver = deliver;
    return publish;
  }

  function reply(seq, data) {
    if (shared) lane.runner.noteAnimationFrame();
    receive(clockReply(seq, data));
    if (shared || harness.diag().replyQueue.pending > 0 || harness.diag().replySlices.open) {
      pump();
      finish();
    }
    pump();
  }
  return { ...harness, actor, combatPublisher, publishLegacy, reply };
}

test('a fresh compatibility pose clears a hold when the accepted picture has no player row yet', (t) => {
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const h = acceptedActorFixture(t, false);
  const restoreDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
  });
  t.after(() => {
    clearWorldHoldPlate();
    if (restoreDocument) Object.defineProperty(globalThis, 'document', restoreDocument);
    else delete globalThis.document;
  });

  h.reply(1, { spawnInfos: [spawn(1, {
    occupantGeneration: h.actor.occupantGeneration, isPlayer: true, flags: h.actor.flags,
  })] });
  h.lane.runner.setClockActive(true);
  h.publishLegacy(1, 10);
  h.pump();
  h.combatPublisher(1, 0)(2, 20, { includeActor: false });
  h.pump();

  now = 250;
  h.publishLegacy(3, 30);
  h.pump();
  now = 301;
  h.pump();
  assert.equal(worldHoldPlateVisible(), false,
    'a fresh accepted compatibility pose is still live when the combat picture lacks its player row');
});

test('covered compatibility playback waits for the task and never takes a later birth', (t) => {
  const h = acceptedActorFixture(t, false);
  h.reply(1, { spawnInfos: [spawn(1, { occupantGeneration: h.actor.occupantGeneration, isPlayer: true })] });
  h.lane.runner.setClockActive(true);
  // Settle the initial UI fold before checking the ordinary flight path.
  h.reply(2, { commandSequence: h.posts.findLast(post => post.kind === 'clockCommand').commandSequence });
  const seen = [];
  h.bus.on('audio:cue', ({ id }) => seen.push(id));
  h.combatPublisher(1, 0)(10, 100);
  h.lane.runner.noteAnimationFrame();
  h.receive(clockReply(3, { events: [{ t: 'audio:cue', m: 'flight', p: { id: 3 } }] }));

  const options = { deferCoveredReplyPlayback: true, deferPoseProjection: true };
  assert.equal(h.lane.runner.prepareWithoutAdvance(options).compatibilityReplyDeferred, true);
  assert.equal(h.lane.runner.readPictureForPresentation()?.coverageTick, 10);
  assert.deepEqual(seen, []);
  h.receive(clockReply(4, { spawnInfos: [spawn(2)] }));
  h.lane.runner.finishDeferredCompatibilityFrame();
  assert.deepEqual(seen, [3]);
  assert.equal(h.state.entities.has(2), false, 'a reply arriving after preparation stays with the next boundary');

  assert.equal(h.lane.runner.prepareWithoutAdvance(options).compatibilityReplyDeferred, false);
  assert.equal(h.state.entities.has(2), true);
  assert.equal(h.diag().replyOnFrame.deferredForPicture, 1);
});

for (const shared of [true, false]) {
  test(`only the sealed Continue frame can cross a picture lifecycle change (${shared ? 'shared' : 'transfer'})`, (t) => {
    const h = acceptedActorFixture(t, shared);
    const admission = 7;
    h.state.render.admissionRunGeneration = admission;
    const restore = { admission, receipt: null, picture: null, submittedFrame: 0, uncoveredFrame: 0 };
    h.state.render.continueAdmission = restore;
    h.reply(1, { spawnInfos: [spawn(1, {
      occupantGeneration: h.actor.occupantGeneration, isPlayer: true, flags: h.actor.flags,
    })] });
    const row = h.state.entities.get(1);
    const actors = h.state.render.combatActors;
    const publish = h.combatPublisher(1, admission);
    const announceRestore = (tick, packetSequence) => {
      h.receive({ kind: 'continuePictureStaged', admission, epoch: 1, tick, packetSequence,
        playerId: 1, playerGeneration: h.actor.occupantGeneration });
    };

    announceRestore(10, publish(9, 900, { commit: 0 }));
    h.lane.runner.setLifecycleGeneration(1, { discardFlightInput: true });
    h.pump();
    assert.equal(restore.picture, null);
    assert.equal(actors.active, false, 'a stale zero-commit frame with mismatched coverage cannot take ownership');
    assert.equal(row.pos.x, 1);

    const staged = publish(10, 100, { lifecycleGeneration: 0, commit: 0 });
    h.pump();
    assert.equal(actors.active, false, 'a stale zero-commit frame waits for its exact receipt');
    announceRestore(10, staged);
    h.pump();
    assert.equal(restore.picture, restore.receipt, 'the held staged picture still unlocks Continue');
    assert.equal(actors.coverageTick, 10);
    assert.equal(row.pos.x, 100);

    publish(11, 999, { lifecycleGeneration: 0 });
    h.pump();
    assert.equal(restore.started, undefined, 'a stale advancing frame cannot mark Continue as started');
    assert.equal(actors.coverageTick, 10);
    assert.equal(row.pos.x, 100, 'the last displayed life stays in place while waiting for the current lifecycle');

    publish(12, 120);
    h.pump();
    assert.equal(restore.started, true);
    assert.equal(actors.coverageTick, 12);
    assert.equal(row.pos.x, 120);
  });

  test(`actor façade refreshes only changed coverage or writers (${shared ? 'shared' : 'transfer'})`, async (t) => {
    const h = acceptedActorFixture(t, shared);
    const spawnActor = (generation = h.actor.occupantGeneration) => spawn(1, {
      occupantGeneration: generation, isPlayer: true, flags: h.actor.flags,
    });
    h.reply(1, { spawnInfos: [spawnActor()] });
    const row = h.state.entities.get(1);
    const publish = h.combatPublisher(1, 0);
    if (!shared) publish(7, 70, { delivery: false });
    h.publishLegacy(8, 80, { pitch: 0.1 });
    h.pump();
    assert.equal(row.pos.x, 80, 'legacy pose applied before first combat ownership');
    assert.equal(h.state.render.combatActors.active, false);
    updateShipPitchPresentation(h.state, 1 / 60);
    assert.notEqual(row.pitch, 0.1);
    h.publishLegacy(9, 90, { omit: true });
    if (shared) publish(7, 70);
    else publish.deliver();
    h.pump();
    assert.equal(h.state.render.combatActors.owns(1, 41), true);
    assert.equal(row.pos.x, 80, 'first coverage cannot rewind a newer legacy pose during omission');
    assert.equal(row.pitch, 0.1, 'first coverage restores the held legacy angles');
    publish(10, 100);
    h.pump();
    assert.equal(row.pos.x, 100);
    assert.equal(h.diag().poseTable.facadeRows, 1);
    h.pump();
    assert.equal(h.diag().poseTable.facadeRows, 0, 'unchanged accepted samples do not visit the façade');

    let velocityWrites = 0;
    row.vel = new Proxy(row.vel, {
      set(target, key, value) { velocityWrites++; return Reflect.set(target, key, value); },
    });
    updateShipPitchPresentation(h.state, 1 / 60);
    const flightPitch = row.pitch;
    assert.ok(flightPitch < 0);
    h.pump();
    assert.equal(row.pitch, 0);
    assert.equal(velocityWrites, 0, 'cosmetic angle changes do not scatter the other pose fields');
    updateShipPitchPresentation(h.state, 1 / 60);
    assert.equal(row.pitch, flightPitch, 'cosmetic math still starts from the committed angle each callback');
    h.pump();

    h.publishLegacy(11, 110, { pitch: 0.2 });
    h.pump();
    assert.equal(row.pos.x, 110, 'newer compatibility coverage wins');
    h.publishLegacy(12, 120, { omit: true });
    h.pump();
    assert.equal(row.pos.x, 110, 'an omission cannot rewind past the usable compatibility sample');
    assert.equal(h.diag().poseTable.facadeRows, 0, 'the omitted sample stays in place without another scatter');
    updateShipPitchPresentation(h.state, 1 / 60);
    assert.notEqual(row.pitch, 0.2);
    h.pump();
    assert.equal(row.pitch, 0.2, 'an angle writer restores the held compatibility angle during omission');
    publish(10, 105);
    h.pump();
    assert.equal(row.pos.x, 110, 'an accepted picture that still falls behind cannot rewind the pose');

    h.reply(2, { entityVitals: [[1, { rot: 2, pitch: 2, vx: 90 }]] });
    assert.equal(row.rot, h.actor.rot);
    assert.equal(row.pitch, 0.2);
    assert.equal(row.vel.x, 0, 'reply vitals cannot displace the held compatibility pose');
    if (shared) {
      const envelope = bindSabEnvelopeChannel(h.posts[0].sabArena);
      assert.ok(envelope);
      h.pump();
      // Frames have stalled: past the frame-ownership window a late SAB reply applies as it
      // arrives (the shipped fallback), and the consume call must repair the rows it touched.
      await sleep(600);
      const late = clockReply(3, { spawnInfos: [spawnActor()], entityVitals: [[1, { hull: 77, pitch: 2, vx: 99 }]] });
      assert.ok(sabEnvelopePostReply(envelope, late, SAB_ENV_KIND.TICK_DONE));
      h.lane.runner.consumeLatestCompletedTick({});
      assert.equal(row.hull, 77, 'the late SAB reply was actually applied');
      assert.equal(row.pos.x, 110, 'the late SAB reply was repaired before the same frame drew');
      assert.equal(row.pitch, 0.2);
      assert.equal(row.vel.x, 0);
    } else {
      h.reply(3, {});
    }
    const rebuild = pack(10, [{ kind: 1, entityId: 1, x: 1 }]);
    h.reply(4, { journalFullRebuild: true, journalStart: 10, journalEnd: 11, pack: rebuild, spawnInfos: [spawnActor()] });
    assert.equal(h.state.entities.get(1), row);
    assert.equal(row.pos.x, 110, 'a same-life full rebuild restores the held compatibility pose');
    const transform = pack(11, [{ kind: 3, entityId: 1, x: 2 }]);
    h.reply(5, { journalStart: 11, journalEnd: 12, pack: transform });
    assert.equal(row.pos.x, 110, 'a journal transform cannot displace the held compatibility pose');

    publish(11, 111, { delivery: false });
    publish(12, 130);
    h.pump();
    assert.equal(row.pos.x, 130, 'the newest accepted picture skips the superseded one');
    assert.equal(row.pitch, 0, 'coverage retires the held compatibility pose');
    publish(13, 133, { admission: 1 });
    h.pump();
    assert.equal(row.pos.x, 130, 'a rejected picture cannot change the committed pose');

    h.actor.data.appearance = { ...h.actor.data.appearance, hullColor: '#aa1177' };
    h.publishLegacy(14, 140);
    publish(14, 141);
    h.pump();
    assert.equal(h.state.render.combatActors.handedBack(1, 41), true);
    assert.equal(row.pos.x, 141, 'same-tick handback publishes its committed pose');
    h.publishLegacy(15, 150);
    h.pump();
    assert.equal(row.pos.x, 150, 'newer compatibility poses take over a handed-back life');
    h.publishLegacy(16, 160, { omit: true });
    h.pump();
    assert.equal(row.pos.x, 150);
    h.lane.runner.setLifecycleGeneration(1);
    h.reply(6, { lifecycleGeneration: 1, spawnInfos: [spawnActor()] });
    assert.notEqual(row.pos.x, 150, 'a lifecycle change retires the retained compatibility pose');

    h.reply(7, { lifecycleGeneration: 1, spawnInfos: [spawnActor(42)] });
    const replacement = h.state.entities.get(1);
    assert.notEqual(replacement, row);
    assert.equal(replacement.pos.x, 1, 'neither retained source can move the next life of an ID');

    h.state.render.admissionRunGeneration = 1;
    h.actor.occupantGeneration = 42;
    h.actor.data.appearance = defaultShipAppearance('ship_kestrel');
    h.publishLegacy(1, 151, { lifecycleGeneration: 1 });
    h.pump();
    assert.equal(h.state.render.combatActors.active, false);
    assert.equal(replacement.pos.x, 151);
    const nextEpoch = h.combatPublisher(2, 1);
    nextEpoch(1, 160);
    h.pump();
    assert.equal(h.state.render.combatActors.epoch, 2);
    assert.equal(replacement.pos.x, 160);
  });
}

test('rosterSplit: combat replies keep entityList stable while the VFX list moves', (t) => {
  const { state, pump, receive, finish, lengthWrites } = makeLane(t, { entityListSpy: true });
  pump();
  receive(clockReply(1, {
    spawnInfos: [spawn(1), spawn(2)],
    weaponVfxProjectiles: [vfx(101)],
  }));
  finish();
  assert.deepEqual([...state.entities.keys()], [1, 2]);
  assert.equal(state.entityList.length, 2);
  assert.equal(state.weaponVfxProjectiles.length, 1);
  assert.ok(lengthWrites.length > 0, 'the first roster fill rewrote entityList');
  lengthWrites.length = 0;

  // Same roster, a second live projectile: only the VFX list is allowed to move.
  receive(clockReply(2, { weaponVfxProjectiles: [vfx(101), vfx(102)] }));
  finish();
  assert.equal(lengthWrites.length, 0,
    'entityList refilled for a VFX-only change — the combat hitch is back');
  assert.equal(state.weaponVfxProjectiles.length, 2);
  assert.equal(state.weaponVfxProjectiles[1].id, 102);

  // An alive flip on a VFX row still rebuilds the presented list (membership filter).
  receive(clockReply(3, { weaponVfxProjectiles: [vfx(101), vfx(102, { alive: false })] }));
  finish();
  assert.equal(lengthWrites.length, 0, 'entityList refilled on an alive flip');
  assert.deepEqual(state.weaponVfxProjectiles.map((r) => r.id), [101]);

  // A roster change is what refills entityList — the only thing that should.
  receive(clockReply(4, { spawnInfos: [spawn(3)], weaponVfxProjectiles: [] }));
  finish();
  assert.ok(lengthWrites.length > 0, 'a spawn did not refill entityList');
  assert.equal(state.entityList.length, 3);
  assert.equal(state.weaponVfxProjectiles.length, 0);
});

test('mirrorStep: a mass-spawn reply suspends mid-mirror and events still see applied state', (t) => {
  const { state, bus, pump, receive, diag } = makeLane(t);
  const seen = [];
  bus.on('probe:mirror', () => seen.push(state.entities.size));
  pump();
  receive(clockReply(1, {
    spawnInfos: spawnBatch(1000, 8000),
    events: [{ t: 'probe:mirror', p: {} }],
  }));
  const diagAfter = diag();
  if (!diagAfter.replySlices.open) {
    // Exceptionally fast host: the whole mirror fit in one slice. The ordering
    // contract is what matters — the event still saw the complete roster.
    assert.equal(seen[0], 8000);
    return;
  }
  assert.equal(seen.length, 0, 'an event replayed before its reply\'s mirror finished');
  let guard = 0;
  while (seen.length === 0 && guard++ < 2000) pump();
  assert.equal(seen[0], 8000, 'the first event observed the fully applied roster');
  assert.ok(diag().replySlices.resumed > 0, 'the parked mirror never resumed');
});

test('mirrorStep: a lifecycle reply steps its mirror, then replays events atomically', (t) => {
  const { state, bus, pump, receive, diag } = makeLane(t);
  const seen = [];
  bus.on('probe:mirror', () => seen.push('probe:mirror'));
  bus.on('sector:enter', () => seen.push('sector:enter'));
  pump();
  receive(clockReply(1, {
    spawnInfos: spawnBatch(2000, 8000),
    // sector:enter is a lifecycle boundary — its reply's events may not split, but its
    // mirror still slices. Trailing probes make the atomic block provably long.
    events: [{ t: 'sector:enter', p: {} },
      ...Array.from({ length: 40 }, () => ({ t: 'probe:mirror', p: {} }))],
  }));
  if (!diag().replySlices.open) {
    assert.equal(seen.length, 41, 'fast host: events still replayed after the mirror');
    return;
  }
  assert.equal(seen.length, 0, 'lifecycle events replayed before the mirror finished');
  let guard = 0;
  while (seen.length === 0 && guard++ < 2000) pump();
  assert.equal(seen[0], 'sector:enter', 'event order changed');
  assert.equal(seen.length, 41, 'a sliceable-looking gap split an atomic event block');
  assert.equal(state.entities.size, 8000);
});

test('mirrorStep: windowed journal folds visit every record exactly once', (t) => {
  const { state, pump, receive, finish } = makeLane(t);
  pump();
  receive(clockReply(1, { spawnInfos: [spawn(5), spawn(6)] }));
  finish();
  // 2000 transform records cross several MIRROR_RECORD_WINDOW boundaries.
  const records = Array.from({ length: 2000 }, (_, i) => ({
    kind: 3, entityId: 5, x: i, z: i * 0.5, generation: 1,
  }));
  records.push({ kind: 2, entityId: 6 });
  receive(clockReply(2, { journalStart: 10, journalEnd: 10 + records.length, pack: pack(10, records) }));
  // The fold may have parked mid-window; drain it before asserting the mirror.
  finish();
  assert.equal(state.entities.get(5).pos.x, 1999,
    'the last transform did not fold — a window was skipped or doubled');
  assert.equal(state.entities.has(6), false, 'the destroy record did not fold');
  assert.deepEqual([...state.entities.keys()], [5]);
});

test('drainCap: a deep backlog drains at the wall-clock cap, in order', (t) => {
  const { bus, pump, receive, diag } = makeLane(t);
  const emitted = [];
  bus.on('probe:drain', (p) => emitted.push(p.i));
  pump();
  // A heavy reply parks mid-mirror; twenty modest replies queue behind it.
  receive(clockReply(1, { spawnInfos: spawnBatch(4000, 8000) }));
  assert.ok(diag().replySlices.open, 'the heavy reply did not park — test premise failed');
  for (let i = 2; i <= 21; i++) {
    receive(clockReply(i, {
      spawnInfos: spawnBatch(20000 + i * 3000, 2000),
      events: [{ t: 'probe:drain', p: { i } }],
    }));
  }
  // A later receive may finish the parked reply and spend leftover budget on the
  // head of the queue — legal, as long as nothing emits out of order.
  let guard = 0;
  while (diag().replySlices.open && guard++ < 2000) pump();
  // The task that finishes the parked reply may spend its remaining cap on queued
  // replies — that is the design — but every event must still be in reply order.
  assert.deepEqual(emitted, Array.from({ length: emitted.length }, (_, k) => k + 2),
    'a queued reply jumped the parked one or drain order changed');
  // The cap is hard (the only path): a single drain task cannot land the whole remaining
  // backlog — every queued reply carries real mirror work, so the ~6 ms cap binds.
  pump();
  assert.ok(emitted.length < 20, `hard cap drained all ${emitted.length}/20 in one task`);
  assert.deepEqual(emitted, Array.from({ length: emitted.length }, (_, k) => k + 2),
    'drain order changed under the cap');
  // Under the cap the backlog still converges on an empty queue over further frames.
  guard = 0;
  while (emitted.length < 20 && guard++ < 2000) pump();
  assert.equal(emitted.length, 20, 'the capped drain did not converge on an empty queue');
  assert.deepEqual(emitted, Array.from({ length: 20 }, (_, k) => k + 2));
});

test('shedCosmetics: a stale reply drops fire-and-forget cues, keeps state events', async (t) => {
  const run = async () => {
    const { bus, pump, receive, diag } = makeLane(t);
    const seen = [];
    for (const type of ['audio:cue', 'presentation:vfxCue', 'camera:shake',
      'probe:keep', 'entity:killed', 'physics:impact']) {
      bus.on(type, (p) => seen.push([type, p && p.playerInvolved === true ? 'player' : 'other']));
    }
    // Reply 1 parks in its event phase for >250 ms so reply 2 ages past the stale gate.
    const spin = () => { const t0 = performance.now(); while (performance.now() - t0 < 1.5) { /* cue cost */ } };
    bus.on('probe:slow', spin);
    pump();
    receive(clockReply(1, {
      events: Array.from({ length: 200 }, () => ({ t: 'probe:slow', p: {} })),
    }));
    receive(clockReply(2, {
      events: [
        { t: 'audio:cue', p: { id: 'engine' } },
        { t: 'presentation:vfxCue', p: { id: 'spark' } },
        { t: 'camera:shake', p: { amount: 1 } },
        { t: 'physics:impact', p: { playerInvolved: false } },
        { t: 'probe:keep', p: {} },
        { t: 'entity:killed', p: { id: 7 } },
        { t: 'physics:impact', p: { playerInvolved: true } },
      ],
    }));
    // Let the drain timers age reply 2 past the 250 ms stale window, then finish reply 1.
    let guard = 0;
    while (!seen.some(([type]) => type === 'probe:keep') && guard++ < 500) {
      pump();
      await sleep(10);
    }
    const types = seen.filter(([type]) => type !== 'probe:slow').map(([type]) => type);
    return { types, shed: diag().replyQueue.cosmeticShed, kept: seen };
  };

  const on = await run();
  assert.deepEqual(on.types, ['probe:keep', 'entity:killed', 'physics:impact'],
    'a stale reply kept cosmetic cues it should have shed');
  assert.deepEqual(on.kept.filter(([t]) => t === 'physics:impact').map(([, k]) => k), ['player'],
    'the non-player impact should shed, the player impact must not');
  assert.ok(on.shed >= 4, `expected >=4 shed events, got ${on.shed}`);
});

test('shedCosmetics: coalesced events age by authoritative emit time, not reply arrival', (t) => {
  const { bus, pump, receive } = makeLane(t);
  const seen = [];
  for (const type of ['audio:cue', 'physics:impact', 'probe:keep', 'entity:killed']) {
    bus.on(type, (p) => seen.push([type, p && p.id]));
  }
  pump();
  receive(clockReply(1, {
    simTime: 10,
    events: [
      { t: 'physics:impact', p: { id: 'old-impact' }, s: 9.7 },
      { t: 'physics:impact', p: { id: 'fresh-impact' }, s: 9.9 },
      { t: 'audio:cue', p: { id: 'old-cue' }, s: 9.7 },
      { t: 'probe:keep', p: { id: 'state-fact' }, s: 9.7 },
      { t: 'entity:killed', p: { id: 'kill-fact' }, s: 9.7 },
    ],
  }));
  assert.deepEqual(seen, [
    ['physics:impact', 'fresh-impact'],
    ['probe:keep', 'state-fact'],
    ['entity:killed', 'kill-fact'],
  ], 'a freshly published merge replayed seconds-old cosmetics before the facts behind them');
});

test('shedCosmetics: a stale reply drops superseded same-entity events, keeps newest', async (t) => {
  const { bus, state, pump, receive, diag } = makeLane(t);
  state.playerId = 7; // the player's own ship is never deduped
  const seen = [];
  for (const type of ['ship:appearanceChanged', 'ship:statsChanged',
    'entity:killed', 'probe:tail']) {
    bus.on(type, (p) => seen.push([type, p && (p.id ?? p.shipId)]));
  }
  const spin = () => { const t0 = performance.now(); while (performance.now() - t0 < 1.5) { /* cue cost */ } };
  bus.on('probe:slow', spin);
  pump();
  receive(clockReply(1, {
    events: Array.from({ length: 200 }, () => ({ t: 'probe:slow', p: {} })),
  }));
  receive(clockReply(2, {
    events: [
      { t: 'ship:appearanceChanged', p: { id: 42 } },   // superseded by the later copy for 42
      { t: 'ship:appearanceChanged', p: { id: 7 } },    // player-owned: never deduped
      { t: 'ship:statsChanged', p: { shipId: 42 } },    // superseded by the later copy
      { t: 'ship:appearanceChanged', p: { id: 42 } },   // newest for (appearanceChanged, 42)
      { t: 'ship:appearanceChanged', p: { id: 7 } },    // player's second copy still replays
      { t: 'ship:statsChanged', p: { shipId: 42 } },    // newest for (statsChanged, 42)
      { t: 'entity:killed', p: { id: 42 } },            // lifecycle: never deduped
      { t: 'ship:appearanceChanged', p: { id: 9 } },    // different entity: kept
      { t: 'probe:tail', p: {} },
    ],
  }));
  // Reply 1's parked event phase ages reply 2 past the 250 ms stale window.
  let guard = 0;
  while (!seen.some(([type]) => type === 'probe:tail') && guard++ < 500) {
    pump();
    await sleep(10);
  }
  assert.deepEqual(seen, [
    ['ship:appearanceChanged', 7],
    ['ship:appearanceChanged', 42],
    ['ship:appearanceChanged', 7],
    ['ship:statsChanged', 42],
    ['entity:killed', 42],
    ['ship:appearanceChanged', 9],
    ['probe:tail', undefined],
  ], 'superseded same-entity copies replayed, or newest/order/player/lifecycle lost');
  assert.ok(diag().replyQueue.cosmeticShed >= 2, 'the two superseded copies were not shed');
});

// replyOnFrame (2026-11-22): while a real animation-frame loop is running, a reply that arrives
// between frames is only enqueued; the next frame boundary applies it. With no frame loop
// (headless, hidden tab, a test feeding replies by hand) a reply still applies as it arrives.
test('replyOnFrame: with animation frames arriving a reply waits for the frame boundary', (t) => {
  const h = makeLane(t);
  const seen = [];
  h.bus.on('probe:event', (p) => seen.push(p.n));
  const reply = (seq, n) => clockReply(seq, { events: [{ t: 'probe:event', p: { n }, m: 'flight' }] });

  h.receive(reply(1, 1));
  assert.deepEqual(seen, [1], 'no frame loop: the reply applies on arrival');

  h.lane.runner.noteAnimationFrame();
  h.pump();
  h.receive(reply(2, 2));
  h.receive(reply(3, 3));
  assert.deepEqual(seen, [1], 'frame loop live: the message task only enqueues');
  assert.equal(h.diag().replyQueue.pending, 2);
  assert.equal(h.diag().replyOnFrame.deferredToFrame, 2);

  // A preempted frame can exhaust the real wall-clock drain budget between replies.
  for (let frame = 0; frame < 8 && seen.length < 3; frame++) {
    h.lane.runner.noteAnimationFrame();
    h.pump();
    h.finish();
  }
  assert.deepEqual(seen, [1, 2, 3], 'frame boundaries apply them in order');
  assert.equal(h.diag().replyQueue.pending, 0);
});

const shutdownStorageKey = 'sf.save.shutdown-probe';
const shutdownWrite = (value) => [{ op: 'set', key: shutdownStorageKey, value }];

function spyOnShutdownStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const writes = [];
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() { return values.size; },
      key(index) { return [...values.keys()][index] ?? null; },
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) {
        values.set(key, value);
        if (key === shutdownStorageKey) writes.push(value);
      },
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return { writes, values };
}

test('shutdown applies parked, queued and unread SAB storage once, before the later bye', (t) => {
  const { writes, values } = spyOnShutdownStorage(t);
  const h = makeLane(t, { sabEnvelope: true });
  const envelope = bindSabEnvelopeChannel(h.posts[0].sabArena);
  assert.ok(envelope);
  const publish = (msg, tail) => sabEnvelopePostReply(envelope, msg, SAB_ENV_KIND.TICK_DONE, tail);
  const events = [];
  h.bus.on('probe:open', () => {
    events.push('open');
    const start = performance.now();
    while (performance.now() - start < 12) { /* reach the event slice budget */ }
  });
  h.bus.on('probe:closed', () => events.push('closed'));
  const closedEvent = { t: 'probe:closed', p: {}, m: 'flight' };

  h.pump();
  publish(clockReply(1, {
    storageOps: shutdownWrite('parked'),
    events: [{ t: 'probe:open', p: {}, m: 'flight' }, closedEvent],
  }));
  h.lane.runner.consumeLatestCompletedTick({});
  assert.equal(h.diag().replySlices.open, true);
  assert.deepEqual(writes, ['parked']);

  h.lane.runner.noteAnimationFrame();
  publish(clockReply(2, { storageOps: shutdownWrite('queued'), events: [closedEvent], spawnInfos: [spawn(82)] }));
  h.lane.runner.consumeLatestCompletedTick({});
  assert.equal(h.diag().replyQueue.pending, 1);
  h.lane.close();
  assert.deepEqual(writes, ['parked', 'queued']);

  publish(clockReply(3, { storageOps: shutdownWrite('shared'), events: [closedEvent], spawnInfos: [spawn(83)] }),
    new Uint8Array(envelope.layout.replyPayloadBytes));
  assert.equal(envelope.reply.cells.filter((cell) => Atomics.load(cell.head, SAB_ENV_STATUS) !== 0).length, 2,
    'the unread reply spans two cells');
  const bye = { kind: 'bye', seq: h.posts.at(-1).seq, storageOps: shutdownWrite('bye') };
  h.receive(bye);
  h.receive(bye);

  assert.deepEqual(writes, ['parked', 'queued', 'shared', 'bye']);
  assert.equal(values.get(shutdownStorageKey), 'bye');
  assert.equal(h.diag().closeComplete, true);
  assert.deepEqual(events, ['open']);
  assert.deepEqual([...h.state.entities], []);
  assert.equal(h.state.tick, 0);
});

// The channel no longer holds message events for the frame (in a shared realm the frame drains
// the reply ring; the transfer fallback dispatches on arrival), so queued and late transfer
// replies are the only storage carriers besides the bye.
test('shutdown preserves queued and late transfer storage without reopening the world', (t) => {
  const { writes } = spyOnShutdownStorage(t);
  const h = makeLane(t);
  const events = [];
  h.bus.on('probe:closed', () => events.push('closed'));
  const reply = (seq, value) => clockReply(seq, {
    storageOps: shutdownWrite(value), events: [{ t: 'probe:closed', p: {} }], spawnInfos: [spawn(seq)],
  });
  h.lane.runner.noteAnimationFrame();
  h.receive(reply(1, 'queued'));
  h.lane.close();
  h.receive(reply(3, 'late'));
  h.receive({ kind: 'tickDone', seq: 999, storageOps: shutdownWrite('in-flight') });
  h.receive({ kind: 'bye', seq: h.posts.at(-1).seq, storageOps: shutdownWrite('bye') });

  assert.deepEqual(writes, ['queued', 'late', 'in-flight', 'bye']);
  assert.equal(h.diag().closeComplete, true);
  assert.deepEqual(events, []);
  assert.equal(h.state.entities.size, 0);
});

test('shutdown post failure still drains published SAB storage', (t) => {
  const { writes } = spyOnShutdownStorage(t);
  const h = makeLane(t, { sabEnvelope: true, transport: {
    post(msg) { if (msg.kind === 'shutdown') throw new Error('channel stopped'); },
  } });
  const envelope = bindSabEnvelopeChannel(h.posts[0].sabArena);
  sabEnvelopePostReply(envelope, clockReply(1, { storageOps: shutdownWrite('shared'), spawnInfos: [spawn(1)] }),
    SAB_ENV_KIND.TICK_DONE);
  h.lane.close();

  assert.deepEqual(writes, ['shared']);
  assert.equal(h.diag().closeComplete, true);
  assert.equal(h.state.entities.size, 0);
});

test('a kill reaches ordinary listeners once whichever lane brings it first, even when the tick and sim time disagree', (t) => {
  const { bus, pump, receive } = makeLane(t);
  const kills = [];
  const paints = [];
  bus.on('entity:killed', (p) => kills.push(p && p.id));
  bus.on('entity:killed', (p) => paints.push(p && p.id), { presentation: true });
  pump();
  // Fast copy: stamped with a tick whose tick/60 is NOT the event's sim time (frozen steps
  // advance the tick alone), then the reliable copy of the same death arrives later.
  receive({ kind: 'requiredGameplayFact', factKind: 'entity:killed', epoch: 1,
    lifecycleGeneration: 0, tick: 900, payload: { id: 77, killerId: 1, occupantGeneration: 3, simTime: 12.4 } });
  receive(clockReply(1, {
    simTime: 12.5,
    events: [
      { t: 'entity:killed', p: { id: 77, killerId: 1, occupantGeneration: 3, simTime: 12.4 }, s: 12.4 },
      { t: 'entity:killed', p: { id: 78, killerId: 1, occupantGeneration: 1, simTime: 12.4 }, s: 12.4 },
      // The same id recycled for a new body and killed later is a NEW kill.
      { t: 'entity:killed', p: { id: 77, killerId: 1, occupantGeneration: 4, simTime: 14.0 }, s: 14.0 },
    ],
  }));
  assert.deepEqual(kills, [77, 78, 77], 'a kill must count once, and a recycled id killed again must count again');
  if (typeof bus.drainPresentationTail === 'function') bus.drainPresentationTail(Infinity);
  assert.deepEqual(paints.sort(), [77, 77, 78], 'an uncaptured kill still paints once from its reliable copy');
});
