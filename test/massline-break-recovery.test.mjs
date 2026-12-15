import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { createDynamicBufferCoordinator, disposeDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { vfx } from '../src/render/vfx.js';
import { isAttachable, tetherGameplay } from '../src/systems/tetherGameplay.js';

const DT = 1 / 60;

function asteroid(id = 2) {
  return {
    id,
    type: 'asteroid',
    team: null,
    alive: true,
    pos: { x: 180, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 14,
    mass: 640,
    collides: true,
    data: { typeId: 'ast_common_rock' },
  };
}

function playerShip() {
  return {
    id: 1,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 12, z: -4 },
    rot: 0,
    radius: 8,
    mass: 16,
    maxSpeed: 218,
    flags: {},
  };
}

function stubCombatPhysics() {
  const joints = new Map();
  return {
    createAttachment(input) {
      const handle = {
        id: input.attachmentId,
        attachmentId: input.attachmentId,
        ownerId: input.ownerId,
        targetId: input.targetId,
      };
      joints.set(input.attachmentId, handle);
      return handle;
    },
    cutAttachment(input) {
      joints.delete(input.attachmentId);
      return true;
    },
    setAttachmentReel() { return true; },
    getAttachmentTelemetry() { return null; },
  };
}

function makeSpatialHash(entityList) {
  return {
    diagnostics: { activeBuckets: 1 },
    queryRadius(x, z, radius, out) {
      for (const e of entityList) {
        if (!e || !e.pos || e.alive === false) continue;
        const d = Math.hypot(e.pos.x - x, e.pos.z - z);
        if (d <= radius + (e.radius || 0)) out.push(e);
      }
    },
  };
}

function fireLatch(h) {
  h.state.input.actions.tetherFire = true;
  h.system.update(DT, h.state);
  h.state.input.actions.tetherFire = false;
  // The latch receipt is consumed this tick; the HUD/VFX mirror paints on the following tick.
  h.system.update(DT, h.state);
}

function activeAttachmentId(h) {
  return h.state.player.tether.attachmentId
    || h.attachments.listForEntity(h.p.id, true)[0]?.id
    || null;
}

function buildLatchHarness() {
  const p = playerShip();
  const rock = asteroid();
  const entityList = [p, rock];
  const state = {
    mode: 'flight',
    simTime: 1,
    tick: 60,
    playerId: p.id,
    player: {
      heat: 0,
      targetId: null,
      tether: {
        active: false, targetId: null, strain: 0, load: 0,
        attachmentId: null, restLength: 0, phase: 'slack',
      },
    },
    entities: new Map(entityList.map((e) => [e.id, e])),
    entityList,
    spatialHash: makeSpatialHash(entityList),
    input: {
      aimWorld: { x: rock.pos.x, z: rock.pos.z },
      aimAngle: 0,
      tetherMode: null,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0 },
    },
    combat: null,
  };
  ensureCombatState(state);

  const bus = createBus();
  const events = { latched: [], broke: [] };
  bus.on('tether:latched', (payload) => events.latched.push(payload));
  bus.on('tether:broke', (payload) => events.broke.push(payload));

  const catalog = createCombatCatalog();
  const helpers = { combatPhysics: stubCombatPhysics() };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = {
    get(name) {
      if (name === 'actions' || name === 'combat') return { kernel };
      return null;
    },
  };

  const system = Object.assign({}, tetherGameplay);
  system.init({ state, bus, helpers, registry });
  return { state, p, rock, bus, events, system, attachments };
}

function makeSnapHarness({ targetPresent = true, burstThrows = false } = {}) {
  const player = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 10, z: 0 }, rot: 0, radius: 9,
  };
  const target = {
    id: 'rock', type: 'asteroid', alive: true,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
  };
  const entities = new Map([[player.id, player]]);
  if (targetPresent) entities.set(target.id, target);

  const harness = Object.create(vfx);
  harness._scene = {};
  harness.state = { playerId: player.id };
  harness.helpers = { player: () => player };
  harness._tetherCable = {
    fade: 1,
    snapAge: 999,
    latchAge: 1,
    fadeRate: 0,
    wasActive: true,
    lastSourceId: player.id,
    lastTargetId: target.id,
    lastAttachmentId: 'att-1',
    lastRemote: false,
    endpointScratch: {},
  };
  harness._burst = 1;
  harness._c0 = { set() { return this; } };
  harness._c1 = { set() { return this; } };
  harness._emitJuiceCue = () => {};
  harness._ent = (id) => entities.get(id) || null;
  harness._spawnParticle = () => {
    if (burstThrows) throw new Error('particle owner invalid');
  };
  harness._spawnSprite = () => {
    if (burstThrows) throw new Error('sprite owner invalid');
  };
  harness._flashLight = () => {};
  return { harness, player, target, entities };
}

test('asteroids stay attachable so a break is an event, not a missing latch', () => {
  assert.equal(isAttachable(asteroid()), true);
});

test('destroying a latched asteroid clears the HUD Massline mirror without NaN motion', () => {
  const h = buildLatchHarness();
  fireLatch(h);

  assert.equal(h.events.latched.length, 1);
  assert.equal(h.state.player.tether.active, true);
  assert.equal(h.state.player.tether.targetId, h.rock.id);

  const attachmentId = activeAttachmentId(h);
  h.rock.alive = false;
  h.state.entities.delete(h.rock.id);
  h.attachments.breakAttachment(attachmentId, 'entity_destroyed', h.rock.id);

  assert.equal(h.events.broke.length, 0,
    'an out-of-update authority break defers its tether:broke echo past the tether:broken dispatch');
  assert.equal(h.state.player.tether.active, false, 'HUD mirror must drop LOCKED on the break, not the next tick');
  h.system.update(DT, h.state);
  assert.equal(h.events.broke.length, 1, 'the next in-update reconcile still delivers the receipt');
  assert.notEqual(h.events.broke[0].reason, 'tether_cut');
  assert.equal(Number.isFinite(h.p.pos.x) && Number.isFinite(h.p.pos.z), true);
  assert.equal(Number.isFinite(h.p.vel.x) && Number.isFinite(h.p.vel.z), true);
});

test('a player cut does not emit MASSLINE BROKEN and clears LOCKED immediately', () => {
  const h = buildLatchHarness();
  fireLatch(h);
  assert.equal(h.state.player.tether.active, true);
  h.events.broke.length = 0;

  h.state.input.actions.massline = { cut: true };
  h.system.update(DT, h.state);
  h.state.input.actions.massline = null;

  assert.equal(h.events.broke.length, 0, 'ordinary player cut must not toast MASSLINE BROKEN');
  assert.equal(h.state.player.tether.active, false);
});

test('an out-of-band player cut clears LOCKED immediately without a break toast', () => {
  const h = buildLatchHarness();
  fireLatch(h);
  assert.equal(h.state.player.tether.active, true);
  h.events.broke.length = 0;

  h.attachments.cut(activeAttachmentId(h), h.p.id, 'tether_cut');

  assert.equal(h.events.broke.length, 0, 'external player cut must remain a release, not a break');
  assert.equal(h.state.player.tether.active, false, 'authority cut must clear the HUD before another tick');
});

test('HUD overlay still paints the broken Massline after a VFX throw', (t) => {
  t.mock.method(console, 'error', () => {});
  const h = buildLatchHarness();
  fireLatch(h);
  h.attachments.breakAttachment(activeAttachmentId(h), 'entity_destroyed', h.rock.id);
  assert.equal(h.state.player.tether.active, false);

  let paintedActive = null;
  const accepted = runRenderUpdatePhase({
    state: h.state,
    render: {
      prepareFrame() { return true; },
      drawPreparedFrame() {},
    },
    vfx: {
      update() { throw new Error('tether snap burst'); },
    },
    feel: { frame() {} },
    ui: {
      frame() {
        paintedActive = !!(h.state.player && h.state.player.tether && h.state.player.tether.active);
      },
    },
    presentationFrame: { worldFrame: beginWorldFrame({ wallDt: DT }) },
  });

  assert.equal(accepted, true);
  assert.equal(paintedActive, false);
});

test('a snap still starts the ribbon fade when the asteroid is already gone', () => {
  const { harness } = makeSnapHarness({ targetPresent: false });
  const handled = harness._onTetherSnap({
    targetId: 'rock',
    attachmentId: 'att-1',
    reason: 'entity_destroyed',
  });
  assert.equal(handled, true);
  assert.equal(harness._tetherCable.snapAge, 0);
  assert.equal(harness._tetherCable.wasActive, false);
  assert.ok(harness._tetherCable.fadeRate > 1);
  assert.equal(harness._tetherCable.fade, 1);
});

test('a throwing snap burst still leaves the ribbon in fade-out', () => {
  const { harness } = makeSnapHarness({ targetPresent: true, burstThrows: true });
  const handled = harness._onTetherSnap({
    targetId: 'rock',
    attachmentId: 'att-1',
    reason: 'entity_destroyed',
  });
  assert.equal(handled, true);
  assert.equal(harness._tetherCable.snapAge, 0);
  assert.equal(harness._tetherCable.wasActive, false);
  assert.ok(harness._tetherCable.fadeRate > 1);
});

test('invalid particle buffers fail closed instead of throwing every frame', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = createGpuParticlePool(scene);
  const { owner, mesh } = pool.families.shard;
  const emit = () => pool.spawnShard(0, 0, 0, 1, 0, 1, 1, 2, 0.1, 1, 1, 1, 1, 1, 1, 0, 0, 2, 0.2, 0);
  try {
    assert.equal(emit(), 0);
    pool.advance(DT);
    pool.commit();
    assert.equal(mesh.count, 1);
    owner.release();
    assert.equal(emit(), -1);
    assert.doesNotThrow(() => pool.commit());
    assert.equal(mesh.count, 0);
  } finally { pool.dispose(); disposeDynamicBufferCoordinator(coordinator); }
});

// W2 finding: a break receipt captured out-of-update must not outlive the run boundary —
// the held echo belongs to the pre-exit / pre-death run and would otherwise emit into a
// foreign context (recycled targetId, crack-then-snap past the dedupe window).
test('a deferred break echo held across sector:exit never emits into the next sector', () => {
  const h = buildLatchHarness();
  fireLatch(h);
  assert.ok(activeAttachmentId(h), 'latched');

  // Out-of-update authority break: the reconcile captures the echo for the next update.
  h.attachments.breakAttachment(activeAttachmentId(h), 'entity_destroyed', 'test_break');
  assert.ok(h.system._deferredLineEcho, 'the receipt is deferred, not dropped or doubled');

  h.bus.emit('sector:exit', { sectorId: 'fixture_out' });
  h.system.update(DT, h.state);
  assert.equal(h.events.broke.length, 0, 'a held echo cannot bleed into the next sector');
});

test('a deferred break echo held across player:death never emits into the recovery run', () => {
  const h = buildLatchHarness();
  fireLatch(h);
  h.attachments.breakAttachment(activeAttachmentId(h), 'entity_destroyed', 'test_break');
  assert.ok(h.system._deferredLineEcho);

  h.bus.emit('player:death', { killerId: null, recoverable: true });
  h.system.update(DT, h.state);
  assert.equal(h.events.broke.length, 0, 'a held echo cannot bleed into the recovery run');
});

test('control: without a boundary the same deferred echo flushes on the next update', () => {
  const h = buildLatchHarness();
  fireLatch(h);
  h.attachments.breakAttachment(activeAttachmentId(h), 'entity_destroyed', 'test_break');
  h.system.update(DT, h.state);
  assert.equal(h.events.broke.length, 1, 'in-run echoes still deliver one tick late');
});

test('THROW-01: a tap on a latched station cuts the line (a click is never a no-op)', () => {
  const h = buildLatchHarness();
  h.rock.type = 'station'; h.rock.team = 0; h.rock.mass = 100000; h.rock.data = { roomOwner: 'survival-arena', roomKind: 'plate' };
  fireLatch(h);
  assert.equal(h.state.player.tether.active, true, 'the station latches');
  for (let i = 0; i < 60; i++) { h.state.tick += 1; h.state.simTime += DT; h.system.update(DT, h.state); }   // past the 0.55 s latch grace
  h.state.input.actions.tetherCut = true;
  h.state.input.actions.massline = { cut: true };
  h.system.update(DT, h.state);
  h.state.input.actions.tetherCut = false;
  h.state.input.actions.massline = null;
  for (let i = 0; i < 6; i++) { h.state.tick += 1; h.state.simTime += DT; h.system.update(DT, h.state); }
  assert.equal(h.state.player.tether.active, false, 'the tap released the station line');
});

test('F follows the pointer to an anchor even while Tab keeps the guns on a hostile', () => {
  const h = buildLatchHarness();
  h.rock.type = 'station'; h.rock.team = 0; h.rock.mass = 100000; h.rock.radius = 40; h.rock.pos = { x: 140, z: 0 }; h.rock.data = {};
  const ship = { id: 9, type: 'ship', team: 1, alive: true, pos: { x: 120, z: 60 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, flags: {},
    data: { ai: { archetype: 'pirate', spawnContext: 'raid' }, combat: { targetId: 1 }, encounter: true } };
  h.state.entities.set(ship.id, ship); h.state.entityList.push(ship);
  h.state.player.targetId = ship.id; h.state.player.targetKind = 'hostile'; // a Tab lock
  h.state.input.aimWorld = { ...h.rock.pos };
  h.state.input.aimIntentActive = true;
  fireLatch(h);
  assert.equal(h.state.player.tether.active, true);
  assert.equal(h.state.player.tether.targetId, h.rock.id, 'the station under the pointer');
  assert.equal(h.state.player.targetId, ship.id, 'the gun lock stays independent');
});
