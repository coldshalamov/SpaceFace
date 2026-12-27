import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { rendererCoordinates } from '../src/render/rendererCoordinates.js';
import { createWeaponImpactVfxMethods } from '../src/render/vfx/weaponImpactVfx.js';
import { WeaponVfxPresenter, WEAPON_SOCKET_NAME } from '../src/render/weapons/index.js';
import { WeaponDischargePool } from '../src/render/forceLanguage/weaponDischargePool.js';
import { FragmentBursts } from '../src/render/vfx/fragmentBursts.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';

test('NPC ignition follows the launched mount when the nose shares XZ but sits on another deck', () => {
  const scene = new THREE.Scene(), meshes = new Map(), entities = new Map();
  const state = { playerId: 1, entities, render: { meshes } };
  const helpers = Object.assign(Object.create(rendererCoordinates), { _meshes: meshes });
  const presenter = new WeaponVfxPresenter({ scene, state, helpers,
    toLocalXZ: (x, z, out) => Object.assign(out || {}, { x, z }) });
  const system = Object.assign(createWeaponImpactVfxMethods({}), {
    state, helpers, _scene: scene, _weaponPresenter: presenter, _ent: id => entities.get(id),
    _dirAngle: dir => dir, _muzzleProfile: () => ({ lane: 'energy', sizeMul: 1 }),
  });
  try {
    for (const [id, y, expected, live] of [
      [2, 21, 21, false], [3, 0, 0, false], [4, undefined, 12, true], [5, 11.5, 12, true],
    ]) {
      const root = new THREE.Group(), socket = new THREE.Group();
      root.position.y = 10;
      socket.name = WEAPON_SOCKET_NAME;
      socket.userData.spacefaceSocket = true;
      socket.position.set(4, 2, 0);
      root.add(socket);
      scene.add(root);
      meshes.set(id, root);
      entities.set(id, { id, team: 1, alive: true, pos: { x: 0, y: 10, z: 0 } });
      const origin = { x: 4, z: 0 };
      if (y !== undefined) origin.y = y;
      system._onFire({ weaponId: 'wpn_pulse_laser_s', ownerId: id, origin, dir: 0.3 });
      const slot = presenter.discharges.slots.find(s => s.alive && s.ownerId === id);
      assert.equal(slot.useLiveSocket, live);
      assert.equal(slot.y, expected);
      root.position.y += 3;
      presenter.discharges.update(0.001, presenter._dischargePoseResolver, presenter._a11y());
      assert.ok(slot.alive);
      assert.equal(slot.y, expected + 3);
      if (!live) assert.ok(Math.abs(slot.angle - 0.3) < 1e-6);
    }
  } finally {
    presenter.dispose();
  }
});

test('ballistic bore gas starts at the shot and inherits the climbing ship velocity', () => {
  const system = createWeaponImpactVfxMethods({});
  const sprites = [];
  system._spawnSprite = (...args) => sprites.push(args);
  system._emitBallisticMuzzleExhaust({ x: 1, y: 20, z: 2 }, 0, { variant: 'railgun' }, 1,
    { team: 1, vel: { x: 0, y: 7, z: 0 } });
  assert.ok(sprites.length > 2);
  for (const args of sprites) {
    assert.ok(args[2] >= 20 && args[2] < 20.3);
    assert.equal(args[15], 7);
  }
});

test('the swept breech kicks along the pitched bore, preserving travel through a climb or dive', t => {
  const pool = new WeaponDischargePool(null, { capacity: 4 });
  t.after(() => pool.dispose());
  const pose = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
  pool.spawn({ variant: 'autocannon' }, pose, 7, { life: .1, size0: 1, size1: 2, opacity0: 1 }, 1);
  const origin = pool.batch.attributes[0];
  pool.update(0);
  const kick = origin.getX(0);
  assert.ok(kick < 0);
  for (const ay of [.8, -.8]) {
    Object.assign(pose, { ax: 0, ay, az: .6 });
    pool.update(0, () => pose);
    assert.ok(Math.abs(origin.getY(0) - kick * ay) < 1e-6);
    assert.ok(Math.abs(origin.getZ(0) - kick * .6) < 1e-6);
    assert.ok(Math.abs(origin.getX(0)) < 1e-6);
  }
});

test('muzzle sparks inherit climb without changing the spread', () => {
  function velocities(y) {
    const sparks = [];
    const fragments = Object.assign(Object.create(FragmentBursts.prototype), {
      serial: 0, pool: { spawnShard(x, sy, z, vx, vy, vz) { sparks.push([vx, vy, vz]); } },
    });
    fragments.spawnMuzzle(0, 11, 0, .8, .6, 0, 1, false, null, { x: 2, y, z: 5 });
    return sparks;
  }
  const flat = velocities(0);
  assert.ok(flat.length);
  assert.deepEqual(velocities(15), flat.map(([x, y, z]) => [x, y + 15, z]));
});

test('fallback streaks, cases, power sparks and event lights retain the launch height', () => {
  const system = createWeaponImpactVfxMethods({});
  const origin = { x: 2, y: 24, z: 3 };
  const heights = [], lights = [];
  Object.assign(system, {
    _c0: new THREE.Color(), _c1: new THREE.Color(),
    _spawnSprite: (kind, x, y) => heights.push(y),
    _spawnProjectileTrailStreak: (x, y) => heights.push(y),
    _spawnParticle: (...args) => heights.push(args[10]),
    _eventLight: p => lights.push(p.y),
  });
  system._spawnMuzzleBallistic(origin, 0, {}, 1);
  system._spawnMuzzleEnergy(origin, 0, { variant: 'pulse-bolt' }, 1);
  system._spawnMuzzleExplosive(origin, 0, {}, 1);
  system._spawnMuzzleBeam(origin, 0, {}, 1);
  PowerFx.prototype.gunMuzzle.call({ _toLocal: () => origin, stats: { particles: 0 }, time: 0,
    _spark: (x, y) => heights.push(y) }, 'thump', origin.x, origin.z, 0, false, origin.y);
  assert.deepEqual(lights, [24, 24, 24, 24]);
  assert.ok(heights.length > 20 && heights.every(y => y >= 24 && y < 27));
});
