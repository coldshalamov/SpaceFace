import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';

import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createDynamicBufferCoordinator, disposeDynamicBufferCoordinator,
  createDynamicComponentSpan,
  markDynamicBufferItems,
  markDynamicComponentRange,
  registerDynamicBufferOwner,
  replaceDynamicBufferAttribute,
  unregisterDynamicBufferOwner,
} from '../src/render/dynamicBufferRanges.js';
import {
  commitInstancedSpriteBuckets,
  createInstancedSpriteBuckets,
  resetInstancedSpriteBuckets,
  writeInstancedSpriteFields,
} from '../src/render/combat/instancedSpritePool.js';
import {
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  registerAsteroidBaseLeaf,
  syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import {
  KESTREL_MAIN_PLUME_RECIPE,
  KESTREL_RCS_RECIPE,
} from '../src/render/thruster/recipes/kestrelRecipes.js';
import { ContinuousPlumeSystem } from '../src/render/thruster/systems/continuousPlume.js';
import { RcsImpulseSystem } from '../src/render/thruster/systems/rcsImpulse.js';
import { vfx } from '../src/render/vfx.js';
import { writeMasslineRope } from '../src/render/masslineRope.js';
import { masslineChainNoteRelease, masslineChainNoteContact } from '../src/render/masslineChainReadout.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';
import * as partsLibrary from '../src/render/partsLibrary.js';
import * as poolProbes from './helpers/authoredInstancePoolProbes.mjs';

// One instanced owner with three separate streams (matrix, colour, opacity).
function makeTripleOwner(scene, capacity) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  const color = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  const attributes = [mesh.instanceMatrix, color, opacity];
  for (const attribute of attributes) attribute.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  const owner = registerDynamicBufferOwner(scene, {
    id: 'triple-instances',
    mesh,
    attributes: ['matrix', 'color', 'opacity'].map((name, i) => ({ name, attribute: attributes[i] })),
  });
  return {
    mesh, owner, attributes,
    write: index => attributes.forEach((_, stream) => markDynamicBufferItems(owner, stream, index)),
    commit: count => commitDynamicBufferOwner(owner, count),
  };
}

function acknowledgeInitial(attribute) {
  attribute.onUploadCallback();
  assert.equal(attribute.updateRanges.length, 0);
}

function acknowledgeUpdate(attribute) {
  attribute.clearUpdateRanges();
  attribute.onUploadCallback();
}

function makeOwnerFixture(capacity = 4) {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aFixture', attribute);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const owner = registerDynamicBufferOwner(scene, {
    id: 'fixture',
    mesh,
    attributes: [{ name: 'fixture', attribute }],
  });
  return { scene, coordinator, attribute, material, mesh, owner, camera: new THREE.PerspectiveCamera() };
}

function beginSceneRender(fixture) {
  const epoch = fixture.coordinator.arm();
  fixture.scene.onBeforeRender({}, fixture.scene, fixture.camera, null);
  return epoch;
}

function makeInterleavedOwnerFixture(capacity = 4) {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const backing = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 18), 18);
  const views = [
    new THREE.InterleavedBufferAttribute(backing, 3, 0),
    new THREE.InterleavedBufferAttribute(backing, 4, 3),
    new THREE.InterleavedBufferAttribute(backing, 4, 7),
    new THREE.InterleavedBufferAttribute(backing, 4, 11),
    new THREE.InterleavedBufferAttribute(backing, 3, 15),
  ];
  for (let index = 0; index < views.length; index++) {
    geometry.setAttribute(`packed${index}`, views[index]);
  }
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const owner = registerDynamicBufferOwner(scene, {
    id: 'interleaved-fixture',
    mesh,
    attributes: [{ name: 'packed', attribute: backing }],
  });
  return {
    scene,
    coordinator,
    backing,
    views,
    geometry,
    material,
    mesh,
    owner,
    camera: new THREE.PerspectiveCamera(),
  };
}

test('component spans bridge nearby writes while retaining their logical size', () => {
  const span = createDynamicComponentSpan(32);
  markDynamicComponentRange(span, 12, 4);
  markDynamicComponentRange(span, 3, 6);
  markDynamicComponentRange(span, 20, 3);
  assert.deepEqual(span.ranges, [{ start: 3, count: 20 }]);
  assert.deepEqual([span.capacity, span.start, span.end, span.logicalComponents], [32, 3, 23, 13]);
  assert.throws(() => markDynamicComponentRange(span, 31, 2), /exceeds capacity/);
});

test('owner registration leaves every attribute untouched when a later attribute is rejected', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const geometry = new THREE.BufferGeometry();
  const accepted = new THREE.BufferAttribute(new Float32Array(12), 3);
  const rejected = new THREE.BufferAttribute(new Float32Array(12), 3);
  rejected.onUpload(() => {});
  geometry.setAttribute('accepted', accepted);
  geometry.setAttribute('rejected', rejected);
  const mesh = new THREE.Points(geometry, new THREE.PointsMaterial());
  mesh.frustumCulled = false;
  scene.add(mesh);

  assert.throws(
    () => registerDynamicBufferOwner(scene, {
      id: 'partial-owner',
      mesh,
      attributes: [
        { name: 'accepted', attribute: accepted },
        { name: 'rejected', attribute: rejected },
      ],
    }),
    /rejected already owns an upload callback/,
  );

  assert.equal(Object.hasOwn(accepted, 'onUploadCallback'), false,
    'a failed owner must not leave its earlier callback installed');
  assert.equal(coordinator.getDiagnostics().registeredOwners, 0);
  assert.equal(coordinator.getDiagnostics().updateRangeAllocations, 0);
  assert.doesNotThrow(() => registerDynamicBufferOwner(scene, {
    id: 'recovered-owner',
    mesh,
    attributes: [{ name: 'accepted', attribute: accepted }],
  }), 'the untouched attribute remains admissible after the rejected transaction');
});

test('scene-owned publication forces the initial buffer and restores the prior hook', () => {
  const fixture = makeOwnerFixture();
  const prior = function priorSceneHook(renderer, scene, camera, target) {
    assert.equal(this, fixture.scene);
    assert.equal(scene, fixture.scene);
    assert.equal(camera, fixture.camera);
    assert.equal(target, null);
    fixture.priorCalls = (fixture.priorCalls || 0) + 1;
  };
  fixture.scene.onBeforeRender = prior;
  fixture.material.visible = false;

  const epoch = beginSceneRender(fixture);
  assert.equal(fixture.priorCalls, 1);
  assert.deepEqual(fixture.attribute.updateRanges, [{ start: 0, count: 12 }]);
  assert.equal(fixture.attribute.version, 1);
  assert.throws(() => assertDynamicBufferOwnerWritable(fixture.owner), /after publication/);
  acknowledgeInitial(fixture.attribute);
  assert.throws(() => assertDynamicBufferOwnerWritable(fixture.owner), /after publication/);
  fixture.coordinator.disarm(epoch);

  assert.equal(fixture.scene.onBeforeRender, prior);
  assert.equal(fixture.owner.diagnostics.forceFullUploads, 1);
  assert.equal(fixture.owner.diagnostics.acknowledgements, 1);
});

test('ordinary dirty spans survive skipped draws and publish once on eligibility', () => {
  const fixture = makeOwnerFixture();
  let epoch = beginSceneRender(fixture);
  const retainedRangeRecord = fixture.attribute.updateRanges[0];
  acknowledgeInitial(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  markDynamicBufferItems(fixture.owner, 0, 1);
  markDynamicBufferItems(fixture.owner, 0, 3);
  commitDynamicBufferOwner(fixture.owner, 4);
  fixture.material.visible = false;
  const versionBeforeSkip = fixture.attribute.version;

  epoch = beginSceneRender(fixture);
  assert.equal(fixture.attribute.version, versionBeforeSkip);
  assert.equal(fixture.attribute.updateRanges.length, 0);
  fixture.coordinator.disarm(epoch);

  fixture.material.visible = true;
  epoch = beginSceneRender(fixture);
  assert.deepEqual(fixture.attribute.updateRanges, [{ start: 3, count: 9 }]);
  assert.equal(fixture.attribute.updateRanges[0], retainedRangeRecord,
    'renderer generations reuse one owner-held update-range record');
  assert.equal(fixture.attribute.version, versionBeforeSkip + 1);
  acknowledgeUpdate(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  assert.equal(fixture.owner.diagnostics.partialUploads, 1);
  assert.equal(fixture.owner.diagnostics.drawEligibilitySkips, 1);
  assert.equal(fixture.coordinator.getDiagnostics().updateRangeAllocations, 1,
    'one registration-time record replaces per-upload range allocations');
  assert.equal(fixture.coordinator.getDiagnostics().updateRangeRecordReuses, 1);
});

test('two distant instance writes survive a withheld draw and reach Three as separate uploads', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const { mesh, owner, attributes, write, commit } = makeTripleOwner(scene, 128);
  const transfers = [];
  const driver = WebGLAttributes({
    createBuffer() { return {}; },
    bindBuffer() {},
    bufferData() {},
    bufferSubData(target, offset, data, start, count) {
      assert.equal(offset, start * data.BYTES_PER_ELEMENT);
      transfers.push([start, count]);
    },
  });
  const draw = () => {
    for (const attribute of attributes) driver.update(attribute, 0);
  };
  commit(128);
  let epoch = beginSceneRender({ scene, coordinator, camera });
  draw();
  coordinator.disarm(epoch);
  const initialBytes = owner.diagnostics.requestedUploadBytes;
  write(120);
  write(2);
  commit(128);
  epoch = beginSceneRender({ scene, coordinator, camera });
  const stale = mesh.instanceMatrix.onUploadCallback;
  for (const attribute of attributes) {
    const count = attribute.itemSize;
    assert.deepEqual(attribute.updateRanges, [{ start: 2 * count, count }, { start: 120 * count, count }]);
  }
  coordinator.disarm(epoch); // no driver upload
  const sparseBytes = 2 * (16 + 3 + 1) * 4;
  assert.equal(owner.diagnostics.requestedUploadBytes - initialBytes, sparseBytes);
  assert.equal(owner.diagnostics.uploadRangeCount, 3 + 6);
  assert.ok(attributes.every(attribute => !attribute.updateRanges.length));

  epoch = beginSceneRender({ scene, coordinator, camera });
  stale.call(mesh.instanceMatrix);
  assert.equal(owner.diagnostics.acknowledgements, 3, 'the withheld callback cannot consume the retry');
  draw();
  assert.deepEqual(transfers, [[32, 16], [1920, 16], [6, 3], [360, 3], [2, 1], [120, 1]]);
  assert.equal(owner.diagnostics.acknowledgements, 6);
  assert.equal(owner.diagnostics.requestedUploadBytes - initialBytes, sparseBytes * 2);
  assert.equal(owner.diagnostics.logicalBytesChanged, sparseBytes);
  coordinator.disarm(epoch);

  transfers.length = 0;
  for (let i = 6; i < 32; i++) write(i);
  commit(128);
  epoch = beginSceneRender({ scene, coordinator, camera });
  draw();
  assert.deepEqual(transfers, [[96, 416], [18, 78], [6, 26]]);
  coordinator.disarm(epoch);
  coordinator.dispose();
});

test('an upload consumes only its submitted edits and regrowth recovers the clipped tail', () => {
  const fixture = makeOwnerFixture(256);
  const { owner, attribute, coordinator } = fixture;
  let epoch = beginSceneRender(fixture);
  acknowledgeInitial(attribute);
  coordinator.disarm(epoch);

  markDynamicBufferItems(owner, 0, 4);
  markDynamicBufferItems(owner, 0, 98, 4);
  markDynamicBufferItems(owner, 0, 220);
  commitDynamicBufferOwner(owner, 256);
  commitDynamicBufferOwner(owner, 100);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(attribute.updateRanges, [{ start: 12, count: 3 }, { start: 294, count: 6 }]);
  // A new producer mark cannot change the in-flight records or be retired by their callback.
  markDynamicBufferItems(owner, 0, 45);
  assert.deepEqual(attribute.updateRanges, [{ start: 12, count: 3 }, { start: 294, count: 6 }]);
  acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);

  commitDynamicBufferOwner(owner, 100);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(attribute.updateRanges, [{ start: 135, count: 3 }]);
  acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);
  const version = attribute.version;
  commitDynamicBufferOwner(owner, 0);
  epoch = beginSceneRender(fixture);
  assert.equal(attribute.version, version);
  coordinator.disarm(epoch);

  commitDynamicBufferOwner(owner, 256);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(attribute.updateRanges, [{ start: 300, count: 6 }, { start: 660, count: 3 }]);
  acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(attribute.updateRanges, []);
  assert.equal(attribute.version, version + 1);
  assert.equal(owner.diagnostics.requestedUploadBytes, attribute.array.byteLength + 7 * 3 * 4);
  assert.equal(owner.invalid, false);
  coordinator.disarm(epoch);
});

test('a dormant draw keeps its upload until an ordinary scene pass can consume it', () => {
  const { scene, coordinator, mesh, attribute, camera, owner } = makeOwnerFixture();
  const renderer = {};
  const initial = coordinator.arm();
  scene.onBeforeRender(renderer, scene, camera, null);
  // A zero-count mesh leaves the initial upload unacknowledged.
  coordinator.disarm(initial);
  const beforeVersion = attribute.version;
  const beforeSkips = owner.diagnostics.drawEligibilitySkips;

  let epoch = coordinator.arm();
  scene.onBeforeRender(renderer, scene, camera, null);
  assert.equal(owner.diagnostics.drawEligibilitySkips, beforeSkips + 1);
  assert.equal(attribute.version, beforeVersion);
  coordinator.disarm(epoch);

  mesh.count = 1;
  epoch = coordinator.arm();
  scene.onBeforeRender(renderer, scene, camera, null);
  assert.equal(attribute.version, beforeVersion + 1);
  assert.deepEqual(attribute.updateRanges, [{ start: 0, count: attribute.array.length }]);
  acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);
});

test('sparse writes visit only dirty bindings and keep owner order across masked passes', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const normal = new THREE.PerspectiveCamera();
  const masked = new THREE.PerspectiveCamera();
  masked.layers.set(4);
  let cleanBindingVisits = 0;
  const published = [];
  let measure = false;

  const owners = Array.from({ length: 48 }, (_, index) => {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 4);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const attributes = Array.from({ length: 3 }, (_, slot) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(12), 3);
      mesh.geometry.setAttribute(`fixture${slot}`, attribute);
      return { attribute };
    });
    const owner = registerDynamicBufferOwner(scene, { id: `fixture${index}`, mesh, attributes });
    for (const [slot, binding] of owner.bindings.entries()) {
      if (slot === 1 && (index === 12 || index === 37)) {
        const ranges = binding.attribute.updateRanges;
        ranges.push = function (range) {
          if (measure) published.push({ index, start: range.start, count: range.count });
          return Array.prototype.push.call(this, range);
        };
      } else {
        let forceFull = binding.forceFull;
        Object.defineProperty(binding, 'forceFull', {
          get() {
            if (measure) cleanBindingVisits++;
            return forceFull;
          },
          set(value) { forceFull = value; },
        });
      }
    }
    return owner;
  });

  const initial = coordinator.arm();
  scene.onBeforeRender({}, scene, normal, null);
  for (const owner of owners) {
    for (const binding of owner.bindings) acknowledgeInitial(binding.attribute);
  }
  coordinator.disarm(initial);

  markDynamicBufferItems(owners[37], 1, 2);
  markDynamicBufferItems(owners[20], 0, 3);
  markDynamicBufferItems(owners[12], 1, 2);
  commitDynamicBufferOwner(owners[37], 4);
  commitDynamicBufferOwner(owners[12], 4);
  commitDynamicBufferOwner(owners[20], 2); // Remove the middle owner before ordered publication.
  const epoch = coordinator.arm();
  measure = true;
  scene.onBeforeRender({}, scene, masked, null);
  assert.deepEqual(published, []);
  scene.onBeforeRender({}, scene, normal, null);
  scene.onBeforeRender({}, scene, normal, null);
  assert.deepEqual(published, [
    { index: 12, start: 6, count: 3 },
    { index: 37, start: 6, count: 3 },
  ]);
  assert.equal(cleanBindingVisits, 0);
  for (const index of [12, 37]) acknowledgeUpdate(owners[index].bindings[1].attribute);
  coordinator.disarm(epoch);

  const owner = owners[12];
  const reentrantOrder = [];
  const [first, second] = owner.bindings;
  first.attribute.updateRanges.push = function (range) {
    reentrantOrder.push(first.index);
    return Array.prototype.push.call(this, range);
  };
  second.attribute.updateRanges.push = function (range) {
    reentrantOrder.push(second.index);
    markDynamicBufferItems(owner, first.index, 1);
    return Array.prototype.push.call(this, range);
  };
  markDynamicBufferItems(owner, second.index, 2);
  commitDynamicBufferOwner(owner, 4);
  const reentrantEpoch = coordinator.arm();
  scene.onBeforeRender({}, scene, normal, null);
  assert.deepEqual(reentrantOrder, [1, 0], 'a newly marked earlier binding moves the current slot and still uploads');
  assert.deepEqual(first.attribute.updateRanges.slice(), [{ start: 3, count: 3 }]);
  assert.equal(owner.workBindings.length, 0);
  acknowledgeUpdate(first.attribute);
  acknowledgeUpdate(second.attribute);
  coordinator.disarm(reentrantEpoch);
  coordinator.dispose();
});

test('a busy pass snapshots pending owners in registration order but checks visibility at publication', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const draws = Array.from({ length: 5 }, () => makeTripleOwner(scene, 4));
  const [first, removed, added, hidden, last] = draws;
  for (const draw of draws) draw.commit(4);
  const initial = beginSceneRender({ scene, coordinator, camera });
  for (const draw of draws) draw.attributes.forEach(acknowledgeInitial);
  coordinator.disarm(initial);

  function edit(draw) {
    markDynamicBufferItems(draw.owner, 0, 1);
    draw.commit(4);
  }
  for (const draw of [last, hidden, removed, first]) edit(draw);
  const ranges = first.attributes[0].updateRanges;
  ranges.push = function (range) {
    unregisterDynamicBufferOwner(removed.owner);
    edit(added);
    hidden.mesh.material.visible = false;
    return Array.prototype.push.call(this, range);
  };
  const published = () => Array.from(coordinator.publishedBindings, b => b.owner.index);
  const epoch = beginSceneRender({ scene, coordinator, camera });
  assert.deepEqual(published(), [first.owner.index, last.owner.index]);
  assert.equal(hidden.owner.diagnostics.drawEligibilitySkips, 1);
  for (const draw of [first, last]) acknowledgeUpdate(draw.attributes[0]);

  hidden.mesh.material.visible = true;
  scene.onBeforeRender({}, scene, camera, null);
  assert.deepEqual(published(), [added.owner.index, hidden.owner.index]);
  for (const draw of [added, hidden]) acknowledgeUpdate(draw.attributes[0]);
  coordinator.disarm(epoch);
  assert.equal(coordinator.getDiagnostics().retiredOwners, 0);
  coordinator.dispose();
});

test('one interleaved backing owns ranged publication, replacement, and context recovery', () => {
  const fixture = makeInterleavedOwnerFixture();
  assert.equal(fixture.owner.bindings.length, 1);
  assert.equal(fixture.owner.capacity, 4);
  assert.deepEqual(fixture.views.map((attribute) => attribute.data), Array(5).fill(fixture.backing));
  assert.deepEqual(fixture.views.map((attribute) => attribute.offset), [0, 3, 7, 11, 15]);

  let epoch = beginSceneRender(fixture);
  assert.deepEqual(fixture.backing.updateRanges, [{ start: 0, count: 4 * 18 }]);
  acknowledgeInitial(fixture.backing);
  fixture.coordinator.disarm(epoch);

  markDynamicBufferItems(fixture.owner, 0, 1, 2);
  fixture.backing.array[18] = 7;
  fixture.backing.array[53] = 9;
  commitDynamicBufferOwner(fixture.owner, 3);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(fixture.backing.updateRanges, [{ start: 18, count: 2 * 18 }]);
  acknowledgeUpdate(fixture.backing);
  fixture.coordinator.disarm(epoch);
  assert.equal(fixture.owner.diagnostics.requestedUploadBytes, (4 + 2) * 18 * 4);
  assert.equal(fixture.owner.diagnostics.uploadRangeCount, 2);

  const originalBacking = fixture.backing;
  const oldCallback = originalBacking.onUploadCallback;
  markDynamicBufferItems(fixture.owner, 0, 1);
  commitDynamicBufferOwner(fixture.owner, 3);
  const replacement = new THREE.InstancedInterleavedBuffer(new Float32Array(4 * 18), 18);
  replaceDynamicBufferAttribute(fixture.owner, 0, replacement, 'test-replacement');
  fixture.backing = replacement;
  for (const attribute of fixture.views) attribute.data = replacement;
  assert.equal(Object.hasOwn(originalBacking, 'onUploadCallback'), false,
    'replacement retires the old GPU-buffer callback');
  epoch = beginSceneRender(fixture);
  oldCallback.call(originalBacking);
  assert.deepEqual(fixture.coordinator.diagnostics.trackedViews, new Set([replacement.array]));
  assert.deepEqual(replacement.updateRanges, [{ start: 0, count: replacement.array.length }]);
  acknowledgeInitial(replacement);
  fixture.coordinator.disarm(epoch);

  const versionBeforeRestore = replacement.version;
  fixture.coordinator.handleContextLost();
  fixture.coordinator.handleContextRestored();
  assert.doesNotThrow(() => replacement.onUploadCallback(),
    'the restored driver may acknowledge the one interleaved backing directly');
  assert.equal(replacement.version, versionBeforeRestore);
  epoch = beginSceneRender(fixture);
  assert.deepEqual(replacement.updateRanges, []);
  fixture.coordinator.disarm(epoch);

  assert.equal(unregisterDynamicBufferOwner(fixture.owner), true);
  assert.equal(Object.hasOwn(replacement, 'onUploadCallback'), false);
  fixture.geometry.dispose();
  fixture.material.dispose();
});

test('probe-only full-span control changes requested bytes without changing logical writes', () => {
  const ranged = makeOwnerFixture(8);
  let epoch = beginSceneRender(ranged);
  acknowledgeInitial(ranged.attribute);
  ranged.coordinator.disarm(epoch);

  markDynamicBufferItems(ranged.owner, 0, 2);
  commitDynamicBufferOwner(ranged.owner, 8);
  epoch = beginSceneRender(ranged);
  assert.deepEqual(ranged.attribute.updateRanges, [{ start: 6, count: 3 }]);
  acknowledgeUpdate(ranged.attribute);
  ranged.coordinator.disarm(epoch);

  const diagnostics = ranged.coordinator.getDiagnostics();
  assert.equal(typeof diagnostics.setProbeForceFullUploads, 'function');
  assert.equal(diagnostics.probeForceFullUploads, false);
  assert.equal(diagnostics.setProbeForceFullUploads(true), true);

  markDynamicBufferItems(ranged.owner, 0, 2);
  commitDynamicBufferOwner(ranged.owner, 8);
  epoch = beginSceneRender(ranged);
  assert.deepEqual(ranged.attribute.updateRanges, [{ start: 0, count: 24 }]);
  acknowledgeUpdate(ranged.attribute);
  ranged.coordinator.disarm(epoch);

  assert.equal(ranged.owner.diagnostics.logicalBytesChanged, 24,
    'both windows report the same three changed float components');
  assert.equal(ranged.owner.diagnostics.requestedUploadBytes, 204,
    'initial residency (96 bytes), one ranged write (12), and one probe full-span write (96) are explicit');
  assert.equal(ranged.owner.diagnostics.probeFullUploads, 1);
  assert.equal(diagnostics.setProbeForceFullUploads(false), false);
  assert.equal(diagnostics.probeForceFullUploads, false);
});

test('probe-only full-span control cannot change during an armed renderer epoch', () => {
  const fixture = makeOwnerFixture();
  const diagnostics = fixture.coordinator.getDiagnostics();
  const epoch = fixture.coordinator.arm();
  assert.throws(
    () => diagnostics.setProbeForceFullUploads(true),
    /renderer epoch is active/,
  );
  fixture.coordinator.disarm(epoch);
  assert.equal(diagnostics.probeForceFullUploads, false);
});

test('context loss supersedes an unacknowledged generation and restore forces a full replacement', () => {
  const fixture = makeOwnerFixture();
  let epoch = beginSceneRender(fixture);
  assert.equal(fixture.attribute.updateRanges.length, 1);
  fixture.coordinator.handleContextLost();
  assert.equal(fixture.attribute.updateRanges.length, 0);
  fixture.coordinator.disarm(epoch);

  fixture.coordinator.handleContextRestored();
  epoch = beginSceneRender(fixture);
  assert.deepEqual(fixture.attribute.updateRanges, [{ start: 0, count: 12 }]);
  acknowledgeInitial(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  assert.equal(fixture.owner.diagnostics.supersededGenerations, 1);
  assert.equal(fixture.coordinator.getDiagnostics().contextLosses, 1);
  assert.equal(fixture.coordinator.getDiagnostics().contextRestores, 1);
});

test('context restoration accepts Three driver re-upload without weakening unsolicited callback detection', () => {
  const fixture = makeOwnerFixture();
  let epoch = beginSceneRender(fixture);
  acknowledgeInitial(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  const versionBeforeRestore = fixture.attribute.version;
  fixture.coordinator.handleContextLost();
  fixture.coordinator.handleContextRestored();

  // Three recreates WebGLAttributes after a restored context and invokes the
  // attribute callback for its full bufferData upload without incrementing the
  // CPU-side BufferAttribute version or entering our renderer epoch.
  assert.doesNotThrow(() => fixture.attribute.onUploadCallback());
  assert.equal(fixture.attribute.version, versionBeforeRestore);

  epoch = beginSceneRender(fixture);
  assert.equal(fixture.attribute.updateRanges.length, 0,
    'the acknowledged restored-context buffer must not be uploaded a second time');
  fixture.coordinator.disarm(epoch);

  assert.equal(fixture.coordinator.getDiagnostics().contextRestoreAcknowledgements, 1);
  assert.doesNotThrow(
    () => fixture.attribute.onUploadCallback(),
    'a later unsolicited callback must not throw out of Three\'s upload path',
  );
  assert.equal(fixture.owner.invalid, true);
  assert.match(fixture.owner.diagnostics.lastError, /received an unsolicited upload callback/);
});

test('Three first bufferData does not retire the owner or abort later frames', () => {
  const fixture = makeOwnerFixture();
  assert.doesNotThrow(() => fixture.attribute.onUploadCallback());
  assert.equal(fixture.owner.invalid, false);
  assert.equal(fixture.owner.diagnostics.initialDriverAcknowledgements, 1);

  const epoch = beginSceneRender(fixture);
  assert.equal(fixture.attribute.updateRanges.length, 1);
  acknowledgeInitial(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  const next = beginSceneRender(fixture);
  fixture.coordinator.disarm(next);
  assert.equal(fixture.coordinator.getDiagnostics().epochs, 2);
  assert.equal(fixture.coordinator.getDiagnostics().invalid, false);
});

test('an invalid owner can still release its callback and coordinator ownership', () => {
  const fixture = makeOwnerFixture();
  assert.doesNotThrow(() => fixture.attribute.onUploadCallback());
  assert.equal(fixture.owner.invalid, false, 'Three\'s first bufferData is expected, not a trap');
  assert.doesNotThrow(() => fixture.attribute.onUploadCallback());
  assert.equal(fixture.owner.invalid, true);
  assert.match(fixture.owner.diagnostics.lastError, /received an unsolicited upload callback/);

  assert.equal(unregisterDynamicBufferOwner(fixture.owner), true);
  assert.equal(Object.hasOwn(fixture.attribute, 'onUploadCallback'), false);
  assert.equal(fixture.coordinator.getDiagnostics().registeredOwners, 0);
  assert.equal(fixture.coordinator.getDiagnostics().owners.length, 0);
  assert.equal(unregisterDynamicBufferOwner(fixture.owner), false);
});

test('one owner trap cannot latch the coordinator dead for later frames', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();

  function addOwner(id) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(12), 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aFixture', attribute);
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.InstancedMesh(geometry, material, 4);
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
    const owner = registerDynamicBufferOwner(scene, {
      id,
      mesh,
      attributes: [{ name: 'fixture', attribute }],
    });
    return { geometry, attribute, material, mesh, owner };
  }

  const trapped = addOwner('trapped');
  const healthy = addOwner('healthy');

  assert.doesNotThrow(() => trapped.attribute.onUploadCallback());
  assert.doesNotThrow(() => trapped.attribute.onUploadCallback());
  assert.equal(trapped.owner.invalid, true);
  assert.equal(coordinator.getDiagnostics().retiredOwners, 1);
  assert.doesNotThrow(
    () => assertDynamicBufferOwnerWritable(trapped.owner),
    'a retired owner must not keep throwing on the prepare path',
  );

  const epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  assert.equal(trapped.attribute.updateRanges.length, 0, 'retired owner is skipped');
  assert.deepEqual(healthy.attribute.updateRanges, [{ start: 0, count: 12 }]);
  acknowledgeInitial(healthy.attribute);
  coordinator.disarm(epoch);

  const next = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  coordinator.disarm(next);
  assert.equal(coordinator.getDiagnostics().epochs, 2);
});

test('a nested scene render during publication does not freeze later frames', () => {
  const fixture = makeOwnerFixture();
  let nested = 0;
  fixture.scene.onBeforeRender = function reenter(renderer, scene, camera, target) {
    nested += 1;
    if (nested === 1) scene.onBeforeRender(renderer, scene, camera, target);
  };
  const epoch = beginSceneRender(fixture);
  assert.equal(nested, 1);
  acknowledgeInitial(fixture.attribute);
  fixture.coordinator.disarm(epoch);

  const next = beginSceneRender(fixture);
  fixture.coordinator.disarm(next);
  assert.equal(fixture.coordinator.getDiagnostics().invalid, false);
});

test('live sprite and multi-stream owners publish only their packed prefixes after initial residency', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const texture = new THREE.Texture();
  const sprites = createInstancedSpriteBuckets(scene, 8, texture, texture, texture, texture);
  const triple = makeTripleOwner(scene, 8);

  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const bucket of [sprites.glow, sprites.ring, sprites.smoke, sprites.combustion]) {
    acknowledgeInitial(bucket.stream);
  }
  for (const attribute of triple.attributes) acknowledgeInitial(attribute);
  coordinator.disarm(epoch);

  resetInstancedSpriteBuckets(sprites);
  writeInstancedSpriteFields(sprites, 'combustion', 1, 2, 3, 4, 8, 2, 0.2, 1, 0.5, 0.25, 0.8);
  writeInstancedSpriteFields(sprites, 'combustion', 5, 6, 7, 3, 6, 2, 0.4, 0.2, 0.6, 1, 0.5);
  commitInstancedSpriteBuckets(sprites);
  triple.write(0);
  triple.write(1);
  triple.commit(2);

  assert.equal(sprites.combustion.stream.updateRanges.length, 0);
  assert.equal(triple.mesh.instanceMatrix.updateRanges.length, 0);
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);

  assert.deepEqual(sprites.combustion.stream.updateRanges, [{ start: 0, count: 26 }]);
  assert.equal(sprites.combustion.position.data, sprites.combustion.axis.data);
  assert.deepEqual(triple.attributes.map(attribute => attribute.updateRanges),
    [[{ start: 0, count: 32 }], [{ start: 0, count: 6 }], [{ start: 0, count: 2 }]]);
  assert.equal(sprites.glow.stream.updateRanges.length, 0);

  for (const attribute of [sprites.combustion.stream, ...triple.attributes]) acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);
});

test('dense one-times and five-times fanout stays at seven ranges and charges packed bytes', () => {
  const capacity = 96;
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const texture = new THREE.Texture();
  const sprites = createInstancedSpriteBuckets(scene, capacity, texture, texture, texture, texture);
  const triple = makeTripleOwner(scene, capacity);
  const buckets = [sprites.glow, sprites.ring, sprites.smoke, sprites.combustion];
  const allAttributes = [
    ...buckets.map(bucket => bucket.stream),
    ...triple.attributes,
  ];

  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of allAttributes) acknowledgeInitial(attribute);
  coordinator.disarm(epoch);

  const listWork = { indexOf: 0, splice: 0 };
  for (const owner of coordinator.owners) {
    for (const method of Object.keys(listWork)) {
      owner.workBindings[method] = function (...args) {
        listWork[method]++;
        return Array.prototype[method].apply(this, args);
      };
    }
  }
  const requestedBytes = () => coordinator.getDiagnostics().owners.reduce(
    (sum, owner) => sum + owner.requestedUploadBytes,
    0,
  );

  for (const population of [18, 90]) {
    listWork.indexOf = 0;
    listWork.splice = 0;
    const allocationsBefore = coordinator.getDiagnostics().updateRangeAllocations;
    const publicationsBefore = coordinator.getDiagnostics().updateRangePublications;
    const requestedBefore = requestedBytes();
    resetInstancedSpriteBuckets(sprites);
    for (const kind of [false, true, 'smoke', 'combustion']) {
      assert.equal(writeInstancedSpriteFields(
        sprites, kind, population, 2, 3, 4, 5, 1, 0, 1, 0.5, 0.25, 0.8,
      ), true);
    }
    commitInstancedSpriteBuckets(sprites);

    // The live VFX path commits after each spawn. Publication must remain one packed range per
    // attribute regardless of this logical-commit fanout.
    for (let index = 0; index < population; index++) {
      triple.write(index);
      triple.commit(index + 1);
    }
    assert.equal(allAttributes.reduce((sum, attribute) => sum + attribute.updateRanges.length, 0), 0,
      'logical commits must not allocate public Three.js ranges before renderer publication');

    epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    assert.equal(
      coordinator.getDiagnostics().updateRangeAllocations - allocationsBefore,
      0,
      'renderer publication reuses registration-time range records without allocating',
    );
    assert.equal(
      coordinator.getDiagnostics().updateRangePublications - publicationsBefore,
      7,
      'each sprite bucket publishes one interleaved range alongside the three separate streams',
    );
    assert.equal(allAttributes.reduce((sum, attribute) => sum + attribute.updateRanges.length, 0), 7);
    assert.deepEqual(listWork, { indexOf: 0, splice: 2 },
      'ordered writes append and each final published binding pops without a search');

    const expectedBytes = (4 * (3 + 2 + 1 + 3 + 1 + 2 + 1) + population * (16 + 3 + 1))
      * Float32Array.BYTES_PER_ELEMENT;
    assert.equal(requestedBytes() - requestedBefore, expectedBytes,
      'requested upload bytes must follow the packed active prefix, not allocated capacity');
    assert.ok(expectedBytes < capacity * (4 * 13 + 20) * Float32Array.BYTES_PER_ELEMENT,
      'the fixture must distinguish dirty bytes from a complete-capacity upload');
    assert.equal(triple.mesh.count, population, 'active draw count stays independent of capacity');

    for (const attribute of allAttributes) acknowledgeUpdate(attribute);
    coordinator.disarm(epoch);
  }
});

test('common-rock matrices publish only the changed compacted slot after residency', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial();
  const pool = createAsteroidInstancePool(scene);
  const roots = [];

  for (let index = 0; index < 10; index++) {
    const root = new THREE.Group();
    root.position.set(index * 4, 0, -index * 3);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    roots.push(root);
    assert.equal(registerAsteroidBaseLeaf(pool, { id: index + 1, type: 'asteroid' }, root), true);
  }

  syncAsteroidInstancePool(pool);
  const bucket = pool.variants[0];
  const attribute = bucket.mesh.instanceMatrix;
  const rimColor = bucket.mesh.instanceColor;
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const instanceAttribute of [attribute, rimColor]) {
    assert.deepEqual(instanceAttribute.updateRanges, [{ start: 0, count: instanceAttribute.array.length }],
      'the first draw uploads both complete instance buffers');
    acknowledgeInitial(instanceAttribute);
  }
  coordinator.disarm(epoch);

  const requestedBefore = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  roots[9].position.x += 1.25;
  const moved = syncAsteroidInstancePool(pool);
  assert.equal(moved.matrixUploads, 1);
  assert.equal(attribute.updateRanges.length, 0,
    'matrix writes stay private until the renderer publication point');

  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  assert.deepEqual(attribute.updateRanges, [{ start: 9 * 16, count: 16 }]);
  assert.deepEqual(rimColor.updateRanges, [], 'moving a rock does not change its Plow rim color');
  const requestedAfter = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  assert.equal(requestedAfter - requestedBefore, 16 * Float32Array.BYTES_PER_ELEMENT);
  assert.equal((requestedAfter - requestedBefore) / attribute.array.byteLength, 1 / 64,
    'one transform in the default 64-slot bucket requests 98.4375% fewer bytes');
  acknowledgeUpdate(attribute);
  coordinator.disarm(epoch);

  disposeAsteroidInstancePool(pool);
  geometry.dispose();
  material.dispose();
});

test('ordinary-flight plume layers publish one packed socket prefix per layer', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const plume = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, {
    distortionEnabled: false,
    maxSockets: 20,
    scene,
  });
  scene.add(plume.group);
  const sockets = [
    { x: -1, y: 0, z: -0.5, ax: -1, ay: 0, az: 0 },
    { x: -1, y: 0, z: 0.5, ax: -1, ay: 0, az: 0 },
  ];
  const attributesFor = (batch) => [
    [batch.attrs.instOffset, 3, 0],
    [batch.attrs.instAxis, 4, 3],
    [batch.attrs.instParams, 4, 7],
    [batch.attrs.instDynamics, 4, 11],
    [batch.attrs.instColor, 3, 15],
    [batch.attrs.instSpin, 2, 18],
    [batch.attrs.instWarmth, 1, 20],
  ];
  const assertPackedParity = (batch) => {
    const sourceSlots = plume.pool.slots
      .slice(0, plume.pool.activeCount)
      .filter((slot) => slot.layerIndex === batch.layerIndex);
    assert.equal(sourceSlots.length, batch.writeCount);
    for (let index = 0; index < batch.writeCount; index++) {
      const slot = sourceSlots[index];
      const packedStart = index * 21;
      const offsetStart = index * 3;
      const fourStart = index * 4;
      const packed = Array.from(batch.backing.array.slice(packedStart, packedStart + 21));
      const expectedFromSource = Array.from(Float32Array.from([
        ...slot.offset,
        ...slot.axis,
        slot.length,
        slot.width,
        slot.throttle,
        slot.phase,
        slot.boostBlend ?? 0,
        slot.flowSpeed ?? 1,
        slot.turbulence ?? 0.5,
        slot.coreSheath ?? 0.8,
        slot.dissipation ?? 1,
        ...slot.color,
        slot.spinAmp ?? 0,
        slot.spinPhase ?? 0,
        slot.warmth ?? 0,
      ]));
      assert.deepEqual(packed, expectedFromSource,
        `${batch.role} packs the exact 21 authored instance scalars (the hot-drive warmth last) from the live slot`);
      assert.deepEqual(packed, [
          ...batch.offset.slice(offsetStart, offsetStart + 3),
          ...batch.axisScale.slice(fourStart, fourStart + 4),
          ...batch.params.slice(fourStart, fourStart + 4),
          ...batch.dynamics.slice(fourStart, fourStart + 4),
          ...batch.color.slice(offsetStart, offsetStart + 3),
          ...batch.spin.slice(index * 2, index * 2 + 2),
          ...batch.warmth.slice(index, index + 1),
        ], `${batch.role} keeps its existing CPU readback contract`);
    }
  };

  plume.update(1 / 60, 0.72, sockets, { a11y: {} });
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  const activeBatches = plume.layerBatches.filter((batch) => batch.writeCount > 0 && batch.mesh.visible);
  assert.ok(activeBatches.length >= 2, 'accepted Kestrel feedback keeps multiple authored layers');
  for (const batch of activeBatches) {
    assert.equal(batch.dynamicBufferOwner.bindings.length, 1,
      'one backing store replaces five per-layer publication owners');
    assert.equal(batch.dynamicBufferOwner.bindings[0].attribute, batch.backing);
    assert.equal(batch.backing.stride, 21);
    assert.equal(batch.backing.isInstancedInterleavedBuffer, true);
    for (const [attribute, itemSize, offset] of attributesFor(batch)) {
      assert.equal(attribute.isInterleavedBufferAttribute, true);
      assert.equal(attribute.data, batch.backing);
      assert.equal(attribute.itemSize, itemSize);
      assert.equal(attribute.offset, offset);
    }
    assert.deepEqual(batch.backing.updateRanges, [{ start: 0, count: batch.backing.array.length }]);
    assertPackedParity(batch);
    acknowledgeInitial(batch.backing);
  }
  coordinator.disarm(epoch);

  const publicationsBefore = coordinator.getDiagnostics().updateRangePublications;
  const requestedBefore = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  plume.update(1 / 60, 0.72, sockets, { a11y: {} });
  assert.equal(activeBatches.reduce((sum, batch) => sum + batch.backing.updateRanges.length, 0), 0,
  'plume writes stay private until the renderer publication point');

  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  let expectedBytes = 0;
  let fullBytes = 0;
  for (const batch of activeBatches) {
    assert.deepEqual(batch.backing.updateRanges, [{
      start: 0,
      count: batch.writeCount * 21,
    }]);
    expectedBytes += batch.writeCount * 21 * Float32Array.BYTES_PER_ELEMENT;
    fullBytes += batch.backing.array.byteLength;
    assertPackedParity(batch);
    acknowledgeUpdate(batch.backing);
  }
  const requestedAfter = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  assert.equal(requestedAfter - requestedBefore, expectedBytes);
  assert.equal(expectedBytes / fullBytes, sockets.length / 20,
    'two ordinary-flight sockets request 90% fewer bytes than the allocated family buffers');
  assert.equal(
    coordinator.getDiagnostics().updateRangePublications - publicationsBefore,
    activeBatches.length,
    'each active authored layer publishes one range instead of five',
  );
  coordinator.disarm(epoch);

  const priorBackings = activeBatches.map((batch) => batch.backing);
  assert.equal(plume.setQualityTier('low'), 'low');
  for (let index = 0; index < activeBatches.length; index++) {
    const batch = activeBatches[index];
    assert.notEqual(batch.backing, priorBackings[index]);
    assert.equal(Object.hasOwn(priorBackings[index], 'onUploadCallback'), false,
      'quality replacement retires the old backing callback');
    assert.equal(batch.mesh.geometry, batch.tierBuffers.low.geo);
    assert.equal(batch.dynamicBufferOwner.bindings.length, 1);
    assert.equal(batch.dynamicBufferOwner.bindings[0].attribute, batch.backing);
    for (const [attribute, itemSize, offset] of attributesFor(batch)) {
      assert.equal(attribute.data, batch.backing);
      assert.equal(attribute.itemSize, itemSize);
      assert.equal(attribute.offset, offset);
    }
  }
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const batch of activeBatches) {
    assert.deepEqual(batch.backing.updateRanges, [{ start: 0, count: batch.backing.array.length }],
      'the replacement tier receives one complete backing-store upload');
    acknowledgeInitial(batch.backing);
  }
  coordinator.disarm(epoch);

  const currentBackings = activeBatches.map((batch) => batch.backing);
  plume.dispose();
  for (const backing of currentBackings) {
    assert.equal(Object.hasOwn(backing, 'onUploadCallback'), false,
      'plume teardown releases the backing callback exactly once');
  }
});

test('signed RCS layers publish only the live impulse prefix', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const rcs = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE, {
    maxImpulses: 12,
    scene,
  });
  scene.add(rcs.group);
  const layout = [
    ['instanceOffset', 0, 3], ['instanceAxisScale', 3, 4], ['instanceParams', 7, 4],
    ['instanceDynamics', 11, 4], ['instanceColor', 15, 3], ['instanceWarmth', 18, 1],
  ];

  assert.equal(rcs.fire([0, 0, 0], [0, 0, 1], 1), 0);
  rcs.update(1 / 60, {});
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  const activeBatches = rcs.layerBatches.filter((batch) => batch.writeCount > 0 && batch.mesh.visible);
  assert.ok(activeBatches.length >= 2, 'one signed pulse retains layered RCS feedback');
  for (const batch of activeBatches) {
    assert.equal(batch.dynamicBufferOwner.bindings.length, 1);
    assert.equal(batch.dynamicBufferOwner.bindings[0].attribute, batch.backing);
    assert.equal(batch.backing.stride, 19);
    for (const [name, offset, size] of layout) {
      const attr = batch.mesh.geometry.getAttribute(name);
      assert.equal(attr.data, batch.backing, name);
      assert.equal(attr.offset, offset, name);
      assert.equal(attr.itemSize, size, name);
    }
    const slot = rcs.pool.slots.find((s) => s.alive && s.layerIndex === batch.layerIndex);
    assert.deepEqual(batch.backing.array.slice(0, 19), new Float32Array([
      ...slot.offset, ...slot.axis, slot.length, slot.width, slot.envelope, slot.phase, slot.pulse,
      rcs.recipe.identity.flowCharacter.baseFlow, 0.5, 0.9, 1, ...slot.color, slot.warmth,
    ]));
    assert.deepEqual(batch.backing.updateRanges, [{ start: 0, count: batch.backing.array.length }]);
    acknowledgeUpdate(batch.backing);
  }
  coordinator.disarm(epoch);

  const requestedBefore = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  rcs.update(1 / 60, {});
  assert.ok(activeBatches.every((batch) => batch.backing.updateRanges.length === 0),
    'RCS writes stay private until the renderer publication point');

  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  let expectedBytes = 0;
  let fullBytes = 0;
  for (const batch of activeBatches) {
    const { backing, writeCount } = batch;
    const count = writeCount * backing.stride;
    assert.deepEqual(backing.updateRanges, [{ start: 0, count }]);
    expectedBytes += count * Float32Array.BYTES_PER_ELEMENT;
    fullBytes += backing.array.byteLength;
    acknowledgeUpdate(backing);
  }
  const requestedAfter = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  assert.equal(requestedAfter - requestedBefore, expectedBytes);
  assert.equal(expectedBytes / fullBytes, 1 / 12,
    'one signed pulse requests 91.67% fewer bytes than the allocated RCS buffers');
  coordinator.disarm(epoch);
  rcs.dispose();
});

test('the shard deck publishes only newly written slots and retains launch data through quality changes', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const pool = createGpuParticlePool(scene);
  const shard = pool.families.shard;
  const { owner, buffer, mesh } = shard;
  const fixture = Object.assign(Object.create(vfx), {
    _scene: scene, _leanEffects: pool, _admissionSerial: 0, _spawnLocalXZ: {},
    _toLocalXZ: (x, z, out) => Object.assign(out, { x, z }),
    state: { settings: { video: { particleQuality: 'medium' } } },
  });
  const color = new THREE.Color(0xffaa77);
  const spawn = life => fixture._spawnParticle(1, 2, 3, 4, life, 1, 0.2, color, color, 0.3, 0.2, 0);
  function publish() {
    pool.advance(1 / 60);
    pool.commit();
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    return epoch;
  }
  try {
    assert.equal(spawn(0.04), 0);
    assert.equal(spawn(2), 1);
    let epoch = publish();
    acknowledgeInitial(buffer);
    coordinator.disarm(epoch);
    const bytes = owner.diagnostics.requestedUploadBytes;
    fixture.state.settings.video.particleQuality = 'low';
    fixture._syncParticleQuality();
    epoch = publish();
    assert.equal(shard.buffer, buffer);
    assert.equal(mesh.count, 2);
    assert.equal(owner.diagnostics.requestedUploadBytes, bytes);
    assert.equal(buffer.updateRanges.length, 0);
    coordinator.disarm(epoch);
    epoch = publish();
    coordinator.disarm(epoch);
    assert.equal(pool.liveCount('shard'), 1);
    assert.equal(spawn(2), 0, 'the retired slot is recycled in place');
    epoch = publish();
    assert.deepEqual(buffer.updateRanges, [{ start: 0, count: buffer.stride }]);
    acknowledgeUpdate(buffer);
    coordinator.disarm(epoch);
    assert.equal(owner.diagnostics.requestedUploadBytes - bytes, buffer.stride * 4);
  } finally {
    pool.dispose();
    disposeDynamicBufferCoordinator(coordinator);
  }
});

test('live GPU streaks update the clock without resubmitting old records, also after a clear', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const pool = createGpuParticlePool(scene, { streakCapacity: 500, shardCapacity: 1 });
  const family = pool.families.streak;
  const draw = () => {
    pool.commit();
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const spans = family.buffer.updateRanges.map(r => [r.start, r.count]);
    if (spans.length) acknowledgeUpdate(family.buffer);
    coordinator.disarm(epoch);
    return spans;
  };
  const spawn = x => pool.spawnStreak(x, 0, 4, 1, 0, 2, 1, 4, 0, 1, 1, 0.5, 0.8, 0);
  try {
    spawn(0);
    assert.equal(draw()[0][1], family.capacity * GPU_PARTICLE_RECORD_STRIDE);
    for (let i = 1; i <= 10; i++) spawn(i);
    assert.deepEqual(draw(), [[GPU_PARTICLE_RECORD_STRIDE, 10 * GPU_PARTICLE_RECORD_STRIDE]]);
    const before = family.material.uniforms.uGpTime.value;
    pool.advance(0.05);
    assert.deepEqual(draw(), []);
    assert.ok(family.material.uniforms.uGpTime.value > before);
    pool.clear(['streak']);
    assert.equal(family.mesh.count, 0);
    for (let i = 0; i < 10; i++) spawn(i);
    assert.deepEqual(draw(), [[0, 10 * GPU_PARTICLE_RECORD_STRIDE]]);
    pool.advance(3);
    assert.deepEqual(draw(), []);
    assert.equal(family.mesh.count, 0);
  } finally {
    pool.dispose();
    disposeDynamicBufferCoordinator(coordinator);
  }
});

test('nearby asteroid seam markers publish the live matrix prefix and only changed colours', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 } };
  const asteroid = {
    id: 2,
    type: 'asteroid',
    alive: true,
    pos: { x: 40, z: -25 },
    rot: 0.2,
    radius: 12,
    data: {
      seams: [
        { localOffset: { x: 2, z: -1 } },
        { localOffset: { x: -3, z: 4 } },
      ],
    },
  };
  const other = {
    id: 3,
    type: 'asteroid',
    alive: true,
    pos: { x: -35, z: 20 },
    rot: 0.5,
    radius: 9,
    data: {
      seams: [
        { localOffset: { x: 1, z: 2 } },
        { localOffset: { x: -2, z: 1 } },
      ],
    },
  };
  const fixture = Object.create(vfx);
  fixture._scene = scene;
  fixture.state = {
    playerId: player.id,
    simTime: 1,
    entityList: [asteroid],
    // _seamMarkerCandidates reads the retained asteroid index lane when it is ready
    // (indexedTypeScan -> entityIndex.asteroids), falling back to entityList otherwise.
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      asteroids: [asteroid],
    },
  };
  fixture.helpers = { player: () => player };
  fixture._spawnLocalXZ = { x: 0, z: 0 };
  fixture._toLocalXZ = (x, z, out) => { out.x = x; out.z = z; return out; };
  fixture._ctmp = new THREE.Color();
  fixture._t = 1;
  fixture._initSeamMarkers();
  fixture._updateSeamMarkers(1 / 15);

  const pool = fixture._seamMarkers;
  const attributes = [pool.mesh.instanceMatrix, pool.mesh.instanceColor];
  assert.ok(pool.dynamicBufferOwner, 'the production seam-marker pool must register for ranged publication');
  assert.equal(pool.mesh.count, 2);

  const publish = () => {
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    return epoch;
  };
  const ackPublished = () => {
    for (const attribute of attributes) {
      if (attribute.updateRanges.length) acknowledgeUpdate(attribute);
    }
  };
  const assertPrivate = () => {
    assert.equal(attributes.reduce((sum, attribute) => sum + attribute.updateRanges.length, 0), 0,
      'seam-marker writes must stay private until renderer publication');
  };
  const setRocks = (rocks) => {
    fixture.state.entityIndex.asteroids = rocks;
    fixture.state.entityList = rocks;
  };
  const rgbOf = (color, multiplier = 1) => {
    const copy = color.clone();
    if (multiplier !== 1) copy.multiplyScalar(multiplier);
    return [Math.fround(copy.r), Math.fround(copy.g), Math.fround(copy.b)];
  };
  const dimRGB = () => rgbOf(fixture._seamDim);
  const hotRGB = () => rgbOf(fixture._seamHot, 0.82 * 1.15);
  const lockRGB = () => rgbOf(fixture._seamLock, 0.82 * 1.15);
  const slotRGB = (slot) => Array.from(pool.mesh.instanceColor.array.slice(slot * 3, slot * 3 + 3));
  const liveRGB = (count) => Array.from(pool.mesh.instanceColor.array.slice(0, count * 3));
  const publishPhase = (matrixRanges, colorRanges, expectedRGB) => {
    const epoch = publish();
    assert.deepEqual(pool.mesh.instanceMatrix.updateRanges, matrixRanges,
      'matrix ranges submitted at scene publication');
    assert.deepEqual(pool.mesh.instanceColor.updateRanges, colorRanges,
      'colour ranges submitted at scene publication');
    if (expectedRGB) {
      assert.deepEqual(liveRGB(expectedRGB.length / 3), expectedRGB,
        'submitted instanceColor floats at scene publication');
    }
    ackPublished();
    coordinator.disarm(epoch);
  };
  const skipPublication = () => {
    pool.mesh.material.visible = false;
    const versions = attributes.map((attribute) => attribute.version);
    const epoch = publish();
    assert.deepEqual(attributes.map((attribute) => attribute.updateRanges.length), [0, 0],
      'a skipped publication submits no ranges');
    assert.deepEqual(attributes.map((attribute) => attribute.version), versions,
      'a skipped publication does not advance buffer versions');
    coordinator.disarm(epoch);
    pool.mesh.material.visible = true;
  };

  let epoch = publish();
  for (const attribute of attributes) {
    assert.deepEqual(attribute.updateRanges, [{ start: 0, count: attribute.array.length }]);
    acknowledgeInitial(attribute);
  }
  coordinator.disarm(epoch);

  // Steady dim markers: the pulse still advances the matrix scale every frame, but the dim
  // colour is constant, so the live matrix prefix uploads with no colour range at all.
  const requestedBefore = pool.dynamicBufferOwner.diagnostics.requestedUploadBytes;
  fixture._t += 1 / 15;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [], [...dimRGB(), ...dimRGB()]);
  const requestedBytes = pool.dynamicBufferOwner.diagnostics.requestedUploadBytes - requestedBefore;
  const fullBytes = attributes.reduce((sum, attribute) => sum + attribute.array.byteLength, 0);
  assert.equal(requestedBytes, 2 * 16 * Float32Array.BYTES_PER_ELEMENT,
    'a steady dim frame requests zero new colour bytes');
  assert.equal(requestedBytes / fullBytes, 32 / (96 * 19),
    'two steady nearby seams request only their live matrix prefix from the allocated marker buffers');

  // Real scan: hot colour at the mean pulse brightness.
  asteroid.data.scanHighlightUntil = fixture.state.simTime + 30;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...hotRGB(), ...hotRGB()]);

  // Scan and lock continue pulsing through scale only.
  const scannedScale = pool.mesh.instanceMatrix.array[0];
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.notEqual(pool.mesh.instanceMatrix.array[0], scannedScale);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [], [...hotRGB(), ...hotRGB()]);

  // Mining lock wins over scan.
  fixture._miningSeamPulseId = asteroid.id;
  fixture._miningSeamPulseUntil = fixture.state.simTime + 10;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...lockRGB(), ...lockRGB()]);

  const lockedScale = pool.mesh.instanceMatrix.array[0];
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.notEqual(pool.mesh.instanceMatrix.array[0], lockedScale);
  publishPhase([{ start: 0, count: 2 * 16 }], [], [...lockRGB(), ...lockRGB()]);

  // Lock expiry returns to the scanned colour.
  fixture.state.simTime += 15;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...hotRGB(), ...hotRGB()]);

  // Scan expiry: back to the exact constant dim colour, then steady dim uploads no colour again.
  fixture.state.simTime += 20;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...dimRGB(), ...dimRGB()]);
  fixture._t += 1 / 15;
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [], [...dimRGB(), ...dimRGB()]);

  // A second rock joins (scanned first rock, dim second): new slots reuse the zeroed tail.
  asteroid.data.scanHighlightUntil = fixture.state.simTime + 30;
  setRocks([asteroid, other]);
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 4);
  assertPrivate();
  publishPhase([{ start: 0, count: 4 * 16 }], [{ start: 0, count: 4 * 3 }],
    [...hotRGB(), ...hotRGB(), ...dimRGB(), ...dimRGB()]);

  // Reordered rocks: slots are reused by the other rock, so each slot's colour is re-derived
  // by value (dim <-> hot swap) at the same pulse.
  setRocks([other, asteroid]);
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 4);
  assertPrivate();
  publishPhase([{ start: 0, count: 4 * 16 }], [{ start: 0, count: 4 * 3 }],
    [...dimRGB(), ...dimRGB(), ...hotRGB(), ...hotRGB()]);

  // Shrink to the scanned rock alone: slots 0-1 flip back dim -> hot at the same pulse.
  setRocks([asteroid]);
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 2);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...hotRGB(), ...hotRGB()]);

  // Changed colour before a skipped publication: the pending edit survives an ineligible
  // draw and a following no-op update whose colour already equals the CPU store.
  const beforeSkipRGB = liveRGB(2);
  fixture._miningSeamPulseUntil = fixture.state.simTime + 1;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.notDeepEqual(liveRGB(2), beforeSkipRGB,
    'lock changes the scanned colour before the skipped publication');
  assertPrivate();
  skipPublication();
  fixture._updateSeamMarkers(1 / 15);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [{ start: 0, count: 2 * 3 }],
    [...lockRGB(), ...lockRGB()]);

  fixture._miningSeamPulseId = null;
  // Regrow both rocks dim and publish a clean base for the shrink/regrow tail check.
  asteroid.data.scanHighlightUntil = fixture.state.simTime - 1;
  setRocks([asteroid, other]);
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 4);
  assertPrivate();
  publishPhase([{ start: 0, count: 4 * 16 }], [{ start: 0, count: 4 * 3 }],
    [...dimRGB(), ...dimRGB(), ...dimRGB(), ...dimRGB()]);

  // Unpublished scanned tail, then shrink before any publication can consume it.
  other.data.scanHighlightUntil = fixture.state.simTime + 30;
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.deepEqual(slotRGB(2), hotRGB());
  assertPrivate();
  setRocks([asteroid]);
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 2);
  assertPrivate();
  publishPhase([{ start: 0, count: 2 * 16 }], [], [...dimRGB(), ...dimRGB()]);

  // Regrow at the same pulse: the tail colour now equals the CPU store, so no new mark is
  // made, but the pending tail edit retained across the shrink must still submit its range.
  setRocks([asteroid, other]);
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 4);
  assertPrivate();
  publishPhase([{ start: 0, count: 4 * 16 }], [{ start: 6, count: 2 * 3 }],
    [...dimRGB(), ...dimRGB(), ...hotRGB(), ...hotRGB()]);

  // Zero count commits once with no ranges, and regrowth afterwards re-derives slot colours.
  setRocks([]);
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 0);
  assertPrivate();
  publishPhase([], [], []);
  other.data.scanHighlightUntil = fixture.state.simTime - 1;
  setRocks([asteroid, other]);
  fixture._t += 0.25;
  fixture._updateSeamMarkers(1 / 15);
  assert.equal(pool.mesh.count, 4);
  assertPrivate();
  publishPhase([{ start: 0, count: 4 * 16 }], [{ start: 6, count: 2 * 3 }],
    [...dimRGB(), ...dimRGB(), ...dimRGB(), ...dimRGB()]);

  pool.mesh.geometry.dispose();
  pool.mesh.material.dispose();
});

test('active field-device geometry publishes each visible instance prefix', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const fixture = Object.create(vfx);
  fixture._scene = scene;
  fixture._t = 2;
  fixture.state = {
    simTime: 2,
    settings: { video: {}, accessibility: {} },
    fields: {
      // Skim fields: the folded-surface presenter's remaining tool (the five powers are drawn by
      // the VFX kit). Three of them exercise the same ranged publication.
      active: [
        { id: 'skim-a', kind: 'sheet', center: { x: 0, z: 0 }, radius: 24, engaged: true, dir: { x: 1, z: 0 }, halfWidth: 20 },
        { id: 'skim-b', kind: 'sheet', center: { x: 80, z: 0 }, radius: 28, engaged: true, dir: { x: 1, z: 0 }, halfWidth: 20 },
        { id: 'skim-c', kind: 'sheet', center: { x: -80, z: 0 }, radius: 36, engaged: true, dir: { x: 1, z: 0 }, halfWidth: 20 },
      ],
    },
  };
  fixture._initFieldGeometry();

  const batch = fixture._fieldGeom.batch;
  assert.equal(fixture._fieldGeom.mesh, batch.mesh);
  assert.ok(batch.owner, 'field force geometry must register for ranged publication');
  assert.equal(batch.attributes.length, 9);
  assert.equal(batch.capacity, 224);
  const fullBytes = batch.attributes.reduce((sum, attribute) => sum + attribute.array.byteLength, 0);
  assert.equal(fullBytes, 9 * 224 * 4 * Float32Array.BYTES_PER_ELEMENT);

  // Nothing draws before the first active field commits, so an ineligible traversal leaves the
  // registration force-full without publishing or retiring dirty state.
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of batch.attributes) assert.deepEqual(attribute.updateRanges, []);
  coordinator.disarm(epoch);
  assert.equal(batch.owner.diagnostics.requestedUploadBytes, 0);

  // The sheet recipe is authored in the live presenter, not here. Present one field on a fresh
  // owner, count the descriptors that producer submits, then require the three-field batch to
  // hold exactly three complete copies: none dropped, none doubled by the batch owner.
  const authoredFor = (fields) => {
    const probeScene = new THREE.Scene();
    const probe = Object.create(vfx);
    probe._scene = probeScene;
    probe._t = 2;
    probe.state = { simTime: 2, settings: { video: {}, accessibility: {} }, fields: { active: fields } };
    probe._initFieldGeometry();
    const probeBatch = probe._fieldGeom.batch;
    const submit = probeBatch.add.bind(probeBatch);
    let added = 0;
    probeBatch.add = (descriptor) => { added += 1; return submit(descriptor); };
    probe._updateFieldGeometry(1 / 60);
    probeBatch.add = submit;
    assert.equal(probeBatch.count, added, 'the live sheet recipe submits every authored surface');
    probeBatch.dispose();
    return added;
  };
  const oneField = authoredFor([fixture.state.fields.active[0]]);
  assert.ok(oneField > 0, 'one active sheet authors a surface recipe');

  fixture._updateFieldGeometry(1 / 60);
  assert.equal(batch.count, oneField * 3, 'three active fields publish three complete surface recipes');
  assert.equal(batch.mesh.count, batch.count);

  // The first processing-eligible traversal force-publishes each complete initialized attribute.
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of batch.attributes) {
    assert.deepEqual(attribute.updateRanges, [{ start: 0, count: attribute.array.length }]);
    acknowledgeInitial(attribute);
  }
  coordinator.disarm(epoch);
  const requestedBefore = batch.owner.diagnostics.requestedUploadBytes;
  assert.equal(requestedBefore, fullBytes);

  // Swept surfaces follow the presented clock. The first frame with changed positions
  // publishes the two position attributes before drawing, even one 60 Hz frame later.
  const origin = batch.geometry.getAttribute('iOrigin');
  const pivot = batch.geometry.getAttribute('iPivot');
  const previousOrigin = [origin.getX(0), origin.getZ(0)];
  const previousPivot = [pivot.getX(0), pivot.getY(0)];
  for (const field of fixture.state.fields.active) { field.center.x += 10; field.center.z += 5; }
  fixture.state.simTime += 1 / 60;
  fixture._updateFieldGeometry(1 / 60);
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  const republished = batch.attributes.filter((attribute) => attribute.updateRanges.length > 0);
  assert.equal(republished.length, 2, 'only the moved position attributes republish');
  assert.equal(republished[0], origin);
  assert.equal(republished[1], pivot);
  for (const [x, z, [priorX, priorZ]] of [
    [origin.getX(0), origin.getZ(0), previousOrigin],
    [pivot.getX(0), pivot.getY(0), previousPivot],
  ]) {
    assert.ok(Math.abs(x - priorX - 10) < 1e-5 && Math.abs(z - priorZ - 5) < 1e-5,
      'the moved surface position and pivot both travel with the field');
  }
  for (const attribute of republished) {
    assert.deepEqual(attribute.updateRanges, [{ start: 0, count: batch.count * attribute.itemSize }]);
    acknowledgeUpdate(attribute);
  }
  coordinator.disarm(epoch);
  const movedBytes = batch.owner.diagnostics.requestedUploadBytes - requestedBefore;
  // The contract is the visible prefix, not a fixed saving against the allocation: the share of
  // the 224-slot buffers a moved field set costs grows with how many fields are live, so pin the
  // exact accounting and that it stays inside the live prefix rather than the full allocation.
  assert.equal(movedBytes, 2 * batch.count * 4 * Float32Array.BYTES_PER_ELEMENT,
    'one moved field set uploads only the two live position prefixes');
  assert.ok(batch.count < batch.capacity
    && movedBytes < 2 * batch.capacity * 4 * Float32Array.BYTES_PER_ELEMENT,
  'a moved field set never republishes the unreserved 224-slot position allocation');

  // Animating a stationary surface advances the shader clock without re-uploading descriptors.
  fixture.state.simTime += 1 / 60;
  fixture._updateFieldGeometry(1 / 60);
  assert.equal(batch.material.uniforms.uTime.value, fixture.state.simTime);
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of batch.attributes) assert.deepEqual(attribute.updateRanges, []);
  coordinator.disarm(epoch);
  assert.equal(batch.owner.diagnostics.requestedUploadBytes, requestedBefore + movedBytes);

  batch.dispose();
});

test('tether topology coordinates stay resident while the rope positions move', () => {
  const scene = new THREE.Scene();
  const fixture = Object.create(vfx);
  fixture._scene = scene;
  fixture._initTetherCable();

  const cable = fixture._tetherCable;
  const sideAttributes = [cable.core.geometry.attributes.aSide];
  const dynamicAttributes = [cable.core.geometry.attributes.position, cable.core.geometry.attributes.aAlong];
  // aSide is the authored-once topology coordinate, -1/+1 for every station of every strip. aAlong and
  // position are resident buffers rewritten in place each active frame.
  const stations = cable.core.capacity + 1;
  assert.deepEqual(Array.from(sideAttributes[0].array), Array.from({ length: stations * 2 }, (_, k) => k % 2 ? 1 : -1));
  assert.equal(sideAttributes[0].usage, THREE.StaticDrawUsage);
  for (const attribute of dynamicAttributes) assert.equal(attribute.usage, THREE.DynamicDrawUsage);
  // Nothing is drawn until the first active frame fills the live tessellation prefix.
  assert.ok(cable.core.along.every((value) => value === 0));
  assert.equal(cable.core.geometry.drawRange.count, 0);

  const player = {
    id: 1, alive: true, radius: 6, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  };
  const target = {
    id: 2, type: 'asteroid', alive: true, radius: 8,
    pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  fixture.state = {
    playerId: player.id,
    player: {
      tether: {
        active: true, targetId: target.id, restLength: 44,
        strain: 0, load: 0, phase: 'slack',
      },
    },
    settings: { video: { bloom: true, bloomStrength: 1 } },
    simTime: 1,
  };
  fixture.helpers = { player: () => player };
  fixture._ent = (id) => (id === target.id ? target : null);
  fixture._spawnLocalXZ = { x: 0, z: 0 };
  fixture._entityLocalXZ = { x: 0, z: 0 };
  fixture._toLocalXZ = (x, z, out) => { out.x = x; out.z = z; return out; };
  fixture._ctmp = new THREE.Color();
  fixture._c0 = new THREE.Color();
  fixture._c1 = new THREE.Color();
  fixture._spawnParticle = () => {};
  fixture._t = 1;

  const residentVersions = sideAttributes.map((attribute) => attribute.version);
  const dynamicVersions = dynamicAttributes.map((attribute) => attribute.version);
  const residentBuffers = dynamicAttributes.map((attribute) => attribute.array);
  const positionVersion = cable.mesh.geometry.attributes.position.version;
  fixture._updateTetherCable(1 / 60);
  assert.equal(cable.mesh.geometry.attributes.position.version, positionVersion + 1,
    'the moving rope position buffer must still publish each active frame');
  assert.deepEqual(sideAttributes.map((attribute) => attribute.version), residentVersions,
    'the authored cross-section coordinates must not republish during a rope update');
  for (let index = 0; index < dynamicAttributes.length; index++) {
    assert.equal(dynamicAttributes[index].version, dynamicVersions[index] + 1,
      'positions and the live aAlong prefix republish every active frame');
    assert.equal(dynamicAttributes[index].array, residentBuffers[index],
      'the resident buffers are rewritten in place, never reallocated');
  }
  // The travelling pulse parameter mirrors the centreline's live span count, duplicated across the
  // strip's two edge vertices.
  const segments = cable.centerline.segments;
  assert.ok(segments >= 1 && segments <= cable.centerline.capacity);
  const expectedLiveAlong = [];
  for (let index = 0; index <= segments; index++) {
    expectedLiveAlong.push(cable.centerline.along[index], cable.centerline.along[index]);
  }
  assert.deepEqual(Array.from(cable.core.along.slice(0, (segments + 1) * 2)), expectedLiveAlong,
    'aAlong tracks the live tessellation so the pulse spans the whole drawn line');
  assert.equal(cable.core.geometry.drawRange.count, (cable.core.vertexCount / 2 - 1) * 6);

  // The fullest rope there is: every span, every grain, every strand. It must fit what was allocated.
  cable.centerline.segments = cable.centerline.capacity;
  writeMasslineRope(cable.core, cable.centerline, { halfWidth: 0.5, load: 1, fray: 1, drift: 3, travel: 2 });
  assert.equal(cable.core.vertexCount, stations * 2, 'the buffer is exactly as long as the fullest rope');

  cable.mesh.geometry.dispose();
  cable.mesh.material.dispose();
});

test('authored instance chunks publish only moved, hidden, released, and reused matrix slots', () => {
  assert.equal(typeof poolProbes.runAuthoredInstanceRangeContractProbe, 'function',
    'parts library exposes its real private allocator through a bounded range contract probe');
  const result = poolProbes.runAuthoredInstanceRangeContractProbe();

  assert.deepEqual(result.initialRange, { start: 0, count: 64 * 16 },
    'the first processing-eligible traversal retains one complete residency upload');
  assert.deepEqual(result.movedRange, { start: 16, count: 16 });
  assert.deepEqual(result.hiddenRange, { start: 0, count: 16 });
  assert.deepEqual(result.reusedRange, { start: 0, count: 32 },
    'reusing the leading allocation restores the original draw order for both live rows');
  assert.equal(result.movedRequestedBytes, 16 * Float32Array.BYTES_PER_ELEMENT);
  assert.equal(result.movedRequestedBytes / result.allocatedBytes, 1 / 64,
    'one moved authored slot requests 98.4375% fewer bytes than its 64-matrix chunk');
  assert.equal(result.visibleAfterHide, 1);
  assert.equal(result.visibleAfterReuse, 2);
  assert.equal(result.invalid, false);
});

function lineFixture(t) {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const target = { id: 42, alive: true, pos: { x: 40, z: 1 }, vel: { x: 0, z: 40 } };
  const fx = Object.assign(Object.create(vfx), {
    _scene: scene, _spawnLocalXZ: {}, _tableVfxDrawWu: 300, _t: 0,
    helpers: { player: () => player },
    state: {
      playerId: player.id, entities: new Map([[1, player], [42, target]]),
      player: { tether: { active: true, targetId: target.id } }, settings: {},
    },
  });
  const gpu = new Map();
  const transfers = [];
  const driver = WebGLAttributes({
    createBuffer() { return {}; },
    bindBuffer() {},
    bufferData(_, data) {
      gpu.set(data, data.slice());
      transfers.push([0, data.length]);
    },
    bufferSubData(_, offset, data, start, count) {
      assert.equal(offset, start * data.BYTES_PER_ELEMENT);
      gpu.get(data).set(data.subarray(start, start + count), start);
      transfers.push([start, count]);
    },
  });
  t.after(() => {
    disposeDynamicBufferCoordinator(coordinator);
    for (const mesh of scene.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });
  function draw(record, indices, initial = false) {
    const { mesh, dynamicBufferOwner: owner } = record;
    const { geometry } = mesh;
    assert.equal(mesh.visible, indices > 0);
    assert.equal(geometry.drawRange.count, indices);
    assert.equal(owner.diagnostics.activeCount, indices / 6 * 4);
    const limit = indices * 2;
    transfers.length = 0;
    const epoch = beginSceneRender({ scene, coordinator, camera });
    try {
      for (const attr of Object.values(geometry.attributes)) {
        if (!mesh.visible || !mesh.material.visible) {
          assert.deepEqual(attr.updateRanges, []);
          continue;
        }
        driver.update(attr, 0);
        assert.deepEqual(gpu.get(attr.array).slice(0, limit), attr.array.slice(0, limit),
          'every drawn vertex, including the first segment, reached Three');
      }
      assert.equal(owner.invalid, false);
      for (const [start, count] of transfers) {
        assert.ok(count > 0 && (initial || start + count <= limit));
      }
      return transfers.slice();
    } finally {
      coordinator.disarm(epoch);
    }
  }
  return { fx, target, draw, coordinator };
}

test('world segment uploads only its moving endpoint and sleeps at zero opacity', t => {
  const { fx, draw, coordinator } = lineFixture(t);
  const write = (end, opacity = 1) => fx._writeWorldSegment('_routeRibbon', 0xffffff, 2, 5, end, 5, opacity);
  write(10);
  const line = fx._routeRibbon;
  assert.equal(line.mesh.geometry.attributes.position.getX(0), 2);
  assert.equal(line.mesh.geometry.attributes.position.getX(2), 10);
  assert.deepEqual(draw(line, 6, true), [[0, 12]]);
  write(10, 0.5);
  assert.deepEqual(draw(line, 6), []);
  write(20);
  assert.deepEqual(draw(line, 6), [[6, 6]]);
  write(30, 0);
  assert.deepEqual(draw(line, 0), []);
  write(30);
  assert.deepEqual(draw(line, 6), [[6, 6]]);
  coordinator.handleContextLost();
  coordinator.handleContextRestored();
  assert.deepEqual(draw(line, 6, true), [[0, 12]]);
  write(30);
  assert.deepEqual(draw(line, 6), []);
});

test('swing preserves a culled head, trims expired indices and releases without a tail', t => {
  const { fx, target, draw } = lineFixture(t);
  target.vel.z = 140; // a swing, not a tow
  fx._initMasslineSwingTrace();
  const swing = fx._masslineSwingTrace;
  function step(time, z) {
    target.pos.z = z;
    fx._t = time;
    fx._updateMasslineSwingTrace(0.2);
  }
  step(0, 1);
  assert.deepEqual(draw(swing, 0), []);
  step(0.4, 5);
  assert.equal(draw(swing, 12, true).length, 2);
  swing.mesh.material.visible = false;
  step(0.6, 9);
  assert.deepEqual(draw(swing, 24), []);
  swing.mesh.material.visible = true;
  step(0.6, 9);
  assert.ok(draw(swing, 24).length > 0);
  assert.equal(swing.mesh.geometry.attributes.position.getZ(0), 9);
  step(0.95, 9);
  draw(swing, 12);
  fx.state.player.tether.active = false;
  fx._updateMasslineSwingTrace(1);
  assert.deepEqual(draw(swing, 0), []);
});

test('chain reveals pending contacts, sleeps when still and shortens on a fresh release', t => {
  const { fx, draw } = lineFixture(t);
  fx._initMasslineChainReadout();
  const chain = fx._masslineChainReadout;
  const release = x => masslineChainNoteRelease(chain.record, {
    thrownId: 42, x, z: 3, dirX: 1, dirZ: 0, nowS: fx._t,
  });
  function step(time) {
    fx._t = time;
    fx._updateMasslineChainReadout(0.2);
  }
  release(2);
  step(0.2);
  assert.equal(draw(chain, 6, true).length, 2);
  chain.mesh.material.visible = false;
  masslineChainNoteContact(chain.record, { victimId: 7, x: 30, z: 3, nowS: 0.3 });
  step(0.4);
  assert.deepEqual(draw(chain, 18), []);
  chain.mesh.material.visible = true;
  step(0.5);
  assert.ok(draw(chain, 18).length > 0);
  assert.equal(chain.mesh.geometry.attributes.position.getX(0), 2);
  assert.equal(chain.mesh.geometry.attributes.position.getX(2), 30);
  step(0.6);
  assert.deepEqual(draw(chain, 18), []);
  release(11);
  step(0.8);
  assert.ok(draw(chain, 6).length > 0);
  step(8);
  step(12);
  assert.deepEqual(draw(chain, 0), []);
});
