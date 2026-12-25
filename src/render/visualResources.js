// Shared materials and geometry live until context reset. Mesh teardown must leave them intact.
import { installIllustratedSurface } from './illustratedSurface.js';

const _geo = new Map();
const _mat = new Map();

function noDispose(obj) { obj.dispose = () => {}; return obj; }

function getGeometry(key, build) {
  let g = _geo.get(key);
  if (!g) { g = noDispose(build()); _geo.set(key, g); }
  return g;
}
function getMaterial(key, build) {
  let m = _mat.get(key);
  if (!m) {
    m = noDispose(build());
    // Procedural rocks, worksite fittings and faction-built hulls share the same illustrated
    // lighting as release models. Their own geology/texture hooks are already installed here.
    installIllustratedSurface(m);
    _mat.set(key, m);
  }
  return m;
}

function disposeMapValues(map) {
  for (const obj of map.values()) {
    if (!obj) continue;
    try { if (typeof obj.dispose === 'function') obj.dispose(); } catch (_) { /* ignore */ }
  }
  map.clear();
}

export function disposeSharedVisualResources(textures) {
  disposeMapValues(textures);
  disposeMapValues(_geo);
  disposeMapValues(_mat);
}

export { _mat as sharedMaterials, noDispose, getGeometry, getMaterial };
