// Asset admission finalizes the attribute map before publishing a rigid layout.
// Vertex/index data and draw ranges remain mutable; layout changes replace the map.
const rigidLayouts = new WeakMap();
// The normal Three traversal reads this only on Groups. Symbols keep clones
// and serialised scenes free of the runtime ownership records.
const projectionGroupKey = Symbol.for('spaceface.compiledProjectionGroup');
const projectionOwners = new WeakMap();

export function invalidateCompiledProjectionGroup(group) {
  delete group[projectionGroupKey];
  if (!projectionOwners.delete(group)) return;
  group.removeEventListener('childadded', scheduleProjectionRefresh);
  group.removeEventListener('childremoved', scheduleProjectionRefresh);
}

function scheduleProjectionRefresh({ target: group, type, child }) {
  const owner = projectionOwners.get(group);
  if (!owner) return;
  // Three appends children and shifts the suffix on removal. Batch temporary
  // GPU staging moves without ever presenting stale child order.
  const start = type === 'childadded' ? group.children.length - 1 : owner.members.get(child)?.index ?? 0;
  const pending = owner.first !== Infinity;
  owner.first = Math.min(owner.first, start);
  if (pending) return;
  delete group[projectionGroupKey];
  queueMicrotask(() => {
    if (projectionOwners.get(group) === owner) refreshCompiledProjectionGroup(group, owner);
  });
}

export function admitCompiledProjectionGroup(group) {
  if (group.isGroup !== true) return;
  let owner = projectionOwners.get(group);
  if (owner?.first === Infinity) return;
  if (!owner) {
    const rows = [];
    rows.rebind = rebindProjectionRow;
    owner = { rows, first: 0, members: new WeakMap() };
    projectionOwners.set(group, owner);
    refreshCompiledProjectionGroup(group, owner);
    if (!rows.some(Boolean)) {
      delete group[projectionGroupKey];
      projectionOwners.delete(group);
      return;
    }
    group.addEventListener('childadded', scheduleProjectionRefresh);
    group.addEventListener('childremoved', scheduleProjectionRefresh);
  } else refreshCompiledProjectionGroup(group, owner);
}

function projectionRow(object, index) {
  if (object.isMesh !== true || object.isLOD || object.isLight ||
      object.isSkinnedMesh || object.isBatchedMesh ||
      (object.type !== 'Mesh' && object.type !== 'InstancedMesh') ||
      object.matrixAutoUpdate !== false || object.children.length !== 0) return null;

  const { geometry, material } = object;
  if (geometry?.isBufferGeometry !== true || material?.isMaterial !== true ||
      Array.isArray(material) || object.morphTargetInfluences || object.morphTexture) return null;
  for (const name in geometry.morphAttributes) if (geometry.morphAttributes[name]?.length) return null;

  if (object.isInstancedMesh === true) {
    const sphere = object.boundingSphere;
    if (sphere == null || !Number.isFinite(sphere.radius) ||
        (object.count > 0 && sphere.radius < 0) ||
        !Number.isFinite(sphere.center.x) || !Number.isFinite(sphere.center.y) ||
        !Number.isFinite(sphere.center.z)) return null;
  }
  return { object, geometry, material, index };
}

// The projector already compares the live resources. A mesh swap emits no
// child event, so repair just that row where the mismatch was observed.
function rebindProjectionRow(group, index, child) {
  const owner = projectionOwners.get(group);
  if (!owner) return;
  const row = projectionRow(child, index);
  owner.rows[index] = row;
  if (row) owner.members.set(child, row);
  else owner.members.delete(child);
}

function refreshCompiledProjectionGroup(group, owner) {
  const { rows, members } = owner;
  const children = group.children;
  for (let i = owner.first; i < children.length; i++) {
    const child = children[i];
    const row = members.get(child);
    if (row && row.geometry === child.geometry && row.material === child.material && !child.children.length) {
      row.index = i;
      rows[i] = row;
    } else rebindProjectionRow(group, i, child);
  }
  rows.length = children.length;
  owner.first = Infinity;
  group[projectionGroupKey] = rows;
}

export function invalidateCompiledRigidLayout(geometry) {
  if (!rigidLayouts.delete(geometry)) return;
  geometry.removeEventListener('dispose', disposeCompiledRigidLayout);
}

function disposeCompiledRigidLayout(event) {
  invalidateCompiledRigidLayout(event.target);
}

export function admitCompiledRigidLayout(geometry) {
  const { attributes, index } = geometry;
  const current = rigidLayouts.get(geometry);
  if (current?.attributes === attributes && current.index === index) return true;
  if (index?.isBufferAttribute !== true || !Object.isFrozen(attributes)) return false;
  for (const { value: attribute } of Object.values(Object.getOwnPropertyDescriptors(attributes))) {
    if (attribute?.isBufferAttribute !== true || attribute.isInterleavedBufferAttribute ||
        attribute.isInstancedBufferAttribute || attribute.isGLBufferAttribute) return false;
  }
  if (!current) geometry.addEventListener('dispose', disposeCompiledRigidLayout);
  rigidLayouts.set(geometry, { attributes, index });
  return true;
}

// A row describes the indexed triangle span shared by the world, AO, and shadow
// passes. Three still owns visibility, material variants, upload, and ordering.
export function createCompiledWorldDrawCommands() {
  const rowsByObject = new WeakMap();
  const metrics = {
    color: 0, normal: 0, depth: 0, program: 0, binding: 0, layout: 0,
    projectionGroups: 0, projectionMeshes: 0,
  };

  function resolve(object, geometry, sourceMaterial, group) {
    const { index, drawRange } = geometry;
    if (index === null || sourceMaterial.wireframe === true) return null;

    let rows = rowsByObject.get(object);
    if (rows === undefined || rows.geometry !== geometry) {
      rows = { geometry, whole: null, groups: new WeakMap() };
      rowsByObject.set(object, rows);
    }

    let row = group === null ? rows.whole : rows.groups.get(group);
    const groupStart = group === null ? 0 : group.start;
    const groupCount = group === null ? Infinity : group.count;
    if (row === undefined || row === null) {
      row = { geometry, group };
      if (group === null) rows.whole = row;
      else rows.groups.set(group, row);
    } else if (row.sourceMaterial === sourceMaterial && row.index === index && row.indexCount === index.count &&
        row.rangeStart === drawRange.start && row.rangeCount === drawRange.count &&
        row.groupStart === groupStart && row.groupCount === groupCount) {
      return row;
    }

    const start = Math.max(0, drawRange.start, groupStart);
    const end = Math.min(index.count, drawRange.start + drawRange.count, groupStart + groupCount);
    row.sourceMaterial = sourceMaterial;
    row.index = index;
    row.indexCount = index.count;
    row.rangeStart = drawRange.start;
    row.rangeCount = drawRange.count;
    row.groupStart = groupStart;
    row.groupCount = groupCount;
    row.start = start;
    row.count = end - start;
    return row;
  }

  function layoutFor(geometry, index) {
    const layout = rigidLayouts.get(geometry);
    return layout?.attributes === geometry.attributes && layout?.index === index ? layout : null;
  }

  return { resolve, layoutFor, projectionGroupKey, metrics };
}
