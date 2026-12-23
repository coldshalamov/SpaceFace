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

/** Shared by the authored hull and the rock batch. Keep warm metal readable under bloom. */
export const INSTANCE_FLASH_COLOR = Object.freeze([1.0, 0.82, 0.55]);
export const INSTANCE_FLASH_INTENSITY = 0.7;

// The spot rides the three free lanes of the wear row: scene x and z, then its colour, reach (quarter
// units) and power (1/255) in one whole number the vertex shader takes apart. 0 is no spot.
export function packStrike(tone, reach, power) {
  const p = Math.min(255, Math.max(0, Math.round(power * 255)));
  return p ? (tone * 4096 + Math.min(4095, Math.max(1, Math.round(reach * 4)))) * 256 + p : 0;
}

export function createAppearance() {
  return { r: 1, g: 1, b: 1, glow: 0, flash: 0, dissolve: 0, flags: 0, alpha: 1, emissiveScale: 1 };
}

/** The hull hit flash would touch this material (hullHitFlash isFlashable, material half). */
export function isInstanceFlashable(material) {
  return !!(material && material.emissive && material.emissive.isColor
    && !material.transparent && material.blending === THREE.NormalBlending
    && Number.isFinite(material.emissiveIntensity)
    && !(material.userData && (material.userData.sfNoHitFlash || material.userData.shieldShell
      || material.userData.sfHitFlashClone)));
}

function glslFloat(v) {
  const s = String(v);
  return /[.eE]/.test(s) ? s : `${s}.0`;
}

const FLASH_GLSL = `vec3(${INSTANCE_FLASH_COLOR.map(glslFloat).join(', ')}) * (${glslFloat(INSTANCE_FLASH_INTENSITY)} * vInstParams.y)`;

const baseCacheKey = Object.getOwnPropertyDescriptor(THREE.Material.prototype, 'customProgramCacheKey').value;

// The fitted graph has already evaluated damage, paint, lamp and nozzle drivers.
// Carry their final linear values, including the *coloured* rank-up flash, through
// the same surface program on both repeated parts and multi-draw fittings.
export const SURFACE_ATTRIBUTES = ['sfBodyPaint', 'sfBodyLight', 'sfBodyFinish', 'sfBodyMark', 'sfBodyWear'];
export const SURFACE_STRIDE = SURFACE_ATTRIBUTES.length * 4;
const surfaceRows = new WeakMap();
export function bindSurfaceRow(leaf, row) {
  if (row) surfaceRows.set(leaf, row);
  else surfaceRows.delete(leaf);
}

export function hasSurfaceRow(leaf) {
  return surfaceRows.has(leaf);
}

// Accent colour per hull layout, parsed once and carried in one lane of the row, eight bits a channel.
const packRgb = (r, g, b) => Math.round(r * 255) * 65536 + Math.round(g * 255) * 256 + Math.round(b * 255);
const PLAIN_ACCENT = packRgb(1, 1, 1);
const accentRows = new WeakMap();
function accentRgb(source) {
  const layout = source.userData.spacefaceHullLayout;
  if (!layout) return PLAIN_ACCENT;
  const text = layout.accent || '#ffffff';
  let hit = accentRows.get(layout);
  if (!hit || hit.text !== text) {
    const color = new THREE.Color(text);
    hit = { text, rgb: packRgb(color.r, color.g, color.b) };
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
  const seam = hit?.seam || 0;
  const kind = (m.userData.spacefaceHullLayout?.kind || 0) + seam;
  const seamX = seam ? hit.seamX : 0;
  const seamZ = seam ? hit.seamZ : 0;
  const strike = hit?.power > 0 ? packStrike(hit.tone, hit.reach, hit.power) : 0;
  const strikeX = strike ? hit.x : 0;
  const strikeZ = strike ? hit.z : 0;
  if (values[i] === Math.fround(color.r) && values[i + 1] === Math.fround(color.g)
      && values[i + 2] === Math.fround(color.b) && values[i + 3] === Math.fround(m.roughness)
      && values[i + 4] === Math.fround(r) && values[i + 5] === Math.fround(g)
      && values[i + 6] === Math.fround(b) && values[i + 7] === Math.fround(m.metalness)
      && values[i + 8] === Math.fround(rim) && values[i + 9] === Math.fround(frost)
      && values[i + 10] === Math.fround(m.envMapIntensity) && values[i + 11] === Math.fround(phase)
      && values[i + 12] === accent && values[i + 13] === Math.fround(seamX)
      && values[i + 14] === Math.fround(seamZ) && values[i + 15] === kind
      && values[i + 16] === Math.fround(wear) && values[i + 17] === Math.fround(strikeX)
      && values[i + 18] === Math.fround(strikeZ) && values[i + 19] === strike) return false;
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
  values[i++] = accent;
  values[i++] = seamX;
  values[i++] = seamZ;
  values[i++] = kind;
  values[i++] = wear;
  values[i++] = strikeX;
  values[i++] = strikeZ;
  values[i] = strike;
  return true;
}

export function setSurfaceFlash(leaf, flash) {
  const row = surfaceRows.get(leaf);
  if (!row) return false;
  // reserve() decides which rows draw directly. A live carrier alone
  // says nothing about this leaf's place in the written prefix.
  if (flash) row.flashingRows.add(row);
  else row.flashingRows.delete(row);
  row.flash = flash;
  return true;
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
