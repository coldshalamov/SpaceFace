// One door for every runtime and load-time geometry merge in src/render. Three's mergeGeometries
// logs a console error (the `make sure "uv" attribute exists` noise on a wreck merge) whenever the
// inputs' attribute layouts disagree. This helper checks the layouts first: the one tolerated gap —
// a missing uv — is filled zeroed on the inputs that lack it, any other mismatch returns null
// WITHOUT calling Three, and compatible inputs merge exactly as before. Callers keep their existing
// null fallbacks; what gets merged, and when, does not change.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function attributeArrayType(attr) {
  const array = attr && (attr.array || (attr.data && attr.data.array));
  return (array && array.constructor) || Float32Array;
}

function attributeSpec(attr) {
  return {
    itemSize: attr ? attr.itemSize || 1 : 0,
    normalized: !!(attr && attr.normalized),
    ArrayType: attributeArrayType(attr),
    gpuType: attr ? attr.gpuType : undefined,
  };
}

function sameAttributeSpec(a, b) {
  return a.itemSize === b.itemSize
    && a.normalized === b.normalized
    && a.ArrayType === b.ArrayType
    && a.gpuType === b.gpuType;
}

// Keys and target count per morph channel. A mismatch here makes Three log or throw mid-merge.
function morphSignature(geometry) {
  const morph = geometry.morphAttributes || {};
  return Object.keys(morph).sort().map((name) => `${name}:${(morph[name] || []).length}`).join(',');
}

function morphSpecsAgree(geometries) {
  const first = geometries[0].morphAttributes || {};
  for (const name of Object.keys(first)) {
    const targets = first[name] || [];
    for (let t = 0; t < targets.length; t++) {
      const spec = attributeSpec(targets[t]);
      for (const geometry of geometries) {
        if (!sameAttributeSpec(spec, attributeSpec((geometry.morphAttributes[name] || [])[t]))) return false;
      }
    }
  }
  return true;
}

/**
 * Merge BufferGeometries the way THREE.mergeGeometries does, but never on mismatched inputs:
 * compatible inputs merge exactly as before; anything else returns null with no console noise.
 */
export function mergeCompatibleGeometries(geometries, { useGroups = false } = {}) {
  if (!Array.isArray(geometries) || geometries.length === 0) return null;
  if (geometries.some((geometry) => !geometry || !geometry.isBufferGeometry)) return null;
  const indexed = !!geometries[0].index;
  const specs = new Map(); // canonical spec per attribute name, from the first geometry carrying it
  for (const geometry of geometries) {
    if (!!geometry.index !== indexed) return null;
    for (const name of Object.keys(geometry.attributes)) {
      const spec = attributeSpec(geometry.getAttribute(name));
      const seen = specs.get(name);
      if (!seen) specs.set(name, spec);
      else if (!sameAttributeSpec(seen, spec)) return null;
    }
  }
  const morphSignature0 = morphSignature(geometries[0]);
  const morphTargetsRelative = !!geometries[0].morphTargetsRelative;
  if (geometries.some((geometry) => morphSignature(geometry) !== morphSignature0)) return null;
  if (geometries.some((geometry) => !!geometry.morphTargetsRelative !== morphTargetsRelative)) return null;
  if (!morphSpecsAgree(geometries)) return null;
  // The one tolerated mismatch: uv missing on some inputs. Fill it zeroed so the layouts agree;
  // anything else missing on one piece only (a colour, a wider normal) stays a clean null.
  const missing = [...specs.keys()].filter((name) => geometries.some((geometry) => !geometry.getAttribute(name)));
  if (missing.length > 1 || (missing.length === 1 && missing[0] !== 'uv')) return null;
  if (missing.length === 1) {
    const uvSpec = specs.get('uv');
    if (!uvSpec || uvSpec.itemSize !== 2 || uvSpec.normalized || uvSpec.ArrayType !== Float32Array) return null;
    for (const geometry of geometries) {
      if (geometry.getAttribute('uv')) continue;
      const position = geometry.getAttribute('position');
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((position ? position.count : 0) * 2), 2));
    }
  }
  return mergeGeometries(geometries, useGroups);
}
