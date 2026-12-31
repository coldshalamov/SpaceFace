// SpaceFace — Forge Regent crown (PQ-133.07).
//
// The wave-30 Foundry finale bosses the Mirrorjaw core under a WIDER mirror crown (180° vs the
// Foreman's 150° prow arc, src/data/enemies.js `forge_regent`). This module is that crown's
// presentation owner: a weight-bearing forward collar anchored strictly onto the bow half (+X
// local is the nose — src/combat/damage.js normalized-arc convention), carrying a rotating drive
// hub with nine radial yoke spokes, a counter-rotating geared furnace ember race, and nine
// shingled, beveled mirror-armor blades with seated trunnion roots and dark slag-backed rear
// housings so the protected 180° front hemisphere and exposed rear stern read unmistakably.
//
// PURE RENDER-ONLY PRESENTATION: never mutates sim state; reads entity.data.bossDressing
// (stamped by makeEnemySpawnSpec from def.bossDressing) and entity.alive as OBSERVATION only.
// Transform edits stay on position/rotation/scale; shared geometries/materials are tagged
// spacefaceSharedAsset so boundary disposal never frees them.
//
// Lifecycle per docs/visual-assets/VFX_TECHNIQUE_STANDARD.md:
//   build    — plates telescope out of their seated trunnion sockets with stagger and the ember
//              race lights off (ignition);
//   spin     — the collar turns around the nose axis continuously, plates breathe on their
//              seeded radius offset, ember race counter-rotates and pulses (sustained transport —
//              visible even with zero affected bodies);
//   release  — on entity.alive === false the plates shear off their roots, fling outward, tumble
//              and collapse, then the group detaches. An unbind before that (eviction, rebuild,
//              authored swap) detaches immediately; a rebuilt mesh re-acquires the crown on the
//              next update.
//
// Accessibility/pause contract: driven by presentation frame dt (0 under freeze — the crown
// holds its pose), `motionReduce` slows the spin and kills the bob, `flashReduce` caps the ember
// pulse to a steady glow. No per-frame allocations; deterministic seeded plate variation.

import { createMotionMeshBindings, pruneMotionRecords } from './motionMeshBindings.js';
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { recordMountedRootForUnreadyScan } from './pipelineReadiness.js';
import { WORKS_FURNACE_HEAT } from './industrialMaterialFamilies.js';

const CROWN_KIND = 'forge_crown';
const PLATE_COUNT = 9;

// --- proportions, in units of entity.radius (collision radius) ---
const COLLAR_RADIUS_FRAC = 0.62;   // ring centreline radius from the nose axis
const BOW_OFFSET_FRAC = 0.46;      // ring sits over the forward half of the hull (+X)
const PLATE_LEN_FRAC = 0.36;       // nominal plate radial height
const PLATE_WIDTH_FRAC = 0.22;     // nominal plate tangential datum
const PLATE_THICK_FRAC = 0.055;    // nominal plate thickness datum
const RAKE_RAD = 0.52;             // face normal tilts from +X toward radial-out — flared crown
const RAKE_SIN = Math.sin(RAKE_RAD);
const RAKE_COS = Math.cos(RAKE_RAD);
const PLATE_ROOT_Y_PHYS = -0.215;  // hinge trunnion pin local Y in entity-radius units
const SEAT_SLIDE_FRAC = 0.012;     // ignition radial travel out of spoke root socket

// --- choreography (seconds / rad·s⁻¹) ---
const BUILD_S = 1.15;
const PLATE_STAGGER_S = 0.55;      // spread across all plates inside the build window
const PLATE_GROW_S = 0.55;
const SPIN_RATE = 0.55;
const SPIN_RATE_REDUCED = 0.14;
const COUNTER_RING_RATE = -0.21;   // the ember race counter-rotates — machinery, not a halo
const BOB_AMP_WU = 0.35;           // restrained breathing — keeps shingled seams locked under motion
const BOB_RATE = 1.3;
const EMBER_HOT = 1.25;
const EMBER_PULSE = 0.45;
const EMBER_PULSE_RATE = 2.1;
const RELEASE_S = 0.6;
const RELEASE_FLING_WU = 30;       // outward radial velocity at release
const RELEASE_TUMBLE_MAX = 6.5;    // per-plate tumble rad/s, seeded

let _shared = null;

function ensureUv(geo) {
  if (!geo.getAttribute('uv')) {
    const pos = geo.getAttribute('position');
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos ? pos.count : 0) * 2), 2));
  }
  return geo;
}

function toPart(geo, flat = true) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  ensureUv(g);
  if (flat) g.computeVertexNormals();
  return g;
}

function mergeParts(parts) {
  const merged = mergeCompatibleGeometries(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) throw new Error('forgeRegentCrown: failed to merge compatible geometry parts');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  merged.userData.spacefaceSharedAsset = true;
  return merged;
}

// Revolved ring profile around the local +X (nose) axis.
// Points are [radius, x] pairs forming a closed cross-section (CCW for outward normals).
function latheAroundX(profile, segments = 36, flat = true) {
  const pts = profile.map(([r, x]) => new THREE.Vector2(Math.max(0.0005, r), x));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.rotateZ(-Math.PI / 2); // Lathe +Y -> +X nose axis
  return toPart(geo, flat);
}

// 8-vertex quad-sided loft between two quad rings. Each quad's triangle winding is verified
// against the hexahedron centroid so outward normals hold regardless of reflection or axis sign.
function loftHexahedron(b, t) {
  const faces = [
    [b[0], b[1], b[2], b[3]],
    [t[0], t[1], t[2], t[3]],
    [b[0], b[1], t[1], t[0]],
    [b[1], b[2], t[2], t[1]],
    [b[2], b[3], t[3], t[2]],
    [b[3], b[0], t[0], t[3]],
  ];
  let cx = 0; let cy = 0; let cz = 0;
  for (let i = 0; i < 4; i++) {
    cx += b[i][0] + t[i][0];
    cy += b[i][1] + t[i][1];
    cz += b[i][2] + t[i][2];
  }
  cx *= 0.125; cy *= 0.125; cz *= 0.125;
  const verts = new Float32Array(faces.length * 6 * 3);
  let k = 0;
  for (let f = 0; f < faces.length; f++) {
    const q = faces[f];
    const ux = q[1][0] - q[0][0]; const uy = q[1][1] - q[0][1]; const uz = q[1][2] - q[0][2];
    const vx = q[2][0] - q[0][0]; const vy = q[2][1] - q[0][1]; const vz = q[2][2] - q[0][2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const fx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) * 0.25 - cx;
    const fy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) * 0.25 - cy;
    const fz = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) * 0.25 - cz;
    const tris = (nx * fx + ny * fy + nz * fz) >= 0
      ? [q[0], q[1], q[2], q[0], q[2], q[3]]
      : [q[0], q[2], q[1], q[0], q[3], q[2]];
    for (let i = 0; i < tris.length; i++) {
      verts[k++] = tris[i][0];
      verts[k++] = tris[i][1];
      verts[k++] = tris[i][2];
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(faces.length * 6 * 2), 2));
  geo.computeVertexNormals();
  return geo;
}

function boxPart(sx, sy, sz, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (tx || ty || tz) g.translate(tx, ty, tz);
  return toPart(g, true);
}

function cylXPart(rTop, rBot, len, segs, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, flat = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  g.rotateZ(-Math.PI / 2); // cylinder Y -> X axis
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (tx || ty || tz) g.translate(tx, ty, tz);
  return toPart(g, flat);
}

function cylZPart(rTop, rBot, len, segs, tx = 0, ty = 0, tz = 0, flat = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  g.rotateX(Math.PI / 2); // cylinder Y -> Z axis (tangential trunnion pin)
  if (tx || ty || tz) g.translate(tx, ty, tz);
  return toPart(g, flat);
}

// Helper to scale a geometry from physical entity-radius units into plate local normalized units
// (so plate.scale.set(radiusWu * PLATE_THICK_FRAC, radiusWu * PLATE_LEN_FRAC, radiusWu * PLATE_WIDTH_FRAC)
// restores exact undistorted physical proportions and normals).
function physToPlateLocal(geo) {
  geo.scale(1 / PLATE_THICK_FRAC, 1 / PLATE_LEN_FRAC, 1 / PLATE_WIDTH_FRAC);
  return geo;
}

// Builds a plate cross-section band in physical units (x: normal/+forward, y: radial/+out, z: tangential).
// Each band runs from y0 to y1 with half-width hw0->hw1, shingle skew skewZ*z on x, and front/back x offsets.
function plateBand(y0, y1, hw0, hw1, xBack0, xFront0, xBack1, xFront1, skew0, skew1) {
  const b = [
    [xBack0 + skew0, y0, -hw0],
    [xFront0 + skew0, y0, -hw0],
    [xFront0 - skew0, y0, hw0],
    [xBack0 - skew0, y0, hw0],
  ];
  const t = [
    [xBack1 + skew1, y1, -hw1],
    [xFront1 + skew1, y1, -hw1],
    [xFront1 - skew1, y1, hw1],
    [xBack1 - skew1, y1, hw1],
  ];
  return loftHexahedron(b, t);
}

// Build a faceted front mirror face with subtle central ridge for strong bow-hemisphere specular bands.
function plateMirrorFacet(y0, y1, hw0, hw1, xBase0, xBase1, xRidge0, xRidge1, skew0, skew1) {
  const zMid = 0;
  // Two half-slabs joined along a crisp central dihedral ridge; back face sealed just inside backing.
  const left = loftHexahedron(
    [
      [xBase0 + skew0, y0, -hw0],
      [xBase0 + skew0 + 0.008, y0, -hw0],
      [xRidge0, y0, zMid],
      [xBase0, y0, zMid],
    ],
    [
      [xBase1 + skew1, y1, -hw1],
      [xBase1 + skew1 + 0.008, y1, -hw1],
      [xRidge1, y1, zMid],
      [xBase1, y1, zMid],
    ],
  );
  const right = loftHexahedron(
    [
      [xBase0, y0, zMid],
      [xRidge0, y0, zMid],
      [xBase0 - skew0 + 0.008, y0, hw0],
      [xBase0 - skew0, y0, hw0],
    ],
    [
      [xBase1, y1, zMid],
      [xRidge1, y1, zMid],
      [xBase1 - skew1 + 0.008, y1, hw1],
      [xBase1 - skew1, y1, hw1],
    ],
  );
  return [left, right];
}

// Build the stationary bow collar chassis, hull-anchor truss struts, and swept 180° shoulder cowls.
// Local to `group` (at x_hull = +0.46 R). All geometry stays strictly on gx >= -0.44 R (x_hull >= +0.02 R)
// so the entire rear half of the hull stays starkly bare and exposed.
function buildChassisGeometries() {
  const dark = [];
  const steel = [];
  const brass = [];

  // Main stationary bearing housing collar (r_in = 0.362, r_out = 0.432, gx = -0.250..-0.166)
  // Widened bore clears real ashline_lode GunBarrel (r=0.344 R) and MuzzleBrake corner (r=0.356 R).
  dark.push(latheAroundX([
    [0.362, -0.250], [0.415, -0.250], [0.432, -0.232], [0.432, -0.178],
    [0.418, -0.166], [0.376, -0.166], [0.362, -0.180], [0.362, -0.250],
  ], 36, false));

  // Front machined bearing race shoulder flange sitting flush against the rotating hub gap
  steel.push(latheAroundX([
    [0.368, -0.168], [0.402, -0.168], [0.408, -0.158], [0.408, -0.146],
    [0.376, -0.146], [0.368, -0.158], [0.368, -0.168],
  ], 36, false));

  // Rear riveted flange rim on the stationary housing
  steel.push(latheAroundX([
    [0.362, -0.264], [0.418, -0.264], [0.428, -0.250], [0.362, -0.250], [0.362, -0.264],
  ], 36, false));

  // Brass escapement reference band around stationary housing exterior (rear-facing readout)
  brass.push(latheAroundX([
    [0.428, -0.220], [0.438, -0.218], [0.438, -0.200], [0.428, -0.198], [0.428, -0.220],
  ], 36, false));

  // 12 radial clamping gussets/bolt ribs around the stationary collar exterior
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rib = boxPart(0.088, 0.036, 0.022, -0.212, 0.422, 0);
    rib.rotateX(a);
    steel.push(rib);
    const bolt = cylXPart(0.010, 0.010, 0.020, 8, -0.262, 0.378, 0, 0, 0, 0, true);
    bolt.rotateX(a + Math.PI / 12);
    brass.push(bolt);
  }

  // Swept bow-anchor struts gripping the real ashline_lode.glb forward hull
  // (scaled bounds: |Z| <= 0.428 R max / ~0.275 R at bow, Y in [-0.074 R, +0.239 R], x_hull = 0..0.871 R).
  // Struts run from collar (gx = -0.23) aft to gx = -0.435 (x_hull = +0.025 R, zero aft overhang).
  const strutSpecs = [
    // [y0, z0, h0, w0] at collar (gx=-0.220), [y1, z1, h1, w1] seated on hull pad (gx=-0.435)
    // Collar roots seat cleanly inside the widened [0.362, 0.432] housing annulus.
    // Port flank heavy beam
    { y0: 0.03, z0: 0.400, h0: 0.11, w0: 0.075, y1: 0.05, z1: 0.255, h1: 0.09, w1: 0.095 },
    // Starboard flank heavy beam
    { y0: 0.03, z0: -0.400, h0: 0.11, w0: 0.075, y1: 0.05, z1: -0.255, h1: 0.09, w1: 0.095 },
    // Dorsal deck spine strut (widened aft saddle receives both upper A-frame torsion braces)
    { y0: 0.396, z0: 0.0, h0: 0.068, w0: 0.125, y1: 0.165, z1: 0.0, h1: 0.068, w1: 0.155, padSx: 0.040, padSy: 0.086, padSz: 0.184 },
    // Ventral keel brace strut
    { y0: -0.396, z0: 0.0, h0: 0.068, w0: 0.125, y1: -0.052, z1: 0.0, h1: 0.062, w1: 0.145 },
    // 2 lower diagonal box-section torsion braces tying the ring corners onto the lower hull shoulders.
    { y0: -0.265, z0: 0.295, h0: 0.048, w0: 0.048, y1: -0.035, z1: 0.225, h1: 0.044, w1: 0.050 },
    { y0: -0.265, z0: -0.295, h0: 0.048, w0: 0.048, y1: -0.035, z1: -0.225, h1: 0.044, w1: 0.050 },
  ];
  for (const s of strutSpecs) {
    const b = [
      [-0.220, s.y0 - s.h0 / 2, s.z0 - s.w0 / 2],
      [-0.220, s.y0 + s.h0 / 2, s.z0 - s.w0 / 2],
      [-0.220, s.y0 + s.h0 / 2, s.z0 + s.w0 / 2],
      [-0.220, s.y0 - s.h0 / 2, s.z0 + s.w0 / 2],
    ];
    const t = [
      [-0.435, s.y1 - s.h1 / 2, s.z1 - s.w1 / 2],
      [-0.435, s.y1 + s.h1 / 2, s.z1 - s.w1 / 2],
      [-0.435, s.y1 + s.h1 / 2, s.z1 + s.w1 / 2],
      [-0.435, s.y1 - s.h1 / 2, s.z1 + s.w1 / 2],
    ];
    dark.push(loftHexahedron(b, t));
    // Machined hull clamping pad at the aft seating face (x_hull ~ +0.8 WU)
    steel.push(boxPart(s.padSx || 0.034, s.padSy || s.h1 * 1.18, s.padSz || s.w1 * 1.16, -0.430, s.y1, s.z1));
  }

  // 2 upper diagonal A-frame torsion braces: forward ends embed into radial steel collar lugs
  // anchored inside the stationary bearing housing & rear flange (r in [0.366, 0.430], gx in [-0.268, -0.218]);
  // aft ends embed strictly inside the dorsal spine strut & saddle (gx in [-0.450, -0.410],
  // y in [0.122, 0.208], |z| <= 0.092), clearing GunJacket (x_hull [-0.047, 0.171], y [0.151, 0.207],
  // |z| [0.244, 0.300]) by +0.055 R vertically and +0.007 R laterally at gx = -0.289 (zero gap, no floating).
  const braceY0 = 0.318;
  const braceZ0 = 0.250;
  const braceR0 = Math.hypot(braceY0, braceZ0);
  const braceAngle = Math.atan2(braceZ0, braceY0);
  const braceCos = braceY0 / braceR0;
  const braceSin = braceZ0 / braceR0;
  const braceY1 = 0.160;
  const braceZ1 = 0.036;
  const braceHr = 0.018;
  const braceHt = 0.022;
  const braceHh = 0.020;
  const braceHw = 0.020;
  for (const side of [-1, 1]) {
    // Radial steel collar lug straddling rear flange (-0.264..-0.250) and dark collar (-0.250..-0.166).
    // Corners reach r_max = hypot(0.430, 0.029) = 0.4310 < 0.432 and r_min = 0.366 > 0.362 bore.
    const lug = boxPart(0.050, 0.064, 0.058, -0.243, 0.398, 0);
    lug.rotateX(side * braceAngle);
    steel.push(lug);

    const yc = braceY0;
    const zc = side * braceZ0;
    const uRy = braceCos;
    const uRz = side * braceSin;
    const uPy = -side * braceSin;
    const uPz = braceCos;
    const b = [
      [-0.256, yc - braceHr * uRy - braceHt * uPy, zc - braceHr * uRz - braceHt * uPz],
      [-0.256, yc + braceHr * uRy - braceHt * uPy, zc + braceHr * uRz - braceHt * uPz],
      [-0.256, yc + braceHr * uRy + braceHt * uPy, zc + braceHr * uRz + braceHt * uPz],
      [-0.256, yc - braceHr * uRy + braceHt * uPy, zc - braceHr * uRz + braceHt * uPz],
    ];
    const zAft = side * braceZ1;
    const t = [
      [-0.435, braceY1 - braceHh, zAft - braceHw],
      [-0.435, braceY1 + braceHh, zAft - braceHw],
      [-0.435, braceY1 + braceHh, zAft + braceHw],
      [-0.435, braceY1 - braceHh, zAft + braceHw],
    ];
    dark.push(loftHexahedron(b, t));
  }

  // Twin swept 180° shoulder blast cowls along port & starboard flanks — immediately readable
  // from top-down Helios view as a weight-bearing forward shield yoke framing the crown.
  for (const side of [-1, 1]) {
    dark.push(loftHexahedron(
      [
        [-0.172, -0.09, side * 0.415],
        [-0.172, 0.145, side * 0.415],
        [-0.172, 0.130, side * 0.495],
        [-0.172, -0.075, side * 0.495],
      ],
      [
        [-0.375, -0.04, side * 0.270],
        [-0.375, 0.115, side * 0.270],
        [-0.375, 0.102, side * 0.360],
        [-0.375, -0.028, side * 0.360],
      ],
    ));
    // Bright machined edge trim bar along top of each flank cowl so Helios catches the yoke lines
    steel.push(loftHexahedron(
      [
        [-0.168, 0.140, side * 0.420],
        [-0.168, 0.158, side * 0.420],
        [-0.168, 0.144, side * 0.492],
        [-0.168, 0.126, side * 0.492],
      ],
      [
        [-0.370, 0.110, side * 0.274],
        [-0.370, 0.128, side * 0.274],
        [-0.370, 0.115, side * 0.354],
        [-0.370, 0.097, side * 0.354],
      ],
    ));
  }

  return {
    darkGeo: mergeParts(dark),
    steelGeo: mergeParts(steel),
    brassGeo: mergeParts(brass),
  };
}

// Rotating drive hub collar + 9 radial load-bearing yoke spokes with forked clevis root sockets
// meeting every crown plate's hinge trunnion pin at (gx = -0.124, r = 0.443).
function buildHubGeometries() {
  const steel = [];
  const dark = [];
  const brass = [];

  // Hollow stepped drive collar (r_in = 0.370 clears GunBarrel 0.344 R and MuzzleBrake 0.356 R;
  // r_out = 0.422, gx = -0.158..-0.090)
  steel.push(latheAroundX([
    [0.370, -0.158], [0.402, -0.158], [0.422, -0.144], [0.422, -0.104],
    [0.404, -0.090], [0.376, -0.090], [0.370, -0.104], [0.370, -0.158],
  ], 36, false));

  // Inner dark recessed liner sleeve inside the bearing bore
  dark.push(latheAroundX([
    [0.360, -0.152], [0.372, -0.152], [0.372, -0.096], [0.360, -0.096], [0.360, -0.152],
  ], 36, false));

  // Forward brass bearing lip facing the counter-rotating ember race
  brass.push(latheAroundX([
    [0.368, -0.090], [0.398, -0.090], [0.398, -0.078], [0.372, -0.078], [0.368, -0.090],
  ], 36, false));

  // 9 radial load-bearing yoke spokes + forked clevis cheeks aligned exactly with PLATE_COUNT pivots
  for (let i = 0; i < PLATE_COUNT; i++) {
    const a = (i / PLATE_COUNT) * Math.PI * 2;

    // Tapered structural spoke body bridging collar (r=0.382) straight out to root socket (r=0.456)
    const spoke = loftHexahedron(
      [
        [-0.154, 0.378, -0.064],
        [-0.094, 0.378, -0.064],
        [-0.094, 0.378, 0.064],
        [-0.154, 0.378, 0.064],
      ],
      [
        [-0.148, 0.452, -0.056],
        [-0.098, 0.452, -0.056],
        [-0.098, 0.452, 0.056],
        [-0.148, 0.452, 0.056],
      ],
    );
    spoke.rotateX(a);
    dark.push(spoke);

    // Dual forged steel clevis ear cheeks straddling the plate's central root yoke at z = +-0.044
    for (const side of [-1, 1]) {
      const ear = boxPart(0.058, 0.074, 0.022, -0.124, 0.436, side * 0.046, 0, 0, -0.26);
      ear.rotateX(a);
      steel.push(ear);

      // Brass trunnion end-cap nut on each clevis cheek
      const cap = cylZPart(0.015, 0.015, 0.016, 10, -0.124, 0.443, side * 0.060, true);
      cap.rotateX(a);
      brass.push(cap);
    }

    // Center-spoke gusset plate bracing the aft face of each spoke
    const gusset = boxPart(0.036, 0.064, 0.020, -0.152, 0.412, 0, 0, 0, -0.18);
    gusset.rotateX(a);
    steel.push(gusset);
  }

  return {
    steelGeo: mergeParts(steel),
    darkGeo: mergeParts(dark),
    brassGeo: mergeParts(brass),
  };
}

// Counter-rotating furnace ember race seated cleanly inside the crown throat (r = 0.375..0.460,
// gx = -0.052..+0.028): recessed luminous furnace ring inside a machined dark C-channel housing
// with 36 clockwork escapement gear teeth and 18 riveted clamp blocks.
function buildEmberRaceGeometries() {
  const ember = [];
  const dark = [];
  const steel = [];
  const brass = [];

  // Slim stepped recessed luminous core (no fat round pool-noodle torus)
  ember.push(latheAroundX([
    [0.394, -0.034], [0.432, -0.034], [0.438, -0.014], [0.438, 0.008],
    [0.422, 0.018], [0.396, 0.018], [0.388, -0.006], [0.394, -0.034],
  ], 36, false));

  // Heavy dark containment casing cradling the aft, inner, and outer walls of the ember track
  // so rear views see machined iron shrouding instead of an unshielded glowing doughnut.
  dark.push(latheAroundX([
    [0.368, -0.056], [0.446, -0.056], [0.452, -0.038], [0.446, -0.032],
    [0.388, -0.032], [0.382, 0.024], [0.368, 0.024], [0.368, -0.056],
  ], 36, false));
  // Thin outer containment bezel rim framing the ember face
  dark.push(latheAroundX([
    [0.432, -0.032], [0.452, -0.032], [0.456, 0.012], [0.442, 0.026],
    [0.426, 0.026], [0.426, 0.012], [0.436, 0.006], [0.432, -0.032],
  ], 36, false));

  // 36 crisp clockwork escapement gear teeth ringing the outer race shoulder
  const TOOTH_COUNT = 36;
  for (let i = 0; i < TOOTH_COUNT; i++) {
    const a = (i / TOOTH_COUNT) * Math.PI * 2;
    const tooth = boxPart(0.032, 0.022, 0.022, -0.022, 0.458, 0);
    tooth.rotateX(a);
    dark.push(tooth);
  }

  // 18 machined bridge clamps & brass escapement index ticks spanning across the ember channel
  // — turns the continuous glow into crisp industrial furnace slits.
  const CLAMP_COUNT = 18;
  for (let i = 0; i < CLAMP_COUNT; i++) {
    const a = (i / CLAMP_COUNT) * Math.PI * 2;
    const heavy = (i % 2 === 0);
    const clamp = boxPart(
      0.016,
      0.068,
      heavy ? 0.026 : 0.012,
      0.020,
      0.412,
      0,
    );
    clamp.rotateX(a);
    steel.push(clamp);
    if (heavy) {
      const tick = boxPart(0.012, 0.022, 0.014, 0.030, 0.440, 0);
      tick.rotateX(a);
      brass.push(tick);
      const innerBolt = cylXPart(0.008, 0.008, 0.014, 6, 0.028, 0.376, 0, 0, 0, 0, true);
      innerBolt.rotateX(a);
      brass.push(innerBolt);
    }
  }

  // Front machined steel inner retaining lip
  steel.push(latheAroundX([
    [0.370, 0.022], [0.398, 0.022], [0.398, 0.030], [0.370, 0.030], [0.370, 0.022],
  ], 36, false));

  return {
    emberGeo: mergeParts(ember),
    darkGeo: mergeParts(dark),
    steelGeo: mergeParts(steel),
    brassGeo: mergeParts(brass),
  };
}

// Builds the sculpted overlapping mirror-armor crown blade geometries (normalized to plate local
// space so plate.scale.set(sx, sy, sz) restores exact undistorted physical dimensions).
//
// Shingle contract: leading edge (+Z) steps forward (+X), trailing edge (-Z) steps aft (-X),
// and the outer crown fans wide enough to overlap neighbors cleanly (~7% overlap) with zero
// Z-fighting because neighboring leading/trailing faces are axially separated by ~0.044 R.
function buildPlateGeometries() {
  const mirror = [];
  const backing = [];
  const trim = [];
  const seam = [];

  // Radial stations inside nominal [-0.18, +0.18] blade height (y0..y1)
  // Tangent chord pitches at r=0.464/0.620/0.776 are 0.317 / 0.424 / 0.531 R.
  const yBot = -0.180;
  const yMid = 0.068;
  const yTop = 0.172;
  const yCrest = 0.186;

  // Half-widths: generous overlap from root through outer crest so even at opposing max radial
  // bob (+-0.35 WU) and oblique bow/rear views, zero pie-slice daylight gap opens between shingles.
  // Tangent chord pitches at r=0.464/0.620/0.776 are 0.317 / 0.424 / 0.531 R.
  const hwBot = 0.178;
  const hwMid = 0.264;
  const hwTop = 0.312;

  // Shingle axial offset across half-width: plateBand adds +skew at -Z, -skew at +Z.
  // Leading (-Z) steps forward (+X), trailing (+Z) steps aft (-X); 2*skew >= plate edge thickness
  // keeps adjacent shingles cleanly layered with zero Z-fighting and minimal oblique slot.
  const skewBot = 0.015;
  const skewMid = 0.019;
  const skewTop = 0.022;

  // Forward cupped beak lip along the upper section (yMid..yTop)
  const cupTop = 0.044;

  // --- Forward specular mirror armor facets (ONLY forward/+X side so rear stays dark iron) ---
  mirror.push(...plateMirrorFacet(
    // Leave a narrow expansion cut exposing the slag bed between the
    // two polished facets. The cupped outer rim reads as a separate tooth.
    yBot + 0.008, yMid - 0.015,
    hwBot * 0.93, (hwMid - 0.005) * 0.93,
    0.007, 0.011,
    0.030, 0.038,
    skewBot * 0.88, skewMid * 0.88,
  ));
  mirror.push(...plateMirrorFacet(
    yMid, yTop - 0.008,
    hwMid * 0.93, hwTop * 0.93,
    0.011, 0.011 + cupTop,
    0.038, 0.036 + cupTop,
    skewMid * 0.88, skewTop * 0.88,
  ));

  // --- Heavy dark ribbed slag-backed rear housing (100% covers -X stern face) ---
  backing.push(plateBand(
    yBot, yMid,
    hwBot, hwMid,
    -0.018, 0.006,
    -0.020, 0.009,
    skewBot, skewMid,
  ));
  backing.push(plateBand(
    yMid, yTop,
    hwMid, hwTop,
    -0.020, 0.009,
    -0.014 + cupTop * 0.55, 0.009 + cupTop,
    skewMid, skewTop,
  ));
  // Heavy central aft keel spine + twin diagonal stiffening ribs on the rear face
  backing.push(plateBand(
    yBot + 0.012, yTop - 0.014,
    0.028, 0.042,
    -0.048, -0.020,
    -0.042 + cupTop * 0.35, -0.014 + cupTop * 0.55,
    0, 0,
  ));
  for (const side of [-1, 1]) {
    const rib = loftHexahedron(
      [
        [-0.042 + skewBot * 0.25 * (-side), yBot + 0.028, side * 0.048 - 0.015],
        [-0.018 + skewBot * 0.25 * (-side), yBot + 0.028, side * 0.048 - 0.015],
        [-0.018 + skewBot * 0.25 * (-side), yBot + 0.028, side * 0.048 + 0.015],
        [-0.042 + skewBot * 0.25 * (-side), yBot + 0.028, side * 0.048 + 0.015],
      ],
      [
        [-0.036 + cupTop * 0.25 + skewTop * 0.45 * (-side), yTop - 0.026, side * 0.165 - 0.016],
        [-0.010 + cupTop * 0.45 + skewTop * 0.45 * (-side), yTop - 0.026, side * 0.165 - 0.016],
        [-0.010 + cupTop * 0.45 + skewTop * 0.45 * (-side), yTop - 0.026, side * 0.165 + 0.016],
        [-0.036 + cupTop * 0.25 + skewTop * 0.45 * (-side), yTop - 0.026, side * 0.165 + 0.016],
      ],
    );
    backing.push(rib);
  }
  // Horizontal rear cross-brace stiffener near mid-height
  backing.push(plateBand(
    -0.018, 0.016,
    hwMid * 0.72, hwMid * 0.76,
    -0.040, -0.020,
    -0.040, -0.020,
    skewMid * 0.55, skewMid * 0.58,
  ));

  // Seated mirror root yoke bracket plunging radially inward into the hub spoke's forked clevis
  // (y = -0.244, x = -0.022 maps to gx = -0.140, r = 0.419 — cleanly seated between hub clevis ears!)
  backing.push(loftHexahedron(
    [
      [-0.044, -0.242, -0.030],
      [-0.002, -0.242, -0.030],
      [-0.002, -0.242, 0.030],
      [-0.044, -0.242, 0.030],
    ],
    [
      [-0.032, yBot + 0.036, -0.088],
      [0.010, yBot + 0.036, -0.088],
      [0.010, yBot + 0.036, 0.088],
      [-0.032, yBot + 0.036, 0.088],
    ],
  ));

  // --- Machined steel perimeter cheeks, bezel frame & hinge trunnion pin ---
  for (const side of [-1, 1]) {
    // Lower + upper armored side edge cheek plates protecting shingle lap edges
    const zB = side * (hwBot * 0.94);
    const zM = side * (hwMid * 0.95);
    const zT = side * (hwTop * 0.95);
    const sB = skewBot * (-side);
    const sM = skewMid * (-side);
    const sT = skewTop * (-side);
    trim.push(loftHexahedron(
      [
        [-0.026 + sB, yBot, zB - 0.014],
        [0.015 + sB, yBot, zB - 0.014],
        [0.015 + sB, yBot, zB + 0.014],
        [-0.026 + sB, yBot, zB + 0.014],
      ],
      [
        [-0.028 + sM, yMid, zM - 0.015],
        [0.018 + sM, yMid, zM - 0.015],
        [0.018 + sM, yMid, zM + 0.015],
        [-0.028 + sM, yMid, zM + 0.015],
      ],
    ));
    trim.push(loftHexahedron(
      [
        [-0.028 + sM, yMid, zM - 0.015],
        [0.018 + sM, yMid, zM - 0.015],
        [0.018 + sM, yMid, zM + 0.015],
        [-0.028 + sM, yMid, zM + 0.015],
      ],
      [
        [-0.018 + cupTop * 0.55 + sT, yTop, zT - 0.016],
        [0.018 + cupTop + sT, yTop, zT - 0.016],
        [0.018 + cupTop + sT, yTop, zT + 0.016],
        [-0.018 + cupTop * 0.55 + sT, yTop, zT + 0.016],
      ],
    ));
  }

  // Root collar clamping bar + steel cylindrical hinge trunnion pin seated at spoke clevis
  trim.push(boxPart(0.036, 0.028, hwBot * 1.48, -0.008, yBot + 0.010, 0));
  trim.push(cylZPart(0.014, 0.014, 0.118, 12, -0.020, -0.215, 0, false));
  // Lower riveted anchor bolts flanking root yoke
  for (const side of [-1, 1]) {
    trim.push(cylXPart(0.010, 0.010, 0.026, 8, 0.012, yBot + 0.028, side * 0.072, 0, 0, 0, true));
  }

  // Notched outer crest visor hood shading the recessed ember seam from the rear (-X)
  backing.push(plateBand(
    yTop - 0.002, yCrest,
    hwTop, hwTop * 0.96,
    -0.016 + cupTop * 0.55, 0.004 + cupTop,
    -0.012 + cupTop * 0.65, 0.006 + cupTop,
    skewTop, skewTop * 0.96,
  ));
  // Three small steel bezel retaining clips gripping across the outer crest ember slot
  for (const zf of [-0.62, 0, 0.62]) {
    const zPos = zf * hwTop * 0.85;
    const xSk = skewTop * (-zf * 0.85);
    trim.push(boxPart(0.028, 0.020, 0.022, 0.016 + cupTop + xSk, yTop + 0.004, zPos));
  }

  // --- Restrained recessed hot seam lip housed inside the outer crest bezel (forward side only) ---
  seam.push(plateBand(
    yTop - 0.003, yTop + 0.010,
    hwTop * 0.80, hwTop * 0.78,
    0.006 + cupTop, 0.024 + cupTop,
    0.006 + cupTop, 0.022 + cupTop,
    skewTop * 0.80, skewTop * 0.78,
  ));

  return {
    mirrorGeo: mergeParts(mirror.map((g) => physToPlateLocal(toPart(g, true)))),
    backingGeo: mergeParts(backing.map((g) => physToPlateLocal(toPart(g, true)))),
    trimGeo: mergeParts(trim.map((g) => physToPlateLocal(toPart(g, true)))),
    seamGeo: mergeParts(seam.map((g) => physToPlateLocal(toPart(g, true)))),
  };
}

function sharedAssets() {
  if (_shared) return _shared;
  const chassis = buildChassisGeometries();
  const hub = buildHubGeometries();
  const race = buildEmberRaceGeometries();
  const plate = buildPlateGeometries();

  // Bright cool mirror-steel for the 180° protected forward faces: catches specular glints while
  // staying clearly bright under both Helios lighting and neutral studio rigs (no dark crush).
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0xd6e0ea, metalness: 0.62, roughness: 0.25,
  });
  // Mid machined gunmetal for spokes, bearing flanges, clevis ears, shingle cheeks & clamps.
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x6f7c88, metalness: 0.64, roughness: 0.40,
  });
  // Dark matte-satin structural iron for bow chassis, struts, rear slag backing & gear casing.
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1d232b, metalness: 0.42, roughness: 0.72,
  });
  // Restrained Foundry clockwork brass accent for escapement ticks, bearing lips & bolts.
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb28b4f, metalness: 0.60, roughness: 0.44,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x241006,
    emissive: new THREE.Color(WORKS_FURNACE_HEAT.emberHex),
    emissiveIntensity: WORKS_FURNACE_HEAT.darkIntensity,
    metalness: 0.36, roughness: 0.48,
  });

  const sharedList = [
    chassis.darkGeo, chassis.steelGeo, chassis.brassGeo,
    hub.steelGeo, hub.darkGeo, hub.brassGeo,
    race.emberGeo, race.darkGeo, race.steelGeo, race.brassGeo,
    plate.mirrorGeo, plate.backingGeo, plate.trimGeo, plate.seamGeo,
    plateMat, steelMat, darkMat, brassMat, emberMat,
  ];
  for (const res of sharedList) {
    res.userData.spacefaceSharedAsset = true;
  }
  _shared = { chassis, hub, race, plate, plateMat, steelMat, darkMat, brassMat, emberMat };
  return _shared;
}

// Deterministic per-plate hash — cosmetic variation only, never consumes sim RNG.
function plateSeed(i, salt) {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function makeStaticMesh(geo, mat, name) {
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.userData.spacefaceSharedAsset = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function buildCrownGroup(radiusWu) {
  const shared = sharedAssets();
  const group = new THREE.Group();
  const bowOffsetWu = radiusWu * BOW_OFFSET_FRAC;
  group.name = 'forge_regent_crown';
  group.position.set(bowOffsetWu, 0, 0);

  // Stationary weight-bearing bow collar chassis + hull-anchor struts + swept 180° shoulder cowls.
  const chassis = new THREE.Group();
  chassis.name = 'forge_regent_crown_chassis';
  chassis.scale.set(radiusWu, radiusWu, radiusWu);
  chassis.add(makeStaticMesh(shared.chassis.darkGeo, shared.darkMat));
  chassis.add(makeStaticMesh(shared.chassis.steelGeo, shared.steelMat));
  chassis.add(makeStaticMesh(shared.chassis.brassGeo, shared.brassMat));
  group.add(chassis);

  const spinner = new THREE.Group();
  spinner.name = 'forge_regent_crown_spinner';
  group.add(spinner);

  // Rotating machined drive hub collar + 9 radial yoke spokes with forked clevis root sockets.
  const hub = makeStaticMesh(shared.hub.steelGeo, shared.steelMat, 'forge_regent_crown_hub');
  hub.scale.set(radiusWu, radiusWu, radiusWu);
  hub.add(makeStaticMesh(shared.hub.darkGeo, shared.darkMat));
  hub.add(makeStaticMesh(shared.hub.brassGeo, shared.brassMat));
  spinner.add(hub);

  const collarR = radiusWu * COLLAR_RADIUS_FRAC;
  const seatSlideWu = radiusWu * SEAT_SLIDE_FRAC;
  const rootCompXWu = radiusWu * PLATE_ROOT_Y_PHYS * RAKE_SIN;
  const rootCompYWu = radiusWu * PLATE_ROOT_Y_PHYS * RAKE_COS;
  const initScaleY = 0.0001;
  // All four finishes travel on the same nine trunnions. Share the pose
  // buffer even during release, when each plate has its own tumble.
  const layers = [];
  function layer(geometry, material, name) {
    const mesh = new THREE.InstancedMesh(geometry, material, layers.length ? 0 : PLATE_COUNT);
    mesh.name = 'forge_regent_crown_' + name;
    if (layers.length) {
      mesh.instanceMatrix = layers[0].instanceMatrix;
      mesh.count = PLATE_COUNT;
    } else mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Cover the raked plate and the full throw, even on a paused death frame.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(),
      radiusWu * 1.3 + BOB_AMP_WU + RELEASE_FLING_WU * RELEASE_S * RELEASE_S);
    spinner.add(mesh);
    layers.push(mesh);
  }
  layer(shared.plate.mirrorGeo, shared.plateMat, 'plate');
  layer(shared.plate.backingGeo, shared.darkMat, 'backing');
  layer(shared.plate.trimGeo, shared.steelMat, 'trim');
  layer(shared.plate.seamGeo, shared.emberMat, 'seam');
  const plates = [];
  for (let i = 0; i < PLATE_COUNT; i++) {
    const pivot = new THREE.Matrix4().makeRotationX((i / PLATE_COUNT) * Math.PI * 2);
    const plate = new THREE.Object3D();
    const sx = radiusWu * PLATE_THICK_FRAC;
    const sy = radiusWu * PLATE_LEN_FRAC;
    const sz = radiusWu * PLATE_WIDTH_FRAC;
    plate.scale.set(sx, sy * initScaleY, sz);
    plate.position.set(
      (1 - initScaleY) * rootCompXWu,
      collarR - seatSlideWu + (1 - initScaleY) * rootCompYWu,
      0,
    );
    plate.rotation.z = -RAKE_RAD;

    plates.push({
      pivot, plate, sx, sy, sz,
      baseY: collarR,
      seatSlideWu,
      rootCompXWu,
      rootCompYWu,
      bobPhase: plateSeed(i, 1) * Math.PI * 2,
      releaseSpin: (plateSeed(i, 2) - 0.5) * 2 * RELEASE_TUMBLE_MAX,
      delay: (i / PLATE_COUNT) * PLATE_STAGGER_S,
    });
  }

  // Counter-rotating machined furnace ember race (recessed glowing band inside C-channel housing
  // with 36 clockwork escapement gear teeth and 18 riveted bridge clamps / brass ticks).
  const emberRing = makeStaticMesh(shared.race.emberGeo, shared.emberMat, 'forge_regent_crown_ember');
  emberRing.scale.set(radiusWu, radiusWu, radiusWu);
  emberRing.add(makeStaticMesh(shared.race.darkGeo, shared.darkMat));
  emberRing.add(makeStaticMesh(shared.race.steelGeo, shared.steelMat));
  emberRing.add(makeStaticMesh(shared.race.brassGeo, shared.brassMat));
  group.add(emberRing);

  return { group, spinner, emberRing, plates, layers, emberMat: shared.emberMat, bowOffsetWu };
}

function uploadPlates(rec) {
  const carrier = rec.layers[0];
  for (let i = 0; i < rec.plates.length; i++) {
    const { plate, pivot } = rec.plates[i];
    plate.updateMatrix();
    plate.matrix.premultiply(pivot);
    carrier.setMatrixAt(i, plate.matrix);
  }
  carrier.instanceMatrix.needsUpdate = true;
}

function easeOutBack(t) {
  const c = 0.70; // restrained ~1.8% detent overshoot keeps root yoke seated inside clevis ears
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

// Authored whole-ship hulls set `hull.scale = entity.radius` (`designRadius: 1` in partsLibrary.js
// -> shipKit.finalizeShip), whereas fallback proxies and unit tests leave `hull.scale = 1`.
// Counter-scale the crown root by the cumulative parent scale between `mesh` and `parent` so the
// crown always lands at exact entity-space world units on both real GLBs and unscaled proxies.
function syncParentScale(rec, mesh, parent) {
  let psx = 1;
  let psy = 1;
  let psz = 1;
  let node = parent;
  while (node && node !== mesh) {
    if (node.scale) {
      psx *= node.scale.x;
      psy *= node.scale.y;
      psz *= node.scale.z;
    }
    node = node.parent;
  }
  const invX = Math.abs(psx) > 1e-6 ? 1 / psx : 1;
  const invY = Math.abs(psy) > 1e-6 ? 1 / psy : 1;
  const invZ = Math.abs(psz) > 1e-6 ? 1 / psz : 1;
  rec.group.scale.set(invX, invY, invZ);
  rec.group.position.set(rec.bowOffsetWu * invX, 0, 0);
}

function crownSpecFor(entity) {
  const dressing = entity && entity.data && entity.data.bossDressing;
  if (!dressing || dressing.kind !== CROWN_KIND) return null;
  return dressing;
}

export function createForgeCrownTracker() {
  const records = new Map();
  const bindings = createMotionMeshBindings('boundMesh', rec => {
    if (rec.boundMesh && rec.layers) {
      // Dispose instance buffers only. A subsequent rebind can upload them
      // again without rebuilding the shared plate castings or materials.
      for (const layer of rec.layers) layer.dispose();
    }
    rec.group?.removeFromParent();
    rec.boundParent = null;
  });

  function updateForgeCrown(entity, mesh, simTime, frameDt, options) {
    if (!entity || entity.id == null || !mesh) return;
    const spec = crownSpecFor(entity);
    let rec = records.get(entity.id);
    if (!spec) {
      if (rec) { bindings.release(rec); records.delete(entity.id); }
      return;
    }
    if (!rec) {
      rec = {
        boundMesh: null, boundParent: null, group: null, spinner: null, emberRing: null, emberMat: null,
        plates: null, bowOffsetWu: 0, phase: 'build', clock: 0, spinAngle: 0, releaseClock: 0,
      };
      records.set(entity.id, rec);
    }
    if (rec.phase === 'done') return; // released with the kill — never re-crown a dead boss
    const parent = (mesh.userData && mesh.userData.hull) || mesh;
    // Rebind after boundary eviction or authored upgrade (which repoints mesh.userData.hull
    // while keeping mesh identical): keep the phase clock, re-seat the group.
    if (rec.boundMesh !== mesh || rec.boundParent !== parent) {
      bindings.release(rec);
      if (!rec.group) {
        const built = buildCrownGroup(Math.max(8, entity.radius || 32));
        rec.group = built.group; rec.spinner = built.spinner;
        rec.emberRing = built.emberRing; rec.plates = built.plates; rec.layers = built.layers;
        rec.emberMat = built.emberMat; rec.bowOffsetWu = built.bowOffsetWu;
      }
      parent.add(rec.group);
      // Nested mount under a live descendant never reaches the wrapped scene.add — record
      // the root so the unready-drawable guard sees the crown's fresh programs (same
      // pattern as lawArenaDressing).
      recordMountedRootForUnreadyScan(rec.group);
      bindings.bind(rec, mesh);
      rec.boundParent = parent;
    }
    syncParentScale(rec, mesh, parent);

    const reduced = !!(options && options.motionReduce);
    const calmFlash = !!(options && options.flashReduce);
    const dt = Math.max(0, frameDt || 0); // the WorldFrame dt
    rec.clock += dt;

    const alive = entity.alive !== false;
    if (rec.phase !== 'release' && !alive) {
      rec.phase = 'release';
      rec.releaseClock = 0;
    }

    if (rec.phase === 'build' || rec.phase === 'spin') {
      const buildT = Math.min(1, rec.clock / BUILD_S);
      const spinRate = (reduced ? SPIN_RATE_REDUCED : SPIN_RATE)
        * Math.min(1, buildT * 1.6); // ignition spool — the collar winds up, not snaps on
      rec.spinAngle += spinRate * dt;
      rec.spinner.rotation.x = rec.spinAngle;
      rec.emberRing.rotation.x = COUNTER_RING_RATE * rec.clock;

      const emberPulse = (reduced || calmFlash)
        ? 0
        : EMBER_PULSE * (0.5 + 0.5 * Math.sin(simTime * EMBER_PULSE_RATE));
      rec.emberMat.emissiveIntensity = rec.phase === 'build'
        ? WORKS_FURNACE_HEAT.darkIntensity + (EMBER_HOT - WORKS_FURNACE_HEAT.darkIntensity) * buildT
        : (calmFlash ? Math.min(EMBER_HOT, 0.9) : EMBER_HOT + emberPulse);

      const bobAmp = reduced ? 0 : BOB_AMP_WU;
      for (let i = 0; i < rec.plates.length; i++) {
        const p = rec.plates[i];
        const grow = Math.min(1, Math.max(0, (rec.clock - p.delay) / PLATE_GROW_S));
        const s = grow <= 0 ? 0.0001 : easeOutBack(grow);
        p.plate.scale.set(p.sx, p.sy * s, p.sz * (0.35 + 0.65 * Math.min(1, grow * 1.4)));
        // Compensate raked pivot position so ignition scales outward directly from the seated
        // trunnion pin (y = -0.215); scaleLag === 0 exactly once grow >= 1 so spin is unchanged.
        const scaleLag = 1 - s;
        const seatOffset = grow < 1 ? -(1 - grow) * p.seatSlideWu : 0;
        p.plate.position.x = scaleLag * p.rootCompXWu;
        p.plate.position.y = p.baseY + scaleLag * p.rootCompYWu + seatOffset + bobAmp * Math.sin(simTime * BOB_RATE + p.bobPhase);
      }
      if (rec.phase === 'build' && buildT >= 1) rec.phase = 'spin';
    } else if (rec.phase === 'release') {
      rec.releaseClock += dt;
      const rt = Math.min(1, rec.releaseClock / RELEASE_S);
      rec.spinAngle += SPIN_RATE * (1 - rt) * dt; // momentum decays with the machine
      rec.spinner.rotation.x = rec.spinAngle;
      rec.emberMat.emissiveIntensity = Math.max(
        WORKS_FURNACE_HEAT.darkIntensity,
        EMBER_HOT * (1 - rt * 1.6),
      );
      const shrink = Math.max(0.0001, 1 - rt);
      for (let i = 0; i < rec.plates.length; i++) {
        const p = rec.plates[i];
        p.plate.position.x = 0;
        p.plate.position.y = p.baseY + RELEASE_FLING_WU * rec.releaseClock * rec.releaseClock;
        p.plate.rotation.y += p.releaseSpin * dt;
        p.plate.scale.set(p.sx * shrink, p.sy * shrink, p.sz * shrink);
      }
      if (rt >= 1) {
        bindings.release(rec);
        rec.phase = 'done';
        return;
      }
    }
    // With motion reduced the seated plates only follow the common
    // spinner. The nine local transforms stay fixed until release.
    if (rec.phase !== 'spin' || !reduced || !rec.seated) uploadPlates(rec);
    rec.seated = rec.phase === 'spin' && reduced;
  }

  function releaseEntityMesh(entityId) {
    bindings.release(records.get(entityId));
  }

  function prune(activeEntityIds) {
    pruneMotionRecords(records, activeEntityIds, bindings.release);
  }

  function peekRecord(entityId) {
    return records.get(entityId) || null;
  }

  return { updateForgeCrown, releaseEntityMesh, releaseMesh: bindings.releaseMesh, prune, peekRecord };
}

export const globalForgeCrown = createForgeCrownTracker();
