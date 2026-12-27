import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { render, createOpeningSpecimenCohort } from '../src/render/renderer.js';
import { holdStaticBatchGeometry } from '../src/render/staticBatchGeometryCache.js';
import { admitOpeningUnitsAcrossSlices, collectAdmissionUnitsPaced, uniqueAdmissionUnits } from '../src/render/residencyManager.js';
import { openingCompileIssueKey, recordOpeningDraws, openingPreparedFilter } from '../src/render/runtime/openingAdmissionPlanning.js';

test('loading links pool and fallback variants behind one fence and releases temporary meshes only after drain', async () => {
  const scene = new THREE.Scene(), calls = [];
  const host = { scene, _meshes: new Map(), state: { mode: 'loading',
    render: { compileObjectPipelines() { calls.push('standalone'); } } } };
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const releaseGeometry = holdStaticBatchGeometry(geometry);
  let geometryDisposals = 0;
  geometry.addEventListener('dispose', () => geometryDisposals++);
  const mounted = new THREE.InstancedMesh(geometry, material, 2);
  mounted.setColorAt(0, new THREE.Color());
  scene.add(mounted);
  const cohort = createOpeningSpecimenCohort();
  const resource = { geometry, material };
  const stage = render._runKeyedAsteroidSpecimenWarm.bind(host);
  await stage([resource, resource], { cohort });
  const twins = [...cohort.leaves];
  assert.equal(twins.length, 2);
  // Only an InstancedMesh owns a per-object buffer and emits dispose.
  const instance = twins.find(mesh => mesh.isInstancedMesh);
  let disposed = 0;
  instance.addEventListener('dispose', () => disposed++);
  const units = uniqueAdmissionUnits([mounted, ...cohort.leaves]);
  assert.deepEqual(units.geometrySubjects.filter(m => m.geometry === geometry && m !== mounted), []);
  assert.equal(units.programSubjects.length, 3);
  assert.deepEqual(scene.children, [mounted]);
  await admitOpeningUnitsAcrossSlices({
    renderer: {}, units, strict: true, issueKeyFor: openingCompileIssueKey,
    beginReadinessBatch: () => ({
      drain() {
        calls.push('drain');
        assert.equal(disposed, 0);
        assert.ok(twins.every(mesh => mesh.parent));
        return { programs: 0 };
      },
      close() {},
    }),
    compileLeaves(leaves) {
      for (const mesh of leaves) calls.push(mesh.instanceColor ? 'colored' : mesh.isInstancedMesh ? 'plain' : 'direct');
      return { linked: true };
    },
    touchBatchSize: 24,
    touchMany(meshes) {
      const drawable = meshes.filter(mesh => mesh.parent === scene);
      assert.deepEqual(drawable, [mounted]);
      return { skipped: !drawable.length };
    },
    touchOne() { assert.fail('the batch must share its draw'); },
  });
  assert.deepEqual(calls, ['colored', 'plain', 'direct', 'drain']);
  cohort.dispose();
  cohort.dispose();
  assert.equal(disposed, 1);
  assert.ok(twins.every(mesh => mesh.parent === null));
  assert.equal(cohort.leaves.length, 0);
  assert.deepEqual(scene.children, [mounted]);
  assert.equal(mounted.material, material);
  await stage([resource]);
  assert.equal(calls.at(-1), 'standalone', 'unrelated live registrations still own their warm');
  assert.equal(geometryDisposals, 0, 'the mounted mesh retains the shared geometry');
  mounted.dispose();
  releaseGeometry();
  assert.equal(geometryDisposals, 1, 'both fallback variants released their leases');
  material.dispose();
});

test('cancelled specimen collection releases its twins before the source geometry', async () => {
  const host = { scene: new THREE.Scene(), _meshes: new Map(), state: { mode: 'loading' } };
  const cohort = createOpeningSpecimenCohort();
  const order = [];
  cohort.retain(() => order.push('source'));
  await render._runKeyedAsteroidSpecimenWarm.call(host, [
    { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() },
  ], { cohort });
  const twin = cohort.leaves[0];
  twin.addEventListener('dispose', () => order.push('twin'));
  cohort.dispose();
  assert.equal(twin.parent, null);
  assert.deepEqual(order, ['twin', 'source']);
});

test('one paced census preserves variant and upload ownership across yields and invalidates changed draws', async () => {
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const hull = new THREE.Mesh(geometry, material);
  const instances = () => new THREE.InstancedMesh(geometry, material, 2);
  const a = instances(), b = instances(), tint = instances();
  tint.setColorAt(0, new THREE.Color());
  const stamps = new WeakMap();
  recordOpeningDraws([a, b], new Set([a.uuid]), stamps, 'sector');
  let slices = 0;
  const subjects = [a, hull, b, hull, tint, a];
  const units = await collectAdmissionUnitsPaced(subjects, () => {
    if (++slices === 2) a.instanceMatrix.needsUpdate = true;
  }, { size: 2, skipForSlice: () => openingPreparedFilter(stamps, 'sector') });
  assert.equal(slices, 3);
  assert.equal(units.materialCount, 1);
  assert.equal(units.geometryCount, 4);
  assert.deepEqual(units.programSubjects.map(o => o.id), [hull.id, b.id, tint.id]);
  assert.deepEqual(units.geometrySubjects.map(o => o.id), [hull.id, b.id, tint.id, a.id]);
  let paced = 0;
  assert.equal(await collectAdmissionUnitsPaced(subjects, () => paced++, {
    size: 2, isStale: () => paced > 0,
  }), null);
  assert.equal(paced, 1);
  for (const object of [a, b, tint, geometry, material]) object.dispose();
});
