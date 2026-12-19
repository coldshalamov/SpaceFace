// Live instanced draws: crowd ranges and the asteroid (rock) pool.
//
// This module owns the two production instanced submission paths. The generic
// archetype InstanceLayer that used to live here had no production caller and
// was deleted (FND-DRAW-7); do not resurrect a second generic path beside these.
//
// Crowd ranges (createCrowdRange / writeCrowdPart): one carrier per repeated
// shape family. A single-surface family uses vertex attributes on an
// InstancedMesh; a multi-surface fitting uses Three's BatchedMesh multi-draw
// with a packed surface texture. Owning presentation code writes rows with
// writeCrowdPart, carriers grow by power-of-two replacement behind the
// admission latch, and publish() submits the edited pose and finish spans.
//
// Rock pool (createAsteroidInstancePool and friends): the one instanced rock
// draw. Untinted common-rock bodies group into the five displacement-variant
// InstancedMeshes; every other opaque asteroid leaf (tinted, non-common,
// optic skins, stamped detail children) pools into a keyed bucket bound to
// its exact shared (geometry, material) pair. See the pool section below for
// registration, pose submission, sync/culling and disposal.
//
// Shared rules: no per-member Object3D for pooled bodies, buffers are never
// resized in place (growth replaces behind admission), and borrowed shared
// geometries/materials stay owned by their factories - carriers register as
// package geometry views where they borrow package-owned geometry so CPU
// detach/refill stays safe.
import * as THREE from 'three';
import {
  SURFACE_ATTRIBUTES, SURFACE_STRIDE, writeSurface,
} from './instanceAppearance.js';
import { createSurfaceMaterialLease, createSurfaceResolver, surfaceCarrier } from '../materials/registry.js';
import { installPlowRimMaterial, ROCK_APPEARANCE, markPlowRim, setRockHitFlash } from '../forceLanguage/plowRim.js';
import { stampOpeningSubmissionPackage } from '../openingSubmissionPlan.js';
import { dedupWarn } from '../../core/warnDedup.js';
import { assertPackageGeometryRefillReady, isPackageGeometryDetached, rehydrateDetachedGeometries,
  registerPackageGeometryView, retainPackageGeometryCpu } from '../packageCpuDetach.js';
import { composePoseOffset } from './poseOffsets.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createBufferPublisher,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  releaseDynamicBufferOwner,
} from '../dynamicBufferRanges.js';

const MAT = 16;
const COL = 3;

function shallowKeyGeometry(source) {
  // A per-carrier wrapper that shares the source's GPU attribute objects (uploaded once); the
  // carrier owns its per-instance attributes, so two carriers over one geometry stay independent.
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(source.attributes)) g.setAttribute(name, source.attributes[name]);
  if (source.index) g.setIndex(source.index);
  for (const grp of source.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
  g.drawRange.start = source.drawRange.start;
  g.drawRange.count = source.drawRange.count;
  if (!source.boundingSphere) source.computeBoundingSphere();
  g.boundingSphere = source.boundingSphere;
  return g;
}

// A repeated shape uses vertex attributes. A fitting with several different
// shapes uses Three's native multi-draw indirection, keeping one private matrix
// per joint and one shared copy of each piece of geometry. Both take the same
// packed surface values and the same admission and lifetime path below.
const surfaceStream = Symbol('crowdSurface');
const carrierBytes = Symbol('crowdBytes');

// Single-shape wrappers borrow the package buffers. Multi-draw packs one
// copy of each distinct shape, plus the matrix and draw-id textures.
function hullCarrierBytes(surfaces, capacity) {
  const pose = MAT * Float32Array.BYTES_PER_ELEMENT;
  if (!surfaces) return capacity * pose;
  const finish = capacity * SURFACE_STRIDE * Float32Array.BYTES_PER_ELEMENT;
  if (surfaces.length === 1) return capacity * pose + finish;
  const matrixSide = Math.max(4, Math.ceil(Math.sqrt(capacity * 4) / 4) * 4);
  const idsSide = Math.ceil(Math.sqrt(capacity));
  let bytes = finish + matrixSide ** 2 * 16 + idsSide ** 2 * 4;
  let vertices = 0, indices = 0;
  for (const g of surfaces) {
    vertices += g.attributes.position.count;
    indices += g.index?.count || 0;
    for (const a of Object.values(g.attributes)) bytes += a.count * a.itemSize * a.array.BYTES_PER_ELEMENT;
  }
  return bytes + indices * (vertices > 65535 ? 4 : 2);
}

// The scene lease counts carriers, including a growing range's pending
// replacement. A late release after context loss must never evict the new
// context entry: invalidated entries are forgotten by the lease itself.
function createSurfaceCarrier(geometries, carrier, lease, capacity) {
  const finish = lease.acquire(carrier);
  const values = new Float32Array(capacity * SURFACE_STRIDE);
  if (!carrier.batched) {
    const geometry = shallowKeyGeometry(geometries[0]);
    const buffer = new THREE.InstancedInterleavedBuffer(values, SURFACE_STRIDE).setUsage(THREE.DynamicDrawUsage);
    SURFACE_ATTRIBUTES.forEach((name, i) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
    });
    const mesh = new THREE.InstancedMesh(geometry, finish.material, capacity);
    registerPackageGeometryView(geometries[0], mesh);
    mesh[surfaceStream] = { values, finish, publish: createBufferPublisher(buffer) };
    return mesh;
  }
  let vertices = 0, indices = 0;
  for (const g of geometries) {
    vertices += g.attributes.position.count;
    indices += g.index?.count || 0;
  }
  const palette = new THREE.DataTexture(values, SURFACE_ATTRIBUTES.length, capacity, THREE.RGBAFormat, THREE.FloatType);
  palette.needsUpdate = true;
  const mesh = new THREE.BatchedMesh(capacity, vertices, indices, finish.material);
  mesh._finishTexture = palette;
  for (const g of geometries) mesh.addGeometry(g);
  // Keep a valid specimen for colour and depth staging. Later rows take
  // their geometry ids from the same admission-time table.
  for (let i = 0; i < capacity; i++) {
    mesh.addInstance(0);
    if (i) mesh.setVisibleAt(i, false);
  }
  mesh.sortObjects = false;
  mesh[surfaceStream] = {
    values, finish, count: 1,
    publish: createBufferPublisher(palette, SURFACE_STRIDE),
    publishPoses: createBufferPublisher(mesh._matricesTexture, MAT),
  };
  return mesh;
}

function disposeCarrier(mesh) {
  const stream = mesh[surfaceStream];
  if (stream) {
    if (mesh.isInstancedMesh) {
      // Detach borrowed buffers before disposing the wrapper's own attributes.
      const geometry = mesh.geometry;
      geometry.setIndex(null);
      for (const name of Object.keys(geometry.attributes)) {
        if (!SURFACE_ATTRIBUTES.includes(name)) geometry.deleteAttribute(name);
      }
      geometry.dispose();
    }
    mesh._finishTexture?.dispose();
    stream.finish.release();
  }
  mesh.dispose();
}

// Compare the final world pose, including moving sockets, ancestor transforms
// and origin shifts that a root's simulation transform stamp cannot observe.
export function crowdPoseChanged(row) {
  const range = row.range;
  if (row.revision !== range.revision || row.index < 0) return true;
  const mesh = range.mesh;
  const values = mesh.isBatchedMesh ? mesh._matricesTexture.image.data : mesh.instanceMatrix.array;
  const elements = row.leaf.matrixWorld.elements;
  const base = row.index * MAT;
  for (let i = 0; i < MAT; ++i) if (values[base + i] !== Math.fround(elements[i])) return true;
  return false;
}

export function writeCrowdPart(mesh, slot, row) {
  const range = row.range;
  const stream = mesh[surfaceStream];
  if (range.pulse) {
    // The illustrated surface decodes (1, -1, 1 + emissive gain). The
    // shared finish stays at its authored strength, even on a handoff.
    const gain = Math.fround(1 + row.pulseIntensity / range.pulse.emissiveIntensity);
    if (row.revision !== range.revision || mesh.instanceColor.getZ(slot) !== gain) {
      mesh.instanceColor.setXYZ(slot, 1, -1, gain);
      range.finishStart = Math.min(range.finishStart, slot);
      range.finishEnd = Math.max(range.finishEnd, slot + 1);
    }
  } else if (stream && writeSurface(stream.values, slot, row)) {
    range.finishStart = Math.min(range.finishStart, slot);
    range.finishEnd = Math.max(range.finishEnd, slot + 1);
  }
  // A swap-delete or carrier replacement invalidates the old seat even
  // when the actor's matrix itself did not move.
  const reseated = row.revision !== range.revision;
  if (reseated && mesh.isBatchedMesh) {
    if (mesh.getGeometryIdAt(slot) !== row.part) mesh.setGeometryIdAt(slot, row.part);
    if (slot >= stream.count) mesh.setVisibleAt(slot, true);
  }
  if (!reseated && !row.poseChanged) return;
  row.revision = range.revision;
  range.poseStart = Math.min(range.poseStart, slot);
  range.poseEnd = Math.max(range.poseEnd, slot + 1);
  if (mesh.isBatchedMesh) {
    row.leaf.matrixWorld.toArray(mesh._matricesTexture.image.data, slot * MAT);
  } else mesh.setMatrixAt(slot, row.leaf.matrixWorld);
}

export function createCrowdRange(scene, geometry, material, label, options) {
  const surfaces = options.surfaces;
  const ownsLease = !!surfaces && !options.lease;
  const lease = surfaces ? (options.lease || createSurfaceMaterialLease()) : null;
  const carrier = surfaces && (options.carrier
    ?? surfaceCarrier(createSurfaceResolver()(material, geometry), surfaces.length > 1));
  const range = {
    geometry, material, label, mesh: null, pending: null, capacity: 0,
    publishMatrices: null, publishColors: null, rows: [],
    cast: options.cast, receive: options.receive, order: options.order,
    pulse: options.pulse, chip: options.chip, surface: !!surfaces, localMatrix: options.localMatrix,
    lastUse: 0, refs: 0, pins: 0, retryAt: 0, active: false, revision: 0,
    poseStart: Infinity, poseEnd: 0, finishStart: Infinity, finishEnd: 0,
  };

  function retire(mesh) {
    if (!mesh) return;
    mesh.visible = false;
    mesh.userData.crowdRetired = true;
    mesh.removeFromParent();
    scene.userData.shadowMeshNotes?.removed?.(mesh);
    // A compile/touch can still own a carrier when the last actor goes away.
    // Detach now, release its instance buffers once that exact work settles.
    const work = mesh[rangeAdmission];
    const dispose = () => {
      if (mesh[carrierBytes]) options.budget.used -= mesh[carrierBytes];
      disposeCarrier(mesh);
    };
    if (work) work.then(dispose, dispose);
    else dispose();
  }

  function allocate(capacity) {
    const mesh = surfaces
      ? createSurfaceCarrier(surfaces, carrier, lease, capacity)
      : new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = label;
    mesh.count = 0;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false; // rows have already passed the owner's visibility test
    mesh.receiveShadow = range.receive;
    mesh.castShadow = range.cast;
    mesh.renderOrder = range.order;
    mesh.layers.mask = options.mask ?? 1;
    mesh.instanceMatrix?.setUsage(THREE.DynamicDrawUsage);
    if (range.pulse) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * COL), COL)
      .setUsage(THREE.DynamicDrawUsage);
    const data = mesh.userData;
    data.borrowedGeometryMaterial = true;
    data.instanceLayerKey = label;
    if (options.category) data.sfCategory = options.category;
    if (range.chip) data.creditChipInstances = true;
    if (options.pickup) data.pickupInstances = true;
    stampOpeningSubmissionPackage(mesh, {
      schema: 'spaceface.crowdInstances.v1', producer: 'crowd-instances', part: label,
      geometry: { type: geometry.type },
      material: { type: material.type || 'MaterialArray', transparent: material.transparent === true },
      instanceAbi: surfaces ? [mesh.isBatchedMesh ? 'batchingTexture' : 'instanceMatrix', ...SURFACE_ATTRIBUTES]
        : range.pulse ? ['instanceMatrix', 'instanceColor'] : ['instanceMatrix'],
    }, { assetId: label, producer: 'crowd-instances' });
    scene.add(mesh);
    scene.userData.shadowMeshNotes?.added?.(mesh);
    try {
      const work = options.onMeshCreated?.(mesh);
      if (work?.then) {
        mesh[rangeAdmission] = work;
        const settled = accepted => {
          mesh[rangeAdmission] = null;
          // A cancelled touch can resolve without a receipt. A rejection
          // always fails, even if the admission latch was already cleared.
          if (range.pending !== mesh || (accepted && mesh.parent === scene && poolBatchDrawReady(mesh))) return;
          range.pending = null;
          range.retryAt = range.lastUse + 60;
          retire(mesh);
        };
        work.then(() => settled(true), () => settled(false));
      }
    } catch (error) {
      retire(mesh);
      throw error;
    }
    return mesh;
  }

  let refill = null;
  function stage(capacity) {
    const bytes = options.budget ? hullCarrierBytes(surfaces, capacity) : 0;
    if (bytes && options.budget.used + bytes > options.budget.limit) return;
    const next = allocate(capacity);
    if (bytes) {
      next[carrierBytes] = bytes;
      options.budget.used += bytes;
    }
    retire(range.pending);
    range.pending = next;
  }

  // Multi-draw copies vertex bytes. A package may already have returned its
  // CPU copy after upload. Refill under the normal lease, leaving its current
  // draw live until the copy is built and admitted.
  function refillAndStage(capacity) {
    const release = retainPackageGeometryCpu(surfaces);
    const task = rehydrateDetachedGeometries(surfaces).then(receipt => {
      if (refill !== task || !range.refs) return;
      assertPackageGeometryRefillReady(surfaces, receipt);
      stage(capacity);
    }).catch(error => {
      if (refill !== task) return;
      range.retryAt = range.lastUse + 60;
      dedupWarn('crowd.refill', '[render] keeping source fitting during geometry refill', error);
    }).finally(() => {
      release();
      if (refill === task) refill = null;
    });
    refill = task;
  }

  function ready(mesh) {
    return mesh?.parent === scene && !mesh[rangeAdmission] && !mesh.userData.geometryPending
      && poolBatchDrawReady(mesh) && (!range.cast || mesh.castShadow);
  }

  const stagedCapacity = () => range.pending
    ? range.pending.maxInstanceCount ?? range.pending.instanceMatrix.count : range.capacity;
  range.collectSources = (count, geometries) => {
    if (count <= stagedCapacity()) return;
    for (const g of surfaces || [geometry]) geometries.add(g);
  };
  range.prepare = (count) => {
    // The cohort already holds every CPU source. Never hand a resized
    // carrier the old seats between frames: sync publishes the new poses.
    if (count > stagedCapacity()) {
      refill = null;
      stage(count);
    }
    return range.pending?.[rangeAdmission];
  };

  range.reserve = (count) => {
    // Keep the old carrier drawable until its replacement has passed the
    // pipeline, exact-target and shadow gates. Overspill stays in the same
    // list as unique leaves and keeps its own draw until then.
    if (!range.pins && !refill && count > stagedCapacity() && range.lastUse >= range.retryAt) {
      const capacity = THREE.MathUtils.ceilPowerOfTwo(Math.max(range.chip ? 64 : 16, count));
      if (surfaces?.some(isPackageGeometryDetached)) refillAndStage(capacity);
      else stage(capacity);
    }
    if (ready(range.pending)) {
      retire(range.mesh);
      range.mesh = range.pending;
      range.revision++;
      range.mesh.count = 0;
      range.pending = null;
      range.capacity = range.mesh.maxInstanceCount ?? range.mesh.instanceMatrix.count;
      range.publishMatrices = range.mesh[surfaceStream]?.publishPoses
        || createBufferPublisher(range.mesh.instanceMatrix);
      range.publishColors = range.pulse ? createBufferPublisher(range.mesh.instanceColor) : null;
    }
    return ready(range.mesh) ? range.capacity : 0;
  };

  range.publish = (count) => {
    const mesh = range.mesh;
    if (!mesh) return;
    const stream = mesh[surfaceStream];
    if (mesh.count !== count) {
      mesh.userData.instanceCountChanged = true;
      mesh.count = count;
    }
    if (mesh.isBatchedMesh && stream.count !== count) {
      for (let i = count; i < stream.count; i++) mesh.setVisibleAt(i, false);
      stream.count = count;
    }
    if (mesh.visible !== (count > 0)) mesh.visible = count > 0;
    if (count && range.finishStart < range.finishEnd) {
      const publish = stream?.publish ?? range.publishColors;
      publish(range.finishStart, range.finishEnd - range.finishStart);
    }
    if (count && range.poseStart < range.poseEnd) {
      range.publishMatrices(range.poseStart, range.poseEnd - range.poseStart);
    }
    range.poseStart = range.finishStart = Infinity;
    range.poseEnd = range.finishEnd = 0;
  };

  range.dispose = () => {
    refill = null;
    retire(range.pending);
    retire(range.mesh);
    range.mesh = range.pending = null;
    range.publishMatrices = range.publishColors = null;
    range.active = false;
    range.capacity = range.retryAt = 0;
    range.rows.length = 0;
    // A range-local lease has no scene to retain idle entries for reuse.
    if (ownsLease) lease.dispose();
  };
  return range;
}
const rangeAdmission = Symbol('crowdAdmission');

// ---------------------------------------------------------------------------------------------
// Rock submission pool (folded in from asteroidInstancePool.js; the one instanced rock draw).
//
// Quality-preserving asteroid submission pool.
//
// The procedural asteroid builder still owns the exact geometry, PBR material, scale, rotation,
// shadows, entity root, and all valuable-ore detail children. This pool only replaces separate
// opaque submissions with compact InstancedMesh draws: untinted common-rock bodies group into
// the five displacement-variant chunks, while every other opaque body leaf (tinted, non-common,
// optic skins) lands in a keyed bucket bound to its exact shared (geometry, material) pair —
// as do the stamped detail children (ore veins, crystal shards, prism inclusions; never the
// translucent gas hull). A kind swap (optic diamond↔spent) releases + re-registers so records
// migrate to the swapped material's bucket.
// Renderer view culling is applied before compaction, avoiding sector-wide always-visible batches.
export const ASTEROID_INSTANCE_TYPE_ID = 'ast_common_rock';
export const ASTEROID_INSTANCE_VARIANT_COUNT = 5;
const INITIAL_CAPACITY = 64;
const INSTANCE_MATRIX_BYTES = 64;
const _viewProjection = new THREE.Matrix4();
const _shadowProjection = new THREE.Matrix4();
const _viewFrustum = new THREE.Frustum();
const _shadowFrustum = new THREE.Frustum();
const _worldSphere = new THREE.Sphere();
const rockPoseStamp = Symbol('rock pose');
const rockMotionPending = Symbol('rock motion pending');
const rockPoseChanged = Symbol('rock pose changed');
let rockPosePass = 0;
// Non-serialised back pointer. Cloning a scene must never clone a bucket or
// accidentally inherit another rock's pick identity.
const rockMember = new WeakMap();

function createVariantStats(variant) {
  return { variant, registered: 0, submitted: 0, capacity: 0, uploads: 0, reuses: 0 };
}

export function createAsteroidInstancePool(scene, options = {}) {
  const variants = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  const variantStats = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  for (let variant = 0; variant < ASTEROID_INSTANCE_VARIANT_COUNT; variant++) {
    variants[variant] = {
      variant,
      geometry: null,
      material: null,
      mesh: null,
      dynamicBufferOwner: null,
      retiring: null,
      capacity: 0,
      reservedCapacity: 0,
      records: [],
      submittedRecords: [],
      reclassify: true,
      releaseDirty: false,
      dirtyRecords: new Set(),
    };
    variantStats[variant] = createVariantStats(variant);
  }
  const pool = {
    scene,
    // A freshly created variant InstancedMesh carries a never-compiled instanced program. The
    // renderer's hook routes it through the admission latch so its first live draw is not a
    // synchronous link inside a presented pass.
    onMeshCreated: typeof options.onMeshCreated === 'function' ? options.onMeshCreated : null,
    onMeshRekick: typeof options.onMeshRekick === 'function' ? options.onMeshRekick : null,
    // Whether the owner can currently run the deferred depth-stage arm that restores a
    // withheld authored castShadow after the variant links. Read at mint time only.
    shadowStageGate: typeof options.shadowStageGate === 'function' ? options.shadowStageGate : null,
    variants,
    // Beyond the five fixed common-rock variant buckets, every other repeated asteroid leaf
    // (non-common bodies, tinted rocks, optic cells, and stamped detail children — veins,
    // crystal shards, prism inclusions) pools into buckets keyed by the exact shared
    // (geometry, material) object pair the factory hands it.
    keyed: new Map(),
    nextKeyedIndex: 0,
    byEntity: new Map(),
    // Detail records are 1:N per entity (`entityId#d<index>`); they stay out of byEntity so the
    // classified-record dirty check keeps comparing presentation rows to body records 1:1.
    byDetail: new Map(),
    // entityId -> Set<detailKey> index: a mass-depart evict burst used to scan the
    // whole byDetail map per released row.
    byDetailOwner: new Map(),
    // Authors that carry only stamped detail records (no asteroidInstanceBody base record).
    unbasedDetailOwners: new Set(),
    appearanceQueue: new Set(),
    motionDirty: false,
    _lastOriginX: 0,
    _lastOriginZ: 0,
    _presentedFeed: null,
    _retainMembership: false,
    _reuseRockWorld: true,
    stats: {
      registered: 0,
      registeredDetails: 0,
      submitted: 0,
      visibleBatches: 0,
      matrixUploads: 0,
      matrixReuses: 0,
      matrixEvaluations: 0,
      shadowMatrixUploads: 0,
      powerOfTwoRebuilds: 0,
      reservedRosterCount: 0,
      reservedCapacityCount: 0,
      variants: variantStats,
      keyed: [],
    },
    dirty: true,
    disposed: false,
    cameraState: {
      view: createCameraState(),
      shadow: createCameraState(),
    },
  };
  pool.dispose = () => disposeAsteroidInstancePool(pool);
  return pool;
}

export function collectAsteroidInstancePoolRoots(pool) {
  if (!pool || pool.disposed || !Array.isArray(pool.variants)) return [];
  const roots = [];
  for (const bucket of allBuckets(pool)) {
    // Dormant buckets are admission subjects too: count is still zero when the opening
    // cook runs, but the first activation is a real bloom-scene draw. The leaf/pooled
    // censuses decide what is drawable; hiding them here would defer exactly the
    // SF_CommonRockInstances_v* / SF_KeyedAsteroidInstances_* links they must warm.
    if (bucket && bucket.mesh) roots.push(bucket.mesh);
    // The outgoing batch bridging a growth is still a drawing pool root.
    const retiring = bucket && bucket.retiring && bucket.retiring.mesh;
    if (retiring) roots.push(retiring);
  }
  return roots;
}

function* allBuckets(pool) {
  for (const bucket of pool.variants) yield bucket;
  for (const bucket of pool.keyed.values()) yield bucket;
}

function markAsteroidRecordDirty(record) {
  if (!record || record.active === false || !record.bucket) return;
  const bucket = record.bucket;
  if (bucket.reclassify) return;
  bucket.dirtyRecords.add(record);
}

function markOwnerRecordsDirty(pool, entityId, fallbackRecord = null) {
  if (!pool || pool.disposed || entityId == null) return;
  const owned = pool.byEntity.get(entityId);
  if (owned?.record) markAsteroidRecordDirty(owned.record);
  else if (fallbackRecord) markAsteroidRecordDirty(fallbackRecord);
  const keys = pool.byDetailOwner.get(entityId);
  if (!keys) return;
  for (const key of keys) {
    const detail = pool.byDetail.get(key);
    if (detail?.record) markAsteroidRecordDirty(detail.record);
  }
}

function reclassifyEntityDetailBuckets(pool, entityId) {
  if (!pool || pool.disposed || entityId == null) return;
  const keys = pool.byDetailOwner.get(entityId);
  if (!keys) return;
  for (const key of keys) {
    const detail = pool.byDetail.get(key);
    if (!detail?.bucket) continue;
    detail.bucket.reclassify = true;
    detail.bucket.dirtyRecords.clear();
  }
}

function refreshClassifiedAsteroidDirty(pool, records, includeRenderDirty) {
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (!record) continue;
    if ((includeRenderDirty && record.renderDirty === true) || record.visibilityDirty === true) {
      markOwnerRecordsDirty(pool, record.id);
    }
    if (record.detailDirty === true) reclassifyEntityDetailBuckets(pool, record.id);
  }
}

function primaryTableRecord(pool, entityId, baseRecord) {
  if (baseRecord) return baseRecord;
  const keys = pool.byDetailOwner.get(entityId);
  if (!keys || keys.size === 0) return null;
  let first = null;
  for (const key of keys) {
    const owned = pool.byDetail.get(key);
    const record = owned?.record;
    if (!record) continue;
    if (!first) first = record;
    if (record.ownerRoot && record.ownerRoot[ROCK_APPEARANCE] === record) return record;
  }
  return first;
}

function createKeyedBucket(key, geometry, material, castShadow, receiveShadow, logicalKey) {
  return {
    variant: -1,
    key,
    logicalKey,
    geometry,
    material,
    castShadow: castShadow !== false,
    receiveShadow: receiveShadow !== false,
    mesh: null,
    dynamicBufferOwner: null,
    // Outgoing batch kept drawing while a grown replacement clears the admission latch.
    retiring: null,
    capacity: 0,
    reservedCapacity: 0,
    records: [],
    submittedRecords: [],
    reclassify: true,
    releaseDirty: false,
    dirtyRecords: new Set(),
    retiredOwnerCount: 0,
    stats: createVariantStats(logicalKey || key),
  };
}

function keyedBucketFor(pool, key, leaf) {
  let bucket = pool.keyed.get(key);
  if (!bucket) {
    bucket = createKeyedBucket(key, leaf.geometry, leaf.material, leaf.castShadow, leaf.receiveShadow, null);
    pool.keyed.set(key, bucket);
    pool.stats.keyed.push(bucket.stats);
  }
  return bucket;
}

function leafPoolKey(leaf) {
  const geometry = leaf && leaf.geometry;
  const material = leaf && leaf.material;
  return (geometry && material) ? `${geometry.uuid}|${material.uuid}` : null;
}

function adoptPoolLeaf(pool, entity, ownerRoot, leaf, detail) {
  const info = leaf && leaf.userData;
  if (!leaf || !info) return false;
  if (!leaf.geometry || !leaf.material || Array.isArray(leaf.material) || leaf.material.transparent) return false;

  let bucket = null;
  const isCommon = info.asteroidInstanceTypeId === ASTEROID_INSTANCE_TYPE_ID;
  if (!detail && isCommon) {
    const variant = info.asteroidInstanceVariant | 0;
    if (variant < 0 || variant >= ASTEROID_INSTANCE_VARIANT_COUNT) return false;
    bucket = pool.variants[variant];
    if (bucket.geometry && (bucket.geometry !== leaf.geometry || bucket.material !== leaf.material)) return false;
    bucket.geometry = leaf.geometry;
    bucket.material = leaf.material;
  } else {
    bucket = keyedBucketFor(pool, leafPoolKey(leaf), leaf);
  }
  ensureCapacity(pool, bucket, bucket.records.length + 1);
  if (!bucket.mesh) return false;

  // A LATER record landing in a bucket whose batch is still behind the admission latch
  // re-kicks that admission once (the renderer's rekick callback stamps flight urgency).
  // The creating registration does not — its kick is the onMeshCreated call ensureCapacity
  // just made — but a cook-warmed bucket still pending when the shell lifts, or a family
  // whose first live registration beat its ambient admission, otherwise bills every later
  // adoptee the remaining ambient FIFO wait (the rescue-rock cold-bucket blink).
  const hadRecords = bucket.records.length > 0;
  const record = { entityId: entity.id, generation: entity.occupantGeneration, ownerRoot, leaf,
    bucket, slot: -1, bridgeSlot: -1, detail: detail === true, active: true, inShadow: true,
    appearanceQueue: pool.appearanceQueue, frost: 0, poseFrame: -1 };
  if (!detail) pool.unbasedDetailOwners.delete(entity.id);
  else if (!pool.byEntity.has(entity.id)) pool.unbasedDetailOwners.add(entity.id);
  if (!detail || !ownerRoot[ROCK_APPEARANCE]) ownerRoot[ROCK_APPEARANCE] = record;
  rockMember.set(leaf, record);
  bucket.records.push(record);
  markAsteroidRecordDirty(record);
  const bucketMesh = bucket.mesh;
  if (hadRecords && bucketMesh && bucketMesh.userData
      && bucketMesh.userData.pipelinesPending === true
      && bucketMesh.userData.sfPoolAdoptRekick !== true
      && typeof pool.onMeshRekick === 'function') {
    bucketMesh.userData.sfPoolAdoptRekick = true;
    try { pool.onMeshRekick(bucketMesh); } catch (_) { /* admission must never break registration */ }
  }
  if (detail === true) {
    // The pool parks leaf.visible=false for the life of the record, so a LOD-hidden detail
    // leaf keeps its "would draw" state in poolLeafVisible (hlod writes it instead of visible).
    if (info.poolLeafVisible === undefined) info.poolLeafVisible = leaf.visible !== false;
    record.detailKey = `${entity.id}#${leaf.uuid}`;
    pool.byDetail.set(record.detailKey, { bucket, record });
    let ownerKeys = pool.byDetailOwner.get(entity.id);
    if (!ownerKeys) pool.byDetailOwner.set(entity.id, ownerKeys = new Set());
    ownerKeys.add(record.detailKey);
  } else {
    pool.byEntity.set(entity.id, { bucket, record });
  }
  // Defer hiding the source leaf to the sync that first submits its instance:
  // the bucket's count still excludes this record until then, so the leaf keeps
  // drawing directly across the adoption frame instead of blinking for the
  // presents between adoption and the next submission pass (the promotion-window
  // poolNotSubmitted blink, 2026-10-18 asteroid-appear probe). syncPoolBucket
  // re-hides every adopted leaf each pass before writing matrices.
  info.asteroidInstanceAdopted = true;
  return true;
}

export function registerAsteroidBaseLeaf(pool, entity, ownerRoot) {
  if (!pool || pool.disposed || !entity || !ownerRoot || entity.type !== 'asteroid') return false;
  const leaf = ownerRoot.userData && ownerRoot.userData.asteroidInstanceBody;
  const old = pool.byEntity.get(entity.id)?.record;
  if (old && (old.ownerRoot !== ownerRoot || old.generation !== entity.occupantGeneration || old.leaf !== leaf)) {
    releaseAsteroidInstancesForEntity(pool, entity.id, old.ownerRoot);
    if (old.ownerRoot === ownerRoot && old.generation !== entity.occupantGeneration) {
      setRockHitFlash(ownerRoot, 0);
      if (ownerRoot.userData.powerPlowRim) markPlowRim(ownerRoot, 0);
    }
  }
  const info = leaf && leaf.userData;
  if (!leaf || !info) return false;

  let adopted = false;
  if (!pool.byEntity.has(entity.id)) {
    adopted = adoptPoolLeaf(pool, entity, ownerRoot, leaf, false);
  }
  // Stamped detail children share geometry+material across every rock of their kind — each
  // pools into its own keyed chunk under an `entityId#leafUuid` detail record.
  if (typeof ownerRoot.traverse === 'function') {
    ownerRoot.traverse((child) => {
      const ud = child && child.userData;
      if (!ud || ud.asteroidInstanceDetail !== true || ud.asteroidInstanceAdopted === true) return;
      // A retired-bucket direct-draw fallback clears the adopted flag but keeps the record —
      // re-registration must not duplicate it.
      if (pool.byDetail.has(`${entity.id}#${child.uuid}`)) return;
      adoptPoolLeaf(pool, entity, ownerRoot, child, true);
    });
  }
  return adopted;
}

export function isBorrowedAsteroidInstanceResource(object) {
  const userData = object && object.userData;
  return !!(userData && (
    userData.borrowedGeometryMaterial
    || userData.asteroidInstancePool
    || userData.asteroidInstanceTypeId
    || userData.asteroidInstanceAdopted
    || userData.asteroidInstanceDetail
  ));
}

function releasePoolRecord(pool, bucket, record) {
  unbindAppearance(record);
  const index = bucket.records.indexOf(record);
  if (index >= 0) bucket.records.splice(index, 1);
  const bridge = bucket.retiring;
  if (bridge?.submittedRecords.delete(record)) {
    const slot = record.bridgeSlot;
    const last = bridge.instanceRecords.length - 1;
    if (slot < last) {
      bridge.instanceRecords[slot] = bridge.instanceRecords[last];
      bridge.instanceRecords[slot].bridgeSlot = slot;
      // The growth bridge is still drawn. Move the same owner's pose AND
      // appearance together when its predecessor releases a slot.
      for (let i = 0; i < 2; i++) {
        const attribute = i ? bridge.mesh.instanceColor : bridge.mesh.instanceMatrix;
        const stride = attribute.itemSize;
        attribute.array.copyWithin(slot * stride, last * stride, (last + 1) * stride);
        if (bridge.owner) markDynamicBufferItems(bridge.owner, i, slot);
        else attribute.needsUpdate = true;
      }
    }
    bridge.instanceRecords.pop();
    if (bridge.owner) commitDynamicBufferOwner(bridge.owner, last);
    else bridge.mesh.count = last;
    if (last === 0) bridge.mesh.visible = false;
  }
  const leaf = record.leaf;
  if (leaf) {
    rockMember.delete(leaf);
    const ud = leaf.userData;
    if (record.detail === true) {
      leaf.visible = !ud || ud.poolLeafVisible !== false;
      if (ud) delete ud.poolLeafVisible;
    } else {
      leaf.visible = true;
    }
    if (ud) ud.asteroidInstanceAdopted = false;
  }
  record.active = false;
  record.slot = -1;
  bucket.dirtyRecords.delete(record);
  bucket.releaseDirty = true;
}

function unbindAppearance(record) {
  if (record.ownerRoot[ROCK_APPEARANCE] !== record) return;
  record.appearanceQueue.delete(record);
  delete record.ownerRoot[ROCK_APPEARANCE];
}

export function releaseAsteroidInstancesForEntity(pool, entityId, ownerRoot = null) {
  if (!pool || pool.disposed) return false;
  let released = false;
  const owned = pool.byEntity.get(entityId);
  if (owned && (!ownerRoot || owned.record.ownerRoot === ownerRoot)) {
    releasePoolRecord(pool, owned.bucket, owned.record);
    pool.byEntity.delete(entityId);
    released = true;
  }
  const ownedKeys = pool.byDetailOwner.get(entityId);
  if (ownedKeys) {
    for (const key of ownedKeys) {
      const ownedDetail = pool.byDetail.get(key);
      if (!ownedDetail || (ownerRoot && ownedDetail.record.ownerRoot !== ownerRoot)) continue;
      ownedKeys.delete(key);
      releasePoolRecord(pool, ownedDetail.bucket, ownedDetail.record);
      pool.byDetail.delete(key);
      released = true;
    }
    if (!ownerRoot || ownedKeys.size === 0) pool.byDetailOwner.delete(entityId);
  }
  if (pool.byDetailOwner.has(entityId) && !pool.byEntity.has(entityId)) pool.unbasedDetailOwners.add(entityId);
  else if (!pool.byDetailOwner.has(entityId)) pool.unbasedDetailOwners.delete(entityId);
  return released;
}

/**
 * Move one entity's pool membership onto a reissued id. Same-sector save restores keep GPU
 * meshes while assigning fresh entity ids; the renderer rekeys its `_meshes` map and must rekey
 * this record with it — otherwise the adopted leaf's record is stranded under a dead id: every
 * release misses, the record keeps pinning ownerRoot+leaf, and the classified-record dirty check
 * misses every frame (forcing a full matrix reclassify). Only the entity id changes — the record
 * keeps the exact ownerRoot/leaf slot it already owns in its bucket.
 */
export function rekeyAsteroidInstanceEntity(pool, oldId, newId) {
  if (!pool || pool.disposed || oldId == null || newId == null || oldId === newId) return false;
  const owned = pool.byEntity.get(oldId);
  if (!owned) return false;
  pool.byEntity.delete(oldId);
  if (pool.byEntity.has(newId)) {
    // The new id already owns a different leaf's record — this one can never be reached through
    // its entity again. Splice it out like a release so it cannot pin its mesh tree forever,
    // and drop the orphaned entity's detail records alongside it.
    releasePoolRecord(pool, owned.bucket, owned.record);
    releaseEntityDetailRecords(pool, oldId);
    return false;
  }
  owned.record.entityId = newId;
  owned.record.poseFrame = -1;
  pool.byEntity.set(newId, owned);
  // Detail records ride the same entity id under their `oldId#leaf` composite keys.
  const ownedKeys = pool.byDetailOwner.get(oldId);
  if (ownedKeys) {
    pool.byDetailOwner.delete(oldId);
    let newKeys = pool.byDetailOwner.get(newId);
    if (!newKeys) pool.byDetailOwner.set(newId, newKeys = new Set());
    for (const key of ownedKeys) {
      const ownedDetail = pool.byDetail.get(key);
      if (!ownedDetail) continue;
      pool.byDetail.delete(key);
      ownedDetail.record.entityId = newId;
      ownedDetail.record.detailKey = `${newId}#${ownedDetail.record.leaf && ownedDetail.record.leaf.uuid}`;
      pool.byDetail.set(ownedDetail.record.detailKey, ownedDetail);
      newKeys.add(ownedDetail.record.detailKey);
    }
  }
  markOwnerRecordsDirty(pool, newId, owned.record);
  pool.unbasedDetailOwners.delete(oldId);
  pool.unbasedDetailOwners.delete(newId);
  return true;
}

function releaseEntityDetailRecords(pool, entityId) {
  const ownedKeys = pool.byDetailOwner.get(entityId);
  if (!ownedKeys) return;
  pool.byDetailOwner.delete(entityId);
  for (const key of ownedKeys) {
    const ownedDetail = pool.byDetail.get(key);
    if (!ownedDetail) continue;
    releasePoolRecord(pool, ownedDetail.bucket, ownedDetail.record);
    pool.byDetail.delete(key);
  }
  if (!pool.byEntity.has(entityId)) pool.unbasedDetailOwners.delete(entityId);
}

export function invalidateAsteroidInstancePool(pool, entityId = null) {
  if (!pool || pool.disposed) return false;
  if (entityId == null) {
    pool.dirty = true;
    return true;
  }
  // A single owner's root was posed outside the table (field rows, occluders):
  // mark only its records for pose/appearance reconciliation.
  let marked = false;
  const owned = pool.byEntity.get(entityId);
  if (owned?.record) {
    owned.record.ownerRoot[rockMotionPending] = true;
    markAsteroidRecordDirty(owned.record);
    marked = true;
  }
  const keys = pool.byDetailOwner.get(entityId);
  if (keys) {
    for (const key of keys) {
      const record = pool.byDetail.get(key)?.record;
      if (!record) continue;
      record.ownerRoot[rockMotionPending] = true;
      markAsteroidRecordDirty(record);
      marked = true;
    }
  }
  return marked;
}

export function submitAsteroidPose(pool, body, pose) {
  if (!composePoseOffset(body, pose)) return false;
  if (body.userData?.asteroidInstanceAdopted === true && pool) {
    const record = rockMember.get(body);
    if (record) {
      record.ownerRoot[rockMotionPending] = true;
      pool.motionDirty = true;
      markOwnerRecordsDirty(pool, record.entityId, record);
    } else invalidateAsteroidInstancePool(pool);
  }
  return true;
}

// Admission can change between presents with no camera or record mutation.
export function invalidateAsteroidInstanceAdmission(pool, mesh) {
  const data = mesh?.userData;
  if (!pool || pool.disposed || !data?.asteroidInstancePool || mesh.parent !== pool.scene) return false;
  const bucket = data.asteroidInstanceBucket || pool.variants[data.asteroidInstanceVariant | 0];
  if (bucket?.mesh !== mesh || bucket.records.length === 0) return false;
  bucket.reclassify = true;
  bucket.dirtyRecords.clear();
  return true;
}

// Origin rebase companion: every stored instanceMatrix is frame-local, so a
// quantum crossing shifts each stored translation by (dx,dz) — elements 12/14
// of each column-major 4x4. Translating the stored bytes plus one upload per
// bucket replaces the full updateWorldMatrix re-eval + per-record compare the
// invalidate path pays on the next sync; subsequent syncs then compare equal
// and write nothing.
export function translateAsteroidInstancePool(pool, dx, dz) {
  if (!pool || pool.disposed || (!dx && !dz)) return;
  for (const bucket of allBuckets(pool)) {
    translateRockBatch(bucket.mesh, bucket.dynamicBufferOwner, dx, dz);
    const bridge = bucket.retiring;
    if (bridge) translateRockBatch(bridge.mesh, bridge.owner, dx, dz);
    // A rebase moves every stored local translation; reclassify the field's buckets on the next sync.
    bucket.reclassify = true;
  }
}

function translateRockBatch(mesh, owner, dx, dz) {
  if (!mesh?.count || !mesh.instanceMatrix) return;
  const array = mesh.instanceMatrix.array;
  for (let offset = 0; offset < mesh.count * MAT; offset += MAT) {
    array[offset + 12] += dx;
    array[offset + 14] += dz;
  }
  if (owner) {
    markDynamicBufferItems(owner, 0, 0, mesh.count);
    commitDynamicBufferOwner(owner, mesh.count);
  } else mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Pre-size variant buckets so later registrations never trigger a capacity rebuild — a rebuild
 * allocates a fresh instanceMatrix buffer (a bufferData a fight would otherwise pay mid-round).
 * The reserve is remembered even when the bucket has no mesh yet, so the first create is born
 * at the roster size. Instance-matrix bytes (64 per slot) stay inside the residency ceiling.
 * @param {object} pool
 * @param {Array<number>} requiredByVariant - total records each variant may ever hold
 * @param {{rosterCount?: number, byteCeiling?: number}} [options]
 */
export function reserveAsteroidInstanceCapacity(pool, requiredByVariant, options = {}) {
  if (!pool || pool.disposed || !Array.isArray(requiredByVariant)) return false;
  const ceiling = Number(options.byteCeiling) > 0 ? Number(options.byteCeiling) : Number.POSITIVE_INFINITY;
  let byteBudget = ceiling;
  const rosterCount = Math.max(0, Math.trunc(Number(options.rosterCount) || 0));
  if (pool.stats) pool.stats.reservedRosterCount = rosterCount;
  let reservedCapacity = 0;
  let reserved = false;
  for (let variant = 0; variant < pool.variants.length; variant++) {
    const required = Math.max(0, Math.trunc(Number(requiredByVariant[variant]) || 0));
    if (required <= 0) continue;
    const bucket = pool.variants[variant];
    if (!bucket) continue;
    const affordable = Math.floor(byteBudget / INSTANCE_MATRIX_BYTES);
    const capped = Math.min(required, Math.max(0, affordable));
    if (capped <= 0) continue;
    bucket.reservedCapacity = Math.max(bucket.reservedCapacity | 0, capped);
    reservedCapacity += bucket.reservedCapacity;
    byteBudget -= capped * INSTANCE_MATRIX_BYTES;
    if (bucket.mesh && bucket.capacity < bucket.reservedCapacity) {
      ensureCapacity(pool, bucket, bucket.reservedCapacity);
    }
    reserved = true;
  }
  if (pool.stats) pool.stats.reservedCapacityCount = reservedCapacity;
  return reserved;
}

/**
 * Create (or rebind while empty) each variant's InstancedMesh chunk before flight. A chunk can
 * otherwise only appear on the first live registration of that variant — inside a presented
 * frame — where its fresh instanced program links and its buffers upload mid-round. Warming
 * behind the loading shell publishes the chunk so the first real rock of each variant is only a
 * matrix write.
 * @param {object} pool
 * @param {Array<{variant:number, geometry:object, material:object}>} resources - shared leaf
 *   geometry/material per variant (the exact objects registerAsteroidBaseLeaf binds)
 * @param {Array<number>} [requiredByVariant] - optional per-variant capacity floor (the cook's
 *   field census). A chunk created or rebound here must not come up short of it, and a rebind
 *   must never shrink a bucket the reserve pass already sized — either mistake hands the
 *   power-of-two rebuild (a fresh instanceMatrix bufferData) back to a live registration.
 */
export function warmAsteroidInstanceVariants(pool, resources, requiredByVariant) {
  if (!pool || pool.disposed || !Array.isArray(resources)) return 0;
  let warmed = 0;
  for (const res of resources) {
    const variant = res && (res.variant | 0);
    const bucket = variant >= 0 && variant < pool.variants.length ? pool.variants[variant] : null;
    if (!bucket || !res.geometry || !res.material) continue;
    // A live bucket's bound resources are authoritative — records already draw through the
    // chunk built from them. Only an empty bucket may rebind (e.g. a warm landed before the
    // rock surface library decoded and the leaf material was re-skinned in place). Exception:
    // a bucket that bound a BARE rock material before the library decoded must follow the
    // reskin even with records — upgradeBareRockMaterials already rebound every registered
    // leaf's material object to this exact resource, so the bucket reference is the stale one.
    // Without it the chunk keeps drawing the mapless variant and its depth program links cold
    // the first time the shadow camera covers a pooled rock in flight (Asteroid_368 NOVEL).
    const boundBare = bucket.material && bucket.material.userData
      && bucket.material.userData.spacefaceBareRock;
    if (bucket.records.length > 0 && !(boundBare && bucket.geometry === res.geometry)) continue;
    if (bucket.mesh && bucket.geometry === res.geometry && bucket.material === res.material) continue;
    bucket.geometry = res.geometry;
    // Decoded mapped materials may replace a live bare-material batch during the existing
    // cook. Patch this exact material before that cook admits its mapped shader variant.
    installPlowRimMaterial(res.material);
    bucket.material = res.material;
    if (bucket.records.length > 0) {
      // Live chunk: swap the material in place — the instanceMatrix buffer and committed
      // record slots are untouched, so no rebuild or fresh bufferData is needed.
      if (bucket.mesh) bucket.mesh.material = res.material;
      warmed += 1;
      continue;
    }
    // Create/rebind at the larger of the bucket's current capacity and the field census —
    // never below either: a bare 1 would shrink a reserved (or previously grown) empty bucket
    // back to the 64 default and return its next growth rebuild to a mid-round registration.
    const censusFloor = Array.isArray(requiredByVariant)
      ? Math.max(0, Math.trunc(Number(requiredByVariant[variant]) || 0)) : 0;
    ensureCapacity(pool, bucket, Math.max(1, bucket.capacity | 0, censusFloor), bucket.mesh != null);
    if (bucket.mesh) warmed += 1;
  }
  return warmed;
}

/**
 * Adoptable-leaf census feeding warmAsteroidInstanceKeys: walk each root for its body leaf
 * (root.userData.asteroidInstanceBody) and stamped detail children — the same leaves
 * registerAsteroidBaseLeaf would adopt — and return one warm resource per unique
 * (geometry, material) pair. Prepared authored roots and held live builds carry decoded
 * asteroid leaves outside asteroidPoolWarmResources' procedural table; pre-publishing a
 * chunk per pair keeps the first live registration from minting an instanced program
 * inside the fight (the +28 s keyed-bucket link).
 */
export function collectAsteroidInstancePoolLeafResources(roots) {
  const resources = [];
  const seen = new Set();
  const push = (leaf) => {
    const geometry = leaf && leaf.geometry;
    const material = leaf && leaf.material;
    // Mirrors adoptPoolLeaf's poolable gate: no multi-material or transparent leaves.
    if (!geometry || !material || Array.isArray(material) || material.transparent) return;
    const key = `${geometry.uuid}|${material.uuid}`;
    if (seen.has(key)) return;
    seen.add(key);
    resources.push({
      key, geometry, material,
      castShadow: leaf.castShadow,
      receiveShadow: leaf.receiveShadow,
    });
  };
  for (const root of Array.isArray(roots) ? roots : [roots]) {
    if (!root) continue;
    push(root.userData && root.userData.asteroidInstanceBody);
    if (typeof root.traverse === 'function') {
      root.traverse((child) => {
        const ud = child && child.userData;
        if (ud && ud.asteroidInstanceDetail === true) push(child);
      });
    }
  }
  return resources;
}

/**
 * Keyed-bucket counterpart of warmAsteroidInstanceVariants: publish one InstancedMesh per
 * shared (geometry, material) pair a non-common body or stamped detail child can register
 * with — valuable-ore bodies, optic cell skins, veins, crystal shards and prism inclusions —
 * so their chunk and its instanced program exist before the first live registration rather
 * than linking inside a presented frame.
 * @param {object} pool
 * @param {Array<{key:string, geometry:object, material:object, castShadow?:boolean, receiveShadow?:boolean}>} resources
 * @param {Map<string, number>} [requiredByKey] - optional per-logical-key capacity floor
 */
export function warmAsteroidInstanceKeys(pool, resources, requiredByKey) {
  if (!pool || pool.disposed || !Array.isArray(resources)) return 0;
  let warmed = 0;
  for (const res of resources) {
    if (!res || !res.geometry || !res.material) continue;
    const key = `${res.geometry.uuid}|${res.material.uuid}`;
    const logical = res.key || key;
    const floor = requiredByKey
      ? Math.max(0, Math.trunc(Number(typeof requiredByKey.get === 'function' ? requiredByKey.get(logical) : requiredByKey[logical]) || 0))
      : 0;
    let bucket = pool.keyed.get(key);
    if (!bucket) {
      bucket = createKeyedBucket(key, res.geometry, res.material, res.castShadow, res.receiveShadow, res.key || key);
      pool.keyed.set(key, bucket);
      pool.stats.keyed.push(bucket.stats);
    } else if (bucket.mesh && bucket.capacity >= Math.max(1, floor)) {
      // Bound resources are authoritative — an identical re-warm is a no-op, not a rebuild.
      continue;
    }
    ensureCapacity(pool, bucket, Math.max(1, bucket.capacity | 0, floor), bucket.mesh != null);
    if (bucket.mesh) warmed += 1;
  }
  return warmed;
}

export function syncAsteroidInstancePool(pool, options = {}) {
  if (!pool || pool.disposed) return null;
  if (!pool.cameraState) return null;
  const classifiedRecords = Array.isArray(options.records) ? options.records : null;
  const hasClassifications = classifiedRecords !== null && classifiedRecords.every(
    (record) => record && typeof record.renderDirty === 'boolean');
  const viewCameraDirty = cameraStateChanged(options.camera, pool.cameraState.view);
  const shadowCameraDirty = cameraStateChanged(options.shadowCamera, pool.cameraState.shadow);
  const cameraDirty = viewCameraDirty || shadowCameraDirty;
  const origin = options.origin;
  const originX = origin && Number.isFinite(origin.x) ? origin.x : 0;
  const originZ = origin && Number.isFinite(origin.z) ? origin.z : 0;
  const originChanged = pool._lastOriginX !== originX || pool._lastOriginZ !== originZ;
  pool._lastOriginX = originX;
  pool._lastOriginZ = originZ;

  let classifiedDirty = false;
  let broadReclassify = false;
  let legacyPoseRefresh = false;
  const recordsDirty = options.recordsDirty;
  if (recordsDirty === true) {
    if (classifiedRecords !== null && hasClassifications) {
      // Dense physics/presentation dirtiness tells us something changed; the per-record
      // classifications and table samples say which records did. Never walk untouched buckets.
      classifiedDirty = true;
      refreshClassifiedAsteroidDirty(pool, classifiedRecords, true);
      if (pool.unbasedDetailOwners.size) {
        for (const entityId of pool.unbasedDetailOwners) markOwnerRecordsDirty(pool, entityId);
      }
    } else {
      classifiedDirty = true;
      broadReclassify = true;
    }
  } else if (recordsDirty === false) {
    classifiedDirty = false;
    if (classifiedRecords !== null && hasClassifications) {
      refreshClassifiedAsteroidDirty(pool, classifiedRecords, false);
    }
  } else if (classifiedRecords) {
    classifiedDirty = hasDirtyClassifiedRecord(classifiedRecords, pool);
    if (classifiedDirty) broadReclassify = true;
  } else {
    classifiedDirty = true;
    broadReclassify = true;
  }
  if (options.poseDirty === true && !Array.isArray(options.records)) legacyPoseRefresh = true;
  // Moving either camera changes membership, never the rocks' world transforms.
  pool._reuseRockWorld = !pool.dirty && !classifiedDirty && !originChanged;
  const retainMembership = pool._reuseRockWorld && !cameraDirty;
  const globalReclassify = broadReclassify || pool.dirty || cameraDirty || originChanged || legacyPoseRefresh;
  const stats = pool.stats;
  stats.registered = pool.byEntity.size;
  stats.registeredDetails = pool.byDetail.size;
  stats.matrixUploads = 0;
  stats.matrixReuses = 0;
  stats.matrixEvaluations = 0;
  stats.shadowMatrixUploads = 0;

  let anyBucketWork = globalReclassify || pool.motionDirty;
  if (!anyBucketWork) {
    for (const bucket of allBuckets(pool)) {
      if (bucket.reclassify || bucket.releaseDirty || bucket.dirtyRecords.size > 0 || bucket.retiring) {
        anyBucketWork = true;
        break;
      }
    }
  }
  if (!anyBucketWork) {
    if (pool.appearanceQueue.size) flushRockAppearance(pool);
    stats.matrixReuses = stats.visibleBatches;
    for (let variant = 0; variant < pool.variants.length; variant++) {
      const variantStats = stats.variants[variant];
      variantStats.uploads = 0;
      variantStats.reuses = variantStats.submitted > 0 ? 1 : 0;
    }
    for (const bucketStats of stats.keyed) {
      bucketStats.uploads = 0;
      bucketStats.reuses = bucketStats.submitted > 0 ? 1 : 0;
    }
    return stats;
  }

  // The render table feeds the rock poses (presented()); the pool writes the root pose itself.
  pool._presentedFeed = typeof options.presented === 'function' && options.origin ? options : null;
  pool._retainMembership = retainMembership;
  const viewFrustumReady = prepareFrustum(options.camera, _viewProjection, _viewFrustum);
  const shadowFrustumReady = prepareFrustum(options.shadowCamera, _shadowProjection, _shadowFrustum);
  rockPosePass++;
  stats.submitted = 0;
  stats.visibleBatches = 0;

  let retiring = false;
  for (let variant = 0; variant < pool.variants.length; variant++) {
    const bucket = pool.variants[variant];
    syncPoolBucket(pool, bucket, stats.variants[variant], viewFrustumReady, shadowFrustumReady, globalReclassify);
    if (settleRetiringBucketMesh(pool, bucket)) retiring = true;
  }
  for (const bucket of pool.keyed.values()) {
    syncPoolBucket(pool, bucket, bucket.stats, viewFrustumReady, shadowFrustumReady, globalReclassify);
    if (settleRetiringBucketMesh(pool, bucket)) retiring = true;
  }
  if (pool.appearanceQueue.size) flushRockAppearance(pool);
  // A bucket bridging a growth stays off the static fast path so the settle check runs each
  // sync; the outgoing batch is released the frame its replacement clears the admission latch.
  pool.dirty = retiring;
  pool.motionDirty = false;
  pool.appearanceQueue.clear();
  return stats;
}

// Longest an outgoing batch may bridge a pending replacement. The latch normally clears in a
// few presents; this only bounds a replacement whose admission never settles.
const RETIRING_BATCH_MAX_SYNCS = 300;

function poolBatchDrawReady(mesh) {
  const data = mesh && mesh.userData;
  if (!mesh || !data || data.pipelinesPending === true) return false;
  // The admission latch clears even on a failed compile/touch path. Only the accepted-admission
  // receipt proves the instanced batch can be submitted; without it source leaves must keep drawing.
  if (data.sfPoolAdmissionLatched === true && data.sfAdmittedOnce !== true) return false;
  return true;
}

/**
 * Release a bucket's outgoing batch once its replacement is drawable (pipelinesPending cleared by
 * the admission latch and the accepted-admission receipt stamped) or the bridge has run its course.
 * Returns true while still bridging.
 */
function settleRetiringBucketMesh(pool, bucket) {
  const retiring = bucket.retiring;
  if (!retiring) return false;
  const next = bucket.mesh;
  const nextPending = !poolBatchDrawReady(next);
  retiring.frames += 1;
  // Hold the bridge only while an admission is actually in flight. A latch that cleared
  // without the accepted-admission receipt has nothing left to wait for.
  const nextLatched = next?.userData?.pipelinesPending === true;
  if (nextPending && nextLatched && retiring.frames < RETIRING_BATCH_MAX_SYNCS) return true;
  // Cap hit with the replacement still latched: releasing blind lands the
  // family-wide blink exactly when the admission lane is wedged — the defect
  // this bridge exists to prevent. Re-kick the admission once (the lane
  // dedupes a live request) and run one more window; a lane that truly never
  // settles still releases at the second cap.
  if (nextPending && retiring.rekick !== true && typeof pool.onMeshCreated === 'function') {
    retiring.rekick = true;
    retiring.frames = 0;
    try { pool.onMeshCreated(next); } catch (_) { /* admission must never break the sync pass */ }
    return true;
  }
  bucket.retiring = null;
  disposeOwnedInstanceMesh(retiring.mesh, retiring.owner, pool.scene);
  if (nextPending && next) {
    // Same-sync handoff to the source leaves: the bridge is gone and the replacement cannot draw.
    drawPendingBucketLeaves(bucket);
    next.visible = false;
    for (let index = 0; index < bucket.submittedRecords.length; index++) {
      const record = bucket.submittedRecords[index];
      if (record) record.slot = -1;
    }
    bucket.submittedRecords.length = 0;
    bucket.reclassify = true;
  }
  return false;
}

// The pool is the one owner of a rock root's x, z and heading once the render table has posed it:
// the presentation pass never writes a pool rock's root, and the pose is read here, at the drawn
// moment, from presented(). A rock with no table row yet keeps the ordinary mesh pose.
const _rockPose = { x: 0, z: 0, rot: 0 };
const _rockBlend = { x: 0, z: 0, yaw: 0 };

/**
 * Where the render table draws a pool rock, in frame-local units, or null when the pool does not own
 * its pose (not registered, or no table row). The presentation pass classifies view and band from this,
 * not from the root transform, so a hidden rock wakes when its table pose enters view.
 */
export function readAsteroidTablePosition(pool, presented, origin, entityId, y, out, frame) {
  if (!pool || pool.disposed || typeof presented !== 'function' || !origin) return null;
  const record = pool.byEntity.get(entityId)?.record;
  if (!record && !pool.byDetailOwner.has(entityId)) return null;
  const pose = presented(entityId, _rockPose);
  if (!pose) {
    // The mesh can move independently until this row returns, even at the same table pose.
    const sampled = primaryTableRecord(pool, entityId, record);
    if (sampled) sampled.poseFrame = -1;
    return null;
  }
  // Store the raw sample on the existing member for this one frame. Classification
  // already resolved the displayed pose. Submission applies the current origin.
  if (frame > 0) {
    const sampled = record || primaryTableRecord(pool, entityId, null);
    if (sampled) {
      const moved = sampled.poseFrame <= 0
        || sampled.x !== pose.x || sampled.z !== pose.z || sampled.rot !== pose.rot;
      sampled.poseFrame = frame;
      sampled.x = pose.x; sampled.z = pose.z; sampled.rot = pose.rot;
      if (moved) markOwnerRecordsDirty(pool, entityId, sampled);
    }
  }
  out.set(pose.x - (Number.isFinite(origin.x) ? origin.x : 0), y, pose.z - (Number.isFinite(origin.z) ? origin.z : 0));
  return out;
}

function poseRootFromTable(feed, record) {
  if (!feed) return false;
  const {entityId, ownerRoot: root} = record;
  const primary = record.detail ? root[ROCK_APPEARANCE] : record;
  const pose = feed.poseFrame > 0 && primary?.poseFrame === feed.poseFrame
    ? primary : feed.presented(entityId, _rockPose);
  if (!pose) return false;
  const origin = feed.origin;
  let gx = pose.x;
  let gz = pose.z;
  let yaw = -pose.rot;
  // The same correction heal the ordinary pose path ran: a snapshot correction slides, never snaps.
  if (typeof feed.blend === 'function') {
    const healed = feed.blend(entityId, gx, gz, yaw, _rockBlend);
    if (healed) { gx = healed.x; gz = healed.z; yaw = healed.yaw; }
  }
  const x = gx - (Number.isFinite(origin.x) ? origin.x : 0);
  const z = gz - (Number.isFinite(origin.z) ? origin.z : 0);
  if (root.position.x !== x || root.position.z !== z || root.rotation.y !== yaw) {
    root.position.x = x;
    root.position.z = z;
    root.rotation.y = yaw;
    if (root.matrixAutoUpdate === false) root.updateMatrix();
    // Classification ran before submission. Remember only the axes we just wrote
    // so the next frame still detects an external move, scale or visibility change.
    const classified = feed.recordById?.get(entityId);
    if (classified?.mesh === root) {
      classified.x = x;
      classified.z = z;
      classified.ry = yaw;
    }
    return true;
  }
  return false;
}

// A bucket that is not drawing instanced still draws its source leaves under their roots, so the pool
// poses every root of the bucket from the table (the presentation pass leaves pool rocks alone).
function poseBucketRootsFromTable(pool, bucket) {
  const feed = pool._presentedFeed;
  if (!feed) return;
  for (let i = 0; i < bucket.records.length; i++) {
    const record = bucket.records[i];
    const root = record.ownerRoot;
    if (root && poseRootFromTable(feed, record)) root[rockMotionPending] = true;
  }
}

// The existing instance color carries three independent signals. Negative
// green/blue distinguish effects from authored pigment, with white neutral.
function writeRockAppearance(mesh, owner, slot, record) {
  const colors = mesh.instanceColor;
  if (!colors) return false;
  const root = record.ownerRoot;
  const strength = Number(root.userData.powerPlowRim) || 0;
  const red = Math.fround(1 + strength);
  const flash = root.userData.rockHitFlash;
  const green = flash > 0 ? Math.fround(-1 - flash) : 1;
  const frost = record.detail ? root[ROCK_APPEARANCE]?.frost : record.frost;
  const blue = frost > 0 && mesh.material.userData.powerPlowRimInstalled ? Math.fround(-1 - frost) : 1;
  if (colors.getX(slot) === red && colors.getY(slot) === green && colors.getZ(slot) === blue) return false;
  markDynamicBufferItems(owner, 1, slot);
  colors.setXYZ(slot, red, green, blue);
  if (!owner) colors.needsUpdate = true;
  return true;
}

function updateDrawnAppearance(record, bridgeOnly, touchedOwners) {
  const { bucket, slot, bridgeSlot } = record;
  const bridge = bucket.retiring;
  if (bridge && bridge.instanceRecords[bridgeSlot] === record) {
    if (writeRockAppearance(bridge.mesh, bridge.owner, bridgeSlot, record) && bridge.owner) {
      if (touchedOwners) touchedOwners.add(bridge.owner);
      else commitDynamicBufferOwner(bridge.owner, bridge.mesh.count);
    }
  } else if (!bridgeOnly && bucket.submittedRecords[slot] === record) {
    const owner = bucket.dynamicBufferOwner;
    if (writeRockAppearance(bucket.mesh, owner, slot, record) && owner) {
      if (touchedOwners) touchedOwners.add(owner);
      else commitDynamicBufferOwner(owner, bucket.mesh.count);
    }
  }
}

// One commit per touched owner per flush, not one per record: the marks are
// already per-slot (writeRockAppearance skips unchanged colours), and no
// publication can interleave this synchronous loop.
const _appearanceTouchedOwners = new Set();
function flushRockAppearance(pool, bridgeOnly = false) {
  try {
    for (const record of pool.appearanceQueue) {
      if (!record.detail) updateDrawnAppearance(record, bridgeOnly, _appearanceTouchedOwners);
      const keys = pool.byDetailOwner.get(record.entityId);
      if (keys) for (const key of keys) {
        const detail = pool.byDetail.get(key)?.record;
        if (detail) updateDrawnAppearance(detail, bridgeOnly, _appearanceTouchedOwners);
      }
    }
  } finally {
    for (const owner of _appearanceTouchedOwners) commitDynamicBufferOwner(owner, owner.mesh.count);
    _appearanceTouchedOwners.clear();
    pool.appearanceQueue.clear();
  }
}

const _slotCompaction = { matrixDirty: false, shadowDirty: false };

// Remove one record from a bucket's committed slot list and shift the later slots down,
// carrying each moved record's matrix and appearance together with its reverse identity.
// Submission order is pinned by the pool's consumers, so the tail really moves; the whole
// tail now travels as one typed-array memmove with one dirty span per attribute instead
// of a 16-component loop and one mark per record.
function removeSubmittedAsteroidSlot(bucket, dynamicBufferOwner, record, shadowFrustumReady, state) {
  const submittedRecords = bucket.submittedRecords;
  const slot = record.slot;
  const last = submittedRecords.length - 1;
  if (slot < 0 || slot > last || submittedRecords[slot] !== record) {
    record.slot = -1;
    return;
  }
  if (slot < last) {
    const mesh = bucket.mesh;
    const movedCount = last - slot;
    mesh.instanceMatrix.array.copyWithin(slot * MAT, (slot + 1) * MAT, (last + 1) * MAT);
    if (dynamicBufferOwner) markDynamicBufferItems(dynamicBufferOwner, 0, slot, movedCount);
    const colorAttribute = mesh.instanceColor;
    if (colorAttribute) {
      colorAttribute.array.copyWithin(slot * 3, (slot + 1) * 3, (last + 1) * 3);
      if (dynamicBufferOwner) markDynamicBufferItems(dynamicBufferOwner, 1, slot, movedCount);
      else colorAttribute.needsUpdate = true;
    }
    for (let index = slot; index < last; index++) {
      const moved = submittedRecords[index + 1];
      moved.slot = index;
      submittedRecords[index] = moved;
      if (moved.inShadow !== false || !shadowFrustumReady) state.shadowDirty = true;
    }
    state.matrixDirty = true;
  }
  submittedRecords.pop();
  record.slot = -1;
}

function syncPoolBucket(pool, bucket, variantStats, viewFrustumReady, shadowFrustumReady, globalReclassify) {
  const stats = pool.stats;
  variantStats.registered = bucket.records.length;
  variantStats.submitted = 0;
  variantStats.capacity = bucket.capacity;
  variantStats.uploads = 0;
  variantStats.reuses = 0;
  if (!bucket.mesh) { poseBucketRootsFromTable(pool, bucket); return; }

  // A batch still behind the admission latch cannot draw its records — the
  // instanced variant is linking. With no retiring batch bridging them either,
  // keep the source leaves drawing directly: hiding an adopted leaf for a chunk
  // that issues no GL call is the first-of-family cold-bucket blink (the rescue
  // rock's 106 ms programUnready window, 2026-10-19 probe). Submission and the
  // leaf hide stay one pass — the first sync after the latch clears writes
  // matrices and re-hides every leaf, so the handoff stays blinkless. A leaf
  // whose own program is still cold is hidden by the unready walk exactly as an
  // unadopted leaf would be, so this never widens a miss.
  const replacementPending = !poolBatchDrawReady(bucket.mesh);
  const bridgedRecords = replacementPending ? bucket.retiring?.submittedRecords : null;
  if (replacementPending && !bucket.retiring) {
    poseBucketRootsFromTable(pool, bucket);
    drawPendingBucketLeaves(bucket);
    bucket.mesh.visible = false;
    for (let index = 0; index < bucket.submittedRecords.length; index++) {
      const record = bucket.submittedRecords[index];
      if (record) record.slot = -1;
    }
    bucket.submittedRecords.length = 0;
    bucket.reclassify = true;
    bucket.dirtyRecords.clear();
    bucket.releaseDirty = false;
    return;
  }

  let submitted = 0;
  let matrixDirty = false;
  let shadowDirty = false;
  if (bucket.dynamicBufferOwner && bucket.dynamicBufferOwner.invalid
    && !recoverRetiredBucket(pool, bucket, variantStats)) {
    // Out of rebuilds: the rocks still exist, so they are drawn one by one. Never nothing.
    poseBucketRootsFromTable(pool, bucket);
    drawBucketLeavesDirectly(bucket);
    variantStats.submitted = 0;
    return;
  }
  const dynamicBufferOwner = bucket.dynamicBufferOwner;
  if (replacementPending) bucket.reclassify = true;
  const localReclassify = bucket.reclassify;
  const reclassify = globalReclassify || localReclassify;
  if (!reclassify && !bucket.releaseDirty && bucket.dirtyRecords.size === 0) {
    // Stable bucket: retain every rock slot untouched and skip pose/slot reconciliation.
    submitted = bucket.submittedRecords.length;
    variantStats.submitted = submitted;
    stats.submitted += submitted;
    if (submitted > 0) {
      stats.matrixReuses++;
      variantStats.reuses++;
      stats.visibleBatches++;
    }
    return;
  }
  assertDynamicBufferOwnerWritable(dynamicBufferOwner);
  const matrixArray = bucket.mesh.instanceMatrix.array;
  if (reclassify) {
    // Reclassify the bucket when view/light frusta, origin, detail visibility, rebuild,
    // replacement or bucket membership moved: rebuild slots from the live records.
    const retained = pool._retainMembership && !localReclassify;
    for (let index = 0; index < bucket.records.length; index++) {
      const record = bucket.records[index];
      if (record.active === false) { record.slot = -1; continue; }
      const root = record.ownerRoot;
      const leaf = record.leaf;
      if (!root || !leaf) continue;
      const previous = record.slot;
      record.slot = -1;
      // The old batch covers only the records in its last published matrices.
      // Keep newcomers and previously culled records on the ordinary leaf draw path.
      leaf.visible = !!bridgedRecords && !bridgedRecords.has(record)
        && (record.detail !== true || leaf.userData?.poolLeafVisible !== false);
      // A LOD-hidden detail leaf (hlod parks it via poolLeafVisible, not visible) submits
      // nothing while the hide holds.
      if (record.detail === true && leaf.userData && leaf.userData.poolLeafVisible === false) continue;
      if (!root.parent || root.visible === false) continue;
      // Per-record leaf.updateWorldMatrix(true, false) re-walks the whole ancestor chain for every
      // record — updateWorldMatrix has no dirty gate. One refresh per root covers its leaves too.
      if (root[rockPoseStamp] !== rockPosePass) {
        const moved = poseRootFromTable(pool._presentedFeed, record);
        root[rockPoseChanged] = moved || root[rockMotionPending] || !pool._reuseRockWorld
          || root[rockPoseStamp] !== rockPosePass - 1;
        root[rockPoseStamp] = rockPosePass;
        root[rockMotionPending] = false;
        if (root[rockPoseChanged]) root.updateWorldMatrix(true, true);
      }
      const sameSlot = !root[rockPoseChanged] && previous === submitted
        && bucket.submittedRecords[submitted] === record;
      if (retained && !root[rockPoseChanged] && previous < 0) continue;
      // With no live shadow ortho the upload cannot move a readable texel anyway, so records
      // stay shadow-relevant whenever the shadow frustum was not tested.
      let recordInShadow = true;
      const classify = !retained || !sameSlot;
      if (classify && (viewFrustumReady || shadowFrustumReady)) {
        const geometry = leaf.geometry;
        if (!geometry || !geometry.attributes || !geometry.attributes.position) continue;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        if (!geometry.boundingSphere) continue;
        const localSphere = geometry.boundingSphere;
        _worldSphere.center.copy(localSphere.center).applyMatrix4(leaf.matrixWorld);
        _worldSphere.radius = localSphere.radius * leaf.matrixWorld.getMaxScaleOnAxis();
        const inView = viewFrustumReady && _viewFrustum.intersectsSphere(_worldSphere);
        const inShadow = shadowFrustumReady && _shadowFrustum.intersectsSphere(_worldSphere);
        if (!inView && !inShadow) continue;
        recordInShadow = !shadowFrustumReady || inShadow;
      } else if (classify && root.userData.asteroidInstanceViewCulled) {
        continue;
      }
      if (classify) {
        stats.matrixEvaluations++;
        record.inShadow = recordInShadow;
      }
      // A pan still tests both frusta. Only a moved rock or a compacted slot
      // needs a fresh transform and colour in the upload buffer.
      if (sameSlot) {
        if (pool.appearanceQueue.size && pool.appearanceQueue.has(root[ROCK_APPEARANCE])) {
          writeRockAppearance(bucket.mesh, dynamicBufferOwner, submitted, record);
        }
        record.slot = submitted++;
        continue;
      }
      const elements = leaf.matrixWorld.elements;
      const offset = submitted * 16;
      let slotDirty = false;
      for (let component = 0; component < 16; component++) {
        const value = Math.fround(elements[component]);
        if (matrixArray[offset + component] !== value) {
          if (!slotDirty) {
            markDynamicBufferItems(dynamicBufferOwner, 0, submitted);
            slotDirty = true;
            matrixDirty = true;
            if (recordInShadow) shadowDirty = true;
          }
          matrixArray[offset + component] = value;
        }
      }
      writeRockAppearance(bucket.mesh, dynamicBufferOwner, submitted, record);
      record.slot = submitted;
      bucket.submittedRecords[submitted] = record;
      submitted++;
    }
    bucket.reclassify = false;
    bucket.dirtyRecords.clear();
    bucket.releaseDirty = false;
  } else {
    // View, light frustum, origin and membership are stable: process only the dirty records.
    submitted = bucket.submittedRecords.length;
    if (bucket.releaseDirty) {
      // Order-preserving compaction (submission order is a pinned contract),
      // with each contiguous moved run travelling as one memmove and one
      // dirty span instead of a component loop and a mark per record. A run
      // ends where the destination offset changes (after a released slot);
      // destinations always trail sources, so a run never clobbers a row a
      // later run still has to read.
      const count = bucket.submittedRecords.length;
      const colorAttribute = bucket.mesh.instanceColor;
      const colorArray = colorAttribute ? colorAttribute.array : null;
      let write = 0;
      let runDest = 0, runSrc = 0, runCount = 0;
      let colorMoved = false;
      const flushRun = () => {
        if (!runCount) return;
        matrixArray.copyWithin(runDest * MAT, runSrc * MAT, (runSrc + runCount) * MAT);
        if (dynamicBufferOwner) markDynamicBufferItems(dynamicBufferOwner, 0, runDest, runCount);
        if (colorArray) {
          colorArray.copyWithin(runDest * 3, runSrc * 3, (runSrc + runCount) * 3);
          if (dynamicBufferOwner) markDynamicBufferItems(dynamicBufferOwner, 1, runDest, runCount);
          else colorMoved = true;
        }
        runCount = 0;
      };
      for (let read = 0; read < count; read++) {
        const record = bucket.submittedRecords[read];
        if (!record || record.active === false || record.bucket !== bucket) {
          if (record && record.bucket === bucket) record.slot = -1;
          continue;
        }
        if (write !== read) {
          if (runCount && runDest + runCount === write && runSrc + runCount === read) runCount++;
          else {
            flushRun();
            runDest = write;
            runSrc = read;
            runCount = 1;
          }
          record.slot = write;
          bucket.submittedRecords[write] = record;
          matrixDirty = true;
          if (record.inShadow !== false || !shadowFrustumReady) shadowDirty = true;
        }
        write++;
      }
      flushRun();
      // Ownerless scenes upload the whole colour array on the next bind whenever
      // its version passes the cached one (updateRanges stays empty here), so
      // one bump for the compaction uploads identical bytes to one per run.
      if (colorMoved) colorAttribute.needsUpdate = true;
      bucket.submittedRecords.length = write;
      submitted = write;
      bucket.releaseDirty = false;
    }
    if (bucket.dirtyRecords.size) {
      for (const record of bucket.dirtyRecords) {
        if (!record || record.active === false || record.bucket !== bucket) continue;
        const root = record.ownerRoot;
        const leaf = record.leaf;
        if (!root || !leaf) continue;
        leaf.visible = false;
        if (record.detail === true && leaf.userData && leaf.userData.poolLeafVisible === false) {
          if (record.slot >= 0 && bucket.submittedRecords[record.slot] === record) {
            _slotCompaction.matrixDirty = false;
            _slotCompaction.shadowDirty = false;
            removeSubmittedAsteroidSlot(bucket, dynamicBufferOwner, record, shadowFrustumReady, _slotCompaction);
            if (_slotCompaction.matrixDirty) matrixDirty = true;
            if (_slotCompaction.shadowDirty) shadowDirty = true;
            submitted = bucket.submittedRecords.length;
          }
          continue;
        }
        if (!root.parent || root.visible === false) {
          if (record.slot >= 0 && bucket.submittedRecords[record.slot] === record) {
            _slotCompaction.matrixDirty = false;
            _slotCompaction.shadowDirty = false;
            removeSubmittedAsteroidSlot(bucket, dynamicBufferOwner, record, shadowFrustumReady, _slotCompaction);
            if (_slotCompaction.matrixDirty) matrixDirty = true;
            if (_slotCompaction.shadowDirty) shadowDirty = true;
            submitted = bucket.submittedRecords.length;
          }
          continue;
        }
        if (root[rockPoseStamp] !== rockPosePass) {
          const moved = poseRootFromTable(pool._presentedFeed, record);
          root[rockPoseChanged] = moved || root[rockMotionPending] || !pool._reuseRockWorld
            || root[rockPoseStamp] !== rockPosePass - 1;
          root[rockPoseStamp] = rockPosePass;
          root[rockMotionPending] = false;
          if (root[rockPoseChanged]) root.updateWorldMatrix(true, true);
        }
        let recordInShadow = true;
        let eligible = true;
        if (viewFrustumReady || shadowFrustumReady) {
          const geometry = leaf.geometry;
          if (!geometry || !geometry.attributes || !geometry.attributes.position) eligible = false;
          else {
            if (!geometry.boundingSphere) geometry.computeBoundingSphere();
            if (!geometry.boundingSphere) eligible = false;
            else {
              const localSphere = geometry.boundingSphere;
              _worldSphere.center.copy(localSphere.center).applyMatrix4(leaf.matrixWorld);
              _worldSphere.radius = localSphere.radius * leaf.matrixWorld.getMaxScaleOnAxis();
              const inView = viewFrustumReady && _viewFrustum.intersectsSphere(_worldSphere);
              const inShadow = shadowFrustumReady && _shadowFrustum.intersectsSphere(_worldSphere);
              if (!inView && !inShadow) eligible = false;
              recordInShadow = !shadowFrustumReady || inShadow;
            }
          }
        } else if (root.userData.asteroidInstanceViewCulled) {
          eligible = false;
        }
        if (!eligible) {
          if (record.slot >= 0 && bucket.submittedRecords[record.slot] === record) {
            _slotCompaction.matrixDirty = false;
            _slotCompaction.shadowDirty = false;
            removeSubmittedAsteroidSlot(bucket, dynamicBufferOwner, record, shadowFrustumReady, _slotCompaction);
            if (_slotCompaction.matrixDirty) matrixDirty = true;
            if (_slotCompaction.shadowDirty) shadowDirty = true;
            submitted = bucket.submittedRecords.length;
          }
          continue;
        }
        stats.matrixEvaluations++;
        record.inShadow = recordInShadow;
        const slot = record.slot;
        const elements = leaf.matrixWorld.elements;
        if (slot >= 0 && slot < submitted && bucket.submittedRecords[slot] === record) {
          const offset = slot * 16;
          let slotDirty = false;
          for (let component = 0; component < 16; component++) {
            const value = Math.fround(elements[component]);
            if (matrixArray[offset + component] !== value) {
              if (!slotDirty) {
                markDynamicBufferItems(dynamicBufferOwner, 0, slot);
                slotDirty = true;
                matrixDirty = true;
                if (recordInShadow) shadowDirty = true;
              }
              matrixArray[offset + component] = value;
            }
          }
        } else {
          const offset = submitted * 16;
          for (let component = 0; component < 16; component++) {
            matrixArray[offset + component] = Math.fround(elements[component]);
          }
          if (dynamicBufferOwner) markDynamicBufferItems(dynamicBufferOwner, 0, submitted);
          matrixDirty = true;
          if (recordInShadow) shadowDirty = true;
          writeRockAppearance(bucket.mesh, dynamicBufferOwner, submitted, record);
          record.slot = submitted;
          bucket.submittedRecords[submitted] = record;
          submitted++;
        }
      }
      bucket.dirtyRecords.clear();
    }
  }

  const countChanged = bucket.mesh.count !== submitted;
  if (dynamicBufferOwner) commitDynamicBufferOwner(dynamicBufferOwner, submitted);
  else bucket.mesh.count = submitted;
  bucket.mesh.visible = submitted > 0
    && (!replacementPending || bucket.mesh.userData?.pipelinesPending === true);
  const uploadDirty = matrixDirty || (!dynamicBufferOwner && countChanged);
  if (uploadDirty) {
    if (!dynamicBufferOwner) bucket.mesh.instanceMatrix.needsUpdate = true;
    stats.matrixUploads++;
    variantStats.uploads++;
    if (shadowDirty) stats.shadowMatrixUploads++;
  } else if (submitted > 0) {
    stats.matrixReuses++;
    variantStats.reuses++;
  }
  variantStats.submitted = submitted;
  stats.submitted += submitted;
  if (submitted > 0) stats.visibleBatches++;
  bucket.submittedRecords.length = submitted;
}

export function resolveAsteroidInstanceEntityId(pool, object, instanceId) {
  if (!pool || pool.disposed || !object || !object.userData || !object.userData.asteroidInstancePool) return null;
  const bucket = object.userData.asteroidInstanceBucket
    || pool.variants[object.userData.asteroidInstanceVariant | 0];
  if (!bucket || !Number.isInteger(instanceId) || instanceId < 0) return null;
  const record = bucket.retiring?.mesh === object ? bucket.retiring.instanceRecords[instanceId]
    : bucket.mesh === object ? bucket.submittedRecords[instanceId] : null;
  if (!record) return null;
  const owned = record.detail ? pool.byDetail.get(record.detailKey) : pool.byEntity.get(record.entityId);
  return owned?.record === record ? record.entityId : null;
}

// Use the exact pose the player can see, including the outgoing draw during
// growth. A slot is only valid while its reverse mapping still names this life.
// undefined means an ordinary leaf. null means an owned but absent draw.
export function readAsteroidDraw(leaf, out) {
  const record = rockMember.get(leaf);
  if (!record) return undefined;
  if (leaf.visible !== false) {
    out.copy(leaf.matrixWorld);
    return record;
  }
  const { bucket, slot, bridgeSlot } = record;
  const bridge = bucket.retiring;
  const bridged = bridge && bridge.instanceRecords[bridgeSlot] === record;
  if (!bridged && bucket.submittedRecords[slot] !== record) return null;
  const mesh = bridged ? bridge.mesh : bucket.mesh;
  if (!mesh?.visible || !mesh.parent || !poolBatchDrawReady(mesh)) return null;
  mesh.getMatrixAt(bridged ? bridgeSlot : slot, out);
  return record;
}

// Read-only acceptance surface for diagnosing source-mesh/instance handoff stability. It identifies
// both ownership sides and the submitted slot without changing matrices, culling, or residency.
export function asteroidInstanceMembership(pool, entityId) {
  const owned = pool && !pool.disposed && pool.byEntity.get(entityId);
  if (!owned) return {
    entityId,
    registered: false,
    adopted: false,
    submitted: false,
    submittedIndex: -1,
  };
  const { bucket, record } = owned;
  const submittedIndex = bucket.submittedRecords[record.slot] === record ? record.slot : -1;
  return {
    entityId,
    registered: true,
    variant: bucket.variant,
    adopted: record.leaf?.userData?.asteroidInstanceAdopted === true,
    sourceRootUuid: record.ownerRoot?.uuid || null,
    sourceLeafUuid: record.leaf?.uuid || null,
    sourceGeometryUuid: record.leaf?.geometry?.uuid || null,
    sourceMaterialUuid: record.leaf?.material?.uuid || null,
    poolMeshUuid: bucket.mesh?.uuid || null,
    submitted: submittedIndex >= 0,
    submittedIndex,
  };
}

// Detail-only geology (the authored-skin path has no base asteroidInstanceBody) still draws
// through keyed instance records. Report those submissions separately from base membership.
export function asteroidInstanceDetailSubmission(pool, entityId) {
  const keys = pool && !pool.disposed && pool.byDetailOwner instanceof Map
    ? pool.byDetailOwner.get(entityId) : null;
  let registeredCount = 0;
  let submittedCount = 0;
  if (keys) {
    for (const key of keys) {
      const owned = pool.byDetail.get(key);
      if (!owned) continue;
      registeredCount += 1;
      if (owned.bucket.submittedRecords[owned.record.slot] === owned.record) submittedCount += 1;
    }
  }
  return {
    entityId,
    registered: registeredCount > 0,
    submitted: submittedCount > 0,
    registeredCount,
    submittedCount,
  };
}

export function clearAsteroidInstancePool(pool) {
  if (!pool || pool.disposed) return;
  for (const bucket of allBuckets(pool)) {
    for (const record of bucket.records) {
      unbindAppearance(record);
      record.active = false;
      record.slot = -1;
      const leaf = record.leaf;
      if (!leaf) continue;
      if (record.detail === true) {
        const ud = leaf.userData;
        leaf.visible = !ud || ud.poolLeafVisible !== false;
        if (ud) delete ud.poolLeafVisible;
      } else {
        leaf.visible = true;
      }
      rockMember.delete(leaf);
      if (leaf.userData) leaf.userData.asteroidInstanceAdopted = false;
    }
    bucket.records.length = 0;
    bucket.submittedRecords.length = 0;
    bucket.reclassify = true;
    bucket.releaseDirty = false;
    bucket.dirtyRecords.clear();
    if (bucket.mesh) {
      if (bucket.dynamicBufferOwner) commitDynamicBufferOwner(bucket.dynamicBufferOwner, 0);
      else bucket.mesh.count = 0;
      bucket.mesh.visible = false;
    }
    // A cleared pool draws nothing: the bridging batch goes with its records.
    if (bucket.retiring) {
      const retiring = bucket.retiring;
      bucket.retiring = null;
      disposeOwnedInstanceMesh(retiring.mesh, retiring.owner, pool.scene);
    }
  }
  pool.byEntity.clear();
  pool.byDetail.clear();
  pool.byDetailOwner.clear();
  pool.unbasedDetailOwners.clear();
  pool.dirty = true;
}

export function disposeAsteroidInstancePool(pool) {
  if (!pool || pool.disposed) return false;
  clearAsteroidInstancePool(pool);
  const scene = pool.scene;
  for (const bucket of allBuckets(pool)) {
    const mesh = bucket.mesh;
    if (mesh) disposeOwnedInstanceMesh(mesh, bucket.dynamicBufferOwner, scene);
    else if (bucket.dynamicBufferOwner) releaseDynamicBufferOwner(bucket.dynamicBufferOwner);
    bucket.dynamicBufferOwner = null;
    bucket.geometry = null;
    bucket.material = null;
    bucket.mesh = null;
    bucket.capacity = 0;
    bucket.records.length = 0;
    bucket.reclassify = true;
    bucket.releaseDirty = false;
    bucket.dirtyRecords.clear();
  }
  pool.keyed.clear();
  pool.byEntity.clear();
  pool.byDetail.clear();
  pool.byDetailOwner.clear();
  pool.unbasedDetailOwners.clear();
  pool.stats.registered = 0;
  pool.stats.registeredDetails = 0;
  pool.stats.submitted = 0;
  pool.stats.visibleBatches = 0;
  pool.stats.matrixUploads = 0;
  pool.stats.matrixReuses = 0;
  pool.stats.matrixEvaluations = 0;
  for (const variantStats of pool.stats.variants) {
    variantStats.registered = 0;
    variantStats.submitted = 0;
    variantStats.capacity = 0;
    variantStats.uploads = 0;
    variantStats.reuses = 0;
  }
  for (const keyedStats of pool.stats.keyed) {
    keyedStats.registered = 0;
    keyedStats.submitted = 0;
    keyedStats.capacity = 0;
    keyedStats.uploads = 0;
    keyedStats.reuses = 0;
  }
  pool.dirty = false;
  pool.disposed = true;
  pool.cameraState = null;
  pool.scene = null;
  return true;
}

export function getAsteroidInstancePoolDiagnostics(pool) {
  return pool ? pool.stats : null;
}

// A dynamic-buffer owner retires itself (and never un-retires) when it sees an upload it did not
// ask for, a version it did not write, or a throw inside a publish. The pool used to answer that
// by setting the variant's count to zero and hiding it — for the rest of the session. Every leaf
// in the bucket is already hidden in favour of the instanced draw, so one fifth of every common
// rock on screen vanished at once and never came back: "asteroids pop out of existence all the
// time." A retired owner is a bookkeeping fault, not a reason to stop drawing rocks.
const MAX_RETIRED_BUCKET_REBUILDS = 3;

function recoverRetiredBucket(pool, bucket, variantStats) {
  const retired = bucket.dynamicBufferOwner;
  bucket.retiredOwnerCount = (bucket.retiredOwnerCount | 0) + 1;
  if (variantStats) variantStats.retiredOwners = bucket.retiredOwnerCount;
  const reason = retired && retired.diagnostics && retired.diagnostics.lastError;
  if (bucket.retiredOwnerCount <= MAX_RETIRED_BUCKET_REBUILDS + 1 && typeof console !== 'undefined') {
    dedupWarn('asteroid-pool.variant-retire', `[asteroid-pool] variant ${bucket.variant} buffer owner retired (${reason || 'unknown'}); `
      + (bucket.retiredOwnerCount <= MAX_RETIRED_BUCKET_REBUILDS
        ? 'rebuilding the instanced batch'
        : 'drawing its rocks individually from now on'));
  }
  if (bucket.retiredOwnerCount > MAX_RETIRED_BUCKET_REBUILDS) {
    if (bucket.mesh) {
      bucket.mesh.count = 0;
      bucket.mesh.visible = false;
    }
    return false;
  }
  ensureCapacity(pool, bucket, Math.max(bucket.capacity | 0, bucket.records.length, 1), true);
  return !!bucket.mesh && !(bucket.dynamicBufferOwner && bucket.dynamicBufferOwner.invalid);
}

// The pending-batch counterpart of drawBucketLeavesDirectly: restores each record's
// would-draw leaf state for the latch window WITHOUT surrendering adoption — the
// detail path keeps asteroidInstanceAdopted so hlod keeps writing poolLeafVisible
// (the would-draw proxy) instead of stomping visible back, and the submit pass that
// clears the latch re-hides every leaf by the ordinary record loop.
function drawPendingBucketLeaves(bucket) {
  for (let index = 0; index < bucket.records.length; index++) {
    const record = bucket.records[index];
    const leaf = record && record.leaf;
    if (!leaf || !leaf.userData) continue;
    leaf.visible = record.detail === true
      ? leaf.userData.poolLeafVisible !== false
      : true;
  }
}

function drawBucketLeavesDirectly(bucket) {
  for (let index = 0; index < bucket.records.length; index++) {
    const record = bucket.records[index];
    const leaf = record && record.leaf;
    if (!leaf) continue;
    if (record.detail === true) {
      // A parked detail leaf draws directly again under its own hlod state: drop the
      // adoption flag once so projected-detail LOD writes `visible`, not the proxy field.
      // Guarded — hlod may already own `visible` on a repeat call and must not be stomped.
      const ud = leaf.userData;
      if (ud && ud.asteroidInstanceAdopted === true) {
        leaf.visible = ud.poolLeafVisible !== false;
        delete ud.poolLeafVisible;
        ud.asteroidInstanceAdopted = false;
      }
    } else {
      leaf.visible = true;
    }
  }
}

function ensureCapacity(pool, bucket, required, rebuild = false) {
  const need = Math.max(required | 0, bucket.reservedCapacity | 0);
  if (!rebuild && bucket.mesh && bucket.capacity >= need) return;
  const capacity = Math.max(INITIAL_CAPACITY, nextPowerOfTwo(Math.max(need, 1)));
  const previous = bucket.mesh;
  const previousCapacity = bucket.capacity | 0;
  const previousOwner = bucket.dynamicBufferOwner;
  const mesh = new THREE.InstancedMesh(bucket.geometry, bucket.material, capacity);
  const isVariantBucket = bucket.variant >= 0;
  if (!isVariantBucket && bucket.chunkIndex === undefined) {
    bucket.chunkIndex = pool.nextKeyedIndex++;
  }
  mesh.name = isVariantBucket
    ? `SF_CommonRockInstances_v${bucket.variant}`
    : `SF_KeyedAsteroidInstances_${bucket.chunkIndex}`;
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  // An authored-cast family first minted mid-session may never have entered the warm
  // census — minting the flag straight on cold-links its depth variant inside the first
  // presented shadow refresh. Mint withheld while a live depth-stage latch can queue the
  // variant's arm (the arm's restore lands the authored flag); pools with no latch —
  // previews, tests — keep the immediate authored mint.
  mesh.castShadow = bucket.castShadow !== false
    && !(pool.shadowStageGate && pool.shadowStageGate() === true);
  mesh.receiveShadow = bucket.receiveShadow !== false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // One per-body rim value in the existing instance-color ABI; the material removes the
  // encoded value from pigment and adds it only at grazing angles. No extra rock draw.
  installPlowRimMaterial(bucket.material);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.matrixAutoUpdate = false;
  mesh.userData.asteroidInstancePool = true;
  if (bucket.castShadow !== false) mesh.userData.sfPoolCastAuthored = true;
  if (isVariantBucket) mesh.userData.asteroidInstanceVariant = bucket.variant;
  else mesh.userData.asteroidInstanceBucket = bucket;
  mesh.userData.borrowedGeometryMaterial = true;
  stampOpeningSubmissionPackage(mesh, {
    schema: 'spaceface.asteroidInstancePoolProducer.v1',
    producer: 'asteroid-instance-pool',
    variant: bucket.variant,
    geometry: {
      type: bucket.geometry && bucket.geometry.type || 'BufferGeometry',
      attributes: Object.keys(bucket.geometry?.attributes || {}).sort().map((name) => {
        const attribute = bucket.geometry.attributes[name];
        return {
          name,
          itemSize: attribute && attribute.itemSize || 0,
          normalized: attribute && attribute.normalized === true,
        };
      }),
    },
    material: {
      type: bucket.material && bucket.material.type || 'Material',
      transparent: bucket.material && bucket.material.transparent === true,
      vertexColors: bucket.material && bucket.material.vertexColors === true,
    },
    instanceAbi: ['instanceMatrix', 'instanceColor'],
  }, {
    assetId: `asteroid-instance-pool-v${bucket.variant}`,
    producer: 'asteroid-instance-pool',
  });
  // A second growth can replace an unready batch. Its staged matrices never reached
  // the picture, so keep the existing drawable bridge and discard that batch.
  const keepExistingBridge = !rebuild && bucket.retiring
    && !poolBatchDrawReady(previous);
  if (bucket.retiring && !keepExistingBridge) {
    const stale = bucket.retiring;
    bucket.retiring = null;
    disposeOwnedInstanceMesh(stale.mesh, stale.owner, pool.scene);
  }
  if (previous) {
    // OWNER 2026-09-29 ("asteroids on screen blip gone and come back"): growing a bucket used to
    // dispose the drawing batch on the spot while its replacement sat hidden behind the
    // pipeline-admission latch (count 0, then bloom's unready-drawable hide) for however many
    // presents the compile → residency → touch chain took — every rock of that kind vanished
    // together and came back. Keep the outgoing batch drawing its last committed matrices until
    // the replacement clears the latch (settleRetiringBucketMesh, per sync), then release it.
    // A rebuild after a retired buffer owner has nothing drawable to keep; a pool without the
    // admission latch (tests, previews) shows the new batch immediately, so nothing to bridge.
    const keepDrawing = !rebuild && !keepExistingBridge
      && typeof pool.onMeshCreated === 'function'
      && poolBatchDrawReady(previous)
      && previous.visible === true
      && (previous.count | 0) > 0
      && previous.parent === pool.scene
      && !(previousOwner && previousOwner.invalid);
    if (keepDrawing) {
      const instanceRecords = bucket.submittedRecords.slice();
      for (let i = 0; i < instanceRecords.length; i++) instanceRecords[i].bridgeSlot = i;
      bucket.retiring = {
        mesh: previous, owner: previousOwner, frames: 0,
        instanceRecords, submittedRecords: new Set(instanceRecords),
      };
    } else {
      disposeOwnedInstanceMesh(previous, previousOwner, pool.scene);
    }
  }
  if (previous && capacity > previousCapacity && pool.stats) {
    pool.stats.powerOfTwoRebuilds = (pool.stats.powerOfTwoRebuilds | 0) + 1;
  }
  bucket.mesh = mesh;
  bucket.capacity = capacity;
  bucket.submittedRecords.length = 0;
  bucket.reclassify = true;
  bucket.releaseDirty = false;
  bucket.dirtyRecords.clear();
  if (pool.scene) {
    pool.scene.add(mesh);
    const notes = pool.scene.userData && pool.scene.userData.shadowMeshNotes;
    if (notes && typeof notes.added === 'function') notes.added(mesh);
  }
  // The instanced program variant this mesh needs has never been linked when the mesh is new:
  // without the admission latch its first visible draw links it inside the presented pass.
  if (typeof pool.onMeshCreated === 'function') {
    try { pool.onMeshCreated(mesh); } catch { /* admission must never break the sync pass */ }
    if (mesh.userData?.pipelinesPending === true) mesh.userData.sfPoolAdmissionLatched = true;
  }
  bucket.dynamicBufferOwner = registerDynamicBufferOwner(pool.scene, {
    id: isVariantBucket ? `common-rock-instances-v${bucket.variant}` : `keyed-asteroid-instances:${bucket.key}`,
    mesh,
    attributes: [
      { name: 'instanceMatrix', attribute: mesh.instanceMatrix },
      { name: 'instanceColor', attribute: mesh.instanceColor },
    ],
  });
}

function disposeOwnedInstanceMesh(mesh, dynamicBufferOwner, scene) {
  if (!mesh) return;
  // A replaced batch draws nothing from the moment it is replaced, whoever still holds a reference.
  mesh.count = 0;
  mesh.visible = false;
  // The pool creates instanceMatrix; source geometry/material belong to the borrowed leaf and
  // must never be disposed here. Release the dynamic callback owner before the attribute event.
  if (dynamicBufferOwner) releaseDynamicBufferOwner(dynamicBufferOwner);
  else if (mesh.instanceMatrix && typeof mesh.instanceMatrix.dispose === 'function') {
    mesh.instanceMatrix.dispose();
  }
  if (mesh.parent === scene) {
    scene.remove(mesh);
    const notes = scene.userData && scene.userData.shadowMeshNotes;
    if (notes && typeof notes.removed === 'function') notes.removed(mesh);
  }
  if (mesh.instanceMatrix && typeof mesh.instanceMatrix.dispose === 'function' && dynamicBufferOwner) {
    mesh.instanceMatrix.dispose();
  }
  // InstancedMesh.dispose() only dispatches the dispose event — borrowed source
  // geometry/material stay source-owned — but three's onInstancedMeshDispose reads
  // mesh.instanceMatrix unconditionally (WebGLAttributes.remove dereferences the
  // attribute before checking its cache entry). Dispose while attached, then clear.
  if (typeof mesh.dispose === 'function') mesh.dispose();
  mesh.instanceMatrix = null;
  mesh.geometry = null;
  mesh.material = null;
  if (mesh.userData) mesh.userData = {};
}

function nextPowerOfTwo(value) {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function prepareFrustum(camera, projection, frustum) {
  if (!camera || !camera.projectionMatrix || !camera.matrixWorldInverse) return false;
  // cameraStateChanged already refreshed Three's view and inverse together.
  if (!camera.isCamera) camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projection);
  return true;
}

// Chase follow damping moves the camera every frame by <<1 WU. Exact matrix equality
// marked cameraDirty continuously, forcing every registered rock through frustum +
// matrixWorld evaluate under prepareFrame → syncAsteroidInstancePool. Quantize
// translation to 0.25 WU and basis/projection to 1e-3 (same contract as authored
// instance cull #53) so quiet micro-moves reuse the static submission path; real
// pans/zooms still dirty. Soft-GPU fps not claimed.
const ASTEROID_CAMERA_CULL_POS_QUANT_WU = 0.25;
const ASTEROID_CAMERA_CULL_BASIS_EPS = 1e-3;
// Bench-only: force exact matrix compare (pre-quantize residual).
let _asteroidCameraCullExactCompare = false;
export function setAsteroidInstanceCameraCullExactCompare(enabled) {
  _asteroidCameraCullExactCompare = enabled === true;
  return _asteroidCameraCullExactCompare;
}
export function getAsteroidInstanceCameraCullExactCompare() {
  return _asteroidCameraCullExactCompare === true;
}

function quantizeAsteroidCullCameraValue(value, kind, matrixIndex = -1) {
  const n = Number(value) || 0;
  if (kind === 'pos') {
    return Math.round(n / ASTEROID_CAMERA_CULL_POS_QUANT_WU) * ASTEROID_CAMERA_CULL_POS_QUANT_WU;
  }
  if (kind === 'world' && (matrixIndex === 12 || matrixIndex === 13 || matrixIndex === 14)) {
    return Math.round(n / ASTEROID_CAMERA_CULL_POS_QUANT_WU) * ASTEROID_CAMERA_CULL_POS_QUANT_WU;
  }
  return Math.round(n / ASTEROID_CAMERA_CULL_BASIS_EPS) * ASTEROID_CAMERA_CULL_BASIS_EPS;
}

function createCameraState() {
  return { initialized: false, present: false, values: new Float64Array(45) };
}

function hasDirtyClassifiedRecord(records, pool) {
  if (records.length !== pool.byEntity.size) return true;
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (!record || record.renderDirty) return true;
    const root = record.mesh;
    const owned = pool.byEntity.get(record.id);
    if (!root || !root.parent || !owned || owned.record.ownerRoot !== root) return true;
  }
  return false;
}

function cameraStateChanged(camera, state) {
  const present = !!camera;
  let changed = !state.initialized || state.present !== present;
  state.initialized = true;
  state.present = present;
  if (!camera) return changed;
  if (typeof camera.updateWorldMatrix === 'function') camera.updateWorldMatrix(true, false);
  else if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
  const position = camera.position;
  const quaternion = camera.quaternion;
  const scale = camera.scale;
  const world = camera.matrixWorld && camera.matrixWorld.elements;
  const projection = camera.projectionMatrix && camera.projectionMatrix.elements;
  const values = state.values;
  const exact = _asteroidCameraCullExactCompare;
  for (let index = 0; index < 13; index++) {
    let raw = 0;
    switch (index) {
      case 0: raw = position ? position.x : 0; break;
      case 1: raw = position ? position.y : 0; break;
      case 2: raw = position ? position.z : 0; break;
      case 3: raw = quaternion ? quaternion.x : 0; break;
      case 4: raw = quaternion ? quaternion.y : 0; break;
      case 5: raw = quaternion ? quaternion.z : 0; break;
      case 6: raw = quaternion ? quaternion.w : 1; break;
      case 7: raw = scale ? scale.x : 1; break;
      case 8: raw = scale ? scale.y : 1; break;
      case 9: raw = scale ? scale.z : 1; break;
      case 10: raw = camera.near; break;
      case 11: raw = camera.far; break;
      case 12: raw = camera.zoom; break;
      default: break;
    }
    const kind = index <= 2 ? 'pos' : 'basis';
    const value = exact ? (Number(raw) || 0) : quantizeAsteroidCullCameraValue(raw, kind);
    if (values[index] !== value) changed = true;
    values[index] = value;
  }
  for (let index = 0; index < 16; index++) {
    const raw = world ? Number(world[index]) || 0 : 0;
    const value = exact ? raw : quantizeAsteroidCullCameraValue(raw, 'world', index);
    if (values[index + 13] !== value) changed = true;
    values[index + 13] = value;
  }
  for (let index = 0; index < 16; index++) {
    const raw = projection ? Number(projection[index]) || 0 : 0;
    const value = exact ? raw : quantizeAsteroidCullCameraValue(raw, 'basis');
    if (values[index + 29] !== value) changed = true;
    values[index + 29] = value;
  }
  return changed;
}
