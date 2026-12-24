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
import { writeLeanTurnRecords } from '../src/core/leanTurnPublish.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';
import { SimEventRingProducer } from '../src/core/simEventRing.js';
import { createRenderTable, createRenderTableWriter } from '../src/core/renderTable.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import {
  createRepresentativeCombatActorWriter, makeSwarmStockVisualSpec,
} from '../src/runtime/representativeCombatActors.js';
import { fillCombatBeamRows } from '../src/runtime/combatBeamFrames.js';
import { fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { SHIPPED_WEAPONS } from '../src/data/weapons.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import {
  clearWorldHoldPlate, submitWorldHoldPicture, worldHoldPlateVisible, worldHoldPlateWillClearOnSubmit,
} from '../src/render/focusPausePlate.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';

// A proxy on state.entityList counts every `length` write: a refill always writes
// length (the `length = 0` clear plus each push), a skipped reconcile writes nothing.
function makeLane(t, { entityListSpy = false, sabEnvelope = false, combatDraw = false, transport = {},
  initParts = null, leanTransport = null } = {}) {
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
      ...(initParts ? { simInitParts: initParts } : {}),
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
  receive({ kind: 'ready', seq: posts[0].seq,
    leanTransport: leanTransport ?? { enabled: true, ringMode: 'spill', renderTable: false },
    combatDrawPackets: combatDraw ? COMBAT_DRAW_PACKET_SCHEMA : undefined });
  const diag = () => lane.getDiagnostics();
  const pump = () => lane.runner.prepareWithoutAdvance();
  // Any reply may park mid-mirror when the host is contended (node --test runs
  // files in parallel): drain it before asserting the mirror it produced.
  const finish = () => {
    let guard = 0;
    while (diag().replySlices.open && guard++ < 4000) pump();
  };
  return {
    posts, lane, state, bus, lengthWrites, initParts,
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

  h.lane.runner.setClockActive(true);
  const first = h.publishPose({ tick: 1, lifecycleGeneration: 0 });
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
  h.receive(h.publishPose({ tick: 2, lifecycleGeneration: 0 }));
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
  h.receive(h.publishPose({ tick: 3, lifecycleGeneration: 0 }));
  h.pump();
  assert.equal(worldHoldPlateVisible(), true, 'an accepted transfer from the old lifecycle cannot satisfy the new one');
  now = 1102;
  h.receive(h.publishPose({ tick: 4, lifecycleGeneration: 1 }));
  h.pump();
  assert.equal(worldHoldPlateWillClearOnSubmit(), true);
});

test('late pictures from a slow worker keep a live round free of the Loading word', (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const plates = [];
  let queued = [];
  const put = { document: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild: (el) => plates.push(el) } },
    requestAnimationFrame: (fn) => queued.push(fn) };
  const restore = Object.keys(put).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const key of Object.keys(put)) Object.defineProperty(globalThis, key, { configurable: true, value: put[key] });
  t.after(() => {
    clearWorldHoldPlate();
    for (const [key, was] of restore) if (was) Object.defineProperty(globalThis, key, was); else delete globalThis[key];
  });
  const parts = buildSimInitParts();
  const h = makeLane(t, {
    combatDraw: true, initParts: parts,
    leanTransport: { enabled: true, ringMode: 'ring', renderTable: true, renderRoster: true, transferRoster: false },
  });
  const writer = createRenderTableWriter(parts.renderTableDescriptor, {
    actors: createRepresentativeCombatActorWriter(),
    groups: { beams: fillCombatBeamRows, tether: fillCommittedLine, projectiles: createProjectileDrawWriter() },
  });
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
  };
  const { state } = h;
  Object.assign(state, { playerId: 1, entities: new Map([[1, player]]), entityList: [player],
    entityIndex: { ready: true, projectiles: [] }, player: { tether: { active: false } },
    combat: { attachments: { byId: {} }, beams: [] } });
  state.render.admissionRunGeneration = 7;
  h.lane.runner.setClockActive(true);
  const frame = () => {
    const due = queued;
    queued = [];
    for (const fn of due) fn();
    h.pump();
  };
  frame();
  // The worker finishes a tick every 300 ms and each one is 250 ms old by the time the page has it.
  for (let tick = 1; tick <= 8; tick++) {
    now += 150;
    frame();
    now += 150;
    state.tick = tick;
    state.simTime = tick / 60;
    writer.writeTick(state, tick, state.simTime, 0, null,
      { lifecycleGeneration: h.lane.runner.getLifecycleGeneration(), stepCount: tick, appliedCommandSequence: 1 }, null, {
        epoch: 1, sequence: tick, admissionGeneration: 7, gameplayCommit: tick, physicsCommit: tick,
        resolvedInputSequence: 0, stepCount: tick, timeOrigin: performance.timeOrigin, monotonicMs: now - 250, outcomeSequence: 0,
      });
    frame();
    assert.equal(h.diag().worldRun.pictureStale, true, 'the picture is an old one');
    assert.equal(worldHoldPlateVisible(), true);
    assert.equal(plates.at(-1).style.opacity, '0', 'but it is a new one, so nothing is written over it');
  }
  assert.equal(plates.length, 1, 'one hold the whole way: 2.4 s of late pictures and not a word');
  now += 16;
  frame();
  assert.match(plates[0].style.transition, / 3000ms$/, 'if they stop coming the word still has its turn');
});

test('shared RTB2 publishes births, retirements, shot, beam and rope together and retires on admission change', (t) => {
  const parts = buildSimInitParts();
  const h = makeLane(t, {
    combatDraw: true, initParts: parts,
    leanTransport: { enabled: true, ringMode: 'ring', renderTable: true, renderRoster: true, transferRoster: false },
  });
  const beamWeapon = SHIPPED_WEAPONS.find((def) => def.id === 'wpn_beam_laser_m')?.id ?? SHIPPED_WEAPONS[0].id;
  const actors = createRepresentativeCombatActorWriter();
  const writer = createRenderTableWriter(parts.renderTableDescriptor, {
    actors,
    groups: { beams: fillCombatBeamRows, tether: fillCommittedLine, projectiles: createProjectileDrawWriter() },
  });
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
  };
  const target = {
    ...makeSwarmStockVisualSpec('wasp_swarmer'),
    id: 2, occupantGeneration: 42, alive: true, pos: { x: 17, y: 0, z: -2 }, vel: { x: -4, y: 0, z: 1 }, rot: 0,
  };
  const bolt = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 1, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, rot: 0, data: { weaponId: 'wp_pulse_pistol' },
  };
  const link = {
    id: 'att_000123', state: 'active', ownerId: 1, ownerGeneration: 41, targetId: 2, targetGeneration: 42,
    sourceAnchorLocal: { x: 0, z: 0 }, targetAnchorLocal: { x: 0, z: 0 },
  };
  const state = h.state;
  state.playerId = 1;
  state.entities = new Map([[1, player], [2, target]]);
  state.entityList = [player, target];
  state.entityIndex = { ready: true, projectiles: [bolt] };
  state.player = { tether: { active: true, targetId: 2, attachmentId: link.id, phase: 'loaded', restLength: 30, strain: 0, load: 0, reelStrength: 1, strainGlow: 0 } };
  state.combat = {
    attachments: { byId: { [link.id]: link } },
    beams: [{ ownerId: 1, sourceLife: 41, beamBurst: 2, weaponId: beamWeapon, beamKey: '1:0',
      from: { x: player.pos.x, z: player.pos.z }, to: { x: target.pos.x, z: target.pos.z } }],
  };
  state.render.admissionRunGeneration = 7;
  h.pump();
  const publish = (tick, sequence, epoch, admissionGeneration) => {
    state.tick = tick;
    state.simTime = tick / 60;
    const combat = {
      epoch, sequence, admissionGeneration, gameplayCommit: tick, physicsCommit: tick,
      resolvedInputSequence: 0, stepCount: tick, timeOrigin: 0, monotonicMs: tick * 1000 / 60, outcomeSequence: 0,
    };
    writer.writeTick(state, tick, state.simTime, 0, null,
      { lifecycleGeneration: h.lane.runner.getLifecycleGeneration(), stepCount: tick, appliedCommandSequence: 1 },
      null, combat);
    h.pump();
  };
  publish(10, 1, 1, 7);
  const actorsView = state.render.combatActors;
  assert.equal(actorsView.active, true, 'shared RTB2 activates the committed combat picture');
  assert.equal(actorsView.entities.get(1)?.occupantGeneration, 41, 'birth of the player actor');
  assert.equal(actorsView.entities.get(2)?.occupantGeneration, 42, 'birth of the target actor');
  assert.equal(state.weaponVfxProjectiles.some((row) => row.id === 24), true, 'shot from the RTB2 projectile group');
  assert.equal(state.render.combatBeams.beams.length, 1, 'beam from the RTB2 beam group');
  assert.equal(state.render.combatBeams.beams[0].weaponId, beamWeapon);
  assert.equal(state.render.combatLine.managed, true);
  assert.equal(state.render.combatLine.tether?.targetGeneration, 42, 'rope from the RTB2 tether group');

  // Retirement: the target leaves the roster; a new actor arrives on the next tick.
  state.entities.delete(2);
  state.entityList = [player];
  state.player.tether = { active: false };
  state.combat.beams = [];
  publish(11, 2, 1, 7);
  assert.equal(actorsView.removedAt(2, 42)?.generation, 42, 'retired actor leaves the picture');
  assert.equal(state.render.combatBeams.beams.length, 0);
  assert.equal(state.render.combatLine.tether, null);
  assert.equal(state.render.combatLine.cut, true, 'the picture is told the line was cut, so a late player mirror cannot redraw it');
  const replacement = { ...target, id: 3, occupantGeneration: 43, pos: { x: 30, y: 0, z: 4 } };
  state.entities.set(3, replacement);
  state.entityList = [player, replacement];
  link.targetId = 3;
  link.targetGeneration = 43;
  state.player.tether = { active: true, targetId: 3, attachmentId: link.id, phase: 'loaded', restLength: 30, strain: 0, load: 0, reelStrength: 1, strainGlow: 0 };
  state.combat.beams = [{ ownerId: 1, sourceLife: 41, beamBurst: 3, weaponId: beamWeapon, beamKey: '1:0',
    from: { x: player.pos.x, z: player.pos.z }, to: { x: replacement.pos.x, z: replacement.pos.z } }];
  publish(12, 3, 1, 7);
  assert.equal(actorsView.entities.get(3)?.occupantGeneration, 43, 'new birth on the shared roster');
  assert.equal(state.render.combatLine.tether?.targetGeneration, 43);
  assert.equal(state.render.combatBeams.beams.length, 1);

  // Admission change retires the old picture; the new epoch's table frame is accepted whole.
  state.render.admissionRunGeneration = 8;
  h.pump();
  assert.equal(actorsView.active, false, 'admission change clears the committed picture');
  assert.equal(state.render.combatLine.managed, false);
  assert.equal(state.render.combatBeams.active, false);
  publish(13, 1, 2, 8);
  assert.equal(actorsView.active, true, 'the new admission publishes its own shared frame');
  assert.equal(actorsView.entities.get(3)?.occupantGeneration, 43);
  assert.equal(state.render.combatLine.tether?.targetGeneration, 43);
  assert.equal(state.render.combatBeams.beams.length, 1);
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
  let parts;
  if (shared) {
    parts = buildSimInitParts();
  } else {
    const isolation = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
    Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: false });
    try { parts = buildSimInitParts(); } finally {
      if (isolation) Object.defineProperty(globalThis, 'crossOriginIsolated', isolation);
      else delete globalThis.crossOriginIsolated;
    }
  }
  const harness = makeLane(t, {
    combatDraw: true, sabEnvelope: shared, initParts: parts,
    leanTransport: {
      enabled: true, ringMode: shared ? 'ring' : 'spill',
      renderTable: true, renderRoster: true, transferRoster: !shared,
    },
  });
  const { posts, receive, lane, pump, finish } = harness;
  const actor = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true,
    flags: { boosting: true }, pitch: 0, bank: 0, vel: { x: 3, y: 0, z: 0 },
    pos: { x: 10, y: 0, z: 0 }, rot: 0, hull: 100, hullMax: 100, shield: 50, shieldMax: 50,
  };
  const source = { playerId: 1, entityList: [actor], entities: new Map([[1, actor]]), tick: 1, simTime: 1 / 60 };
  const table = shared ? parts.renderTableDescriptor : createRenderTable({ transfer: true, capacity: 64 });
  const writer = createRenderTableWriter(table);
  let transferSequence = 0;
  function publishPose({ tick = 1, x = 10, pitch = 0, lifecycleGeneration = 0 } = {}) {
    source.tick = tick;
    source.simTime = tick / 60;
    actor.pos.x = x;
    actor.pitch = pitch;
    writer.writeTick(source, tick, source.simTime, 0, null,
      { lifecycleGeneration, stepCount: tick, appliedCommandSequence: 0 });
    actor.pitch = 0;
    if (shared) return { kind: 'poseTable', sequence: writer.getStats().writes };
    const buffer = writer.takeTransfer();
    assert.ok(buffer, 'a transferable RTB2 roster buffer');
    return { kind: 'poseTable', sequence: ++transferSequence, buffer };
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
  return { ...harness, actor, source, writer, publishPose, reply };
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

test('stale backlog shed classifies in one pass and survives a budget-sliced drain', (t) => {
  const parts = buildSimInitParts();
  const h = makeLane(t, {
    combatDraw: true, sabEnvelope: true, initParts: parts,
    leanTransport: { enabled: true, ringMode: 'spill', renderTable: true, renderRoster: true, transferRoster: false },
  });
  const actor = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true,
    flags: { boosting: true }, pitch: 0, bank: 0, vel: { x: 3, y: 0, z: 0 },
    pos: { x: 10, y: 0, z: 0 }, rot: 0, hull: 100, hullMax: 100, shield: 50, shieldMax: 50,
  };
  const source = { playerId: 1, entityList: [actor], entities: new Map([[1, actor]]), tick: 40, simTime: 40 / 60 };
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  h.state.playerId = 1;
  // The shared render table runs a quarter second ahead of the turn: tick-10 events are
  // stale, tick-40 events are fresh, and an event with no emit time falls back to not-stale.
  writer.writeTick(source, 40, 40 / 60, 0, null,
    { lifecycleGeneration: 0, stepCount: 40, appliedCommandSequence: 0 });

  const heard = [];
  const capture = (payload) => {
    heard.push(payload?.n);
    const until = performance.now() + 2;
    while (performance.now() < until) { /* slow listener: forces the drain to slice */ }
  };
  for (const type of ['ship:appearanceChanged', 'ship:massChanged', 'ship:statsChanged',
    'audio:cue', 'presentation:vfxCue', 'physics:impact', 'entity:killed']) {
    h.bus.on(type, capture);
  }

  const old = 10 / 60;
  const fresh = 40 / 60;
  const events = [
    // Superseded stale copies drop; the newest stale copy per (type, id, generation) survives.
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'app-old' }, s: old, shipAppearanceGeneration: 41 },
    { t: 'audio:cue', p: { n: 'old-cue' }, s: old },
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'app-gen41' }, s: old, shipAppearanceGeneration: 41 },
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'app-gen42' }, s: old, shipAppearanceGeneration: 42 },
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'app-fresh' }, s: fresh, shipAppearanceGeneration: 41 },
    // Player protections: the player's own ship, and a payload naming a player, never shed.
    { t: 'ship:appearanceChanged', p: { id: 1, n: 'app-player' }, s: old, shipAppearanceGeneration: 41 },
    { t: 'ship:massChanged', p: { id: 7, playerId: 999, n: 'mass-playerid' }, s: old, shipAppearanceGeneration: 41 },
    { t: 'presentation:vfxCue', p: { n: 'old-vfx' }, s: old },
    { t: 'physics:impact', p: { n: 'impact-npc', playerInvolved: false }, s: old },
    { t: 'physics:impact', p: { n: 'impact-player', playerInvolved: true }, s: old },
    { t: 'entity:killed', p: { n: 'kill', id: 55 }, s: old },
    { t: 'audio:cue', p: { n: 'fresh-cue' }, s: fresh },
    { t: 'audio:cue', p: { n: 'cue-no-s' } },
    // Ordinary coalescing stays independent of the stale shed: fresh duplicates still collapse.
    { t: 'ship:statsChanged', p: { shipId: 9, n: 'stats-old' }, s: fresh },
    { t: 'ship:statsChanged', p: { shipId: 9, n: 'stats-new' }, s: fresh },
    { t: 'ship:massChanged', p: { id: 7, n: 'mass-old' }, s: old, shipAppearanceGeneration: 41 },
    { t: 'ship:massChanged', p: { id: 7, n: 'mass-new' }, s: old, shipAppearanceGeneration: 41 },
  ].map((ev) => ({ lane: 'sim', m: 'flight', es: 0, ...ev }));
  const producer = new SimEventRingProducer(null);
  const pack = { count: 0, start: 0, end: 0 };
  writeLeanTurnRecords(producer, { tick: 10, stateTick: 10, simTime: old, lifecycleGeneration: 0,
    pack, events }, { boundaries: [], durableSequence: 0 });

  const transport = () => h.diag().lean.transport;
  const drainUntilIdle = () => {
    let guard = 0;
    while (transport().bufferedEvents > 0 && guard++ < 200) h.pump();
  };
  h.pump(); // frame boundary just served: the durable drain runs inside the frame budget and slices
  h.receive({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  assert.ok(transport().bufferedEvents > 0, 'the slow listener slices the first drain mid-turn');
  drainUntilIdle();
  assert.deepEqual(heard, [
    'app-gen41', 'app-gen42', 'app-fresh', 'app-player', 'mass-playerid',
    'impact-player', 'kill', 'fresh-cue', 'cue-no-s', 'stats-new', 'mass-new',
  ]);
  assert.equal(transport().cosmeticShed, 5, 'app-old, old-cue, old-vfx, impact-npc and mass-old shed');
  assert.ok(transport().eventSlices > 0, 'the turn replayed across slices on the same skip set');

  // A turn with nothing stale sheds nothing (the null path) and replays whole.
  writeLeanTurnRecords(producer, { tick: 11, stateTick: 11, simTime: old, lifecycleGeneration: 0,
    pack, events: [{ t: 'audio:cue', p: { n: 'turn2-cue' }, s: fresh, lane: 'sim', m: 'flight', es: 0 }] },
  { boundaries: [], durableSequence: 0 });
  h.receive({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  drainUntilIdle();
  assert.equal(heard.at(-1), 'turn2-cue');
  assert.equal(transport().cosmeticShed, 5, 'a fresh-only turn sheds nothing');
});