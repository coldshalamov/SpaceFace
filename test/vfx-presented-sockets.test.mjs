// FND:FX-8 — one presented socket table and one presenter projectile sample per frame.
// Drives the real vfx.update path: one table build per presented frame, plume/trails/seeker
// read the shared rows/sample, and a ship resolves its engine profile once (spawn / loadout).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { FLIPBOOK_SHEETS } from '../src/render/combat/flipbookSprites.js';
import { buildPresentedSockets, createPresentedSockets } from '../src/render/vfx/presentedSockets.js';
import { createSideJets } from '../src/render/vfx/sideJets.js';
import { createShipMicroMotionTracker, globalShipMicroMotion } from '../src/render/shipMicroMotion.js';
import { updateEntityViewMotion } from '../src/render/entityViewMotion.js';
import { applyPlanarBodyTurn } from '../src/render/snapshotFence.js';
import { projectHullSocket } from '../src/render/instanceLayer/poseOffsets.js';

const DT = 1 / 60;

function texture() {
  return new THREE.DataTexture(new Uint8Array(4), 1, 1);
}

function makeShip(id, { throttle = 0, x = 0, z = 0, view = null } = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    maxSpeed: 120,
    hull: 100,
    hullMax: 100,
    flags: {},
    data: { defId: 'ship_kestrel' },
    _flightFrame: { throttle, maxSpeed: 120 },
    ...(view ? { view } : null),
  };
}

function makeHarness(playerId = 1) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const player = makeShip(playerId, { throttle: 1 });
  const index = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    version: 1,
    classifiableVersion: 1,
    laneEpoch: 0,
    laneVersions: Object.create(null),
    stations: [], wrecks: [], asteroids: [], shipLike: [player], radarContacts: [player],
    pickups: [], payloads: [], projectiles: [], charges: [],
  };
  const state = {
    playerId,
    tick: 1,
    entities: new Map([[playerId, player]]),
    entityList: [player],
    entityIndex: index,
    mode: 'flight',
    simTime: 1,
    player: { targetId: null, tether: { active: false } },
    ui: { radarRange: 4000 },
    input: { moveZ: 1, turnIntent: 0 },
    combat: { statusNextPendingSeq: 0, attachments: { byId: {} } },
    npcJobs: { revision: 0, byId: {} },
    world: { currentSectorId: 'sx', activeSector: { hazards: [] } },
    fields: { active: [] },
    settings: {
      video: {
        particleQuality: 'high', motionReduce: false, engineTrails: true,
        energyMaterials: false, bloom: false,
      },
      accessibility: { flashReduce: false },
    },
    render: {
      scene, camera, interpolationAlpha: 1, viewport: { width: 1280, height: 720 },
      meshes: new Map(),
    },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({
    state, bus,
    helpers: {
      player: () => player,
      socketWorldPose: (id, name) => (name === 'SOCKET_Weapon_Front'
        ? { x: 2, y: 0.4, z: 0, forwardX: 1, forwardY: 0, forwardZ: 0 }
        : null),
    },
    vfxTextures: {
      flipbookTextures: Object.fromEntries(Object.keys(FLIPBOOK_SHEETS).map(name => [name, texture()])),
      owns: () => true,
    },
  });
  return { system, state, bus, player, index, scene };
}

function advance(o, frames = 1) {
  for (let i = 0; i < frames; i++) {
    o.state.simTime += DT;
    o.state.tick++;
    o.system.update(DT);
  }
}

// A cable end or wound is placed by projectHullSocket; the hull mesh is placed by its matrix.
// Both read the pose the live tracker committed, so they must land on the same point.
test('a hull socket stays on the drawn hull through a hit, recoil and a stretched pose', () => {
  const tracker = createShipMicroMotionTracker();
  const root = new THREE.Group();
  const hull = new THREE.Group();
  const mark = new THREE.Object3D();
  mark.position.set(6, 0.5, -3);
  hull.add(mark);
  root.add(hull);
  root.userData.hull = hull;
  const entity = { id: 5, type: 'ship', mass: 24, radius: 12, rot: 0.7, bank: 0, pitch: -0.05,
    pos: { x: 0, z: 0 }, vel: { x: 60, z: 10 }, flags: {} };
  const out = {};
  let t = 1;
  let moved = 0;
  for (let i = 0; i < 40; i++) {
    t += DT;
    root.rotation.y = -entity.rot;
    hull.rotation.set(entity.bank, 0, entity.pitch);
    tracker.updateCraftMicroMotion(entity, root, t, DT, {});
    if (i === 3) {
      tracker.onSpawned({ id: 5, type: 'ship' }); // materialize: a scale channel
      tracker.onFire({ ownerId: 5, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });
      tracker.onDamage({ targetId: 5, damage: 60, approach: { x: 0, z: 1 } });
    }
    root.updateMatrixWorld(true);
    const drawn = mark.getWorldPosition(new THREE.Vector3());
    const local = tracker.peekRecord(5).localPose;
    projectHullSocket(out, 6, -3, entity.rot, entity, local, 0.5);
    moved = Math.max(moved, Math.abs(local.stretchX - 1), Math.abs(local.x));
    assert.ok(drawn.distanceTo(new THREE.Vector3(out.x, out.y, out.z)) < 1e-9, `frame ${i}`);
    assert.equal(root.position.lengthSq(), 0, 'the root never moves');
  }
  assert.ok(moved > 0.1, 'the pose really moved');
});

test('a held pose rewrite keeps both bells on the flown hull and accepts fresh steering', () => {
  const { state, player: ship, system } = makeHarness(817);
  const root = new THREE.Group();
  Object.assign(ship, { bank: 0.1, pitch: -0.04, occupantGeneration: 1, view: { root } });
  ship._flightFrame.acceleration = { x: 200, z: 0 };
  const hull = root.userData.hull = new THREE.Group();
  root.add(hull);
  hull.matrixAutoUpdate = false;
  const bells = [-2, 2].map(z => {
    const bell = new THREE.Object3D();
    bell.name = z < 0 ? 'SOCKET_Engine_Left' : 'SOCKET_Engine_Right';
    bell.userData.spacefaceSocket = true;
    bell.position.set(-12, 0.25, z);
    hull.add(bell);
    return bell;
  });
  const positions = () => bells.map(bell => bell.getWorldPosition(new THREE.Vector3()).toArray());
  state.camera = { zoomView: 'racing' };
  const frame = { owner: { state, _viewSyncSeq: 0 }, simNow: 1, a11y: {}, presFrameDt: DT };
  function present(write = true) {
    frame.owner._viewSyncSeq++;
    if (write) {
      applyPlanarBodyTurn(root, ship.rot, ship.bank, ship.pitch);
      root.userData.sfPoseWriteSeq = frame.owner._viewSyncSeq;
    }
    updateEntityViewMotion(frame, ship, root, root.userData, 'ship', true, true, false);
    state.simTime = frame.simNow;
    if (frame.presFrameDt) state.tick++;
    system.update(frame.presFrameDt);
  }
  try {
    for (let i = 0; i < 12; i++) {
      frame.simNow += DT;
      ship.vel.x += 200 * DT;
      ship.pos.x += ship.vel.x * DT;
      root.position.x = ship.pos.x;
      present();
    }
    const flown = positions();
    const trails = system._energy.plasmaStream._trails;
    const paths = () => [0, 1].map(i => trails[i].samplePositions());
    const history = paths();
    assert.ok(history.every(path => path.length > 1));
    const pitch = hull.rotation.z, bank = hull.rotation.x;
    assert.equal(hull.rotation.order, 'ZYX');
    assert.ok(Math.abs(pitch - ship.pitch) > 0.01, 'acceleration pitched the hull');
    frame.presFrameDt = 0;
    present();
    assert.deepEqual(positions(), flown);
    present(false);
    present();
    assert.deepEqual(positions(), flown);
    assert.deepEqual(paths(), history, 'a camera hold adds no phantom travel to either jet');
    ship.pitch += 0.2;
    ship.bank -= 0.06;
    ship.rot = 0.7;
    present();
    assert.ok(Math.abs(hull.rotation.z - pitch - 0.2) < 1e-12);
    assert.ok(Math.abs(hull.rotation.x - bank + 0.06) < 1e-12);
    assert.equal(root.rotation.y, -ship.rot);
    assert.notDeepEqual(positions(), flown);
    assert.notDeepEqual(paths(), history, 'real steering still moves the trail heads');
    ship.occupantGeneration++;
    present();
    assert.equal(hull.rotation.z, ship.pitch);
  } finally {
    globalShipMicroMotion.releaseEntityMesh(ship.id);
    system.destroy();
  }
});

test('presented socket table builds once per update and exposes socket poses', () => {
  const o = makeHarness();
  try {
    const table = o.system._presentedSockets;
    assert.ok(table && typeof table.rowFor === 'function');
    assert.equal(table.builds, 0);
    advance(o, 3);
    assert.equal(table.builds, 3, 'exactly one table build per presented frame');
    assert.equal(table.rows.length, 1);
    const row = table.rowFor(o.player.id);
    assert.ok(row && row.entity === o.player && row.alive);
    assert.equal(row.life, o.player.occupantGeneration ?? 0);
    assert.ok(row.plume.count >= 1, 'engine socket pose present');
    assert.equal(row.plume.poses[0].x, o.player.pos.x - o.player.radius * 0.85);
    assert.equal(row.plume.poses[0].ax, 1);
    assert.deepEqual(Object.keys(row.rcs).sort(), [
      'rcs-bow-port', 'rcs-bow-starboard', 'rcs-stern-port', 'rcs-stern-starboard',
      'retro-port', 'retro-starboard',
    ]);
    assert.equal(typeof row.throttle, 'number');
    assert.ok(row.drive && Number.isFinite(row.drive.drive));
    assert.ok(Array.isArray(row.damage));
    assert.equal(typeof table.anyTrailWork, 'boolean');
  } finally {
    o.system.destroy?.();
  }
});

test('a new pilot pose on a zero-delta frame carries the active drive without advancing effects', t => {
  const o = makeHarness();
  t.after(() => o.system.destroy());
  const { player, system } = o;
  const root = new THREE.Group();
  const bell = new THREE.Object3D();
  bell.name = 'SOCKET_Engine_Main';
  bell.userData.spacefaceSocket = true;
  bell.position.set(-5, 0, 0);
  root.add(bell);
  player.view = { root };
  player.vel.x = 160;
  player._flightFrame.acceleration = { x: 10, z: 0 };
  advance(o, 15);
  const stream = system._energy.plasmaStream;
  const table = system._presentedSockets;
  const builds = table.builds;
  const envelope = stream.inspect().envelope;
  const time = stream._ribbons._time;
  assert.ok(stream._throat.visible);
  for (let i = 1; i <= 10; ++i) {
    // A newly committed actor can advance while the world's effect clock holds.
    root.userData.sfPoseWriteSeq = i;
    root.position.set(i * 15, 0, i);
    root.rotation.y = i * 0.08;
    system.update(0);
    const expected = bell.getWorldPosition(new THREE.Vector3());
    assert.ok(expected.distanceTo(stream._throat.position) < 1e-5, 'the ring stays on the drawn socket');
    assert.ok(expected.distanceTo(stream._ribbons.material.uniforms.uNozzlePos.value) < 1e-5);
    assert.ok(expected.distanceTo(stream.eventLightSource()) < 1e-5);
    const head = stream._trails[0].samplePositions()[0];
    assert.ok(expected.distanceTo(head) < 1e-4, 'the trail stays joined to the moving jet');
  }
  assert.equal(table.builds, builds, 'the held frame does not rescan the fleet');
  assert.equal(stream._ribbons._time, time);
  assert.deepEqual(stream.inspect().envelope, envelope);
  const version = stream._throat.instanceMatrix.version;
  system.update(0);
  assert.equal(stream._throat.instanceMatrix.version, version, 'an unchanged hold does not stream more transforms');
});

test('only the control roles in use read sockets, once per presented frame', () => {
  const o = makeHarness();
  try {
    const reads = [];
    o.system._queryBodySockets = (entity, role) => { reads.push(role); return []; };
    const row = o.system._buildPresentedSockets(0).rowFor(o.player.id);
    const port = row.controlPose('rcs-bow-port');
    assert.ok(row.controlPose('rcs-bow-port') === port);
    assert.deepEqual(reads, ['rcs-bow-port']);
    row.controlPose('retro-starboard');
    assert.deepEqual(reads, ['rcs-bow-port', 'retro-starboard']);
    o.system._buildPresentedSockets(0);
    row.controlPose('rcs-bow-port');
    assert.equal(reads.length, 3, 'a new picture invalidates the earlier role');
  } finally { o.system.destroy(); }
});

test('a hull with no side nozzles burns from its own drawn flank, up, down and banked', () => {
  const o = makeHarness();
  try {
    o.system._queryBodySockets = () => [];
    o.player.pos.y = -14;
    o.player.rot = 0.6;
    const level = { ...o.system._buildPresentedSockets(0).rowFor(o.player.id).controlPose('rcs-bow-port') };
    assert.equal(level.present, true);
    assert.equal(level.y, -14, 'a jet rides at the height of its ship');
    assert.ok(Math.hypot(level.x - 0.5 * 8 * Math.cos(0.6), level.z - 0.5 * 8 * Math.sin(0.6)) < 0.15 * 8, 'in the slim nose, not beside it');
    assert.ok(Math.abs(Math.hypot(level.ax, level.ay, level.az) - 1) < 1e-9);
    assert.ok(Math.abs(-Math.sin(0.6) * level.ax + Math.cos(0.6) * level.az + 1) < 1e-9, 'the port corner blows to port');
    o.player.bank = 0.5;
    const banked = o.system._buildPresentedSockets(0).rowFor(o.player.id).controlPose('rcs-bow-port');
    assert.ok(Math.abs(banked.y - level.y) > 0.4 && Math.abs(banked.ay) > 0.3, 'and leans with it');
  } finally { o.system.destroy(); }
});

test('held side jets, brake corners and fallback drive follow the drawn deck between flight samples', () => {
  const player = makeShip(124);
  player._chaseFlight = true;
  const state = { playerId: player.id, entities: new Map([[player.id, player]]), render: {} };
  const host = { state, _engineDriveFor: () => ({ drive: 1 }) };
  const table = createPresentedSockets();
  const jets = createSideJets(THREE, new THREE.Scene());
  function sample() {
    const row = buildPresentedSockets(table, host, state).rowFor(player.id);
    jets.stepSide(player, row, { lateral: 18 }, 18, 1, 'engine_ion_small', null, DT, {});
    return [jets._nozzles[0], jets._nozzles[1], row.controlPose('retro-port'), row.plume.poses[0]]
      .map(p => new THREE.Vector3(p.x, p.y, p.z));
  }
  try {
    const level = sample();
    assert.equal(level[1].y, player.radius * 0.2, 'the stern plume clears the wing');
    Object.assign(player, { bank: 0.7, pitch: 0.6, prevRot: 0, rot: 1,
      prevPos: { x: 0, y: -6, z: 0 }, pos: { x: 10, y: 6, z: 4 } });
    const root = new THREE.Group(), deck = new THREE.Group();
    root.add(deck);
    deck.rotation.set(player.bank, 0, player.pitch, 'ZYX');
    for (const alpha of [0.25, 0.5, 1]) {
      state.render.frameRecord = { fallbackAlpha: alpha };
      root.position.set(10 * alpha, -6 + 12 * alpha, 4 * alpha);
      root.rotation.y = -alpha;
      root.updateMatrixWorld();
      sample().forEach((actual, i) => {
        const expected = level[i].clone().applyMatrix4(deck.matrixWorld);
        assert.ok(expected.distanceTo(actual) < 1e-9, `mount ${i} at alpha ${alpha}`);
      });
    }
  } finally { jets.dispose(); }
});

test('a spawned ship resolves its engine profile once and refreshes on life/loadout change', () => {
  const o = makeHarness();
  try {
    let profileCalls = 0;
    const originalProfile = o.system._engineProfileIdFor;
    o.system._engineProfileIdFor = function countedProfile(entity) {
      profileCalls += 1;
      return originalProfile.call(this, entity);
    };
    advance(o, 4);
    assert.equal(profileCalls, 1, 'player profile resolved once across frames');

    const npc = makeShip(2, { throttle: 0.4, x: 80, z: 20 });
    o.state.entities.set(npc.id, npc);
    o.state.entityList.push(npc);
    o.index.shipLike.push(npc);
    o.index.radarContacts.push(npc);
    o.index.version++;
    o.index.classifiableVersion++;
    o.player._flightFrame.acceleration = { x: 4, z: 0 };
    npc._flightFrame.acceleration = { x: -7, z: 3 };
    advance(o, 1);
    const sockets = o.system._presentedSockets;
    assert.equal(sockets.rowFor(o.player.id).drive.actuators.main, 4,
      'the NPC projection must not overwrite the player forces');
    assert.equal(sockets.rowFor(npc.id).drive.actuators.reverse, 7);
    assert.equal(sockets.rowFor(npc.id).drive.actuators.lateral, 3);
    delete npc._flightFrame.acceleration;
    assert.equal(profileCalls, 2, 'new ship resolves at spawn');
    advance(o, 5);
    assert.equal(sockets.rowFor(npc.id).drive.actuators, null, 'absent forces clear on the next frame');
    assert.equal(profileCalls, 2, 'no per-frame profile resolution after spawn');

    npc.occupantGeneration = 7;
    advance(o, 1);
    assert.equal(profileCalls, 3, 'new occupant life resolves once');
    advance(o, 4);
    assert.equal(profileCalls, 3);

    o.bus.emit('ship:appearanceChanged', { id: npc.id });
    advance(o, 1);
    assert.equal(profileCalls, 4, 'loadout/appearance change resolves once');
    advance(o, 4);
    assert.equal(profileCalls, 4);
  } finally {
    o.system.destroy?.();
  }
});

test('plume, trails and seeker tell read the frame tables, not their own ship/projectile walks', () => {
  const o = makeHarness();
  try {
    let wakeSocketReads = 0;
    const originalWake = o.system._wakeTrailSocketWorldPose;
    o.system._wakeTrailSocketWorldPose = function countedWake(entity) {
      wakeSocketReads += 1;
      return originalWake.call(this, entity);
    };
    let driveReads = 0;
    const originalDrive = o.system._engineDriveFor;
    o.system._engineDriveFor = function countedDrive(entity, out) {
      driveReads += 1;
      return originalDrive.call(this, entity, out);
    };
    const projectile = {
      id: 40,
      type: 'projectile',
      alive: true,
      pos: { x: 40, z: 10 },
      prevPos: { x: 38, z: 10 },
      vel: { x: 260, z: 0 },
      rot: 0,
      radius: 1,
      ownerId: 1,
      data: { weaponId: 'wpn_autocannon_m', kind: 'bullet', damageType: 'kinetic' },
    };
    o.state.entities.set(projectile.id, projectile);
    o.state.entityList.push(projectile);
    o.index.projectiles.push(projectile);
    o.index.version++;
    o.index.classifiableVersion++;

    wakeSocketReads = 0;
    driveReads = 0;
    advance(o, 1);
    const table = o.system._presentedSockets;
    assert.equal(table.rows.length, 1);
    assert.ok(driveReads <= table.rows.length + 1,
      `drive resolved in the table once per ship (plus any direct fallback), got ${driveReads}`);
    // Socket extraction is lazy. Whether or not a wake was needed for
    // this frame, two consumers must share the one pose.
    const wake = table.rows[0].wake;
    assert.equal(table.rows[0].wake, wake);
    assert.equal(wakeSocketReads, 1, 'one socket read across both wake consumers');

    const presenter = o.system._weaponPresenter;
    const sample = presenter.projectileSample;
    assert.equal(sample.count, 1, 'presenter _syncBolts recorded the live projectile');
    const sampleRow = sample.rows[0];
    assert.equal(sampleRow.entity, projectile);
    assert.equal(sampleRow.id, 40);
    assert.ok(sampleRow.recipe && typeof sampleRow.recipe.flight === 'object');
    assert.equal(sampleRow.x, 40);
    assert.equal(sampleRow.z, 10);
    assert.equal(sampleRow.ribbon, !!sampleRow.recipe.flight.ribbon);
    assert.equal(sampleRow.onFrame, true);
    assert.equal(o.system._projectileSampleCount(), 1);
    assert.equal(o.system._projectileTrailDiag.candidates, 1,
      'projectile trail diag counts the presenter sample rows');

    // Trail/seeker emitters are wake-registry entries keyed on table/sample membership.
    const registry = o.system._wakeRegistry;
    for (const id of ['trails', 'ribbons', 'projectileTrails', 'seekerTells', 'energy']) {
      assert.equal(registry.has(id), true, `${id} registered`);
    }
    assert.equal(registry.isAwake('projectileTrails'), true);
    assert.equal(registry.isAwake('seekerTells'), true);

    // The shared table module is standalone too.
    const standalone = createPresentedSockets();
    assert.deepEqual(standalone.rows, []);
    assert.equal(standalone.rowFor(1), null);
  } finally {
    o.system.destroy?.();
  }
});


import { damageSubsystem, applyPendingSubsystemTransitions } from '../src/combat/subsystems.js';
import { SUBSYSTEM_DEFS } from '../src/data/combatDefs.js';

import { woundWorldPoint } from '../src/render/vfx/woundSmoke.js';
import { modelTruthHitVolume } from '../src/data/modelTruth.js';

test('FX-39 presented damage follows the banked, stretching seat under thrust', t => {
  const o = makeHarness();
  t.after(() => o.system.destroy());
  const { state, player, system } = o;
  const tracker = createShipMicroMotionTracker();
  const root = new THREE.Group(), hull = new THREE.Group();
  root.add(hull);
  root.userData.hull = hull;
  Object.assign(player, { hull: 20, bank: 0.31, pitch: -0.2, mass: 24 });
  player.vel.x = 42;
  const id = 'subsystem_drive';
  const subsystems = new Map(SUBSYSTEM_DEFS.map(d => [d.id, d]));
  const ctx = { state, catalog: { subsystems } };
  const runtime = { subsystems: { [id]: { health: 45, maxHealth: 45 } } };
  state.combat.entities = { 1: runtime };
  advance(o, 10);
  damageSubsystem(ctx, player, runtime, id, 200, { kinetic: 1 });
  state.tick++;
  applyPendingSubsystemTransitions(ctx, player, runtime);
  const [x, z] = (modelTruthHitVolume(player, id) ?? subsystems.get(id).volume).center;
  const slot = { hullId: 1, lx: x * player.radius, lz: z * player.radius };
  let count = 0;
  for (let k = 0; k < 48; k++) {
    player.rot += 0.07;
    hull.rotation.set(player.bank, 0, player.pitch);
    tracker.updateCraftMicroMotion(player, root, state.simTime, DT, {});
    if (k === 1) tracker.onSpawned(player);
    player.localPose = tracker.peekRecord(1).localPose;
    advance(o);
    const row = system._presentedSockets.rowFor(1);
    for (const port of row.damage) {
      count++;
      const expected = projectHullSocket({}, slot.lx, slot.lz, player.rot, player, player.localPose);
      const point = woundWorldPoint(slot, player, {});
      assert.equal(point.subsystemId, id);
      for (const p of [point, port.contactPoint]) {
        assert.ok(Math.hypot(p.x - expected.x, p.y - expected.y, p.z - expected.z) < 1e-6);
        assert.equal(p.vel.x, 42);
        assert.notEqual(p.vel, player.vel);
      }
      assert.equal(port.vel.x, 42);
    }
  }
  assert.ok(count >= 2);
});
