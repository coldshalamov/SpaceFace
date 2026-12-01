import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { STATUS_LAB_PRESETS, resolveStatusLabPreset, statusLabTickAt, statusLabTowPosition,
  updateStatusLabBodyPose, statusLabVisualBounds } from '../src/render/statusLab.js';

test('D9: all eight requested URL presets resolve to executable fixtures', () => {
  const names = ['burning-ship-1', 'burning-ship-3', 'burning-rock-thrown', 'ionized-ship',
    'cryo-ship', 'brazier-rest', 'brazier-towed', 'arc-coil-towed'];
  assert.deepEqual(STATUS_LAB_PRESETS, names);
  for (const name of names) assert.equal(resolveStatusLabPreset(name).name, name);
  assert.throws(() => resolveStatusLabPreset('unknown'), /Unknown status-lab preset/);
});

test('D9: the lab imports the live effects, assets, Foundry environment, camera and compositor', () => {
  const source = readFileSync(new URL('../src/render/statusLab.js', import.meta.url), 'utf8');
  for (const specifier of ['./statusAttachedVfx.js', './vfx/statusMatterVfx.js', './vfx/hazardArcVfx.js',
    './vfx/hazardFireVfx.js', './assetLoader.js', './partsLibrary.js', './foundryEnvironment.js',
    './camera.js', './tabletopPolicy.js', './bloom.js', './materialLibrary.js']) {
    assert.ok(source.includes(`import('${specifier}')`), `missing real module: ${specifier}`);
  }
  assert.ok(!/import\(['"][^'"]*renderer\.js['"]\)/.test(source));
});

test('D9: still times are 60 Hz ticks and the tow route has a 400 WU arc', () => {
  assert.equal(statusLabTickAt(0.2), 12);
  assert.equal(statusLabTickAt(1.2), 72);
  assert.throws(() => statusLabTickAt(-1), RangeError);
  assert.throws(() => statusLabTickAt(Infinity), RangeError);
  let distance = 0;
  let before = statusLabTowPosition(0);
  for (let tick = 1; tick <= 360; tick++) {
    const after = statusLabTowPosition(tick);
    distance += Math.hypot(after.x - before.x, after.z - before.z);
    before = after;
  }
  assert.ok(Math.abs(distance - 400) < 0.01, `arc length ${distance}`);
});

test('D9: the browser import map resolves the real status and asset owners’ package imports', () => {
  const html = readFileSync(new URL('../status-lab.html', import.meta.url), 'utf8');
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  for (const dependency of ['three', 'three/addons/', 'three.quarks', 'quarks.core', 'three-mesh-bvh']) {
    assert.ok(map[dependency], `browser import missing: ${dependency}`);
  }
});

test('D9: the lab seats frozen loose-body roots and measures their built world-unit geometry once', () => {
  const root = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial());
  rock.scale.setScalar(13);
  root.add(rock);
  root.matrixAutoUpdate = false;
  root.updateMatrix();
  const measured = statusLabVisualBounds(root, new THREE.Box3(), new THREE.Vector3(), new THREE.Vector3());
  assert.deepEqual(measured.size, [26, 26, 26]);
  assert.deepEqual(measured.center, [0, 0, 0]);
  updateStatusLabBodyPose(root, { pos: { x: 360, z: 12 }, rot: 0.54 });
  const position = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  assert.deepEqual(position.toArray(), [360, 0, 12]);
  assert.equal(root.matrixAutoUpdate, false);
  assert.ok(Math.abs(root.matrixWorld.elements[0] - Math.cos(0.54)) < 1e-12);
  rock.geometry.dispose(); rock.material.dispose();
});
