// src/render/foldAberrantVisual.js — The Unclosed, from above.
// Two nested squares swallowing each other (an XW tesseract, not a shimmer).
// Phase and telegraph are written by the sim. This file never reads a wall clock,
// never allocates per frame, and never mutates a shared geometry.

import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import {
  projectTesseractInto,
  TESSERACT_EDGES,
  TESSERACT_FAULT_EDGE,
  FOLD,
} from '../data/foldAberrant.js';

const VIS = 30;
const SCAR_VIS = 12;
const SCAR_THICK_SCALE = 0.52;
const SCAR_CORE_SCALE = 0.56;
const RECOVER_CORE_SCALE = 1.22;
const FAULT_GAP = 0.068;
const FAULT_JAW_FRAC = 0.056;
const CHORD_TICK_MIN_LEN = 12;
// Render the broken seam along the upper rail (bit 1 set -> y = +1) of the
// authored fault face so it stays clear of the void slab across all phases.
const UPPER_FAULT_A = TESSERACT_FAULT_EDGE[0] | 2;
const UPPER_FAULT_B = TESSERACT_FAULT_EDGE[1] | 2;

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const DIR = new THREE.Vector3();
const SIDE = new THREE.Vector3();
const NORM = new THREE.Vector3();
const BASIS = new THREE.Matrix4();
const QUAT = new THREE.Quaternion();
const POS = new THREE.Vector3();
const SCL = new THREE.Vector3();
const MAT = new THREE.Matrix4();
const EUL = new THREE.Euler();

const OBSIDIAN = 0x1e2224;
const OBSIDIAN_DARK = 0x15191b;
const OUTER_TEAL = 0x34878f;
const OUTER_TEAL_REC = 0x1e3a40;
const OUTER_TEAL_SCAR = 0x3c98a0;
const OUTER_COLLAR = 0x26656c;
const OUTER_COLLAR_REC = 0x192f35;
const OUTER_COLLAR_SCAR = 0x2c747c;
const OUTER_SEAM = 0x52bcbc;
const OUTER_SEAM_REC = 0x2a4e54;
const OUTER_SEAM_SCAR = 0x64d2d2;
const OUTER_EMISSIVE = 0x58c8cc;
const STRUT_TEAL = 0x2a696f;
const STRUT_TEAL_REC = 0x1b3338;
const STRUT_TEAL_SCAR = 0x327a82;
const STRUT_SEAM = 0x45a3a5;
const STRUT_SEAM_REC = 0x24464b;
const STRUT_SEAM_SCAR = 0x52bcbc;
const NACRE = 0xdad5ca;
const NACRE_REC = 0x626664;
const INNER_SEAM = 0x9eb8b1;
const INNER_SEAM_REC = 0x40504e;
const TEAL = 0x7ee0d0;
const TEAL_DIM = 0x8fd4ca;
const AMBER = 0xe08a3c;
const VOID_RIM = 0x1c282e;
const VOID_BEZEL = 0x32525a;
const VOID_WALL = 0x0c1317;
const VOID_BLACK = 0x050708;

// ---------------------------------------------------------------------------
// Shared cached sectional geometry kit (all marked spacefaceSharedAsset = true;
// per-view mutated materials are NEVER marked shared).
// ---------------------------------------------------------------------------

function prepPart(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const pos = g.getAttribute('position');
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos ? pos.count : 0) * 2), 2));
  }
  const attrs = Object.keys(g.attributes);
  for (let i = 0; i < attrs.length; i += 1) {
    const k = attrs[i];
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  return g;
}

function mergeKitParts(parts) {
  const prepped = parts.map(prepPart);
  const merged = mergeCompatibleGeometries(prepped);
  for (let i = 0; i < prepped.length; i += 1) prepped[i].dispose();
  if (!merged) {
    throw new Error('foldAberrantVisual: failed to merge shared geometry parts');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  merged.userData.spacefaceSharedAsset = true;
  return merged;
}

function boxPart(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function cylPart(rTop, rBot, h, segs, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function chamferRectShape(hw, hh, ch) {
  const c = Math.min(ch, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh);
  s.lineTo(hw - c, -hh);
  s.lineTo(hw, -hh + c);
  s.lineTo(hw, hh - c);
  s.lineTo(hw - c, hh);
  s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c);
  s.lineTo(-hw, -hh + c);
  s.closePath();
  return s;
}

function chamferFrameShape(outerH, innerH, outerCh, innerCh) {
  const s = chamferRectShape(outerH, outerH, outerCh);
  const c = Math.min(innerCh, innerH * 0.45);
  const h = new THREE.Path();
  h.moveTo(-innerH + c, -innerH);
  h.lineTo(-innerH, -innerH + c);
  h.lineTo(-innerH, innerH - c);
  h.lineTo(-innerH + c, innerH);
  h.lineTo(innerH - c, innerH);
  h.lineTo(innerH, innerH - c);
  h.lineTo(innerH, -innerH + c);
  h.lineTo(innerH - c, -innerH);
  h.closePath();
  s.holes.push(h);
  return s;
}

function iChannelShape(halfW, halfH, flangeT, webHalfW) {
  const fInner = halfH - flangeT;
  const filletY = fInner - 0.04;
  const s = new THREE.Shape();
  s.moveTo(-halfW, -halfH);
  s.lineTo(halfW, -halfH);
  s.lineTo(halfW, -fInner);
  s.lineTo(webHalfW, -filletY);
  s.lineTo(webHalfW, filletY);
  s.lineTo(halfW, fInner);
  s.lineTo(halfW, halfH);
  s.lineTo(-halfW, halfH);
  s.lineTo(-halfW, fInner);
  s.lineTo(-webHalfW, filletY);
  s.lineTo(-webHalfW, -filletY);
  s.lineTo(-halfW, -fInner);
  s.closePath();
  return s;
}

function groovedChamferShape(hw, hh, ch, grooveDepth, grooveHalfH) {
  const c = Math.min(ch, hw * 0.45, hh * 0.45);
  const gw = hw - grooveDepth;
  const gOuter = grooveHalfH + 0.02;
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh);
  s.lineTo(hw - c, -hh);
  s.lineTo(hw, -hh + c);
  s.lineTo(hw, -gOuter);
  s.lineTo(gw, -grooveHalfH);
  s.lineTo(gw, grooveHalfH);
  s.lineTo(hw, gOuter);
  s.lineTo(hw, hh - c);
  s.lineTo(hw - c, hh);
  s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c);
  s.lineTo(-hw, gOuter);
  s.lineTo(-gw, grooveHalfH);
  s.lineTo(-gw, -grooveHalfH);
  s.lineTo(-hw, -gOuter);
  s.lineTo(-hw, -hh + c);
  s.closePath();
  return s;
}

function crossFlangeShape(outerR, webR, flangeT) {
  const s = new THREE.Shape();
  s.moveTo(-flangeT, -outerR);
  s.lineTo(flangeT, -outerR);
  s.lineTo(flangeT, -webR);
  s.lineTo(webR, -webR);
  s.lineTo(webR, -flangeT);
  s.lineTo(outerR, -flangeT);
  s.lineTo(outerR, flangeT);
  s.lineTo(webR, flangeT);
  s.lineTo(webR, webR);
  s.lineTo(flangeT, webR);
  s.lineTo(flangeT, outerR);
  s.lineTo(-flangeT, outerR);
  s.lineTo(-flangeT, webR);
  s.lineTo(-webR, webR);
  s.lineTo(-webR, flangeT);
  s.lineTo(-outerR, flangeT);
  s.lineTo(-outerR, -flangeT);
  s.lineTo(-webR, -flangeT);
  s.lineTo(-webR, -webR);
  s.lineTo(-flangeT, -webR);
  s.closePath();
  return s;
}

// Extrude a 2D rail cross-section along beam local +Y in [-0.5, +0.5].
// rotateX(-PI/2) keeps shape X -> local X (width) and maps shape Y -> local -Z (height).
function extrudeRail(shape) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -0.5);
  g.rotateX(-Math.PI / 2);
  return g;
}

// Extrude a horizontal slab centered at Y = 0 with optional bevel.
function extrudeFlat(shape, depth, bevel = null, yOffset = 0) {
  const opts = bevel
    ? { depth, bevelEnabled: true, bevelThickness: bevel.t, bevelSize: bevel.s, bevelSegments: bevel.segs || 2, curveSegments: 1 }
    : { depth, bevelEnabled: false, curveSegments: 1 };
  const g = new THREE.ExtrudeGeometry(shape, opts);
  g.translate(0, 0, -depth * 0.5);
  g.rotateX(-Math.PI / 2);
  if (yOffset) g.translate(0, yOffset, 0);
  return g;
}

// Flat-faceted closed beveled annulus ring in XZ plane around +Y.
// CCW winding in (radius, y) produces outward normals on all 8 faces.
function flatBeveledRing(radius, halfW, halfH, chamfer, segs) {
  const c = Math.min(chamfer, halfW * 0.45, halfH * 0.45);
  const rIn = radius - halfW;
  const rOut = radius + halfW;
  const pts = [
    new THREE.Vector2(rIn + c, -halfH),
    new THREE.Vector2(rOut - c, -halfH),
    new THREE.Vector2(rOut, -halfH + c),
    new THREE.Vector2(rOut, halfH - c),
    new THREE.Vector2(rOut - c, halfH),
    new THREE.Vector2(rIn + c, halfH),
    new THREE.Vector2(rIn, halfH - c),
    new THREE.Vector2(rIn, -halfH + c),
    new THREE.Vector2(rIn + c, -halfH),
  ];
  const raw = new THREE.LatheGeometry(pts, segs);
  const flat = raw.toNonIndexed();
  raw.dispose();
  flat.computeVertexNormals();
  return flat;
}

function buildHollowRectFrame(w, h, thickness, depth, x, y, z, axis) {
  // axis === 'x': opening faces +X/-X (normal along X), width along Z, height along Y.
  // axis === 'z': opening faces +Z/-Z (normal along Z), width along X, height along Y.
  const innerW = w - thickness * 2;
  if (axis === 'x') {
    return [
      boxPart(depth, thickness, w, x, y + (h - thickness) * 0.5, z),
      boxPart(depth, thickness, w, x, y - (h - thickness) * 0.5, z),
      boxPart(depth, h - thickness * 2, thickness, x, y, z - (innerW + thickness) * 0.5),
      boxPart(depth, h - thickness * 2, thickness, x, y, z + (innerW + thickness) * 0.5),
    ];
  }
  return [
    boxPart(w, thickness, depth, x, y + (h - thickness) * 0.5, z),
    boxPart(w, thickness, depth, x, y - (h - thickness) * 0.5, z),
    boxPart(thickness, h - thickness * 2, depth, x - (innerW + thickness) * 0.5, y, z),
    boxPart(thickness, h - thickness * 2, depth, x + (innerW + thickness) * 0.5, y, z),
  ];
}

function buildDialTicks(radius, halfW, height, tickCount, majorStep, innerMajorLen, innerMinorLen, outerTabCount, outerTabLen) {
  const parts = [flatBeveledRing(radius, 0.32, 0.055, 0.015, tickCount >= 48 ? 112 : 96)];
  parts[0].translate(0, height * 0.5 + 0.04, 0);
  const rInnerEdge = radius - halfW;
  const rOuterEdge = radius + halfW;
  for (let i = 0; i < tickCount; i += 1) {
    const a = (i / tickCount) * Math.PI * 2;
    const isMajor = (i % majorStep) === 0;
    const len = isMajor ? innerMajorLen : innerMinorLen;
    const w = isMajor ? 0.85 : 0.44;
    const rMid = rInnerEdge - len * 0.5 + 0.05;
    parts.push(boxPart(len, 0.12, w, Math.cos(a) * rMid, height * 0.5 + 0.02, Math.sin(a) * rMid, 0, -a, 0));
  }
  for (let i = 0; i < outerTabCount; i += 1) {
    const a = (i / outerTabCount) * Math.PI * 2;
    const rMid = rOuterEdge + outerTabLen * 0.5 - 0.06;
    parts.push(boxPart(outerTabLen, 0.16, 1.05, Math.cos(a) * rMid, height * 0.5 - 0.01, Math.sin(a) * rMid, 0, -a, 0));
  }
  return mergeKitParts(parts);
}

let cachedKit = null;

function getGeoKit() {
  if (cachedKit) return cachedKit;

  // --- Outer square I-channel girder rail (~1.7 wide × 1.2 tall) ---
  const outerRailBody = mergeKitParts([
    extrudeRail(iChannelShape(0.85, 0.60, 0.22, 0.44)),
  ]);
  const outerRailSeam = mergeKitParts([
    boxPart(0.24, 1.0, 0.08, 0, 0, 0.60),
    boxPart(0.22, 1.0, 0.08, 0, 0, -0.60),
    boxPart(0.08, 1.0, 0.14, 0.46, 0, 0),
    boxPart(0.08, 1.0, 0.14, -0.46, 0, 0),
  ]);
  const outerRailCollar = mergeKitParts([
    extrudeRail(chamferRectShape(0.96, 0.70, 0.18)).scale(1, 0.64, 1),
    boxPart(2.08, 0.16, 1.50, 0, 0.31, 0),
    boxPart(2.08, 0.16, 1.50, 0, -0.31, 0),
    boxPart(0.22, 0.20, 0.16, -0.58, 0, 0.73),
    boxPart(0.22, 0.20, 0.16, 0.58, 0, 0.73),
  ]);

  // --- Inner square chamfered nacre frame rail (~1.2 wide × 0.95 tall) ---
  const innerRailBody = mergeKitParts([
    extrudeRail(groovedChamferShape(0.60, 0.475, 0.16, 0.10, 0.09)),
  ]);
  const innerRailSeam = mergeKitParts([
    boxPart(0.24, 1.0, 0.07, 0, 0, 0.475),
    boxPart(0.07, 1.0, 0.13, 0.525, 0, 0),
    boxPart(0.07, 1.0, 0.13, -0.525, 0, 0),
  ]);

  // --- Recessed diagonal w-strut (~0.48 wide × 0.42 tall) + midpoint collar ---
  const strutBody = mergeKitParts([
    extrudeRail(chamferRectShape(0.24, 0.21, 0.08)),
  ]);
  const strutSeam = mergeKitParts([
    boxPart(0.10, 1.0, 0.06, 0, 0, 0.21),
    boxPart(0.06, 1.0, 0.10, 0.24, 0, 0),
    boxPart(0.06, 1.0, 0.10, -0.24, 0, 0),
  ]);
  const strutCollar = mergeKitParts([
    extrudeRail(chamferRectShape(0.47, 0.40, 0.12)).scale(1, 1.12, 1),
    extrudeRail(chamferRectShape(0.56, 0.47, 0.14)).scale(1, 0.22, 1).translate(0, 0.65, 0),
    extrudeRail(chamferRectShape(0.56, 0.47, 0.14)).scale(1, 0.22, 1).translate(0, -0.65, 0),
    boxPart(1.06, 0.16, 0.88, 0, 0, 0),
  ]);

  // --- Flanged vertical Y-posts ---
  const outerPostBody = mergeKitParts([
    extrudeRail(crossFlangeShape(0.68, 0.42, 0.19)),
  ]);
  const outerPostSeam = mergeKitParts([
    boxPart(0.10, 1.0, 0.06, 0, 0, 0.68),
    boxPart(0.10, 1.0, 0.06, 0, 0, -0.68),
    boxPart(0.06, 1.0, 0.10, 0.68, 0, 0),
    boxPart(0.06, 1.0, 0.10, -0.68, 0, 0),
  ]);
  const innerPostBody = mergeKitParts([
    extrudeRail(crossFlangeShape(0.48, 0.30, 0.14)),
  ]);
  const innerPostSeam = mergeKitParts([
    boxPart(0.08, 1.0, 0.05, 0, 0, 0.48),
    boxPart(0.08, 1.0, 0.05, 0, 0, -0.48),
    boxPart(0.05, 1.0, 0.08, 0.48, 0, 0),
    boxPart(0.05, 1.0, 0.08, -0.48, 0, 0),
  ]);

  // --- Fault edge (rendered along upper rail of the authored fault face) ---
  // Kept flush within rail/socket width so jaws never overhang past outer rails.
  const faultBody = mergeKitParts([
    extrudeRail(iChannelShape(0.66, 0.54, 0.19, 0.38)),
  ]);
  const faultSeam = mergeKitParts([
    boxPart(1.18, 1.0, 0.16, 0, 0, 0.58),
    boxPart(1.06, 1.0, 0.12, 0, 0, -0.58),
    boxPart(0.14, 1.0, 0.18, 0.42, 0, 0),
    boxPart(0.14, 1.0, 0.18, -0.42, 0, 0),
  ]);

  // Broken opposing jaw/clamp end-cap anchored at Y = 0 reaching +Y = 1.0 inside the break gap.
  const jawBase = new THREE.ExtrudeGeometry(chamferRectShape(0.84, 0.72, 0.18), {
    depth: 0.30,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
    curveSegments: 1,
  });
  jawBase.translate(0, 0, -0.15);
  jawBase.rotateX(-Math.PI / 2);
  jawBase.translate(0, 0.17, 0);
  const faultJawBody = mergeKitParts([
    jawBase,
    boxPart(0.32, 0.72, 1.24, -0.68, 0.64, 0),
    boxPart(0.32, 0.72, 1.24, 0.68, 0.64, 0),
    boxPart(1.56, 0.62, 0.20, 0, 0.45, 0.66),
    boxPart(1.56, 0.62, 0.20, 0, 0.45, -0.66),
    cylPart(0.11, 0.12, 0.16, 6, -0.56, 0.38, 0.80, Math.PI / 2, 0, 0),
    cylPart(0.11, 0.12, 0.16, 6, 0.56, 0.38, 0.80, Math.PI / 2, 0, 0),
    cylPart(0.11, 0.12, 0.16, 6, -0.56, 0.38, -0.80, Math.PI / 2, 0, 0),
    cylPart(0.11, 0.12, 0.16, 6, 0.56, 0.38, -0.80, Math.PI / 2, 0, 0),
    // Recessed dark bronze coupler pin & throat sleeve bridging FAULT_GAP/FAULT_JAW_FRAC (~1.214)
    // straight into the fault rail web so the bright amber seam stays broken without an open air-slit.
    boxPart(0.54, 0.93, 0.42, 0, 1.015, 0),
    boxPart(0.68, 0.10, 0.52, 0, 1.08, 0),
  ]);
  const faultJawAmber = mergeKitParts([
    // Inner sheared jaw teeth facing the open break gap
    boxPart(0.22, 0.42, 0.76, -0.38, 0.82, 0),
    boxPart(0.22, 0.42, 0.76, 0.38, 0.82, 0),
    // Side amber clamp tabs hugging the ±0.59 blade cleanly
    boxPart(0.20, 0.56, 0.22, -0.72, 0.56, 0.42),
    boxPart(0.20, 0.56, 0.22, 0.72, 0.56, 0.42),
    // Proud outer clamp tie-bar clearing the +0.76 housing face
    boxPart(1.36, 0.14, 0.12, 0, 0.82, 0.78),
  ]);

  // --- Chamfered junction socket (all 16 vertices) ---
  const socket = mergeKitParts([
    extrudeFlat(chamferRectShape(1.16, 1.16, 0.38), 1.36),
    extrudeFlat(chamferRectShape(1.36, 1.36, 0.44), 0.24, null, 0.64),
    extrudeFlat(chamferRectShape(1.36, 1.36, 0.44), 0.24, null, -0.64),
    boxPart(0.46, 0.82, 0.46, 0.94, 0, 0.94, 0, Math.PI / 4, 0),
    boxPart(0.46, 0.82, 0.46, -0.94, 0, 0.94, 0, Math.PI / 4, 0),
    boxPart(0.46, 0.82, 0.46, 0.94, 0, -0.94, 0, Math.PI / 4, 0),
    boxPart(0.46, 0.82, 0.46, -0.94, 0, -0.94, 0, Math.PI / 4, 0),
  ]);

  // --- Riveted clockwork latch-housing cassette (upper 4 outer corners) ---
  const cassetteBodyParts = [
    extrudeFlat(chamferRectShape(1.79, 1.79, 0.54), 1.08, { t: 0.06, s: 0.06, segs: 2 }),
    extrudeFlat(chamferRectShape(1.36, 1.36, 0.40), 0.30, { t: 0.04, s: 0.04, segs: 1 }, 0.72),
    // Twin housing clamp bars flanking the recessed top seam groove
    boxPart(0.42, 0.16, 2.38, -0.44, 0.99, 0),
    boxPart(0.42, 0.16, 2.38, 0.44, 0.99, 0),
    // Inward-facing latch housing snout (+Z)
    boxPart(1.44, 0.88, 0.64, 0, 0, 1.88),
    // 4 corner rivet studs
    cylPart(0.16, 0.18, 0.18, 6, -1.36, 0.66, -1.36),
    cylPart(0.16, 0.18, 0.18, 6, 1.36, 0.66, -1.36),
    cylPart(0.16, 0.18, 0.18, 6, -1.36, 0.66, 1.36),
    cylPart(0.16, 0.18, 0.18, 6, 1.36, 0.66, 1.36),
  ];
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    cassetteBodyParts.push(
      boxPart(0.24, 0.16, 0.18, Math.cos(a) * 1.12, 0.97, Math.sin(a) * 1.12, 0, -a, 0),
    );
  }
  const cassetteBody = mergeKitParts(cassetteBodyParts);

  const cassetteSeamParts = [
    boxPart(0.26, 0.10, 1.76, 0, 0.97, 0),
    boxPart(0.10, 0.22, 1.76, 1.85, 0.04, 0),
    boxPart(0.10, 0.22, 1.76, -1.85, 0.04, 0),
    boxPart(0.88, 0.20, 0.10, 0, 0, 2.20),
  ];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    cassetteSeamParts.push(
      boxPart(0.20, 0.08, 0.09, Math.cos(a) * 0.72, 0.96, Math.sin(a) * 0.72, 0, -a, 0),
    );
  }
  const cassetteSeam = mergeKitParts(cassetteSeamParts);

  // --- Stepped inner void baffle with solid downward coaming skirt, cold-rim bezel & abyss walls ---
  // Every outer/inner/vertical step keeps >= 0.025 clearance to eliminate z-fighting at all angles.
  const voidRim = mergeKitParts([
    extrudeFlat(chamferFrameShape(0.952, 0.748, 0.056, 0.046), 0.32, { t: 0.03, s: 0.016, segs: 1 }, -0.24),
    extrudeFlat(chamferFrameShape(0.928, 0.716, 0.052, 0.042), 0.56, { t: 0.03, s: 0.014, segs: 1 }, -0.66),
    extrudeFlat(chamferFrameShape(0.750, 0.564, 0.040, 0.032), 0.20, { t: 0.03, s: 0.014, segs: 1 }, -0.51),
  ]);
  const voidBezel = mergeKitParts([
    extrudeFlat(chamferFrameShape(0.992, 0.930, 0.060, 0.052), 0.12, { t: 0.025, s: 0.008, segs: 1 }, -0.09),
    extrudeFlat(chamferFrameShape(0.966, 0.908, 0.058, 0.050), 0.09, { t: 0.025, s: 0.008, segs: 1 }, -0.93),
    extrudeFlat(chamferFrameShape(0.764, 0.688, 0.048, 0.040), 0.14, { t: 0.025, s: 0.008, segs: 1 }, -0.105),
    extrudeFlat(chamferFrameShape(0.578, 0.506, 0.036, 0.032), 0.16, { t: 0.035, s: 0.012, segs: 1 }, -0.38),
    boxPart(0.038, 0.055, 0.060, -0.542, -0.255, 0),
    boxPart(0.038, 0.055, 0.060, 0.542, -0.255, 0),
    boxPart(0.060, 0.055, 0.038, 0, -0.255, -0.542),
    boxPart(0.060, 0.055, 0.038, 0, -0.255, 0.542),
  ]);
  const voidWall = mergeKitParts([
    extrudeFlat(chamferFrameShape(0.525, 0.445, 0.032, 0.026), 0.30, null, -0.60),
    extrudeFlat(chamferFrameShape(0.475, 0.395, 0.028, 0.022), 0.34, null, -0.84),
  ]);
  const voidCore = mergeKitParts([
    boxPart(0.90, 0.12, 0.90, 0, -0.98, 0),
  ]);

  // --- Wide flanged corner clamping brackets anchoring void baffle flush into inner posts ---
  const voidArmBody = mergeKitParts([
    extrudeRail(chamferRectShape(0.86, 0.44, 0.13)),
  ]);
  const voidArmSeam = mergeKitParts([
    boxPart(0.28, 1.0, 0.08, 0, 0, 0.44),
    boxPart(0.08, 1.0, 0.16, 0.86, 0, 0),
    boxPart(0.08, 1.0, 0.16, -0.86, 0, 0),
  ]);
  const voidArmCollar = mergeKitParts([
    extrudeRail(chamferRectShape(1.02, 0.52, 0.15)).scale(1, 0.84, 1),
    boxPart(2.28, 0.18, 1.16, 0, 0.44, 0),
    boxPart(2.28, 0.18, 1.16, 0, -0.44, 0),
    boxPart(0.24, 0.22, 0.18, -0.72, 0, 0.55),
    boxPart(0.24, 0.22, 0.18, 0.72, 0, 0.55),
  ]);

  // --- Slim pedestal spire seating the raised core into the void center well ---
  const corePedestal = mergeKitParts([
    cylPart(0.24, 0.34, 1.0, 8),
    cylPart(0.56, 0.66, 0.035, 8, 0, -0.48, 0),
    cylPart(0.40, 0.36, 0.03, 8, 0, 0.485, 0),
  ]);

  // --- Restrained luminous core jewel + multi-part slotted clockwork gimbal collar ---
  const coreJewel = mergeKitParts([
    cylPart(0.95, 0.95, 0.46, 8),
    cylPart(1.05, 1.05, 0.18, 8),
    cylPart(0.34, 0.95, 0.72, 8, 0, 0.58, 0),
    cylPart(0.95, 0.34, 0.72, 8, 0, -0.58, 0),
  ]);
  const gimbalOuterParts = [
    flatBeveledRing(2.15, 0.24, 0.24, 0.06, 48),
    cylPart(0.11, 0.11, 0.48, 8, 1.84, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.11, 0.11, 0.48, 8, -1.84, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.09, 0.10, 0.14, 6, 1.52, 0.24, 1.52),
    cylPart(0.09, 0.10, 0.14, 6, -1.52, 0.24, 1.52),
    cylPart(0.09, 0.10, 0.14, 6, 1.52, 0.24, -1.52),
    cylPart(0.09, 0.10, 0.14, 6, -1.52, 0.24, -1.52),
  ];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    gimbalOuterParts.push(
      boxPart(0.28, 0.28, 0.26, Math.cos(a) * 2.40, 0, Math.sin(a) * 2.40, 0, -a, 0),
    );
  }
  const gimbalOuter = mergeKitParts(gimbalOuterParts);

  const gimbalMeridian = flatBeveledRing(1.48, 0.12, 0.14, 0.04, 40);
  gimbalMeridian.rotateZ(Math.PI / 2);
  const gimbalInnerParts = [
    flatBeveledRing(1.48, 0.18, 0.24, 0.05, 40),
    gimbalMeridian,
  ];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const tx = -Math.sin(a);
    const tz = Math.cos(a);
    const cx = Math.cos(a) * 1.24;
    const cz = Math.sin(a) * 1.24;
    // Paired slotted iris fins framing a narrow window around the jewel
    gimbalInnerParts.push(
      boxPart(0.32, 0.36, 0.13, cx + tx * 0.18, 0, cz + tz * 0.18, 0, -a, 0),
      boxPart(0.32, 0.36, 0.13, cx - tx * 0.18, 0, cz - tz * 0.18, 0, -a, 0),
    );
  }
  const gimbalInner = mergeKitParts(gimbalInnerParts);
  const corePin = mergeKitParts([
    boxPart(0.24, 0.26, 0.38, 0, 0.24, -2.28),
  ]);

  // --- Sleek notched caliper heading arrow starting outside core bezel (r ≈ 3.6..12.6) ---
  // Sized so PI/4 and cardinal headings stay cleanly clear of the white inner rail.
  const armDx = 9.9 - 3.7;
  const armDz = 0.72 - 0.36;
  const armLen = Math.hypot(armDx, armDz);
  const armAngle = Math.atan2(armDz, armDx);
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(9.55, -1.04);
  arrowShape.lineTo(12.6, 0);
  arrowShape.lineTo(9.55, 1.04);
  arrowShape.lineTo(10.05, 0.36);
  arrowShape.lineTo(10.05, -0.36);
  arrowShape.closePath();
  const headingBody = mergeKitParts([
    boxPart(0.42, 0.26, 1.62, 3.65, 0, 0),
    boxPart(armLen, 0.24, 0.22, 6.8, 0, -0.54, 0, -armAngle, 0),
    boxPart(armLen, 0.24, 0.22, 6.8, 0, 0.54, 0, armAngle, 0),
    boxPart(0.20, 0.28, 1.54, 5.4, 0, 0),
    boxPart(0.20, 0.28, 1.34, 7.1, 0, 0),
    boxPart(0.20, 0.28, 1.14, 8.8, 0, 0),
    extrudeFlat(arrowShape, 0.24, { t: 0.04, s: 0.04, segs: 1 }),
  ]);
  const tipShape = new THREE.Shape();
  tipShape.moveTo(10.30, -0.52);
  tipShape.lineTo(12.15, 0);
  tipShape.lineTo(10.30, 0.52);
  tipShape.lineTo(10.55, 0);
  tipShape.closePath();
  const headingTip = mergeKitParts([
    extrudeFlat(tipShape, 0.10, null, 0.16),
    boxPart(0.40, 0.10, 0.18, 5.4, 0.16, 0),
    boxPart(0.40, 0.10, 0.16, 7.1, 0.16, 0),
    boxPart(0.40, 0.10, 0.14, 8.8, 0.16, 0),
  ]);

  // --- Telegraph ribbon (lane + twin boundary rails + end caps) ---
  const ribbonLane = mergeKitParts([
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  ]);
  const ribbonRail = mergeKitParts([
    boxPart(1, 0.24, 0.62, 0, 0, 0),
    boxPart(1, 0.10, 0.28, 0, 0.15, 0),
  ]);
  const ribbonCap = mergeKitParts([
    boxPart(0.68, 0.32, 2.8, 0.22, 0, -12.6),
    boxPart(0.68, 0.32, 2.8, 0.22, 0, 12.6),
    boxPart(2.4, 0.28, 0.66, 1.2, 0, -13.65),
    boxPart(2.4, 0.28, 0.66, 1.2, 0, 13.65),
    boxPart(0.32, 0.18, 26.6, 0, -0.02, 0),
  ]);

  // --- Telegraph chord (beveled core + obsidian flank guides + end caps + ticks) ---
  const chordCoreShape = new THREE.ExtrudeGeometry(chamferRectShape(0.82, 0.26, 0.12), {
    depth: 1,
    bevelEnabled: false,
    curveSegments: 1,
  });
  chordCoreShape.translate(0, 0, -0.5);
  chordCoreShape.rotateY(Math.PI / 2);
  const chordCore = mergeKitParts([chordCoreShape]);
  const chordFlanks = mergeKitParts([
    boxPart(1, 0.32, 0.52, 0, -0.02, -1.48),
    boxPart(1, 0.32, 0.52, 0, -0.02, 1.48),
  ]);
  const chordCap = mergeKitParts([
    extrudeFlat(chamferRectShape(0.86, 2.55, 0.24), 0.66, { t: 0.05, s: 0.05, segs: 1 }),
    boxPart(1.15, 0.18, 0.62, 0, 0.38, -2.0),
    boxPart(1.15, 0.18, 0.62, 0, 0.38, 2.0),
  ]);
  const chordTick = mergeKitParts([
    boxPart(0.50, 0.56, 4.20, 0, 0, 0),
    boxPart(0.80, 0.26, 0.42, 0, 0.22, -2.18),
    boxPart(0.80, 0.26, 0.42, 0, 0.22, 2.18),
  ]);

  // --- High-segment flat beveled annulus rings at exact FOLD radii ---
  const diskBody = mergeKitParts([
    flatBeveledRing(FOLD.insideRadius, 1.40, 0.22, 0.07, 112),
  ]);
  const diskTicks = buildDialTicks(FOLD.insideRadius, 1.40, 0.44, 48, 4, 5.4, 3.0, 8, 2.6);

  const scarBody = mergeKitParts([
    flatBeveledRing(FOLD.scarRadius, 1.20, 0.20, 0.06, 96),
  ]);
  const scarTicks = buildDialTicks(FOLD.scarRadius, 1.20, 0.40, 32, 4, 4.6, 2.4, 8, 2.1);

  // --- Payload: plate (r=5, ~8.6 × 1.1 × 6.2) ---
  // Left & right beveled nacre armor halves split by a stepped 0.62 fracture channel.
  const plateLeftShape = new THREE.Shape();
  plateLeftShape.moveTo(-3.52, -3.04);
  plateLeftShape.lineTo(-0.66, -3.04);
  plateLeftShape.lineTo(-0.66, -1.26);
  plateLeftShape.lineTo(0.04, -1.26);
  plateLeftShape.lineTo(0.04, 0.84);
  plateLeftShape.lineTo(-0.51, 0.84);
  plateLeftShape.lineTo(-0.51, 3.04);
  plateLeftShape.lineTo(-3.52, 3.04);
  plateLeftShape.lineTo(-4.24, 2.32);
  plateLeftShape.lineTo(-4.24, -2.32);
  plateLeftShape.closePath();

  const plateRightShape = new THREE.Shape();
  plateRightShape.moveTo(0.08, -3.04);
  plateRightShape.lineTo(3.52, -3.04);
  plateRightShape.lineTo(4.24, -2.32);
  plateRightShape.lineTo(4.24, 2.32);
  plateRightShape.lineTo(3.52, 3.04);
  plateRightShape.lineTo(0.23, 3.04);
  plateRightShape.lineTo(0.23, 1.46);
  plateRightShape.lineTo(0.78, 1.46);
  plateRightShape.lineTo(0.78, -0.52);
  plateRightShape.lineTo(0.08, -0.52);
  plateRightShape.closePath();

  // Opposed square hooks cut right through the shell. A shed plate still
  // carries the Fold's right angle, even with the fault turned away.
  for (const side of [-1, 1]) {
    const socket = new THREE.Path();
    socket.moveTo(side * 3.4, side * -1.53);
    socket.lineTo(side * 2.82, side * -1.53);
    socket.lineTo(side * 2.82, side * .88);
    socket.lineTo(side * 1.42, side * .88);
    socket.lineTo(side * 1.42, side * 1.46);
    socket.lineTo(side * 3.4, side * 1.46);
    socket.closePath();
    (side < 0 ? plateLeftShape : plateRightShape).holes.push(socket);
  }
  const plateNacre = mergeKitParts([
    extrudeFlat(plateLeftShape, 0.66, { t: 0.06, s: 0.06, segs: 1 }, 0.16),
    extrudeFlat(plateRightShape, 0.66, { t: 0.06, s: 0.06, segs: 1 }, 0.16),
  ]);

  const plateFrameParts = [
    extrudeFlat(chamferRectShape(4.06, 2.86, 0.68), 0.34, null, -0.38),
    // Obsidian socket beds sit just below the milky lip. A deep bare
    // cavity disappears behind its own wall in the banked chase view.
    boxPart(2.16, 0.66, 3.20, -2.41, 0.085, 0),
    boxPart(2.16, 0.66, 3.20, 2.41, 0.085, 0),
    // Corner lock-tabs hugging the 4 chamfered corners
    boxPart(1.18, 0.72, 0.42, 3.88, -0.10, 2.68, 0, Math.PI / 4, 0),
    boxPart(1.18, 0.72, 0.42, -3.88, -0.10, -2.68, 0, Math.PI / 4, 0),
    boxPart(1.18, 0.72, 0.42, 3.88, -0.10, -2.68, 0, -Math.PI / 4, 0),
    boxPart(1.18, 0.72, 0.42, -3.88, -0.10, 2.68, 0, -Math.PI / 4, 0),
    // Corner rivets on lock-tabs
    cylPart(0.13, 0.15, 0.22, 6, 3.82, 0.30, 2.62),
    cylPart(0.13, 0.15, 0.22, 6, -3.82, 0.30, -2.62),
    cylPart(0.13, 0.15, 0.22, 6, 3.82, 0.30, -2.62),
    cylPart(0.13, 0.15, 0.22, 6, -3.82, 0.30, 2.62),
    // Underside armor-plate edge rivets
    cylPart(0.11, 0.12, 0.16, 6, -2.4, 0.56, 2.38),
    cylPart(0.11, 0.12, 0.16, 6, 2.4, 0.56, 2.38),
    cylPart(0.11, 0.12, 0.16, 6, -2.4, 0.56, -2.38),
    cylPart(0.11, 0.12, 0.16, 6, 2.4, 0.56, -2.38),
    // Twin side tether clevis lugs (±X solid armor halves, radius 4.82 < collider r=5)
    boxPart(0.46, 0.34, 0.26, -4.46, -0.10, -0.62),
    boxPart(0.46, 0.34, 0.26, -4.46, -0.10, 0.62),
    boxPart(0.22, 0.34, 1.50, -4.70, -0.10, 0),
    boxPart(0.46, 0.34, 0.26, 4.46, -0.10, -0.62),
    boxPart(0.46, 0.34, 0.26, 4.46, -0.10, 0.62),
    boxPart(0.22, 0.34, 1.50, 4.70, -0.10, 0),
  ];
  const plateFrame = mergeKitParts(plateFrameParts);

  // Build amber fault crack in same shape XY plane, then rotateX(-PI/2) to match nacre channel exactly.
  const faultCrackParts = [
    boxPart(0.24, 1.98, 0.48, -0.29, -1.87, 0),
    boxPart(0.92, 0.24, 0.48, 0.06, -0.89, 0),
    boxPart(0.24, 2.10, 0.48, 0.41, 0.16, 0),
    boxPart(0.76, 0.24, 0.48, 0.14, 1.21, 0),
    boxPart(0.24, 1.66, 0.48, -0.14, 2.04, 0),
  ];
  for (let i = 0; i < faultCrackParts.length; i += 1) {
    faultCrackParts[i].rotateX(-Math.PI / 2);
    faultCrackParts[i].translate(0, 0.02, 0);
  }
  const plateFault = mergeKitParts(faultCrackParts);

  const plateTrim = mergeKitParts([
    boxPart(0.56, 0.08, 0.10, 3.96, 0.26, 2.76, 0, Math.PI / 4, 0),
    boxPart(0.56, 0.08, 0.10, -3.96, 0.26, -2.76, 0, Math.PI / 4, 0),
    boxPart(0.56, 0.08, 0.10, 3.96, 0.26, -2.76, 0, -Math.PI / 4, 0),
    boxPart(0.56, 0.08, 0.10, -3.96, 0.26, 2.76, 0, -Math.PI / 4, 0),
  ]);

  // --- Payload: corner (r=6, ~6.4 × 3.0 × 6.4 stepped obsidian/nacre mitered block) ---
  const cornerObsidianParts = [
    extrudeFlat(chamferRectShape(3.16, 3.16, 0.72), 0.48, null, -1.26),
    extrudeFlat(chamferRectShape(3.04, 3.04, 0.68), 2.04, null, -0.02),
    extrudeFlat(chamferRectShape(2.58, 2.58, 0.60), 0.36, null, 1.16),
    // Hollow severed-beam socket collar on +X face
    ...buildHollowRectFrame(2.82, 1.88, 0.38, 0.50, 3.26, -0.06, 0, 'x'),
    // Stubby sheared I-beam fragment inside +X socket
    boxPart(0.28, 0.88, 0.26, 3.14, -0.06, 0),
    // Hollow severed-beam socket collar on +Z face
    ...buildHollowRectFrame(2.82, 1.88, 0.38, 0.50, 0, -0.06, 3.26, 'z'),
    boxPart(0.26, 0.88, 0.28, 0, -0.06, 3.14),
    // Outer buttress ribs on intact -X / -Z mitered corner
    boxPart(0.42, 1.80, 0.48, -3.02, -0.06, -1.52),
    boxPart(0.48, 1.80, 0.42, -1.52, -0.06, -3.02),
    cylPart(0.16, 0.18, 0.22, 6, -2.18, 1.52, -2.18),
    cylPart(0.16, 0.18, 0.22, 6, 2.08, 1.38, -2.08),
    cylPart(0.16, 0.18, 0.22, 6, -2.08, 1.38, 2.08),
  ];
  const cornerObsidian = mergeKitParts(cornerObsidianParts);

  const cornerPocket = mergeKitParts([
    boxPart(0.08, 1.12, 2.02, 3.04, -0.06, 0),
    boxPart(2.02, 1.12, 0.08, 0, -0.06, 3.04),
  ]);

  // Intact outer corner sits at (-X, -Z); extrudeFlat maps shape Y -> world -Z.
  const cornerLShape = new THREE.Shape();
  cornerLShape.moveTo(-2.36, -1.88);
  cornerLShape.lineTo(-0.88, -1.88);
  cornerLShape.lineTo(-0.88, 0.88);
  cornerLShape.lineTo(1.88, 0.88);
  cornerLShape.lineTo(1.88, 2.36);
  cornerLShape.lineTo(-2.36, 2.36);
  cornerLShape.closePath();
  const cornerNacre = mergeKitParts([
    extrudeFlat(cornerLShape, 0.24, { t: 0.04, s: 0.04, segs: 1 }, 1.36),
    // Side nacre armor cheeks on -X and -Z
    boxPart(0.20, 1.24, 2.60, -3.06, -0.04, -0.58),
    boxPart(2.60, 1.24, 0.20, -0.58, -0.04, -3.06),
  ]);

  const cornerAmber = mergeKitParts([
    // Proud amber fracture clamps bracketing the severed +X socket
    boxPart(0.28, 0.44, 0.46, 3.54, 0.72, -1.30),
    boxPart(0.28, 0.44, 0.46, 3.54, 0.72, 1.30),
    boxPart(0.28, 0.44, 0.46, 3.54, -0.84, -1.30),
    boxPart(0.28, 0.44, 0.46, 3.54, -0.84, 1.30),
    // Proud amber fracture clamps bracketing the severed +Z socket
    boxPart(0.46, 0.44, 0.28, -1.30, 0.72, 3.54),
    boxPart(0.46, 0.44, 0.28, 1.30, 0.72, 3.54),
    boxPart(0.46, 0.44, 0.28, -1.30, -0.84, 3.54),
    boxPart(0.46, 0.44, 0.28, 1.30, -0.84, 3.54),
    // Sheared amber seam rib along the broken inner corner top face
    boxPart(2.90, 0.16, 0.24, 1.56, 1.36, 1.56, 0, Math.PI / 4, 0),
  ]);

  const cornerTeal = mergeKitParts([
    boxPart(2.86, 0.10, 0.20, -0.42, 1.51, -1.62),
    boxPart(0.20, 0.10, 2.86, -1.62, 1.51, -0.42),
    boxPart(0.08, 0.18, 2.22, -3.16, -0.04, -0.58),
    boxPart(2.22, 0.18, 0.08, -0.58, -0.04, -3.16),
    boxPart(0.18, 0.08, 0.40, -1.08, 1.51, 0.90),
    boxPart(0.40, 0.08, 0.18, 0.90, 1.51, -1.08),
  ]);

  cachedKit = {
    outerRailBody,
    outerRailSeam,
    outerRailCollar,
    innerRailBody,
    innerRailSeam,
    strutBody,
    strutSeam,
    strutCollar,
    outerPostBody,
    outerPostSeam,
    innerPostBody,
    innerPostSeam,
    faultBody,
    faultSeam,
    faultJawBody,
    faultJawAmber,
    socket,
    cassetteBody,
    cassetteSeam,
    voidRim,
    voidBezel,
    voidWall,
    voidCore,
    voidArmBody,
    voidArmSeam,
    voidArmCollar,
    corePedestal,
    coreJewel,
    gimbalOuter,
    gimbalInner,
    corePin,
    headingBody,
    headingTip,
    ribbonLane,
    ribbonRail,
    ribbonCap,
    chordCore,
    chordFlanks,
    chordCap,
    chordTick,
    diskBody,
    diskTicks,
    scarBody,
    scarTicks,
    plateNacre,
    plateFrame,
    plateFault,
    plateTrim,
    cornerObsidian,
    cornerPocket,
    cornerNacre,
    cornerAmber,
    cornerTeal,
  };
  return cachedKit;
}

// ---------------------------------------------------------------------------
// Per-view material builders (never marked spacefaceSharedAsset)
// ---------------------------------------------------------------------------

function metalMat(color, emissive, intensity, roughness = 0.36, metalness = 0.72) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity: intensity,
  });
}

function matteMat(color, roughness = 0.92, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
  });
}

// Explicit up-biased right-handed frame so horizontal rails and diagonal struts
// never inherit arbitrary twist around their axis.
function computeBeamQuat(ax, ay, az, bx, by, bz) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-4)) return 0;
  DIR.set(dx / len, dy / len, dz / len);
  const ref = Math.abs(DIR.y) >= 0.92 ? FWD : UP;
  SIDE.crossVectors(DIR, ref).normalize();
  NORM.crossVectors(SIDE, DIR).normalize();
  BASIS.makeBasis(SIDE, DIR, NORM);
  QUAT.setFromRotationMatrix(BASIS);
  return len;
}

function makeInst(geo, mat, maxCount) {
  const inst = new THREE.InstancedMesh(geo, mat, maxCount);
  inst.count = 0;
  inst.visible = false;
  inst.frustumCulled = false;
  return inst;
}

function pushInst(inst, idx, px, py, pz, quat, sx, sy, sz) {
  POS.set(px, py, pz);
  SCL.set(sx, sy, sz);
  MAT.compose(POS, quat, SCL);
  inst.setMatrixAt(idx, MAT);
  return idx + 1;
}

function finishInst(inst, count) {
  inst.count = count;
  inst.visible = count > 0;
  if (count > 0) inst.instanceMatrix.needsUpdate = true;
}

function placeBeamMember(body, seam, ax, ay, az, bx, by, bz, tScale) {
  const len = computeBeamQuat(ax, ay, az, bx, by, bz);
  if (!(len > 1e-4)) {
    body.visible = false;
    seam.visible = false;
    return 0;
  }
  body.visible = true;
  seam.visible = true;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const mz = (az + bz) * 0.5;
  body.quaternion.copy(QUAT);
  body.position.set(mx, my, mz);
  body.scale.set(tScale, len, tScale);
  seam.quaternion.copy(QUAT);
  seam.position.set(mx, my, mz);
  seam.scale.set(tScale, len, tScale);
  return len;
}

function vert(buf, i, scale, out) {
  const o = i * 3;
  out.x = buf[o] * scale;
  out.y = buf[o + 1] * scale;
  out.z = buf[o + 2] * scale;
  return out;
}

function edgeAxis(a, b) {
  const diff = a ^ b;
  if (diff === 8) return 3; // w-strut
  if (diff === 2) return 1; // vertical y-post
  return 0; // horizontal x/z rail
}

function buildEdgeTable() {
  const edges = [];
  for (let n = 0; n < TESSERACT_EDGES.length; n += 1) {
    const a = TESSERACT_EDGES[n][0];
    const b = TESSERACT_EDGES[n][1];
    const fault = (a === UPPER_FAULT_A && b === UPPER_FAULT_B)
      || (a === UPPER_FAULT_B && b === UPPER_FAULT_A);
    edges.push({ a, b, axis: edgeAxis(a, b), fault });
  }
  return edges;
}

const EDGE_TABLE = buildEdgeTable();

function layoutFold(view, entity) {
  const fold = entity.data && entity.data.foldAberrant;
  const phase = fold && Number.isFinite(fold.phase) ? fold.phase : 0;
  const tel = fold && fold.telegraph;
  const recover = !!tel?.recover;
  // Held poses can still change their warnings. Only the cage depends solely
  // on phase and recovery, so keep its instance buffers clean between changes.
  if (view.phase !== phase || view.recover !== recover) {
    layoutCage(view, phase, recover);
    view.phase = phase;
    view.recover = recover;
  }
  layoutWarnings(view, entity, tel);
}

function layoutCage(view, phase, recover) {
  const scale = view.scar ? SCAR_VIS : VIS;
  const tScale = view.scar ? SCAR_THICK_SCALE : 1;
  const buf = view.buf;
  const kit = view.kit;

  projectTesseractInto(phase, buf);

  const A = view.va;
  const B = view.vb;
  const radii = view.radii;
  let radiusSum = 0;
  let minK = Infinity;
  for (let i = 0; i < 16; i += 1) {
    const o = i * 3;
    const xAbs = Math.abs(buf[o]);
    if (xAbs < minK) minK = xAbs;
    const r = Math.hypot(buf[o], buf[o + 2]);
    radii[i] = r;
    radiusSum += r;
  }
  const mean = radiusSum / 16;
  const crossing = (radii[0] - radii[8]) * (radii[0] - radii[8]) < 1e-8;

  // Mid-bright cyan-teal outer cage (clearly above space, subordinate to white inner square),
  // with strong albedo + emissive value step separating active/Scar from dimmed Recover.
  const isScarActive = view.scar && !recover;
  view.outerMat.color.setHex(recover ? OUTER_TEAL_REC : (isScarActive ? OUTER_TEAL_SCAR : OUTER_TEAL));
  view.outerMat.emissiveIntensity = recover ? 0.06 : (isScarActive ? 0.34 : 0.24);
  view.outerSeamMat.color.setHex(recover ? OUTER_SEAM_REC : (isScarActive ? OUTER_SEAM_SCAR : OUTER_SEAM));
  view.outerSeamMat.emissiveIntensity = recover ? 0.09 : (isScarActive ? 0.64 : 0.48);
  view.innerMat.color.setHex(recover ? NACRE_REC : NACRE);
  view.innerMat.emissiveIntensity = recover ? 0.04 : 0.24;
  view.innerSeamMat.color.setHex(recover ? INNER_SEAM_REC : INNER_SEAM);
  view.innerSeamMat.emissiveIntensity = recover ? 0.05 : 0.56;
  view.strutMat.color.setHex(recover ? STRUT_TEAL_REC : (isScarActive ? STRUT_TEAL_SCAR : STRUT_TEAL));
  view.strutMat.emissiveIntensity = recover ? 0.05 : (isScarActive ? 0.24 : 0.18);
  view.strutSeamMat.color.setHex(recover ? STRUT_SEAM_REC : (isScarActive ? STRUT_SEAM_SCAR : STRUT_SEAM));
  view.strutSeamMat.emissiveIntensity = recover ? 0.08 : (isScarActive ? 0.50 : 0.40);
  view.faultBodyMat.color.setHex(recover ? 0x1d1511 : 0x3b2619);
  view.faultBodyMat.emissiveIntensity = recover ? 0.02 : 0.14;
  view.faultMat.color.setHex(recover ? 0x332011 : 0x6e4018);
  view.faultMat.emissiveIntensity = recover ? 0.14 : 1.28;
  view.cassetteBodyMat.color.setHex(recover ? OUTER_COLLAR_REC : (isScarActive ? OUTER_COLLAR_SCAR : OUTER_COLLAR));
  view.cassetteBodyMat.emissiveIntensity = recover ? 0.04 : (isScarActive ? 0.24 : 0.16);
  view.cassetteSeamMat.color.setHex(recover ? 0x224146 : (isScarActive ? 0x5cc4c4 : 0x4ca8a8));
  view.cassetteSeamMat.emissiveIntensity = recover ? 0.09 : (isScarActive ? 0.72 : 0.60);
  view.voidBezelMat.color.setHex(recover ? 0x1b2c30 : (isScarActive ? 0x3a6068 : VOID_BEZEL));
  view.voidBezelMat.emissiveIntensity = recover ? 0.05 : (isScarActive ? 0.24 : 0.20);
  view.gimbalOuterMat.color.setHex(recover ? 0x16282c : (isScarActive ? 0x3e9aa2 : OUTER_TEAL));
  view.gimbalOuterMat.emissiveIntensity = recover ? 0.03 : (isScarActive ? 0.40 : 0.28);
  view.gimbalInnerMat.color.setHex(recover ? 0x5c625f : (isScarActive ? 0xe8e5dd : NACRE));
  view.gimbalInnerMat.emissiveIntensity = recover ? 0.04 : (isScarActive ? 0.44 : 0.30);

  // Beams & midpoint collars batched into per-material InstancedMeshes
  let nOuterRail = 0;
  let nOuterCollar = 0;
  let nOuterPost = 0;
  let nInnerRail = 0;
  let nInnerPost = 0;
  let nStrut = 0;
  let nStrutCollar = 0;
  let nJaw = 0;

  for (let n = 0; n < EDGE_TABLE.length; n += 1) {
    const edge = EDGE_TABLE[n];
    vert(buf, edge.a, scale, A);
    vert(buf, edge.b, scale, B);
    const outer = crossing
      ? ((edge.a & 8) !== 0)
      : (radii[edge.a] >= mean && radii[edge.b] >= mean);

    if (edge.fault) {
      const ox = A.x;
      const oy = A.y;
      const oz = A.z;
      const px = B.x;
      const py = B.y;
      const pz = B.z;
      const rawLen = Math.hypot(px - ox, py - oy, pz - oz);
      const jawLen = rawLen * FAULT_JAW_FRAC;
      if (rawLen > 1e-4) {
        computeBeamQuat(ox, oy, oz, px, py, pz);
        pushInst(view.faultJawBodyInst, nJaw, ox, oy, oz, QUAT, tScale, jawLen, tScale);
        nJaw = pushInst(view.faultJawAmberInst, nJaw, ox, oy, oz, QUAT, tScale, jawLen, tScale);
        computeBeamQuat(px, py, pz, ox, oy, oz);
        pushInst(view.faultJawBodyInst, nJaw, px, py, pz, QUAT, tScale, jawLen, tScale);
        nJaw = pushInst(view.faultJawAmberInst, nJaw, px, py, pz, QUAT, tScale, jawLen, tScale);
      }
      A.set(ox + (px - ox) * FAULT_GAP, oy + (py - oy) * FAULT_GAP, oz + (pz - oz) * FAULT_GAP);
      B.set(px + (ox - px) * FAULT_GAP, py + (oy - py) * FAULT_GAP, pz + (oz - pz) * FAULT_GAP);
      placeBeamMember(view.faultBody, view.faultSeam, A.x, A.y, A.z, B.x, B.y, B.z, tScale);
      continue;
    }

    const len = computeBeamQuat(A.x, A.y, A.z, B.x, B.y, B.z);
    if (!(len > 1e-4)) continue;
    const mx = (A.x + B.x) * 0.5;
    const my = (A.y + B.y) * 0.5;
    const mz = (A.z + B.z) * 0.5;

    if (edge.axis === 3) {
      pushInst(view.strutBodyInst, nStrut, mx, my, mz, QUAT, tScale, len, tScale);
      nStrut = pushInst(view.strutSeamInst, nStrut, mx, my, mz, QUAT, tScale, len, tScale);
      const collarShrink = len < 6.5 * tScale ? len / (6.5 * tScale) : 1;
      nStrutCollar = pushInst(view.strutCollarInst, nStrutCollar, mx, my, mz, QUAT, tScale, tScale * collarShrink, tScale);
    } else if (edge.axis === 1) {
      if (outer) {
        pushInst(view.outerPostBodyInst, nOuterPost, mx, my, mz, QUAT, tScale, len, tScale);
        nOuterPost = pushInst(view.outerPostSeamInst, nOuterPost, mx, my, mz, QUAT, tScale, len, tScale);
      } else {
        pushInst(view.innerPostBodyInst, nInnerPost, mx, my, mz, QUAT, tScale, len, tScale);
        nInnerPost = pushInst(view.innerPostSeamInst, nInnerPost, mx, my, mz, QUAT, tScale, len, tScale);
      }
    } else if (outer) {
      pushInst(view.outerRailBodyInst, nOuterRail, mx, my, mz, QUAT, tScale, len, tScale);
      nOuterRail = pushInst(view.outerRailSeamInst, nOuterRail, mx, my, mz, QUAT, tScale, len, tScale);
      nOuterCollar = pushInst(view.outerRailCollarInst, nOuterCollar, mx, my, mz, QUAT, tScale, tScale, tScale);
    } else {
      pushInst(view.innerRailBodyInst, nInnerRail, mx, my, mz, QUAT, tScale, len, tScale);
      nInnerRail = pushInst(view.innerRailSeamInst, nInnerRail, mx, my, mz, QUAT, tScale, len, tScale);
    }
  }
  finishInst(view.outerRailBodyInst, nOuterRail);
  finishInst(view.outerRailSeamInst, nOuterRail);
  finishInst(view.outerRailCollarInst, nOuterCollar);
  finishInst(view.outerPostBodyInst, nOuterPost);
  finishInst(view.outerPostSeamInst, nOuterPost);
  finishInst(view.innerRailBodyInst, nInnerRail);
  finishInst(view.innerRailSeamInst, nInnerRail);
  finishInst(view.innerPostBodyInst, nInnerPost);
  finishInst(view.innerPostSeamInst, nInnerPost);
  finishInst(view.strutBodyInst, nStrut);
  finishInst(view.strutSeamInst, nStrut);
  finishInst(view.strutCollarInst, nStrutCollar);
  finishInst(view.faultJawBodyInst, nJaw);
  finishInst(view.faultJawAmberInst, nJaw);

  // All 16 chamfered junction sockets split cleanly into outer/inner InstancedMeshes
  QUAT.identity();
  let nOuterSock = 0;
  let nInnerSock = 0;
  for (let i = 0; i < 16; i += 1) {
    vert(buf, i, scale, A);
    const outer = crossing ? ((i & 8) !== 0) : (radii[i] >= mean);
    if (outer) {
      nOuterSock = pushInst(view.outerSocketInst, nOuterSock, A.x, A.y, A.z, QUAT, tScale, tScale, tScale);
    } else {
      const s = tScale * 0.74;
      nInnerSock = pushInst(view.innerSocketInst, nInnerSock, A.x, A.y, A.z, QUAT, s, s, s);
    }
  }
  finishInst(view.outerSocketInst, nOuterSock);
  finishInst(view.innerSocketInst, nInnerSock);

  // Four riveted clockwork latch-housing cassettes on the UPPER (y > 0) 4 outer corners
  const order = view.order;
  for (let i = 0; i < 16; i += 1) order[i] = i;
  order.sort(view.sortOuterUpper);
  const used = view.used;
  let placed = 0;
  for (let n = 0; n < 16 && placed < 4; n += 1) {
    const i = order[n];
    vert(buf, i, scale, A);
    let close = false;
    for (let u = 0; u < placed; u += 1) {
      if (Math.hypot(A.x - used[u].x, A.z - used[u].z) < 4) close = true;
    }
    if (close) continue;
    EUL.set(0, Math.atan2(-A.x, -A.z), 0);
    QUAT.setFromEuler(EUL);
    pushInst(view.cassetteBodyInst, placed, A.x, A.y + 0.34 * tScale, A.z, QUAT, tScale, tScale, tScale);
    pushInst(view.cassetteSeamInst, placed, A.x, A.y + 0.34 * tScale, A.z, QUAT, tScale, tScale, tScale);
    used[placed].x = A.x;
    used[placed].z = A.z;
    placed += 1;
  }
  finishInst(view.cassetteBodyInst, placed);
  finishInst(view.cassetteSeamInst, placed);

  // Distinct stepped chamfered inner void baffle with deep coaming skirt,
  // clamped flush into the 4 inner corner posts and 4 upper mid-edge rails.
  const minHalf = minK * scale;
  const innerY = minHalf * 0.22;
  const voidY = -innerY * 0.28;
  const baffleSpan = Math.max(0.5, minHalf - 1.40 * tScale);
  view.voidBaffle.position.set(0, voidY, 0);
  view.voidBaffle.scale.set(baffleSpan, tScale, baffleSpan);

  const armIn = Math.max(baffleSpan * 0.86, baffleSpan - 0.90 * tScale);
  const armCollarPos = baffleSpan + 0.68 * tScale;
  const mountY = voidY - 0.02 * tScale;
  const edgeIn = Math.max(baffleSpan * 0.80, baffleSpan - 1.50 * tScale);
  const edgeOut = minHalf - 0.15 * tScale;
  const edgeY = innerY - 0.14 * tScale;
  const edgeScale = tScale * 0.68;
  const edgeCollarT = 0.70;
  let nVoidBracket = 0;
  let nVoidCollar = 0;
  for (let c = 0; c < 4; c += 1) {
    const sx = (c & 1) ? 1 : -1;
    const sz = (c & 2) ? 1 : -1;
    const ax = sx * armIn;
    const az = sz * armIn;
    const bx = sx * minHalf;
    const bz = sz * minHalf;
    const sLen = computeBeamQuat(ax, mountY, az, bx, mountY, bz);
    if (sLen > 1e-4) {
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      pushInst(view.voidBracketBodyInst, nVoidBracket, mx, mountY, mz, QUAT, tScale, sLen, tScale);
      nVoidBracket = pushInst(view.voidBracketSeamInst, nVoidBracket, mx, mountY, mz, QUAT, tScale, sLen, tScale);
      nVoidCollar = pushInst(view.voidBracketCollarInst, nVoidCollar, sx * armCollarPos, mountY, sz * armCollarPos, QUAT, tScale, tScale, tScale);
    }

    const dirX = c === 0 ? -1 : (c === 1 ? 1 : 0);
    const dirZ = c === 2 ? -1 : (c === 3 ? 1 : 0);
    const ex0 = dirX * edgeIn;
    const ez0 = dirZ * edgeIn;
    const ex1 = dirX * edgeOut;
    const ez1 = dirZ * edgeOut;
    const eLen = computeBeamQuat(ex0, mountY, ez0, ex1, edgeY, ez1);
    if (eLen > 1e-4) {
      const emx = (ex0 + ex1) * 0.5;
      const emy = (mountY + edgeY) * 0.5;
      const emz = (ez0 + ez1) * 0.5;
      pushInst(view.voidBracketBodyInst, nVoidBracket, emx, emy, emz, QUAT, edgeScale, eLen, edgeScale);
      nVoidBracket = pushInst(view.voidBracketSeamInst, nVoidBracket, emx, emy, emz, QUAT, edgeScale, eLen, edgeScale);
      nVoidCollar = pushInst(
        view.voidBracketCollarInst,
        nVoidCollar,
        ex0 + (ex1 - ex0) * edgeCollarT,
        mountY + (edgeY - mountY) * edgeCollarT,
        ez0 + (ez1 - ez0) * edgeCollarT,
        QUAT,
        edgeScale,
        edgeScale,
        edgeScale,
      );
    }
  }
  finishInst(view.voidBracketBodyInst, nVoidBracket);
  finishInst(view.voidBracketSeamInst, nVoidBracket);
  finishInst(view.voidBracketCollarInst, nVoidCollar);

  // Raised luminous core + rotating vertical/tilted gimbal rings + pedestal spire
  // so a crisp luminous silhouette stays visible even at low grazing pitch (10°).
  const coreScale = view.scar ? SCAR_CORE_SCALE : (recover ? RECOVER_CORE_SCALE : 1);
  const coreY = Math.max(0.95 * tScale, innerY * 0.68);
  view.core.visible = true;
  view.core.position.set(0, coreY, 0);
  view.core.scale.setScalar(coreScale);
  view.core.material.color.setHex(recover ? 0x526966 : (isScarActive ? 0xf0faf8 : 0xd2e8e2));
  view.core.material.emissiveIntensity = recover ? 0.12 : (isScarActive ? 0.92 : 0.52);
  const turn = phase * Math.PI * 2;
  view.gimbalOuter.rotation.set(0, turn, 0);
  view.gimbalInner.rotation.set(0.68 + Math.sin(turn) * 0.16, -turn * 0.5, -0.22);

  const pedBot = voidY - 0.92 * tScale;
  const pedTop = coreY - 0.72 * coreScale;
  const pedLen = pedTop - pedBot;
  if (pedLen > 0.05) {
    view.corePedestal.visible = true;
    view.corePedestal.position.set(0, (pedBot + pedTop) * 0.5, 0);
    view.corePedestal.scale.set(coreScale, pedLen, coreScale);
  } else {
    view.corePedestal.visible = false;
  }

  view.heading.visible = !view.scar && !recover;
  if (view.heading.visible) {
    const hScale = Math.min(1, Math.max(0.6, (minHalf - 2.9) / 12.6));
    view.heading.position.set(0, Math.max(0.95, coreY - 0.45), 0);
    view.heading.scale.setScalar(hScale);
  }
}

function layoutWarnings(view, entity, tel) {
  const ox = entity.pos ? entity.pos.x : 0;
  const oz = entity.pos ? entity.pos.z : 0;

  layoutChord(
    view,
    tel && tel.ax != null ? tel.ax - ox : null,
    tel && tel.az != null ? tel.az - oz : null,
    tel && tel.bx != null ? tel.bx - ox : null,
    tel && tel.bz != null ? tel.bz - oz : null,
  );
  layoutRibbon(
    view,
    tel && tel.cornerX != null && tel.cornerZ != null ? 0 : null,
    tel && tel.cornerX != null && tel.cornerZ != null ? 0 : null,
    tel && tel.cornerX != null && tel.cornerZ != null ? tel.cornerX - ox : null,
    tel && tel.cornerX != null && tel.cornerZ != null ? tel.cornerZ - oz : null,
  );

  const showDisk = !!(tel && tel.disk) && !view.scar;
  view.disk.visible = showDisk;
  if (showDisk) view.disk.position.set(0, 0.25, 0);

  view.scarRing.visible = view.scar;
  if (view.scar) view.scarRing.position.set(0, 0.20, 0);

  const heading = tel && Number.isFinite(tel.heading) ? tel.heading : 0;
  if (view.heading.visible) {
    // Three's rotation.y sends local +X to (cos a, 0, -sin a), so -heading aligns to (cos h, 0, sin h).
    view.heading.rotation.set(0, -heading, 0);
  }
}

function layoutChord(view, ax, az, bx, bz) {
  if (ax == null || az == null || bx == null || bz == null) {
    view.chord.visible = false;
    return;
  }
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (!(len > 1e-4)) {
    view.chord.visible = false;
    return;
  }
  view.chord.visible = true;
  view.chord.position.set((ax + bx) * 0.5, 1.05, (az + bz) * 0.5);
  view.chord.rotation.set(0, Math.atan2(-dz, dx), 0);
  view.chordCore.scale.set(len, 1, 1);
  view.chordFlanks.scale.set(len, 1, 1);
  QUAT.identity();
  pushInst(view.chordCapsInst, 0, -len * 0.5, 0, 0, QUAT, 1, 1, 1);
  pushInst(view.chordCapsInst, 1, len * 0.5, 0, 0, QUAT, 1, 1, 1);
  finishInst(view.chordCapsInst, 2);
  const showTicks = len >= CHORD_TICK_MIN_LEN;
  let nTicks = 0;
  if (showTicks) {
    for (let i = 0; i < 3; i += 1) {
      nTicks = pushInst(view.chordTicksInst, nTicks, (i - 1) * len * 0.25, 0, 0, QUAT, 1, 1, 1);
    }
  }
  finishInst(view.chordTicksInst, nTicks);
}

function layoutRibbon(view, ax, az, bx, bz) {
  if (ax == null || az == null || bx == null || bz == null) {
    view.ribbon.visible = false;
    return;
  }
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (!(len > 1e-4)) {
    view.ribbon.visible = false;
    return;
  }
  view.ribbon.visible = true;
  view.ribbon.position.set((ax + bx) * 0.5, 0.34, (az + bz) * 0.5);
  view.ribbon.rotation.set(0, Math.atan2(-dz, dx), 0);
  view.ribbonLane.scale.set(len, 1, 26.6);
  QUAT.identity();
  pushInst(view.ribbonRailInst, 0, 0, 0, -13.65, QUAT, len, 1, 1);
  pushInst(view.ribbonRailInst, 1, 0, 0, 13.65, QUAT, len, 1, 1);
  finishInst(view.ribbonRailInst, 2);
  pushInst(view.ribbonCapInst, 0, -len * 0.5, 0.02, 0, QUAT, 1, 1, 1);
  EUL.set(0, Math.PI, 0);
  QUAT.setFromEuler(EUL);
  pushInst(view.ribbonCapInst, 1, len * 0.5, 0.02, 0, QUAT, 1, 1, 1);
  finishInst(view.ribbonCapInst, 2);
}

export function buildFoldAberrantVisual(entity) {
  const scar = !!(entity && entity.data && entity.data.foldAberrant && entity.data.foldAberrant.role === 'scar');
  const kit = getGeoKit();
  const root = new THREE.Group();
  root.name = scar ? 'SF_FoldScar' : 'SF_TheUnclosed';

  const outerMat = metalMat(OUTER_TEAL, OUTER_EMISSIVE, 0.24, 0.36, 0.42);
  const outerSeamMat = metalMat(OUTER_SEAM, TEAL_DIM, 0.48, 0.34, 0.45);
  const innerMat = metalMat(NACRE, 0x6a7c77, 0.24, 0.34, 0.48);
  const innerSeamMat = metalMat(INNER_SEAM, 0x8be0d4, 0.56, 0.30, 0.55);
  const strutMat = metalMat(STRUT_TEAL, TEAL, 0.18, 0.40, 0.44);
  const strutSeamMat = metalMat(STRUT_SEAM, TEAL, 0.40, 0.36, 0.48);
  const faultBodyMat = metalMat(0x3b2619, AMBER, 0.14, 0.38, 0.50);
  const faultMat = metalMat(0x6e4018, AMBER, 1.28, 0.32, 0.52);
  const cassetteBodyMat = metalMat(OUTER_COLLAR, OUTER_EMISSIVE, 0.16, 0.38, 0.44);
  const cassetteSeamMat = metalMat(0x4ca8a8, TEAL, 0.60, 0.32, 0.48);
  const voidBezelMat = metalMat(VOID_BEZEL, 0x4ca8b0, 0.20, 0.44, 0.44);

  const outerRailBodyInst = makeInst(kit.outerRailBody, outerMat, 8);
  const outerRailSeamInst = makeInst(kit.outerRailSeam, outerSeamMat, 8);
  const outerRailCollarInst = makeInst(kit.outerRailCollar, cassetteBodyMat, 8);
  const outerPostBodyInst = makeInst(kit.outerPostBody, outerMat, 4);
  const outerPostSeamInst = makeInst(kit.outerPostSeam, outerSeamMat, 4);
  const innerRailBodyInst = makeInst(kit.innerRailBody, innerMat, 8);
  const innerRailSeamInst = makeInst(kit.innerRailSeam, innerSeamMat, 8);
  const innerPostBodyInst = makeInst(kit.innerPostBody, innerMat, 4);
  const innerPostSeamInst = makeInst(kit.innerPostSeam, innerSeamMat, 4);
  const strutBodyInst = makeInst(kit.strutBody, strutMat, 8);
  const strutSeamInst = makeInst(kit.strutSeam, strutSeamMat, 8);
  const strutCollarInst = makeInst(kit.strutCollar, cassetteBodyMat, 8);
  const faultJawBodyInst = makeInst(kit.faultJawBody, faultBodyMat, 2);
  const faultJawAmberInst = makeInst(kit.faultJawAmber, faultMat, 2);
  const outerSocketInst = makeInst(kit.socket, outerMat, 8);
  const innerSocketInst = makeInst(kit.socket, innerMat, 8);
  const cassetteBodyInst = makeInst(kit.cassetteBody, cassetteBodyMat, 4);
  const cassetteSeamInst = makeInst(kit.cassetteSeam, cassetteSeamMat, 4);
  const voidBracketBodyInst = makeInst(kit.voidArmBody, innerMat, 8);
  const voidBracketSeamInst = makeInst(kit.voidArmSeam, strutMat, 8);
  const voidBracketCollarInst = makeInst(kit.voidArmCollar, cassetteBodyMat, 8);

  const faultBody = new THREE.Mesh(kit.faultBody, faultBodyMat);
  const faultSeam = new THREE.Mesh(kit.faultSeam, faultMat);
  faultBody.frustumCulled = false;
  faultSeam.frustumCulled = false;

  root.add(
    outerRailBodyInst,
    outerRailSeamInst,
    outerRailCollarInst,
    outerPostBodyInst,
    outerPostSeamInst,
    innerRailBodyInst,
    innerRailSeamInst,
    innerPostBodyInst,
    innerPostSeamInst,
    strutBodyInst,
    strutSeamInst,
    strutCollarInst,
    faultBody,
    faultSeam,
    faultJawBodyInst,
    faultJawAmberInst,
    outerSocketInst,
    innerSocketInst,
    cassetteBodyInst,
    cassetteSeamInst,
    voidBracketBodyInst,
    voidBracketSeamInst,
    voidBracketCollarInst,
  );

  // Distinct stepped chamfered inner void baffle with cold-rim bezel & abyss walls
  const voidBaffle = new THREE.Group();
  const voidRim = new THREE.Mesh(kit.voidRim, matteMat(VOID_RIM, 0.78, 0.22));
  const voidBezel = new THREE.Mesh(kit.voidBezel, voidBezelMat);
  const voidWall = new THREE.Mesh(kit.voidWall, matteMat(VOID_WALL, 0.88, 0.12));
  const voidCore = new THREE.Mesh(kit.voidCore, matteMat(VOID_BLACK, 0.96, 0.02));
  voidRim.frustumCulled = false;
  voidBezel.frustumCulled = false;
  voidWall.frustumCulled = false;
  voidCore.frustumCulled = false;
  voidBaffle.add(voidRim, voidBezel, voidWall, voidCore);
  voidBaffle.frustumCulled = false;
  root.add(voidBaffle);

  // Restrained luminous jewel core with slotted meridian clockwork gimbal + seated pedestal
  const corePedestal = new THREE.Mesh(kit.corePedestal, strutMat);
  corePedestal.frustumCulled = false;
  root.add(corePedestal);

  const coreMat = metalMat(0xd2e8e2, TEAL, 0.52, 0.28, 0.42);
  const core = new THREE.Mesh(kit.coreJewel, coreMat);
  core.frustumCulled = false;
  const gimbalOuterMat = metalMat(OUTER_TEAL, TEAL_DIM, 0.28, 0.34, 0.44);
  const gimbalOuter = new THREE.Mesh(kit.gimbalOuter, gimbalOuterMat);
  gimbalOuter.frustumCulled = false;
  const corePin = new THREE.Mesh(kit.corePin, faultMat);
  corePin.frustumCulled = false;
  gimbalOuter.add(corePin);
  const gimbalInnerMat = metalMat(NACRE, TEAL_DIM, 0.30, 0.32, 0.44);
  const gimbalInner = new THREE.Mesh(kit.gimbalInner, gimbalInnerMat);
  gimbalInner.frustumCulled = false;
  core.add(gimbalOuter);
  core.add(gimbalInner);
  root.add(core);

  // Sleek notched caliper heading arrow starting outside the core bezel
  const heading = new THREE.Group();
  const headingBody = new THREE.Mesh(kit.headingBody, metalMat(0x2d5e64, NACRE, 0.18, 0.36, 0.46));
  const headingTip = new THREE.Mesh(kit.headingTip, metalMat(0xcbe8e2, TEAL, 0.68, 0.32, 0.50));
  headingBody.frustumCulled = false;
  headingTip.frustumCulled = false;
  heading.add(headingBody);
  heading.add(headingTip);
  heading.frustumCulled = false;
  root.add(heading);

  // Beveled telegraph chord with end anchor caps & escapement ticks
  const chord = new THREE.Group();
  chord.name = 'SF_FoldChord';
  const chordCoreMat = metalMat(0xe7e2d6, 0xf4f0e6, 0.60, 0.36, 0.40);
  const chordTrimMat = metalMat(OBSIDIAN, AMBER, 0.10, 0.38, 0.74);
  const chordCore = new THREE.Mesh(kit.chordCore, chordCoreMat);
  const chordFlanks = new THREE.Mesh(kit.chordFlanks, chordTrimMat);
  const chordCapsInst = makeInst(kit.chordCap, chordTrimMat, 2);
  const chordTicksInst = makeInst(kit.chordTick, chordTrimMat, 3);
  chordCore.frustumCulled = false;
  chordFlanks.frustumCulled = false;
  chord.add(chordCore, chordFlanks, chordCapsInst, chordTicksInst);
  chord.visible = false;
  chord.frustumCulled = false;
  root.add(chord);

  // Subtle dark-translucent ribbon lane with twin luminous boundary rails
  const ribbon = new THREE.Group();
  const ribbonLaneMat = new THREE.MeshStandardMaterial({
    color: 0x0c191b,
    emissive: TEAL_DIM,
    emissiveIntensity: 0.24,
    roughness: 0.82,
    metalness: 0.12,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const ribbonRailMat = metalMat(0x284542, TEAL, 0.72, 0.34, 0.60);
  const ribbonLane = new THREE.Mesh(kit.ribbonLane, ribbonLaneMat);
  ribbonLane.position.y = -0.02;
  const ribbonRailInst = makeInst(kit.ribbonRail, ribbonRailMat, 2);
  const ribbonCapInst = makeInst(kit.ribbonCap, ribbonRailMat, 2);
  ribbonLane.frustumCulled = false;
  ribbon.add(ribbonLane, ribbonRailInst, ribbonCapInst);
  ribbon.visible = false;
  ribbon.frustumCulled = false;
  root.add(ribbon);

  // High-segment flat beveled inside-out containment dial at exact FOLD.insideRadius
  const disk = new THREE.Group();
  const diskBody = new THREE.Mesh(kit.diskBody, metalMat(0x12191a, TEAL_DIM, 0.14, 0.42, 0.68));
  const diskTicks = new THREE.Mesh(kit.diskTicks, metalMat(0x28504b, TEAL, 0.62, 0.32, 0.55));
  diskBody.frustumCulled = false;
  diskTicks.frustumCulled = false;
  disk.add(diskBody);
  disk.add(diskTicks);
  disk.visible = false;
  disk.frustumCulled = false;
  root.add(disk);

  // High-segment flat beveled scar dial at exact FOLD.scarRadius
  const scarRing = new THREE.Group();
  const scarBody = new THREE.Mesh(kit.scarBody, metalMat(0x161311, AMBER, 0.10, 0.44, 0.68));
  const scarTicks = new THREE.Mesh(kit.scarTicks, metalMat(0x442812, AMBER, 0.55, 0.34, 0.55));
  scarBody.frustumCulled = false;
  scarTicks.frustumCulled = false;
  scarRing.add(scarBody);
  scarRing.add(scarTicks);
  scarRing.visible = scar;
  scarRing.frustumCulled = false;
  root.add(scarRing);

  const buf = new Float64Array(48);
  const radii = new Float64Array(16);
  const view = {
    scar,
    kit,
    buf,
    radii,
    order: new Array(16),
    sortOuterUpper: (i, j) => {
      const dr = radii[j] - radii[i];
      if (Math.abs(dr) > 1e-4) return dr;
      return buf[j * 3 + 1] - buf[i * 3 + 1];
    },
    used: [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }],
    va: new THREE.Vector3(),
    vb: new THREE.Vector3(),
    outerRailBodyInst,
    outerRailSeamInst,
    outerRailCollarInst,
    outerPostBodyInst,
    outerPostSeamInst,
    innerRailBodyInst,
    innerRailSeamInst,
    innerPostBodyInst,
    innerPostSeamInst,
    strutBodyInst,
    strutSeamInst,
    strutCollarInst,
    faultBody,
    faultSeam,
    faultJawBodyInst,
    faultJawAmberInst,
    outerSocketInst,
    innerSocketInst,
    cassetteBodyInst,
    cassetteSeamInst,
    voidBaffle,
    voidBracketBodyInst,
    voidBracketSeamInst,
    voidBracketCollarInst,
    corePedestal,
    core,
    gimbalOuter,
    gimbalInner,
    heading,
    chord,
    chordCore,
    chordFlanks,
    chordCapsInst,
    chordTicksInst,
    ribbon,
    ribbonLane,
    ribbonRailInst,
    ribbonCapInst,
    disk,
    scarRing,
    outerMat,
    outerSeamMat,
    innerMat,
    innerSeamMat,
    strutMat,
    strutSeamMat,
    faultBodyMat,
    faultMat,
    cassetteBodyMat,
    cassetteSeamMat,
    voidBezelMat,
    gimbalOuterMat,
    gimbalInnerMat,
  };
  // The entity visit precedes world matrices, render-list visibility and instance uploads.
  // A core draw hook would only change the next frame's chord and cage.
  root.userData.updateRuntimeState = live => layoutFold(view, live);
  root.userData.updateRuntimeState(entity);
  return root;
}

export function buildFoldPayloadVisual(entity) {
  const role = entity && entity.data && entity.data.foldAberrant && entity.data.foldAberrant.role;
  const kit = getGeoKit();
  const root = new THREE.Group();
  root.name = role === 'plate' ? 'SF_UnclosedPlate' : 'SF_UnclosedCorner';
  if (role === 'plate') {
    root.add(new THREE.Mesh(kit.plateNacre, metalMat(NACRE, 0x6a7c77, 0.22, 0.34, 0.46)));
    root.add(new THREE.Mesh(kit.plateFrame, metalMat(OBSIDIAN_DARK, TEAL_DIM, 0.06, 0.38, 0.74)));
    root.add(new THREE.Mesh(kit.plateFault, metalMat(0x3a2410, AMBER, 1.25, 0.32, 0.56)));
    root.add(new THREE.Mesh(kit.plateTrim, metalMat(0x284340, TEAL_DIM, 0.52, 0.34, 0.62)));
  } else {
    root.add(new THREE.Mesh(kit.cornerObsidian, metalMat(OUTER_TEAL, OUTER_EMISSIVE, 0.24, 0.36, 0.42)));
    root.add(new THREE.Mesh(kit.cornerPocket, matteMat(VOID_BLACK, 0.92, 0.04)));
    root.add(new THREE.Mesh(kit.cornerNacre, metalMat(NACRE, 0x6a7c77, 0.24, 0.34, 0.48)));
    root.add(new THREE.Mesh(kit.cornerAmber, metalMat(0x6e4018, AMBER, 1.28, 0.32, 0.52)));
    root.add(new THREE.Mesh(kit.cornerTeal, metalMat(OUTER_SEAM, TEAL_DIM, 0.56, 0.32, 0.45)));
  }
  return root;
}
