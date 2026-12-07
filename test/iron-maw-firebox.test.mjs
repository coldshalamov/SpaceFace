import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import {
  ironMawFireFade, ironMawFirePulse, ironMawJawAngle, ironMawJawFade, updateIronMawFirebox,
} from '../src/render/ironMawFirebox.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

const RULE = 'W-2 2026-12-06: the jaw is the authored body, driven; no runtime mesh, no card, no ring';
const DEG24 = (24 * Math.PI) / 180;

function mawState() {
  return {
    mode: 'flight',
    run: { kind: 'survival', phase: 'active', wave: 5 },
    capitalBossEncounters: {
      fights: {
        'swarm:w3': {
          fightId: 'swarm:w3', mode: 'swarm', wave: 3, encounterId: 'capital_boss_hulk', bossId: 1, phase: 'recovery', suspended: false,
          clock: 10, recovery: { beatId: 'port_battery', startedAt: 0, durationTicks: 300 },
        },
      },
    },
    entities: new Map([[1, {
      id: 1, alive: true, radius: 28, pos: { x: 100, z: 200 }, rot: 0,
      data: { capitalBodyId: 'iron_maw', lootTableId: 'dreadnought_boss' },
    }]]),
  };
}

/** A Maw body as the package carries it: a throat mesh with its own material, two mandible pivots, a socket. */
function mawBody({ throat = true, mandibles = true, socket = true } = {}) {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(50, 10, 40), new THREE.MeshStandardMaterial({ name: 'Material_Hull' })));
  const material = new THREE.MeshStandardMaterial({ color: 0x2a1208 });
  material.name = 'Material_Emissive_Throat';
  const meshes = [];
  if (throat) {
    for (const lod of ['LOD0', 'LOD1']) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 10), material);
      mesh.name = `${lod}_MAW_THROAT`;
      meshes.push(mesh);
      root.add(mesh);
    }
  }
  const pivots = {};
  if (mandibles) {
    for (const name of ['MOTION_MANDIBLE_L', 'MOTION_MANDIBLE_R']) {
      const pivot = new THREE.Object3D();
      pivot.name = name;
      pivot.position.set(9.5, 0, name.endsWith('L') ? -17 : 17);
      root.add(pivot);
      pivots[name] = pivot;
    }
  }
  let sock = null;
  if (socket) {
    sock = new THREE.Object3D();
    sock.name = 'SOCKET_Maw_Throat';
    sock.position.set(18, -3.4, 0);
    root.add(sock);
  }
  root.updateMatrixWorld(true);
  return { root, material, meshes, pivots, socket: sock };
}

function makeOwner(options = {}) {
  const state = mawState();
  const scene = new THREE.Scene();
  const requested = [];
  bindNocturneScene(scene, {
    createLight(id, type, opts) {
      requested.push({ id, type, options: opts });
      return { name: id, position: new THREE.Vector3(), intensity: 0, distance: opts.range, dispose() {} };
    },
  });
  const body = mawBody(options);
  const meshes = new Map(options.loaded === false ? [] : [[1, body.root]]);
  const owner = { scene, state, _meshes: meshes };
  return { owner, state, scene, requested, ...body };
}
const run = (owner, frames, dt = 1 / 60) => { for (let i = 0; i < frames; i++) updateIronMawFirebox(owner, dt); };

test('Iron Maw pulse and fades stay inside their authored envelopes', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 240; i++) {
    const pulse = ironMawFirePulse(i / 60);
    min = Math.min(min, pulse);
    max = Math.max(max, pulse);
  }
  assert.ok(min >= 0.79 && min <= 0.81, `pulse floor ${min}`);
  assert.ok(max >= 0.99 && max <= 1.01, `pulse ceiling ${max}`);
  let alpha = 0;
  for (let i = 0; i < 12; i++) alpha = ironMawFireFade(alpha, true, 1 / 60);
  assert.equal(alpha, 1, 'fire fades in within 0.2 s');
  for (let i = 0; i < 24; i++) alpha = ironMawFireFade(alpha, false, 1 / 60);
  assert.equal(alpha, 0, 'fire fades out within 0.4 s');
});

test('the jaw opens in 0.35 s, closes in 0.5 s, and rests shut', () => {
  let jaw = 0;
  for (let i = 0; i < 20; i++) jaw = ironMawJawFade(jaw, true, 1 / 60);
  assert.ok(jaw < 1, 'not yet open at 0.33 s');
  jaw = ironMawJawFade(jaw, true, 1 / 60);
  jaw = ironMawJawFade(jaw, true, 1 / 60);
  assert.equal(jaw, 1, 'open by 0.37 s');
  for (let i = 0; i < 29; i++) jaw = ironMawJawFade(jaw, false, 1 / 60);
  assert.ok(jaw > 0, 'still closing at 0.48 s');
  for (let i = 0; i < 2; i++) jaw = ironMawJawFade(jaw, false, 1 / 60);
  assert.equal(jaw, 0, 'shut by 0.52 s');
  assert.equal(ironMawJawAngle(0), 0);
  assert.ok(Math.abs(ironMawJawAngle(1) - DEG24) < 1e-12, 'fully open is 24 degrees');
});

test('no runtime furnace mesh is built: the jaw is the authored body, driven', () => {
  const { owner, root, scene } = makeOwner();
  const before = [];
  root.traverse((o) => before.push(o));
  run(owner, 30);
  const after = [];
  root.traverse((o) => after.push(o));
  assert.deepEqual(after, before, `${RULE}: nothing is added under the boss root`);
  assert.equal(scene.children.length, 0, 'nothing is added loose to the scene');
  let sprites = 0; let tori = 0;
  root.traverse((o) => { if (o.isSprite) sprites++; if (o.geometry && /Torus|Ring/.test(o.geometry.type)) tori++; });
  assert.equal(sprites + tori, 0, RULE);
  assert.equal(root.getObjectByName(['Iron', 'Maw', 'Furnace'].join('')), undefined);
  const src = readFileSync(new URL('../src/render/ironMawFirebox.js', import.meta.url), 'utf8');
  for (const gone of ['build' + 'FurnaceGeometry', 'measure' + 'DeckY', 'Iron' + 'MawFurnace', 'count' + 'Meshes', 'new THREE.Mesh']) {
    assert.ok(!src.includes(gone), `the trough is deleted: ${gone}`);
  }
});

test('the throat material is cloned once and driven base * alpha * pulse', () => {
  const { owner, material, meshes } = makeOwner();
  run(owner, 1);
  const clone = meshes[0].material;
  assert.notEqual(clone, material, 'the authored material is never driven directly');
  assert.equal(meshes[1].material, clone, 'both LOD throat meshes share the one clone');
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.alpha, 1);
  assert.equal(meshes[0].material, clone, 'cloned once, not per frame');
  const expected = 3.0 * fx.alpha * ironMawFirePulse(fx.time);
  assert.ok(Math.abs(clone.emissiveIntensity - expected) < 1e-9, `glow ${clone.emissiveIntensity} vs ${expected}`);
  assert.ok(clone.emissiveIntensity > 2.3, 'the open throat is hot');
  assert.equal(material.emissiveIntensity, 1, 'the authored material is untouched');
});

test('alpha 0 is dark: a shut jaw has a cold throat, a shut jaw and no light', () => {
  const { owner, state, meshes, pivots, requested } = makeOwner();
  run(owner, 40);
  state.capitalBossEncounters.fights['swarm:w3'].phase = 'attack';
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.alpha, 0);
  assert.equal(meshes[0].material.emissiveIntensity, 0);
  assert.equal(fx.light.intensity, 0, 'a closed jaw throws no light');
  assert.ok(pivots.MOTION_MANDIBLE_L.quaternion.angleTo(new THREE.Quaternion()) < 1e-9, 'jaw rests shut');
  assert.equal(requested.length, 1, 'closing and opening reuse the one light');
});

test('the mandibles reach +-24 degrees open and rest closed', () => {
  const { owner, state, pivots } = makeOwner();
  const L = pivots.MOTION_MANDIBLE_L;
  const R = pivots.MOTION_MANDIBLE_R;
  const rest = new THREE.Quaternion();
  assert.ok(L.quaternion.angleTo(rest) < 1e-9);
  run(owner, 30);
  assert.ok(Math.abs(L.quaternion.angleTo(rest) - DEG24) < 1e-9, 'port mandible open 24 degrees');
  assert.ok(Math.abs(R.quaternion.angleTo(rest) - DEG24) < 1e-9, 'starboard mandible open 24 degrees');
  const eul = new THREE.Euler().setFromQuaternion(L.quaternion, 'YXZ');
  const eulR = new THREE.Euler().setFromQuaternion(R.quaternion, 'YXZ');
  assert.ok(eul.y > 0 && eulR.y < 0, 'they swing apart: opposite yaw about the vertical axis');
  state.capitalBossEncounters.fights['swarm:w3'].phase = 'attack';
  run(owner, 40);
  assert.ok(L.quaternion.angleTo(rest) < 1e-9 && R.quaternion.angleTo(rest) < 1e-9, 'shut again');
});

test('one scene light named iron-maw-throat follows the fade and sits at the throat socket', () => {
  const { owner, requested, socket, root } = makeOwner();
  run(owner, 40);
  assert.equal(requested.length, 1, `${RULE}: exactly one light`);
  assert.equal(requested[0].id, 'iron-maw-throat');
  assert.equal(requested[0].type, 'point');
  assert.equal(requested[0].options.color, 0xff8a3a);
  assert.equal(requested[0].options.range, IRON_MAW.swarmMouth.radius * 2.5);
  assert.ok(requested[0].options.priority >= 3, 'high priority');
  const fx = owner._ironMawFirebox;
  assert.ok(fx.light.intensity > 0, 'the jaw is lit while open');
  const at = new THREE.Vector3();
  socket.getWorldPosition(at);
  assert.ok(Math.abs(fx.light.position.x - at.x) < 1e-9 && Math.abs(fx.light.position.z - at.z) < 1e-9, 'over the throat socket');
  assert.ok(fx.light.position.y > at.y, 'lifted above the throat floor');
  assert.equal(root.parent, null);
});

test('a missing node or an unloaded model draws nothing with the light at 0', () => {
  for (const options of [{ loaded: false }, { throat: false }, { mandibles: false }, { socket: false }]) {
    const { owner, scene, meshes, pivots } = makeOwner(options);
    for (let i = 0; i < 20; i++) assert.equal(updateIronMawFirebox(owner, 1 / 60), false, JSON.stringify(options));
    assert.equal(owner._ironMawFirebox.light.intensity, 0, JSON.stringify(options));
    assert.equal(scene.children.length, 0);
    for (const mesh of meshes) assert.equal(mesh.material.emissiveIntensity, 1, 'a half-built body is left exactly as loaded');
    for (const pivot of Object.values(pivots)) assert.ok(pivot.quaternion.angleTo(new THREE.Quaternion()) < 1e-9);
  }
  const { owner, state, root } = makeOwner({ loaded: false });
  run(owner, 5);
  owner._meshes.set(1, mawBody().root);
  run(owner, 30);
  assert.ok(owner._ironMawFirebox.light.intensity > 0, 'it lights up once the body has loaded');
  void state; void root;
});

test('a steady open-jaw frame allocates nothing', () => {
  const { owner, root, scene, meshes } = makeOwner();
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  const keep = [fx, fx.rig, fx.light, meshes[0].material];
  const kids = root.children.length;
  const counts = { vec: 0, quat: 0, color: 0, clone: 0, geo: 0 };
  const wrap = (proto, key, field) => { const o = proto[key]; proto[key] = function (...a) { counts[field]++; return o.apply(this, a); }; return () => { proto[key] = o; }; };
  const undo = [
    wrap(THREE.Vector3.prototype, 'clone', 'vec'), wrap(THREE.Quaternion.prototype, 'clone', 'quat'),
    wrap(THREE.Color.prototype, 'clone', 'color'), wrap(THREE.Material.prototype, 'clone', 'clone'),
    wrap(THREE.BufferGeometry.prototype, 'setAttribute', 'geo'),
  ];
  const ctor = THREE.Matrix4.prototype.clone; void ctor;
  try { run(owner, 120); } finally { for (const u of undo) u(); }
  assert.deepEqual(counts, { vec: 0, quat: 0, color: 0, clone: 0, geo: 0 }, 'no clone, no geometry per frame');
  assert.deepEqual([fx, fx.rig, fx.light, meshes[0].material], keep, 'same owner, rig, light and clone');
  assert.equal(root.children.length, kids);
  assert.equal(scene.children.length, 0);
});

test('a paused Iron Maw fight keeps its throat lit and still', () => {
  const { owner, state, meshes } = makeOwner();
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  const glow = meshes[0].material.emissiveIntensity;
  const lit = fx.light.intensity;
  state.mode = 'paused';
  run(owner, 30, 0);
  assert.equal(fx.alpha, 1, 'pause does not put the fire out');
  assert.equal(meshes[0].material.emissiveIntensity, glow, 'a held world does not pulse the fire');
  assert.equal(fx.light.intensity, lit, 'a held world does not pulse the light');
});

test('an unfought Maw (Adventure) is never touched: no fight, no driver, no light', () => {
  const { owner, state, scene } = makeOwner();
  delete state.capitalBossEncounters;
  assert.equal(updateIronMawFirebox(owner, 1 / 60), false);
  assert.equal(owner._ironMawFirebox, undefined, 'nothing is built for a body with no Swarm fight');
  assert.equal(scene.children.length, 0);
});
