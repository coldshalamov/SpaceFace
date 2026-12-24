// Three's copy() JSON-encodes userData. A single texture in that bag can
// synchronously PNG-encode a canvas. Let Three copy the object itself and
// copy metadata once here. No renderer dependency in the asset load path.
const LIVE = 0, PLAIN = 1, TEMPLATE = 2;

function copyValue(value, mode, ancestors, omit) {
  if (value === null) return null;
  switch (typeof value) {
    case 'string': case 'boolean': return value;
    case 'number': return Number.isFinite(value) ? value || 0 : null;
    case 'bigint': throw new TypeError('BigInt in render metadata');
    case 'object': break;
    default: return undefined;
  }

  // Object3D is an owner, never an asset. A template must also shed
  // per-owner render resources. Live clones share those by identity.
  if (value.isObject3D === true) return undefined;
  const resource = value.isTexture === true || value.isSource === true || value.isMaterial === true
    || value.isBufferGeometry === true || value.isRenderTarget === true;
  if (resource) return mode === LIVE ? value : undefined;
  const array = Array.isArray(value);
  if (!array) {
    const proto = Object.getPrototypeOf(value);
    if ((proto !== null && proto !== Object.prototype) || typeof value.toJSON === 'function'
      || value.isColor === true || value.isVector2 === true || value.isVector3 === true
      || value.isVector4 === true || value.isQuaternion === true || value.isMatrix3 === true
      || value.isMatrix4 === true || value.isEuler === true || value.isLayer === true) {
      return mode === PLAIN ? undefined : value;
    }
  }

  // Track only ancestors. Two references to one plain bag must still
  // produce independent data, just as in a normal Object3D copy.
  if (ancestors.includes(value)) throw new TypeError('Circular render metadata');
  ancestors.push(value);
  const result = array ? [] : {};
  if (array) {
    for (const item of value) {
      const next = copyValue(item, mode, ancestors);
      if (mode === TEMPLATE && next === undefined && (typeof item === 'function' || typeof item === 'object')) continue;
      result.push(next === undefined ? null : next);
    }
  } else {
    for (const key of Object.keys(value)) {
      if (omit?.has(key)) continue;
      const next = copyValue(value[key], mode, ancestors);
      if (next !== undefined) {
        if (key === '__proto__') Object.defineProperty(result, key, { value: next, enumerable: true, configurable: true, writable: true });
        else result[key] = next;
      }
    }
  }
  ancestors.pop();
  return result;
}

export function clonePlainUserData(userData) {
  return copyValue(userData, PLAIN, []) ?? (userData == null ? userData : {});
}

// The legacy canopy path copies a Standard material into a Physical one.
// Mask the bag for both copies without ever modifying the live material.
export function cloneMaterialPreservingUserData(base, target = null, copy = null) {
  const data = base.userData;
  const source = data && (typeof data.toJSON === 'function' || Object.keys(data).length) ? new Proxy(base, {
    get(object, key, receiver) {
      return key === 'userData' ? {} : Reflect.get(object, key, receiver);
    },
  }) : base;
  const clone = target ? copy.call(target, source) : base.clone.call(source);
  if (source !== base) clone.userData = copyValue(data, LIVE, []) ?? {};
  return clone;
}

// Keep Three's recursive clone semantics (including custom Object3D.copy).
// Only non-empty bags need masking. Restore even if a child copy throws.
export function cloneObjectPreservingUserData(source, recursive = true, options = null) {
  if (!source || typeof source.clone !== 'function') return null;
  const mode = options?.template ? TEMPLATE : LIVE;
  const masked = [], empty = {};
  function mask(object) {
    const data = object.userData;
    if (data && (typeof data.toJSON === 'function' || Object.keys(data).length)) {
      masked.push(object, data);
      object.userData = empty;
    }
    if (recursive) for (const child of object.children || []) mask(child);
  }
  let clone;
  try {
    mask(source);
    clone = source.clone(recursive);
  } finally {
    for (let i = masked.length - 2; i >= 0; i -= 2) masked[i].userData = masked[i + 1];
  }
  if (!masked.length) return clone;
  const ancestors = [];
  let index = 0;
  function restore(object, result) {
    if (!result) return;
    if (object === masked[index]) {
      result.userData = copyValue(masked[index + 1], mode, ancestors, options?.omit) ?? {};
      index += 2;
    }
    if (recursive && index < masked.length) {
      for (let i = 0; i < object.children?.length; i++) restore(object.children[i], result.children[i]);
    }
  }
  restore(source, clone);
  return clone;
}
