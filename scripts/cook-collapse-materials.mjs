#!/usr/bin/env node
/**
 * Offline material-collapse and micro-part weld cook script (ASSET-COOK-1 / Doc 23 R16).
 *
 * Collapses tint-only duplicate materials in SpaceFace GLBs by baking per-material tint into
 * vertex colour (COLOR_0) with per-channel-max baseColorFactor normalization (keeping 8-bit
 * release quantization within <1 sRGB LSB), merges steady untextured emissives into one
 * HDR-calibrated emissive palette texture when >=2 exist, optionally welds fixed bow Retro
 * thruster ports + SOCKET_Retro_* onto enemy hulls, optionally bakes micro-motion sub-parts
 * while preserving rest-pose MOTION_* pivots for motion banks, and merges meshes per
 * (parent, LOD, hookGroup, material).
 *
 * Usage:
 *   node scripts/cook-collapse-materials.mjs --in=assets/ships/parts/wholeships/ashline_lode.glb --in-place --bake-retro
 *   node scripts/cook-collapse-materials.mjs --files=a.glb,b.glb --in-place --bake-retro --merge-brushed-metal
 *   node scripts/cook-collapse-materials.mjs --in=a.glb --out=.devshots/test.glb --dry-run
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Accessor, Logger, NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';
import { compactPrimitive, joinPrimitives, prune, transformPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PNG } from 'pngjs';

import { resolveLampChannel } from '../src/data/lampChannels.js';
import { resolveLookEmissiveGain } from '../src/data/lookMoods.js';
import { buildSkinSeatIndex, flankSeat } from '../src/render/thruster/retroSkinSeat.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const IDENTITY_MATRIX = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const RETRO_SPLAY = 0.349;
const RETRO_MOUNT_Y = 0.055;
const RETRO_RAY_FAR_Z = 4.0;
const RETRO_TARGET_LENGTH = 1.72;
const DEFAULT_RETRO_PROFILE = Object.freeze({ station: 0.40, halfSpan: 0.42, bell: 0.042 });

// ---------------------------------------------------------------------------
// Math & color helpers
// ---------------------------------------------------------------------------

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function linearToSrgbByte(c) {
  const clamped = clamp01(c);
  const s = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * (clamped ** (1 / 2.4)) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function isIdentityMatrix(m) {
  for (let i = 0; i < 16; i++) {
    if (Math.abs(m[i] - IDENTITY_MATRIX[i]) > 1e-6) return false;
  }
  return true;
}

function multiplyMatrices(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4]
        + a[4 + r] * b[c * 4 + 1]
        + a[8 + r] * b[c * 4 + 2]
        + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function transformPoint(p, m) {
  const x = p[0], y = p[1], z = p[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  const invW = w && w !== 1 ? 1 / w : 1;
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) * invW,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) * invW,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) * invW,
  ];
}

function invertMatrix4(m) {
  const out = new Array(16);
  const m00 = m[0], m01 = m[1], m02 = m[2], m03 = m[3];
  const m10 = m[4], m11 = m[5], m12 = m[6], m13 = m[7];
  const m20 = m[8], m21 = m[9], m22 = m[10], m23 = m[11];
  const m30 = m[12], m31 = m[13], m32 = m[14], m33 = m[15];
  const b00 = m00 * m11 - m01 * m10, b01 = m00 * m12 - m02 * m10;
  const b02 = m00 * m13 - m03 * m10, b03 = m01 * m12 - m02 * m11;
  const b04 = m01 * m13 - m03 * m11, b05 = m02 * m13 - m03 * m12;
  const b06 = m20 * m31 - m21 * m30, b07 = m20 * m32 - m22 * m30;
  const b08 = m20 * m33 - m23 * m30, b09 = m21 * m32 - m22 * m31;
  const b10 = m21 * m33 - m23 * m31, b11 = m22 * m33 - m23 * m32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) return [...IDENTITY_MATRIX];
  det = 1 / det;
  out[0] = (m11 * b11 - m12 * b10 + m13 * b09) * det;
  out[1] = (m02 * b10 - m01 * b11 - m03 * b09) * det;
  out[2] = (m31 * b05 - m32 * b04 + m33 * b03) * det;
  out[3] = (m22 * b04 - m21 * b05 - m23 * b03) * det;
  out[4] = (m12 * b08 - m10 * b11 - m13 * b07) * det;
  out[5] = (m00 * b11 - m02 * b08 + m03 * b07) * det;
  out[6] = (m32 * b02 - m30 * b05 - m33 * b01) * det;
  out[7] = (m20 * b05 - m22 * b02 + m23 * b01) * det;
  out[8] = (m10 * b10 - m11 * b08 + m13 * b06) * det;
  out[9] = (m01 * b08 - m00 * b10 - m03 * b06) * det;
  out[10] = (m30 * b04 - m31 * b02 + m33 * b00) * det;
  out[11] = (m21 * b02 - m20 * b04 - m23 * b00) * det;
  out[12] = (m11 * b07 - m10 * b09 - m12 * b06) * det;
  out[13] = (m00 * b09 - m01 * b07 + m02 * b06) * det;
  out[14] = (m31 * b01 - m30 * b03 - m32 * b00) * det;
  out[15] = (m20 * b03 - m21 * b01 + m22 * b00) * det;
  return out;
}

function triCountOfPrimitive(prim) {
  const idx = prim.getIndices();
  const pos = prim.getAttribute('POSITION');
  return Math.floor((idx ? idx.getCount() : (pos ? pos.getCount() : 0)) / 3);
}

// ---------------------------------------------------------------------------
// Accessor / attribute normalization
// ---------------------------------------------------------------------------

function dequantizeAttributeToFloat(document, accessor) {
  if (!accessor) return null;
  if (accessor.getComponentType() === Accessor.ComponentType.FLOAT && !accessor.getNormalized()) {
    return accessor;
  }
  const count = accessor.getCount();
  const elemSize = accessor.getElementSize();
  const out = new Float32Array(count * elemSize);
  const tmp = new Array(elemSize);
  for (let i = 0; i < count; i++) {
    accessor.getElement(i, tmp);
    for (let k = 0; k < elemSize; k++) out[i * elemSize + k] = tmp[k];
  }
  return document.createAccessor(accessor.getName())
    .setType(accessor.getType())
    .setArray(out)
    .setNormalized(false)
    .setBuffer(accessor.getBuffer());
}

function ensureUint32Indices(document, prim) {
  const pos = prim.getAttribute('POSITION');
  const vertCount = pos ? pos.getCount() : 0;
  const existing = prim.getIndices();
  if (existing) {
    const arr = existing.getArray();
    if (arr instanceof Uint32Array) return;
    const u32 = new Uint32Array(arr.length);
    for (let i = 0; i < arr.length; i++) u32[i] = arr[i];
    prim.setIndices(document.createAccessor().setType(Accessor.Type.SCALAR).setArray(u32).setBuffer(existing.getBuffer()));
    return;
  }
  const u32 = new Uint32Array(vertCount);
  for (let i = 0; i < vertCount; i++) u32[i] = i;
  prim.setIndices(document.createAccessor().setType(Accessor.Type.SCALAR).setArray(u32).setBuffer(pos.getBuffer()));
}

function compactIndicesToOptimalType(document, prim) {
  const pos = prim.getAttribute('POSITION');
  const idx = prim.getIndices();
  if (!pos || !idx) return;
  const vertCount = pos.getCount();
  const arr = idx.getArray();
  if (vertCount <= 65535 && !(arr instanceof Uint16Array)) {
    const u16 = new Uint16Array(arr.length);
    for (let i = 0; i < arr.length; i++) u16[i] = arr[i];
    prim.setIndices(document.createAccessor().setType(Accessor.Type.SCALAR).setArray(u16).setBuffer(idx.getBuffer()));
  }
}

function ensurePrimitiveFloatStreams(document, prim) {
  for (const sem of prim.listSemantics()) {
    const acc = prim.getAttribute(sem);
    if (!acc) continue;
    if (sem === 'COLOR_0') {
      // Always normalize COLOR_0 to VEC3 FLOAT so opaque buckets join cleanly.
      const count = acc.getCount();
      const out = new Float32Array(count * 3);
      const tmp = new Array(acc.getElementSize());
      for (let i = 0; i < count; i++) {
        acc.getElement(i, tmp);
        out[i * 3] = tmp[0] ?? 1;
        out[i * 3 + 1] = tmp[1] ?? 1;
        out[i * 3 + 2] = tmp[2] ?? 1;
      }
      prim.setAttribute('COLOR_0', document.createAccessor().setType(Accessor.Type.VEC3).setArray(out).setBuffer(acc.getBuffer()));
      continue;
    }
    if (acc.getComponentType() !== Accessor.ComponentType.FLOAT || acc.getNormalized()) {
      prim.setAttribute(sem, dequantizeAttributeToFloat(document, acc));
    }
  }
  ensureUint32Indices(document, prim);
}

/**
 * Compute UV-derived orthogonal VEC4 tangents for a triangle primitive that has POSITION, NORMAL,
 * and TEXCOORD_0 but lacks TANGENT. Avoids GLTFLoader derivative-tangent shader clones.
 */
function ensurePrimitiveTangents(document, prim) {
  if (prim.getAttribute('TANGENT')) return;
  const pos = prim.getAttribute('POSITION');
  const nrm = prim.getAttribute('NORMAL');
  const uv = prim.getAttribute('TEXCOORD_0');
  const idx = prim.getIndices();
  if (!pos || !nrm || !uv || !idx || prim.getMode() !== 4) return;
  const n = pos.getCount();
  const P = pos.getArray();
  const N = nrm.getArray();
  const U = uv.getArray();
  const I = idx.getArray();
  const tan1 = new Float32Array(n * 3);
  const tan2 = new Float32Array(n * 3);
  for (let t = 0; t + 2 < I.length; t += 3) {
    const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
    const x1 = P[i1 * 3] - P[i0 * 3], y1 = P[i1 * 3 + 1] - P[i0 * 3 + 1], z1 = P[i1 * 3 + 2] - P[i0 * 3 + 2];
    const x2 = P[i2 * 3] - P[i0 * 3], y2 = P[i2 * 3 + 1] - P[i0 * 3 + 1], z2 = P[i2 * 3 + 2] - P[i0 * 3 + 2];
    const s1 = U[i1 * 2] - U[i0 * 2], t1 = U[i1 * 2 + 1] - U[i0 * 2 + 1];
    const s2 = U[i2 * 2] - U[i0 * 2], t2 = U[i2 * 2 + 1] - U[i0 * 2 + 1];
    const det = s1 * t2 - s2 * t1;
    if (Math.abs(det) < 1e-10) continue;
    const r = 1.0 / det;
    const sx = (t2 * x1 - t1 * x2) * r, sy = (t2 * y1 - t1 * y2) * r, sz = (t2 * z1 - t1 * z2) * r;
    const tx = (s1 * x2 - s2 * x1) * r, ty = (s1 * y2 - s2 * y1) * r, tz = (s1 * z2 - s2 * z1) * r;
    for (const vi of [i0, i1, i2]) {
      tan1[vi * 3] += sx; tan1[vi * 3 + 1] += sy; tan1[vi * 3 + 2] += sz;
      tan2[vi * 3] += tx; tan2[vi * 3 + 1] += ty; tan2[vi * 3 + 2] += tz;
    }
  }
  const tangents = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    let tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2];
    const dotNT = nx * tx + ny * ty + nz * tz;
    tx -= nx * dotNT; ty -= ny * dotNT; tz -= nz * dotNT;
    let len = Math.hypot(tx, ty, tz);
    if (len < 1e-6) {
      // Fallback orthogonal axis when UV is degenerate.
      const ax = Math.abs(nx) < 0.9 ? 1 : 0;
      const ay = Math.abs(nx) < 0.9 ? 0 : 1;
      tx = ny * 0 - nz * ay; ty = nz * ax - nx * 0; tz = nx * ay - ny * ax;
      len = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= len; ty /= len; tz /= len;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    const w = (cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2]) < 0 ? -1 : 1;
    tangents[i * 4] = tx; tangents[i * 4 + 1] = ty; tangents[i * 4 + 2] = tz; tangents[i * 4 + 3] = w;
  }
  prim.setAttribute('TANGENT', document.createAccessor().setType(Accessor.Type.VEC4).setArray(tangents).setBuffer(pos.getBuffer()));
}

function applyVertexColorScale(document, prim, scaleRgb) {
  const pos = prim.getAttribute('POSITION');
  if (!pos) return;
  const count = pos.getCount();
  const existing = prim.getAttribute('COLOR_0');
  const out = new Float32Array(count * 3);
  const [sr, sg, sb] = scaleRgb;
  if (existing) {
    const arr = existing.getArray();
    const stride = existing.getElementSize();
    for (let i = 0; i < count; i++) {
      out[i * 3] = clamp01(arr[i * stride] * sr);
      out[i * 3 + 1] = clamp01(arr[i * stride + 1] * sg);
      out[i * 3 + 2] = clamp01(arr[i * stride + 2] * sb);
    }
  } else {
    const cr = clamp01(sr), cg = clamp01(sg), cb = clamp01(sb);
    for (let i = 0; i < count; i++) {
      out[i * 3] = cr;
      out[i * 3 + 1] = cg;
      out[i * 3 + 2] = cb;
    }
  }
  prim.setAttribute('COLOR_0', document.createAccessor().setType(Accessor.Type.VEC3).setArray(out).setBuffer(pos.getBuffer()));
}

function rewritePrimitiveUvConstant(document, prim, u, v) {
  const pos = prim.getAttribute('POSITION');
  if (!pos) return;
  const count = pos.getCount();
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    out[i * 2] = u;
    out[i * 2 + 1] = v;
  }
  prim.setAttribute('TEXCOORD_0', document.createAccessor().setType(Accessor.Type.VEC2).setArray(out).setBuffer(pos.getBuffer()));
}

// ---------------------------------------------------------------------------
// Tiny solid-block PNG builder for steady emissive palette texture
// ---------------------------------------------------------------------------

function buildPalettePng(linearColors, cellSize = 8) {
  const count = Math.max(1, linearColors.length);
  let width = 16;
  while (width < count * cellSize) width *= 2;
  const height = cellSize;
  const png = new PNG({ width, height, colorType: 6 });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = Math.min(count - 1, Math.floor(x / cellSize));
      const rgb = linearColors[cell];
      const idx = (y * width + x) * 4;
      png.data[idx] = linearToSrgbByte(rgb[0]);
      png.data[idx + 1] = linearToSrgbByte(rgb[1]);
      png.data[idx + 2] = linearToSrgbByte(rgb[2]);
      png.data[idx + 3] = 255;
    }
  }
  const bytes = PNG.sync.write(png);
  const centers = linearColors.map((_, idx) => [(idx * cellSize + cellSize * 0.5) / width, 0.5]);
  return { bytes: new Uint8Array(bytes), width, height, centers };
}

// ---------------------------------------------------------------------------
// Material bucketing
// ---------------------------------------------------------------------------

function getEmissiveStrength(mat) {
  const ext = mat.getExtension('KHR_materials_emissive_strength');
  const v = ext?.getEmissiveStrength?.();
  return Number.isFinite(v) ? v : 1;
}

function isEmissiveMaterial(mat) {
  const em = mat.getEmissiveFactor();
  return em[0] > 1e-5 || em[1] > 1e-5 || em[2] > 1e-5;
}

function materialTextureIdentity(document, mat) {
  const textures = document.getRoot().listTextures();
  const idOf = (tex) => {
    if (!tex) return '-';
    const img = tex.getImage();
    const len = img ? img.byteLength : 0;
    return `${tex.getName() || 'tex'}:${textures.indexOf(tex)}:${len}`;
  };
  return [
    idOf(mat.getBaseColorTexture()),
    idOf(mat.getNormalTexture()),
    idOf(mat.getMetallicRoughnessTexture()),
    idOf(mat.getOcclusionTexture()),
  ].join('|');
}

function classifyMaterial(document, mat, options) {
  const name = mat.getName() || '';
  const extras = mat.getExtras() || {};
  const role = String(extras.spacefaceMaterialRole || '').trim().toLowerCase();
  const alpha = mat.getAlphaMode();
  const ds = mat.getDoubleSided();
  const em = isEmissiveMaterial(mat);
  const lampChannel = resolveLampChannel(name, { slot: 'hull' });
  const hasBase = !!mat.getBaseColorTexture();
  const hasNorm = !!mat.getNormalTexture();
  const hasOrm = !!mat.getMetallicRoughnessTexture();
  const hasEmTex = !!mat.getEmissiveTexture();
  const met = mat.getMetallicFactor();

  // Keep transparent, glass/canopy, drive, blinking lamp-bus materials separate.
  if (alpha !== 'OPAQUE') return { kind: 'keep', reason: 'alpha' };
  if (role === 'glass' || /canopy|glass/i.test(name) || mat.getExtension('KHR_materials_transmission') || mat.getExtension('KHR_materials_specular')) {
    return { kind: 'keep', reason: 'glass' };
  }
  if (role === 'drive' || /thruster/i.test(name)) {
    return { kind: 'keep', reason: 'drive' };
  }
  if (lampChannel) {
    return { kind: 'keep', reason: `lamp:${lampChannel}` };
  }

  // Steady untextured emissives -> signal palette bucket (if enabled)
  if (em && !hasBase && !hasNorm && !hasOrm && !hasEmTex) {
    if (options.collapseSteadyEmissive !== false) {
      return { kind: 'steady-emissive', key: `steady-emissive|ds:${ds ? 1 : 0}` };
    }
    return { kind: 'keep', reason: 'emissive' };
  }

  // Textured opaque PBR materials
  if (hasBase && hasNorm && hasOrm && !em) {
    const texKey = materialTextureIdentity(document, mat);
    const isMachineryTex = /machinery/i.test(mat.getBaseColorTexture()?.getName() || '');
    const isPanelTex = /panel/i.test(mat.getBaseColorTexture()?.getName() || '');
    const isBareMetalOnPanel = isPanelTex && met >= 0.50;

    if (isBareMetalOnPanel && options.mergeBrushedMetal === true) {
      // Optional: fold bare metal (runtime clamped met=0.88, rough=0.46) into machinery metal bucket
      return { kind: 'textured-machinery-merge', key: `machinery-merged|ds:${ds ? 1 : 0}`, surfaceClass: 'machinery' };
    }
    if (isMachineryTex && options.mergeBrushedMetal === true) {
      return { kind: 'textured-machinery-merge', key: `machinery-merged|ds:${ds ? 1 : 0}`, surfaceClass: 'machinery' };
    }

    let surfaceClass = 'other';
    if (isPanelTex && met < 0.50) surfaceClass = 'paint';
    else if (isPanelTex && met >= 0.50) surfaceClass = 'bare-metal';
    else if (isMachineryTex) surfaceClass = 'machinery';
    else surfaceClass = met >= 0.50 ? 'metal' : 'dielectric';

    return {
      kind: 'textured-pbr',
      key: `pbr|${texKey}|${surfaceClass}|ds:${ds ? 1 : 0}`,
      surfaceClass,
    };
  }

  return { kind: 'keep', reason: 'other' };
}

// ---------------------------------------------------------------------------
// Node classification & hook parsing
// ---------------------------------------------------------------------------

function isNonRenderNode(node) {
  const name = node.getName() || '';
  const extras = node.getExtras() || {};
  return name === 'COLLISION_HULL' || extras.nonRender === true || extras.spaceface?.nonRender === true;
}

function parseNodeLod(name) {
  const m = /^(LOD[012])(?:_|$)/i.exec(name || '');
  return m ? m[1].toUpperCase() : 'ALWAYS';
}

function parseSecondaryHookGroup(name) {
  return /(HOOK_SECONDARY_[A-Z0-9]+(?:_\d+)?)(?:_|$)/.exec(name)?.[1] ?? null;
}

function parseHookGroup(name, mat) {
  const upper = String(name || '').toUpperCase();
  if (upper.includes('CANOPY') || /canopy|glass/i.test(mat?.getName() || '')) return 'CANOPY';
  if (upper.includes('HOOK_DRIVE_CORE')) return 'HOOK_DRIVE_CORE';
  if (upper.includes('HOOK_DRIVE_FAN')) return 'HOOK_DRIVE_FAN';
  if (upper.includes('HOOK_DRIVE_PLUME')) return 'HOOK_DRIVE_PLUME';
  if (upper.includes('HOOK_NAV_PORT')) return 'HOOK_NAV_PORT';
  if (upper.includes('HOOK_NAV_STARBOARD')) return 'HOOK_NAV_STARBOARD';
  const navMatch = /(HOOK_NAV_[A-Z0-9_]+)/.exec(upper);
  if (navMatch) return navMatch[1];

  // HOOK_SENSOR_*: only emissive lamps actually respond to sensorSlits damage flicker;
  // unlit structural metal masts under HOOK_SENSOR_* can fold into static hull/mechanical.
  const sensorMatch = /(HOOK_SENSOR_[A-Z0-9]+)/.exec(upper);
  if (sensorMatch) {
    if (mat && isEmissiveMaterial(mat)) return sensorMatch[1];
    return 'STATIC';
  }

  const armorMatch = /(HOOK_ARMOR_[A-Z0-9]+)/.exec(upper);
  if (armorMatch) return armorMatch[1];

  const secondary = parseSecondaryHookGroup(upper);
  if (secondary) return secondary;

  return 'STATIC';
}

function isMicroMotionPivot(nodeName) {
  // Bake tiny articulation sub-pivots (Hornet canards/flaps/tippods, Wasp guns/winglets; Mothlight iris/hatch/stock pods, far LOD file only).
  // NEVER bake MOTION_HULL_CORE (whole-hull bob/kick) or Swarm Specialist gameplay pivots!
  return /^MOTION_(HORNET|WASP|MOTHLIGHT)_/.test(nodeName || "");
}

// ---------------------------------------------------------------------------
// Fixed bow Retro thruster geometry generator (matches retroMounts.js flank seating)
// ---------------------------------------------------------------------------

function makeBoxTris(cx, cy, cz, sx, sy, sz, rotY = 0) {
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const xf = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
  const nf = (nx, ny, nz) => [nx * c + nz * s, ny, -nx * s + nz * c];
  const faces = [
    { n: [1, 0, 0], v: [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]] },
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
  ];
  const positions = [], normals = [], uvs = [], indices = [];
  let base = 0;
  for (const f of faces) {
    const n = nf(...f.n);
    const faceUvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i++) {
      const p = xf(...f.v[i]);
      positions.push(...p);
      normals.push(...n);
      uvs.push(faceUvs[i][0] * 0.25, faceUvs[i][1] * 0.25);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return { positions, normals, uvs, indices };
}

function makeNozzleFrustumTris(ax, ay, az, dx, dz, length, rBack, rFront, segments) {
  // Axis lies in XZ plane along (dx, 0, dz), unit length.
  const px = -dz, pz = dx;
  const positions = [], normals = [], uvs = [], indices = [];
  const slope = (rBack - rFront) / Math.max(length, 1e-5);
  const nLen = Math.hypot(1, slope);
  const nr = 1 / nLen, na = slope / nLen;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = px * ca, ry = sa, rz = pz * ca;
    const nx = rx * nr + dx * na, ny = ry * nr, nz = rz * nr + dz * na;
    // Back ring
    positions.push(ax + rx * rBack, ay + ry * rBack, az + rz * rBack);
    normals.push(nx, ny, nz);
    uvs.push((i / segments) * 0.5, 0.25);
    // Front ring
    positions.push(ax + dx * length + rx * rFront, ay + ry * rFront, az + dz * length + rz * rFront);
    normals.push(nx, ny, nz);
    uvs.push((i / segments) * 0.5, 0.5);
  }
  for (let i = 0; i < segments; i++) {
    const b0 = i * 2, f0 = b0 + 1, b1 = b0 + 2, f1 = b0 + 3;
    indices.push(b0, f0, f1, b0, f1, b1);
  }
  // Dark recessed cap slightly inside the mouth
  const capBase = positions.length / 3;
  const cx = ax + dx * (length * 0.55), cy = ay, cz = az + dz * (length * 0.55);
  const capR = rFront * 0.85;
  positions.push(cx, cy, cz);
  normals.push(dx, 0, dz);
  uvs.push(0.125, 0.125);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    positions.push(cx + px * ca * capR, cy + sa * capR, cz + pz * ca * capR);
    normals.push(dx, 0, dz);
    uvs.push(0.125 + ca * 0.05, 0.125 + sa * 0.05);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(capBase, capBase + 1 + i, capBase + 2 + i);
  }
  return { positions, normals, uvs, indices };
}

function measureRetroSeatsFromDocument(document, profile = DEFAULT_RETRO_PROFILE) {
  const root = document.getRoot();
  const collectSoup = (lod0Only) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const rawSoup = [];
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || isNonRenderNode(node)) continue;
      const lod = parseNodeLod(node.getName());
      if (lod0Only && (lod === 'LOD1' || lod === 'LOD2')) continue;
      const wm = Array.from(node.getWorldMatrix());
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const idx = prim.getIndices();
        const count = idx ? idx.getCount() : pos.getCount();
        const tmp = [0, 0, 0];
        for (let i = 0; i + 2 < count; i += 3) {
          for (let k = 0; k < 3; k++) {
            const vi = idx ? idx.getScalar(i + k) : (i + k);
            pos.getElement(vi, tmp);
            const p = transformPoint(tmp, wm);
            rawSoup.push(p[0], p[1], p[2]);
            for (let a = 0; a < 3; a++) {
              if (p[a] < min[a]) min[a] = p[a];
              if (p[a] > max[a]) max[a] = p[a];
            }
          }
        }
      }
    }
    return { min, max, rawSoup };
  };
  let { min, max, rawSoup } = collectSoup(true);
  if (!rawSoup.length) ({ min, max, rawSoup } = collectSoup(false));
  if (!rawSoup.length || !Number.isFinite(min[0])) return null;
  const sourceLength = Math.max(max[0] - min[0], 1e-6);
  const toNorm = RETRO_TARGET_LENGTH / sourceLength;
  const toWorld = sourceLength / RETRO_TARGET_LENGTH;
  const normSoup = new Float32Array(rawSoup.length);
  for (let i = 0; i < rawSoup.length; i++) normSoup[i] = rawSoup[i] * toNorm;
  const seatIndex = buildSkinSeatIndex(normSoup);
  const axisX = Math.cos(RETRO_SPLAY);
  const seats = [];
  for (const side of [-1, 1]) {
    const sideName = side < 0 ? 'Port' : 'Starboard';
    const axisZ = side * Math.sin(RETRO_SPLAY);
    const r = profile.bell;
    const x = profile.station;
    const mouthX = x + 0.05 * axisX;
    const seatMouth = flankSeat(seatIndex, mouthX, RETRO_MOUNT_Y, side, RETRO_RAY_FAR_Z);
    const seatMid = flankSeat(seatIndex, x - r * 2.5, RETRO_MOUNT_Y, side, RETRO_RAY_FAR_Z);
    const seat = seatMouth && seatMid
      ? (Math.abs(seatMouth.z) < Math.abs(seatMid.z) ? seatMouth : seatMid)
      : (seatMouth || seatMid);
    const packY = seat ? Math.min(seat.y, RETRO_MOUNT_Y * 0.5) : 0;
    const span = seat
      ? Math.max(0.06, Math.min(profile.halfSpan, Math.abs(seat.z) - 0.02))
      : profile.halfSpan * 0.85;
    const z = side * span;
    const mouthZ = z + 0.025 * axisZ;
    const sleekR = Math.min(r * 0.44, 0.022) * toWorld;
    seats.push({
      side,
      sideName,
      axis: [axisX, 0, axisZ],
      bellRadius: sleekR,
      mouth: [mouthX * toWorld, packY * toWorld, mouthZ * toWorld],
      socket: [(mouthX + axisX * 0.01) * toWorld, packY * toWorld, (mouthZ + axisZ * 0.01) * toWorld],
    });
  }
  return { sourceLength, seats };
}

function buildRetroPortPrimitives(document, seats, material, colorScale, lodTier) {
  const segments = lodTier === 'LOD2' ? 6 : lodTier === 'LOD1' ? 8 : 10;
  const buffer = document.getRoot().listBuffers()[0] || document.createBuffer();
  const prims = [];
  for (const seat of seats) {
    const r = seat.bellRadius;
    const [dx, , dz] = seat.axis;
    const [mx, my, mz] = seat.mouth;
    const parts = [
      // Sleek recessed machined collar + diverging retro nozzle bell (matches swarm_specialists.py scale)
      makeNozzleFrustumTris(mx - dx * r * 2.2, my, mz - dz * r * 2.2, dx, dz, r * 1.4, r * 1.05, r * 0.92, segments),
      makeNozzleFrustumTris(mx - dx * r * 1.1, my, mz - dz * r * 1.1, dx, dz, r * 1.1, r * 0.72, r * 1.0, segments),
    ];
    for (const part of parts) {
      const prim = document.createPrimitive();
      prim.setMode(4);
      prim.setMaterial(material);
      prim.setAttribute('POSITION', document.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(part.positions)).setBuffer(buffer));
      prim.setAttribute('NORMAL', document.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(part.normals)).setBuffer(buffer));
      prim.setAttribute('TEXCOORD_0', document.createAccessor().setType(Accessor.Type.VEC2).setArray(new Float32Array(part.uvs)).setBuffer(buffer));
      prim.setIndices(document.createAccessor().setType(Accessor.Type.SCALAR).setArray(new Uint32Array(part.indices)).setBuffer(buffer));
      applyVertexColorScale(document, prim, colorScale);
      ensurePrimitiveTangents(document, prim);
      prims.push(prim);
    }
  }
  return prims;
}

// ---------------------------------------------------------------------------
// Core Cook Pipeline
// ---------------------------------------------------------------------------

export async function cookDocument(document, options = {}) {
  const root = document.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');

  const statsBefore = countStats(document);

  // Measure Retro seats BEFORE mutating geometry if --bake-retro is requested.
  let retroSeats = null;
  const hasExistingRetroSocket = root.listNodes().some((n) => n.getName() === 'SOCKET_Retro_Port');
  if (options.bakeRetro && !hasExistingRetroSocket) {
    if (options.retroSeatsOverride) {
      retroSeats = options.retroSeatsOverride;
    } else {
      retroSeats = measureRetroSeatsFromDocument(document);
    }
  }

  // Step 1: Collect every visible primitive's original material usage & triangle weights.
  const matTris = new Map();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || isNonRenderNode(node)) continue;
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial();
      if (!m) continue;
      matTris.set(m, (matTris.get(m) || 0) + triCountOfPrimitive(prim));
    }
  }

  // Step 2: Bucket materials for collapse.
  const buckets = new Map(); // key -> { kind, surfaceClass, materials: [] }
  for (const mat of root.listMaterials()) {
    if (!matTris.has(mat)) continue;
    if (options.preserveMaterials?.has(mat.getName())) continue;
    const cls = classifyMaterial(document, mat, options);
    if (cls.kind === 'keep') continue;
    if (!buckets.has(cls.key)) {
      buckets.set(cls.key, { kind: cls.kind, surfaceClass: cls.surfaceClass || null, materials: [] });
    }
    buckets.get(cls.key).materials.push(mat);
  }

  // Build mapping: oldMaterial -> { targetMaterial, colorScale, uvOverride }
  const matMap = new Map();
  let createdEmissivePalette = false;

  for (const bucket of buckets.values()) {
    if (bucket.materials.length < 2) continue;

    if (bucket.kind === 'textured-pbr' || bucket.kind === 'textured-machinery-merge') {
      // Pick canonical surviving material (prefer Material_Hull for paint, Material_Mechanical for machinery).
      const preferredName = bucket.surfaceClass === 'paint'
        ? 'Material_Hull'
        : (bucket.surfaceClass === 'machinery' ? 'Material_Mechanical' : null);
      let target = (preferredName && bucket.materials.find((m) => m.getName() === preferredName))
        || bucket.materials.slice().sort((a, b) => (matTris.get(b) || 0) - (matTris.get(a) || 0))[0];

      // Snapshot every source material's original baseColorFactor BEFORE mutating target.
      const origBC = new Map(bucket.materials.map((m) => [m, [...m.getBaseColorFactor()]]));

      // Compute per-channel maximum baseColorFactor across all source materials in the bucket.
      const maxBC = [0, 0, 0, 1];
      for (const m of bucket.materials) {
        const bc = origBC.get(m);
        for (let c = 0; c < 3; c++) if (bc[c] > maxBC[c]) maxBC[c] = bc[c];
      }
      for (let c = 0; c < 3; c++) if (maxBC[c] <= 1e-6) maxBC[c] = 1;

      // Compute luminance × triangle-weighted metallicFactor and roughnessFactor so bright primary
      // surfaces dominate specular response while dark recesses stay clean.
      let wSum = 0, metSum = 0, roughSum = 0;
      for (const m of bucket.materials) {
        const bc = origBC.get(m);
        const luma = Math.max(0.015, 0.2126 * bc[0] + 0.7152 * bc[1] + 0.0722 * bc[2]);
        const w = (matTris.get(m) || 1) * luma;
        wSum += w;
        metSum += m.getMetallicFactor() * w;
        roughSum += m.getRoughnessFactor() * w;
      }
      const avgMet = wSum > 0 ? metSum / wSum : target.getMetallicFactor();
      const avgRough = wSum > 0 ? roughSum / wSum : target.getRoughnessFactor();

      target.setBaseColorFactor(maxBC);
      target.setMetallicFactor(avgMet);
      target.setRoughnessFactor(avgRough);

      for (const m of bucket.materials) {
        const bc = origBC.get(m);
        const scale = [
          maxBC[0] > 0 ? bc[0] / maxBC[0] : 0,
          maxBC[1] > 0 ? bc[1] / maxBC[1] : 0,
          maxBC[2] > 0 ? bc[2] / maxBC[2] : 0,
        ];
        matMap.set(m, { target, colorScale: scale, uvOverride: null });
      }
    } else if (bucket.kind === 'steady-emissive') {
      // Compute effective runtime radiance for every steady emissive material.
      const TARGET_GAIN = resolveLookEmissiveGain('signal', 'glow_cyan'); // 2.2
      const entries = bucket.materials.map((m) => {
        const extras = m.getExtras() || {};
        const role = String(extras.spacefaceMaterialRole || 'signal').toLowerCase();
        const gain = resolveLookEmissiveGain(role, extras.forgeFinish);
        const em = m.getEmissiveFactor();
        const emStr = getEmissiveStrength(m);
        const rad = [em[0] * emStr * gain, em[1] * emStr * gain, em[2] * emStr * gain];
        return { m, rad, bc: m.getBaseColorFactor() };
      });

      let maxRad = 1e-4;
      const maxBC = [0, 0, 0, 1];
      for (const e of entries) {
        for (let c = 0; c < 3; c++) {
          if (e.rad[c] > maxRad) maxRad = e.rad[c];
          if (e.bc[c] > maxBC[c]) maxBC[c] = e.bc[c];
        }
      }
      for (let c = 0; c < 3; c++) if (maxBC[c] <= 1e-6) maxBC[c] = 1;

      const normalizedColors = entries.map((e) => [
        clamp01(e.rad[0] / maxRad),
        clamp01(e.rad[1] / maxRad),
        clamp01(e.rad[2] / maxRad),
      ]);
      const palette = buildPalettePng(normalizedColors, 8);
      const emTex = document.createTexture('forge_signal_palette_emissive')
        .setImage(palette.bytes)
        .setMimeType('image/png');

      // Prefer an existing Material_Emissive_Cyan* as carrier, rename cleanly to Material_Emissive_Cyan.
      const target = bucket.materials.find((m) => /^Material_Emissive_Cyan/i.test(m.getName())) || bucket.materials[0];
      const oldExtras = target.getExtras() || {};
      target.setName('Material_Emissive_Cyan');
      target.setBaseColorFactor(maxBC);
      target.setMetallicFactor(0);
      target.setRoughnessFactor(0.4);
      target.setEmissiveFactor([1, 1, 1]);
      target.setEmissiveTexture(emTex);
      const emExt = document.createExtension(KHRMaterialsEmissiveStrength);
      target.setExtension('KHR_materials_emissive_strength', emExt.createEmissiveStrength().setEmissiveStrength(maxRad / TARGET_GAIN));
      target.setExtras({
        ...oldExtras,
        spacefaceMaterialRole: 'signal',
        spacefaceFinish: 'forge-v1',
        forgeFinish: 'glow_cyan',
        forgeKey: 'glow_cyan',
      });
      createdEmissivePalette = true;

      entries.forEach((e, idx) => {
        const scale = [
          maxBC[0] > 0 ? e.bc[0] / maxBC[0] : 0,
          maxBC[1] > 0 ? e.bc[1] / maxBC[1] : 0,
          maxBC[2] > 0 ? e.bc[2] / maxBC[2] : 0,
        ];
        matMap.set(e.m, { target, colorScale: scale, uvOverride: palette.centers[idx] });
      });
    }
  }

  // Step 3: Clone & normalize every visible mesh primitive, apply COLOR_0 + target material,
  // bake micro-motion sub-pivots when requested, and group by (targetParent, lod, hookGroup, material).
  const sceneRootNode = scene.listChildren().length === 1 ? scene.listChildren()[0] : null;
  const mergeGroups = new Map(); // groupKey -> { parent, lod, hookGroup, material, prims: [], sampleNodeName, preserveTransform }
  const nodesToClearMesh = [];
  const microMotionEmptyPivots = new Set();

  // Pre-scan non-micro-motion HOOK_SECONDARY_* groups per LOD so duplicate micro-motion
  // secondary hooks (e.g. Wasp port winglet Armor when HOOK_SECONDARY_FIN_Mechanical already exists)
  // fold cleanly into static hull without losing secondary damage shedding.
  const allNodes = [...root.listNodes()];
  const primarySecondaryHooksByLod = new Set();
  for (const node of allNodes) {
    const mesh = node.getMesh();
    if (!mesh || isNonRenderNode(node)) continue;
    const parent = node.getParentNode();
    if (parent && isMicroMotionPivot(parent.getName() || '')) continue;
    const lod = parseNodeLod(node.getName() || '');
    const secondary = parseSecondaryHookGroup((node.getName() || '').toUpperCase());
    if (secondary) primarySecondaryHooksByLod.add(`${lod}|${secondary}`);
  }

  for (const node of allNodes) {
    const mesh = node.getMesh();
    if (!mesh || isNonRenderNode(node)) continue;

    const origName = node.getName() || '';
    const parent = node.getParentNode();
    const parentName = parent ? (parent.getName() || '') : '';
    const bakingMicroMotion = options.bakeMicroMotion === true && parent && isMicroMotionPivot(parentName);
    const targetParent = bakingMicroMotion ? (parent.getParentNode() || sceneRootNode) : parent;
    if (bakingMicroMotion) microMotionEmptyPivots.add(parent);

    // Compute transform to bake into primitive positions if moving out of micro-motion pivot or if node has non-identity local transform.
    let bakeMatrix = Array.from(node.getMatrix());
    if (bakingMicroMotion) {
      const pivotMatrix = Array.from(parent.getMatrix());
      bakeMatrix = multiplyMatrices(pivotMatrix, bakeMatrix);
    }

    const lod = parseNodeLod(origName);
    const isLod2Mesh = lod === 'LOD2' || options.isStandaloneLod2 === true;
    nodesToClearMesh.push({ node, bakingMicroMotion });

    for (const srcPrim of mesh.listPrimitives()) {
      const origMat = srcPrim.getMaterial();
      const mapped = origMat ? matMap.get(origMat) : null;
      const targetMat = mapped ? mapped.target : origMat;
      let hookGroup = parseHookGroup(origName, origMat);

      // Distant armor and unnumbered damage panels can fold into static geometry.
      // Numbered cargo hooks own independently removable loads at every tier.
      const foldSecondary = hookGroup.startsWith('HOOK_SECONDARY_') && !/_\d+$/.test(hookGroup);
      if (isLod2Mesh && (hookGroup.startsWith('HOOK_ARMOR_') || foldSecondary)) {
        hookGroup = 'STATIC';
      }
      // When baking micro-motion sub-parts, fold a duplicate secondary hook if a non-micro-motion
      // mesh already owns that exact HOOK_SECONDARY_* at the same LOD.
      if (bakingMicroMotion && hookGroup.startsWith('HOOK_SECONDARY_') && primarySecondaryHooksByLod.has(`${lod}|${hookGroup}`)) {
        hookGroup = 'STATIC';
      }

      // Preserve exact node TRS for HOOK_DRIVE_* so runtime drive-core pulse scales about nozzle origin.
      const keepNodeTransform = !bakingMicroMotion && hookGroup.startsWith('HOOK_DRIVE_');

      const prim = srcPrim.clone();
      compactPrimitive(prim);
      ensurePrimitiveFloatStreams(document, prim);
      if (!keepNodeTransform && !isIdentityMatrix(bakeMatrix)) {
        transformPrimitive(prim, bakeMatrix);
      }
      if (mapped) {
        applyVertexColorScale(document, prim, mapped.colorScale);
        if (mapped.uvOverride) {
          rewritePrimitiveUvConstant(document, prim, mapped.uvOverride[0], mapped.uvOverride[1]);
        }
        prim.setMaterial(targetMat);
      }
      if (targetMat?.getNormalTexture()) {
        ensurePrimitiveTangents(document, prim);
      }

      const parentId = targetParent ? targetParent.getName() : '<scene>';
      const matIndex = targetMat ? root.listMaterials().indexOf(targetMat) : -1;
      const groupKey = `${parentId}|${lod}|${hookGroup}|${matIndex}`;
      if (!mergeGroups.has(groupKey)) {
        mergeGroups.set(groupKey, {
          parent: targetParent,
          lod,
          hookGroup,
          material: targetMat,
          prims: [],
          sampleNodeName: origName,
          origNode: node,
          preserveTransform: keepNodeTransform ? {
            translation: node.getTranslation(),
            rotation: node.getRotation(),
            scale: node.getScale(),
          } : null,
        });
      }
      mergeGroups.get(groupKey).prims.push(prim);
    }
  }

  // Step 4: If --bake-retro is enabled and seats were measured, weld compact Retro port hardware
  // into each LOD's STATIC Material_Mechanical group (or create one under the primary hull parent).
  let weldedRetroLods = [];
  if (retroSeats) {
    const mechMat = root.listMaterials().find((m) => m.getName() === 'Material_Mechanical')
      || root.listMaterials().find((m) => String(m.getExtras()?.spacefaceMaterialRole || '').toLowerCase() === 'mechanical');
    if (mechMat) {
      const mechBC = mechMat.getBaseColorFactor();
      // Match retroMounts.js dark machined body grey (~0.04 linear), clamped inside mechBC.
      const desired = [0.036, 0.042, 0.050];
      const retroColorScale = [
        clamp01(mechBC[0] > 1e-5 ? desired[0] / mechBC[0] : 0.6),
        clamp01(mechBC[1] > 1e-5 ? desired[1] / mechBC[1] : 0.6),
        clamp01(mechBC[2] > 1e-5 ? desired[2] / mechBC[2] : 0.6),
      ];
      // Find every static Material_Mechanical group (one per LOD present in this file).
      for (const group of mergeGroups.values()) {
        if (group.hookGroup !== 'STATIC' || group.material !== mechMat) continue;
        const nozzleLod = options.isStandaloneLod2 ? 'LOD2' : group.lod;
        const retroPrims = buildRetroPortPrimitives(document, retroSeats.seats, mechMat, retroColorScale, nozzleLod);
        const parentWorld = group.parent ? Array.from(group.parent.getWorldMatrix()) : IDENTITY_MATRIX;
        if (!isIdentityMatrix(parentWorld)) {
          const invParent = invertMatrix4(parentWorld);
          for (const rp of retroPrims) transformPrimitive(rp, invParent);
        }
        // Ensure existing prims in the group also have COLOR_0 (in case mechMat wasn't in a multi-material bucket).
        for (const p of group.prims) {
          if (!p.getAttribute('COLOR_0')) applyVertexColorScale(document, p, [1, 1, 1]);
          ensurePrimitiveTangents(document, p);
        }
        group.prims.push(...retroPrims);
        weldedRetroLods.push(group.lod);
      }

      // Add SOCKET_Retro_Port and SOCKET_Retro_Starboard under the root node (or scene).
      const rootWorld = sceneRootNode ? Array.from(sceneRootNode.getWorldMatrix()) : IDENTITY_MATRIX;
      const invRoot = isIdentityMatrix(rootWorld) ? null : invertMatrix4(rootWorld);
      for (const seat of retroSeats.seats) {
        const sock = document.createNode(`SOCKET_Retro_${seat.sideName}`);
        sock.setTranslation(invRoot ? transformPoint(seat.socket, invRoot) : seat.socket);
        sock.setExtras({
          socket: true,
          role: 'retro',
          forward: seat.axis,
          spaceface: { socket: true, role: 'retro', forward: seat.axis },
        });
        if (sceneRootNode) sceneRootNode.addChild(sock);
        else scene.addChild(sock);
      }
    }
  }

  // Step 5: Remove old visible mesh nodes (except keep empty MOTION_* pivots intact!).
  for (const { node } of nodesToClearMesh) {
    node.setMesh(null);
    // Dispose leaf node if it has no children and isn't a MOTION_* pivot or SOCKET_*.
    if (node.listChildren().length === 0 && !node.getName().startsWith('MOTION_') && !node.getName().startsWith('SOCKET_')) {
      node.dispose();
    }
  }

  // Step 6: Build one clean merged node + mesh per group!
  const usedNames = new Set(root.listNodes().map((n) => n.getName()).filter(Boolean));
  const allocUniqueName = (base) => {
    let candidate = base;
    for (let k = 2; usedNames.has(candidate); k++) candidate = `${base}_${k}`;
    usedNames.add(candidate);
    return candidate;
  };

  for (const group of mergeGroups.values()) {
    // Harmonize attributes across all primitives in the group so joinPrimitives never drops data.
    const anyColor = group.prims.some((p) => p.getAttribute('COLOR_0'));
    const anyTangent = group.prims.some((p) => p.getAttribute('TANGENT'));
    const allHaveUv = group.prims.every((p) => p.getAttribute('TEXCOORD_0'));
    for (const p of group.prims) {
      if (anyColor && !p.getAttribute('COLOR_0')) applyVertexColorScale(document, p, [1, 1, 1]);
      if (anyTangent && !p.getAttribute('TANGENT')) {
        if (allHaveUv) ensurePrimitiveTangents(document, p);
      }
      if (!allHaveUv && p.getAttribute('TEXCOORD_0')) {
        // Keep UVs consistent only if all primitives carry them.
        p.setAttribute('TEXCOORD_0', null);
      }
    }
    // If any primitive still lacks TANGENT (e.g. untextured emissive without UV), drop TANGENT on group.
    if (anyTangent && group.prims.some((p) => !p.getAttribute('TANGENT'))) {
      for (const p of group.prims) p.setAttribute('TANGENT', null);
    }

    const joined = group.prims.length > 1 ? joinPrimitives(group.prims) : group.prims[0];
    compactIndicesToOptimalType(document, joined);

    // Derive clean deterministic node name preserving LOD, MOTION_*, HOOK_*, CANOPY semantics.
    let nodeName;
    if (group.prims.length === 1 && !usedNames.has(group.sampleNodeName) && group.hookGroup !== 'STATIC') {
      nodeName = allocUniqueName(group.sampleNodeName);
    } else {
      const lodPrefix = group.lod === 'ALWAYS' ? '' : `${group.lod}_`;
      const parentName = group.parent ? group.parent.getName() : '';
      const motionPrefix = parentName.startsWith('MOTION_') ? `${parentName}_` : '';
      const matSuffix = deriveMaterialRoleSuffix(group.material);
      if (group.hookGroup === 'CANOPY') {
        nodeName = allocUniqueName(`${lodPrefix}${motionPrefix}CANOPY`);
      } else if (group.hookGroup === 'STATIC') {
        nodeName = allocUniqueName(`${lodPrefix}${motionPrefix}${matSuffix}`);
      } else if (group.hookGroup.startsWith('HOOK_DRIVE_') || group.hookGroup.startsWith('HOOK_NAV_')) {
        nodeName = allocUniqueName(`${lodPrefix}${motionPrefix}${group.hookGroup}`);
      } else {
        nodeName = allocUniqueName(`${lodPrefix}${motionPrefix}${group.hookGroup}_${matSuffix}`);
      }
    }

    const mesh = document.createMesh(nodeName).addPrimitive(joined);
    const node = document.createNode(nodeName).setMesh(mesh);
    if (group.preserveTransform && group.prims.length === 1) {
      node.setTranslation(group.preserveTransform.translation);
      node.setRotation(group.preserveTransform.rotation);
      node.setScale(group.preserveTransform.scale);
    }
    if (group.parent) group.parent.addChild(node);
    else scene.addChild(node);
  }

  // Step 7: Dispose unreferenced meshes, materials, and textures explicitly before prune(),
  // because prune({ keepExtras: true }) preserves unused Forge materials that carry extras.
  for (const mesh of [...root.listMeshes()]) {
    const usedByNode = mesh.listParents().some((p) => p.propertyType === PropertyType.NODE);
    if (!usedByNode) mesh.dispose();
  }
  const usedMaterials = new Set();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial();
      if (m) usedMaterials.add(m);
    }
  }
  for (const mat of [...root.listMaterials()]) {
    if (!usedMaterials.has(mat)) mat.dispose();
  }
  for (const tex of [...root.listTextures()]) {
    const usedByMat = tex.listParents().some((p) => p.propertyType === PropertyType.MATERIAL);
    if (!usedByMat) tex.dispose();
  }

  // Prune remaining dead accessors, buffers, and empty properties (preserve extras on surviving objects!).
  await document.transform(prune({
    propertyTypes: [
      PropertyType.MATERIAL,
      PropertyType.MESH,
      PropertyType.PRIMITIVE,
      PropertyType.ACCESSOR,
      PropertyType.BUFFER,
      PropertyType.TEXTURE,
    ],
    keepAttributes: true,
    keepIndices: true,
    keepExtras: true,
    keepSolidTextures: true,
  }));

  // Step 8: Update asset.extras.spacefaceAsset.factorOnlyMaterials to match surviving factor-only materials.
  const survivingFactorOnly = root.listMaterials()
    .filter((m) => !m.getBaseColorTexture() && !m.getNormalTexture() && !m.getMetallicRoughnessTexture() && !m.getOcclusionTexture())
    .map((m) => m.getName())
    .filter(Boolean)
    .sort();
  const asset = root.getAsset();
  if (asset.extras?.spacefaceAsset && Array.isArray(asset.extras.spacefaceAsset.factorOnlyMaterials)) {
    asset.extras.spacefaceAsset.factorOnlyMaterials = survivingFactorOnly;
  }
  for (const sc of root.listScenes()) {
    const ex = sc.getExtras();
    if (ex?.spacefaceAsset && Array.isArray(ex.spacefaceAsset.factorOnlyMaterials)) {
      sc.setExtras({ ...ex, spacefaceAsset: { ...ex.spacefaceAsset, factorOnlyMaterials: survivingFactorOnly } });
    }
  }

  const statsAfter = countStats(document);
  return {
    before: statsBefore,
    after: statsAfter,
    createdEmissivePalette,
    weldedRetroLods,
    retroSeats,
    microMotionBaked: [...microMotionEmptyPivots].map((p) => p.getName()),
  };
}

function deriveMaterialRoleSuffix(mat) {
  const name = mat ? (mat.getName() || '') : '';
  if (name === 'Material_Hull') return 'Hull';
  if (name === 'Material_Mechanical') return 'Mechanical';
  if (name === 'Material_BrushedMetal') return 'BrushedMetal';
  if (name === 'Material_Canopy') return 'CANOPY';
  if (name === 'Material_Thruster') return 'Thruster';
  if (name.startsWith('Material_Emissive_')) return `Lights_${name.slice('Material_Emissive_'.length)}`;
  return name.replace(/^Material_/, '') || 'Surface';
}

function countStats(document) {
  const root = document.getRoot();
  let prims = 0, tris = 0, lod0Prims = 0, lod0Tris = 0;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || isNonRenderNode(node)) continue;
    const lod = parseNodeLod(node.getName());
    for (const p of mesh.listPrimitives()) {
      prims++;
      const t = triCountOfPrimitive(p);
      tris += t;
      if (lod === 'LOD0' || lod === 'ALWAYS') { lod0Prims++; lod0Tris += t; }
    }
  }
  return {
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    primitives: prims,
    triangles: tris,
    lod0Primitives: lod0Prims || prims,
    lod0Triangles: lod0Prims ? lod0Tris : tris,
    materialNames: root.listMaterials().map((m) => m.getName()),
  };
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

async function createIo() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });
}

async function main() {
  const argv = process.argv.slice(2);
  const argVal = (name) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : null;
  };
  const hasFlag = (name) => argv.includes(`--${name}`);

  const filesArg = argVal('files') || argVal('in');
  if (!filesArg) {
    console.error('Usage: node scripts/cook-collapse-materials.mjs --files=a.glb,b.glb [--in-place | --out=dir] [--bake-retro] [--retro-source=lod0.glb] [--bake-micro-motion] [--merge-brushed-metal] [--preserve-materials=name,name] [--no-steady-emissive] [--dry-run]');
    process.exit(1);
  }
  const files = filesArg.split(',').map((s) => s.trim()).filter(Boolean);
  const inPlace = hasFlag('in-place');
  const outArg = argVal('out');
  const dryRun = hasFlag('dry-run');
  const bakeRetro = hasFlag('bake-retro');
  const retroSource = argVal('retro-source');
  const bakeMicroMotion = hasFlag('bake-micro-motion');
  const mergeBrushedMetal = hasFlag('merge-brushed-metal');
  const preserveMaterials = new Set((argVal('preserve-materials') || '').split(',').map(name => name.trim()).filter(Boolean));
  const collapseSteadyEmissive = !hasFlag('no-steady-emissive');

  const io = await createIo();
  let retroSeatsOverride = null;
  if (bakeRetro && retroSource) {
    const srcDoc = await io.read(path.resolve(ROOT, retroSource));
    srcDoc.setLogger(new Logger(Logger.Verbosity.SILENT));
    retroSeatsOverride = measureRetroSeatsFromDocument(srcDoc);
  }

  for (const rel of files) {
    const absIn = path.resolve(ROOT, rel);
    const doc = await io.read(absIn);
    doc.setLogger(new Logger(Logger.Verbosity.SILENT));
    const report = await cookDocument(doc, {
      bakeRetro,
      retroSeatsOverride,
      bakeMicroMotion,
      mergeBrushedMetal,
      preserveMaterials,
      collapseSteadyEmissive,
      isStandaloneLod2: /_lod2\.glb$/i.test(rel),
    });
    const dMats = `${report.before.materials}->${report.after.materials}`;
    const dPrims = `${report.before.lod0Primitives}->${report.after.lod0Primitives} (all ${report.before.primitives}->${report.after.primitives})`;
    const pct = report.before.lod0Primitives > 0
      ? -((1 - report.after.lod0Primitives / report.before.lod0Primitives) * 100)
      : 0;
    console.log(
      `[cook] ${rel}: mats ${dMats} | lod0 prims ${dPrims} (${pct.toFixed(1)}%) | tris ${report.before.lod0Triangles}->${report.after.lod0Triangles}`
      + `${report.weldedRetroLods.length ? ` | retro=${report.weldedRetroLods.join(',')}` : ''}`
      + `${report.createdEmissivePalette ? ' | emPalette=1' : ''}`
      + `${report.microMotionBaked.length ? ` | microMotion=${report.microMotionBaked.length}` : ''}`,
    );

    if (!dryRun) {
      let absOut = absIn;
      if (!inPlace) {
        if (!outArg) throw new Error('Specify --in-place or --out=<path>');
        absOut = files.length === 1 && outArg.endsWith('.glb')
          ? path.resolve(ROOT, outArg)
          : path.resolve(ROOT, outArg, path.basename(rel));
      }
      mkdirSync(path.dirname(absOut), { recursive: true });
      const bytes = await io.writeBinary(doc);
      writeFileSync(absOut, bytes);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err?.stack || err);
    process.exitCode = 1;
  });
}
