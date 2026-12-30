import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';
import {
  disposeRendererOwnedResources, render, retirePmremGenerator, retireSceneEnvRebindQueue, serviceRenderMeshResidency,
} from '../src/render/renderer.js';

function generatorCounter() {
  const calls = [];
  return {
    calls,
    dispose() {
      calls.push('dispose');
    },
  };
}

test('context loss abandons the obsolete PMREM generator without disposing through the restored context', () => {
  const generator = generatorCounter();
  const owner = {
    _contextLost: true,
    _pmremGenerator: generator,
    _pmremContextSeq: 4,
  };

  assert.equal(retirePmremGenerator(owner, { contextLost: true }), false);
  assert.deepEqual(generator.calls, [], 'dead-context PMREM must never be disposed after loss');
  assert.equal(owner._pmremGenerator, null);
  assert.equal(owner._pmremContextSeq, null);
});

test('live renderer retirement still disposes the current PMREM generator once', () => {
  const generator = generatorCounter();
  const owner = {
    _contextLost: false,
    _pmremGenerator: generator,
    _pmremContextSeq: 4,
  };

  assert.equal(retirePmremGenerator(owner, { contextLost: false }), true);
  assert.deepEqual(generator.calls, ['dispose']);
  assert.equal(owner._pmremGenerator, null);
  assert.equal(owner._pmremContextSeq, null);
});

test('env rebind queue abandons lost targets, preserves un-migrated maps, and clears on teardown', (t) => {
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { getElementById: () => ({ style: { display: 'none' }, dataset: {} }) },
  });
  t.after(() => prevDoc ? Object.defineProperty(globalThis, 'document', prevDoc) : delete globalThis.document);
  const target = (id, log) => ({ texture: new THREE.Texture(), dispose() { log.push(id); } });
  const makeOwner = (ts, log) => { let i = 0; return {
    renderer: { getContext: () => ({ isContextLost: () => false }), dispose() { log.push('renderer'); } },
    scene: new THREE.Scene(), state: { mode: 'loading', render: {}, contextRestoreSeq: 0, entities: new Map() },
    _foundryEnvTexture: new THREE.Texture(), _pmremGenerator: { fromScene: () => ts[i++], dispose() {} },
    _pmremContextSeq: 0, _bakeEnv: render._bakeEnv, _queueEnvironmentVariantAdmission() {},
    _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueueHead: 0,
  }; };

  const log = [], t1 = target('t1', log), t2 = target('t2', log), t3 = target('t3', log);
  const o = makeOwner([t1, t2, t3], log);
  const m1 = new THREE.MeshStandardMaterial(), m2 = new THREE.MeshStandardMaterial();
  o.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), m1), new THREE.Mesh(new THREE.BoxGeometry(), m2));
  o._bakeEnv({ force: true }); m1.envMap = o._envMap;
  o._bakeEnv({ force: true }); m2.envMap = o._envMap;
  const iter = o._envRebindQueue[0].iter;
  o._contextLost = true; serviceRenderMeshResidency(o, 0);
  assert.deepEqual(log, []);
  const prev = retireSceneEnvRebindQueue(o, { contextLost: true });
  assert.deepEqual(prev, [t1.texture]); assert.equal(iter.next().done, true); assert.equal(o._envRebindQueue, null);
  o._contextLost = false; o.state.contextRestoreSeq = o._pmremContextSeq = 1;
  o._bakeEnv({ previousEnvMap: new Set([...prev, t2.texture]), disposePrevious: false, force: true, restoringContext: true });
  serviceRenderMeshResidency(o, 0);
  assert.equal(m1.envMap, t3.texture); assert.equal(m2.envMap, t3.texture); assert.deepEqual(log, []);

  for (const contextLost of [false, true]) {
    const l = [], ow = makeOwner([target('q1', l), target('q2', l)], l);
    ow._bakeEnv({ force: true }); ow._bakeEnv({ force: true });
    const it = ow._envRebindQueue[0].iter;
    disposeRendererOwnedResources(ow, { contextLost });
    assert.equal(ow._envRebindQueue, null); assert.equal(it.next().done, true);
    assert.equal(l.includes('q1'), !contextLost);
    if (!contextLost) assert.ok(l.indexOf('q1') < l.indexOf('renderer'));
  }
});
