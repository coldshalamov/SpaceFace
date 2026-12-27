// Shader wrappers that preserve Three.js vertex geometry may participate in native opaque
// player-truth masks. Keep provenance on the actual function identity: userData tags are copyable.
import { Material } from 'three';

const geometryPreservingShaderHooks = new WeakSet();

/** Register a wrapper only when its captured predecessor is known to preserve the vertex pose. */
export function registerGeometryPreservingShaderHook(wrapper, previousHook) {
  if (typeof wrapper !== 'function') return false;
  if (previousHook !== Material.prototype.onBeforeCompile
      && !geometryPreservingShaderHooks.has(previousHook)) return false;
  geometryPreservingShaderHooks.add(wrapper);
  return true;
}

export function isKnownGeometryPreservingShaderHook(hook) {
  return typeof hook === 'function' && geometryPreservingShaderHooks.has(hook);
}

// A wrapper adding its own uniforms may keep the numeric pass bindings
// when it leaves both the stock material values and draw hook alone.
// Do not infer this from pose provenance, names, or copyable userData.
export function preserveIllustratedPass(material, previous) {
  if (!previous?.sfPassUniforms || previous.sfFlightBeforeRender !== material.onBeforeRender) return;
  Object.defineProperties(material.onBeforeCompile, {
    sfFlightBeforeRender: { value: material.onBeforeRender },
    sfPassUniforms: { value: previous.sfPassUniforms },
  });
}

// Rigid groups may share a draw only when the material wrapper reads the rim alone.
const rimOnlyRenderHooks = new WeakSet();
export function registerIllustratedRimHook(hook) {
  rimOnlyRenderHooks.add(hook);
}

export function hasAttestedIllustratedPlowRimHook(material) {
  return rimOnlyRenderHooks.has(material.onBeforeRender)
    && isKnownGeometryPreservingShaderHook(material.onBeforeCompile);
}
