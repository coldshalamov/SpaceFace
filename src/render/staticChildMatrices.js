import * as THREE from 'three';
import { hasAttestedIllustratedPlowRimHook } from './shaderPoseProvenance.js';

// The normal Three traversal reads this only on Groups. Symbols keep clones
// and serialised scenes free of the runtime ownership records.
const projectionGroupKey = Symbol.for('spaceface.staticProjectionGroup');
const projectionOwners = new WeakMap();

export function invalidateStaticProjectionGroup(group) {
  const owner = projectionOwners.get(group);
  delete group[projectionGroupKey];
  if (!owner || !projectionOwners.delete(group)) return;
  group.removeEventListener('childadded', owner.listener);
  group.removeEventListener('childremoved', owner.listener);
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
    if (projectionOwners.get(group) === owner) refreshStaticProjectionGroup(group, owner);
  });
}

export function admitStaticProjectionGroup(group) {
  if (group.isGroup !== true) return;
  let owner = projectionOwners.get(group);
  if (owner?.first === Infinity) return;
  if (!owner) {
    const rows = [];
    rows.rebind = rebindProjectionRow;
    owner = { rows, first: 0, members: new WeakMap() };
    // Unique per-owner listener (the rigid dispose form): removing it can
    // never strip a successor's listener, even delegated after a swap.
    owner.listener = (event) => {
      if (projectionOwners.get(group) === owner) scheduleProjectionRefresh(event);
    };
    projectionOwners.set(group, owner);
    try {
      refreshStaticProjectionGroup(group, owner);
      if (!owner.rows.some(Boolean)) {
        // Mirror the rigid dispose guard: a refresh that re-admitted a
        // successor must not strip the successor's rows or ownership.
        if (projectionOwners.get(group) === owner) {
          delete group[projectionGroupKey];
          projectionOwners.delete(group);
        }
        return;
      }
      group.addEventListener('childadded', owner.listener);
      group.addEventListener('childremoved', owner.listener);
    } catch (error) {
      // A throwing attach can re-admit a successor (invalidate + admit
      // inside the override) before the failure surfaces here. Strip the
      // rows key and listeners only while this attempt still owns the
      // group — the same identity guard as the rigid dispose below.
      // Otherwise the successor (resident, first === Infinity) would
      // lose its rows and listeners and never be re-admitted.
      const stillOwner = projectionOwners.get(group) === owner;
      if (stillOwner) {
        delete group[projectionGroupKey];
        projectionOwners.delete(group);
      }
      try {
        if (stillOwner) {
          group.removeEventListener('childadded', owner.listener);
          group.removeEventListener('childremoved', owner.listener);
        }
      } catch { /* preserve the setup failure below */ }
      throw error;
    }
  } else refreshStaticProjectionGroup(group, owner);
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

function refreshStaticProjectionGroup(group, owner) {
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
  // A successor swapped in mid-loop owns the key now; writing these rows
  // would overwrite its presented rows with this stale set.
  if (projectionOwners.get(group) === owner) group[projectionGroupKey] = rows;
}

const nativeMatrixWorldUpdate = THREE.Object3D.prototype.updateMatrixWorld;

function staticLodLeaf(object) {
  if (!object || !object.isMesh || object.isSkinnedMesh || object.isInstancedMesh
      || object.children.length !== 0) return false;
  const data = object.userData || {};
  const tags = data.spacefaceTags || {};
  return !!tags.lod && !tags.drive && !tags.motionGroup && !tags.socket
    && shouldFreezeStaticChild(object, null);
}

function updateStaticLodLeafMatrixWorld(force) {
  // Invisible LOD geometry has no draw or shadow consumer. Defer only this leaf's
  // presentation transform; explicit bounds/socket/world queries still run the
  // normal Three methods outside the presentation pass. A live child graft or
  // newly added runtime tag immediately defeats the skip in retail as well as dev.
  if (THREE.Object3D._sfPresentedMatrixPass && this.visible === false && staticLodLeaf(this)) {
    this.matrixWorldNeedsUpdate = true;
    // A clean sfMatrixFrozen ancestor otherwise hides this pending flag from
    // the vendor traversal when the parent stops moving before LOD re-entry.
    // Keep the dirty leaf reachable without forcing any ancestor world product.
    for (let node = this.parent; node; node = node.parent) {
      const data = node.userData;
      if (!data || data.sfMatrixFrozen !== true) break;
      data.sfMatrixFrozen = false;
    }
    return;
  }
  nativeMatrixWorldUpdate.call(this, force);
}

// Install at the authored LOD binding boundary, where the exact primitive tags
// and runtime dependencies are known. Shared function, no per-frame allocations,
// and no prototype patch: cameras, bones, animation, sockets and custom matrix
// implementations remain wholly owned by Three or their existing updater.
export function installStaticLodLeafMatrixUpdate(object) {
  if (!staticLodLeaf(object)) return false;
  if (object.updateMatrixWorld === updateStaticLodLeafMatrixWorld) return true;
  if (object.updateMatrixWorld !== nativeMatrixWorldUpdate) return false;
  object.updateMatrixWorld = updateStaticLodLeafMatrixWorld;
  return true;
}

// A body's parts in tree order, one row each, built when the crowd compiles the
// body and dropped the moment its tree changes shape. The matrix pass walks the
// rows once and leaves what is hidden beside them; the crowd and the projector
// read that instead of climbing or walking the tree again.
const MOVED = 1;
export const BODY_HIDDEN = 4;

// The scene pass whose rows are current. The renderer clears it once that picture is listed.
export const bodyPass = THREE.Object3D._sfBodyPass = { serial: 0, scene: null };

// A refit or a change of detail can hand hundreds of parts to a carrier
// together. Toggle one bit per handoff, then publish both lists in source
// order on the next read. A temporary cover can return a part mid-frame.
const CUSTOM = 1, DRAW = 2, BORROWED = 4, MESH_RUN = 8;

class BodyTable {
  constructor(nodes, parents) {
    this.nodes = nodes;
    this.parents = Int32Array.from(parents);
    this.flags = new Uint8Array(nodes.length);
    this.state = new Uint8Array(nodes.length);
    this.ends = new Uint32Array(nodes.length);
    this.groups = [];
    this.lists = true;
    this.serial = -1;
    this.dirty = true;
    this.indices = [];
    this.orderGroups = [];
  }

  setDirect(i, direct) {
    if (!this.lists || !(this.flags[i] & DRAW)) return;
    const next = direct ? this.flags[i] & ~BORROWED : this.flags[i] | BORROWED;
    if (next === this.flags[i]) return;
    this.flags[i] = next;
    this.dirty = true;
  }

  publish() {
    const { flags, groups, indices, orderGroups } = this;
    let n = 0;
    for (let i = 0; i < flags.length; i++) {
      if ((flags[i] & (DRAW | BORROWED)) !== DRAW) continue;
      indices[n] = i;
      orderGroups[n++] = groups[i];
    }
    indices.length = orderGroups.length = n;
    this.dirty = false;
  }

  get draws() { if (this.dirty) this.publish(); return this.indices; }
  get orders() { if (this.dirty) this.publish(); return this.orderGroups; }
}

export function createBodyTable(nodes, parents) {
  const body = new BodyTable(nodes, parents);
  const { flags, groups, ends } = body;
  let first = 1;
  for (let i = 0; i < nodes.length; ++i) {
    const node = nodes[i];
    if (node.updateMatrixWorld !== nativeMatrixWorldUpdate
        && node.updateMatrixWorld !== updateStaticLodLeafMatrixWorld) flags[i] = CUSTOM;
    // A run of sibling meshes has one parent pose. Only leaf rows may
    // borrow the otherwise unused subtree end. A graft rebuilds this table.
    if (!i || !node.isMesh || (flags[i] & CUSTOM) || node.children.length || needsHiddenWorldMatrix(node)) {
      first = i + 1;
    } else {
      if (parents[i] !== parents[first]) first = i;
      if (i - first >= 2) {
        flags[first] |= MESH_RUN;
        ends[first] = i + 1;
      }
    }
    groups[i] = node.isGroup ? node : i ? groups[parents[i]] : null;
    // Detail switches and rigid copies retain their ordinary traversal.
    if (node.isLOD || node.sfRigidGroup?.batch) body.lists = false;
    if (!node.isGroup && (node.isLight || node.isLightProbeGrid || node.isSprite
        || node.isMesh || node.isLine || node.isPoints || (node.geometry && node.material))) flags[i] |= DRAW;
  }
  // Depth-first order gives each hidden branch a single skip distance.
  for (let i = nodes.length - 1; i > 0; i--) {
    if (!ends[parents[i]]) ends[parents[i]] = ends[i] || i + 1;
  }
  return body;
}

// Keep the many hull plates in their own loop so its property reads see
// only meshes, even in a body with many node types. They share the force and
// visibility inherited from the mount, but not their LOD, animation, local
// dirt or world ownership. All of those can change without a refit.
function updateMeshRun(nodes, state, first, end, above) {
  const hidden = above & BODY_HIDDEN, moved = above & MOVED;
  for (let i = first; i < end; i++) {
    const node = nodes[i];
    if (node.visible === false) {
      if (moved || node.matrixAutoUpdate) node.matrixWorldNeedsUpdate = true;
      state[i] = BODY_HIDDEN;
      continue;
    }
    if (node.matrixAutoUpdate) {
      if (node.sfComposeLocal) node.sfComposeLocal();
      else node.updateMatrix();
    }
    if (!moved && !node.matrixWorldNeedsUpdate) {
      state[i] = hidden;
      continue;
    }
    if (node.matrixWorldAutoUpdate || node.userData.sfStaticWorld === true) {
      if (node.parent) node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
      else node.matrixWorld.copy(node.matrix);
    }
    node.matrixWorldNeedsUpdate = false;
    state[i] = MOVED | hidden;
  }
}

export function updateBodyTable(body, force) {
  const { nodes, parents, flags, state, ends } = body;
  body.serial = bodyPass.serial;
  for (let i = 0; i < nodes.length; ++i) {
    const node = nodes[i], above = i ? state[parents[i]] : (force ? MOVED : 0);
    if (flags[i] & MESH_RUN) {
      const end = ends[i];
      updateMeshRun(nodes, state, i, end, above);
      i = end - 1;
      continue;
    }
    let hidden = above & BODY_HIDDEN;
    if (node.visible === false) {
      // Hidden parts owe their latest pose on re-entry. Lights, cameras and
      // bones are read whether or not they are shown.
      if (i && !node.isCamera && !node.isLight && !node.isBone) {
        if ((above & MOVED) || node.matrixAutoUpdate) node.matrixWorldNeedsUpdate = true;
        const end = ends[i];
        if (end) {
          state.fill(BODY_HIDDEN, i, end);
          i = end - 1;
        } else state[i] = BODY_HIDDEN;
        continue;
      }
      hidden = BODY_HIDDEN;
    }
    if (flags[i] & CUSTOM) {
      node.updateMatrixWorld((above & MOVED) !== 0);
      state[i] = MOVED | hidden;
      continue;
    }
    if (node.matrixAutoUpdate) {
      if (node.sfComposeLocal) node.sfComposeLocal();
      else node.updateMatrix();
    }
    if (!node.matrixWorldNeedsUpdate && !(above & MOVED)) {
      state[i] = hidden;
      continue;
    }
    if (node.matrixWorldAutoUpdate || node.userData.sfStaticWorld === true) {
      if (node.parent) node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
      else node.matrixWorld.copy(node.matrix);
    }
    node.matrixWorldNeedsUpdate = false;
    state[i] = MOVED | hidden;
  }
}

// The tree walk trusts marks these rows do not maintain, so hand it a moved root.
export function releaseBodyTable(root) {
  if (!root.sfBody) return;
  root.sfBody = null;
  root.matrixWorldNeedsUpdate = true;
}

// Cameras, lights and bones have consumers outside the visible draw list.
// These are Three class markers, stable for a root's entire scene membership.
export function needsHiddenWorldMatrix(root) {
  return !!(root.isCamera || root.isLight || root.isBone);
}

function presentRoot(root, parent, needsHidden, force) {
  if ((root.visible === false || parent?.visible === false) && !needsHidden) {
    // Keep the debt through hidden frames, even if an explicit world query
    // consumed the flag in between. Re-entry propagates it down the branch.
    if (!root.matrixWorldNeedsUpdate) root.matrixWorldNeedsUpdate = true;
    return;
  }
  const body = root.sfBody;
  if (body) updateBodyTable(body, force);
  else root.updateMatrixWorld(force);
}

// Map.forEach preserves mount order through grafts and removals. Its receiver
// is the common scene parent, so no per-frame entry pairs or closures.
function presentMember(needsHidden, root) { presentRoot(root, this, needsHidden, false); }
function forceMember(needsHidden, root) { presentRoot(root, this, needsHidden, true); }

// Standalone callers can also supply an iterable of roots with mixed parents.
export function updatePresentedObjectMatrices(roots, force, scene = null) {
  const previous = THREE.Object3D._sfPresentedMatrixPass;
  THREE.Object3D._sfPresentedMatrixPass = true;
  try {
    if (scene) roots.forEach(force ? forceMember : presentMember, scene);
    else for (const root of roots) presentRoot(root, root.parent, needsHiddenWorldMatrix(root), force);
  } finally {
    THREE.Object3D._sfPresentedMatrixPass = previous;
  }
}

// Freeze local matrices on static children.
//
// The root still poses every frame (position/rotation writes + matrixAutoUpdate). Interior plates,
// merged hull groups, and landmark props do not move in local space, so recomputing their local
// matrix every updateMatrixWorld is dead work. Sockets, lights, cameras, and tagged animated
// nodes stay live.
//
// sfMatrixFrozen marks every node whose subtree is fully frozen (post-order: node and all of its
// children have matrixAutoUpdate === false). The vendored updateMatrixWorld override in
// vendor/three.module.js skips descending into a marked node on clean frames — under force === true
// (an ancestor rewrote) it still descends, so world matrices stay identical to the unpatched walk.
// Object3D.add()/attach() clear the mark up the ancestor chain, so content grafted under a frozen
// subtree is walked normally until the next freeze re-marks it.

export function shouldFreezeStaticChild(object, root) {
  if (!object || object === root) return false;
  if (root && root.userData && root.userData.hull === object) return false;
  if (object.isLight || object.isCamera) return false;
  const userData = object.userData || {};
  if (userData.spacefaceSocket || userData.animated || userData.hlod) return false;
  if (userData.updateRuntimeState || userData.updateDriveState || userData.updateLod) return false;
  const tags = userData.spacefaceTags;
  if (tags && (tags.animated || tags.fan || tags.turret || tags.drive || tags.motionGroup || tags.socket)) return false;
  if (object.name === 'Retro_Bow_Assembly') return false;
  return true;
}

// The patched renderer updates fixed worlds only when a parent or the local
// transform actually changed. Leave unpatched Three and externally managed
// matrices (instance carriers, cameras, bones) with their existing owners.
function freezeLocal(object, compose = true) {
  object.matrixAutoUpdate = false;
  // An already claimed static world has a signature-aware updateMatrix:
  // it picks up later TRS edits without rewriting an unchanged local.
  const owned = object.userData?.sfStaticWorld === true;
  if (compose || (owned && object.sfTransformSig)) object.updateMatrix?.();
  else {
    object.matrixWorldNeedsUpdate = true;
    // A clone carries the ownership flag and matrix, but no local signature.
    if (owned) object.sfOwnStaticWorld?.();
  }
  if (object.matrixWorldAutoUpdate && object.sfOwnStaticWorld
      && !object.isSkinnedMesh && !object.isBone && !object.isInstancedMesh
      && !object.isBatchedMesh && !object.isLOD) object.sfOwnStaticWorld();
}

const localSphere = new THREE.Sphere();

// Build conservative local bounds bottom-up, once at asset admission. Only
// collapse branches entirely composed of rigid meshes. A light, socket,
// unbounded effect or instance pool keeps the ordinary traversal.
function admitRigidGroup(group) {
  if (!group.isGroup || !group.sfOwnStaticWorld) return;
  group.sfRigidGroup?.dispose();
  const children = group.children;
  if (children.length < 2) return;
  const sphere = new THREE.Sphere();
  let copies = children.length >= 4;
  const first = children[0];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!child.userData.sfMatrixFrozen || !child.userData.sfStaticWorld) return;
    let bounds;
    if (child.sfRigidGroup) {
      bounds = child.sfRigidGroup.sphere;
      copies = false;
    } else {
      const geometry = child.geometry;
      if (!child.isMesh || child.children.length || !child.frustumCulled || child.boundingSphere !== undefined
          || child.morphTargetInfluences || !geometry?.attributes?.position
          || geometry.isInstancedBufferGeometry || geometry.attributes.position.usage !== THREE.StaticDrawUsage) return;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      bounds = geometry.boundingSphere;
      if (copies && (geometry !== first.geometry || child.material !== first.material
          || child.renderOrder !== first.renderOrder || child.receiveShadow !== first.receiveShadow
          || child.castShadow !== first.castShadow || child.matrix.determinant() <= 0
          || Object.hasOwn(child, 'onBeforeRender') || Object.hasOwn(child, 'onAfterRender'))) copies = false;
    }
    if (!bounds || bounds.isEmpty() || !Number.isFinite(bounds.radius)) return;
    sphere.union(localSphere.copy(bounds).applyMatrix4(child.matrix));
  }
  const material = first.material;
  // No replacement of scene children. Picking, attachments, shadows, opening
  // receipts and partial visibility continue to own the original objects.
  let batch = null;
  if (copies && (material?.isMeshStandardMaterial || material?.isMeshBasicMaterial)
      && !material.transparent && !material.transmission && material.depthWrite && material.depthTest
      && (!Object.hasOwn(material, 'onBeforeRender') || hasAttestedIllustratedPlowRimHook(material))) {
    batch = new THREE.InstancedMesh(first.geometry, material, children.length);
    batch.sfMarkedBy = first;
    batch.sfAdmittedHook = material.onBeforeRender;
    batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder;
    batch.boundingSphere = sphere;
    batch.matrixWorld = group.matrixWorld;
    batch.matrixAutoUpdate = batch.matrixWorldAutoUpdate = false;
    for (let i = 0; i < children.length; i++) batch.setMatrixAt(i, children[i].matrix);
  }
  function dispose() {
    if (group.sfRigidGroup?.dispose !== dispose) return;
    group.sfRigidGroup = null;
    if (batch) {
      group.removeEventListener('childremoved', dispose);
      group.removeEventListener('removed', dispose);
      batch.dispose();
    }
  }
  group.sfRigidGroup = { sphere, world: new THREE.Sphere(), batch, dispose };
  if (batch) {
    try {
      group.addEventListener('childremoved', dispose);
      group.addEventListener('removed', dispose);
    } catch (error) {
      // A half-attached subscription would outlive the teardown event it
      // missed. Retire through dispose() — it drops both listeners before
      // disposing the batch and clears sfRigidGroup — then surface the
      // setup failure. A retry re-admits from scratch.
      try { dispose(); } catch { /* preserve the setup failure below */ }
      throw error;
    }
  }
}

// Static placement and temporary culling share one freeze rule. Only a
// placement can hand local matrices to the rigid-group renderer. Cull
// stamps restore exactly those live nodes that the cull pass suspended.
function freezeChild(node, root) {
  if (!shouldFreezeStaticChild(node, root)) return 0;
  // Station depth shells store the whole chain up to the moving mount in
  // matrix alone. Recomposing a manual child from TRS loses that offset
  // (and any shear). Placement roots still compose their authored pose.
  freezeLocal(node, node.matrixAutoUpdate !== false);
  return 1;
}

function hideChild(node, root) {
  if (node.matrixAutoUpdate === false || !shouldFreezeStaticChild(node, root)) return 0;
  node.matrixAutoUpdate = false;
  node.updateMatrix?.();
  (node.userData ||= {}).sfCullFrozen = true;
  return 1;
}

function restoreChild(node) {
  if (node.userData?.sfCullFrozen !== true) return 0;
  node.matrixAutoUpdate = true;
  delete node.userData.sfCullFrozen;
  // A parked restore must already allow the live branch to update. Frozen
  // chains are contiguous, so the first clear mark finishes the climb.
  if (node.userData.sfMatrixFrozen) node.userData.sfMatrixFrozen = false;
  for (let p = node.parent; p?.userData?.sfMatrixFrozen === true; p = p.parent) {
    p.userData.sfMatrixFrozen = false;
  }
  return 1;
}

function fullyFrozen(node) {
  if (node.matrixAutoUpdate !== false) return false;
  const children = node.children;
  for (let i = 0; i < (children?.length || 0); i++) {
    if (children[i].userData?.sfMatrixFrozen !== true) return false;
  }
  return true;
}

function markBranch(node, admit) {
  if (admit) {
    if (node.isGroup && node.children?.length >= 4) admitStaticProjectionGroup(node);
    admitRigidGroup(node);
  }
  if (node.userData && (node.matrixAutoUpdate === false || node.userData.sfMatrixFrozen)) {
    node.userData.sfMatrixFrozen = fullyFrozen(node);
  }
}

function finishBranch(root, restoring) {
  if (restoring) {
    for (let p = root.parent; p; p = p.parent) {
      if (p.userData?.sfMatrixFrozen) p.userData.sfMatrixFrozen = false;
    }
    root.matrixWorldNeedsUpdate = true;
  } else {
    for (let p = root.parent; p && fullyFrozen(p); p = p.parent) p.userData.sfMatrixFrozen = true;
  }
}

// Synchronous owners edit on the way down and mark on the way back up.
// No second traversal or array of every node, even on a large hull.
function editBranch(node, root, edit) {
  let count = edit ? edit(node, root) : 0;
  const children = node.children;
  for (let i = 0; i < (children?.length || 0); i++) count += editBranch(children[i], root, edit);
  markBranch(node, !edit || edit === freezeChild);
  return count;
}

function editSubtree(root, edit) {
  if (!root || (edit && edit !== restoreChild && typeof root.traverse !== 'function')) return 0;
  const count = editBranch(root, root, edit);
  finishBranch(root, edit === restoreChild);
  return count;
}

// Paced owners keep the same 1,024-node yield points. Visit in tree order
// before any marks are published, then mark descendants before parents.
function* editSubtreeSteps(root, edit) {
  if (!root || (edit !== restoreChild && typeof root.traverse !== 'function')) return 0;
  const order = [], stack = [root];
  let count = 0, complete = false;
  try {
    while (stack.length) {
      const node = stack.pop();
      order.push(node);
      count += edit(node, root);
      const children = node.children;
      for (let i = (children?.length || 0) - 1; i >= 0; i--) stack.push(children[i]);
      if (order.length % 1024 === 0) yield;
    }
    for (let i = order.length - 1; i >= 0; i--) {
      markBranch(order[i], edit === freezeChild);
      if (i % 1024 === 0) yield;
    }
    finishBranch(root, edit === restoreChild);
    complete = true;
    return count;
  } finally {
    // A cancelled restore may still have unvisited stamps. Re-arm the
    // visible-loop queue, including when cancellation followed a re-cull.
    if (!complete && edit === restoreChild && root.userData) root.userData.sfHiddenFrozen = true;
  }
}

export function freezeStaticChildMatrices(root) {
  return editSubtree(root, freezeChild);
}

export function freezeStaticChildMatricesSteps(root) {
  return editSubtreeSteps(root, freezeChild);
}

// Only placement owners can opt out of the scene walk. A temporary cull freeze
// also sets sfMatrixFrozen, but has no such contract. Keep this out of clones.
const placedRoots = new WeakSet();

function notePlacement(root) {
  placedRoots.add(root);
  if (root.parent?.isScene) root.parent.dispatchEvent({ type: 'staticplacement', child: root });
}

export function isStaticPlacement(root) {
  return placedRoots.has(root) && root.userData.sfMatrixFrozen === true && !root.matrixAutoUpdate;
}

// For entity roots whose local transform is written only at mount/seat/repose (stations, wrecks,
// asteroids, planet sites, place boundaries): stop the per-frame compose as well so the subtree
// below can actually prune out of the walk. Every transform writer on such a root must call
// updateMatrix() after writing (the pose paths gate this on matrixAutoUpdate === false).
export function freezeStaticTransformRoot(root) {
  if (!root) return;
  freezeLocal(root);
  editSubtree(root, null);
  notePlacement(root);
}

// Same output as freezeStaticTransformRoot for callers that just ran a
// freezeStaticChildMatrices pass on this root: every descendant's sfMatrixFrozen
// stamp is already current, so the root's own mark resolves from its children's
// flags — O(degree) instead of a second whole-subtree post-order walk.
export function freezeStaticTransformRootMarked(root) {
  if (!root) return;
  freezeLocal(root);
  markBranch(root, false);
  finishBranch(root, false);
  notePlacement(root);
}

export function freezeHiddenSubtreeMatrices(root) {
  return editSubtree(root, hideChild);
}

export function unfreezeHiddenSubtreeMatrices(root) {
  return editSubtree(root, restoreChild);
}

export function freezeHiddenSubtreeMatricesSteps(root) {
  return editSubtreeSteps(root, hideChild);
}

export function unfreezeHiddenSubtreeMatricesSteps(root) {
  return editSubtreeSteps(root, restoreChild);
}

// Explicit dirty() for the rare move of a node inside a frozen subtree: release the stale
// sfMatrixFrozen marks on the node and its ancestors first — the vendored walk prunes on an
// ancestor's clean mark, so a mark left over a moved node hides every later needsUpdate write
// below it (the same clear the vendored add()/attach() hooks and markAnimated() already run).
// Then recompose its local matrix and refresh it plus every descendant's world matrix
// immediately — updateWorldMatrix bypasses the pruned walk, so this frame's pose always lands.
export function refreshStaticTransform(node) {
  if (!node) return;
  for (let walk = node; walk; walk = walk.parent) {
    const data = walk.userData;
    if (data && data.sfMatrixFrozen === true) data.sfMatrixFrozen = false;
  }
  if (typeof node.updateMatrix === 'function') node.updateMatrix();
  if (typeof node.updateWorldMatrix === 'function') node.updateWorldMatrix(false, true);
}

// Stepped twin of Object3D#updateMatrixWorld: identical per-node semantics — auto
// matrix compose, needsUpdate-or-force world recompute with flag clear, force
// propagation — walked iteratively so a forced whole-scene refresh yields at
// stride boundaries instead of landing atomically inside the boot census.
// Subclass overrides (SkinnedMesh bind, Camera inverse) own their subtree
// atomically; sibling world updates are order-independent, so delegating them at
// push time preserves the result.
export function* updateMatrixWorldSteps(root, force) {
  if (!root) return;
  const base = THREE && THREE.Object3D && THREE.Object3D.prototype
    ? THREE.Object3D.prototype.updateMatrixWorld
    : null;
  if (typeof root.updateMatrixWorld !== 'function' || !base || root.updateMatrixWorld !== base) {
    root.updateMatrixWorld(force);
    return;
  }
  const stack = [[root, force === true]];
  let visited = 0;
  while (stack.length > 0) {
    const [object, entryForce] = stack.pop();
    if ((++visited % 2048) === 0) yield;
    if (object.matrixAutoUpdate) object.updateMatrix();
    let childForce = entryForce;
    if (object.matrixWorldNeedsUpdate || entryForce) {
      if (object.matrixWorldAutoUpdate === true || object.userData?.sfStaticWorld === true) {
        if (!object.parent) object.matrixWorld.copy(object.matrix);
        else object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      }
      object.matrixWorldNeedsUpdate = false;
      childForce = true;
    }
    const children = object.children;
    if (!Array.isArray(children)) continue;
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const child = children[i];
      if (!child || typeof child.updateMatrixWorld !== 'function') continue;
      // Vendored frozen-subtree elision: under !childForce a clean sfMatrixFrozen
      // subtree's world matrices are already final, so the descent is skippable
      // (the vendored override documents identical output either way).
      if (!childForce && child.matrixWorldNeedsUpdate === false
          && child.userData && child.userData.sfMatrixFrozen === true) continue;
      if (child.updateMatrixWorld !== base) child.updateMatrixWorld(childForce);
      else stack.push([child, childForce]);
    }
  }
}
