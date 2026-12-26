// Lean frame E3: fleet plumes, RCS pops and bow retro jets read their nozzles through the body
// query (bodyQuery.socketsOf, contract in src/render/thruster/bodySockets.js) instead of walking
// each ship's view socket objects. These tests build real THREE hull graphs (nested, rotated,
// scaled parents; array and object forwards; several nozzles; a gimbaling mount), move them through
// 50 poses each, and check that what reaches the fleet (setShipSockets), the RCS system (fire) and
// the retro volume (update) is identical on the view path and the query path, and equals the
// socket's world pose computed here with plain THREE maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { vfx } from '../src/render/vfx.js';
import { FamilyProductionFleet } from '../src/render/thruster/systems/familyFleet.js';
import { THRUSTER_ROLES } from '../src/render/thruster/thrusterAllocator.js';
import {
  BODY_SOCKET_ROLES,
  createBodySocketReader,
} from '../src/render/thruster/bodySockets.js';

const POSES = 50;
const FRAME_OX = 1024.5;
const FRAME_OZ = -2048.25;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const membrane = {
  toGlobal(v, out) { out.x = v.x + FRAME_OX; out.z = v.z + FRAME_OZ; return out; },
  toLocal(v, out) { out.x = v.x - FRAME_OX; out.z = v.z - FRAME_OZ; return out; },
};

function socket(name, { forward, retroIris, flag = true, position = [0, 0, 0], rotation = [0, 0, 0] } = {}) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(...position);
  o.rotation.set(...rotation);
  if (flag) o.userData.spacefaceSocket = true;
  if (forward !== undefined) o.userData.forward = forward;
  if (retroIris !== undefined) o.userData.retroIris = retroIris;
  return o;
}

// Three hulls: nozzle trio (one nozzle with no authored forward), object-forward twin with the
// proper retro names, and a trail-only hull. Every hull nests its sockets under rotated, scaled
// parents; the retro pack hangs off a pivot that gimbals per pose.
const HULLS = {
  trio() {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    hull.rotation.set(0.02, 0.31, -0.04);
    hull.scale.set(1.3, 0.9, 1.1);
    const mount = new THREE.Group();
    mount.position.set(-4, 0.4, 0);
    mount.rotation.set(0, -0.12, 0.05);
    mount.add(socket('SOCKET_Engine_Port', { forward: [-1, 0.08, -0.2], position: [-1.5, 0, -1.2] }));
    mount.add(socket('SOCKET_Engine_Starboard', { forward: [-1, -0.05, 0.22], position: [-1.5, 0.1, 1.2] }));
    mount.add(socket('SOCKET_Engine_Center', { position: [-2, 0.2, 0] }));
    mount.add(socket('SOCKET_Trail_Main', { forward: [-1, 0, 0], position: [-3, 0, 0] }));
    hull.add(mount);
    const pivot = new THREE.Group();
    pivot.name = 'Retro_Thruster_Port';
    pivot.position.set(3.2, 0, -1.1);
    pivot.add(socket('SOCKET_Retro_Left', { forward: { x: 0.9, y: 0.12, z: -0.35 }, retroIris: 0.6, flag: false }));
    hull.add(pivot);
    hull.add(socket('SOCKET_Retro_Right', { forward: { x: 0.9, y: -0.1, z: 0.35 }, retroIris: 0.4, flag: false, position: [3.2, 0, 1.1] }));
    hull.add(socket('SOCKET_RCS_Bow_Port', { forward: [0.2, 0, -1], flag: false, position: [2.5, 0, -1.4] }));
    hull.add(socket('SOCKET_RCS_Bow_Starboard', { forward: [0.2, 0.1, 1], flag: false, position: [2.5, 0, 1.4] }));
    hull.add(socket('SOCKET_RCS_Stern_Port', { forward: [-0.1, 0, -1], flag: false, position: [-2.5, 0, -1.4] }));
    hull.add(socket('SOCKET_RCS_Stern_Starboard', { forward: [-0.1, 0, 1], flag: false, position: [-2.5, 0, 1.4], rotation: [0, 0.4, 0] }));
    root.add(hull);
    return { root, hull, base: hull.rotation.clone(), pivot, plumes: ['SOCKET_Engine_Center', 'SOCKET_Engine_Port', 'SOCKET_Engine_Starboard'] };
  },
  twin() {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    hull.rotation.set(-0.03, -0.2, 0.06);
    hull.scale.setScalar(1.7);
    const deck = new THREE.Group();
    deck.position.set(0, -0.3, 0);
    deck.rotation.set(0, 0.07, 0);
    deck.add(socket('SOCKET_Engine_Starboard', { forward: { x: -1, y: 0, z: 0.15 }, position: [-3, 0, 0.9] }));
    deck.add(socket('SOCKET_Engine_Port', { forward: { x: -1, y: 0.02, z: -0.15 }, position: [-3, 0, -0.9] }));
    hull.add(deck);
    const pivot = new THREE.Group();
    pivot.name = 'Retro_Thruster_Port';
    pivot.position.set(2.8, 0.1, -0.8);
    pivot.add(socket('SOCKET_Retro_Port', { forward: [1, 0.2, -0.4], retroIris: 0.75, flag: false }));
    hull.add(pivot);
    hull.add(socket('SOCKET_Retro_Starboard', { forward: [1, -0.2, 0.4], flag: false, position: [2.8, 0.1, 0.8] }));
    hull.add(socket('SOCKET_RCS_Bow_Port', { forward: [0, 0, -1], flag: false, position: [2, 0, -1] }));
    // Authored with no forward: the RCS writer refuses it and the allocator pose is used.
    hull.add(socket('SOCKET_RCS_Bow_Starboard', { flag: false, position: [2, 0, 1] }));
    hull.add(socket('SOCKET_RCS_Stern_Port', { forward: { x: 0, y: 0, z: -1 }, flag: false, position: [-2, 0, -1] }));
    root.add(hull);
    return { root, hull, base: hull.rotation.clone(), pivot, plumes: ['SOCKET_Engine_Port', 'SOCKET_Engine_Starboard'] };
  },
  trail() {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    hull.rotation.set(0, 0.5, 0);
    hull.scale.set(0.8, 1, 1.2);
    hull.add(socket('SOCKET_Trail_Aux', { forward: [-1, 0, 0.3], position: [-2, 0, 1] }));
    hull.add(socket('SOCKET_Trail_Main', { forward: [-1, 0.1, 0], position: [-2.5, 0, 0] }));
    root.add(hull);
    return { root, hull, base: hull.rotation.clone(), pivot: null, plumes: ['SOCKET_Trail_Main', 'SOCKET_Trail_Aux'] };
  },
};

function poseHull(rig, rand) {
  const { root, pivot, hull, base } = rig;
  root.position.set((rand() - 0.5) * 800, (rand() - 0.5) * 4, (rand() - 0.5) * 800);
  // The renderer yaws and tumbles the view root, but presentation bank and pitch (shipMicroMotion:
  // turn bank, flinch, recoil, idle breath) rotate the HULL child, and retro packs gimbal on their
  // own pivots. So nozzles move relative to the root every frame: a body query must answer the
  // presented pose, never body pose times a cooked local offset. Both ride here per pose.
  root.rotation.set((rand() - 0.5) * 0.6, rand() * Math.PI * 2, (rand() - 0.5) * 0.9);
  if (hull && base) {
    hull.rotation.set(base.x + (rand() - 0.5) * 0.87, base.y, base.z + (rand() - 0.5) * 0.3);
  }
  root.scale.setScalar(0.6 + rand() * 1.4);
  if (pivot) pivot.rotation.set(0, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.2);
  root.updateMatrixWorld(true);
  root.userData.sfPoseWriteSeq = ((root.userData.sfPoseWriteSeq | 0) + 1);
}

// Reference body query over the same THREE graph. It answers from ONE shared scratch list, so a
// reader that aliased the query's storage would show up as crossed sockets.
function referenceBodyQuery(rootsById) {
  const scratch = Array.from({ length: 8 }, () => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, forward: null, retroIris: undefined }));
  const out = [];
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const asks = [];
  const byName = (root, ...names) => {
    for (const n of names) { const o = root.getObjectByName(n); if (o) return o; }
    return null;
  };
  const roleSockets = (root, role) => {
    if (role === BODY_SOCKET_ROLES.PLUME || role === BODY_SOCKET_ROLES.WAKE) {
      const nozzles = [];
      const trails = [];
      root.traverse((o) => {
        if (!o.userData || !o.userData.spacefaceSocket) return;
        if (/^SOCKET_Engine_/i.test(o.name)) nozzles.push(o);
        else if (/^SOCKET_Trail_/i.test(o.name)) trails.push(o);
      });
      nozzles.sort((a, b) => a.name.localeCompare(b.name));
      trails.sort((a, b) => (a.name === 'SOCKET_Trail_Main' ? -1 : b.name === 'SOCKET_Trail_Main' ? 1 : a.name.localeCompare(b.name)));
      if (role === BODY_SOCKET_ROLES.WAKE) return trails.length ? trails : nozzles;
      return nozzles.length ? nozzles : trails;
    }
    const names = {
      [THRUSTER_ROLES.RCS_BOW_PORT]: ['SOCKET_RCS_Bow_Port'],
      [THRUSTER_ROLES.RCS_BOW_STARBOARD]: ['SOCKET_RCS_Bow_Starboard'],
      [THRUSTER_ROLES.RCS_STERN_PORT]: ['SOCKET_RCS_Stern_Port'],
      [THRUSTER_ROLES.RCS_STERN_STARBOARD]: ['SOCKET_RCS_Stern_Starboard'],
      [THRUSTER_ROLES.RETRO_PORT]: ['SOCKET_Retro_Port', 'SOCKET_Retro_Left'],
      [THRUSTER_ROLES.RETRO_STARBOARD]: ['SOCKET_Retro_Starboard', 'SOCKET_Retro_Right'],
    }[role];
    const o = names ? byName(root, ...names) : null;
    return o ? [o] : [];
  };
  return {
    asks,
    socketsOf(id, role) {
      asks.push([id, role]);
      const root = rootsById.get(id);
      if (!root) return null;
      const list = roleSockets(root, role);
      out.length = list.length;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        o.updateWorldMatrix(true, false);
        o.matrixWorld.decompose(pos, quat, scl);
        const p = scratch[i];
        p.x = pos.x; p.y = pos.y; p.z = pos.z;
        p.qx = quat.x; p.qy = quat.y; p.qz = quat.z; p.qw = quat.w;
        p.forward = o.userData.forward === undefined ? null : o.userData.forward;
        p.retroIris = o.userData.retroIris;
        out[i] = p;
      }
      return out;
    },
  };
}

function makeHost({ query = null, viaQuery = false } = {}) {
  const host = Object.create(vfx);
  Object.assign(host, {
    state: { playerId: 'player', entities: new Map(), render: {}, input: { moveZ: 0 } },
    helpers: {},
    _socketWorldPos: new THREE.Vector3(),
    _socketWorldQuat: new THREE.Quaternion(),
    _socketWorldScale: new THREE.Vector3(),
    _socketForward: new THREE.Vector3(),
    _socketScratch: { x: 0, y: 0, z: 0, forwardX: -1, forwardY: 0, forwardZ: 0, angle: Math.PI, rotationY: 0 },
    _socketPoseOut: { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    _vfxFrameSeq: 1,
    _entityLocalXZ: { x: 0, z: 0 },
    _spawnLocalXZ: { x: 0, z: 0 },
    _frameMembrane: membrane,
    _productionPlumeSockets: Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 })),
    _rcsOrigins: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
    _rcsAxes: [[1, 0, 0], [-1, 0, 0], [1, 0, 0], [-1, 0, 0]],
    _factionRgbScratch: { r: 0.533, g: 0.667, b: 1.0, warmth: 0 },
    _retroSockets: [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }, { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }],
    _retroSocketView: [],
    _retroHeldSockets: [
      { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-left' },
      { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-right' },
    ],
    _retroHeldCount: 0,
    _retroParams: {},
    _bodySocketReader: createBodySocketReader(),
    _socketsViaQuery: viaQuery,
    _bodyQuery: null,
  });
  host._productionPlumeSocketView = host._productionPlumeSockets.slice(0, 1);
  if (query) host.setBodyQuery(query);
  return host;
}

// A lean body: no view at all. Any read of `view` is a test failure.
function viewlessEntity(fields) {
  return new Proxy(fields, {
    get(target, key, receiver) {
      if (key === 'view') throw new Error('lean body: entity.view was read');
      return Reflect.get(target, key, receiver);
    },
  });
}

function fleetSockets(host, entity) {
  const count = host._writeProductionPlumeSockets(entity, true);
  // The fleet sizes its plume batches from each family's socket demand (de30853e64).
  const fleetLike = { socketsPerShip: 4, _familySocketDemand: [0] };
  const ship = { familyIndex: 0, socketCount: 0, sockets: Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 })) };
  FamilyProductionFleet.prototype.setShipSockets.call(fleetLike, ship, host._productionPlumeSocketView, count);
  return { count, socketCount: ship.socketCount, sockets: ship.sockets.slice(0, ship.socketCount).map((s) => ({ ...s })) };
}

// Plain-THREE expectation for one plume nozzle: world position into the spawn-local frame, the
// authored forward (default -X) rotated into the world, axis = -exhaust.
function expectedPlume(o) {
  const p = o.getWorldPosition(new THREE.Vector3());
  const q = o.getWorldQuaternion(new THREE.Quaternion());
  const f = o.userData.forward || [-1, 0, 0];
  const v = (Array.isArray(f) ? new THREE.Vector3(f[0], f[1], f[2]) : new THREE.Vector3(f.x, f.y, f.z))
    .normalize().applyQuaternion(q).normalize();
  return { x: p.x, y: p.y, z: p.z, ax: -v.x, ay: -v.y, az: -v.z };
}

function near(actual, expected, label, eps = 1e-6) {
  for (const k of Object.keys(expected)) {
    assert.ok(Math.abs(actual[k] - expected[k]) <= eps * Math.max(1, Math.abs(expected[k])),
      `${label}.${k}: ${actual[k]} vs ${expected[k]}`);
  }
}

test('fleet plume sockets from the body query equal the view socket-object path (50 poses per hull)', () => {
  for (const [kind, build] of Object.entries(HULLS)) {
    const rig = build();
    const id = `npc-${kind}`;
    const query = referenceBodyQuery(new Map([[id, rig.root]]));
    const legacyHost = makeHost();
    const leanHost = makeHost({ query, viaQuery: true });
    const legacyEntity = { id, type: 'ship', pos: { x: 0, z: 0 }, rot: 0, radius: 6, view: { root: rig.root } };
    const leanEntity = viewlessEntity({ id, type: 'ship', pos: { x: 0, z: 0 }, rot: 0, radius: 6 });
    const rand = rng(0xE3 + kind.length);
    for (let i = 0; i < POSES; i++) {
      poseHull(rig, rand);
      legacyHost._vfxFrameSeq++;
      const legacy = fleetSockets(legacyHost, legacyEntity);
      const lean = fleetSockets(leanHost, leanEntity);
      assert.deepEqual(lean, legacy, `${kind} pose ${i}: query path feeds the fleet exactly what the view path does`);
      const authored = rig.plumes.length;
      assert.equal(lean.count, Math.min(4, authored), `${kind} pose ${i}: one plume per authored nozzle`);
      assert.equal(lean.socketCount, Math.min(4, authored), `${kind} pose ${i}: fleet holds every nozzle`);
      for (let s = 0; s < lean.socketCount; s++) {
        const o = rig.root.getObjectByName(rig.plumes[s]);
        const e = expectedPlume(o);
        near(lean.sockets[s], e, `${kind} pose ${i} socket ${s} (${rig.plumes[s]})`);
      }
    }
  }
});

test('a lean body with no view gets every authored nozzle plume, never the single hull-back fallback', () => {
  const rig = HULLS.trio();
  rig.root.position.set(40, 0, -12);
  rig.root.rotation.set(0, 1.1, 0);
  rig.root.updateMatrixWorld(true);
  const query = referenceBodyQuery(new Map([['lean-1', rig.root]]));
  const host = makeHost({ query, viaQuery: true });
  // entity.pos is galactic; the hull root sits in the render frame (galactic minus the frame origin).
  const entity = viewlessEntity({ id: 'lean-1', type: 'ship', pos: { x: 40 + FRAME_OX, z: -12 + FRAME_OZ }, rot: 1.1, radius: 6 });
  const out = fleetSockets(host, entity);
  assert.equal(out.count, 3);
  const hullBack = { x: 40 - Math.cos(1.1) * 6 * 0.85, z: -12 - Math.sin(1.1) * 6 * 0.85 };
  for (let s = 0; s < 3; s++) {
    near(out.sockets[s], expectedPlume(rig.root.getObjectByName(rig.plumes[s])), `nozzle ${s}`);
    assert.ok(Math.hypot(out.sockets[s].x - hullBack.x, out.sockets[s].z - hullBack.z) > 0.5, `nozzle ${s} is not the hull-back pose`);
  }
  assert.ok(query.asks.every(([id, role]) => id === 'lean-1' && role === BODY_SOCKET_ROLES.PLUME));
});

test('the view path stays the answer when the query is absent, does not know the body, or the path is legacy', () => {
  const rig = HULLS.twin();
  poseHull(rig, rng(7));
  const entity = { id: 'npc-x', type: 'ship', pos: { x: 0, z: 0 }, rot: 0, radius: 6, view: { root: rig.root } };
  const baseline = fleetSockets(makeHost(), entity);
  assert.equal(baseline.count, 2);

  // Query that does not know the body: null -> view walk, same answer.
  const unknown = referenceBodyQuery(new Map());
  assert.deepEqual(fleetSockets(makeHost({ query: unknown, viaQuery: true }), entity), baseline);
  assert.equal(unknown.asks.length, 1, 'the query was asked once and declined');

  // Legacy path with a query injected: a body with a view root is never asked (byte-identical legacy).
  const known = referenceBodyQuery(new Map([['npc-x', rig.root]]));
  assert.deepEqual(fleetSockets(makeHost({ query: known, viaQuery: false }), entity), baseline);
  assert.equal(known.asks.length, 0, 'legacy path keeps the socket-object walk for viewed bodies');

  // Legacy path, a body with no view root (a lean instance member): the query answers it.
  const hostWithoutViews = makeHost({ query: known, viaQuery: false });
  const noRoot = { id: 'npc-x', type: 'ship', pos: { x: 0, z: 0 }, rot: 0, radius: 6, view: null };
  assert.deepEqual(fleetSockets(hostWithoutViews, noRoot), baseline);
  assert.equal(known.asks.length, 1, 'the viewless body was answered by the query');

  // The hero plasma path (no flag) never asks the query.
  const hero = makeHost({ query: known, viaQuery: true });
  const before = known.asks.length;
  hero._writeProductionPlumeSockets(entity);
  assert.equal(known.asks.length, before, 'the player plasma stream keeps its own socket path');

  // A body the query knows with no authored nozzle goes to the census chain, not a view walk.
  const bare = new THREE.Group();
  const bareQuery = referenceBodyQuery(new Map([['bare', bare]]));
  const bareHost = makeHost({ query: bareQuery, viaQuery: true });
  const bareEntity = viewlessEntity({ id: 'bare', type: 'ship', pos: { x: 5, z: 6 }, rot: 0, radius: 4 });
  const bareOut = fleetSockets(bareHost, bareEntity);
  assert.equal(bareOut.count, 1);
  near(bareOut.sockets[0], { x: 5 - 4 * 0.85 - FRAME_OX, y: 0, z: 6 - FRAME_OZ, ax: 1, ay: 0, az: 0 },
    'no nozzle authored: hull-back pose');
});

function enemyRcsFirings(host, entity, scene) {
  const fired = [];
  const famRcs = { fire(origin, axis, intensity) { fired.push({ origin: [...origin], axis: [...axis], intensity }); } };
  const roles = [
    THRUSTER_ROLES.MAIN,
    THRUSTER_ROLES.RCS_BOW_PORT,
    THRUSTER_ROLES.RCS_BOW_STARBOARD,
    THRUSTER_ROLES.RCS_STERN_PORT,
    THRUSTER_ROLES.RCS_STERN_STARBOARD,
  ];
  const alloc = {
    litCount: roles.length,
    rcsPeak: 0.9,
    retroPortActivation: 0,
    retroStarboardActivation: 0,
    firings: roles.map((role, i) => ({ role, intensity: 0.5 + i * 0.1, activation: 0.5, x: 3 + i, z: -2 - i, dirX: 0.6, dirZ: 0.8 })),
  };
  host._energy = { fleet: { familyRcs: () => famRcs } };
  host._trailCandidates = [entity];
  host._trailContext = () => ({});
  host._trailScreenChecks = () => ({});
  host._resolveTrailTier = () => 'full';
  host._allocateShipThrusters = () => alloc;
  host._engineProfileIdFor = () => 'engine_ion';
  host._scene = scene;
  host.state.render.scene = scene;
  host.state.entities = new Map([[entity.id, entity]]);
  host._enemyRcsCooldowns = new Map();
  host._updateEnemyAllocatedThrusters(null, 1 / 60, {}, null);
  return fired;
}

test('enemy RCS pops fire from the queried corner sockets exactly as from the view sockets (50 poses per hull)', () => {
  for (const kind of ['trio', 'twin']) {
    const rig = HULLS[kind]();
    const id = `npc-rcs-${kind}`;
    const scene = new THREE.Scene();
    const mesh = new THREE.Object3D();
    scene.add(mesh);
    const query = referenceBodyQuery(new Map([[id, rig.root]]));
    const legacyHost = makeHost();
    const leanHost = makeHost({ query, viaQuery: true });
    const legacyEntity = { id, type: 'ship', alive: true, mesh, pos: { x: 0, z: 0 }, rot: 0, radius: 6, view: { root: rig.root } };
    const leanEntity = viewlessEntity({ id, type: 'ship', alive: true, mesh, pos: { x: 0, z: 0 }, rot: 0, radius: 6 });
    const rand = rng(0x5C5 + kind.length);
    for (let i = 0; i < POSES; i++) {
      poseHull(rig, rand);
      legacyHost._vfxFrameSeq++;
      const legacy = enemyRcsFirings(legacyHost, legacyEntity, scene);
      const lean = enemyRcsFirings(leanHost, leanEntity, scene);
      assert.equal(legacy.length, 4, `${kind}: four corner pops (main skipped)`);
      assert.deepEqual(lean, legacy, `${kind} pose ${i}: RCS fire() receives identical origins and axes`);
      // Spot the authored corner against plain THREE maths.
      const o = rig.root.getObjectByName('SOCKET_RCS_Bow_Port');
      const p = o.getWorldPosition(new THREE.Vector3());
      const f = o.userData.forward;
      const v = (Array.isArray(f) ? new THREE.Vector3(...f) : new THREE.Vector3(f.x, f.y, f.z))
        .normalize().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())).normalize();
      near({ x: lean[0].origin[0], y: lean[0].origin[1], z: lean[0].origin[2], ax: lean[0].axis[0], ay: lean[0].axis[1], az: lean[0].axis[2] },
        { x: p.x, y: p.y, z: p.z, ax: v.x, ay: v.y, az: v.z }, `${kind} pose ${i} bow-port`);
    }
    if (kind === 'twin') {
      // Bow-starboard authors no forward: both paths fall back to the allocator pose.
      const legacy = enemyRcsFirings(legacyHost, legacyEntity, scene);
      const lean = enemyRcsFirings(leanHost, leanEntity, scene);
      assert.deepEqual(legacy[1].origin, [5 - FRAME_OX, 0, -4 - FRAME_OZ]);
      assert.deepEqual(legacy[1].axis, [0.6, 0, 0.8]);
      assert.deepEqual(lean[1], legacy[1]);
    }
  }
});

function retroVolumeSockets(host, player) {
  const seen = [];
  const volume = {
    spool: 0.5,
    bite: 0,
    update(_dt, sockets) { for (const s of sockets) seen.push({ ...s }); return { live: sockets.length }; },
    reset() {},
  };
  host._energy = { retroVolume: volume };
  host._rcsPoseScratch = {};
  host._allocateShipThrusters = () => ({
    litCount: 2,
    retroPeak: 0.8,
    fightingPull: false,
    firings: [
      { role: THRUSTER_ROLES.RETRO_PORT, activation: 0.8, x: 2, z: -1, dirX: 1, dirZ: 0 },
      { role: THRUSTER_ROLES.RETRO_STARBOARD, activation: 0.7, x: 2, z: 1, dirX: 1, dirZ: 0 },
    ],
  });
  host._updateRetroVolume(player, { reverse: 40, pilotBrake: false }, 1 / 60, {}, null);
  return seen;
}

test('bow retro jets read the queried retro pair (aliases, kept Y axis, iris) exactly as the view path (50 poses per hull)', () => {
  for (const kind of ['trio', 'twin']) {
    const rig = HULLS[kind]();
    const query = referenceBodyQuery(new Map([['player', rig.root]]));
    const legacyHost = makeHost();
    const leanHost = makeHost({ query, viaQuery: true });
    const player = { id: 'player', type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, view: { root: rig.root } };
    const rand = rng(0x7E7 + kind.length);
    for (let i = 0; i < POSES; i++) {
      poseHull(rig, rand);
      legacyHost._vfxFrameSeq++;
      const legacy = retroVolumeSockets(legacyHost, player);
      const lean = retroVolumeSockets(leanHost, player);
      assert.equal(legacy.length, 2);
      assert.deepEqual(lean, legacy, `${kind} pose ${i}: retro volume receives identical sockets`);
      const port = rig.root.getObjectByName(kind === 'trio' ? 'SOCKET_Retro_Left' : 'SOCKET_Retro_Port');
      const p = port.getWorldPosition(new THREE.Vector3());
      const f = port.userData.forward;
      const v = (Array.isArray(f) ? new THREE.Vector3(...f) : new THREE.Vector3(f.x, f.y, f.z))
        .normalize().applyQuaternion(port.getWorldQuaternion(new THREE.Quaternion())).normalize();
      near(lean[0], { x: p.x, y: p.y, z: p.z, ax: -v.x, ay: -v.y, az: -v.z }, `${kind} pose ${i} retro port`);
      assert.equal(lean[0].retroIris, port.userData.retroIris);
      assert.equal(lean[0].role, 'reverse-left');
    }
  }
});

test('the reader copies every answer into its own per-role records (no aliasing, no allocation)', () => {
  const shared = [{ x: 1, y: 2, z: 3, qx: 0, qy: 0, qz: 0, qw: 1, forward: [-1, 0, 0] }];
  const query = { socketsOf: () => shared };
  const reader = createBodySocketReader();
  const a = reader.read(query, 1, BODY_SOCKET_ROLES.RCS_BOW_PORT);
  const recordA = a[0];
  shared[0].x = 9;
  shared[0].forward[0] = 5;
  const b = reader.read(query, 1, BODY_SOCKET_ROLES.RCS_BOW_STARBOARD);
  assert.equal(a[0].x, 1, 'the bow-port answer survives the bow-starboard ask');
  assert.equal(a[0].forward[0], -1, 'forward values are copied, not the query array');
  assert.equal(b[0].x, 9);
  const again = reader.read(query, 1, BODY_SOCKET_ROLES.RCS_BOW_PORT);
  assert.equal(again[0], recordA, 'records are reused across frames');
  assert.equal(reader.read(query, 1, 'not-a-role'), null);
  assert.equal(reader.read({ socketsOf: () => null }, 1, BODY_SOCKET_ROLES.PLUME), null);
  assert.equal(reader.read({ socketsOf: () => { throw new Error('x'); } }, 1, BODY_SOCKET_ROLES.PLUME), null);
  assert.equal(reader.read(query, null, BODY_SOCKET_ROLES.PLUME), null);
});

test('setBodyQuery accepts a socketsOf query and clears with null; helpers.bodyQuery is also honoured', () => {
  const host = makeHost();
  const q = { socketsOf: () => [] };
  host.setBodyQuery(q);
  assert.equal(host._bodyQuery, q);
  host.setBodyQuery({});
  assert.equal(host._bodyQuery, null);
  host._socketsViaQuery = true;
  host.helpers.bodyQuery = q;
  assert.deepEqual([...host._queryBodySockets({ id: 3 }, BODY_SOCKET_ROLES.PLUME)], []);
});
