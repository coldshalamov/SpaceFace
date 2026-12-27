import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hullStrainLevel, packSeam, readHullSeam, woundTickLevel } from '../src/render/hullSeam.js';
import { createHitFlashBook } from '../src/render/vfx/bodyHitRead.js';
import { syncHullHitFlash } from '../src/render/hullHitFlash.js';
import { bindSurfaceRow, writeSurface, SURFACE_STRIDE } from '../src/render/instanceLayer/instanceAppearance.js';

test('strain rises from 35 % hull, breathes below 15 %, and holds still or dims when asked', () => {
  assert.equal(hullStrainLevel(0.35, 0), 0);
  assert.equal(hullStrainLevel(1, 0), 0);
  assert.ok(hullStrainLevel(0.2, 0) > hullStrainLevel(0.3, 0));
  assert.equal(hullStrainLevel(0.2, 0), hullStrainLevel(0.2, 0.2));
  assert.notEqual(hullStrainLevel(0.05, 0), hullStrainLevel(0.05, 0.2));
  const still = { reducedMotion: true };
  assert.equal(hullStrainLevel(0.05, 0, still), hullStrainLevel(0.05, 0.2, still));
  assert.equal(hullStrainLevel(0.2, 0, { reducedFlash: true }), hullStrainLevel(0.2, 0) / 2);
});

test('a badly hurt ship ticks once a second on its own beat, and a sound one never does', () => {
  const lit = id => { for (let t = 0; t < 1; t += 0.02) if (woundTickLevel(2, t, id) > 0) return t; return -1; };
  assert.ok(lit(3) >= 0 && lit(4) >= 0);
  assert.notEqual(lit(3), lit(4));
  const t = lit(3) + 0.01;
  assert.equal(woundTickLevel(2, t, 3), 0.25);
  assert.equal(woundTickLevel(2, t + 1, 3), 0.25);
  assert.equal(woundTickLevel(2, t, 3, true), 0.10);
  assert.equal(woundTickLevel(1, t, 3), 0);
});

test('hull left, the Rope and a wind-up reach the ship\'s own instance row and leave it clean', () => {
  const group = new THREE.Group(), leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const bare = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  group.add(leaf, bare);
  group.position.set(40, 0, -8);
  const row = { leaf, source: leaf.material, actor: { root: group, id: 9 }, flash: null, flashingRows: new Set() };
  bindSurfaceRow(leaf, row);
  const values = new Float32Array(SURFACE_STRIDE), out = { level: 0, charge: 0, dim: false, half: 1 };
  const book = createHitFlashBook(4), ship = { id: 9, hull: 100, hullMax: 100, radius: 6 };
  const show = (rec, now = 1) => {
    const seam = readHullSeam(ship, rec, now, {}, out);
    const level = syncHullHitFlash(9, group, now, false, book, seam);
    writeSurface(values, 0, row);
    return level;
  };
  show(null);
  assert.equal(values[15], 0);
  ship.hull = 20;
  assert.equal(show(null), 0, 'seams are not a flash');
  assert.ok(values[15] > 15);
  assert.equal(values[15] & 512, 512, 'a damaged hull splits across the stressed joints');
  assert.equal(values[13], 40);
  assert.equal(values[14], -8);
  assert.ok(Number.isInteger(values[15]), 'the packed lane is exact in a float');
  assert.equal(bare.material.userData.sfHitFlashClone, undefined, 'seams never borrow a private finish');
  book.noteHit(9, 2, 1);
  assert.ok(show(null, 2) > 0);
  assert.equal(bare.material.userData.sfHitFlashClone, true);
  show(null, 3);
  assert.equal(bare.material.userData.sfHitFlashClone, undefined);
  assert.ok(values[15] > 15, 'the seams are still lit after the flash');
  ship.hull = 100;
  show({ lineLean: 1, windupCharge: 0 }, 4);
  const pulled = values[15];
  assert.ok(pulled > 15);
  assert.equal(pulled & 512, 0, 'a sound hull under load keeps its four intact seams');
  show({ lineLean: 0, windupCharge: 1 }, 4);
  assert.ok(values[15] > 15 && values[15] !== pulled);
  show({ lineLean: 0, windupCharge: 0 }, 5);
  assert.equal(values[15], 0);
  assert.equal(values[13], 0);
  assert.equal(packSeam({ level: 1, torn: true, charge: 1, dim: true, half: 999 }) + 15, 2 ** 24 - 1);
});
