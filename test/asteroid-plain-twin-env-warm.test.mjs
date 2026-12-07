import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { admitAsteroidPlainTwins } from '../src/render/pipelineReadiness.js';
import { asteroidLeafResources, asteroidPoolWarmResources, buildAsteroidPlainTwinWarmGroup } from '../src/render/visualFactory.js';
import { preloadRockSurfaceLibrary } from '../src/render/rockSurfaceLibrary.js';

await preloadRockSurfaceLibrary(null, { loadTexture: async () => new THREE.Texture() });

// Metal and exotic rocks draw a canvas roughness-noise texture; plain node has no canvas.
function withCanvasStub(fn) {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }),
    }),
  };
  try { return fn(); } finally { globalThis.document = previous; }
}

test('plain-twin group mounts one non-instanced mesh per pooled (geometry, material) pair', () => {
  const root = withCanvasStub(() => buildAsteroidPlainTwinWarmGroup());
  assert.equal(root.visible, false);
  assert.equal(root.parent, null, 'the group is a detached admission subject');
  const pairs = new Set();
  for (const mesh of root.children) {
    assert.equal(mesh.isMesh, true);
    assert.notEqual(mesh.isInstancedMesh, true, 'twins cover the plain draw variant');
    assert.equal(mesh.userData.precompileBorrowedResources, true);
    pairs.add(`${mesh.geometry.uuid}|${mesh.material.uuid}`);
  }
  assert.equal(pairs.size, root.children.length, 'no duplicate pairs');
  const expected = withCanvasStub(() => [
    ...[0, 1, 2, 3, 4].map((v) => asteroidLeafResources('ast_common_rock', v)),
    ...asteroidPoolWarmResources(),
  ]);
  for (const res of expected) {
    if (res.material.transparent) continue;
    assert.ok(pairs.has(`${res.geometry.uuid}|${res.material.uuid}`), 'every pooled pair has a plain twin');
  }
  const optic = root.children.filter((mesh) => String(mesh.material.customProgramCacheKey?.() || '').includes('optic'));
  assert.ok(optic.length > 0, 'optic skins are included');
});

test('plain twins are admitted once per loading run on the opening-required lane', async () => {
  const calls = [];
  const render = { compileObjectPipelines: (subject, options) => { calls.push({ subject, options }); return Promise.resolve({ ok: true }); } };
  const state = { mode: 'loading' };
  const build = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())); return g; };
  const isActive = () => true;
  assert.ok(admitAsteroidPlainTwins(state, render, 7, isActive, build));
  assert.equal(admitAsteroidPlainTwins(state, render, 7, isActive, build), null, 'same run admits once');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.openingRequired, true);
  assert.equal(calls[0].options.explicit, true);
  assert.equal(calls[0].options.isActive, undefined, "the picture owner guard is not forwarded");
  assert.equal(calls[0].options.debugBy, 'asteroid-plain-twin-env');
  assert.ok(admitAsteroidPlainTwins(state, render, 8, isActive, build), 'a new run admits again');
  assert.equal(calls.length, 2);
  assert.equal(admitAsteroidPlainTwins({ mode: 'flight' }, render, 9, isActive, build), null, 'never outside loading');
  assert.equal(admitAsteroidPlainTwins(state, {}, 10, isActive, build), null, 'no admission seam, no work');
  assert.equal(admitAsteroidPlainTwins(state, render, 11, isActive, () => new THREE.Group()), null, 'empty group is skipped');
  assert.equal(admitAsteroidPlainTwins(state, render, 12, isActive, () => { throw new Error('boom'); }), null, 'build failure is best effort');
  assert.equal(calls.length, 2);
});

import { getLoadSession } from '../src/render/loadSession.js';
import { linkAsteroidPlainTwinsWhenCompiled, linkTwinProgramsBeforeLift } from '../src/render/pipelineReadiness.js';

test('twins are admitted without the picture owner guard that dies when mode leaves loading', () => {
  const calls = [];
  const render = { compileObjectPipelines: (subject, options) => { calls.push(options); return Promise.resolve({ ok: true }); } };
  const admission = admitAsteroidPlainTwins({ mode: 'loading' }, render, 21, () => false, () => {
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())); return g;
  });
  assert.ok(admission);
  assert.equal('isActive' in calls[0], false);
  assert.ok(admission.twinRoot);
});

test('twin programs are linked through the unused pool only before the veil lifts', () => {
  const program = { id: 1 };
  const material = new THREE.MeshStandardMaterial();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const linked = [];
  const render = {
    renderer: {
      properties: { get: (m) => (m === material ? { currentProgram: program, programs: new Map([['k', program]]) } : null) },
      userData: { spacefaceUnusedPrograms: { linkNow: (set) => { linked.push([...set]); return set.size; } } },
    },
  };
  assert.equal(linkTwinProgramsBeforeLift(render, root), 1);
  assert.deepEqual(linked, [[program]]);
  getLoadSession(render).veil.liftAt = 1234;
  assert.equal(linkTwinProgramsBeforeLift(render, root), 0, 'never links after lift');
  assert.equal(linked.length, 1);
});

test('twin link runs when the admission resolves or is rejected as owner-inactive', async () => {
  const root = new THREE.Group();
  const seen = [];
  const link = (render, r) => { seen.push(r); return 1; };
  const ok = Promise.resolve({}); ok.twinRoot = root;
  await linkAsteroidPlainTwinsWhenCompiled(ok, {}, link);
  const bad = Promise.reject(new Error('Incomplete appearance admission: owner-inactive')); bad.twinRoot = root;
  await linkAsteroidPlainTwinsWhenCompiled(bad, {}, link);
  assert.deepEqual(seen, [root, root]);
  assert.equal(linkAsteroidPlainTwinsWhenCompiled(null, {}, link), null);
});
