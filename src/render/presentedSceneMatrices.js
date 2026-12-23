import { invalidateVisualBounds } from './visualCullRadius.js';
import { bodyPass, isStaticPlacement, updatePresentedObjectMatrices } from './staticChildMatrices.js';
import { shadowCasterBand } from './shadowCasterPolicy.js';

// Watch only the handful of objects that aimed lights depend on. Adding a
// particle, ship or effect elsewhere must leave every light memo intact.
const lightTargetRoots = new WeakMap();

function forgetTargetPath(light) {
  const memo = lightTargetRoots.get(light);
  if (!memo) return;
  for (const node of memo.path) {
    node.removeEventListener('added', memo.invalidate);
    node.removeEventListener('removed', memo.invalidate);
  }
  lightTargetRoots.delete(light);
}

function targetRoot(light, scene) {
  const previous = lightTargetRoots.get(light);
  if (previous?.root && previous.target === light.target) return previous.root;
  forgetTargetPath(light);
  const memo = { target: light.target, path: [], root: null, invalidate() { memo.root = null; } };
  for (let node = light.target; node && node !== scene; node = node.parent) {
    memo.path.push(node);
    memo.root = node;
    node.addEventListener('added', memo.invalidate);
    node.addEventListener('removed', memo.invalidate);
  }
  lightTargetRoots.set(light, memo);
  return memo.root;
}

const rosters = new WeakMap();

// Placement owners already call updateMatrix after a seat or rebase. Bind
// that explicit commit on rigid placements only. There is no observation of
// vector writes, no prototype patch and no polling of parked scene children.
function updatePlacedLocalMatrix() {
  Object.getPrototypeOf(this).updateMatrix.call(this);
  if (this.matrixWorldNeedsUpdate || this.matrixAutoUpdate) wakePlacement(this, this.matrixAutoUpdate);
}

function placementGraft({ target, type, child }) {
  invalidateVisualBounds(target);
  wakePlacement(target, true, type === 'childremoved' ? child : null);
}

function unbindPlacedNode(node) {
  if (node.updateMatrix === updatePlacedLocalMatrix) delete node.updateMatrix;
  node.removeEventListener('childadded', placementGraft);
  node.removeEventListener('childremoved', placementGraft);
}

function releasePlacement(roster, root) {
  if (!roster.placed.delete(root)) return;
  root.traverse(roster.unbind);
}

function wakePlacement(node, live, removed = null) {
  let root = node;
  while (root.parent && !root.parent.isScene) root = root.parent;
  const roster = rosters.get(root.parent);
  if (!roster?.placed.has(root)) return;
  if (!live) {
    roster.dirty.set(node, root);
    return;
  }
  if (removed) removed.traverse(roster.unbind);
  roster.casterChanged ||= placementCasts(roster, root);
  releasePlacement(roster, root);
  root.matrixWorldNeedsUpdate = true;
  roster.moving.add(root);
}

function parkPlacement(roster, root) {
  if (!isStaticPlacement(root)) return false;
  let rigid = true, casts = false;
  root.traverse(node => {
    if (node.matrixAutoUpdate || node.isLight || node.isCamera || node.isBone
        || node.isSkinnedMesh || Object.hasOwn(node, 'updateMatrix')) {
      rigid = false;
      return;
    }
    if (node.castShadow) casts = true;
    node.updateMatrix = updatePlacedLocalMatrix;
    node.addEventListener('childadded', placementGraft);
    node.addEventListener('childremoved', placementGraft);
  });
  if (!rigid) {
    root.traverse(unbindPlacedNode);
    return false;
  }
  roster.placed.set(root, casts);
  roster.dirty.set(root, root);
  return true;
}

function placementCasts(roster, root) {
  const band = shadowCasterBand(root);
  return band == null ? roster.placed.get(root) : band === 1;
}

// Shadow scheduling precedes the shared colour/depth matrix pass. Use its
// pending roots regardless of the view camera and keep hidden dirt for reveal.
export function presentedCastersDirty(scene) {
  const roster = rosters.get(scene);
  if (!roster) return false;
  if (roster.casterChanged || (scene.matrixWorldNeedsUpdate && roster.placed.size)) return true;
  for (const [node, root] of roster.dirty) {
    if (placementCasts(roster, root) && visiblePlacement(node, scene)) return true;
  }
  return false;
}

function visiblePlacement(node, scene) {
  for (let p = node; p !== scene; p = p.parent) {
    if (!p || p.visible === false) return false;
  }
  return scene.visible !== false;
}

function flushPlacements(scene, roster, force) {
  roster.casterChanged = false;
  const { dirty, deferred } = roster;
  if (force) for (const root of roster.placed.keys()) dirty.set(root, root);
  if (!dirty.size) return;
  // Keep the set intact until the end so a dirty ancestor owns the entire
  // branch in either write order. Only deferred writes survive to next frame.
  next: for (const [node, root] of dirty) {
    if (!visiblePlacement(node, scene)) {
      node.matrixWorldNeedsUpdate = true;
      deferred.set(node, root);
      continue;
    }
    for (let p = node.parent; p !== scene; p = p.parent) {
      if (dirty.has(p)) continue next;
    }
    // This is a rigid placement, including any currently inactive LODs.
    // Resolve the whole moved branch so a later LOD switch needs no poll.
    node.updateMatrixWorld(true);
  }
  dirty.clear();
  roster.dirty = deferred;
  roster.deferred = dirty;
}

// Instance carriers have fixed transforms. On a graft only its owning chunk
// moves into the dynamic list. Detaching it must let that chunk settle again.
function watchCarrier(mesh) {
  mesh.addEventListener('childadded', onGraft);
  mesh.addEventListener('childremoved', onGraft);
}
function forgetCarrier(roster, mesh) {
  mesh.removeEventListener('childadded', onGraft);
  mesh.removeEventListener('childremoved', onGraft);
  roster.grafts.delete(mesh);
}
function mountLayerChild(roster, mesh) {
  if (mesh.userData.instanceLayerKey != null && mesh.matrixAutoUpdate === false) {
    watchCarrier(mesh);
    if (!mesh.children.length) return;
  }
  roster.grafts.add(mesh);
}
function onGraft({ target, child, type }) {
  invalidateVisualBounds(target);
  const root = target.parent?.userData?.worldInstanceLayer ? target.parent : target;
  const roster = rosters.get(root.parent);
  if (!roster?.fixed.has(root)) return;
  if (target.userData.worldInstanceLayer) {
    if (type === 'childremoved') forgetCarrier(roster, child);
    else {
      child.updateMatrixWorld(true);
      mountLayerChild(roster, child);
    }
  } else if (target.children.length) {
    target.matrixWorldNeedsUpdate = true;
    roster.grafts.add(target);
  } else roster.grafts.delete(target);
}
function mount(roster, root) {
  if (root.isLight) roster.lights.add(root);
  const data = root.userData;
  const carrier = root.matrixAutoUpdate === false && (
    (root.isInstancedMesh && (data.spacefaceInstancePool || data.asteroidInstancePool
      || data.creditChipInstances || data.pickupInstances)) || data.worldInstanceLayer);
  if (!carrier) {
    if (!parkPlacement(roster, root)) roster.moving.add(root);
    return;
  }
  roster.fixed.add(root);
  root.updateMatrixWorld(true);
  watchCarrier(root);
  if (data.worldInstanceLayer) {
    for (const child of root.children) mountLayerChild(roster, child);
  } else if (root.children.length) roster.grafts.add(root);
}
function createRoster(scene) {
  const roster = {
    moving: new Set(), lights: new Set(), fixed: new Set(), grafts: new Set(),
    placed: new Map(), dirty: new Map(), deferred: new Map(), casterChanged: false,
    unbind(node) {
      roster.dirty.delete(node);
      unbindPlacedNode(node);
    },
  };
  rosters.set(scene, roster);
  for (const root of scene.children) mount(roster, root);
  roster.added = ({ child }) => mount(roster, child);
  roster.placedAgain = ({ child }) => {
    if (roster.fixed.has(child)) return;
    releasePlacement(roster, child);
    if (parkPlacement(roster, child)) roster.moving.delete(child);
    else roster.moving.add(child);
  };
  roster.removed = ({ child }) => {
    if (roster.lights.delete(child)) forgetTargetPath(child);
    roster.moving.delete(child);
    if (roster.placed.has(child)) {
      roster.casterChanged ||= placementCasts(roster, child);
      releasePlacement(roster, child);
    }
    if (!roster.fixed.delete(child)) return;
    forgetCarrier(roster, child);
    if (child.userData.worldInstanceLayer) {
      for (const mesh of child.children) forgetCarrier(roster, mesh);
    }
  };
  scene.addEventListener('childadded', roster.added);
  scene.addEventListener('childremoved', roster.removed);
  scene.addEventListener('staticplacement', roster.placedAgain);
  return roster;
}

export function disposePresentedSceneMatrices(scene) {
  const roster = rosters.get(scene);
  if (!roster) return;
  rosters.delete(scene);
  scene.removeEventListener('childadded', roster.added);
  scene.removeEventListener('childremoved', roster.removed);
  scene.removeEventListener('staticplacement', roster.placedAgain);
  for (const child of scene.children) roster.removed({ child });
}

export function updatePresentedSceneMatrices(scene) {
  if (!scene || typeof scene.updateMatrixWorld !== 'function') return;
  if (scene.isScene !== true || scene.parent !== null
      || scene.matrixAutoUpdate !== false || scene.matrixWorldAutoUpdate !== false) {
    scene.updateMatrixWorld();
    return;
  }

  // Same root policy as updateMatrixWorld: the renderer owns matrixWorld, and
  // a dirty root propagates force without recomputing that externally held matrix.
  const force = scene.matrixWorldNeedsUpdate === true;
  bodyPass.serial++;
  bodyPass.scene = scene;
  scene.matrixWorldNeedsUpdate = false;
  const roster = rosters.get(scene) || createRoster(scene);
  if (force) for (const root of roster.fixed) root.updateMatrixWorld(true);
  else if (roster.grafts.size) updatePresentedObjectMatrices(roster.grafts, false);
  updatePresentedObjectMatrices(roster.moving, force);
  flushPlacements(scene, roster, force);

  // Native lighting and shadows read target.matrixWorld directly, regardless of
  // target visibility. The game mounts directional/spot lights directly on this
  // scene. If one aims into a deferred branch, refresh just its ancestor path;
  // updateWorldMatrix(true, false) does not walk the hidden sibling geometry.
  // Only reparenting on this light's own path invalidates its memo.
  for (const light of roster.lights) {
    if (light.visible === false || !light.target) continue;
    const root = targetRoot(light, scene);
    if (root?.parent === scene && root.visible === false) {
      light.target.updateWorldMatrix(true, false);
    }
  }
}
