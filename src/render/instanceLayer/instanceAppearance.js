// Per-instance appearance for instanced bodies: the few things that differ between two members of
// one draw key, moved out of per-entity materials and into one vec4 attribute plus the stock
// `instanceColor` attribute. Everything else (maps, roughness, lighting, shadows) is the shared
// material, unchanged.
//
//   instanceColor  rgb   hull/team/paint tint, MULTIPLIES the base colour (three's own
//                        USE_INSTANCING_COLOR path; white = untouched)
//   aInstParams    x     glow    additive emissive in uInstGlow colour (damage / heat glow)
//                  y     flash   additive white (hit flash)
//                  z     dissolve 0 = fully present .. 1 = gone (spawn-in / despawn fade)
//                  w     flags   reserved for the shader (cloak, etc.); stored, not yet read
//
// Every default is zero, so an instance nobody wrote draws exactly like the plain material. That is
// why `dissolve` (not "opacity") is the stored quantity: a zeroed attribute must mean "visible".
//
// Opaque materials fade with an ordered-dither discard (what shipping engines do for LOD and
// spawn fades: no sorting, no blend state change, no second pass). Transparent materials scale
// diffuse alpha instead. Only chunk-based materials (Standard / Physical / Phong / Lambert) are
// patched; a hand-written ShaderMaterial keeps its own program and ignores the attributes.
import * as THREE from 'three';

export const INSTANCE_PARAMS_ATTRIBUTE = 'aInstParams';
export const INSTANCE_PARAMS_STRIDE = 4;
export const INSTANCE_APPEARANCE_KEY = 'sfInstanceAppearance';

const DEFAULT_GLOW = Object.freeze([1.0, 0.42, 0.12]);

export function createAppearance() {
  return { r: 1, g: 1, b: 1, glow: 0, flash: 0, dissolve: 0, flags: 0 };
}

export function resetAppearance(a) {
  a.r = 1; a.g = 1; a.b = 1; a.glow = 0; a.flash = 0; a.dissolve = 0; a.flags = 0;
  return a;
}

const baseCacheKey = Object.getOwnPropertyDescriptor(THREE.Material.prototype, 'customProgramCacheKey').value;

/**
 * Patch `material` (in place; the layer passes a clone) so instanced draws honour the per-instance
 * attributes. Chains any hook the material already carries. Idempotent.
 */
export function installInstanceAppearance(material, { glowColor = DEFAULT_GLOW } = {}) {
  if (!material || material.userData?.[INSTANCE_APPEARANCE_KEY]) return material;
  const transparent = material.transparent === true;
  const previousHook = material.onBeforeCompile;
  const ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null;
  const previousKeyText = ownKey ? null : baseCacheKey.call({ onBeforeCompile: previousHook });
  const glow = { value: new THREE.Color(glowColor[0], glowColor[1], glowColor[2]) };
  material.userData = material.userData || {};
  material.userData[INSTANCE_APPEARANCE_KEY] = { glow: glow.value };
  material.onBeforeCompile = function onBeforeCompileInstanceAppearance(shader, renderer) {
    if (typeof previousHook === 'function') previousHook.call(this, shader, renderer);
    shader.uniforms.uInstGlow = glow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        `#include <common>\nattribute vec4 ${INSTANCE_PARAMS_ATTRIBUTE};\nvarying vec4 vInstParams;`)
      .replace('#include <begin_vertex>',
        `#include <begin_vertex>\nvInstParams = ${INSTANCE_PARAMS_ATTRIBUTE};`);
    let fragment = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec4 vInstParams;\nuniform vec3 uInstGlow;\n'
      + 'float sfInstHash(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }');
    fragment = transparent
      ? fragment.replace('#include <color_fragment>',
        '#include <color_fragment>\n  diffuseColor.a *= 1.0 - vInstParams.z;')
      : fragment.replace('#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\n  if (vInstParams.z > 0.0 && sfInstHash(gl_FragCoord.xy) < vInstParams.z) discard;');
    shader.fragmentShader = fragment.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uInstGlow * vInstParams.x + vec3(vInstParams.y);');
  };
  material.customProgramCacheKey = function customProgramCacheKeyInstanceAppearance() {
    const base = ownKey ? ownKey.call(this) : previousKeyText;
    return `${base}|sfInstApp${transparent ? 'T' : 'O'}`;
  };
  material.needsUpdate = true;
  return material;
}
