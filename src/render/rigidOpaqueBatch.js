// Retained BatchedMesh admission for repeated rigid opaque authored leaves.
//
// The bounded default player cohort and explicit diagnostic cohorts share this admission path.
// Callers select the exact sources, provide a pipeline/residency preparation callback,
// and accept the batch only after that callback resolves. Until then the authored
// leaves remain visible and continue to use their ordinary material path. Once active, direct
// submission is suppressed with the source layer mask while the source Object3Ds remain visible
// and mesh-backed for clearance, picking, ownership masks, and other semantic readers.

import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { assertPackageGeometryRefillReady, isPackageGeometryDetached,
  rehydrateDetachedGeometries, retainPackageGeometryCpu } from './packageCpuDetach.js';
import { motionGroupIdFor } from '../contracts/motionBank.js';
import {
  isRigidOpaqueBatchMotionSafe,
  planRigidOpaqueBatchGroups,
  rigidOpaqueMaterialProgramKey,
} from './rigidOpaqueBatchPolicy.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { bindPlowRimDrawHandback, isPlowRimMarked, unbindPlowRimDrawHandback } from './forceLanguage/plowRim.js';

const EMPTY_ARRAY = Object.freeze([]);
// A staging snapshot can outlive its owner's synchronous retirement. Weak identity prevents
// the staging cleanup from putting a disposed batch back into the live scene.
const retiredRigidOpaqueMeshes = new WeakSet();
export function isRetiredRigidOpaqueBatch(mesh) {
  return !!mesh && retiredRigidOpaqueMeshes.has(mesh);
}
// A streamed world can add one authored root per frame while the player crosses a sector. Keep
// the already admitted cohort alive through that burst; additions remain on their direct path until
// this many consecutive syncs observe the same root set, at which point one bounded full rebuild
// can fold them in. Removals are handled immediately without rebuilding surviving instances.
export const RETAINED_BATCH_MEMBERSHIP_QUIET_FRAMES = 8;
// Source-state failures that only change what THIS leaf would draw can be demoted to a direct
// draw without invalidating the cohort's geometry/program. Everything else (geometry, reparent,
// render order, compile hooks, layer writers) still rolls the batch back.
const PER_ENTRY_FALLBACK_CHECKS = new Set([
  'uniforms-drift', 'color-drift', 'material-version', 'material-visibility',
  'cast-shadow', 'receive-shadow',
]);
const _sceneInverse = new THREE.Matrix4();
const _localMatrix = new THREE.Matrix4();
const _sourceColor = new THREE.Color(1, 1, 1);

// Material.version changes for shader recompilation, not ordinary live uniforms. A retained
// clone otherwise keeps cold emission/finish values after its real owner has changed them.
// Snapshot at admission; compare primitive values without allocation on the live sync path.
const MATERIAL_SCALARS = Object.freeze([
  'opacity', 'alphaTest', 'roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity',
  'aoMapIntensity', 'lightMapIntensity', 'bumpScale', 'normalMapType', 'displacementScale',
  'displacementBias', 'reflectivity', 'refractionRatio', 'shininess', 'clearcoat',
  'clearcoatRoughness', 'ior', 'iridescence', 'iridescenceIOR', 'sheen', 'sheenRoughness',
  'transmission', 'thickness', 'attenuationDistance', 'anisotropy', 'anisotropyRotation',
  'dispersion', 'specularIntensity', 'vertexColors', 'flatShading', 'fog', 'toneMapped',
  'dithering', 'alphaHash', 'alphaToCoverage', 'premultipliedAlpha', 'forceSinglePass',
  'wireframe', 'transparent', 'side', 'depthTest', 'depthWrite', 'colorWrite',
]);
const MATERIAL_VECTORS = Object.freeze([
  'emissive', 'specular', 'specularColor', 'normalScale', 'clearcoatNormalScale',
  'sheenColor', 'attenuationColor',
]);
const MATERIAL_TEXTURES = Object.freeze([
  'map', 'lightMap', 'aoMap', 'bumpMap', 'normalMap', 'displacementMap', 'emissiveMap',
  'metalnessMap', 'roughnessMap', 'alphaMap', 'envMap', 'anisotropyMap', 'clearcoatMap',
  'clearcoatNormalMap', 'clearcoatRoughnessMap', 'iridescenceMap', 'iridescenceThicknessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'specularMap', 'specularColorMap',
  'specularIntensityMap', 'transmissionMap', 'thicknessMap', 'gradientMap', 'matcap',
]);
const COMPONENTS = Object.freeze(['r', 'g', 'b', 'x', 'y', 'z', 'w']);
const SOURCE_PACKAGE_KEYS = Object.freeze([
  'flightRenderPackage', 'renderPackage', 'spacefaceRenderPackage', 'openingSubmissionPackage',
]);
const OPAQUE_BATCH_MAX_INSTANCES = 512;
const OPAQUE_BATCH_MAX_VERTS = 200000;
const OPAQUE_BATCH_MAX_INDICES = 400000;
const RIGID_OPAQUE_BATCH_PRODUCER = 'rigid-opaque-batch';

function captureUniformComponents(object) {
  return COMPONENTS.map(key => object?.[key]);
}

function uniformComponentsStable(values, object) {
  for (let i = 0; i < COMPONENTS.length; i++) {
    if (!Object.is(values[i], object?.[COMPONENTS[i]])) return false;
  }
  return true;
}

function captureMaterialUniforms(material) {
  const data = material.userData || {};
  return {
    scalars: MATERIAL_SCALARS.map(key => material[key]),
    vectors: MATERIAL_VECTORS.map(key => captureUniformComponents(material[key])),
    iridescenceRange: material.iridescenceThicknessRange?.slice() || null,
    textures: MATERIAL_TEXTURES.map(key => {
      const texture = material[key];
      // Preserve null versus undefined without recording transforms for an unused slot.
      if (texture == null) return texture;
      return { texture, repeat: captureUniformComponents(texture.repeat),
        offset: captureUniformComponents(texture.offset), center: captureUniformComponents(texture.center),
        rotation: texture.rotation };
    }),
    pigmentColor: data.spacefaceIllustratedPigment?.color,
    pigmentStrength: data.spacefaceIllustratedPigment?.strength,
    layoutKind: data.spacefaceHullLayout?.kind,
    layoutStrength: data.spacefaceHullLayout?.strength,
    layoutAccent: data.spacefaceHullLayout?.accent,
    layoutCenter: data.spacefaceHullLayout?.center?.slice() || null,
    layoutSize: data.spacefaceHullLayout?.size?.slice() || null,
  };
}

function uniformArrayStable(previous, current) {
  if (!previous) return current == null;
  if (!current || previous.length !== current.length) return false;
  for (let i = 0; i < previous.length; i++) if (!Object.is(previous[i], current[i])) return false;
  return true;
}

function materialUniformsStable(previous, material) {
  for (let i = 0; i < MATERIAL_SCALARS.length; i++) {
    if (!Object.is(previous.scalars[i], material[MATERIAL_SCALARS[i]])) return false;
  }
  for (let i = 0; i < MATERIAL_VECTORS.length; i++) {
    if (!uniformComponentsStable(previous.vectors[i], material[MATERIAL_VECTORS[i]])) return false;
  }
  if (!uniformArrayStable(previous.iridescenceRange, material.iridescenceThicknessRange)) return false;
  for (let i = 0; i < MATERIAL_TEXTURES.length; i++) {
    const record = previous.textures[i], texture = material[MATERIAL_TEXTURES[i]];
    if (record == null) {
      if (record !== texture) return false;
      continue;
    }
    if (record.texture !== texture || !Object.is(record.rotation, texture.rotation)
      || !uniformComponentsStable(record.repeat, texture.repeat)
      || !uniformComponentsStable(record.offset, texture.offset)
      || !uniformComponentsStable(record.center, texture.center)) return false;
  }
  const data = material.userData || EMPTY_ARRAY;
  const pigment = data.spacefaceIllustratedPigment, layout = data.spacefaceHullLayout;
  return Object.is(previous.pigmentColor, pigment?.color)
    && Object.is(previous.pigmentStrength, pigment?.strength)
    && Object.is(previous.layoutKind, layout?.kind)
    && Object.is(previous.layoutStrength, layout?.strength)
    && Object.is(previous.layoutAccent, layout?.accent)
    && uniformArrayStable(previous.layoutCenter, layout?.center)
    && uniformArrayStable(previous.layoutSize, layout?.size);
}

function defaultHookSafe(source) {
  return !!source
    && source.onBeforeRender === THREE.Object3D.prototype.onBeforeRender
    && source.onAfterRender === THREE.Object3D.prototype.onAfterRender
    && source.frustumCulled !== false;
}
function geometryCounts(geometry) {
  const position = geometry && geometry.getAttribute && geometry.getAttribute('position');
  if (!position || !Number.isFinite(position.count)) return null;
  const vertices = Math.max(0, position.count | 0);
  const index = geometry.index;
  const indices = index ? Math.max(0, index.count | 0) : vertices;
  if (vertices <= 0 || vertices > OPAQUE_BATCH_MAX_VERTS || indices > OPAQUE_BATCH_MAX_INDICES) return null;
  return { vertices, indices };
}

function geometryWithinBatchLimits(geometry) {
  const position = geometry && geometry.getAttribute && geometry.getAttribute('position');
  if (!position || !Number.isFinite(position.count)) return false;
  const vertices = position.count | 0;
  const index = geometry.index;
  const indices = index ? index.count | 0 : vertices;
  return vertices > 0 && vertices <= OPAQUE_BATCH_MAX_VERTS
    && indices >= 0 && indices <= OPAQUE_BATCH_MAX_INDICES;
}

function copyMaterialForBatch(source) {
  if (!source) return null;
  let material = source;
  if (typeof source.clone === 'function') {
    material = cloneMaterialPreservingShaderHooks(source);
    // cloneMaterialPreservingShaderHooks keeps own-property shader patches and settles the
    // canonical family key. Re-copying the source key here would restore Three's default raw
    // onBeforeCompile spelling for materials that never owned a custom key.
  }
  if (material && material.color && typeof material.color.setRGB === 'function'
      && source.vertexColors === true) {
    // With USE_COLOR enabled, the shader multiplies the per-instance color texture into the
    // source vertex colors. The shared batch material must not multiply every instance by the
    // first leaf's material albedo. Uniform-color groups keep their keyed material albedo and
    // never allocate a batching color texture, which would also enable the color multiplier.
    material.color.setRGB(1, 1, 1);
  }
  return material;
}

function colorFromMaterial(material, target = _sourceColor) {
  if (material && material.color && typeof target.copy === 'function') {
    target.copy(material.color);
    return target;
  }
  target.setRGB(1, 1, 1);
  return target;
}

function colorChanged(previous, color) {
  return !previous
    || previous[0] !== color.r
    || previous[1] !== color.g
    || previous[2] !== color.b;
}

function colorSnapshot(color) {
  return [color.r, color.g, color.b];
}

function makeGeometrySnapshot(geometry) {
  const attributes = geometry && geometry.attributes ? geometry.attributes : null;
  const rows = [];
  if (attributes) {
    for (const name of Object.keys(attributes).sort()) {
      const attr = attributes[name];
      rows.push({
        name,
        attr,
        version: attr && attr.version,
        count: attr && attr.count,
        itemSize: attr && attr.itemSize,
        normalized: attr && attr.normalized,
      });
    }
  }
  const index = geometry && geometry.index;
  const drawRange = geometry && geometry.drawRange;
  return {
    geometry,
    shared: false,
    attributes,
    version: geometry && geometry.version,
    rows,
    index,
    indexVersion: index && index.version,
    indexCount: index && index.count,
    drawStart: drawRange && drawRange.start,
    drawCount: drawRange && drawRange.count,
  };
}

function geometrySnapshotStable(snapshot, geometry, stability) {
  if (!snapshot || snapshot.geometry !== geometry) return false;
  if (!snapshot.shared) return geometryAttributesStable(snapshot, geometry);
  const cached = stability.get(snapshot);
  if (cached !== undefined) return cached;
  const stable = geometryAttributesStable(snapshot, geometry);
  stability.set(snapshot, stable);
  return stable;
}

function geometryAttributesStable(snapshot, geometry) {
  if (snapshot.version !== geometry?.version) return false;
  const index = geometry && geometry.index;
  if (snapshot.index !== index
      || snapshot.indexVersion !== (index && index.version)
      || snapshot.indexCount !== (index && index.count)) return false;
  const drawRange = geometry && geometry.drawRange;
  if (snapshot.drawStart !== (drawRange && drawRange.start)
      || snapshot.drawCount !== (drawRange && drawRange.count)) return false;
  const attributes = geometry && geometry.attributes;
  if (!attributes || attributes !== snapshot.attributes) return false;
  let attributeCount = 0;
  for (const _name in attributes) attributeCount += 1;
  if (attributeCount !== snapshot.rows.length) return false;
  for (const row of snapshot.rows) {
    const attr = attributes[row.name];
    if (!attr || attr !== row.attr
        || attr.version !== row.version
        || attr.count !== row.count
        || attr.itemSize !== row.itemSize
        || attr.normalized !== row.normalized) return false;
  }
  return true;
}

function relevantTagSnapshot(source) {
  const tags = source && source.userData && source.userData.spacefaceTags;
  return {
    damageRole: tags && tags.damageRole,
    motionGroup: tags && tags.motionGroup,
    canopy: !!(tags && tags.canopy),
    decal: !!(tags && tags.decal),
    plume: !!(tags && tags.plume),
    navLight: !!(tags && tags.navLight),
    fan: !!(tags && tags.fan),
  };
}

function currentTagsStable(snapshot, source) {
  const tags = source && source.userData && source.userData.spacefaceTags;
  return !!snapshot
    && snapshot.damageRole === (tags && tags.damageRole)
    && snapshot.motionGroup === (tags && tags.motionGroup)
    && snapshot.canopy === !!(tags && tags.canopy)
    && snapshot.decal === !!(tags && tags.decal)
    && snapshot.plume === !!(tags && tags.plume)
    && snapshot.navLight === !!(tags && tags.navLight)
    && snapshot.fan === !!(tags && tags.fan);
}

function ancestorVisibleAndAttached(source, scene) {
  let node = source;
  let visible = true;
  while (node) {
    if (node.visible === false) visible = false;
    if (node === scene) return visible;
    node = node.parent;
  }
  return false;
}

// One walk per retained entry per sync: the source's ancestor visibility (the same answer as
// ancestorVisibleAndAttached(source.parent, scene)) and proof that the source still hangs under
// its admitted root. null means the leaf left its root: a topology change, full rollback.
function retainedEntryVisibility(source, root, scene) {
  if (!source) return null;
  let underRoot = source === root;
  let visible = true;
  for (let node = source.parent; node; node = node.parent) {
    if (node === root) underRoot = true;
    if (node.visible === false) visible = false;
    if (node === scene) return underRoot ? visible : null;
  }
  return underRoot ? false : null;
}

function rootContainsSource(root, source) {
  let node = source;
  while (node) {
    if (node === root) return true;
    node = node.parent;
  }
  return false;
}

function rootForSource(source, roots) {
  for (const root of roots || EMPTY_ARRAY) {
    if (rootContainsSource(root, source)) return root;
  }
  return null;
}

function sourcePackageBoundary(source) {
  let boundary = null;
  for (let node = source; node; node = node.parent) {
    const data = node.userData || {};
    for (const key of SOURCE_PACKAGE_KEYS) {
      const packageInfo = data[key];
      if (!packageInfo || typeof packageInfo !== 'object') continue;
      const contentHash = packageInfo.contentHash || packageInfo.hash;
      if (!contentHash) continue;
      const verified = packageInfo.contentHashVerified === true
        || packageInfo.verified === true
        || data.contentHashVerified === true
        || /^[0-9a-f]{64}$/i.test(String(contentHash));
      boundary = { node, key, packageInfo, contentHash: String(contentHash), verified };
      break;
    }
    if (boundary) break;
  }
  if (!boundary || !boundary.verified) return null;

  const path = [];
  for (let node = source; node && node !== boundary.node; node = node.parent) {
    const parent = node.parent;
    const index = parent && parent.children ? parent.children.indexOf(node) : -1;
    if (index < 0) return null;
    path.push({ index, name: String(node.name || ''), type: String(node.type || '') });
  }
  if (source !== boundary.node && path.length === 0) return null;
  path.reverse();
  return {
    contentHash: boundary.contentHash,
    packageKey: boundary.key,
    packageSchema: String(boundary.packageInfo.schema || ''),
    assetId: String(boundary.packageInfo.assetId || boundary.packageInfo.id || ''),
    path,
    leaf: { name: String(source.name || ''), type: String(source.type || '') },
  };
}

function bufferAttributeRecipe(attribute) {
  if (!attribute) return null;
  const buffer = attribute.isInterleavedBufferAttribute ? attribute.data : attribute;
  return {
    itemSize: attribute.itemSize,
    normalized: attribute.normalized === true,
    count: attribute.count,
    version: attribute.version ?? buffer.version ?? 0,
    arrayType: buffer.array && buffer.array.constructor ? buffer.array.constructor.name : '',
    stride: attribute.isInterleavedBufferAttribute ? buffer.stride : null,
    offset: attribute.isInterleavedBufferAttribute ? attribute.offset : null,
  };
}

function geometryRecipe(geometry) {
  const attributes = {};
  for (const name of Object.keys(geometry && geometry.attributes || {}).sort()) {
    attributes[name] = bufferAttributeRecipe(geometry.attributes[name]);
  }
  const index = geometry && geometry.index;
  return {
    type: String(geometry && geometry.type || ''),
    attributes,
    index: bufferAttributeRecipe(index),
    groups: (geometry && geometry.groups || EMPTY_ARRAY).map(({ start, count, materialIndex }) => ({
      start, count, materialIndex,
    })),
    drawRange: geometry && geometry.drawRange
      ? { start: geometry.drawRange.start, count: geometry.drawRange.count }
      : null,
  };
}

function batchOpeningManifest(batch) {
  const instances = [];
  const sourcePackages = new Map();
  for (const entry of batch.entries) {
    const boundary = sourcePackageBoundary(entry.source);
    if (!boundary) return null;
    sourcePackages.set(boundary.contentHash, {
      contentHash: boundary.contentHash,
      packageKey: boundary.packageKey,
      packageSchema: boundary.packageSchema,
      assetId: boundary.assetId,
    });
    instances.push({
      sourcePackageHash: boundary.contentHash,
      sourcePath: boundary.path,
      sourceLeaf: boundary.leaf,
      geometry: geometryRecipe(entry.geometry),
      materialColor: entry.color.slice(),
      renderOrder: entry.renderOrder,
    });
  }
  instances.sort((a, b) => `${a.sourcePackageHash}:${JSON.stringify(a.sourcePath)}`
    .localeCompare(`${b.sourcePackageHash}:${JSON.stringify(b.sourcePath)}`));
  return {
    producer: RIGID_OPAQUE_BATCH_PRODUCER,
    sourcePackages: [...sourcePackages.values()].sort((a, b) => a.contentHash.localeCompare(b.contentHash)),
    instances,
    group: {
      lane: batch.lane,
      materialKey: batch.recipe.materialKey,
      geometryKey: batch.recipe.geometryKey,
      drawSemantics: {
        castShadow: batch.mesh.castShadow === true,
        receiveShadow: batch.mesh.receiveShadow === true,
      },
    },
  };
}

function publishBatchOpeningPackage(batch) {
  const manifest = batchOpeningManifest(batch);
  if (manifest) {
    stampOpeningSubmissionPackage(batch.mesh, manifest, {
      assetId: batch.mesh.name,
      producer: RIGID_OPAQUE_BATCH_PRODUCER,
      replace: true,
    });
  } else if (batch.mesh.userData.openingSubmissionPackage?.producer === RIGID_OPAQUE_BATCH_PRODUCER) {
    delete batch.mesh.userData.openingSubmissionPackage;
  }
}

function matrixChanged(previous, elements) {
  if (!previous || !elements) return true;
  for (let i = 0; i < 16; i++) if (previous[i] !== elements[i]) return true;
  return false;
}

function attestedMotionPivotForSource(source, options) {
  const ownsMotion = options && options.isAttestedRigidMotionOwner;
  if (typeof ownsMotion !== 'function') return null;
  try {
    if (ownsMotion(source, source) !== true) return null;
  } catch (_) {
    return null;
  }
  for (let node = source && source.parent; node; node = node.parent) {
    if (node.userData?.animated === true && motionGroupIdFor(node.name) !== null) return node;
  }
  return null;
}

function refreshMotionPivots(pivots) {
  if (!pivots || pivots.size === 0) return;
  try {
    // One pivot refresh composes its parent chain and descendants. Prefer the highest
    // attested pivot in a nested set so an owner subtree is walked once per batch sync.
    for (const pivot of pivots) {
      let covered = false;
      for (let parent = pivot.parent; parent; parent = parent.parent) {
        if (pivots.has(parent)) { covered = true; break; }
      }
      if (!covered) pivot.updateWorldMatrix(true, true);
    }
  } finally {
    pivots.clear();
  }
}

function refreshEntryMotionPivots(entries, scratch) {
  scratch.clear();
  for (const entry of entries || EMPTY_ARRAY) if (entry.motionPivot) scratch.add(entry.motionPivot);
  refreshMotionPivots(scratch);
}

function copyMatrix(previous, elements) {
  if (!previous || !elements) return;
  for (let i = 0; i < 16; i++) previous[i] = elements[i];
}

function rootsEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function disposeBatch(batch, scene) {
  if (!batch) return;
  const mesh = batch.mesh;
  if (mesh) {
    retiredRigidOpaqueMeshes.add(mesh);
    mesh.castShadow = false;
  }
  if (mesh && mesh.parent) {
    const notes = scene && scene.userData && scene.userData.shadowMeshNotes;
    if (notes && typeof notes.removed === 'function') {
      try { notes.removed(mesh); } catch (_) { /* diagnostics only */ }
    }
    mesh.removeFromParent();
  }
  try { mesh?.dispose?.(); } catch (_) { /* best effort */ }
  if (batch.ownedMaterial && batch.material && typeof batch.material.dispose === 'function') {
    try { batch.material.dispose(); } catch (_) { /* best effort */ }
  }
}

function hasLiveBatchDataTextures(batch) {
  const mesh = batch && batch.mesh;
  return mesh?.isBatchedMesh === true
    && mesh._matricesTexture?.image?.data != null
    && mesh._indirectTexture?.image?.data != null;
}

function createBatch(scene, source, lane, capacity) {
  const material = copyMaterialForBatch(source.material);
  if (!material) return null;
  let mesh;
  try {
    mesh = new THREE.BatchedMesh(
      capacity.maxInstances,
      capacity.maxVerts,
      capacity.maxIndices,
      material,
    );
  } catch (_) {
    if (material !== source.material) material.dispose?.();
    return null;
  }
  mesh.name = `SF_RigidOpaqueBatch_${lane}`;
  const laneParts = String(lane).split('|');
  mesh.castShadow = laneParts[0] === 'cast';
  mesh.receiveShadow = laneParts[1] === 'receive';
  mesh.frustumCulled = false;
  mesh.perObjectFrustumCulled = true;
  mesh.sortObjects = false;
  mesh.visible = false;
  mesh.userData.spacefaceRigidOpaqueBatch = true;
  mesh.userData.spacefaceRigidOpaqueBatchLane = lane;
  scene.add(mesh);
  const notes = scene.userData && scene.userData.shadowMeshNotes;
  if (notes && typeof notes.added === 'function') {
    try { notes.added(mesh); } catch (_) { /* diagnostics only */ }
  }
  return {
    mesh,
    material,
    ownedMaterial: material !== source.material,
    lane,
    geometryIds: new Map(),
    entries: [],
    visibleCount: 0,
  };
}

function buildCandidate(scene, plan, options) {
  const capacity = {
    maxInstances: Math.max(1, Math.min(OPAQUE_BATCH_MAX_INSTANCES,
      Math.floor(Number(options.maxInstances) || OPAQUE_BATCH_MAX_INSTANCES))),
    maxVerts: Math.max(1, Math.min(OPAQUE_BATCH_MAX_VERTS,
      Math.floor(Number(options.maxVerts) || OPAQUE_BATCH_MAX_VERTS))),
    maxIndices: Math.max(1, Math.min(OPAQUE_BATCH_MAX_INDICES,
      Math.floor(Number(options.maxIndices) || OPAQUE_BATCH_MAX_INDICES))),
  };
  const batches = [];
  const entries = [];
  const materialUniforms = new Map();
  const geometrySnapshots = new Map();
  const motionPivotBySource = options.motionPivotBySource;
  const motionPivots = options.motionPivots;
  motionPivotBySource.clear();
  motionPivots.clear();
  _sceneInverse.copy(scene.matrixWorld || _sceneInverse.identity()).invert();
  const destroy = () => {
    for (const batch of batches) disposeBatch(batch, scene);
    batches.length = 0;
    entries.length = 0;
  };

  try {
    for (const group of plan.groups) {
      for (const source of group.surfaces) {
        const pivot = attestedMotionPivotForSource(source, options);
        if (pivot) {
          motionPivotBySource.set(source, pivot);
          motionPivots.add(pivot);
        }
      }
    }
    refreshMotionPivots(motionPivots);
    for (const group of plan.groups) {
      let pendingSources = [];
      let pendingVerts = 0;
      let pendingIndices = 0;
      const flush = () => {
        if (pendingSources.length === 0) return;
        const batchCapacity = {
          maxInstances: pendingSources.length,
          maxVerts: Math.max(1, pendingVerts),
          maxIndices: Math.max(1, pendingIndices),
        };
        const batch = createBatch(scene, pendingSources[0], group.lane, batchCapacity);
        if (!batch) throw new Error('rigid-opaque-batch-create-failed');
        batch.recipe = { materialKey: group.materialKey, geometryKey: group.geometryKey };
        batches.push(batch);
        for (const source of pendingSources) {
          const geometryKey = source.geometry;
          let geometryId = batch.geometryIds.get(geometryKey);
          if (geometryId == null) {
            geometryId = batch.mesh.addGeometry(source.geometry);
            batch.geometryIds.set(geometryKey, geometryId);
          }
          const instanceId = batch.mesh.addInstance(geometryId);
          _localMatrix.multiplyMatrices(_sceneInverse, source.matrixWorld);
          batch.mesh.setMatrixAt(instanceId, _localMatrix);
          const color = colorFromMaterial(source.material);
          if (source.material?.vertexColors === true && typeof batch.mesh.setColorAt === 'function') {
            batch.mesh.setColorAt(instanceId, color);
          }
          if (!materialUniforms.has(source.material)) {
            materialUniforms.set(source.material, captureMaterialUniforms(source.material));
          }
          let geometrySnapshot = geometrySnapshots.get(source.geometry);
          if (geometrySnapshot) {
            geometrySnapshot.shared = true;
          } else {
            geometrySnapshot = makeGeometrySnapshot(source.geometry);
            geometrySnapshots.set(source.geometry, geometrySnapshot);
          }
          const entry = {
            source,
            motionPivot: motionPivotBySource.get(source) || null,
            root: rootForSource(source, options.roots),
            batch,
            instanceId,
            parent: source.parent,
            originalVisible: source.visible !== false,
            layerSuppressed: false,
            geometry: source.geometry,
            material: source.material,
            materialVisible: source.material ? source.material.visible !== false : false,
            materialVersion: source.material && source.material.version,
            materialUniforms: materialUniforms.get(source.material),
            vertexColors: source.material?.vertexColors === true,
            onBeforeCompile: source.material && source.material.onBeforeCompile,
            customProgramCacheKey: source.material && source.material.customProgramCacheKey,
            materialOnBeforeRender: source.material && source.material.onBeforeRender,
            materialOnAfterRender: source.material && source.material.onAfterRender,
            renderOrder: source.renderOrder,
            layersMask: source.layers && source.layers.mask,
            castShadow: source.castShadow === true,
            receiveShadow: source.receiveShadow === true,
            matrix: new Float64Array(16),
            color: colorSnapshot(color),
            geometrySnapshot,
            tags: relevantTagSnapshot(source),
            visible: true,
            removed: false,
          };
          copyMatrix(entry.matrix, _localMatrix.elements);
          batch.entries.push(entry);
          entries.push(entry);
        }
        publishBatchOpeningPackage(batch);
        pendingSources = [];
        pendingVerts = 0;
        pendingIndices = 0;
      };
      for (const source of group.surfaces) {
        const counts = geometryCounts(source.geometry);
        if (!counts) continue;
        const needsNew = pendingSources.length > 0 && (
          pendingSources.length >= capacity.maxInstances
          || pendingVerts + counts.vertices > capacity.maxVerts
          || pendingIndices + counts.indices > capacity.maxIndices
        );
        if (needsNew) flush();
        pendingSources.push(source);
        pendingVerts += counts.vertices;
        pendingIndices += counts.indices;
      }
      flush();
    }
  } catch (error) {
    destroy();
    throw error;
  } finally {
    motionPivotBySource.clear();
  }

  return { batches, entries, destroy };
}

function staticCheck(noteCheck, name, ok) {
  if (!ok && noteCheck) noteCheck(name);
  return ok;
}

function sourceStaticStateStable(entry, hidden = true, hookSafe = defaultHookSafe, noteMutableMaterial = null,
  stability, noteCheck = null, shadowDepthDisabled = false) {
  const source = entry.source;
  const material = source && source.material;
  const directSuppressed = hidden === true;
  const currentColor = material ? colorFromMaterial(material, _sourceColor) : null;
  let uniformsStable = false;
  if (material === entry.material) {
    uniformsStable = stability.materials.get(entry.materialUniforms);
    if (uniformsStable === undefined) {
      uniformsStable = materialUniformsStable(entry.materialUniforms, material);
      stability.materials.set(entry.materialUniforms, uniformsStable);
    }
  }
  if (material === entry.material && !uniformsStable && noteMutableMaterial) noteMutableMaterial(material);
  return staticCheck(noteCheck, 'no-source', !!source)
    && staticCheck(noteCheck, 'not-mesh', source.isMesh === true)
    && staticCheck(noteCheck, 'reparented', source.parent === entry.parent)
    // Keep source visibility and mesh identity canonical while active. The retained path removes
    // the direct draw through the layer mask instead; semantic consumers intentionally continue to
    // traverse this source for roofs, picking, and opaque ownership.
    && staticCheck(noteCheck, 'visible-flip', source.visible === entry.originalVisible)
    && staticCheck(noteCheck, 'geometry-swap', source.geometry === entry.geometry)
    && staticCheck(noteCheck, 'geometry-mutated', geometrySnapshotStable(entry.geometrySnapshot, source.geometry, stability.geometries))
    && staticCheck(noteCheck, 'material-swap', material === entry.material)
    && staticCheck(noteCheck, 'material-visibility', (material && material.visible !== false) === entry.materialVisible)
    && staticCheck(noteCheck, 'material-version', (material && material.version) === entry.materialVersion)
    && staticCheck(noteCheck, 'uniforms-drift', uniformsStable)
    // Non-vertex-colored materials read their cloned material.color directly in the batch
    // shader. A live color mutation cannot be repaired with setColorAt, so invalidate the
    // retained copy and let the normal admission path rebuild the keyed group.
    && staticCheck(noteCheck, 'color-drift', entry.vertexColors === true || !colorChanged(entry.color, currentColor))
    && staticCheck(noteCheck, 'compile-hook-swap', !material || material.onBeforeCompile === entry.onBeforeCompile)
    && staticCheck(noteCheck, 'before-render-swap', !material || material.onBeforeRender === entry.materialOnBeforeRender)
    && staticCheck(noteCheck, 'after-render-swap', !material || material.onAfterRender === entry.materialOnAfterRender)
    && staticCheck(noteCheck, 'render-order', source.renderOrder === entry.renderOrder)
    && staticCheck(noteCheck, 'layer-mask', source.layers && source.layers.mask === (directSuppressed ? 0 : entry.layersMask))
    && staticCheck(noteCheck, 'cast-shadow', shadowDepthDisabled || source.castShadow === entry.castShadow)
    && staticCheck(noteCheck, 'receive-shadow', shadowDepthDisabled || source.receiveShadow === entry.receiveShadow)
    && staticCheck(noteCheck, 'custom-depth', source.customDepthMaterial == null)
    && staticCheck(noteCheck, 'custom-distance', source.customDistanceMaterial == null)
    && staticCheck(noteCheck, 'morph-influences', source.morphTargetInfluences == null)
    && staticCheck(noteCheck, 'morph-dictionary', source.morphTargetDictionary == null)
    && staticCheck(noteCheck, 'render-hook', hookSafe(source))
    && staticCheck(noteCheck, 'tags', currentTagsStable(entry.tags, source))
    // Only a cache-key swap that passes every other guard can be isolated before commit.
    && staticCheck(noteCheck, 'cache-key-swap', !material || material.customProgramCacheKey === entry.customProgramCacheKey);
}

function restoreSourceLayer(entry) {
  if (!entry || !entry.source || entry.layerSuppressed !== true) return;
  if (entry.plowRimDrawHandback) {
    unbindPlowRimDrawHandback(entry.source, entry.plowRimDrawHandback);
    entry.plowRimDrawHandback = null;
  }
  // Only undo this batch's own suppression. A pending candidate never changed the source, and a
  // nonzero mask written while active belongs to the live source owner, not this snapshot.
  if (entry.source.layers && entry.source.layers.mask === 0 && Number.isFinite(entry.layersMask)) {
    entry.source.layers.mask = entry.layersMask;
  }
  entry.layerSuppressed = false;
}

function restoreSources(entries) {
  for (const entry of entries || EMPTY_ARRAY) restoreSourceLayer(entry);
}

function releaseCandidate(candidate, scene, restore = true) {
  if (!candidate) return;
  if (restore) restoreSources(candidate.entries);
  candidate.destroy();
}

/**
 * Create a retained rigid opaque batch controller.
 *
 * `prepare` is mandatory for activation. It receives the hidden BatchedMesh objects and must
 * resolve only after the exact material programs and geometry/textures are resident. The
 * controller never suppresses a source before that promise resolves successfully. Active sources
 * retain visibility and mesh identity; their layer mask is cleared only at the atomic commit so
 * semantic readers can still inspect the authored geometry while the retained batch draws it.
 */
export function createRetainedRigidOpaqueBatchController(options = {}) {
  const scene = options.scene || null;
  const prepareDefault = typeof options.prepare === 'function' ? options.prepare : null;
  const maxGroupSources = Number.isSafeInteger(options.maxGroupSources) && options.maxGroupSources >= 0
    ? options.maxGroupSources : Infinity;
  const getTags = typeof options.getTags === 'function' ? options.getTags : undefined;
  const isTransformOnlySource = typeof options.isTransformOnlySource === 'function'
    ? options.isTransformOnlySource : undefined;
  const isAttestedRigidMotionOwner = typeof options.isAttestedRigidMotionOwner === 'function'
    ? options.isAttestedRigidMotionOwner : undefined;
  const motionOptions = { getTags, isTransformOnlySource, isAttestedRigidMotionOwner };
  const motionPivotBySource = new Map();
  const motionPivots = new Set();
  // Selection only narrows the admitted cohort. It cannot override the policy's shader,
  // material, motion or geometry guards, and remains binding until the candidate retires.
  const selectSource = typeof options.selectSource === 'function' ? options.selectSource : null;
  // A live heat/pulse owner stays on its direct material after the first observed mutation.
  // Re-admitting its new value every frame would replace one stale picture with a compile storm.
  const mutableMaterials = new WeakSet();
  const noteMutableMaterial = material => { if (material) mutableMaterials.add(material); };
  // Same treatment for shadow-lane flippers as mutable materials, with one reprieve: a
  // shadow-policy or depth-staging pass can flip a source's castShadow/receiveShadow while an
  // async prepare is in flight — every flip used to invalidate the whole cohort at commit, so
  // one flapping part churned every batch forever. A lane flip is a group-key change a live
  // batch cannot absorb. The first observed flip parks the source on its authored direct draw
  // for a long quiet window; a second parks it for the controller's life.
  const RETAINED_BATCH_SHADOW_FLIP_QUIET_SYNCS = 600;
  // A shadow-policy sweep flips many sources one validation at a time — each observed flip
  // invalidated the whole cohort, so a sweep of N parts cost N dispose+prepare rounds and
  // starved the compile lane every other admission serializes on. Defer the replan until
  // flips have gone quiet for a short window so the sweep collapses into one recommit.
  const RETAINED_BATCH_SHADOW_FLIP_REPLAN_QUIET = 45;
  const shadowFlipMemory = new WeakMap();
  let shadowDepthDisabled = false;
  let syncSerial = 0;
  let lastShadowFlipSync = Number.NEGATIVE_INFINITY;
  const noteShadowFlip = (source) => {
    if (!source) return;
    const memory = shadowFlipMemory.get(source) || { strikes: 0, stamp: 0 };
    memory.strikes += 1;
    memory.stamp = syncSerial;
    shadowFlipMemory.set(source, memory);
    lastShadowFlipSync = syncSerial;
  };
  const shadowLaneQuiet = (source) => {
    const memory = shadowFlipMemory.get(source);
    return memory == null
      || (memory.strikes < 2 && syncSerial - memory.stamp >= RETAINED_BATCH_SHADOW_FLIP_QUIET_SYNCS);
  };
  const renderHookSafe = typeof options.isRenderHookSafe === 'function'
    ? options.isRenderHookSafe
    : defaultHookSafe;
  // Root membership has one owner: the caller's root list for this request. An active entry
  // is only revalidated inside request() after retainMembershipForRoots dropped every entry whose
  // admitted root left that list, and after retainedEntryVisibility proved the leaf still hangs
  // under entry.root. The selection callbacks therefore receive that root and answer only the
  // leaf's own facts instead of rediscovering the owning root by an ancestor walk per callback.
  // Planning and commit-time validation pass no root and keep the full discovery.
  let retainedRoot = null;
  const retainedMotionOptions = {
    getTags,
    isTransformOnlySource: isTransformOnlySource
      ? (source) => isTransformOnlySource(source, retainedRoot) : undefined,
    isAttestedRigidMotionOwner: isAttestedRigidMotionOwner
      ? (object, source) => isAttestedRigidMotionOwner(object, source, retainedRoot) : undefined,
  };
  const sourceSafe = (source, root, motion) => {
    try {
      return !mutableMaterials.has(source?.material)
        && (shadowDepthDisabled || shadowLaneQuiet(source))
        && (!selectSource || selectSource(source, root) === true)
        && (!isTransformOnlySource || isRigidOpaqueBatchMotionSafe(source,
          (getTags ? getTags(source) : source?.userData?.spacefaceTags) || EMPTY_ARRAY, motion))
        && renderHookSafe(source) === true
        && geometryWithinBatchLimits(source && source.geometry);
    } catch (_) { return false; }
  };
  const isRenderHookSafe = (source) => sourceSafe(source, null, motionOptions);
  const isRetainedEntrySafe = (source) => sourceSafe(source, retainedRoot, retainedMotionOptions);
  const maxInstances = options.maxInstances;
  const maxVerts = options.maxVerts;
  const maxIndices = options.maxIndices;
  const assumeUniqueRoots = options.assumeUniqueRoots === true;
  let disposed = false;
  let pending = null;
  let active = null;
  let lastSignature = null;
  let lastRoots = [];
  let lastTopology = null;
  let preparationRetry = null;
  let deferredMembershipRoots = [];
  let deferredMembershipTopology = null;
  let deferredMembershipFrames = 0;
  const ids = new WeakMap();
  let nextId = 1;
  const stats = {
    enabled: true,
    supported: options.supported !== false,
    status: 'idle',
    roots: 0,
    totalMeshes: 0,
    eligibleMeshes: 0,
    directFallbackMeshes: 0,
    groups: 0,
    batches: 0,
    instances: 0,
    potentialDrawReduction: 0,
    hiddenSources: 0,
    visibleInstances: 0,
    matrixUpdates: 0,
    colorUpdates: 0,
    rollbacks: 0,
    activations: 0,
    lastReason: null,
    lastError: null,
    preparationStage: 'idle',
    preparationLeg: null,
    preparationCurrentGroup: 0,
    preparationCompletedGroups: 0,
    preparationGroupCount: 0,
    // Diagnostic only: which per-entry stability check failed, plus a bounded subject label.
    // Not part of any rollback decision; tests and probes read it to attribute churn.
    lastDetail: null,
  };
  const noteUnstableCheck = (entry) => (name) => {
    const source = entry && entry.source;
    stats.lastDetail = `${name}@${source && source.name || '?'}`;
    if (name === 'cast-shadow' || name === 'receive-shadow') noteShadowFlip(source);
  };

  const idFor = (root) => {
    let id = ids.get(root);
    if (!id) {
      id = nextId++;
      ids.set(root, id);
    }
    return id;
  };

  const normalizeRoots = (roots) => {
    if (assumeUniqueRoots && Array.isArray(roots)) {
      let valid = true;
      for (const root of roots) {
        if (!root || typeof root.traverse !== 'function') {
          valid = false;
          break;
        }
      }
      if (valid) return roots;
    }
    const result = [];
    const seen = new Set();
    const list = Array.isArray(roots) ? roots : (roots ? [roots] : EMPTY_ARRAY);
    for (const root of list) {
      if (!root || typeof root.traverse !== 'function' || seen.has(root)) continue;
      seen.add(root);
      result.push(root);
    }
    result.sort((a, b) => idFor(a) - idFor(b));
    return result;
  };

  const signatureFor = (roots) => {
    let signature = '';
    for (const root of roots) signature += `${idFor(root)},`;
    return signature;
  };

  // Admission roots are stable for the normal path. A shallow child identity snapshot catches the
  // common late authored-package mount/reparent without paying a second full subtree traversal on
  // every opt-in probe frame; active sources still perform deep geometry/material validation.
  const captureTopology = (roots) => roots.map((root) => ({
    root,
    children: (root.children || EMPTY_ARRAY).slice(),
  }));
  const topologyMatches = (snapshot, roots) => {
    if (!snapshot || snapshot.length !== roots.length) return false;
    for (let i = 0; i < roots.length; i++) {
      const row = snapshot[i];
      const root = roots[i];
      const children = root.children || EMPTY_ARRAY;
      if (!row || row.root !== root || row.children.length !== children.length) return false;
      for (let j = 0; j < children.length; j++) if (row.children[j] !== children[j]) return false;
    }
    return true;
  };
  const captureEntryTopology = (entries) => {
    const rows = [];
    const seen = new Set();
    for (const entry of entries || EMPTY_ARRAY) {
      const source = entry && entry.source;
      const parent = entry && entry.parent;
      for (const object of [parent, source]) {
        if (!object || seen.has(object)) continue;
        seen.add(object);
        rows.push({ object, children: (object.children || EMPTY_ARRAY).slice() });
      }
    }
    return rows;
  };
  const entryTopologyMatches = (snapshot) => {
    for (const row of snapshot || EMPTY_ARRAY) {
      const children = row.object && row.object.children ? row.object.children : EMPTY_ARRAY;
      if (!row.object || children.length !== row.children.length) return false;
      for (let i = 0; i < children.length; i++) if (children[i] !== row.children[i]) return false;
    }
    return true;
  };

  const rootInList = (roots, target) => {
    for (const root of roots || EMPTY_ARRAY) if (root === target) return true;
    return false;
  };

  const clearDeferredMembership = () => {
    deferredMembershipRoots = [];
    deferredMembershipTopology = null;
    deferredMembershipFrames = 0;
  };

  const refreshDiagnostics = () => {
    stats.batches = active ? active.batches.length : 0;
    stats.instances = active ? active.entries.length : 0;
    stats.hiddenSources = active ? active.entries.length : 0;
    stats.visibleInstances = 0;
    if (active) {
      for (const batch of active.batches) stats.visibleInstances += batch.visibleCount;
    }
    return stats;
  };

  const preparationResult = () => Object.freeze({ ...refreshDiagnostics() });
  const cancelledResult = (record, reason = 'preparation-stale') => record.terminal ??= Object.freeze({
    status: 'cancelled', preparationStage: 'stale', preparationLeg: null, lastReason: reason,
    eligibleMeshes: record.eligibleMeshes, groups: record.groups,
  });
  const cancelPending = (reason) => {
    if (!pending) return;
    const record = pending;
    record.cancelled = true;
    record.releaseCpu?.();
    releaseCandidate(record.candidate, scene, true);
    pending = null;
    const terminal = cancelledResult(record, reason);
    try { record.onCancelled?.(terminal); } catch (_) { /* advisory observation */ }
  };

  const disposeActive = (reason = 'rollback') => {
    if (!active) return;
    restoreSources(active.entries);
    for (const batch of active.batches) disposeBatch(batch, scene);
    active = null;
    stats.rollbacks += 1;
    stats.status = 'idle';
    stats.lastReason = reason;
    // A source mutation or reparent may have changed the planner's admission set. Force the next
    // sync to walk the roots again instead of treating the old no-op signature as authoritative.
    lastSignature = null;
    lastRoots = [];
    lastTopology = null;
    clearDeferredMembership();
  };

  // Membership changes are normal while authored roots stream in and out of a sector. Remove
  // departed entries in place so their source layers are restored and surviving batches keep their
  // resident geometry. A new root is deliberately handled by the request path as a deferred
  // addition; this helper never admits a source into an existing fixed-capacity BatchedMesh.
  const retainMembershipForRoots = (roots) => {
    if (!active) return true;
    let rootsRemoved = false;
    for (const root of active.roots) {
      if (!rootInList(roots, root)) {
        rootsRemoved = true;
        break;
      }
    }
    // Each entry was bound to an admitted root at activation. Additions cannot remove entries.
    if (!rootsRemoved && !active.hasUnownedEntries) return true;

    let entriesRemoved = false;
    for (const entry of active.entries) {
      // A source reparent under a still-live root is a source-state mutation and must retain its
      // entry so validateAndRefresh can take the existing full rollback path. Only entries whose
      // original owning root actually left the root set are removed incrementally.
      if (rootInList(roots, entry.root)) continue;
      try {
        entry.batch.mesh.deleteInstance(entry.instanceId);
      } catch (_) {
        // A stale/deleted instance cannot be safely retained; the caller will use the existing
        // full rollback path, which restores all remaining source state before rebuilding.
        return false;
      }
      restoreSourceLayer(entry);
      if (entry.visible) entry.batch.visibleCount = Math.max(0, entry.batch.visibleCount - 1);
      entry.removed = true;
      entriesRemoved = true;
    }

    if (!rootsRemoved && !entriesRemoved) return true;

    if (entriesRemoved) {
      let entryWrite = 0;
      for (const entry of active.entries) {
        if (entry.removed) continue;
        active.entries[entryWrite++] = entry;
      }
      active.entries.length = entryWrite;
      active.hasUnownedEntries = false;

      const retainedBatches = [];
      for (const batch of active.batches) {
        let batchEntryWrite = 0;
        for (const entry of batch.entries) {
          if (entry.removed) continue;
          batch.entries[batchEntryWrite++] = entry;
        }
        batch.entries.length = batchEntryWrite;
        if (batch.entries.length === 0) {
          disposeBatch(batch, scene);
        } else {
          publishBatchOpeningPackage(batch);
          batch.mesh.visible = batch.visibleCount > 0;
          retainedBatches.push(batch);
        }
      }
      active.batches = retainedBatches;
    }

    if (rootsRemoved) {
      const retainedRoots = [];
      for (const root of active.roots) {
        if (rootInList(roots, root)) retainedRoots.push(root);
      }
      active.roots = retainedRoots;
    }
    active.topology = captureTopology(active.roots);
    active.entryTopology = captureEntryTopology(active.entries);
    // The previous full plan no longer describes the retained cohort. Keep the active candidate
    // and let refreshDiagnostics expose its surviving batches until a quiet rebuild replans all
    // roots, rather than allowing a stale signature to suppress that rebuild.
    lastSignature = null;
    lastRoots = [];
    lastTopology = null;
    return true;
  };

  // Retire a selected set of retained instances in place. A source that drifts (heat, material
  // color, shadow policy) becomes a direct draw; the surviving cohort keeps its resident
  // geometry and program. Full rollback stays only for topology/dead-texture failures.
  const detachEntries = (batchOwner, shouldDetach, reason, restoreDirectSources) => {
    if (!batchOwner) return true;
    let removedCount = 0;
    for (const entry of batchOwner.entries) {
      if (entry.removed || !shouldDetach(entry)) continue;
      try { entry.batch.mesh.deleteInstance(entry.instanceId); }
      catch (_) { return false; }
      if (restoreDirectSources) restoreSourceLayer(entry);
      if (entry.visible) entry.batch.visibleCount = Math.max(0, entry.batch.visibleCount - 1);
      entry.removed = true;
      removedCount += 1;
    }
    if (!removedCount) return true;

    let entryWrite = 0;
    for (const entry of batchOwner.entries) {
      if (entry.removed) continue;
      batchOwner.entries[entryWrite++] = entry;
    }
    batchOwner.entries.length = entryWrite;

    let batchWrite = 0;
    for (const batch of batchOwner.batches) {
      let batchEntryWrite = 0;
      for (const entry of batch.entries) {
        if (entry.removed) continue;
        batch.entries[batchEntryWrite++] = entry;
      }
      batch.entries.length = batchEntryWrite;
      if (batch.entries.length === 0) {
        disposeBatch(batch, scene);
      } else {
        publishBatchOpeningPackage(batch);
        batch.mesh.visible = restoreDirectSources && batch.visibleCount > 0;
        batchOwner.batches[batchWrite++] = batch;
      }
    }
    batchOwner.batches.length = batchWrite;
    if (restoreDirectSources) batchOwner.entryTopology = captureEntryTopology(batchOwner.entries);
    stats.eligibleMeshes = Math.max(0, stats.eligibleMeshes - removedCount);
    stats.directFallbackMeshes += removedCount;
    stats.lastReason = reason;
    return true;
  };

  // A shadow policy change belongs to its presentation owner, not to every retained ship.
  // The changed owner's old batch lane is no longer safe, so restore that owner's direct
  // primitives and retire only its instances. Other owners keep their valid retained copies.
  const detachShadowChangedOwner = (batchOwner, root, restoreDirectSources) =>
    detachEntries(batchOwner, (entry) => entry.root === root, 'shadow-owner-direct-fallback', restoreDirectSources);

  const handbackPlowRim = (sources) => {
    if (!active) return;
    // The presenter flushes after marking all bodies and before the picture passes.
    if (!detachEntries(active, (entry) => sources.has(entry.source), 'plow-rim-direct-fallback', true)) {
      disposeActive('plow-rim-handback-failed');
    } else if (active.entries.length === 0) {
      disposeActive('plow-rim-direct-fallback');
    }
  };

  const validateAndRefresh = () => {
    if (!active) return false;
    for (const batch of active.batches) {
      if (hasLiveBatchDataTextures(batch)) continue;
      stats.lastDetail = `disposed-batch@${batch?.mesh?.name || '?'}`;
      return false;
    }
    if (!entryTopologyMatches(active.entryTopology)) {
      stats.lastDetail = 'entry-topology';
      return false;
    }
    refreshEntryMotionPivots(active.entries, motionPivots);
    const shadowChangedOwners = validateShadowOwners;
    shadowChangedOwners.clear();
    for (const entry of active.entries) {
      const source = entry.source;
      const changedPolicy = shadowDepthDisabled ? null : source?.castShadow !== entry.castShadow
        ? 'cast-shadow'
        : source?.receiveShadow !== entry.receiveShadow ? 'receive-shadow' : null;
      if (!changedPolicy) continue;
      noteUnstableCheck(entry)(changedPolicy);
      if (!shadowChangedOwners.has(entry.root)) {
        shadowChangedOwners.set(entry.root, `${changedPolicy}@${source?.name || '?'}`);
      }
    }
    for (const [root, detail] of shadowChangedOwners) {
      if (!detachShadowChangedOwner(active, root, true)) {
        shadowChangedOwners.clear();
        stats.lastDetail = 'shadow-owner-ejection-failed';
        return false;
      }
      stats.lastDetail = detail;
    }
    shadowChangedOwners.clear();
    try {
      return refreshRetainedEntries();
    } finally {
      retainedRoot = null;
      validateStability.materials.clear();
      validateStability.geometries.clear();
      validateUnstableEntries.length = 0;
      validateUnstable.clear();
    }
  };

  // Per-sync scratch owned by validateAndRefresh: cleared on every exit, never read across syncs.
  const validateShadowOwners = new Map();
  const validateStability = { materials: new Map(), geometries: new Map() };
  const validateUnstableEntries = [];
  const validateUnstable = new Set();
  const isValidateUnstable = (entry) => validateUnstable.has(entry);
  let validateFailedCheck = null;
  const noteValidateFailedCheck = (name) => { if (validateFailedCheck == null) validateFailedCheck = name; };

  const refreshRetainedEntries = () => {
    let visibleCount = 0;
    const stability = validateStability;
    const unstableEntries = validateUnstableEntries;
    _sceneInverse.copy(scene.matrixWorld || _sceneInverse.identity()).invert();
    for (const entry of active.entries) {
      // Same ancestor walk the visibility write below always paid, now also proving the leaf
      // still belongs to the admitted root the selection callbacks are about to trust.
      const visible = retainedEntryVisibility(entry.source, entry.root, scene);
      if (visible === null) {
        stats.lastDetail = `root-containment@${entry.source?.name || '?'}`;
        return false;
      }
      validateFailedCheck = null;
      retainedRoot = entry.root;
      const stable = sourceStaticStateStable(entry, true, isRetainedEntrySafe, noteMutableMaterial,
        stability, noteValidateFailedCheck, shadowDepthDisabled);
      retainedRoot = null;
      const failedCheck = validateFailedCheck;
      if (!stable) {
        // Material/tint drift only changes what this leaf would draw, so demote that one leaf to
        // its authored direct draw and keep the resident cohort. Topology/program/geometry
        // failures still take the full rollback: they invalidate the batch's shared layout or
        // program, and a partial cohort would be unsound.
        if (failedCheck && PER_ENTRY_FALLBACK_CHECKS.has(failedCheck)) {
          unstableEntries.push(entry);
          if (!stats.lastDetail) stats.lastDetail = `source-state:${failedCheck}`;
          continue;
        }
        stats.lastDetail = `source-state:${failedCheck || 'unknown'}`;
        return false;
      }
      const source = entry.source;
      _localMatrix.multiplyMatrices(_sceneInverse, source.matrixWorld);
      if (matrixChanged(entry.matrix, _localMatrix.elements)) {
        copyMatrix(entry.matrix, _localMatrix.elements);
        entry.batch.mesh.setMatrixAt(entry.instanceId, _localMatrix);
        stats.matrixUpdates += 1;
      }
      const color = colorFromMaterial(source.material);
      if (colorChanged(entry.color, color)) {
        if (entry.vertexColors && typeof entry.batch.mesh.setColorAt === 'function') {
          entry.batch.mesh.setColorAt(entry.instanceId, color);
        }
        entry.color = colorSnapshot(color);
        stats.colorUpdates += 1;
      }
      if (visible) visibleCount += 1;
      if (visible !== entry.visible) {
        try { entry.batch.mesh.setVisibleAt(entry.instanceId, visible); }
        catch (_) { return false; }
        entry.batch.visibleCount += visible ? 1 : -1;
        entry.visible = visible;
      }
    }
    if (unstableEntries.length > 0) {
      for (const entry of unstableEntries) validateUnstable.add(entry);
      if (!detachEntries(active, isValidateUnstable, 'source-state-direct-fallback', true)) {
        stats.lastDetail = 'source-state-detach-failed';
        return false;
      }
      // All instances retired means there is no retained cohort left; let the caller take the
      // ordinary idle/rebuild path so status and diagnostics do not claim an empty batch.
      if (active.entries.length === 0) return false;
      visibleCount = 0;
      for (const batch of active.batches) visibleCount += batch.visibleCount;
    }
    // The retained root disables aggregate frustum culling; Three's per-instance culling uses
    // each geometry's local sphere directly, so recomputing the aggregate sphere here would only
    // add an O(instances) CPU pass after every matrix update.
    for (const batch of active.batches) {
      batch.mesh.visible = batch.visibleCount > 0;
    }
    stats.hiddenSources = active.entries.length;
    stats.instances = active.entries.length;
    stats.batches = active.batches.length;
    stats.visibleInstances = visibleCount;
    return true;
  };

  const makePlan = (roots) => planRigidOpaqueBatchGroups(roots, {
    getTags,
    isTransformOnlySource,
    isAttestedRigidMotionOwner,
    isRenderHookSafe,
    plowRimHandback: true,
    materialProgramKey: (material) => rigidOpaqueMaterialProgramKey(material, true),
    shadowLane: (source) => shadowDepthDisabled ? 'nocast|noreceive'
      : `${source.castShadow === true ? 'cast' : 'nocast'}|${source.receiveShadow === true ? 'receive' : 'noreceive'}`,
  });

  const request = (roots, requestOptions = {}) => {
    syncSerial += 1;
    if (disposed || !scene) return refreshDiagnostics();
    if (stats.supported !== true) {
      stats.status = 'disabled';
      stats.preparationStage = 'disabled';
      stats.lastReason = 'unsupported-batched-mesh-capability';
      return refreshDiagnostics();
    }
    const normalized = normalizeRoots(roots);
    stats.roots = normalized.length;

    if (active) {
      const sameRoots = rootsEqual(active.roots, normalized);
      if ((!sameRoots || active.hasUnownedEntries) && !retainMembershipForRoots(normalized)) {
        stats.lastDetail = 'membership-remove-failed';
        disposeActive('source-state-changed');
      } else {
        const hasNewRoots = !sameRoots && normalized.some((root) => !rootInList(active.roots, root));
        if (hasNewRoots) {
          // Additions stay direct for the active cohort's lifetime. Folding them in after an
          // 8-frame quiet window rebuilt and relinked the whole batch every few seconds in live
          // traffic (the stress gate's post-warmup program events). A few direct hulls cost far
          // less than a 100-500 ms program relink; the cohort reforms from the current roots when
          // it empties or the sector changes.
          clearDeferredMembership();
          if (active.entries.length === 0) {
            disposeActive('cohort-empty');
          } else if (!topologyMatches(active.topology, active.roots)
              ? (stats.lastDetail = 'root-topology', true)
              : !validateAndRefresh()) {
            disposeActive('source-state-changed');
          } else {
            stats.status = 'active';
            stats.lastReason = 'new-roots-direct';
            return refreshDiagnostics();
          }
        } else {
          clearDeferredMembership();
          if (!topologyMatches(active.topology, active.roots)
              ? (stats.lastDetail = 'root-topology', true)
              : !validateAndRefresh()) {
            disposeActive('source-state-changed');
          } else {
            stats.status = 'active';
            return refreshDiagnostics();
          }
        }
      }
    }
    const signature = signatureFor(normalized);
    // Arriving roots stay on their canonical direct draws while the resident plan compiles.
    // Restarting that work on every arrival can starve admission in a streaming fight.
    // The Foundry trial may drop complete pending groups without changing another
    // group's prepared buffers or slot identities.
    if (options.retirePendingGroups === true && pending?.candidate
        && pending.ownerIsActive?.() !== false && pending.signature !== signature
        && !pending.roots.every(root => rootInList(normalized, root))) {
      const { candidate } = pending;
      const retired = candidate.batches.filter(batch => batch.entries.some(
        entry => !rootInList(normalized, entry.root)));
      if (retired.length < candidate.batches.length) {
        const removed = new Set(retired);
        const removedEntries = retired.reduce((count, batch) => count + batch.entries.length, 0);
        for (let i = candidate.batches.length - 1; i >= 0; i--) {
          if (removed.has(candidate.batches[i])) candidate.batches.splice(i, 1);
        }
        for (let i = candidate.entries.length - 1; i >= 0; i--) {
          if (removed.has(candidate.entries[i].batch)) candidate.entries.splice(i, 1);
        }
        const checkedObjects = new Set(candidate.entries.flatMap(entry => [entry.parent, entry.source]));
        pending.entryTopology = pending.entryTopology.filter(row => checkedObjects.has(row.object));
        pending.roots = pending.roots.filter(root => rootInList(normalized, root));
        if (lastTopology) lastTopology = lastTopology.filter(row => rootInList(pending.roots, row.root));
        pending.signature = signatureFor(pending.roots);
        stats.eligibleMeshes -= removedEntries;
        stats.directFallbackMeshes += removedEntries;
        stats.potentialDrawReduction -= removedEntries - retired.length;
        stats.groups = candidate.batches.length;
        for (const batch of retired) disposeBatch(batch, scene);
      }
    }
    if (pending && (pending.signature === signature
        || pending.roots.every((root) => rootInList(normalized, root)))
        && (typeof pending.ownerIsActive !== 'function' || pending.ownerIsActive() === true)) return pending.promise;
    if (pending) {
      const reason = pending.ownerIsActive?.() === false ? 'preparation-owner-inactive' : 'preparation-membership-changed';
      cancelPending(reason);
      stats.preparationLeg = null;
      stats.status = 'idle';
      stats.preparationStage = 'stale';
      stats.lastReason = reason;
      lastSignature = null;
      lastRoots = [];
      lastTopology = null;
    }
    if (requestOptions.maintainOnly === true) return refreshDiagnostics();
    if (syncSerial - lastShadowFlipSync < RETAINED_BATCH_SHADOW_FLIP_REPLAN_QUIET) {
      // Flips are still landing — re-planning now would commit against source state the next
      // flip invalidates again. Sources stay on their authored direct draws until quiet; the
      // signature is left unstamped so the first quiet sync plans against current roots.
      stats.status = 'settling';
      stats.preparationStage = 'settling';
      stats.lastReason = 'shadow-flip-quiet-window';
      return refreshDiagnostics();
    }
    if (lastSignature === signature && rootsEqual(lastRoots, normalized)
        && topologyMatches(lastTopology, normalized)) {
      // One real preparation rejection may be transient. Reuse the membership quiet window
      // before retrying, then park a second rejection until the cohort actually changes.
      if (!preparationRetry || preparationRetry.used
          || ++preparationRetry.frames < RETAINED_BATCH_MEMBERSHIP_QUIET_FRAMES) {
        return refreshDiagnostics();
      }
    } else {
      preparationRetry = null;
    }
    // Keep the live batch's transforms synchronous. A new plan walks every
    // selected hull and copies vertex buffers, so split that work out of the
    // first visible frame. Until the prepared batch commits, direct draws own it.
    if (requestOptions.presented && options.schedulePlan && normalized.length) {
      options.schedulePlan();
      return refreshDiagnostics();
    }
    if (preparationRetry) preparationRetry.used = true;
    lastSignature = signature;
    lastRoots = normalized.slice();
    lastTopology = captureTopology(normalized);
    const plan = makePlan(normalized);
    if (maxGroupSources !== Infinity) {
      plan.groups = plan.groups.filter((group) => {
        if (group.surfaces.length <= maxGroupSources) return true;
        plan.potentialDrawReduction -= group.potentialDrawReduction;
        for (const source of group.surfaces) plan.directFallbackMeshes.push(source);
        return false;
      });
    }
    stats.totalMeshes = plan.totalMeshes;
    stats.eligibleMeshes = plan.eligibleMeshes;
    stats.directFallbackMeshes = plan.directFallbackMeshes.length;
    stats.groups = plan.groups.length;
    stats.potentialDrawReduction = plan.potentialDrawReduction;
    if (plan.groups.length === 0) {
      stats.status = 'idle';
      stats.preparationStage = 'idle';
      stats.preparationCurrentGroup = 0;
      stats.preparationCompletedGroups = 0;
      stats.preparationGroupCount = 0;
      stats.lastReason = 'no-eligible-groups';
      return refreshDiagnostics();
    }
    const prepare = typeof requestOptions.prepare === 'function' ? requestOptions.prepare : prepareDefault;
    if (typeof prepare !== 'function') {
      stats.status = 'unprepared';
      stats.preparationStage = 'unprepared';
      stats.lastReason = 'prepare-callback-required';
      return refreshDiagnostics();
    }

    // Batch construction copies every source attribute synchronously. A package may have
    // retired non-position CPU arrays after its direct draw uploaded them; hold all selected
    // source geometry while refilling and copying so another residency pass cannot retire it.
    const sourceGeometries = [...new Set(plan.groups.flatMap(group =>
      group.surfaces.map(source => source.geometry)))];
    if (sourceGeometries.some(isPackageGeometryDetached)) {
      const record = {
        signature, roots: normalized.slice(), candidate: null, cancelled: false,
        eligibleMeshes: stats.eligibleMeshes, groups: stats.groups, onCancelled: requestOptions.onPreparationCancelled,
        ownerIsActive: typeof options.capturePreparationGuard === 'function'
          ? options.capturePreparationGuard() : null,
        releaseCpu: retainPackageGeometryCpu(sourceGeometries), promise: null,
      };
      const current = () => !disposed && pending === record && !record.cancelled
        && (typeof record.ownerIsActive !== 'function' || record.ownerIsActive() === true);
      stats.status = 'preparing';
      stats.preparationStage = 'source-refill';
      stats.preparationLeg = 'source-refill';
      stats.lastReason = 'source-refill-running';
      stats.lastError = null;
      record.promise = Promise.resolve()
        .then(() => current() ? rehydrateDetachedGeometries(sourceGeometries) : null)
        .then((receipt) => {
          if (!current()) return cancelledResult(record);
          assertPackageGeometryRefillReady(sourceGeometries, receipt);
          pending = null;
          lastSignature = null;
          lastRoots = [];
          lastTopology = null;
          // Replan current membership after the await; the lease spans the synchronous copy.
          const next = request(record.roots, requestOptions);
          record.releaseCpu();
          return typeof next?.then === 'function' ? next : Object.freeze({ ...next });
        })
        .catch((error) => {
          if (!current()) return cancelledResult(record);
          pending = null;
          preparationRetry ||= { frames: 0, used: false };
          stats.status = 'failed';
          stats.preparationStage = 'source-refill-failed';
          stats.preparationLeg = null;
          stats.lastReason = 'source-refill-failed';
          stats.lastError = String(error && error.message || error);
          return preparationResult();
        })
        .finally(() => {
          record.releaseCpu();
          if (pending === record && !current()) {
            pending = null;
            lastSignature = null;
            lastRoots = [];
            lastTopology = null;
            stats.status = 'idle';
            stats.preparationStage = 'stale';
            stats.preparationLeg = null;
            stats.lastReason = 'preparation-stale';
          }
        });
      pending = record;
      return record.promise;
    }

    let candidate;
    try {
      candidate = buildCandidate(scene, plan, {
        maxInstances, maxVerts, maxIndices, roots: normalized,
        isAttestedRigidMotionOwner, motionPivotBySource, motionPivots,
      });
    } catch (error) {
      stats.status = 'failed';
      stats.preparationStage = 'candidate-failed';
      stats.lastReason = 'candidate-build-failed';
      stats.lastError = String(error && error.message || error);
      return refreshDiagnostics();
    }
    const record = {
      signature,
      roots: normalized.slice(),
      candidate,
      entryTopology: captureEntryTopology(candidate.entries),
      cancelled: false,
      eligibleMeshes: stats.eligibleMeshes, groups: stats.groups, onCancelled: requestOptions.onPreparationCancelled,
      ownerIsActive: typeof options.capturePreparationGuard === 'function'
        ? options.capturePreparationGuard() : null,
      promise: null,
    };
    stats.status = 'preparing';
    stats.preparationStage = 'prepare-starting';
    stats.preparationLeg = null;
    stats.preparationCurrentGroup = 0;
    stats.preparationCompletedGroups = 0;
    stats.preparationGroupCount = candidate.batches.length;
    stats.lastReason = 'preparation-running';
    stats.lastError = null;
    const activeNow = () => !disposed && pending === record && record.cancelled !== true
      && (typeof record.ownerIsActive !== 'function' || record.ownerIsActive() === true);
    const reportProgress = (stage, currentGroup, completedGroups, groupCount) => {
      if (!activeNow()) return false;
      const boundedCount = Math.max(0, Math.min(candidate.batches.length,
        Math.trunc(Number(groupCount) || candidate.batches.length)));
      stats.preparationStage = stage === 'group-ready' ? 'group-ready'
        : stage === 'ready' ? 'ready' : 'compiling';
      stats.preparationGroupCount = boundedCount;
      stats.preparationCurrentGroup = Math.max(0, Math.min(boundedCount,
        Math.trunc(Number(currentGroup) || 0)));
      stats.preparationCompletedGroups = Math.max(0, Math.min(boundedCount,
        Math.trunc(Number(completedGroups) || 0)));
      return true;
    };
    const reportLeg = (leg) => {
      if (!activeNow()) return false;
      if (!['pipeline', 'residency', 'exact-target'].includes(leg)) return false;
      stats.preparationLeg = leg;
      return true;
    };
    const visitCandidateSources = (visit) => {
      for (const entry of candidate.entries) {
        if (!activeNow()) return;
        visit(entry.source, entry.batch.mesh, entry.instanceId,
          entry.source.visible !== false && ancestorVisibleAndAttached(entry.source.parent, scene));
      }
    };
    record.promise = Promise.resolve()
      .then(() => prepare(candidate.batches.map((batch) => batch.mesh), {
        roots: normalized,
        plan,
        isActive: activeNow,
        isGroupActive: mesh => activeNow() && candidate.batches.some(batch => batch.mesh === mesh),
        visitCandidateSources,
        reportProgress,
        reportLeg,
      }))
      .then((result) => {
        const wasActive = activeNow();
        if (wasActive) stats.preparationLeg = null;
        const ready = result === true || result?.ready === true;
        if (!wasActive || !ready || result?.skipped === true
            || result?.ready === false || result?.timedOut === true
            || result?.superseded === true) {
          releaseCandidate(candidate, scene, true);
          if (pending === record) {
            pending = null;
            if (!wasActive) {
              lastSignature = null;
              lastRoots = [];
              lastTopology = null;
              stats.preparationLeg = null;
              stats.status = 'idle';
              stats.preparationStage = 'stale';
              stats.lastReason = 'preparation-stale';
            }
          }
          if (!wasActive) return cancelledResult(record);
          if (wasActive && (!ready || result?.skipped === true
              || result?.ready === false || result?.timedOut === true
              || result?.superseded === true)) {
            lastSignature = null;
            lastRoots = [];
            lastTopology = null;
          }
          stats.status = 'idle';
          stats.preparationStage = result?.timedOut === true ? 'timed-out'
            : result?.skipped === true || result?.ready === false ? 'incomplete' : 'stale';
          stats.lastReason = !wasActive ? 'preparation-stale' : 'preparation-incomplete';
          if (wasActive && result?.reason != null) {
            stats.lastError = String(result.reason).slice(0, 240);
          }
          return preparationResult();
        }
        stats.preparationStage = 'validating';
        const shadowChangedOwners = new Map();
        for (const entry of candidate.entries) {
          const source = entry.source;
          const changedPolicy = shadowDepthDisabled ? null : source?.castShadow !== entry.castShadow
            ? 'cast-shadow'
            : source?.receiveShadow !== entry.receiveShadow ? 'receive-shadow' : null;
          if (!changedPolicy) continue;
          noteUnstableCheck(entry)(changedPolicy);
          if (!shadowChangedOwners.has(entry.root)) {
            shadowChangedOwners.set(entry.root, `${changedPolicy}@${source?.name || '?'}`);
          }
        }
        for (const [root, detail] of shadowChangedOwners) {
          if (!detachShadowChangedOwner(candidate, root, false)) {
            releaseCandidate(candidate, scene, true);
            if (pending === record) pending = null;
            lastSignature = null;
            lastRoots = [];
            lastTopology = null;
            stats.status = 'idle';
            stats.preparationStage = 'ejection-failed';
            stats.lastReason = 'shadow-owner-ejection-failed';
            stats.lastDetail = detail;
            return preparationResult();
          }
          record.shadowOwnerFallback = true;
          record.shadowFallbackDetail = detail;
        }
        if (shadowChangedOwners.size) record.entryTopology = captureEntryTopology(candidate.entries);
        if (candidate.entries.length === 0) {
          releaseCandidate(candidate, scene, true);
          if (pending === record) pending = null;
          lastSignature = null;
          lastRoots = [];
          lastTopology = null;
          stats.status = 'idle';
          stats.preparationStage = 'direct-fallback';
          stats.lastReason = 'shadow-owner-direct-fallback';
          stats.lastDetail = record.shadowFallbackDetail || null;
          return preparationResult();
        }
        const topologyStable = entryTopologyMatches(record.entryTopology)
          && (options.retirePendingGroups !== true || topologyMatches(lastTopology, record.roots));
        if (!topologyStable) stats.lastDetail = 'entry-topology-before-commit';
        refreshEntryMotionPivots(candidate.entries, motionPivots);
        const stability = { materials: new Map(), geometries: new Map() };
        const cacheKeySwaps = new Set();
        const cacheKeySwapsByBatch = new Map();
        const plowRims = new Set();
        const sourcesStable = topologyStable && candidate.entries.every((entry) => {
          let failedCheck = null;
          const stable = sourceStaticStateStable(entry, false, isRenderHookSafe, noteMutableMaterial,
            stability, (name) => { failedCheck = name; }, shadowDepthDisabled);
          if (stable) {
            if (isPlowRimMarked(entry.source)) plowRims.add(entry);
            return true;
          }
          noteUnstableCheck(entry)(failedCheck);
          if (failedCheck !== 'cache-key-swap') return false;
          cacheKeySwaps.add(entry);
          cacheKeySwapsByBatch.set(entry.batch, (cacheKeySwapsByBatch.get(entry.batch) || 0) + 1);
          return true;
        });
        const selectiveHandback = cacheKeySwaps.size > 0 || plowRims.size > 0;
        const handbackReason = cacheKeySwaps.size > 0 ? 'source-cache-key-direct-fallback' : 'plow-rim-direct-fallback';
        const keptPreparedSources = sourcesStable && (!selectiveHandback
          || (detachEntries(candidate, (entry) => {
            if (plowRims.has(entry) || cacheKeySwaps.has(entry)) return true;
            const swapped = cacheKeySwapsByBatch.get(entry.batch);
            // A group with one survivor saves no draw. Its authored leaf can stay direct too.
            return swapped != null && entry.batch.entries.length - swapped < 2;
          }, handbackReason, false) && candidate.entries.length > 0));
        if (!keptPreparedSources) {
          releaseCandidate(candidate, scene, true);
          if (pending === record) pending = null;
          lastSignature = null;
          lastRoots = [];
          lastTopology = null;
          stats.status = 'idle';
          stats.preparationStage = topologyStable ? 'source-changed' : 'topology-changed';
          stats.lastReason = topologyStable
            ? 'source-state-changed-before-commit'
            : 'source-topology-changed-before-commit';
          return preparationResult();
        }
        if (selectiveHandback) record.entryTopology = captureEntryTopology(candidate.entries);
        // Preparation is asynchronous while authored rigid pivots may keep moving. Publish the
        // current pose at the same atomic handover that suppresses the direct source draws.
        _sceneInverse.copy(scene.matrixWorld || _sceneInverse.identity()).invert();
        for (const entry of candidate.entries) {
          _localMatrix.multiplyMatrices(_sceneInverse, entry.source.matrixWorld);
          if (matrixChanged(entry.matrix, _localMatrix.elements)) {
            copyMatrix(entry.matrix, _localMatrix.elements);
            entry.batch.mesh.setMatrixAt(entry.instanceId, _localMatrix);
            stats.matrixUpdates += 1;
          }
          // Keep the canonical source visible to clearance/picking/player-truth traversals. The
          // ordinary camera uses layer 0, so mask 0 suppresses its direct draw without removing
          // the mesh from those semantic readers. dispose/rollback restores the authored mask.
          if (entry.source.layers) {
            entry.source.layers.mask = 0;
            entry.layerSuppressed = true;
            entry.plowRimDrawHandback = handbackPlowRim;
            bindPlowRimDrawHandback(entry.source, handbackPlowRim);
          }
          const visible = ancestorVisibleAndAttached(entry.source.parent, scene);
          entry.visible = visible;
          try { entry.batch.mesh.setVisibleAt(entry.instanceId, visible); } catch (_) { /* validated next sync */ }
        }
        for (const batch of candidate.batches) {
          let batchVisibleCount = 0;
          for (const entry of batch.entries) if (entry.visible) batchVisibleCount += 1;
          batch.visibleCount = batchVisibleCount;
          batch.mesh.visible = batch.visibleCount > 0;
        }
        active = candidate;
        active.roots = record.roots;
        active.hasUnownedEntries = active.entries.some(entry => entry.root == null);
        active.topology = lastTopology;
        active.entryTopology = record.entryTopology;
        pending = null;
        preparationRetry = null;
        stats.status = 'active';
        stats.preparationStage = 'active';
        stats.preparationCurrentGroup = 0;
        stats.preparationCompletedGroups = candidate.batches.length;
        stats.activations += 1;
        stats.lastReason = record.shadowOwnerFallback
          ? 'shadow-owner-direct-fallback'
          : selectiveHandback ? handbackReason : 'activated-after-residency';
        if (record.shadowFallbackDetail) stats.lastDetail = record.shadowFallbackDetail;
        return preparationResult();
      })
      .catch((error) => {
        const wasActive = activeNow();
        releaseCandidate(candidate, scene, true);
        if (!wasActive && pending === record) {
          pending = null;
          lastSignature = null;
          lastRoots = [];
          lastTopology = null;
          stats.preparationLeg = null;
          stats.status = 'idle';
          stats.preparationStage = 'stale';
          stats.lastReason = 'preparation-stale';
        }
        if (!wasActive) return cancelledResult(record);
        if (pending === record) pending = null;
        stats.preparationLeg = null;
        preparationRetry ||= { frames: 0, used: false };
        stats.status = 'failed';
        stats.preparationStage = 'failed';
        stats.lastReason = 'preparation-failed';
        stats.lastError = String(error && error.message || error);
        return preparationResult();
      });
    pending = record;
    return record.promise;
  };

  return {
    sync: request,
    request,
    hasActiveSources() { return (active?.entries.length ?? 0) > 0; },
    visitActiveSources(visit) {
      if (!active) return;
      for (const entry of active.entries) {
        if (entry.layerSuppressed) visit(entry.source, entry.batch.mesh, entry.instanceId, entry.visible);
      }
    },
    withOriginalCasterLayers(draw) {
      if (!active) return draw();
      const revealed = [];
      try {
        for (const entry of active.entries) {
          if (!entry.layerSuppressed || !entry.castShadow) continue;
          const { layers } = entry.source;
          revealed.push({ entry, layers, mask: layers.mask });
          layers.mask = entry.layersMask;
        }
        return draw();
      } finally {
        for (const { entry, layers, mask } of revealed) {
          // Retirement during a native hook already returned this layer to its source owner.
          if (entry.layerSuppressed) layers.mask = mask;
        }
      }
    },
    withOriginalNormalSources(draw) {
      const owner = active;
      if (!owner) return draw();
      const revealed = [];
      const hidden = [];
      try {
        for (const batch of owner.batches) {
          hidden.push([batch.mesh, batch.mesh.visible]);
          batch.mesh.visible = false;
        }
        for (const entry of owner.entries) {
          if (!entry.layerSuppressed) continue;
          const { layers } = entry.source;
          revealed.push({ entry, layers, mask: layers.mask });
          layers.mask = entry.layersMask;
        }
        return draw();
      } finally {
        for (const { entry, layers, mask } of revealed) {
          if (entry.layerSuppressed) layers.mask = mask;
        }
        if (active === owner) {
          for (const [mesh, visible] of hidden) {
            if (mesh.parent === scene) mesh.visible = visible;
          }
        }
      }
    },
    setShadowDepthDisabled(disabled) {
      const next = disabled === true;
      if (next === shadowDepthDisabled) return false;
      // Restore sources and cancel asynchronous work before changing lane semantics.
      this.rollback('shadow-depth-mode-changed');
      shadowDepthDisabled = next;
      return true;
    },
    retireUnusableActiveResources() {
      if (!active || active.batches.every(hasLiveBatchDataTextures)) return false;
      stats.lastDetail = 'disposed-batch-resources';
      disposeActive('disposed-batch-resources');
      return true;
    },
    getDiagnostics() {
      return refreshDiagnostics();
    },
    rollback(reason = 'manual-rollback') {
      cancelPending(reason);
      disposeActive(reason);
      lastSignature = null;
      lastRoots = [];
      lastTopology = null;
      preparationRetry = null;
      stats.preparationLeg = null;
      return refreshDiagnostics();
    },
    dispose(reason = 'disposed') {
      if (disposed) return false;
      disposed = true;
      stats.preparationLeg = null;
      cancelPending(reason);
      disposeActive('disposed');
      preparationRetry = null;
      stats.enabled = false;
      stats.status = 'disposed';
      return true;
    },
  };
}

/**
 * A render admission can race an external retirement of the retained GPU textures while the
 * scene still references the BatchedMesh. Retire through the canonical owner before touching
 * the live scene, which restores authored source layers and removes the dead batch so those
 * real source draws can receive their warm pass.
 */
export function retireDisposedRigidOpaqueBatchBeforeSceneDraw(controller, renderState = null) {
  if (controller?.retireUnusableActiveResources?.() !== true) return false;
  if (renderState) renderState.rigidOpaqueBatch = controller.getDiagnostics();
  return true;
}

/**
 * Specimen planning for the roster-prewarm cohort warm. The retained path above only
 * learns a group's (material, geometry, lane) combination once a real authored root
 * arrives, so its first BatchedMesh pays a USE_BATCHING program link inside flight.
 * Planning the same groups over the hidden roster exemplars lets the opening cook mint
 * and link those exact programs behind the shell instead.
 *
 * Options mirror the live controller's makePlan minus selectSource and the mutable
 * material ledger: every exemplar leaf is a candidate surface, so the specimen set is
 * a slight superset of what live roots admit — a wasted specimen costs one link behind
 * the shell while a missed one lands mid-flight.
 */
export function planRigidOpaqueBatchSpecimenGroups(roots, options = {}) {
  const getTags = typeof options.getTags === 'function' ? options.getTags : undefined;
  const isTransformOnlySource = typeof options.isTransformOnlySource === 'function'
    ? options.isTransformOnlySource : undefined;
  const isAttestedRigidMotionOwner = typeof options.isAttestedRigidMotionOwner === 'function'
    ? options.isAttestedRigidMotionOwner : undefined;
  const motionOptions = { getTags, isTransformOnlySource, isAttestedRigidMotionOwner };
  const renderHookSafe = typeof options.isRenderHookSafe === 'function'
    ? options.isRenderHookSafe
    : defaultHookSafe;
  const isRenderHookSafe = (source) => {
    try {
      return (!isTransformOnlySource || isRigidOpaqueBatchMotionSafe(source,
          (getTags ? getTags(source) : source?.userData?.spacefaceTags) || EMPTY_ARRAY, motionOptions))
        && renderHookSafe(source) === true
        && geometryWithinBatchLimits(source && source.geometry);
    } catch (_) { return false; }
  };
  return planRigidOpaqueBatchGroups(roots, {
    getTags,
    isTransformOnlySource,
    isAttestedRigidMotionOwner,
    isRenderHookSafe,
    plowRimHandback: true,
    shadowLane: (source) => `${source.castShadow === true ? 'cast' : 'nocast'}|${source.receiveShadow === true ? 'receive' : 'noreceive'}`,
    // A specimen group exists to warm its program, not to prove a live batch is worth
    // forming — a singleton key still pays a mid-flight USE_BATCHING link if unwarmed.
    minGroupSize: 1,
  });
}

/**
 * Mint one throwaway BatchedMesh that carries the same cloned material, merged geometry
 * attributes, per-instance color texture, and shadow lane a live candidate batch would —
 * the exact (material, geometry, lane) identity the program cache keys on. Compile it
 * behind the shell and the later real candidate's prepare resolves to a cache hit.
 * The caller owns scene membership and disposal; the source geometry is only read.
 */
export function mintRigidOpaqueBatchSpecimen(group) {
  const source = group && group.surfaces && group.surfaces[0];
  if (!source?.material || !geometryWithinBatchLimits(source.geometry)) return null;
  const material = copyMaterialForBatch(source.material);
  if (!material) return null;
  let mesh;
  try {
    mesh = new THREE.BatchedMesh(1, 3, 3, material);
  } catch (_) {
    if (material !== source.material) material.dispose?.();
    return null;
  }
  mesh.name = `SF_RigidOpaqueBatchSpecimen_${group.lane}`;
  const laneParts = String(group.lane).split('|');
  mesh.castShadow = laneParts[0] === 'cast';
  mesh.receiveShadow = laneParts[1] === 'receive';
  mesh.frustumCulled = false;
  mesh.perObjectFrustumCulled = true;
  mesh.sortObjects = false;
  mesh.visible = false;
  mesh.userData.spacefaceRigidOpaqueBatchSpecimen = true;
  try {
    // Only the layout selects the shader. A degenerate triangle exercises the
    // same BatchedMesh paths without copying, uploading or pinning a second hull.
    const layout = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(source.geometry.attributes)) {
      const values = new attr.array.constructor(3 * attr.itemSize);
      layout.setAttribute(name, new THREE.BufferAttribute(values, attr.itemSize, attr.normalized));
    }
    if (source.geometry.index) layout.setIndex([0, 1, 2]);
    const geometryId = mesh.addGeometry(layout);
    const instanceId = mesh.addInstance(geometryId);
    _localMatrix.identity();
    mesh.setMatrixAt(instanceId, _localMatrix);
    // Use the same batchingColor program axis as the live group.
    if (source.material?.vertexColors === true && typeof mesh.setColorAt === 'function') {
      mesh.setColorAt(instanceId, colorFromMaterial(source.material));
    }
  } catch (_) {
    try { mesh.dispose?.(); } catch (_) { /* best effort */ }
    if (material !== source.material) material.dispose?.();
    return null;
  }
  return mesh;
}

// Session-wide record of batch program keys already compiled by a specimen or twin. The
// opening specimen warm and every per-admission twin consult it so a family's USE_BATCHING
// variant links once per session — not once per admission (which on a busy route turned the
// cook's compile lane into the bottleneck and missed the startup readiness deadline). A
// WebGL context loss invalidates every linked program, so the registry clears with it.
// Reserve a family while its compile runs. A retired device or a failed
// admission must never cover or evict a replacement on the current device.
const warmedRigidOpaqueBatchKeys = new Map();
export function isRigidOpaqueBatchProgramWarmed(key) {
  return key != null && warmedRigidOpaqueBatchKeys.has(key);
}
export function noteRigidOpaqueBatchProgramWarmed(key) {
  if (key != null) warmedRigidOpaqueBatchKeys.set(key, null);
}
export function clearRigidOpaqueBatchWarmedKeys() {
  warmedRigidOpaqueBatchKeys.clear();
  // These specimen materials own retained program references. Release each through three's
  // normal material-dispose path, which preserves references held by live/shared materials.
  // Pop before notifying listeners so repeated or reentrant teardown cannot dispose it twice.
  while (retainedRigidOpaqueBatchSpecimenMaterials.length > 0) {
    const material = retainedRigidOpaqueBatchSpecimenMaterials.pop();
    try { material.dispose?.(); } catch (_) { /* continue releasing the remaining owned references */ }
  }
}

// A program dies with its last live material: disposing a specimen's material runs
// releaseProgram() -> gl.deleteProgram, so the key above would claim "warmed" while the
// live cohort's first batch relinks mid-flight (and, being marked warmed, gets no twin).
// Keep each specimen's material alive (its mesh/geometry/textures are still freed) so
// the linked colour and shadow-depth programs stay resident for the session.
const RETAINED_SPECIMEN_MATERIAL_LIMIT = 512;
const retainedRigidOpaqueBatchSpecimenMaterials = [];
/** Retain a specimen material for the session. Returns false (caller disposes) when full. */
export function retainRigidOpaqueBatchSpecimenMaterial(material) {
  if (!material) return false;
  if (retainedRigidOpaqueBatchSpecimenMaterials.includes(material)) return true;
  if (retainedRigidOpaqueBatchSpecimenMaterials.length >= RETAINED_SPECIMEN_MATERIAL_LIMIT) return false;
  retainedRigidOpaqueBatchSpecimenMaterials.push(material);
  return true;
}
export function retainedRigidOpaqueBatchSpecimenMaterialCount() {
  return retainedRigidOpaqueBatchSpecimenMaterials.length;
}

/**
 * Per-admission twin warm. A ship family that first appears mid-flight registers its
 * canonical specimen during this same admission — after the opening cook's registry sweep
 * has already run — so without a twin its USE_BATCHING variant links later, inside the
 * cohort's activation compile. One throwaway BatchedMesh per (material, geometry, lane)
 * group rides THIS admission's own compile instead: the link lands inside the paced
 * boundary the family already pays, and the later cohort activation resolves to a
 * program-cache hit. Mirrors the package-pool instanced-twin contract above the caller.
 * Callers opt in per admission (the ship pipeline flags `rigidOpaqueBatchTwinCohort`);
 * roots the cohort never claims would only pay a link for an unused program.
 */
export function mountRigidOpaqueBatchSpecimenTwins(root, options = {}) {
  if (!root || typeof root.traverse !== 'function' || typeof root.add !== 'function') return null;
  const holder = buildRigidOpaqueBatchSpecimens([root], options);
  if (holder) root.add(holder);
  return holder;
}

export function buildRigidOpaqueBatchSpecimens(roots, options = {}) {
  let plan;
  try {
    plan = planRigidOpaqueBatchSpecimenGroups(roots, {
      getTags: options.getTags,
      // Superset coverage like the cook-time sweep: the live cohort admits transform-only
      // motion-group leaves under attestation, so the twin plan treats every leaf as
      // transform-only rather than risk a missed family paying its link at activation.
      isTransformOnlySource: options.isTransformOnlySource || (() => true),
      isAttestedRigidMotionOwner: options.isAttestedRigidMotionOwner,
      isRenderHookSafe: options.isRenderHookSafe,
    });
  } catch (_) {
    return null;
  }
  if (!plan || !Array.isArray(plan.groups) || plan.groups.length === 0) return null;
  const holder = new THREE.Group();
  holder.name = 'SF_RigidOpaqueBatchTwinHolder';
  for (const group of plan.groups) {
    // Only the first admission of a family pays its twin: a warmed key's USE_BATCHING
    // program is already pinned in the session cache — re-minting would relink nothing.
    if (!group || isRigidOpaqueBatchProgramWarmed(group.key)) continue;
    const twin = mintRigidOpaqueBatchSpecimen(group);
    if (twin) {
      holder.add(twin);
      twin.userData.batchWarmKey = group.key;
      warmedRigidOpaqueBatchKeys.set(group.key, twin);
    }
  }
  return holder.children.length ? holder : null;
}

export function settleRigidOpaqueBatchSpecimenTwins(root, holder, result) {
  if (!holder) return;
  try {
    if (holder.parent === root) root.remove(holder);
    else if (holder.parent) holder.parent.remove(holder);
  } catch (_) { /* a stale parent edge does not keep the pin alive */ }
  // A queued grouped touch may retain the holder or a direct leaf across
  // the compile. Retire both paths before Three releases the data textures.
  const twins = holder.children.slice();
  holder.clear();
  for (const twin of twins) {
    retiredRigidOpaqueMeshes.add(twin);
    twin.visible = false;
    try { twin.dispose?.(); } catch (_) { /* best effort */ }
    const material = twin.material;
    const key = twin.userData.batchWarmKey;
    if (warmedRigidOpaqueBatchKeys.get(key) === twin) {
      if (!result?.skipped && !result?.contextLost && !result?.incomplete && !result?.readinessTimedOut
          && !result?.cancelled && retainRigidOpaqueBatchSpecimenMaterial(material)) {
        noteRigidOpaqueBatchProgramWarmed(key);
        continue;
      }
      warmedRigidOpaqueBatchKeys.delete(key);
    }
    if (typeof material?.dispose === 'function') {
      try { material.dispose(); } catch (_) { /* best effort */ }
    }
  }
}
