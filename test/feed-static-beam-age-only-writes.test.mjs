import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

function fixture() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const uploads = createDynamicBufferCoordinator(scene);
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 4, timeoutS: 2, scene });
  scene.add(pool.group);
  const poses = pool.geometry.attributes.position.data;
  const styles = pool.geometry.attributes.color.data;
  assert.equal(pool.halo.geometry.attributes.position.data, poses);
  assert.equal(pool.halo.geometry.attributes.color.data, styles);
  const submit = () => {
    const epoch = uploads.arm();
    scene.onBeforeRender({}, scene, camera, null);
    let components = 0;
    for (const range of poses.updateRanges) components += range.count;
    for (const attr of [poses, styles]) {
      if (!attr.updateRanges.length) continue;
      attr.clearUpdateRanges();
      attr.onUploadCallback();
    }
    uploads.disarm(epoch);
    return components;
  };
  const beam = { beamKey: 'k', ownerId: 17, ownerGeneration: 2,
    from: { x: 10, z: 4 }, to: { x: 18, z: 9 } };
  return { pool, submit, beam, poses, styles };
}

test('a sustained beam advances shader time without publishing quads until a live input changes', () => {
  const { pool, submit, beam, poses, styles } = fixture();
  pool.upsert(beam, 0);
  pool.update(0);
  assert.ok(submit() > 0);
  pool.update(0.1);
  assert.equal(submit(), 28);
  pool.upsert(beam, 0.11);
  pool.update(0.11);
  submit();
  const versions = () => [poses.version, styles.version];
  const baseline = versions();
  for (let i = 12; i <= 30; i++) {
    pool.upsert(beam, i / 100);
    pool.update(i / 100);
    assert.equal(submit(), 0);
  }
  assert.deepEqual(versions(), baseline);
  assert.equal(pool._beamShaderShared.time.value, 0.3);
  pool.retarget({ ownerId: 17, pos: { x: 22, z: 10 } }, 0.31);
  pool.update(0.31);
  assert.equal(submit(), 28);
  pool.update(0.32, null, null, 0, () => ({ x: 13, z: 3 }));
  assert.equal(submit(), 28);
  const local = (x, z, out) => { out.x = x - 40; out.z = z; };
  pool.update(0.33, local, null, 3);
  assert.equal(submit(), 28);
  pool.update(0.34, local, { reducedFlash: true }, 3);
  assert.equal(submit(), 28, 'flash transition still invalidates a width clamped by zoom');
  pool.stop(beam, 0.35);
  pool.update(0.35, local, { reducedFlash: true }, 3);
  assert.equal(submit(), 28);
  pool.update(0.7);
  assert.equal(pool.activeCount, 0);
  assert.ok(poses.array.every(n => n === 0));
  pool.upsert({ ...beam, ownerGeneration: 3 }, 0.8);
  pool.update(0.8);
  assert.equal(submit(), 28);
  assert.ok(poses.array.some(n => n !== 0));
});

test('thermal colour and contact changes do not dirty unchanged endpoints', () => {
  const { pool, submit, beam, poses, styles } = fixture();
  beam.weaponId = 'wpn_incinerator_m';
  pool.upsert(beam, 0);
  pool.update(0.2);
  submit();
  const color = styles.version;
  pool.upsert({ ...beam, thermalContact: 'shield' }, 0.3, { coreColor: '#ff0000' });
  pool.update(0.3);
  assert.equal(submit(), 0);
  assert.ok(styles.version > color);
  assert.equal(pool.geometry.attributes.aSfThermal.getX(0), 2);
});
