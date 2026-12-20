// Per-instance appearance for instanced bodies: the few things that differ between two members of
// one draw key, moved out of per-entity materials and into two vec4 attributes plus the stock
// `instanceColor` attribute. Everything else (maps, roughness, lighting, shadows) is the shared
// material, unchanged.
//
//   instanceColor  rgb   hull/team/paint tint, MULTIPLIES the base colour (three's own
//                        USE_INSTANCING_COLOR path; white = untouched)
//   aInstParams    x     glow    additive emissive in uInstGlow colour (damage / heat glow)
//                  y     flash   hull hit flash LEVEL (0..1), the level hullHitFlash's book reads
//                  z     dissolve 0 = fully present .. 1 = gone (spawn-in / despawn fade)
//                  w     flags   reserved for the shader (cloak, etc.); stored, not yet read
//   aInstParams2   x     alpha         multiplies the material's opacity (plume cards)
//                  y     emissiveScale multiplies the AUTHORED emissive (nav-light dimming,
//                                      drive-core pulses); the flash and glow are not scaled
//                  z, w  spare (stored 0)
//
// aInstParams defaults to zero, so an instance nobody wrote draws exactly like the plain material
// (that is why `dissolve`, not "opacity", is the stored quantity). aInstParams2 defaults to
// (1, 1, 0, 0); the layer fills that at freeze and writes it for every fresh member. A material
// patched here and also drawn by a plain (non-instanced) mesh reads neither attribute: the reads
// sit under USE_INSTANCING and the plain draw takes the defaults.
//
// The hit flash is hullHitFlash's math exactly, per instance instead of per material clone:
//   emissive_out = authored_emissive * authored_intensity + vec3(1.0, 0.82, 0.55) * 0.7 * flash
// added BEFORE the emissive map, as the clone's emissive colour is, and only on materials
// hullHitFlash would flash (isFlashable: lit emissive, opaque, NormalBlending, finite intensity,
// not sfNoHitFlash / shieldShell). A part whose LEAF opts out (blink / plume) is masked by the
// layer (part option flash:false), not here. `instanceFlashEmissive` is the same math in JS.
//
// Opaque materials fade with an ordered-dither discard (what shipping engines do for LOD and
// spawn fades: no sorting, no blend state change, no second pass). Transparent materials scale
// diffuse alpha instead. Only chunk-based materials (Standard / Physical / Phong / Lambert) are
// patched; a hand-written ShaderMaterial keeps its own program and ignores the attributes.
import * as THREE from 'three';
import { instanceLampPhase } from '../lampBus.js';
export { createSurfaceMaterial, createSurfaceMaterialLease } from '../materials/registry.js';

export const INSTANCE_PARAMS_ATTRIBUTE = 'aInstParams';
export const INSTANCE_PARAMS2_ATTRIBUTE = 'aInstParams2';
export const INSTANCE_PARAMS_STRIDE = 4;
export const INSTANCE_PARAMS2_STRIDE = 4;
/** Every per-instance attribute the layer itself owns on a key's wrapper geometry. */
export const INSTANCE_OWNED_ATTRIBUTES = Object.freeze([INSTANCE_PARAMS_ATTRIBUTE, INSTANCE_PARAMS2_ATTRIBUTE]);
export const INSTANCE_APPEARANCE_KEY = 'sfInstanceAppearance';
/** Shared by the authored hull and the rock batch. Keep warm metal readable under bloom. */
export const INSTANCE_FLASH_COLOR = Object.freeze([1.0, 0.82, 0.55]);
export const INSTANCE_FLASH_INTENSITY = 0.7;

const DEFAULT_GLOW = Object.freeze([1.0, 0.42, 0.12]);

export function createAppearance() {
  return { r: 1, g: 1, b: 1, glow: 0, flash: 0, dissolve: 0, flags: 0, alpha: 1, emissiveScale: 1 };
}

export function resetAppearance(a) {
  a.r = 1; a.g = 1; a.b = 1; a.glow = 0; a.flash = 0; a.dissolve = 0; a.flags = 0;
  a.alpha = 1; a.emissiveScale = 1;
  return a;
}

/** The hull hit flash would touch this material (hullHitFlash isFlashable, material half). */
export function isInstanceFlashable(material) {
  return !!(material && material.emissive && material.emissive.isColor
    && !material.transparent && material.blending === THREE.NormalBlending
    && Number.isFinite(material.emissiveIntensity)
    && !(material.userData && (material.userData.sfNoHitFlash || material.userData.shieldShell
      || material.userData.sfHitFlashClone)));
}

/**
 * The emissive radiance (before the emissive map) an instance of `material` draws with: the JS
 * twin of the shader. Equals the colour hullHitFlash paints on its clone for the same flash level
 * (emissiveScale 1). Returns `out` (a THREE.Color); a material with no emissive gives black.
 */
export function instanceFlashEmissive(out, material, flash = 0, emissiveScale = 1) {
  if (!material || !material.emissive || !material.emissive.isColor) return out.setRGB(0, 0, 0);
  const i = Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 1;
  const e = material.emissive;
  out.setRGB(e.r * i * emissiveScale, e.g * i * emissiveScale, e.b * i * emissiveScale);
  if (flash > 0 && isInstanceFlashable(material)) {
    const f = flash * INSTANCE_FLASH_INTENSITY;
    out.r += INSTANCE_FLASH_COLOR[0] * f;
    out.g += INSTANCE_FLASH_COLOR[1] * f;
    out.b += INSTANCE_FLASH_COLOR[2] * f;
  }
  return out;
}

function glslFloat(v) {
  const s = String(v);
  return /[.eE]/.test(s) ? s : `${s}.0`;
}

const FLASH_GLSL = `vec3(${INSTANCE_FLASH_COLOR.map(glslFloat).join(', ')}) * (${glslFloat(INSTANCE_FLASH_INTENSITY)} * vInstParams.y)`;

const baseCacheKey = Object.getOwnPropertyDescriptor(THREE.Material.prototype, 'customProgramCacheKey').value;

/**
 * Patch `material` (in place; the layer passes a clone) so instanced draws honour the per-instance
 * attributes. Chains any hook the material already carries. Idempotent.
 */
export function installInstanceAppearance(material, { glowColor = DEFAULT_GLOW } = {}) {
  if (!material || material.userData?.[INSTANCE_APPEARANCE_KEY]) return material;
  const transparent = material.transparent === true;
  const flashable = isInstanceFlashable(material);
  const previousHook = material.onBeforeCompile;
  const ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null;
  const previousKeyText = ownKey ? null : baseCacheKey.call({ onBeforeCompile: previousHook });
  const glow = { value: new THREE.Color(glowColor[0], glowColor[1], glowColor[2]) };
  material.userData = material.userData || {};
  material.userData[INSTANCE_APPEARANCE_KEY] = { glow: glow.value, flashable };
  material.onBeforeCompile = function onBeforeCompileInstanceAppearance(shader, renderer) {
    if (typeof previousHook === 'function') previousHook.call(this, shader, renderer);
    shader.uniforms.uInstGlow = glow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        `#include <common>\nattribute vec4 ${INSTANCE_PARAMS_ATTRIBUTE};\nattribute vec4 ${INSTANCE_PARAMS2_ATTRIBUTE};\n`
        + 'varying vec4 vInstParams;\nvarying vec4 vInstParams2;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\n'
        + `  vInstParams = ${INSTANCE_PARAMS_ATTRIBUTE};\n  vInstParams2 = ${INSTANCE_PARAMS2_ATTRIBUTE};\n`
        + '#else\n  vInstParams = vec4(0.0);\n  vInstParams2 = vec4(1.0, 1.0, 0.0, 0.0);\n#endif');
    let fragment = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec4 vInstParams;\nvarying vec4 vInstParams2;\nuniform vec3 uInstGlow;\n'
      + 'float sfInstHash(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }');
    fragment = transparent
      ? fragment.replace('#include <color_fragment>',
        '#include <color_fragment>\n  diffuseColor.a *= vInstParams2.x * (1.0 - vInstParams.z);')
      : fragment
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.a *= vInstParams2.x;')
        .replace('#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\n  if (vInstParams.z > 0.0 && sfInstHash(gl_FragCoord.xy) < vInstParams.z) discard;');
    // Scale the authored emissive and add the hit flash where hullHitFlash's clone colour lands
    // (before the emissive map multiplies it); the damage glow stays after the map, as before.
    const emissivePre = flashable
      ? `  totalEmissiveRadiance = totalEmissiveRadiance * vInstParams2.y + ${FLASH_GLSL};\n`
      : '  totalEmissiveRadiance *= vInstParams2.y;\n';
    shader.fragmentShader = fragment.replace('#include <emissivemap_fragment>',
      `${emissivePre}#include <emissivemap_fragment>\n  totalEmissiveRadiance += uInstGlow * vInstParams.x;`);
  };
  material.customProgramCacheKey = function customProgramCacheKeyInstanceAppearance() {
    const base = ownKey ? ownKey.call(this) : previousKeyText;
    return `${base}|sfInstApp2${transparent ? 'T' : 'O'}${flashable ? 'F' : ''}`;
  };
  material.needsUpdate = true;
  return material;
}

// The fitted graph has already evaluated damage, paint, lamp and nozzle drivers.
// Carry their final linear values, including the *coloured* rank-up flash, through
// the same surface program on both repeated parts and multi-draw fittings.
export const SURFACE_ATTRIBUTES = ['sfBodyPaint', 'sfBodyLight', 'sfBodyFinish', 'sfBodyMark', 'sfBodyWear'];
export const SURFACE_STRIDE = SURFACE_ATTRIBUTES.length * 4;
const surfaceRows = new WeakMap();
const surfaceFlashes = new WeakMap();
export function bindSurfaceRow(leaf, row) {
  if (row) {
    row.flash = surfaceFlashes.get(leaf);
    surfaceRows.set(leaf, row);
  }
  else surfaceRows.delete(leaf);
}

export function surfaceTakesFlash(leaf, active) {
  const row = surfaceRows.get(leaf);
  if (!active) return !!row;
  return !!(row?.range?.mesh && row.source === leaf.material && row.range.mesh.parent
    && !row.range.mesh.userData.pipelinesPending);
}

// Accent rgb per hull layout, parsed once. Rows only read r/g/b (writeSurface),
// so one frozen tuple serves every row of every compile that binds this layout
// instead of allocating a fresh THREE.Color per row per compile.
const accentRows = new WeakMap();
function accentRgb(source) {
  const layout = source.userData.spacefaceHullLayout;
  if (!layout) return null;
  const text = layout.accent || '#ffffff';
  let hit = accentRows.get(layout);
  if (!hit || hit.text !== text) {
    const color = new THREE.Color(text);
    hit = { text, rgb: Object.freeze({ r: color.r, g: color.g, b: color.b }) };
    accentRows.set(layout, hit);
  }
  return hit.rgb;
}

export function writeSurface(values, slot, row) {
  const m = row.source, color = m.color, light = m.emissive, gain = m.emissiveIntensity;
  const hit = row.flash;
  let i = slot * SURFACE_STRIDE;
  // Paint, emissive and hull drivers mutate values without changing Material.version.
  // Compare against the actual packed slot, so a shared paint edit, flash or slot
  // migration never requires a second material cache or a forced pose update.
  const r = light.r * gain + (hit?.r || 0);
  const g = light.g * gain + (hit?.g || 0);
  const b = light.b * gain + (hit?.b || 0);
  const rim = row.leaf.userData.powerPlowRim || 0;
  const frost = row.actor.root.userData.cryoFrost || 0;
  const accent = accentRgb(m);
  const phase = surfacePhase(m, row.actor.id);
  const wear = m.userData.spacefaceHullWear?.strength || 0;
  const kind = m.userData.spacefaceHullLayout?.kind || 0;
  if (values[i] === Math.fround(color.r) && values[i + 1] === Math.fround(color.g)
      && values[i + 2] === Math.fround(color.b) && values[i + 3] === Math.fround(m.roughness)
      && values[i + 4] === Math.fround(r) && values[i + 5] === Math.fround(g)
      && values[i + 6] === Math.fround(b) && values[i + 7] === Math.fround(m.metalness)
      && values[i + 8] === Math.fround(rim) && values[i + 9] === Math.fround(frost)
      && values[i + 10] === Math.fround(m.envMapIntensity) && values[i + 11] === Math.fround(phase)
      && values[i + 12] === Math.fround(accent?.r ?? 1) && values[i + 13] === Math.fround(accent?.g ?? 1)
      && values[i + 14] === Math.fround(accent?.b ?? 1) && values[i + 15] === Math.fround(kind)
      && values[i + 16] === Math.fround(wear)) return false;
  values[i++] = color.r;
  values[i++] = color.g;
  values[i++] = color.b;
  values[i++] = m.roughness;
  values[i++] = r;
  values[i++] = g;
  values[i++] = b;
  values[i++] = m.metalness;
  values[i++] = rim;
  values[i++] = frost;
  values[i++] = m.envMapIntensity;
  values[i++] = phase;
  values[i++] = accent?.r ?? 1;
  values[i++] = accent?.g ?? 1;
  values[i++] = accent?.b ?? 1;
  values[i++] = kind;
  values[i] = wear;
  return true;
}

export function setSurfaceFlash(leaf, flash) {
  // Map and any bound row are written together (bindSurfaceRow copies the
  // map value), so an identical flash is already recorded on both.
  if (surfaceFlashes.get(leaf) === flash) return;
  const row = surfaceRows.get(leaf);
  if (flash) surfaceFlashes.set(leaf, flash);
  else surfaceFlashes.delete(leaf);
  if (row) row.flash = flash;
}

// Lamp phase and deck layout belong to disjoint material families. The phase
// rides the instance finish row (vBodyFinish.w) so rows whose source trim
// materials share one carrier still keep their own phase and lamp channel.
// Memoised per source material, validated on every input the value depends
// on (phase key, lamp channel, layout object and its strength): a recompile
// of the same actor reuses the phase instead of rehashing the same binding.
const surfacePhases = new WeakMap();
export function surfacePhase(source, actorId) {
  const layout = source?.userData?.spacefaceHullLayout;
  const phaseKey = source?.userData?.spacefaceSharedAsset ? actorId : source?.uuid;
  const channel = source?.userData?.spacefaceLampChannel;
  const strength = layout?.strength;
  const hit = source ? surfacePhases.get(source) : undefined;
  if (hit && hit.phaseKey === phaseKey && hit.channel === channel
      && hit.layout === layout && hit.strength === strength) return hit.value;
  const value = instanceLampPhase(source, phaseKey) ?? strength ?? 0;
  if (source) surfacePhases.set(source, { phaseKey, channel, layout, strength, value });
  return value;
}
