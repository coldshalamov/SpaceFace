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

// The renderer owns an identity, non-composing scene root. An invisible branch
// has no color or shadow submission, including staging/prewarm roots that never
// entered entity culling. Explicit world queries own their normal Three refresh.
// Keep hidden roots dirty so re-entry refreshes even a mount-frozen subtree.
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
  const children = scene.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    // Auxiliary camera/light/bone transforms may have consumers outside their
    // own visible subtree. Ordinary hidden branches are presentation-only here.
    if (child.visible === false && !child.isCamera && !child.isLight && !child.isBone) {
      const staticInstanceChunk = child.userData?.spacefaceInstancePool === true
        && child.matrixAutoUpdate === false && child.children.length === 0;
      if (!staticInstanceChunk) child.matrixWorldNeedsUpdate = true;
      continue;
    }
    // Let the installed Three implementation own its static-subtree rules:
    // retail and dev have different add()/attach() invalidation hooks.
    updatePresentedObjectMatrices(child, force);
  }

  // Native lighting and shadows read target.matrixWorld directly, regardless of
  // target visibility. The game mounts directional/spot lights directly on this
  // scene. If one aims into a deferred branch, refresh just its ancestor path;
  // updateWorldMatrix(true, false) does not walk the hidden sibling geometry.
  // The ancestor walk that finds the scene-child root is memoized per light:
  // validated by target/scene identity, the cached root's parent, the target's
  // immediate parent and the ancestry generation, all O(1).
  for (let i = 0; i < children.length; i++) {
    const light = children[i];
    if (!light.isLight || light.visible === false || !light.target) continue;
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
