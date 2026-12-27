// inf-scar-identity — the wound remembers the weapon.
//
// A hull scar used to be one fixed amber line no matter what made it: in a furball every mark on
// every hull read identically, and weapon hits left no mark at all. Now an unshielded weapon hit
// leaves a scar that glows in the striking weapon's own colors for SCAR_WEAPON_COOL_S, then cools
// into the shared burn amber; collisions stay unnamed; a re-strike re-heats the wound.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createBus } from '../src/core/eventBus.js';
import { woundWorldPoint, WOUND_METAL_HEAT_S } from '../src/render/vfx/woundSmoke.js';
import test from 'node:test';

import {
  SCAR_WEAPON_COOL_S,
  createScarBook,
  noteHullScar,
  scarDrawColor,
  scarWorldEnds,
} from '../src/render/vfx/effectsCause.js';

const AMBER = [0.86, 0.62, 0.34];
const ION = [0.04, 0.66, 1.0]; // a cyan ion lance, linear-ish

function hitAt(book, hullId, now, weapon, severity = 0.3) {
  return noteHullScar(book, {
    hullId,
    lx: 1, lz: 2,
    tx: 0.6, tz: 0.8,
    severity,
    now,
    weapon,
  });
}

test('a weapon hit stores the striking weapon color and glows in it while fresh', () => {
  const book = createScarBook(8);
  const slot = hitAt(book, 'hull-1', 10.0, ION);
  assert.equal(slot.wr, ION[0]);
  assert.equal(slot.wg, ION[1]);
  assert.equal(slot.wb, ION[2]);

  const rgb = scarDrawColor(slot, 10.2, [0, 0, 0]);
  // Fresh: the drawn color must be far closer to the ion cyan than to the burn amber.
  const dIon = Math.hypot(rgb[0] - ION[0], rgb[1] - ION[1], rgb[2] - ION[2]);
  const dAmber = Math.hypot(rgb[0] - AMBER[0], rgb[1] - AMBER[1], rgb[2] - AMBER[2]);
  assert.ok(dIon < dAmber, `fresh scar should read ion (dIon=${dIon.toFixed(3)} dAmber=${dAmber.toFixed(3)})`);
});

test('the scar cools into the shared burn amber after SCAR_WEAPON_COOL_S', () => {
  const book = createScarBook(8);
  const slot = hitAt(book, 'hull-1', 0.0, ION);
  const cooled = scarDrawColor(slot, SCAR_WEAPON_COOL_S + 0.01, [0, 0, 0]);
  assert.deepEqual(
    cooled.map((v) => Number(v.toFixed(6))),
    AMBER.map((v) => Number(v.toFixed(6))),
  );
  // Monotonic cool-off: each later sample sits closer to amber than the previous one.
  let prevD = Infinity;
  for (let age = 0; age <= SCAR_WEAPON_COOL_S + 0.001; age += 0.2) {
    const rgb = scarDrawColor(slot, age, [0, 0, 0]);
    const d = Math.hypot(rgb[0] - AMBER[0], rgb[1] - AMBER[1], rgb[2] - AMBER[2]);
    assert.ok(d <= prevD + 1e-9, `cooling must be monotonic at age ${age.toFixed(2)}`);
    prevD = d;
  }
});

test('a collision scar (no weapon named) always draws burn amber', () => {
  const book = createScarBook(8);
  const slot = hitAt(book, 'hull-1', 5.0, null);
  assert.equal(slot.wr, null);
  const fresh = scarDrawColor(slot, 5.0, [0, 0, 0]);
  const old = scarDrawColor(slot, 500.0, [0, 0, 0]);
  assert.deepEqual(fresh, AMBER);
  assert.deepEqual(old, AMBER);
});

test('a re-strike on the same wound re-heats it and re-names the weapon', () => {
  const book = createScarBook(8);
  hitAt(book, 'hull-1', 0.0, ION);
  // Later strike with a different weapon family on the same spot (within the 1.2 wu merge radius).
  const slot = hitAt(book, 'hull-1', 9.0, [1.0, 0.35, 0.08], 0.5);
  assert.equal(book.slots.length, 1, 'merged into the existing wound');
  assert.equal(slot.severity, 0.5, 'severity takes the max');
  const rgb = scarDrawColor(slot, 9.1, [0, 0, 0]);
  assert.ok(rgb[0] > rgb[2], 're-struck wound should read hot-orange now, not ion cyan');
});

test('reusing a capped slot clears the previous life weapon color', () => {
  const book = createScarBook(2);
  hitAt(book, 'hull-a', 1.0, ION);
  hitAt(book, 'hull-b', 2.0, ION);
  // Third hit overflows: the oldest slot (hull-a) is reused, now by an unnamed collision.
  const reused = hitAt(book, 'hull-c', 3.0, null);
  assert.equal(reused.hullId, 'hull-c');
  assert.equal(reused.wr, null, 'stale weapon color must not survive slot reuse');
  assert.deepEqual(scarDrawColor(reused, 3.0, [0, 0, 0]), AMBER);
});

test('weapon color changes only the draw color, never the scar geometry', () => {
  const bookA = createScarBook(8);
  const bookB = createScarBook(8);
  const hull = { id: 'hull-1', alive: true, rot: 0.7, pos: { x: 40, z: -12 } };
  const a = hitAt(bookA, 'hull-1', 4.0, ION);
  const b = hitAt(bookB, 'hull-1', 4.0, null);
  const endsA = scarWorldEnds(a, hull, 4.1);
  const endsB = scarWorldEnds(b, hull, 4.1);
  assert.deepEqual(endsA, endsB, 'identity color must not move or reshape the mark');
});

test('a live shot heats the clipped plate above the arena without a second line or a shield scar', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6 };
  const hull = { id: 9, type: 'ship', alive: true, pos: { x: 30, y: 22, z: 5 }, vel: { x: 1, y: 9, z: 5 },
    radius: 8, rot: 0, hull: 42, hullMax: 100, occupantGeneration: 4 };
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 8), new THREE.MeshBasicMaterial());
  mesh.userData.presentationOccupantGeneration = 4;
  mesh.position.set(30, 22, 5);
  scene.add(mesh);
  const entities = new Map([[1, player], [9, hull]]);
  const state = {
    playerId: 1, player: { targetId: 9 }, entities, entityList: [player, hull], simTime: 12, tick: 720,
    settings: { video: { particleQuality: 'high' }, accessibility: {} },
    render: { scene, meshes: new Map([[9, mesh]]), renderer: { domElement: { addEventListener() {}, removeEventListener() {} } } },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => player } });
  const hit = { weaponId: 'wpn_autocannon_s', projectileId: 42, targetId: 9, ownerId: 1, targetGeneration: 4,
    damage: 10, armorDamage: 0, shieldDamage: 10, hullDamage: 0, pos: { x: 22, y: 23, z: 5 },
    normal: { x: -1, y: 0, z: 0 }, receipt: { relativeVelocity: { x: 290, y: 0, z: 0 } } };
  const layer = system._ensureCauseMarks();
  system._onProjectileHit(hit);
  assert.equal(layer.scars.slots.length, 0);
  system._onProjectileHit({ ...hit, shieldDamage: 0, hullDamage: 10, projectileId: 43 });
  assert.equal(layer.scars.slots.length, 1);
  const slot = layer.scars.slots[0];
  assert.equal(slot.hullGeneration, 4);
  assert.ok(slot.onPlate && slot.wr != null);
  assert.deepEqual([slot.lx, slot.ly, slot.lz], [-6, 1, 0]);
  assert.equal(layer.update(slot.born, id => entities.get(id), false, entities), 0);
  hull.isPlayer = true;
  hull.bank = .85; hull.pitch = .5; hull.rot = -1;
  hull.pos.y += 12;
  const expected = new THREE.Vector3(-6, 1, 0)
    .applyEuler(new THREE.Euler(.85, 0, .5, 'ZYX')).applyAxisAngle(new THREE.Vector3(0, 1, 0), 1).add(hull.pos);
  assert.ok(expected.distanceTo(woundWorldPoint(slot, hull, {})) < 1e-6);
  const smoke = [];
  system._damageEmitAllows = () => true;
  system._spawnParticle = (...args) => smoke.push(args);
  system._emitDamageSmoke(hull, .42, .05);
  assert.ok(smoke.length && Math.abs(smoke[0][0] - expected.x) < 1e-6 && Math.abs(smoke[0][1] - expected.z) < 1e-6);
  assert.ok(smoke[0][10] > expected.y && smoke[0][10] < expected.y + 1, 'vapor rises from the moved wound');
  hull.alive = false;
  system._fireKillBeat({ id: 9, type: 'ship', pos: hull.pos, occupantGeneration: 4 }, 'ordinary', 8, 'kinetic', 60, hull);
  const kill = system._pendingDetonations[0].p.destructionInput;
  assert.ok(kill.breachHeat?.gain01 > .9);
  assert.equal(kill.y, hull.pos.y);
  hull.alive = true;
  hull.occupantGeneration++;
  assert.equal(system._killBreachHeat(9, hull.occupantGeneration), null);
  assert.equal(woundWorldPoint(slot, hull, {}), null);
  layer.update(slot.born + WOUND_METAL_HEAT_S, id => entities.get(id), false, entities);
  assert.equal(layer.scars.slots.length, 0);
  system.dispose?.();
  mesh.geometry.dispose(); mesh.material.dispose();
});
