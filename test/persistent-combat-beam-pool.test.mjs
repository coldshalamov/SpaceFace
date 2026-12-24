import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { BEAM_COOLING_S, PersistentCombatBeamPool, beamViewDistance } from '../src/render/combat/persistentBeams.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

const identityLocal = (x, z, out) => {
  out.x = x;
  out.z = z;
  return out;
};

test('beam pixel sizing is invariant under travel and floating-origin rebases', () => {
  const distance = beamViewDistance({ position: { x: 0, y: 120, z: -80 } }, { x: 0, z: 0 });
  for (const offset of [2000, -20000, 1e6]) {
    assert.equal(beamViewDistance({ position: { x: offset, y: 120, z: offset - 80 } },
      { x: offset, z: offset }), distance);
  }
  assert.equal(beamViewDistance(null, null, 230), 230);
});

function acknowledgePublished(attributes) {
  for (const attribute of attributes) {
    if (attribute.updateRanges.length === 0) continue;
    attribute.clearUpdateRanges();
    attribute.onUploadCallback();
  }
}

test('persistent combat beams update in place with a bounded two-draw pool', () => {
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 4, timeoutS: 0.2 });
  assert.equal(pool.group.children.length, 2);
  assert.ok(pool.group.children.every((child) => child.isMesh));
  assert.equal(pool.geometry.type, 'BufferGeometry');
  assert.equal(pool.geometry.name, 'sf-combat-beam-core-batch',
    'beam pool must use a directly authored XZ quad batch');
  assert.equal(pool.coreMaterial.side, THREE.DoubleSide);
  assert.ok(pool.group.children.every(mesh => mesh.material.forceSinglePass),
    'each flat layer must submit once even when transparent and double-sided');
  assert.equal(pool.coreMaterial.blending, THREE.NormalBlending,
    'sustained beam must retain a stable non-bloom core over black space');
  assert.equal(pool.coreMaterial.transparent, true,
    'core belongs in the late transparent pass so opaque background layers cannot erase it');
  assert.equal(pool.haloMaterial.blending, THREE.AdditiveBlending,
    'only the beam sheath should use additive energy blending');

  pool.upsert({
    beamKey: 'ship:0', ownerId: 'ship', weaponId: 'beam', phase: 'begin',
    from: { x: 1, z: 2 }, to: { x: 11, z: 2 },
  }, 1, { coreColor: '#ffffff', accentColor: '#55ccff' });
  pool.update(1, identityLocal);
  assert.equal(pool.activeCount, 1);
  assert.equal(pool.startCount, 1);
  assert.ok(Array.from(pool.geometry.attributes.position.array.slice(0, 12)).some((value) => value !== 0),
    'active beam must write non-degenerate gameplay-plane vertices');
  assert.ok(pool.geometry.attributes.color.getX(0) > 0,
    'the ignition frame must carry authored material instead of a black first-frame line');
  assert.equal(pool.geometry.getAttribute('aSfBorn').getX(0), 1,
    'loaded-beam lifecycle must carry its authoritative birth clock');
  const stablePositionBuffer = pool.geometry.attributes.position.array;
  assert.equal(pool.retarget({ attackerId: 'ship', weaponId: 'beam', pos: { x: 8, z: 2 } }, 1.02), 1);
  assert.equal(pool._byKey.get('ship:0').toX, 8);

  pool.upsert({
    beamKey: 'ship:0', phase: 'update', from: { x: 2, z: 4 }, to: { x: 22, z: 4 },
  }, 1.05, { coreColor: '#ffffff', accentColor: '#55ccff' });
  pool.update(1.05, identityLocal);
  assert.equal(pool.activeCount, 1);
  assert.equal(pool.startCount, 1, 'updates must not respawn a beam');
  assert.equal(pool.geometry.attributes.position.array, stablePositionBuffer,
    'beam updates must reuse the preallocated geometry buffer');

  pool.stop({ beamKey: 'ship:0' });
  assert.equal(pool.activeCount, 1, 'stop begins a bounded visual drain before retirement');
  assert.equal(pool.group.visible, true);
  pool.update(1.05 + BEAM_COOLING_S + 0.01, identityLocal);
  assert.equal(pool.activeCount, 0);
  assert.equal(pool.group.visible, false);
  assert.deepEqual(Array.from(pool.geometry.attributes.position.array.slice(0, 28)), Array(28).fill(0),
    'released beam slot must collapse without allocating or leaving stale pixels');
  pool.dispose();
});

test('persistent combat beams retire on bounded timeout if a stop event is lost', () => {
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2, timeoutS: 0.1 });
  pool.upsert({ beamKey: 'npc:1', from: { x: 0, z: 0 }, to: { x: 5, z: 5 } }, 2);
  pool.update(2.2, identityLocal);
  assert.equal(pool.activeCount, 1, 'lost receipts enter the same visible drain as explicit stops');
  pool.upsert({ beamKey: 'npc:1', from: { x: 0, z: 0 }, to: { x: 6, z: 5 } }, 2.21);
  assert.equal(pool.startCount, 1, 'a timeout drain re-latches without restarting the source');
  pool.update(2.21 + BEAM_COOLING_S + 0.01, identityLocal);
  assert.equal(pool.activeCount, 0);
  pool.dispose();
});

test('persistent combat beams restart the source after an explicit stop', () => {
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2, timeoutS: 0.2 });
  pool.upsert({ beamKey: 'ship:0', from: { x: 0, z: 0 }, to: { x: 5, z: 0 } }, 1);
  pool.stop({ beamKey: 'ship:0' }, 1.02);
  pool.upsert({ beamKey: 'ship:0', from: { x: 0, z: 0 }, to: { x: 6, z: 0 } }, 1.04);
  assert.equal(pool.startCount, 2, 'an explicit stop followed by a start gets a new source ignition');
  assert.equal(pool._byKey.get('ship:0').bornAt, 1.04, 'the restarted beam receives a fresh birth clock');
  pool.dispose();
});

test('persistent beam pool rejects ownerless updates instead of aliasing them under an undefined key', () => {
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2, timeoutS: 0.1 });
  assert.equal(pool.upsert({ from: { x: 0, z: 0 }, to: { x: 5, z: 5 } }, 1), false);
  assert.equal(pool.activeCount, 0);
  assert.equal(pool._byKey.size, 0);
  pool.dispose();
});

test('persistent beam uploads retain sparse slots and publish only the changed quads', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = new PersistentCombatBeamPool(THREE, {
    maxBeams: 16,
    timeoutS: 1,
    scene,
  });
  scene.add(pool.group);
  const { position, color, aSfAxial, aSfThermal } = pool.core.geometry.attributes;
  const attributes = [position.data, color.data];
  assert.equal(aSfAxial.data, position.data);
  assert.equal(aSfThermal.data, color.data);
  assert.equal(pool.halo.geometry.attributes.position.data, position.data);
  assert.equal(pool.halo.geometry.attributes.color.data, color.data);

  for (let slot = 0; slot < 16; slot++) {
    pool.upsert({
      beamKey: `ship:${slot}`,
      ownerId: 'ship',
      weaponId: `beam-${slot}`,
      from: { x: slot, z: 0 },
      to: { x: slot + 8, z: 2 },
    }, 1, { coreColor: '#ffffff', accentColor: '#55ccff' });
  }
  pool.update(1, identityLocal);
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  assert.ok(attributes.every((attribute) => attribute.updateRanges[0]?.count === attribute.array.length),
    'initial residency must still upload each complete bounded buffer');
  acknowledgePublished(attributes);
  coordinator.disarm(epoch);

  for (let slot = 0; slot < 15; slot++) pool.stop({ beamKey: `ship:${slot}` });
  pool.update(1.01, identityLocal);
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  acknowledgePublished(attributes);
  coordinator.disarm(epoch);
  assert.equal(pool.activeCount, 16, 'stopped slots remain drawable while their loaded volumes drain');
  pool.update(1 + BEAM_COOLING_S + 0.01, identityLocal);
  assert.equal(pool.activeCount, 1, 'the highest sparse slot remains after bounded drains retire');
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  acknowledgePublished(attributes);
  coordinator.disarm(epoch);

  const requestedBefore = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  pool.upsert({
    beamKey: 'ship:15',
    ownerId: 'ship',
    weaponId: 'beam-15',
    from: { x: 16, z: 1 },
    to: { x: 28, z: 3 },
  }, 1.02, { coreColor: '#ffffff', accentColor: '#55ccff' });
  pool.update(1.02, identityLocal);
  assert.ok(attributes.every((attribute) => attribute.updateRanges.length === 0),
    'logical writes must remain private until the renderer-owned publication point');

  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of attributes) {
    assert.deepEqual(attribute.updateRanges, [{ start: 15 * 4 * attribute.stride, count: 4 * attribute.stride }],
      'one sparse beam rewrite must upload one four-vertex quad, not the full pool');
  }
  const requestedAfter = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  const fullUploadBytes = attributes.reduce((sum, attribute) => sum + attribute.array.byteLength, 0);
  assert.equal(requestedAfter - requestedBefore, 4 * (7 + 9) * Float32Array.BYTES_PER_ELEMENT);
  assert.equal((requestedAfter - requestedBefore) / fullUploadBytes, 1 / 16,
    'the production-sized one-beam update must request 93.75% fewer bytes');
  acknowledgePublished(attributes);
  coordinator.disarm(epoch);
  pool.dispose();
});
