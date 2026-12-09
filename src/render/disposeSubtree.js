// One owner for freeing a finished room's GPU resources: walk the subtree the
// room built, collect every geometry, material and texture on it, and dispose
// each exactly once. Shared (residency-owned) resources carry
// `userData.spacefaceSharedAsset` and are skipped — the residency registry
// releases those through its own owner refcounts. Standalone (no renderer.js
// import) so arena sets can call it without an import cycle.
const OBJECT_SHARED_KEYS = ['spacefaceSharedAsset', 'sharedContactShadow', 'sharedShieldGeo', 'borrowedGeometryMaterial'];

function isSharedResource(resource) {
  return !!(resource && resource.userData && resource.userData.spacefaceSharedAsset);
}

function isSharedObject(object) {
  const userData = object && object.userData;
  return !!userData && OBJECT_SHARED_KEYS.some((key) => userData[key]);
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

/**
 * Dispose every non-shared geometry, material and texture under `root`,
 * each exactly once. `keep` (Set/iterable) holds resources to spare even
 * when found in the tree. `extra` holds set-owned resources the tree no
 * longer reaches (superseded materials, shader-uniform textures); they are
 * folded into the same deduped pass. Returns the number disposed.
 */
export function disposeSubtree(root, { keep = null, extra = null } = {}) {
  const keepSet = !keep ? null : (keep instanceof Set ? keep : new Set(keep));
  const seen = new Set();
  const add = (resource) => {
    if (!resource || typeof resource.dispose !== 'function') return;
    if (seen.has(resource) || isSharedResource(resource)) return;
    if (keepSet && keepSet.has(resource)) return;
    seen.add(resource);
  };
  const addTexture = (texture) => add(texture);
  const visitObject = (object) => {
    if (!object) return;
    if ((object.isInstancedMesh || object.isBatchedMesh)
      && !(object.userData && object.userData.borrowedGeometryMaterial)) {
      add(object);
    }
    if (isSharedObject(object)) return;
    if (object.geometry) add(object.geometry);
    const materials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material])
      : [];
    for (const material of materials) {
      if (!material || isSharedResource(material)) continue;
      add(material);
      collectMaterialTextures(material, addTexture);
    }
  };

  if (root && typeof root.traverse === 'function') root.traverse(visitObject);
  else if (root) visitObject(root);

  if (extra) {
    for (const resource of extra) {
      if (!resource) continue;
      if (resource.isObject3D && typeof resource.traverse === 'function') {
        resource.traverse(visitObject);
      } else {
        add(resource);
        if (resource.isMaterial) collectMaterialTextures(resource, addTexture);
      }
    }
  }

  for (const resource of seen) {
    try { resource.dispose(); } catch { /* one bad resource must not strand the rest */ }
  }
  return seen.size;
}
