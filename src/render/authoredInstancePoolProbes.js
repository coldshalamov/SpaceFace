// Contract probes and the camera-dirty microbench for the authored instance pools.
// Tests import these directly; the game never loads this module.
import * as THREE from 'three';
import { cloneMaterialPreservingUserData } from './userDataClone.js';
import { createDynamicBufferCoordinator } from './dynamicBufferRanges.js';
import {
  attachRenderEntity as attachPoolRenderEntity,
  beginRenderEntityFrame as beginPoolRenderEntityFrame,
  classifyRenderEntity as classifyPoolRenderEntity,
  createRenderEntityFrame as createPoolRenderEntityFrame,
  detachRenderEntity as detachPoolRenderEntity,
  endRenderEntityFrame as endPoolRenderEntityFrame,
  rebaseRenderEntityFrame as rebasePoolRenderEntityFrame,
} from './renderEntityFrame.js';
import {
  authoredInstancePoolProbeSeam as seam,
  releaseOwnerInstances,
  setAuthoredInstanceCameraCullExactCompare,
  syncAuthoredInstancePools,
} from './partsLibrary.js';

const {
  allocateInstance, sceneState, sceneStates, createPoolStats, primePoolStats, finalizePoolStats,
  nativeInstanceUpdateWorldMatrix,
} = seam;

export function runAuthoredInstanceCameraDirtyMicrobench(options = {}) {
  const ownerCount = Math.max(2, Math.floor(Number(options.ownerCount) || 80));
  const frames = Math.max(10, Math.floor(Number(options.frames) || 2000));
  const jitterWu = Number.isFinite(Number(options.jitterWu)) ? Number(options.jitterWu) : 0.05;
  const exact = options.exactCameraDirty === true;
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owners = [];
  for (let i = 0; i < ownerCount; i++) {
    const owner = new THREE.Group();
    const proxy = new THREE.Object3D();
    owner.position.set((i % 20) * 40, 0, Math.floor(i / 20) * 40);
    owner.add(proxy);
    scene.add(owner);
    allocateInstance(scene, owner, proxy, geometry, material, 'CameraDirtyMicrobench');
    owners.push(owner);
  }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 8000);
  camera.position.set(0, 120, 180);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const poolState = sceneStates.get(scene);
  const frameFor = (frameId) => ({
    frameId,
    authored: owners.map((mesh) => ({
      mesh,
      visible: true,
      viewCulled: false,
      renderDirty: false,
    })),
  });
  const priorExact = seam.cameraCullExact();
  setAuthoredInstanceCameraCullExactCompare(exact);
  try {
    // Reset camera snapshot so the first capture matches the compare mode.
    if (poolState && poolState.cameraState) {
      poolState.cameraState.initialized = false;
      poolState.cameraState.values.fill(0);
      poolState.cameraState.projKey = null;
    }
    const prime = frameFor(0);
    syncAuthoredInstancePools(scene, {
      entityFrame: prime,
      authoredRecords: prime.authored,
      camera,
    });
    let dirtyFrames = 0;
    let ownersVisited = 0;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      camera.position.x += jitterWu * Math.sin(f * 0.17);
      camera.position.z += jitterWu * 0.5 * Math.cos(f * 0.13);
      camera.updateMatrixWorld(true);
      const entry = frameFor(f + 1);
      const stats = syncAuthoredInstancePools(scene, {
        entityFrame: entry,
        authoredRecords: entry.authored,
        camera,
      });
      if (poolState && poolState.cullContext && poolState.cullContext.cameraDirty) dirtyFrames++;
      ownersVisited += stats && Number(stats.ownersVisited) || 0;
    }
    const ms = performance.now() - t0;
    return {
      ownerCount,
      frames,
      jitterWu,
      exact,
      ms,
      dirtyFrames,
      dirtyRate: dirtyFrames / frames,
      ownersVisited,
    };
  } finally {
    setAuthoredInstanceCameraCullExactCompare(priorExact);
    for (const owner of owners) {
      scene.remove(owner);
      releaseOwnerInstances(owner);
    }
    geometry.dispose();
    material.dispose();
  }
}

export function runAuthoredInstanceFrameContractProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const ownerA = new THREE.Group();
  const ownerB = new THREE.Group();
  const proxyA = new THREE.Object3D();
  const proxyB = new THREE.Object3D();
  ownerA.position.set(-3, 0, 0);
  ownerB.position.set(3, 0, 0);
  ownerA.add(proxyA);
  ownerB.add(proxyB);
  scene.add(ownerA, ownerB);
  allocateInstance(scene, ownerA, proxyA, geometry, material, 'FrameContractProbe');
  allocateInstance(scene, ownerB, proxyB, geometry, material, 'FrameContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];

  const frame = (frameId, authored) => ({ frameId, authored });
  const record = (mesh, renderDirty) => ({
    mesh,
    visible: true,
    viewCulled: false,
    renderDirty,
  });

  const firstFrame = frame(1, [record(ownerA, true)]);
  const firstStats = syncAuthoredInstancePools(scene, {
    entityFrame: firstFrame,
    authoredRecords: firstFrame.authored,
  });
  const first = { ...firstStats };
  const firstCullContext = poolState.cullContext;
  const firstVersion = chunk.mesh.instanceMatrix.version;

  const stableFrame = frame(2, [record(ownerA, false)]);
  const stableStats = syncAuthoredInstancePools(scene, {
    entityFrame: stableFrame,
    authoredRecords: stableFrame.authored,
  });
  const stable = { ...stableStats };
  const stableCullContext = poolState.cullContext;
  const stableVersion = chunk.mesh.instanceMatrix.version;

  const replacedFrame = frame(3, [record(ownerB, true)]);
  const replaced = { ...syncAuthoredInstancePools(scene, {
    entityFrame: replacedFrame,
    authoredRecords: replacedFrame.authored,
  }) };
  const replacedVersion = chunk.mesh.instanceMatrix.version;

  const emptyFrame = frame(4, []);
  const cleaned = { ...syncAuthoredInstancePools(scene, {
    entityFrame: emptyFrame,
    authoredRecords: emptyFrame.authored,
  }) };
  const fallback = { ...syncAuthoredInstancePools(scene) };
  const resumed = { ...syncAuthoredInstancePools(scene, { entityFrame: frame(5, [record(ownerA, false)]) }) };

  scene.remove(ownerA); // exercises the exact owner `removed` release listener
  const afterRelease = { ...syncAuthoredInstancePools(scene) };
  scene.remove(ownerB);
  geometry.dispose();
  material.dispose();

  return {
    first,
    stable,
    replaced,
    cleaned,
    fallback,
    resumed,
    afterRelease,
    firstVersion,
    stableVersion,
    replacedVersion,
    statsObjectStable: firstStats === stableStats,
    cullContextObjectStable: firstCullContext === stableCullContext,
  };
}

export function runAuthoredInstanceDormancyContractProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owner = new THREE.Group();
  const proxy = new THREE.Object3D();
  owner.position.set(4, 0, -2);
  owner.add(proxy);
  scene.add(owner);
  allocateInstance(scene, owner, proxy, geometry, material, 'DormancyContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];
  const record = (mesh, renderDirty = true) => ({
    mesh,
    visible: true,
    viewCulled: false,
    renderDirty,
  });
  const sync = (frameId, authored) => syncAuthoredInstancePools(scene, {
    entityFrame: { frameId, authored },
    authoredRecords: authored,
  });
  const picture = () => ({
    count: chunk.mesh.count,
    visible: chunk.mesh.visible,
    matrixAutoUpdate: chunk.mesh.matrixAutoUpdate,
    matrixWorldNeedsUpdate: chunk.mesh.matrixWorldNeedsUpdate,
    submitted: [...chunk.visibleIndices],
    matrix: Array.from(chunk.mesh.instanceMatrix.array.slice(0, 16)),
  });

  const dormantStats = { ...sync(1, []) };
  const dormant = picture();
  const wakeStats = { ...sync(2, [record(owner)]) };
  const awake = picture();
  const hiddenAgainStats = { ...sync(3, []) };
  const hiddenAgain = picture();
  scene.remove(owner);
  geometry.dispose();
  material.dispose();
  return { dormantStats, dormant, wakeStats, awake, hiddenAgainStats, hiddenAgain };
}

export function runAuthoredInstanceFeedTransitionProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const frame = createPoolRenderEntityFrame();
  const poolState = sceneState(scene);
  const makeOwner = (id, x, slotCount, lamp) => {
    const entity = { id, alive: true, type: 'ship', occupantGeneration: 1 };
    const owner = new THREE.Group();
    owner.name = `FeedProbe_${id}`;
    owner.userData.authoredAssetState = 'authored';
    owner.position.set(x, 0, 0);
    const proxies = [];
    for (let i = 0; i < slotCount; i++) {
      const proxy = new THREE.Object3D();
      if (lamp && i === 0) proxy.userData.spacefacePoolStatus = 'navLight';
      owner.add(proxy);
      proxies.push(proxy);
    }
    scene.add(owner);
    for (const proxy of proxies) {
      allocateInstance(scene, owner, proxy, geometry, material, 'FeedProbe');
    }
    attachPoolRenderEntity(frame, entity, owner);
    return { id, entity, owner, proxies };
  };
  const ownerA = makeOwner(101, 14, 3, true);
  const ownerB = makeOwner(102, 30, 3, false);
  const ownerC = makeOwner(103, 50, 2, false);
  const owners = [ownerA, ownerB, ownerC];
  const active = new Set(owners);
  let sinks = null;
  let viewCulled = null;
  const present = ({
    playerX = 0, playerZ = 0, castRadius = 25, light = 'probe',
  } = {}) => {
    beginPoolRenderEntityFrame(frame);
    for (const info of owners) {
      if (!active.has(info) || info.detached) continue;
      classifyPoolRenderEntity(frame, info.entity, info.owner,
        { viewCulled: viewCulled === info ? true : false });
    }
    endPoolRenderEntityFrame(frame);
    const stats = syncAuthoredInstancePools(scene, {
      entityFrame: frame,
      authoredRecords: frame.authored,
      authoredChanges: frame.authoredChanges,
      authoredRemovals: frame.authoredRemovals,
      authoredAnimated: frame.authoredAnimated,
      playerX,
      playerZ,
      castRadius,
      castRadiusSq: castRadius * castRadius,
      light,
      occluderSinks: sinks,
    });
    return { ...stats };
  };
  try {
    present();
    const probePool = [...poolState.pools.values()].find((pool) => String(pool.label).includes('FeedProbe'));
    const chunk = probePool && probePool.chunks[0];
    const slotsOf = (info) => [...poolState.ownerSlots.get(info.owner).slots];
    const matrixOf = (slot) => {
      const matrix = new THREE.Matrix4();
      chunk.mesh.getMatrixAt(slot.drawIndex, matrix);
      return matrix.elements.slice();
    };
    let matrixWrites = 0;
    const nativeSetMatrixAt = chunk.mesh.setMatrixAt.bind(chunk.mesh);
    chunk.mesh.setMatrixAt = (index, matrix) => {
      matrixWrites++;
      nativeSetMatrixAt(index, matrix);
    };
    const slotsA = slotsOf(ownerA);
    const slotsB = slotsOf(ownerB);
    const slotsC = slotsOf(ownerC);
    const initial = {
      count: chunk.mesh.count,
      castShadow: chunk.mesh.castShadow,
      proxySlots: [ownerA, ownerB, ownerC].flatMap((info) =>
        info.proxies.map((proxy) => proxy.userData.spacefaceInstancePoolSlot)),
      slotsStable: slotsA.every((slot) => ownerA.proxies.includes(slot.proxy))
        && slotsB.every((slot) => ownerB.proxies.includes(slot.proxy))
        && slotsC.every((slot) => ownerC.proxies.includes(slot.proxy)),
    };

    // Move one owner.
    const beforeMoveC = slotsC.map((slot) => matrixOf(slot));
    const beforeMoveA = slotsA.map((slot) => matrixOf(slot));
    ownerA.owner.position.x += 4;
    matrixWrites = 0;
    const moved = present();
    const afterMoveA = slotsA.map((slot) => matrixOf(slot));
    const afterMoveC = slotsC.map((slot) => matrixOf(slot));
    const movedResult = {
      ownersVisited: moved.ownersVisited,
      dirtyChunks: moved.dirtyChunks,
      matrixWrites,
      movedSlotDelta: afterMoveA[0][12] - beforeMoveA[0][12],
      untouchedSurvivor: JSON.stringify(afterMoveC) === JSON.stringify(beforeMoveC),
      submitted: moved.submittedInstanceSlots,
    };

    // Pan across the shadow cast boundary and back.
    const far = present({ playerX: 100 });
    const farCast = chunk.mesh.castShadow;
    const farVisited = far.ownersVisited;
    const near = present({ playerX: 0 });
    const nearCast = chunk.mesh.castShadow;
    const nearVisited = near.ownersVisited;
    const shadowPan = { farCast, farVisited, nearCast, nearVisited };

    // Release several slots of one owner in one chunk: one packed survivor shift.
    const cDrawBefore = slotsC.map((slot) => slot.drawIndex);
    const cProxySlotsBefore = ownerC.proxies.map((proxy) => proxy.userData.spacefaceInstancePoolSlot);
    matrixWrites = 0;
    scene.remove(ownerB.owner);
    const releaseMatrixWrites = matrixWrites;
    detachPoolRenderEntity(frame, ownerB.id, ownerB.owner);
    ownerB.detached = true;
    active.delete(ownerB);
    const afterRelease = present();
    const cDrawAfter = slotsC.map((slot) => slot.drawIndex);
    const cProxySlotsAfter = ownerC.proxies.map((proxy) => proxy.userData.spacefaceInstancePoolSlot);
    const release = {
      count: chunk.mesh.count,
      submitted: afterRelease.submittedInstanceSlots,
      releaseMatrixWrites,
      cDrawBefore,
      cDrawAfter,
      proxySlotsStable: JSON.stringify(cProxySlotsBefore) === JSON.stringify(cProxySlotsAfter)
        && slotsC.every((slot) => ownerC.proxies.includes(slot.proxy)),
    };

    // Visibility transition out and re-entry.
    viewCulled = ownerA;
    const hidden = present();
    const hiddenState = {
      count: chunk.mesh.count,
      submitted: hidden.submittedInstanceSlots,
      aSubmitted: slotsA.some((slot) => slot.lastSubmitted),
      visibleIndices: [...chunk.visibleIndices],
    };
    viewCulled = null;
    const shown = present();
    const shownState = {
      count: chunk.mesh.count,
      submitted: shown.submittedInstanceSlots,
      aSubmitted: slotsA.every((slot) => slot.lastSubmitted),
      proxiesStable: slotsA.every((slot) => ownerA.proxies.includes(slot.proxy))
        && slotsC.every((slot) => ownerC.proxies.includes(slot.proxy)),
    };

    // Origin rebase carries every live instance matrix.
    const beforeRebase = matrixOf(slotsA[0]);
    ownerA.owner.position.x += 60;
    ownerA.owner.position.z -= 20;
    ownerC.owner.position.x += 60;
    ownerC.owner.position.z -= 20;
    rebasePoolRenderEntityFrame(frame, 60, -20);
    const rebased = present();
    const afterRebase = matrixOf(slotsA[0]);
    const rebase = {
      dx: afterRebase[12] - beforeRebase[12],
      dz: afterRebase[14] - beforeRebase[14],
      ownersVisited: rebased.ownersVisited,
    };

    // Occluder sink depth reaches the chunk matrix and restores on exit.
    ownerA.owner.position.y = -4;
    sinks = new Map([[ownerA.owner, 4]]);
    present();
    const sunkY = matrixOf(slotsA[0])[13];
    ownerA.owner.position.y = 0;
    sinks = new Map();
    present();
    const restoredY = matrixOf(slotsA[0])[13];

    // Rim and damage signal transitions reach the instance-colour row.
    ownerA.owner.userData.powerPlowRim = 0.3;
    present();
    const rimX = chunk.mesh.instanceColor ? chunk.mesh.instanceColor.getX(slotsA[0].drawIndex) : null;
    ownerA.owner.userData.powerPlowRim = 0;
    present();
    const rimResetX = chunk.mesh.instanceColor ? chunk.mesh.instanceColor.getX(slotsA[0].drawIndex) : null;
    ownerA.owner.userData.damageState = 'damaged';
    const damaged = present();
    const damageState = poolState.ownerSlots.get(ownerA.owner).damage;
    const animatedCount = frame.authoredAnimated.size;
    const animatedFrame = present();
    ownerA.owner.userData.damageState = 'operational';
    present();
    const settledFrame = present();
    const signal = {
      rimX, rimResetX, damageState, animatedCount,
      damagedVisited: damaged.ownersVisited,
      animatedVisited: animatedFrame.ownersVisited,
      settledVisited: settledFrame.ownersVisited,
    };

    return {
      initial, moved: movedResult, shadowPan, release, hidden: hiddenState, shown: shownState,
      rebase, sunkY, restoredY, signal,
    };
  } finally {
    for (const info of owners) scene.remove(info.owner);
    geometry.dispose();
    material.dispose();
  }
}

export function runAuthoredInstancePoolCensusProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const bypassGeometry = geometry.clone();
  const bypassMaterial = cloneMaterialPreservingUserData(material);
  const owners = [];
  const previous = globalThis.__sfRfx;
  const switches = { ...previous, retainedChunkShadow: true };
  globalThis.__sfRfx = switches;
  const state = sceneState(scene);
  let poolSweeps = 0;
  let primaryMaterialReads = 0;
  let emptyMaterialReads = 0;
  let frameId = 0;
  const poolValues = state.pools.values.bind(state.pools);
  state.pools.values = () => {
    poolSweeps++;
    return poolValues();
  };
  Object.defineProperty(material, 'transparent', {
    get() { primaryMaterialReads++; return false; },
  });
  Object.defineProperty(bypassMaterial, 'transparent', {
    get() { emptyMaterialReads++; return false; },
  });
  const allocate = (x, bypass = false) => {
    const owner = new THREE.Group();
    const proxy = new THREE.Object3D();
    owner.position.x = x;
    owner.add(proxy);
    scene.add(owner);
    owners.push(owner);
    return {
      owner,
      slot: allocateInstance(scene, owner, proxy, bypass ? bypassGeometry : geometry,
        bypass ? bypassMaterial : material, bypass ? 'StandIn_CensusProbe' : 'CensusProbe').slot,
    };
  };
  const snapshot = (chunk) => ({
    submitted: [...chunk.visibleIndices],
    matrices: Array.from(chunk.mesh.instanceMatrix.array.subarray(0, chunk.mesh.count * 16)),
    count: chunk.mesh.count,
    visible: chunk.mesh.visible,
    castShadow: chunk.mesh.castShadow,
    receiveShadow: chunk.mesh.receiveShadow,
    frustumCulled: chunk.mesh.frustumCulled,
  });

  try {
    const a = allocate(2);
    const b = allocate(7);
    const c = allocate(100, true);
    const sync = (entries, { dirty = true, fallback = false, playerX = 0 } = {}) => {
      const authored = entries.map(({ owner }) => ({ mesh: owner, visible: true, renderDirty: dirty }));
      const entityFrame = fallback ? null : { frameId: ++frameId, authored };
      poolSweeps = 0;
      primaryMaterialReads = 0;
      emptyMaterialReads = 0;
      const stats = syncAuthoredInstancePools(scene, {
        entityFrame, playerX, castRadiusSq: 400, castRadius: 20,
      });
      return {
        stats: { ...stats }, poolSweeps, primaryMaterialReads, emptyMaterialReads,
        primary: snapshot(a.slot.chunk), bypass: snapshot(c.slot.chunk),
      };
    };

    const first = sync([a, b, c]);
    const parked = sync([a, b]);
    const stable = sync([a, b], { dirty: false });
    const reference = createPoolStats();
    const beforeCensus = poolSweeps;
    primePoolStats(state, reference);
    finalizePoolStats(state, reference);
    const standaloneCensusSweeps = poolSweeps - beforeCensus;
    switches.retainedChunkShadow = false;
    const unretained = sync([a, b], { dirty: false });
    b.owner.position.x = 8;
    const unretainedMoving = sync([a, b]);
    switches.retainedChunkShadow = true;

    a.owner.position.x = 30;
    b.owner.position.x = 40;
    const moved = sync([a, b]);
    const approached = sync([a, b], { dirty: false, playerX: 40 });
    scene.remove(a.owner);
    const released = sync([b]);
    const d = allocate(3);
    const reused = sync([b, d]);

    c.owner.position.x = 8;
    const returned = sync([b, d, c]);

    const updateWorldMatrix = d.owner.updateWorldMatrix;
    d.owner.updateWorldMatrix = function (updateParents, updateChildren) {
      if (c.owner.parent) scene.remove(c.owner);
      updateWorldMatrix.call(this, updateParents, updateChildren);
    };
    const retiredDuringSync = sync([b, d, c]);
    const fallback = sync([], { fallback: true });
    return {
      first, parked, stable, reference, standaloneCensusSweeps, unretained, unretainedMoving,
      moved, approached, released, reused, returned, retiredDuringSync, fallback,
    };
  } finally {
    if (previous === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = previous;
    scene.remove(...owners);
    geometry.dispose();
    material.dispose();
    bypassGeometry.dispose();
    bypassMaterial.dispose();
  }
}

export function runAuthoredInstanceProxyPathContractProbe(retained) {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owner = new THREE.Group();
  const branch = new THREE.Group();
  const otherBranch = new THREE.Group();
  const left = new THREE.Object3D();
  const middle = new THREE.Object3D();
  const right = new THREE.Object3D();
  let branchUpdates = 0;
  let branchDirty = branch.matrixWorldNeedsUpdate;
  Object.defineProperty(branch, 'matrixWorldNeedsUpdate', {
    get: () => branchDirty,
    set: (value) => {
      branchDirty = value;
      if (value) branchUpdates++;
    },
  });
  left.position.x = -1;
  right.position.x = 1;
  otherBranch.position.z = 3;
  branch.add(left, middle, right);
  owner.add(branch, otherBranch);
  scene.add(owner);
  for (const proxy of [left, middle, right]) {
    allocateInstance(scene, owner, proxy, geometry, material, 'ProxyPathContractProbe');
  }
  const state = sceneStates.get(scene);
  const chunk = [...state.pools.values()][0].chunks[0];
  const previous = globalThis.__sfRfx;
  const replacement = new THREE.Group();
  replacement.position.set(5, -2, 1);
  const replacementProxy = new THREE.Object3D();
  replacement.add(replacementProxy);
  let frameId = 0;
  const sync = (mesh = owner) => {
    branchUpdates = 0;
    const entityFrame = { frameId: ++frameId, authored: [{ mesh, visible: true, renderDirty: true }] };
    const stats = syncAuthoredInstancePools(scene, { entityFrame, castRadiusSq: 400, castRadius: 20 });
    return {
      branchUpdates,
      matrices: Array.from(chunk.mesh.instanceMatrix.array.subarray(0, chunk.mesh.count * 16)),
      visibleIndices: [...chunk.visibleIndices],
      count: chunk.mesh.count,
      visible: chunk.mesh.visible,
      castShadow: chunk.mesh.castShadow,
      receiveShadow: chunk.mesh.receiveShadow,
      hiddenInstanceSlots: stats.hiddenInstanceSlots,
    };
  };
  try {
    globalThis.__sfRfx = { ...previous, retainedAuthoredProxyPaths: retained };
    const first = sync();
    owner.position.set(6, 0, -2);
    branch.rotation.z = 0.4;
    right.position.y = 3;
    const moved = sync();
    branch.visible = false;
    const hidden = sync();
    branch.visible = true;
    const shown = sync();
    otherBranch.add(middle);
    owner.position.x = 60;
    const reparented = sync();
    scene.add(middle);
    const detached = sync();
    branch.add(middle);
    sync();
    middle.updateWorldMatrix = function (updateParents, updateChildren) {
      nativeInstanceUpdateWorldMatrix.call(this, updateParents, updateChildren);
      branch.position.y += 4;
    };
    const custom = sync();
    scene.add(replacement);
    allocateInstance(scene, replacement, replacementProxy, geometry, material, 'ProxyPathContractProbe');
    const replaced = sync(replacement);
    return { first, moved, hidden, shown, reparented, detached, custom, replaced };
  } finally {
    if (previous === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = previous;
    scene.remove(owner, replacement);
    geometry.dispose();
    material.dispose();
  }
}

/**
 * Real coordinator probe for one authored-instance chunk. It drives the private allocator through
 * move, omission/hide, owner release, and immediate slot reuse while retaining production count and
 * visibility logic. Returned ranges are component indexes, matching Three.js BufferAttribute.
 */
export function runAuthoredInstanceRangeContractProbe() {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const ownerA = new THREE.Group();
  const ownerB = new THREE.Group();
  const proxyA = new THREE.Object3D();
  const proxyB = new THREE.Object3D();
  ownerA.position.set(-3, 0, 0);
  ownerB.position.set(3, 0, 0);
  ownerA.add(proxyA);
  ownerB.add(proxyB);
  scene.add(ownerA, ownerB);
  allocateInstance(scene, ownerA, proxyA, geometry, material, 'RangeContractProbe');
  allocateInstance(scene, ownerB, proxyB, geometry, material, 'RangeContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];
  const attribute = chunk.mesh.instanceMatrix;

  const frame = (frameId, owners) => ({
    frameId,
    authored: owners.map((mesh) => ({
      mesh,
      visible: true,
      viewCulled: false,
      renderDirty: true,
    })),
  });
  const sync = (entry) => syncAuthoredInstancePools(scene, {
    entityFrame: entry,
    authoredRecords: entry.authored,
  });
  const publish = (initial) => {
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const record = attribute.updateRanges[0];
    const range = record ? { start: record.start, count: record.count } : null;
    if (record) {
      if (!initial) attribute.clearUpdateRanges();
      attribute.onUploadCallback();
    }
    coordinator.disarm(epoch);
    return range;
  };

  sync(frame(1, [ownerA, ownerB]));
  const initialRange = publish(true);
  const requestedBeforeMove = chunk.dynamicBufferOwner.diagnostics.requestedUploadBytes;

  ownerB.position.x += 1.25;
  sync(frame(2, [ownerA, ownerB]));
  const movedRange = publish(false);
  const movedRequestedBytes = chunk.dynamicBufferOwner.diagnostics.requestedUploadBytes
    - requestedBeforeMove;

  sync(frame(3, [ownerB]));
  const hiddenRange = publish(false);
  const visibleAfterHide = chunk.visibleIndices.size;

  scene.remove(ownerA);
  const ownerC = new THREE.Group();
  const proxyC = new THREE.Object3D();
  ownerC.position.set(-5, 0, 0);
  ownerC.add(proxyC);
  scene.add(ownerC);
  allocateInstance(scene, ownerC, proxyC, geometry, material, 'RangeContractProbe');
  sync(frame(4, [ownerB, ownerC]));
  const reusedRange = publish(false);
  const visibleAfterReuse = chunk.visibleIndices.size;

  const result = {
    initialRange,
    movedRange,
    hiddenRange,
    reusedRange,
    movedRequestedBytes,
    allocatedBytes: attribute.array.byteLength,
    visibleAfterHide,
    visibleAfterReuse,
    invalid: coordinator.getDiagnostics().invalid,
  };
  scene.remove(ownerB, ownerC);
  geometry.dispose();
  material.dispose();
  return result;
}
