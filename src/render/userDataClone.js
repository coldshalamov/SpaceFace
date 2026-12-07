// Three's Material.copy()/Object3D.copy() deep-copy userData with JSON.parse(JSON.stringify(...)).
// A Texture anywhere in that graph serializes its image (a synchronous canvas.toDataURL PNG encode),
// and a Material or BufferGeometry serializes its whole texture graph the same way. Project every
// live render object out of the bag before the clone reads it, then restore the exact shared
// reference on the finished clone. Plain data keeps the deep-copy isolation around it.
//
// Object3D values are dropped rather than shared: they are owner/identity graphs (a package
// instance root, a hull pointer), never data a presentation clone should act through. Materials,
// textures, geometries, math values and typed arrays are shared because the GPU resources and their
// uniforms are the point of the clone.
//
// This module imports nothing: the load-path clone owners (render package loader, ready bodies,
// asset loader) must not pull the shader graph just to clone a userData bag.
const USER_DATA_RESOURCE_FLAGS = Object.freeze([
  'isTexture',
  'isSource',
  'isMaterial',
  'isBufferGeometry',
  'isRenderTarget',
  'isColor',
  'isVector2',
  'isVector3',
  'isVector4',
  'isQuaternion',
  'isMatrix3',
  'isMatrix4',
  'isEuler',
  'isLayer',
]);

function isUserDataResource(value) {
  for (const flag of USER_DATA_RESOURCE_FLAGS) if (value[flag] === true) return true;
  return false;
}

function projectUserDataValue(value, path, references, visiting, keepReferences) {
  if (value === null) return value;
  const type = typeof value;
  if (type === 'function' || type === 'symbol') return undefined;
  if (type !== 'object') return value;
  if (keepReferences && isUserDataResource(value)) {
    references.push({ path: path.slice(), value });
    return null;
  }
  if (Array.isArray(value)) {
    if (visiting.has(value)) return value;
    visiting.add(value);
    try {
      const projected = new Array(value.length);
      for (let i = 0; i < value.length; i++) {
        path.push(i);
        let next;
        try { next = projectUserDataValue(value[i], path, references, visiting, keepReferences); }
        finally { path.pop(); }
        projected[i] = next === undefined ? null : next;
      }
      return projected;
    } finally {
      visiting.delete(value);
    }
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    // Live non-Object3D instances (typed arrays, math values, custom resources) are shared by the
    // clone. Object3D trees are identity/owner graphs, so they are dropped like functions.
    if (keepReferences && value.isObject3D !== true) {
      references.push({ path: path.slice(), value });
      return null;
    }
    return undefined;
  }
  if (typeof value.toJSON === 'function') {
    if (keepReferences) {
      references.push({ path: path.slice(), value });
      return null;
    }
    return undefined;
  }
  if (visiting.has(value)) return value;
  visiting.add(value);
  try {
    let changed = false;
    const projected = {};
    for (const key of Object.keys(value)) {
      path.push(key);
      let next;
      try { next = projectUserDataValue(value[key], path, references, visiting, keepReferences); }
      finally { path.pop(); }
      if (next === undefined) { changed = true; continue; }
      projected[key] = next;
      if (next !== value[key]) changed = true;
    }
    return changed ? projected : value;
  } finally {
    visiting.delete(value);
  }
}

function restoreUserDataReferences(userData, references) {
  for (const { path, value } of references) {
    if (path.length === 0) return value;
    let parent = userData;
    for (let i = 0; i < path.length - 1; i++) parent = parent?.[path[i]];
    if (parent != null) parent[path[path.length - 1]] = value;
  }
  return userData;
}

/** Project a userData bag for a clone, returning the live references to put back afterwards. */
export function projectUserDataForClone(userData) {
  const references = [];
  const projected = projectUserDataValue(userData, [], references, new Set(), true);
  return { projected: projected === undefined ? {} : projected, references };
}

/** Put the live references back into a JSON-cloned userData bag (the finish half of the helper). */
export function restoreProjectedUserData(userData, references) {
  return restoreUserDataReferences(userData, references);
}

/**
 * Clone a material with its authored userData intact but without letting Three's JSON deep-copy
 * serialize the textures/materials parked in it. This is the low-level path for owners that add
 * their own hook or key handling afterwards.
 */
export function cloneMaterialPreservingUserData(base) {
  const { projected: projectedUserData, references } = projectUserDataForClone(base.userData);
  // Material.clone delegates to Material.copy, whose JSON deep-copy of userData is otherwise
  // retained. A read-only proxy lets that copy see the resource-free projection without mutating
  // the live authored material, including during async presentation preparation.
  const cloneSource = references.length > 0
    ? new Proxy(base, {
      get(target, property, receiver) {
        return property === 'userData' ? projectedUserData : Reflect.get(target, property, receiver);
      },
    })
    : base;
  const clone = base.clone.call(cloneSource);
  if (references.length > 0) clone.userData = restoreUserDataReferences(clone.userData, references);
  return clone;
}

/**
 * Clone an Object3D subtree with every node's userData projected first, so Three's
 * Object3D.copy never JSON-serializes a canvas texture, material or geometry parked there.
 * The source tree's own userData is restored before this returns; the clone shares resource
 * references and owns its plain data exactly as a normal deep clone would.
 */
export function cloneObjectPreservingUserData(source, recursive = true) {
  if (!source || typeof source.clone !== 'function') return null;
  const originals = [];
  const referencesByNode = [];
  const project = (object) => {
    const original = object.userData;
    const { projected, references } = original !== null && typeof original === 'object'
      ? projectUserDataForClone(original)
      : { projected: original, references: [] };
    originals.push([object, original]);
    referencesByNode.push(references);
    if (projected !== original) object.userData = projected;
    if (recursive) for (const child of object.children || []) project(child);
  };
  project(source);
  let clone;
  try {
    clone = source.clone(recursive);
  } finally {
    for (const [object, original] of originals) object.userData = original;
  }
  let index = 0;
  const restore = (object) => {
    const references = referencesByNode[index++] || [];
    if (references.length > 0) object.userData = restoreUserDataReferences(object.userData, references);
    if (recursive) for (const child of object.children || []) restore(child);
  };
  restore(clone);
  return clone;
}

/**
 * A plain-data deep copy of a userData bag: live render objects, functions and class instances are
 * dropped, exactly what the JSON round-trip kept (but without serializing their texture graphs).
 * Used by ready-body templates, whose authored node metadata must stay plain data.
 */
export function clonePlainUserData(userData) {
  if (userData === null || typeof userData !== 'object') return userData;
  const projected = projectUserDataValue(userData, [], null, new Set(), false);
  return JSON.parse(JSON.stringify(projected === undefined ? {} : projected));
}
