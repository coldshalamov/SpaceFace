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
import { bindSabEnvelopeChannel, SAB_ENV_KIND, SAB_ENV_STATUS, sabEnvelopePostReply } from '../src/sim/runtime/simSabEnvelope.js';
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
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false }, combatDrawPackets: combatDraw ? COMBAT_DRAW_PACKET_SCHEMA : undefined });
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

// replyOnFrame (2026-11-22): while a real animation-frame loop is running, a reply that arrives
// between frames is only enqueued; the next frame boundary applies it. With no frame loop
// (headless, hidden tab, a test feeding replies by hand) a reply still applies as it arrives.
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

// The channel no longer holds message events for the frame (in a shared realm the frame drains
// the reply ring; the transfer fallback dispatches on arrival), so queued and late transfer
// replies are the only storage carriers besides the bye.