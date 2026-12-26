// Ownership follows the resource. Arena sets own their textures. Characters,
// detached builds and live meshes can borrow textures from a longer-lived cache.
import { dedupWarn, noteLaneFault } from '../core/warnDedup.js';
import { releaseStaticBatchGeometryForObject } from './staticBatchGeometryCache.js';

function shared(resource) {
  return resource?.userData?.spacefaceSharedAsset || resource?.userData?.spacefaceSharedFallback;
}

function dispose(resource) {
  try { resource?.dispose?.(); } catch { /* release the rest even after a driver error */ }
}

function collectMaterialTextures(material, addTexture) {
  if (!material || typeof material !== 'object') return;
  for (const key of Object.keys(material)) {
    const value = material[key];
    if (value && value.isTexture) addTexture(value);
    else if (Array.isArray(value)) {
      for (const item of value) if (item && item.isTexture) addTexture(item);
    }
  }
  const uniforms = material.uniforms;
  if (uniforms && typeof uniforms === 'object') {
    for (const key of Object.keys(uniforms)) {
      const value = uniforms[key] && uniforms[key].value;
      if (value && value.isTexture) addTexture(value);
      else if (Array.isArray(value)) {
        for (const item of value) if (item && item.isTexture) addTexture(item);
      }
    }
  }
}

// With no collector, a live eviction releases the surface immediately.
export function releaseOwnedSurface(object, accept = dispose, textures = false) {
  const data = object.userData;
  if (data?.sharedContactShadow || data?.sharedShieldGeo || data?.spacefaceSharedAsset
    || data?.borrowedGeometryMaterial) return;
  const geometry = object.geometry;
  if (geometry && !object.isBatchedMesh && !shared(geometry)) accept(geometry);
  const materials = object.material;
  if (!materials) return;
  if (Array.isArray(materials)) {
    for (const material of materials) releaseMaterial(material, accept, textures);
  } else releaseMaterial(materials, accept, textures);
}

function releaseMaterial(material, accept, textures) {
  if (!material || shared(material)) return;
  accept(material);
  if (textures) collectMaterialTextures(material, accept);
}

// The live eviction path can attach retained LOD roots while visiting a node.
// Read children afterwards so they are released in the same pre-order walk.
export function* walkDisposalSteps(root, visit) {
  if (root?.traverse && !root.children) {
    root.traverse(visit);
    return;
  }
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    visit(object);
    const children = object.children;
    for (let i = (children?.length ?? 0) - 1; i >= 0; i--) stack.push(children[i]);
  }
}

export function drainDisposal(steps) {
  let result;
  do { result = steps.next(); } while (!result.done);
  return result.value;
}

export function disposeSubtree(root, { keep = null, extra = null, textures = true } = {}) {
  const kept = keep && !(keep instanceof Set) ? new Set(keep) : keep;
  const seen = new Set();
  function add(resource) {
    if (typeof resource?.dispose === 'function' && !shared(resource) && !kept?.has(resource)) seen.add(resource);
  }
  function visit(object) {
    if ((object.isInstancedMesh || object.isBatchedMesh) && !object.userData?.borrowedGeometryMaterial) add(object);
    releaseOwnedSurface(object, add, textures);
  }
  if (root?.traverse) root.traverse(visit);
  else if (root) visit(root);
  if (extra) for (const resource of extra) {
    if (resource?.isObject3D && resource.traverse) resource.traverse(visit);
    else if (resource?.isMaterial) releaseMaterial(resource, add, textures);
    else add(resource);
  }
  for (const resource of seen) dispose(resource);
  return seen.size;
}

export function disposeCharacterVisual(root, disposedKey) {
  if (!root || root.userData[disposedKey]) return;
  root.userData[disposedKey] = true;
  releaseVisualSkins(root);
  disposeSubtree(root, { textures: false });
  root.removeFromParent();
}

// The renderer can retire a character directly, bypassing its model's public disposer.
export function releaseVisualSkins(object, state = null) {
  const release = object.userData?.disposeSkins;
  if (!release) return;
  delete object.userData.disposeSkins;
  releaseVisualHook(state, 'skins', release);
}

// A failing registration hook must not strand later hooks or the subtree.
export function releaseVisualHook(state, name, fn, arg, parked = false) {
  if (typeof fn !== 'function') return;
  try { fn(arg); }
  catch (error) {
    noteLaneFault(state, 'teardown.' + name, parked);
    dedupWarn('teardown:' + name, '[render] teardown failed for ' + name, error);
  }
}

export function* disposeDetachedObjectSteps(root, state = null, { place = false } = {}) {
  if (!root) return;
  const data = root.userData;
  if (!place) releaseVisualHook(state, 'residency', data?.releaseAuthoredAssetResidency, 'detached-root-disposed', true);
  releaseVisualHook(state, 'standInRelease', data?.admissionStandInRelease);
  if (place && data?.ceresCradleLayoutGuard) {
    releaseVisualHook(state, 'cradleGuard', () => data.ceresCradleLayoutGuard.dispose());
  }
  releaseVisualHook(state, 'sitePresentation', data?.disposeWorldSitePresentation);
  releaseVisualHook(state, 'authoredMotion', data?.detachAuthoredMotion, state);

  const resources = new Set();
  const instances = place ? new Set() : null;
  const add = resource => resources.add(resource);
  yield* walkDisposalSteps(root, object => {
    object.castShadow = false;
    releaseVisualSkins(object, state);
    try { releaseStaticBatchGeometryForObject(object); } catch { /* independent of material ownership */ }
    const instance = object.userData?.renderPackageInstance;
    if (instance?.dispose) instances?.add(instance);
    releaseOwnedSurface(object, add);
  });
  let count = 0;
  for (const resource of resources) {
    if ((++count % 128) === 0) yield;
    dispose(resource);
  }
  // A package can sever its whole tree. Return leases after every leaf and shadow.
  if (instances) for (const instance of instances) {
    if ((++count % 128) === 0) yield;
    try { instance.dispose('detached-place-disposed'); } catch { /* release the other leases */ }
  }
}

export function disposeDetachedObject(root, state = null, options) {
  return drainDisposal(disposeDetachedObjectSteps(root, state, options));
}
