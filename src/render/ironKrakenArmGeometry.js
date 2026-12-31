// Mechanical arm hardware sculpted for top-down and close-up readability.
// All pieces are reusable geometry batches. The caller owns instancing, materials and pose.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { wrapAngleAtan2 } from '../core/math.js';

const TAU = Math.PI * 2;
const Y = new THREE.Vector3(0, 1, 0);

// Explicit symmetric angle sets keep +Z (angle 0) and cardinal ±X/±Z peaks identical
// between full and distant tiers while concentrating edges on the dorsal spine channel.
const ANGLES_FULL = [
  0, .15, .21, .34, .64, Math.PI / 2, 2.12, 2.60,
  Math.PI,
  TAU - 2.60, TAU - 2.12, TAU - Math.PI / 2, TAU - .64, TAU - .34, TAU - .21, TAU - .15,
];
const ANGLES_DISTANT = [
  0, .15, .21, .64, Math.PI / 2, 2.12, 2.60,
  Math.PI,
  TAU - 2.60, TAU - 2.12, TAU - Math.PI / 2, TAU - .64, TAU - .21, TAU - .15,
];

// Outer carapace profile: [baseRadius, y, channelFactor, ventralBoost]
// Broad proximal haunch (-Y, exact r=1.00 for shared bounds) tapers forward toward the distal cuff (+Y).
// Ventral boost maintains a solid mounting saddle beneath distal suction cups on short links.
const ARMOR_OUTER = [
  [.820, -.500, 0, .000],
  [.960, -.485, 0, .000],
  [1.000, -.340, 0, .000],
  [.980, -.300, 1, .000],
  [.956, -.150, 1, .004],
  [.934, -.132, 1, .016],
  [.900, .265, 1, .042],
  [.888, .300, 0, .052],
  [.862, .455, 0, .070],
  [.805, .500, 0, .000],
];
const ARMOR_INNER = [
  [.740, .500, 0, .000],
  [.740, -.500, 0, .000],
  [.820, -.500, 0, .000],
];
const ARMOR_PROFILE = [...ARMOR_OUTER, ...ARMOR_INNER];

function dorsalSculptOffset(angle, channelFactor) {
  if (channelFactor <= 0) return 0;
  const da = Math.abs(wrapAngleAtan2(angle));
  if (da <= .151) return -.062 * channelFactor;
  if (da < .21) return (-.062 + (.080) * (da - .151) / (.21 - .151)) * channelFactor;
  if (da <= .341) return .018 * channelFactor;
  if (da < .64) return .018 * (1 - (da - .341) / (.64 - .341)) * channelFactor;
  return 0;
}

function ventralWeight(angle) {
  const dv = Math.abs(wrapAngleAtan2(angle - Math.PI));
  if (dv <= .56) return 1;
  if (dv >= 1.15) return 0;
  return (1.15 - dv) / (1.15 - .56);
}

function armorPoint(row, angle) {
  const [baseR, y, channelFactor, vBoost] = row;
  const r = baseR + dorsalSculptOffset(angle, channelFactor) + vBoost * ventralWeight(angle);
  return [Math.sin(angle) * r, y, Math.cos(angle) * r];
}

function sampleOuterRadius(angle, y) {
  let lo = ARMOR_OUTER[0], hi = ARMOR_OUTER[ARMOR_OUTER.length - 1];
  for (let i = 0; i < ARMOR_OUTER.length - 1; i++) {
    if (y >= ARMOR_OUTER[i][1] && y <= ARMOR_OUTER[i + 1][1]) {
      lo = ARMOR_OUTER[i];
      hi = ARMOR_OUTER[i + 1];
      break;
    }
  }
  const span = hi[1] - lo[1];
  const t = span > 1e-8 ? Math.max(0, Math.min(1, (y - lo[1]) / span)) : 0;
  const row = [
    lo[0] + (hi[0] - lo[0]) * t,
    y,
    lo[2] + (hi[2] - lo[2]) * t,
    lo[3] + (hi[3] - lo[3]) * t,
  ];
  return row[0] + dorsalSculptOffset(angle, row[2]) + row[3] * ventralWeight(angle);
}

function outerPoint(angle, y, offset = 0) {
  const r = sampleOuterRadius(angle, y) + offset;
  return [Math.sin(angle) * r, y, Math.cos(angle) * r];
}

function move(geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  geometry.rotateX(rx);
  geometry.rotateY(ry);
  geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

// Recompute normals preserving hard machined creases sharper than thresholdDeg
// while smoothly shading curved enamel/titanium barrels across the UV seam.
function creasedNormals(geometry, thresholdDeg = 38) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const pos = flat.attributes.position;
  const count = pos.count;
  const triCount = (count / 3) | 0;
  const faceNormals = new Float32Array(triCount * 3);
  const buckets = new Map();
  const cosLimit = Math.cos(thresholdDeg * Math.PI / 180);

  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const ux = pos.getX(i + 1) - ax, uy = pos.getY(i + 1) - ay, uz = pos.getZ(i + 1) - az;
    const vx = pos.getX(i + 2) - ax, vy = pos.getY(i + 2) - ay, vz = pos.getZ(i + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      faceNormals[i] = nx / len;
      faceNormals[i + 1] = ny / len;
      faceNormals[i + 2] = nz / len;
    }
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      const key = `${Math.round(pos.getX(vi) * 1e5)},${Math.round(pos.getY(vi) * 1e5)},${Math.round(pos.getZ(vi) * 1e5)}`;
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(t);
    }
  }

  const normals = new Float32Array(count * 3);
  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    const fx = faceNormals[i], fy = faceNormals[i + 1], fz = faceNormals[i + 2];
    const valid = fx * fx + fy * fy + fz * fz > .5;
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      const key = `${Math.round(pos.getX(vi) * 1e5)},${Math.round(pos.getY(vi) * 1e5)},${Math.round(pos.getZ(vi) * 1e5)}`;
      const tris = buckets.get(key);
      let sx = 0, sy = 0, sz = 0;
      if (valid) {
        for (let m = 0; m < tris.length; m++) {
          const ot = tris[m] * 3;
          const ox = faceNormals[ot], oy = faceNormals[ot + 1], oz = faceNormals[ot + 2];
          if (ox * fx + oy * fy + oz * fz >= cosLimit) {
            sx += ox; sy += oy; sz += oz;
          }
        }
      }
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-12) {
        normals[vi * 3] = sx / len;
        normals[vi * 3 + 1] = sy / len;
        normals[vi * 3 + 2] = sz / len;
      } else if (valid) {
        normals[vi * 3] = fx;
        normals[vi * 3 + 1] = fy;
        normals[vi * 3 + 2] = fz;
      } else {
        normals[vi * 3 + 1] = 1;
      }
    }
  }
  flat.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return flat;
}

function makeIndexedQuadGeometry(positions, uvs, creaseDeg = 38) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return creasedNormals(geometry, creaseDeg);
}

function pushQuad(positions, uvs, a, b, c, d, ua, ub, vc, vd) {
  positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  uvs.push(ua, vc, ub, vc, ub, vd, ua, vc, ub, vd, ua, vd);
}

function lathe(profile, segments = 20, creaseDeg = 38) {
  const raw = new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), segments);
  const flat = raw.index ? raw.toNonIndexed() : raw;
  if (flat !== raw) raw.dispose();
  // Drop zero-area pole slivers (r === 0) before computing creased normals and merging.
  const srcPos = flat.attributes.position, srcUv = flat.attributes.uv;
  const positions = [], uvs = [];
  for (let i = 0; i < srcPos.count; i += 3) {
    const ax = srcPos.getX(i), ay = srcPos.getY(i), az = srcPos.getZ(i);
    const ux = srcPos.getX(i + 1) - ax, uy = srcPos.getY(i + 1) - ay, uz = srcPos.getZ(i + 1) - az;
    const vx = srcPos.getX(i + 2) - ax, vy = srcPos.getY(i + 2) - ay, vz = srcPos.getZ(i + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz <= 1e-24) continue;
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      positions.push(srcPos.getX(vi), srcPos.getY(vi), srcPos.getZ(vi));
      uvs.push(srcUv.getX(vi), srcUv.getY(vi));
    }
  }
  flat.dispose();
  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  clean.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return creasedNormals(clean, creaseDeg);
}

function cylinder(radius, length, segments = 8, open = true, creaseDeg = 46) {
  return creasedNormals(new THREE.CylinderGeometry(radius, radius, length, segments, 1, open), creaseDeg);
}

function axleLathe(profile, side, segments = 12, creaseDeg = 40) {
  const g = lathe(profile, segments, creaseDeg);
  g.rotateZ(-side * Math.PI / 2);
  return g;
}

function carapace(angles, creaseDeg = 38) {
  const positions = [];
  const uvs = [];
  const rows = ARMOR_PROFILE.length;
  const cols = angles.length;
  for (let r = 0; r < rows - 1; r++) {
    const v0 = r / (rows - 1), v1 = (r + 1) / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const a0 = angles[c], a1 = angles[(c + 1) % cols];
      const u0 = c / cols, u1 = (c + 1) / cols;
      pushQuad(
        positions, uvs,
        armorPoint(ARMOR_PROFILE[r], a0),
        armorPoint(ARMOR_PROFILE[r], a1),
        armorPoint(ARMOR_PROFILE[r + 1], a1),
        armorPoint(ARMOR_PROFILE[r + 1], a0),
        u0, u1, v0, v1,
      );
    }
  }
  return makeIndexedQuadGeometry(positions, uvs, creaseDeg);
}

function armorStops(fromY, toY) {
  const stops = [fromY];
  for (const row of ARMOR_OUTER) {
    if (row[1] > fromY + 1e-6 && row[1] < toY - 1e-6) stops.push(row[1]);
  }
  stops.push(toY);
  return stops;
}

// Curved surface strip hugging the tapered carapace (with optional wrap around angle seam).
function armorStrip(fromAngle, toAngle, fromY, toY, offset = .005, stepsA = 4, stepsY = 1) {
  const positions = [], uvs = [];
  const yStops = Array.isArray(stepsY)
    ? stepsY
    : Array.from({ length: stepsY + 1 }, (_, i) => fromY + (toY - fromY) * i / stepsY);
  const ySpan = (toY - fromY) || 1;
  for (let iy = 0; iy < yStops.length - 1; iy++) {
    const y0 = yStops[iy], y1 = yStops[iy + 1];
    const v0 = (y0 - fromY) / ySpan, v1 = (y1 - fromY) / ySpan;
    for (let ia = 0; ia < stepsA; ia++) {
      const a0 = fromAngle + (toAngle - fromAngle) * ia / stepsA;
      const a1 = fromAngle + (toAngle - fromAngle) * (ia + 1) / stepsA;
      const u0 = ia / stepsA, u1 = (ia + 1) / stepsA;
      pushQuad(
        positions, uvs,
        outerPoint(a0, y0, offset),
        outerPoint(a1, y0, offset),
        outerPoint(a1, y1, offset),
        outerPoint(a0, y1, offset),
        u0, u1, v0, v1,
      );
    }
  }
  return makeIndexedQuadGeometry(positions, uvs, 42);
}

// Closed 5-sided machined block seated onto the tapered carapace (buried back omitted).
function armorBoss(fromAngle, toAngle, fromY, toY, baseOffset, height, stepsA = 1, stepsY = 1) {
  const positions = [], uvs = [];
  const topOffset = baseOffset + height;
  const yStops = Array.isArray(stepsY)
    ? stepsY
    : Array.from({ length: stepsY + 1 }, (_, i) => fromY + (toY - fromY) * i / stepsY);
  const segsY = yStops.length - 1;
  const ySpan = (toY - fromY) || 1;
  for (let iy = 0; iy < segsY; iy++) {
    const y0 = yStops[iy], y1 = yStops[iy + 1];
    const v0 = (y0 - fromY) / ySpan, v1 = (y1 - fromY) / ySpan;
    for (let ia = 0; ia < stepsA; ia++) {
      const a0 = fromAngle + (toAngle - fromAngle) * ia / stepsA;
      const a1 = fromAngle + (toAngle - fromAngle) * (ia + 1) / stepsA;
      const u0 = ia / stepsA, u1 = (ia + 1) / stepsA;
      const b00 = outerPoint(a0, y0, baseOffset), b10 = outerPoint(a1, y0, baseOffset);
      const b11 = outerPoint(a1, y1, baseOffset), b01 = outerPoint(a0, y1, baseOffset);
      const t00 = outerPoint(a0, y0, topOffset), t10 = outerPoint(a1, y0, topOffset);
      const t11 = outerPoint(a1, y1, topOffset), t01 = outerPoint(a0, y1, topOffset);
      pushQuad(positions, uvs, t00, t10, t11, t01, u0, u1, v0, v1); // outer top face
      if (iy === 0) pushQuad(positions, uvs, b00, b10, t10, t00, u0, u1, 0, .2); // proximal side (-Y)
      if (iy === segsY - 1) pushQuad(positions, uvs, t01, t11, b11, b01, u0, u1, .8, 1); // distal side (+Y)
      if (ia === 0) pushQuad(positions, uvs, b01, b00, t00, t01, 0, .2, v0, v1); // left wall
      if (ia === stepsA - 1) pushQuad(positions, uvs, b10, b11, t11, t10, .8, 1, v0, v1); // right wall
    }
  }
  return makeIndexedQuadGeometry(positions, uvs, 35);
}

// Wrap a tapered band around explicit angular samples so joints hug the carapace without gaps.
function armorBand(angles, fromY, toY, offset = .004, skipChannel = false) {
  const positions = [], uvs = [];
  const n = angles.length;
  for (let i = 0; i < n; i++) {
    const a0 = angles[i], a1 = angles[(i + 1) % n];
    if (skipChannel) {
      const mid = wrapAngleAtan2((a0 + (a1 < a0 ? a1 + TAU : a1)) * .5);
      if (Math.abs(mid) < .20) continue;
    }
    const u0 = i / n, u1 = (i + 1) / n;
    pushQuad(
      positions, uvs,
      outerPoint(a0, fromY, offset),
      outerPoint(a1, fromY, offset),
      outerPoint(a1, toY, offset),
      outerPoint(a0, toY, offset),
      u0, u1, 0, 1,
    );
  }
  return makeIndexedQuadGeometry(positions, uvs, 42);
}

function band(radius, y, width = .018, segments = 16) {
  return lathe([[radius, y - width / 2], [radius, y + width / 2]], segments, 48);
}

function washer(inner, outer, y, face = 1, segments = 16) {
  return lathe(face > 0 ? [[outer, y], [inner, y]] : [[inner, y], [outer, y]], segments, 48);
}

// Flat annular bezel matching explicit carapace angles so rims never overhang chorded flanks.
function polygonRing(angles, inner, outer, y, face = 1) {
  const positions = [], uvs = [];
  const n = angles.length;
  const r0 = face > 0 ? outer : inner;
  const r1 = face > 0 ? inner : outer;
  for (let i = 0; i < n; i++) {
    const a0 = angles[i], a1 = angles[(i + 1) % n];
    const s0 = Math.sin(a0), c0 = Math.cos(a0);
    const s1 = Math.sin(a1), c1 = Math.cos(a1);
    const u0 = i / n, u1 = (i + 1) / n;
    pushQuad(
      positions, uvs,
      [s0 * r0, y, c0 * r0],
      [s1 * r0, y, c1 * r0],
      [s1 * r1, y, c1 * r1],
      [s0 * r1, y, c0 * r1],
      u0, u1, face > 0 ? 0 : 1, face > 0 ? 1 : 0,
    );
  }
  return makeIndexedQuadGeometry(positions, uvs, 48);
}

// Open 3-sided load-path gusset strut (buried end caps omitted).
function gusset(a, b, width = .072, depth = .052) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const hy = len * .5, hw = width * .5, hd = depth * .5;
  const ring = [[-hw, -hd], [0, hd], [hw, -hd]];
  const positions = [], uvs = [];
  for (let i = 0; i < 3; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % 3];
    pushQuad(positions, uvs, [x0, -hy, z0], [x1, -hy, z1], [x1, hy, z1], [x0, hy, z0], 0, 1, 0, 1);
  }
  const geometry = makeIndexedQuadGeometry(positions, uvs, 35);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir.multiplyScalar(1 / len)));
  geometry.translate((a.x + b.x) * .5, (a.y + b.y) * .5, (a.z + b.z) * .5);
  return geometry;
}

/**
 * Geometry contract:
 * - armor / hardware / stripe / sleeveDetail: +Y axial, length 1, radius approximately 1.
 *   Place at the link midpoint with scale(radius, sleeveLength, radius). At a root the reference
 *   sleeveLength is approximately its diameter; squashing Y makes these broad shields beads.
 * - joint / jointMetal / jointRed: around the link boundary, X/Z scale(radius*.73); the rig
 *   lengthens the first four hydraulic bays in Y to expose the large shoulder mechanisms.
 * - sucker / suckerCore: a 2-by-2 cluster, +Z outward, X lateral, Y axial. Uniform scale(radius*.8)
 *   at the four large shoulders, radius*.55 along the fine tail so cups clear adjacent sleeves.
 *   Its four circular cups form two rows without allocating four scene nodes or stretching discs.
 * All outputs are single-material merged buffers; shared() stamps the caller's cache ownership.
 * `detail:'distant'` retains the same transforms and ten keys. The stripe and sleeveDetail
 * buffers are empty: their two meshes must be hidden by the caller at distant size. All other
 * families retain the tapered carapace, four rods, four cup mounts and exterior axle silhouette.
 */
export function buildIronKrakenArmGeometry({ shared, detail = 'full' } = {}) {
  if (typeof shared !== 'function') throw new TypeError('Iron Kraken arm geometry requires the shared asset stamp');
  if (detail !== 'full' && detail !== 'distant') throw new TypeError('Iron Kraken arm detail must be full or distant');
  const distant = detail === 'distant';
  const parts = { armor: [], joint: [], sucker: [], suckerCore: [], hardware: [], stripe: [], jointMetal: [], jointRed: [], sleeveDetail: [] };
  const sleeveAngles = distant ? ANGLES_DISTANT : ANGLES_FULL;

  // Sculpted directional carapace: broad proximal haunch (-Y) tapering toward a crisp distal bezel (+Y),
  // carved dorsal working channel (+Z) flanked by raised spine ribs, and a solid ventral cup saddle.
  parts.armor.push(carapace(sleeveAngles, distant ? 42 : 36));

  // Recessed end gaskets close the inner hydraulic throat cleanly (visible on broken wreck stubs).
  parts.hardware.push(
    washer(.46, distant ? .745 : .765, -.482, -1, distant ? 6 : 8),
    washer(.46, distant ? .725 : .742, .482, 1, distant ? 6 : 8),
  );
  // Dark recessed working-channel floor (split at ARMOR_OUTER waist breakpoints) and narrow opposite ventral seam.
  const channelStops = armorStops(-.296, .262);
  parts.hardware.push(armorStrip(-.148, .148, -.296, .262, .006, 2, channelStops));
  parts.hardware.push(armorStrip(Math.PI - .015, Math.PI + .015, -.335, .295, .004, 1, 1));
  if (!distant) {
    // Raised cooling/escapement louver slats inside the recessed dorsal channel.
    for (const [y0, y1] of [[-.245, -.200], [.075, .120]]) {
      parts.hardware.push(armorBoss(-.132, .132, y0, y1, .002, .020, 1));
    }
    // Crisp transverse waist break wrapping outside the dorsal channel.
    parts.hardware.push(armorBand(ANGLES_FULL, -.150, -.132, .003, true));
    // Machined titanium channel guide rails, collar lip bezels and lateral seam tie-plates.
    parts.sleeveDetail.push(
      armorBoss(-.232, -.196, -.296, .262, .002, .014, 1, channelStops),
      armorBoss(.196, .232, -.296, .262, .002, .014, 1, channelStops),
    );
    parts.sleeveDetail.push(
      polygonRing(ANGLES_FULL, .745, .815, -.502, -1),
      polygonRing(ANGLES_FULL, .742, .800, .502, 1),
    );
    for (const side of [-1, 1]) {
      const a = side * Math.PI / 2;
      parts.sleeveDetail.push(armorBoss(a - .09, a + .09, -.215, -.070, .002, .016, 1));
    }
    // Bold directional vermilion collar band, recessed dorsal status plate and symmetric flank ticks.
    parts.stripe.push(armorBand(ANGLES_FULL, -.418, -.363, .004, false));
    parts.stripe.push(armorBoss(-.085, .085, -.125, -.005, .002, .017, 1));
    for (const side of [-1, 1]) {
      // Paired swept barbs, cut on the actual shoulder facets. The narrow
      // ends point down the chain toward the grasping tip.
      const positions = [], uvs = [];
      const inner = side * .34, outer = side * .64;
      const a = [outerPoint(inner, .17, .005), outerPoint(inner, .247, .005)];
      const b = [outerPoint(outer, .007, .005), outerPoint(outer, .138, .005)];
      const [left, right] = side > 0 ? [a, b] : [b, a];
      pushQuad(positions, uvs, left[0], right[0], right[1], left[1], 0, 1, 0, 1);
      parts.stripe.push(makeIndexedQuadGeometry(positions, uvs, 42));
    }
  } else {
    // One clean central working rib keeps distant/wreck dorsal channels readable from above.
    parts.hardware.push(armorBoss(-.12, .12, -.05, .05, .002, .020, 1));
  }

  // Captured heavy gimbal joint: continuous drum-and-neck core seated into stepped upper/lower
  // clevis cups, four hydraulic actuators with boots/glands/rod-ends, and 3D beveled axle hubs.
  const clevisSegs = 8;
  const lowerClevis = distant
    ? [[.94, -.498], [.94, -.405], [.48, -.355]]
    : [[.94, -.498], [.94, -.405], [.84, -.355], [.48, -.355]];
  const upperClevis = distant
    ? [[.48, .405], [.90, .405], [.90, .498], [.40, .498]]
    : [[.48, .355], [.82, .355], [.90, .405], [.90, .498], [.40, .498]];
  const drumProfile = distant
    ? [[.34, -.38], [.56, 0], [.34, .38]]
    : [[.34, -.38], [.56, -.04], [.56, .04], [.34, .38]];
  parts.joint.push(
    lathe(lowerClevis, clevisSegs, 48),
    lathe(upperClevis, clevisSegs, 48),
    lathe(drumProfile, distant ? 5 : 8, 48),
  );
  parts.joint.push(move(cylinder(.235, distant ? 1.828 : 1.72, distant ? 4 : 6, true, 50), 0, 0, 0, 0, 0, Math.PI / 2));
  if (!distant) parts.jointMetal.push(band(.572, 0, .052, 8));

  // Four hydraulic bays at 45° diagonals. Main barrels (full y=-0.14; distant y=-0.17 spanning
  // [-0.39, +0.05] to seat into lowerClevis) and piston rods (y=0.22) keep exact 6-sided exterior
  // orientation across full and distant tiers for radial clearance invariants.
  for (const angle of [Math.PI / 4, Math.PI * 3 / 4, Math.PI * 5 / 4, Math.PI * 7 / 4]) {
    const sx = Math.sin(angle), sz = Math.cos(angle);
    const x = sx * .66, z = sz * .66;
    parts.joint.push(distant
      ? move(cylinder(.108, .44, 6, true, 48), x, -.17, z)
      : move(cylinder(.108, .38, 6, true, 48), x, -.14, z));
    parts.jointMetal.push(move(cylinder(.06, .42, 6, true, 48), x, .22, z));
    if (!distant) {
      parts.joint.push(move(lathe([[.142, -.405], [.118, -.280]], 6, 48), x, 0, z));
      parts.jointMetal.push(move(cylinder(.132, .062, 6, true, 48), x, .055, z));
      parts.jointMetal.push(move(cylinder(.128, .062, 6, true, 48), x, .416, z));
      parts.jointRed.push(move(cylinder(.138, .016, 6, true, 48), x, .055, z));
      // Diagonal load-path gussets tie the central gimbal column directly to each hydraulic bay.
      parts.joint.push(
        gusset(new THREE.Vector3(sx * .36, -.21, sz * .36), new THREE.Vector3(x, -.37, z), .075, .055),
        gusset(new THREE.Vector3(sx * .36, .21, sz * .36), new THREE.Vector3(x, .37, z), .070, .052),
      );
    }
  }
  if (!distant) {
    parts.jointMetal.push(
      band(.948, -.452, .048, clevisSegs),
      band(.908, .452, .048, clevisSegs),
    );
  }
  // 3D beveled transverse axle bearing hubs, vermilion locking caps, and center bolts (±0.961).
  const hubMetal = distant
    ? [[.305, .908], [.175, .938]]
    : [[.305, .79], [.305, .908], [.175, .938]];
  const hubRed = distant
    ? [[.175, .936], [0, .948]]
    : [[.195, .910], [.195, .935], [.075, .948]];
  const hubBolt = distant
    ? [[.088, .940], [0, .961]]
    : [[.088, .935], [.068, .961], [0, .961]];
  for (const side of [-1, 1]) {
    parts.jointMetal.push(axleLathe(hubMetal, side, distant ? 6 : 8, 48));
    parts.jointRed.push(axleLathe(hubRed, side, distant ? 6 : 8, 48));
    parts.joint.push(axleLathe(hubBolt, side, distant ? 4 : 6, 48));
  }

  // Two-by-two deep hourglass suction cups: closed tapered mounting collar, flared dark bell skirt,
  // recessed concave throat (center hit exact z=0.025 in both tiers) and thick beveled vermilion lip.
  // Distant tier drops buried back disc and hidden rim shelf and uses an 8-sided front ring aligned to suckerCore.
  const cupProfile = distant
    ? [[.22, -.22], [.37, -.04], [.39, .115], [0, .025]]
    : [[0, -.22], [.22, -.22], [.37, -.04], [.345, .032], [.39, .115], [.225, .112], [0, .025]];
  const rimProfile = [[.396, .112], [.380, .145], [.236, .145], [.216, .107]];
  for (const x of [-.49, .49]) for (const y of [-.48, .48]) {
    parts.suckerCore.push(move(lathe(cupProfile, 8, distant ? 48 : 42), x, y, 0, Math.PI / 2));
    parts.sucker.push(distant
      ? move(new THREE.RingGeometry(.228, .384, 8), x, y, .117)
      : move(lathe(rimProfile, 8, 42), x, y, 0, Math.PI / 2));
  }

  const result = {};
  // A true spherical bearing at every FK endpoint keeps the joint connected when adjacent
  // sleeves bend in different directions. The hydraulic bridge is separately fitted between
  // the actual sleeve ends by the rig; stretching one joint along the outgoing link left gaps.
  const bearing = new THREE.SphereGeometry(1, distant ? 5 : 6, distant ? 3 : 4);
  bearing.computeBoundingBox();
  bearing.computeBoundingSphere();
  result.pivot = shared(bearing, `arm_endpoint_bearing${distant ? '_distant' : ''}`);
  for (const [key, geometryParts] of Object.entries(parts)) {
    const name = `arm_${key}${distant ? '_distant' : ''}`;
    if (!geometryParts.length) {
      // A complete empty buffer is safe for the same instancing/cache interface. Do not merge an
      // empty list, which cannot infer attributes and would reject the hidden family.
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      result[key] = shared(geometry, name);
      continue;
    }
    const flattened = geometryParts.map(geometry => {
      const flat = geometry.index ? geometry.toNonIndexed() : geometry;
      if (flat !== geometry) geometry.dispose();
      flat.clearGroups();
      return flat;
    });
    const geometry = mergeCompatibleGeometries(flattened);
    for (const part of flattened) part.dispose();
    if (!geometry) throw new Error(`Iron Kraken arm geometry merge failed: ${key}`);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    result[key] = shared(geometry, name);
  }
  return result;
}
