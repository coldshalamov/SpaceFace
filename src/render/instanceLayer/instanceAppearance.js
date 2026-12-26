// Five vec4 rows carry per-part lighting, surface wear and impact marks.
// The material registry owns shaders. This module only packs the live values.
import * as THREE from 'three';
import { instanceLampPhase } from '../lampBus.js';
// The spot rides the three free lanes of the wear row: scene x and z, then its colour, reach (quarter
// units) and power (1/255) in one whole number the vertex shader takes apart. 0 is no spot.
export function packStrike(tone, reach, power) {
  const p = Math.min(255, Math.max(0, Math.round(power * 255)));
  return p ? (tone * 4096 + Math.min(4095, Math.max(1, Math.round(reach * 4)))) * 256 + p : 0;
}

/** The hull hit flash would touch this material (hullHitFlash isFlashable, material half). */
export function isInstanceFlashable(material) {
  return !!(material && material.emissive && material.emissive.isColor
    && !material.transparent && material.blending === THREE.NormalBlending
    && Number.isFinite(material.emissiveIntensity)
    && !(material.userData && (material.userData.sfNoHitFlash || material.userData.shieldShell
      || material.userData.sfHitFlashClone)));
}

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
function accentRgb(layout) {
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
  // Three already applies an explicit map's intensity. Only inherited
  // lighting needs the extra hull multiplier, just like a direct draw.
  const env = m.envMap || !Number.isFinite(m.envMapIntensity) ? 1 : m.envMapIntensity;
  const data = m.userData;
  const layout = data.spacefaceHullLayout;
  const accent = accentRgb(layout);
  const phase = (data.spacefaceLampChannel ? lampPhase(row, m, data) : null) ?? layout?.strength ?? 0;
  const wear = data.spacefaceHullWear?.strength || 0;
  const seam = hit?.seam || 0;
  const kind = (layout?.kind || 0) + seam;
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
      && values[i + 10] === Math.fround(env) && values[i + 11] === Math.fround(phase)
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
  values[i++] = env;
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

// A shared trim has one material but a different phase per actor. Keep it
// with the seat so adjacent ships never evict each other's lamp timings.
function lampPhase(row, source, data) {
  const key = data.spacefaceSharedAsset ? row.actor.id ?? source.uuid : source.uuid;
  if (row.lampChannel !== data.spacefaceLampChannel || row.lampKey !== key) {
    row.lampChannel = data.spacefaceLampChannel;
    row.lampKey = key;
    row.lampPhase = instanceLampPhase(source, key);
  }
  return row.lampPhase;
}
