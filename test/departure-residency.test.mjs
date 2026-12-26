import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { render } from '../src/render/renderer.js';
import { admitOpeningUnitsAcrossSlices, uniqueAdmissionUnits } from '../src/render/residencyManager.js';
import {
  openingCompileIssueKey, openingPreparationContext, openingPreparationDelta, recordOpeningDraws,
} from '../src/render/runtime/openingAdmissionPlanning.js';

test('an opening joins matching colour links once while touching every private instance buffer', async () => {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const a = new THREE.InstancedMesh(geometry, material, 2);
  const b = new THREE.InstancedMesh(geometry, material, 2);
  const c = new THREE.Mesh(geometry, new THREE.MeshDepthMaterial());
  scene.add(a, b, c);
  const leaves = [a, b, c];
  const stamps = new WeakMap();
  const owner = Object.assign(Object.create(render), {
    renderer: { extensions: { get: () => ({}) } }, scene, cam: { obj: new THREE.PerspectiveCamera() },
  });
  const target = new THREE.WebGLRenderTarget(1, 1);
  const env = new THREE.Texture();
  const context = (epoch = 1, lightLayout = 2) =>
    openingPreparationContext(owner.renderer, env, target, 'renderGraph', epoch, lightLayout, true);
  const remaining = () => openingPreparationDelta(leaves, stamps, context());
  const issued = [], drawn = [];
  let linked = 0;
  // a8036cfb26 moved post-opening admission out of the renderer into
  // admitOpeningUnitsAcrossSlices (flightCook owns the production route now);
  // drive that same lane directly with a stub readiness batch.
  const result = await admitOpeningUnitsAcrossSlices({
    units: uniqueAdmissionUnits(remaining()),
    strict: true,
    isActive: () => true,
    issueKeyFor: openingCompileIssueKey,
    beginReadinessBatch: () => ({
      drain() { return { programs: 0 }; },
      close() {},
    }),
    compileLeaves(subjects) {
      issued.push(...subjects);
      for (const subject of subjects) {
        const program = { program: {}, isReady() { linked++; return true; } };
        assert.equal(program.isReady(), true, 'issued program links during compile');
      }
      return true;
    },
    touchBatchSize: 24,
    touchMany(subjects) {
      assert.equal(linked, 2);
      drawn.push(...subjects);
      const ids = new Set(subjects.map(s => s.uuid));
      recordOpeningDraws(subjects, ids, stamps, context());
      return { skipped: false };
    },
  });
  assert.equal(result.incomplete, false);
  assert.equal(result.issueDedupeSkips, 1);
  assert.equal(issued.length, 2);
  assert.deepEqual(new Set(drawn), new Set(leaves));
  assert.deepEqual(remaining(), []);
  b.instanceMatrix.needsUpdate = true;
  assert.deepEqual(remaining(), [b]);
  recordOpeningDraws(scene, new Set([b.uuid]), stamps, context());
  c.material.defines = { CUTOUT: 1 };
  assert.deepEqual(remaining(), [c]);
  recordOpeningDraws(scene, new Set([c.uuid]), stamps, context());
  const fitted = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  b.material = fitted;
  assert.deepEqual(remaining(), [b]);
  recordOpeningDraws(scene, new Set([b.uuid]), stamps, context());
  fitted.map.needsUpdate = true;
  assert.deepEqual(remaining(), [b]);
  recordOpeningDraws(scene, new Set([b.uuid]), stamps, context());
  assert.deepEqual(remaining(), []);
  assert.deepEqual(openingPreparationDelta(leaves, stamps, context(2)), leaves);
  assert.deepEqual(openingPreparationDelta(leaves, stamps, context(1, 3)), leaves);
  target.texture.type = THREE.HalfFloatType;
  assert.deepEqual(remaining(), leaves);
});

test('only actual draws admit a leaf and custom shader edits change its link', () => {
  const material = new THREE.ShaderMaterial({ uniforms: { trim: { value: new THREE.Texture() } } });
  const a = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const b = new THREE.Mesh(a.geometry, material);
  const stamps = new WeakMap();
  recordOpeningDraws([a, b], new Set([a.uuid]), stamps, 'graph');
  assert.deepEqual(openingPreparationDelta([a, b], stamps, 'graph'), [b]);
  material.uniforms.trim.value.needsUpdate = true;
  assert.deepEqual(openingPreparationDelta([a, b], stamps, 'graph'), [a, b]);
  const oldDepth = openingCompileIssueKey(a);
  material.depthPacking = THREE.RGBADepthPacking;
  assert.notEqual(openingCompileIssueKey(a), oldDepth);
  material.fragmentShader = 'void main() { gl_FragColor = vec4(0.0); }';
  const old = openingCompileIssueKey(a);
  material.fragmentShader = material.fragmentShader.replace('0.0', '1.0');
  assert.notEqual(openingCompileIssueKey(a), old);
});
