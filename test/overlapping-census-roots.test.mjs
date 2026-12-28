// The flight cook hands every residency census the subject list [scene, ...rootsAlreadyInScene]
// (upload, program table, shadow warm; the survival depth sweep passes [scene, livingHull]).
// Each census dedupes its results, so walking a listed root again after the scene walk already
// passed through it is pure node visits and frame-paced yields. These pin: identical results in
// identical order, each node visited once, and no skip for a root the walk never reached.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import {
  collectPotentialShadowCastSubjectsSteps,
  collectStartupAdmissionResourcesSteps,
  collectStartupGeometryDrawables,
  collectStartupGeometryDrawablesSteps,
  collectStartupTextures,
  collectStartupTexturesSteps,
} from '../src/render/residencyManager.js';

function counted(object, visits) {
  const children = object.children;
  Object.defineProperty(object, 'children', {
    configurable: true,
    get() { visits.set(object, (visits.get(object) || 0) + 1); return children; },
  });
  return object;
}

function hull(name, visits, parts = 6) {
  const root = counted(new THREE.Group(), visits);
  root.name = name;
  for (let i = 0; i < parts; i++) {
    const texture = new THREE.DataTexture(new Uint8Array(16), 2, 2, THREE.RGBAFormat);
    texture.name = `${name}-map-${i}`;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const mesh = counted(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture })), visits);
    mesh.castShadow = true;
    mesh.name = `${name}-part-${i}`;
    root.add(mesh);
  }
  return root;
}

// The cook's real shape: a scene that already holds bodies, a hidden warm root and a nested
// boundary, listed again after the scene; plus a detached specimen the scene does not own.
function cookSubjects() {
  const visits = new Map();
  const scene = counted(new THREE.Scene(), visits);
  const bodies = [hull('enemy-a', visits), hull('enemy-b', visits)];
  for (const body of bodies) scene.add(body);
  const warm = hull('roster-warm', visits);
  warm.visible = false;
  scene.add(warm);
  const nested = hull('boundary', visits, 3);
  bodies[0].add(nested);
  const specimen = hull('detached-specimen', visits, 2);
  return { visits, scene, list: [scene, ...bodies, warm, nested, specimen], specimen };
}

function reference(list, collect) {
  // The old behaviour: each listed root walked on its own, results unioned in first-seen order.
  const out = [];
  const seen = new Set();
  for (const root of list) {
    for (const item of collect([root])) if (!seen.has(item)) { seen.add(item); out.push(item); }
  }
  return out;
}

function drain(iterator) {
  for (;;) { const step = iterator.next(); if (step.done) return step.value; }
}

function assertEachNodeOnce(visits) {
  for (const [object, count] of visits) assert.equal(count, 1, `${object.name || object.type} walked ${count} times`);
}

test('texture census over the cook list: same maps, same order, one walk per node', () => {
  for (const collect of [collectStartupTextures, (s) => drain(collectStartupTexturesSteps(s))]) {
    const { visits, list } = cookSubjects();
    const expected = reference(list, (roots) => {
      const textures = [];
      for (const r of roots) r.traverse((o) => { if (o.material?.map && !textures.includes(o.material.map)) textures.push(o.material.map); });
      return textures;
    });
    visits.clear();
    const actual = collect(list);
    assert.deepEqual(actual.map(t => t.name), expected.map(t => t.name));
    assertEachNodeOnce(visits);
  }
});

test('geometry census keeps every drawable, including hidden warm roots and detached stock', () => {
  for (const collect of [
    (s) => collectStartupGeometryDrawables(s, { includeEmpty: true }),
    (s) => drain(collectStartupGeometryDrawablesSteps(s, { includeEmpty: true })),
    (s) => drain(collectStartupAdmissionResourcesSteps(s)).geometries.map(g => g),
  ]) {
    const { visits, list, specimen } = cookSubjects();
    const meshes = [];
    for (const root of list) root.traverse((o) => { if (o.isMesh && !meshes.includes(o)) meshes.push(o); });
    const detached = [...specimen.children];
    visits.clear();
    const actual = collect(list);
    assert.equal(actual.length, meshes.length);
    assert.ok(detached.every(m => actual.includes(m) || actual.includes(m.geometry)),
      'a root outside the scene is still walked');
    assertEachNodeOnce(visits);
  }
});

test('shadow caster census: same casters in the same order, one walk per node', () => {
  const { visits, list } = cookSubjects();
  const expected = reference(list, (roots) => drain(collectPotentialShadowCastSubjectsSteps(roots)));
  const nodeCount = visits.size;
  const budget = { remaining: nodeCount };
  visits.clear();
  const actual = drain(collectPotentialShadowCastSubjectsSteps(list, budget, 2));
  assert.equal(budget.remaining, 0, 'one budget debit per distinct scene or detached node');
  assert.equal(visits.size, nodeCount, 'hidden groups and detached nodes are still reached');
  assert.deepEqual(actual, expected);
  assertEachNodeOnce(visits);
});

test('a root listed before its ancestor is not skipped and order is preserved', () => {
  const visits = new Map();
  const scene = counted(new THREE.Scene(), visits);
  const body = hull('first', visits);
  const later = hull('second', visits);
  scene.add(body, later);
  const list = [body, scene];
  const actual = collectStartupGeometryDrawables(list, { includeEmpty: true });
  assert.deepEqual(actual.map(m => m.name), [...body.children, ...later.children].map(m => m.name));
});

test('a root reparented out of the scene before the walk reaches it is still walked', () => {
  const visits = new Map();
  const scene = counted(new THREE.Scene(), visits);
  const body = hull('moved', visits);
  scene.add(body);
  const list = [scene, body];
  const iterator = collectStartupGeometryDrawablesSteps(list, { includeEmpty: true }, 1);
  iterator.next(); // scene visited, body not yet popped
  scene.remove(body);
  const actual = drain(iterator);
  assert.equal(actual.length, body.children.length, 'the detached body still owes its buffers');
});
