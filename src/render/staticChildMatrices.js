import * as THREE from 'three';
import { hasAttestedIllustratedPlowRimHook } from './illustratedSurface.js';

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
const MOVED = 1, SKIPPED = 2;
export const BODY_HIDDEN = 4;

// The scene pass whose rows are current. The renderer clears it once that picture is listed.
export const bodyPass = THREE.Object3D._sfBodyPass = { serial: 0, scene: null };

export function createBodyTable(nodes, parents) {
  const own = [], draws = [], orders = [], groups = [];
  let lists = true;
  for (let i = 0; i < nodes.length; ++i) {
    const node = nodes[i];
    // Cameras and other bodies with a matrix rule of their own keep it.
    own[i] = node.updateMatrixWorld !== nativeMatrixWorldUpdate
      && node.updateMatrixWorld !== updateStaticLodLeafMatrixWorld;
    groups[i] = node.isGroup ? node : i ? groups[parents[i]] : null;
    // A detail switch picks its child inside the walk, and four or more loose
    // copies share one draw there. Both keep the ordinary walk.
    if (node.isLOD || node.sfRigidGroup?.batch) lists = false;
    if (node.isGroup) continue;
    if (node.isLight || node.isLightProbeGrid || node.isSprite || node.isMesh || node.isLine || node.isPoints
        || (node.geometry && node.material)) {
      draws.push(i);
      orders.push(groups[i]);
    }
  }
  return { nodes, parents: Int32Array.from(parents), own, draws, orders, lists,
    state: new Uint8Array(nodes.length), serial: -1 };
}

// A part's matrix never projects, so its bottom row stays 0 0 0 1 and the terms
// that multiply by it drop out of the ordinary product unchanged.
function placePart(out, a, b) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a4 = a[4], a5 = a[5], a6 = a[6], a8 = a[8], a9 = a[9], a10 = a[10];
  for (let c = 0; c < 12; c += 4) {
    const x = b[c], y = b[c + 1], z = b[c + 2];
    out[c] = a0 * x + a4 * y + a8 * z;
    out[c + 1] = a1 * x + a5 * y + a9 * z;
    out[c + 2] = a2 * x + a6 * y + a10 * z;
    out[c + 3] = 0;
  }
  const x = b[12], y = b[13], z = b[14];
  out[12] = a0 * x + a4 * y + a8 * z + a[12];
  out[13] = a1 * x + a5 * y + a9 * z + a[13];
  out[14] = a2 * x + a6 * y + a10 * z + a[14];
  out[15] = 1;
}

export function updateBodyTable(body, force) {
  const { nodes, parents, own, state } = body;
  body.serial = bodyPass.serial;
  for (let i = 0; i < nodes.length; ++i) {
    const node = nodes[i], above = i ? state[parents[i]] : (force ? MOVED : 0);
    if (above & SKIPPED) {
      state[i] = SKIPPED | BODY_HIDDEN;
      continue;
    }
    let hidden = above & BODY_HIDDEN;
    if (node.visible === false) {
      // Hidden parts owe their latest pose on re-entry. Lights, cameras and
      // bones are read whether or not they are shown.
      if (i && !node.isCamera && !node.isLight && !node.isBone) {
        if ((above & MOVED) || node.matrixAutoUpdate) node.matrixWorldNeedsUpdate = true;
        state[i] = SKIPPED | BODY_HIDDEN;
        continue;
      }
      hidden = BODY_HIDDEN;
    }
    if (own[i]) {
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
      if (node.parent) placePart(node.matrixWorld.elements, node.parent.matrixWorld.elements, node.matrix.elements);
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

// One pass per roster, including inactive LOD handling in the vendored
// traversal. A hidden root always owes its latest world pose on re-entry.
export function updatePresentedObjectMatrices(roots, force) {
  const previous = THREE.Object3D._sfPresentedMatrixPass;
  THREE.Object3D._sfPresentedMatrixPass = true;
  try {
    for (const root of roots) {
      if ((root.visible === false || root.parent?.visible === false)
          && !root.isCamera && !root.isLight && !root.isBone) {
        root.matrixWorldNeedsUpdate = true;
        continue;
      }
      if (root.sfBody) updateBodyTable(root.sfBody, force);
      else root.updateMatrixWorld(force);
    }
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
function freezeLocal(object) {
  object.matrixAutoUpdate = false;
  object.updateMatrix?.();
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

// Post-order: a node is markable only when it cannot recompose (matrixAutoUpdate === false) and
// every child is itself a fully frozen subtree. Clearing on unmarkable nodes keeps re-freezes
// self-healing after a graft changed the shape.
function markStaticMatrixSubtrees(node) {
  const children = node.children || [];
  let frozen = node.matrixAutoUpdate === false;
  for (let i = 0; i < children.length; i++) {
    if (!markStaticMatrixSubtrees(children[i])) frozen = false;
  }
  if (node.isGroup && children.length >= 4) admitStaticProjectionGroup(node);
  admitRigidGroup(node);
  if (node.userData) {
    if (frozen) node.userData.sfMatrixFrozen = true;
    else if (node.userData.sfMatrixFrozen) node.userData.sfMatrixFrozen = false;
  }
  return frozen;
}

// Ancestors of the frozen root qualify for the mark too once every branch below them is static —
// this is how a boundary root frozen before its authored graft arrives re-marks after the graft's
// own freeze pass.
function remarkStaticMatrixAncestors(root) {
  for (let node = root && root.parent; node; node = node.parent) {
    if (node.matrixAutoUpdate !== false) break;
    const children = node.children || [];
    let frozen = children.length > 0;
    for (let i = 0; i < children.length; i++) {
      const ud = children[i].userData;
      if (!(ud && ud.sfMatrixFrozen === true)) { frozen = false; break; }
    }
    if (!frozen) break;
    node.userData.sfMatrixFrozen = true;
  }
}

export function freezeStaticChildMatrices(root) {
  if (!root || typeof root.traverse !== 'function') return 0;
  let frozen = 0;
  root.traverse((object) => {
    if (!shouldFreezeStaticChild(object, root)) return;
    freezeLocal(object);
    frozen += 1;
  });
  markStaticMatrixSubtrees(root);
  remarkStaticMatrixAncestors(root);
  return frozen;
}

// Stepped twin: same pre-order freeze pass + post-order mark, driven iteratively
// so a packaged-size subtree yields at stride boundaries inside a paced commit
// leg instead of landing both walks atomically. Sync callers keep the frozen
// traverse above (identical output).
export function* freezeStaticChildMatricesSteps(root) {
  if (!root || typeof root.traverse !== 'function') return 0;
  let frozen = 0;
  const order = [];
  const stack = [root];
  while (stack.length > 0) {
    const object = stack.pop();
    order.push(object);
    if (shouldFreezeStaticChild(object, root)) {
      freezeLocal(object);
      frozen += 1;
    }
    const children = object.children || [];
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    if ((order.length % 1024) === 0) yield;
  }
  // Reverse of the pre-order list is a valid post-order for the mark pass: every
  // descendant is evaluated before its ancestors, same as the recursive version.
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const node = order[i];
    let frozenSubtree = node.matrixAutoUpdate === false;
    const children = node.children || [];
    if (node.isGroup && children.length >= 4) admitStaticProjectionGroup(node);
    admitRigidGroup(node);
    for (let j = 0; j < children.length; j++) {
      const ud = children[j].userData;
      if (!(ud && ud.sfMatrixFrozen === true)) { frozenSubtree = false; break; }
    }
    if (node.userData) {
      if (frozenSubtree) node.userData.sfMatrixFrozen = true;
      else if (node.userData.sfMatrixFrozen) node.userData.sfMatrixFrozen = false;
    }
    if ((i % 1024) === 0) yield;
  }
  remarkStaticMatrixAncestors(root);
  return frozen;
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
  markStaticMatrixSubtrees(root);
  remarkStaticMatrixAncestors(root);
  notePlacement(root);
}

// Same output as freezeStaticTransformRoot for callers that just ran a
// freezeStaticChildMatrices pass on this root: every descendant's sfMatrixFrozen
// stamp is already current, so the root's own mark resolves from its children's
// flags — O(degree) instead of a second whole-subtree post-order walk.
export function freezeStaticTransformRootMarked(root) {
  if (!root) return;
  freezeLocal(root);
  const children = root.children || [];
  let frozen = root.matrixAutoUpdate === false;
  for (let i = 0; i < children.length; i++) {
    const ud = children[i].userData;
    if (!(ud && ud.sfMatrixFrozen === true)) { frozen = false; break; }
  }
  if (root.userData) {
    if (frozen) root.userData.sfMatrixFrozen = true;
    else if (root.userData.sfMatrixFrozen) root.userData.sfMatrixFrozen = false;
  }
  remarkStaticMatrixAncestors(root);
  notePlacement(root);
}

// Cull-time twin of freezeStaticChildMatrices for sfHiddenFrozen mints: the hidden root's
// subtree keeps matrixAutoUpdate === true on every descendant otherwise, so the per-frame
// scene.updateMatrixWorld walks a culled hull's whole ~50-200-node subtree recomposing local
// matrices nobody writes until re-entry. Freezable descendants get the sfCullFrozen restore
// stamp — mount-frozen nodes (already matrixAutoUpdate === false) carry no stamp, so un-hide
// restores exactly what this pass froze. Sockets/lights/animated/updater-tagged nodes stay
// live via shouldFreezeStaticChild and defeat their ancestors' mark — the walk still reaches
// them while skipping the frozen branches.
export function freezeHiddenSubtreeMatrices(root) {
  if (!root || typeof root.traverse !== 'function') return 0;
  let frozen = 0;
  root.traverse((object) => {
    if (!shouldFreezeStaticChild(object, root)) return;
    if (object.matrixAutoUpdate === false) return;
    object.matrixAutoUpdate = false;
    if (typeof object.updateMatrix === 'function') object.updateMatrix();
    const userData = object.userData || (object.userData = {});
    userData.sfCullFrozen = true;
    frozen += 1;
  });
  markStaticMatrixSubtrees(root);
  remarkStaticMatrixAncestors(root);
  return frozen;
}

// Un-hide twin: restores every descendant the cull freeze stamped, clears the sfMatrixFrozen
// marks its subtree minted, and walks the ancestor chain so a shared parent can't keep a
// stale prune over the now-live branch (same clear-and-remark-later contract the vendored
// add()/attach() hooks run). matrixWorldNeedsUpdate on the root forces the world-matrix
// refresh through the subtree on the next walk — restored matrices can't serve stale poses.
export function unfreezeHiddenSubtreeMatrices(root) {
  if (!root) return 0;
  let restored = 0;
  if (typeof root.traverse === 'function') {
    root.traverse((object) => {
      const userData = object.userData;
      if (!(userData && userData.sfCullFrozen === true)) return;
      object.matrixAutoUpdate = true;
      delete userData.sfCullFrozen;
      if (userData.sfMatrixFrozen) userData.sfMatrixFrozen = false;
      restored += 1;
    });
  }
  for (let node = root.parent; node; node = node.parent) {
    const userData = node.userData;
    if (userData && userData.sfMatrixFrozen === true) userData.sfMatrixFrozen = false;
  }
  // Interior marks went stale the moment any descendant restored: a mount-frozen
  // node (no sfCullFrozen stamp, skipped above) can hold sfMatrixFrozen over
  // now-live children, and the vendored walk would prune the whole branch. The
  // re-mark is self-healing both ways — still-frozen interior subtrees re-mark,
  // everything else clears.
  markStaticMatrixSubtrees(root);
  root.matrixWorldNeedsUpdate = true;
  return restored;
}

// Stepped twins of the hidden-cull mints — identical output to the sync pair,
// walked iteratively so the drain's node budget can park a packaged-hull mint
// mid-subtree on its queue entry. A killed/abandoned freeze iterator leaves a
// correctly-stamped prefix (sfCullFrozen is per-node, so unfreeze restores
// exactly what was frozen); a killed unfreeze leaves still-stamped nodes for a
// later restore mint.
export function* freezeHiddenSubtreeMatricesSteps(root) {
  if (!root || typeof root.traverse !== 'function') return 0;
  let frozen = 0;
  const order = [];
  const stack = [root];
  while (stack.length > 0) {
    const object = stack.pop();
    order.push(object);
    if (shouldFreezeStaticChild(object, root) && object.matrixAutoUpdate !== false) {
      object.matrixAutoUpdate = false;
      if (typeof object.updateMatrix === 'function') object.updateMatrix();
      const userData = object.userData || (object.userData = {});
      userData.sfCullFrozen = true;
      frozen += 1;
    }
    const children = object.children || [];
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    if ((order.length % 1024) === 0) yield;
  }
  // Reverse of the collected pre-order list is a valid post-order for the
  // sfMatrixFrozen mark pass (same contract as freezeStaticChildMatricesSteps).
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const node = order[i];
    let frozenSubtree = node.matrixAutoUpdate === false;
    const children = node.children || [];
    for (let j = 0; j < children.length; j++) {
      const ud = children[j].userData;
      if (!(ud && ud.sfMatrixFrozen === true)) { frozenSubtree = false; break; }
    }
    if (node.userData) {
      if (frozenSubtree) node.userData.sfMatrixFrozen = true;
      else if (node.userData.sfMatrixFrozen) node.userData.sfMatrixFrozen = false;
    }
    if ((i % 1024) === 0) yield;
  }
  remarkStaticMatrixAncestors(root);
  return frozen;
}

export function* unfreezeHiddenSubtreeMatricesSteps(root) {
  if (!root) return 0;
  let restored = 0;
  const order = [];
  let completed = false;
  try {
    if (typeof root.traverse === 'function') {
      const stack = [root];
      while (stack.length > 0) {
        const object = stack.pop();
        order.push(object);
        const userData = object.userData;
        if (userData && userData.sfCullFrozen === true) {
          object.matrixAutoUpdate = true;
          delete userData.sfCullFrozen;
          if (userData.sfMatrixFrozen) userData.sfMatrixFrozen = false;
          // The node is live the moment its stamp clears, but an ancestor's
          // sfMatrixFrozen mark (a mount-frozen intermediate, or one minted by
          // this freeze) still reads "fully frozen" until the re-mark phase
          // runs — under a held root there is no force, so the vendored prune
          // would keep the restored node unreachable for the whole parked
          // window. Marks above a live descendant are already dishonest; mints
          // only mark contiguous fully-frozen chains, so the first unmarked
          // ancestor ends the walk.
          for (let walk = object.parent; walk; walk = walk.parent) {
            const data = walk.userData;
            if (!data || data.sfMatrixFrozen !== true) break;
            data.sfMatrixFrozen = false;
          }
          restored += 1;
        }
        const children = object.children || [];
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
        if ((order.length % 1024) === 0) yield;
      }
    }
    for (let node = root.parent; node; node = node.parent) {
      const userData = node.userData;
      if (userData && userData.sfMatrixFrozen === true) userData.sfMatrixFrozen = false;
    }
    // Same self-healing interior re-mark as the sync unfreeze — a mount-frozen
    // node (no sfCullFrozen stamp) over now-live children re-evaluates here.
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const node = order[i];
      let frozenSubtree = node.matrixAutoUpdate === false;
      const children = node.children || [];
      for (let j = 0; j < children.length; j++) {
        const ud = children[j].userData;
        if (!(ud && ud.sfMatrixFrozen === true)) { frozenSubtree = false; break; }
      }
      if (node.userData) {
        if (frozenSubtree) node.userData.sfMatrixFrozen = true;
        else if (node.userData.sfMatrixFrozen) node.userData.sfMatrixFrozen = false;
      }
      if ((i % 1024) === 0) yield;
    }
    root.matrixWorldNeedsUpdate = true;
    completed = true;
    return restored;
  } finally {
    // The drain kills a parked mint with iter.return() on re-cull,
    // hide-in-place, detach, or external refreeze — and sfHiddenFrozen was
    // already consumed at mint start. Stamps not yet visited are unreachable
    // through `order`, so an early exit re-arms unconditionally: the flag means
    // "this subtree may still carry unrestored stamps", which is every
    // consumer's contract (the visible-loop queue gate and the unbind restore
    // both key on it). A mint abandoned after all stamps consumed re-arms on a
    // clean subtree and costs one no-op restore pass — cheap next to a
    // permanently frozen interior.
    if (!completed && root.userData) root.userData.sfHiddenFrozen = true;
  }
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
