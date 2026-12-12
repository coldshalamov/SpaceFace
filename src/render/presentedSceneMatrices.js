import { updatePresentedObjectMatrices } from './staticChildMatrices.js';

// Watch only the handful of objects that aimed lights depend on. Adding a
// particle, ship or effect elsewhere must leave every light memo intact.
// The shared callback captures no targets, scenes or lights.
const lightTargetRoots = new WeakMap();
const watched = new WeakSet();
let ancestryGeneration = 0;
function invalidateLightRoots() { ancestryGeneration++; }
function watchTargetPath(node) {
  if (watched.has(node)) return;
  watched.add(node);
  node.addEventListener('added', invalidateLightRoots);
  node.addEventListener('removed', invalidateLightRoots);
}

// Instance carriers have fixed transforms. On a graft only its owning chunk
// moves into the dynamic list. Detaching it must let that chunk settle again.
const rosters = new WeakMap();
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
  if (!carrier) { roster.moving.add(root); return; }
  roster.fixed.add(root);
  root.updateMatrixWorld(true);
  watchCarrier(root);
  if (data.worldInstanceLayer) {
    for (const child of root.children) mountLayerChild(roster, child);
  } else if (root.children.length) roster.grafts.add(root);
}
function createRoster(scene) {
  const roster = { moving: new Set(), lights: new Set(), fixed: new Set(), grafts: new Set() };
  rosters.set(scene, roster);
  for (const root of scene.children) mount(roster, root);
  scene.addEventListener('childadded', ({ child }) => mount(roster, child));
  scene.addEventListener('childremoved', ({ child }) => {
    roster.lights.delete(child);
    roster.moving.delete(child);
    if (!roster.fixed.delete(child)) return;
    forgetCarrier(roster, child);
    if (child.userData.worldInstanceLayer) {
      for (const mesh of child.children) forgetCarrier(roster, mesh);
    }
  });
  return roster;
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
  scene.matrixWorldNeedsUpdate = false;
  const roster = rosters.get(scene) || createRoster(scene);
  if (force) for (const root of roster.fixed) root.updateMatrixWorld(true);
  else if (roster.grafts.size) updatePresentedObjectMatrices(roster.grafts, false);
  updatePresentedObjectMatrices(roster.moving, force);

  // Native lighting and shadows read target.matrixWorld directly, regardless of
  // target visibility. The game mounts directional/spot lights directly on this
  // scene. If one aims into a deferred branch, refresh just its ancestor path;
  // updateWorldMatrix(true, false) does not walk the hidden sibling geometry.
  // The ancestor walk that finds the scene-child root is memoized per light:
  // validated by target/scene identity, the cached root's parent, the target's
  // immediate parent and the ancestry generation, all O(1).
  for (const light of roster.lights) {
    if (light.visible === false || !light.target) continue;
    const target = light.target;
    let memo = lightTargetRoots.get(light);
    let root;
    if (memo && memo.target === target && memo.scene === scene
        && memo.ancestryGeneration === ancestryGeneration
        && target.parent === memo.targetParent
        && memo.root.parent === memo.rootParent) {
      root = memo.root;
    } else {
      root = target;
      watchTargetPath(root);
      while (root.parent && root.parent !== scene) {
        root = root.parent;
        watchTargetPath(root);
      }
      if (!memo) {
        memo = {};
        lightTargetRoots.set(light, memo);
      }
      memo.target = target;
      memo.scene = scene;
      memo.ancestryGeneration = ancestryGeneration;
      memo.targetParent = target.parent;
      memo.root = root;
      memo.rootParent = root.parent;
    }
    if (root.parent === scene && root.visible === false) {
      target.updateWorldMatrix(true, false);
    }
  }
}
