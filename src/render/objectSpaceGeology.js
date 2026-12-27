// Deterministic macro geology for the five shared common-rock geometry buckets. Texture maps own
// micro-regolith only; strata, joints, accumulation, and sparse inclusions are evaluated in object
// space so they remain physically attached and do not become UV wallpaper.

import { clamp01Number } from '../core/math.js';

export const COMMON_ROCK_VARIANTS = Object.freeze([
  Object.freeze({ name: 'slab-strata', strata: 1.25, strataAmp: 0.62, tilt: [0.12, 0.98, 0.15], jointA: [0.86, 0.24, 0.45], jointB: [-0.36, 0.18, 0.92], spacing: 0.78, sharp: 6.2, regolith: 0.42, mineral: 0.08, mineralAxis: [-0.38, 0.56, 0.74], displace: 0.25, axisScale: [1.14, 0.64, 0.80], breakAxis: [0.86, 0.24, 0.45], breakDepth: 0.14, lobe: 0.03 }),
  Object.freeze({ name: 'shear-fault', strata: 0.72, strataAmp: 0.36, tilt: [0.58, 0.64, 0.50], jointA: [0.18, 0.94, -0.29], jointB: [0.88, -0.18, 0.44], spacing: 0.76, sharp: 6.6, regolith: 0.28, mineral: 0.11, mineralAxis: [0.82, -0.05, 0.57], displace: 0.26, axisScale: [1.06, 0.84, 0.80], breakAxis: [0.18, 0.94, -0.29], breakDepth: 0.16, lobe: 0.035 }),
  Object.freeze({ name: 'blocky-regolith', strata: 0.85, strataAmp: 0.32, tilt: [-0.18, 0.90, 0.40], jointA: [0.68, 0.62, -0.39], jointB: [-0.62, 0.56, 0.55], spacing: 0.88, sharp: 5.6, regolith: 0.68, mineral: 0.06, mineralAxis: [0.42, 0.14, 0.90], displace: 0.24, axisScale: [0.92, 0.94, 0.90], breakAxis: [0.68, 0.62, -0.39], breakDepth: 0.13, lobe: 0.035 }),
  Object.freeze({ name: 'layered-ledge', strata: 1.48, strataAmp: 0.68, tilt: [0.16, 0.97, 0.18], jointA: [-0.55, 0.71, -0.44], jointB: [0.95, 0.12, -0.29], spacing: 0.80, sharp: 6.0, regolith: 0.35, mineral: 0.06, mineralAxis: [0.56, 0.55, 0.62], displace: 0.25, axisScale: [1.14, 0.68, 0.84], breakAxis: [-0.55, 0.71, -0.44], breakDepth: 0.14, lobe: 0.025 }),
  Object.freeze({ name: 'cross-jointed', strata: 0.80, strataAmp: 0.34, tilt: [0.32, 0.78, 0.54], jointA: [0.76, 0.50, -0.41], jointB: [-0.50, 0.62, 0.60], spacing: 0.86, sharp: 5.8, regolith: 0.38, mineral: 0.09, mineralAxis: [0.62, -0.28, 0.73], displace: 0.26, axisScale: [0.90, 1.05, 0.86], breakAxis: [0.76, 0.50, -0.41], breakDepth: 0.15, lobe: 0.03 }),
]);

// These are response identities rather than four tints. The runtime blends them in object space,
// then applies the shared Rock023-derived maps as microstructure. Values are deliberately different
// in several PBR dimensions so a fracture wall cannot become "matrix, but darker" and a ferrite
// inclusion stays mill iron: metallic, not an emissive ore lamp and not a cyan crystal.
export const COMMON_ROCK_MATERIAL_ROLES = Object.freeze({
  // Cut industrial stone: cool-neutral slate/basalt matrix, deep dark fracture walls with strong
  // relief, matte dust regolith, and worn dark mill-iron ferrite (never chrome or muddy clay).
  matrix: Object.freeze({ color: [0.84, 0.85, 0.88], roughness: 0.86, metalness: 0.02, ao: 0.98, normalStrength: 1.05 }),
  fracture: Object.freeze({ color: [0.40, 0.41, 0.44], roughness: 0.95, metalness: 0.01, ao: 0.44, normalStrength: 1.65 }),
  regolith: Object.freeze({ color: [0.68, 0.67, 0.66], roughness: 0.98, metalness: 0.005, ao: 0.80, normalStrength: 0.72 }),
  ferrite: Object.freeze({ color: [0.68, 0.62, 0.56], roughness: 0.38, metalness: 0.62, ao: 0.92, normalStrength: 0.38 }),
});

/** Mineral sheen mixed onto common rock. Worn gunmetal iron in the cut, not a cyan crystal. */
export const COMMON_ROCK_MINERAL_SHEEN = Object.freeze([0.64, 0.60, 0.56]);

// UV transforms live on the five shared geometries, not on the shared material. This keeps a single
// draw-compatible material while ensuring the Rock023 microstructure is attached, deterministic,
// and not stamped with the same whorl orientation on every body. Rotate and offset the
// scan to vary the grain. Excessively unequal axes stretched narrow ledges into broad stripes.
export const COMMON_ROCK_UV_TRANSFORMS = Object.freeze([
  Object.freeze({ scale: [1.38, 1.26], rotation: 0.02, offset: [0.08, 0.17] }),
  Object.freeze({ scale: [1.22, 1.32], rotation: 0.43, offset: [0.31, 0.06] }),
  Object.freeze({ scale: [1.28, 1.28], rotation: 1.08, offset: [0.13, 0.39] }),
  Object.freeze({ scale: [1.50, 1.38], rotation: -0.28, offset: [0.42, 0.22] }),
  Object.freeze({ scale: [1.26, 1.36], rotation: 0.76, offset: [0.24, 0.48] }),
]);

const dot = (x, y, z, axis) => x * axis[0] + y * axis[1] + z * axis[2];
const smoothstep = (edge0, edge1, value) => {
  const t = clamp01Number((value - edge0) / Math.max(1e-9, edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const smin = (a, b, k) => {
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);
const terraceStep = (coord, edge = 0.55) => smoothstep(-edge, edge, Math.sin(coord)) * 2 - 1;
const FAULT_OFFSETS = Object.freeze([0.0, -0.04, 0.04, -0.22, 0.04]);
const CROSS_JOINT_OFFSET = -0.38;

function variantIndexOf(index) {
  return ((Number(index) || 0) % COMMON_ROCK_VARIANTS.length + COMMON_ROCK_VARIANTS.length)
    % COMMON_ROCK_VARIANTS.length;
}

function strataField(x, y, z, variant) {
  const along = dot(x, y, z, variant.tilt);
  const frequency = variant.strata;
  const layers = 0.55 * Math.sin(along * frequency * 2.1)
    + 0.28 * Math.sin(along * frequency * 4.3 + 0.7)
    + 0.17 * Math.sin((x * 1.1 + z * 0.9) * frequency * 1.4 + along * 0.35);
  return clamp01Number(0.5 + 0.5 * layers * variant.strataAmp);
}

// The silhouette and displacement share the same cleave, bevel and cross-joint.
function faultProfile(x, y, z, index) {
  const normalizedIndex = variantIndexOf(index);
  const variant = COMMON_ROCK_VARIANTS[normalizedIndex];
  const shear = Math.sin(x * 2.1 + z * 2.7 + normalizedIndex * 0.7) * 0.018
    + Math.sin(y * 3.4 - z * 1.3) * 0.010;
  const faultDist = dot(x, y, z, variant.jointA) + shear + FAULT_OFFSETS[normalizedIndex];
  const dist = Math.abs(faultDist);
  // The layered ledge needs a tighter crevice to keep the ferrite shoulder distinct.
  const fault = 1 - (normalizedIndex === 3 ? smoothstep(0.035, 0.18, dist) : smoothstep(0.04, 0.22, dist));
  const lipDist = (dist - 0.22) / 0.15;
  let jointBDist = Infinity, jointB = 0;
  if (normalizedIndex === 4) {
    const crossShear = Math.sin(z * 2.3 - x * 2.5 + 1.1) * 0.016
      + Math.sin(y * 3.1 + x * 1.4) * 0.008;
    jointBDist = dot(x, y, z, variant.jointB) + crossShear + CROSS_JOINT_OFFSET;
    jointB = 1 - smoothstep(0.038, 0.21, Math.abs(jointBDist));
  }
  return { normalizedIndex, variant, faultDist, fault, faultLip: Math.exp(-lipDist * lipDist), jointBDist, jointB };
}

function sampleAt(x, y, z, { variant, faultDist, fault, faultLip, jointB }) {
  const strata = strataField(x, y, z, variant);
  const nearestPlane = (axis, spacing, sharpness) => {
    const plane = dot(x, y, z, axis) / spacing;
    const distance = Math.abs(plane - Math.floor(plane + 0.5));
    return Math.exp(-distance * distance * sharpness * sharpness);
  };
  const primary = nearestPlane(variant.jointA, variant.spacing, variant.sharp);
  const secondary = nearestPlane(variant.jointB, variant.spacing * 1.35, variant.sharp * 0.85);
  // Keep companion joints quiet and subordinate so flat cleaved rock faces stay clean.
  const smallJoints = smoothstep(0.68, 0.98, Math.max(primary * 0.65, secondary));
  const fracture = Math.max(smallJoints * 0.35, fault, jointB * 0.88);
  const length = Math.hypot(x, y, z) || 1;
  const lowerSurface = clamp01Number(0.55 - (y / length) * 0.55);
  const regolith = clamp01Number(variant.regolith * (0.3 + lowerSurface * 0.7)
    * (0.45 + (1 - fracture) * 0.55));
  const alongMineral = dot(x, y, z, variant.mineralAxis);
  // Exposed altered pockets hug the lit bevel shoulder of the defining break (never a detached
  // circular dot on a flat face). Sparse, non-emissive warm iron glint catching light on the lip.
  const shoulderDistance = (Math.abs(faultDist) - 0.19) / 0.125;
  const faultInclusion = Math.exp(-shoulderDistance * shoulderDistance)
    * smoothstep(0.10, 0.55, alongMineral) * 0.96;
  const inclusionThreshold = 0.73 - variant.mineral * 1.15;
  const mineral = smoothstep(inclusionThreshold, inclusionThreshold + 0.18, faultInclusion);
  const height = Math.max(-0.38, Math.min(0.45,
    (strata - 0.5) * variant.strataAmp * 0.26
      - fault * 0.052 - jointB * 0.024 - fracture * 0.018
      + faultLip * 0.030
      + regolith * 0.022
      + mineral * 0.020));
  return { strata, fracture, regolith, mineral, height, variantName: variant.name };
}

// Bottom of the raised ledge faces opposite the bedding plane. Negate the vector component by component.
const ledgeUnderside = COMMON_ROCK_VARIANTS[3].tilt.map(n => -n);

export function sampleGeology(x, y, z, variantIndex = 0) {
  return sampleAt(x, y, z, faultProfile(x, y, z, variantIndex));
}

export function silhouetteRadius(x, y, z, variantIndex = 0) {
  return radiusAt(x, y, z, faultProfile(x, y, z, variantIndex));
}

export function commonRockRelief(x, y, z, variantIndex) {
  const profile = faultProfile(x, y, z, variantIndex);
  const sample = sampleAt(x, y, z, profile);
  return {
    radius: radiusAt(x, y, z, profile),
    displacement: sample.height * profile.variant.displace,
    sample,
  };
}

function radiusAt(x, y, z, { normalizedIndex, variant, faultDist, fault, faultLip, jointBDist, jointB }) {
  const planeRadius = (normal, distance) => {
    const alignment = Math.abs(dot(x, y, z, normal));
    return alignment > 1e-5 ? distance / alignment : Infinity;
  };
  const halfPlane = (normal, distance) => {
    const alignment = dot(x, y, z, normal);
    return alignment > 1e-5 ? distance / alignment : Infinity;
  };
  let shaped;
  let notch = 0;
  let slip = 0;
  let lip = 0;

  if (normalizedIndex === 0) {
    // Cleaved slab strata: crisp elongated rectangular slate plank built purely from flat bedding
    // and cleavage planes (no round ellipsoid), with planar bevels keeping grazing silhouettes
    // fractured and below the outer radius clamp.
    shaped = smin(planeRadius(variant.tilt, 0.42), planeRadius([0.96, 0.06, 0.27], 0.94), 0.010);
    shaped = smin(shaped, planeRadius([-0.27, 0.05, 0.96], 0.66), 0.010);
    shaped = smin(shaped, halfPlane([0.72, 0.14, 0.68], 0.80), 0.010);
    shaped = smin(shaped, halfPlane([-0.72, -0.10, -0.68], 0.82), 0.010);
    shaped = smin(shaped, halfPlane([0.74, 0.16, -0.65], 0.78), 0.010);
    shaped = smin(shaped, halfPlane([-0.74, 0.14, 0.66], 0.80), 0.010);
    shaped = smin(shaped, halfPlane([0.78, 0.58, -0.23], 0.76), 0.010);
    shaped = smin(shaped, halfPlane([0.72, -0.64, 0.27], 0.74), 0.010);
    shaped *= 1 + terraceStep(dot(x, y, z, variant.tilt) * 8.5 + 0.45, 0.48) * 0.028;
    slip = (smoothstep(-0.20, 0.20, faultDist) - 0.5) * 0.10;
    notch = fault * 0.032;
    lip = faultLip * 0.022;
  } else if (normalizedIndex === 1) {
    // Sheared fault wedge: skewed crisp quarry block cleaved by a bold smooth diagonal slip ledge
    // so both halves offset past each other cleanly without a serrated waist groove.
    const wx = Math.abs(x) > 1e-5 ? 0.96 / Math.abs(x) : Infinity;
    const wy = Math.abs(y + x * 0.34) > 1e-5 ? 0.60 / Math.abs(y + x * 0.34) : Infinity;
    const wz = Math.abs(z - x * 0.14) > 1e-5 ? 0.78 / Math.abs(z - x * 0.14) : Infinity;
    shaped = smin(smin(wx, wy, 0.012), wz, 0.012);
    shaped = smin(shaped, planeRadius([0.62, 0.56, -0.55], 0.82), 0.011);
    shaped = smin(shaped, halfPlane([-0.72, -0.44, -0.53], 0.82), 0.011);
    shaped = smin(shaped, halfPlane([0.36, -0.82, 0.44], 0.64), 0.011);
    shaped = smin(shaped, halfPlane([-0.26, -0.88, -0.40], 0.66), 0.011);
    shaped = smin(shaped, halfPlane([-0.68, 0.58, 0.45], 0.80), 0.011);
    shaped = smin(shaped, halfPlane([0.66, 0.34, 0.67], 0.82), 0.011);
    shaped = smin(shaped, halfPlane([-0.66, 0.34, -0.67], 0.84), 0.011);
    slip = (smoothstep(-0.20, 0.20, faultDist) - 0.5) * 0.22;
    notch = fault * 0.028;
    lip = faultLip * 0.026;
  } else if (normalizedIndex === 2) {
    // Chamfered blocky regolith: crisp hard-edged fractured cuboid with flat orthogonal walls,
    // planar corner bevels on front/back/underside (keeping corners off the 1.1 sphere clamp),
    // and a crisp stepped fault carried cleanly across the back and underside.
    const px = planeRadius([1, 0, 0], 0.78);
    const py = planeRadius([0, 1, 0], 0.69);
    const pz = planeRadius([0, 0, 1], 0.79);
    shaped = smin(smin(px, py, 0.007), pz, 0.007);
    shaped = smin(shaped, planeRadius([0.707, 0.707, 0], 0.80), 0.007);
    shaped = smin(shaped, halfPlane([0.64, -0.32, 0.70], 0.80), 0.008);
    shaped = smin(shaped, halfPlane([-0.68, 0.44, -0.59], 0.69), 0.007);
    shaped = smin(shaped, halfPlane([0.60, -0.52, -0.61], 0.78), 0.007);
    shaped = smin(shaped, halfPlane([-0.54, -0.58, -0.61], 0.80), 0.007);
    shaped = smin(shaped, halfPlane([-0.66, 0.36, 0.66], 0.82), 0.008);
    shaped = smin(shaped, halfPlane([0.53, 0.56, -0.64], 0.80), 0.007);
    shaped = smin(shaped, halfPlane([-0.57, -0.52, 0.64], 0.82), 0.008);
    slip = (smoothstep(-0.18, 0.18, faultDist) - 0.5) * 0.21;
    notch = fault * 0.028;
    lip = faultLip * 0.012;
  } else if (normalizedIndex === 3) {
    // Low wide terraced ledge: crisp planar union (smax) of a faceted stratified slab bench and
    // an offset angular upper terrace flush on the -X/-Z cliff walls. The diagonal break runs
    // cleanly across the rock and exits opposite silhouette rims (no closed top ring, no soft
    // barrel wall, and no centered cake-knob tab).
    let base = smin(halfPlane(variant.tilt, 0.25), halfPlane([0.36, -0.91, 0.21], 0.53), 0.010);
    base = smin(base, halfPlane([-0.64, -0.74, 0.20], 0.54), 0.010);
    base = smin(base, halfPlane([-0.10, -0.76, -0.64], 0.53), 0.010);
    base = smin(base, halfPlane([0.16, -0.74, 0.65], 0.54), 0.010);
    base = smin(base, halfPlane([0.96, 0.12, -0.25], 0.82), 0.009);
    base = smin(base, halfPlane([-0.95, 0.18, 0.25], 0.76), 0.009);
    base = smin(base, halfPlane([0.24, 0.14, 0.96], 0.66), 0.009);
    base = smin(base, halfPlane([-0.20, 0.20, -0.96], 0.58), 0.009);
    base = smin(base, halfPlane([0.74, 0.14, 0.66], 0.78), 0.009);
    let cap = smin(halfPlane([0.14, 0.97, 0.19], 0.52), halfPlane(ledgeUnderside, 0.08), 0.009);
    cap = smin(cap, halfPlane([-0.38, 0.88, -0.28], 0.54), 0.009);
    cap = smin(cap, halfPlane([-0.95, 0.18, 0.25], 0.75), 0.009);
    cap = smin(cap, halfPlane([-0.20, 0.20, -0.96], 0.57), 0.009);
    cap = smin(cap, halfPlane([0.64, 0.21, 0.74], 0.54), 0.009);
    cap = smin(cap, halfPlane([0.96, 0.16, -0.23], 0.62), 0.009);
    cap = smin(cap, halfPlane([0.22, 0.18, 0.96], 0.54), 0.009);
    shaped = smax(base, cap, 0.018);
    slip = (smoothstep(-0.18, 0.18, faultDist) - 0.5) * 0.09;
    notch = fault * 0.026;
    lip = faultLip * 0.016;
  } else {
    // Cross-jointed monolith: crisp angular tablet-crag built purely from intersecting cleavage
    // planes with shoulder bevels keeping all quadrants off the outer radius clamp, split by two
    // readable crossing joints (primary fault and aligned secondary cross-joint).
    shaped = smin(planeRadius(variant.jointA, 0.76), planeRadius(variant.jointB, 0.74), 0.010);
    shaped = smin(shaped, planeRadius([0.08, 0.99, -0.06], 0.84), 0.010);
    shaped = smin(shaped, planeRadius([0.16, 0.08, 0.98], 0.68), 0.010);
    shaped = smin(shaped, planeRadius([0.98, -0.14, 0.14], 0.82), 0.010);
    shaped = smin(shaped, halfPlane([-0.68, 0.66, 0.32], 0.70), 0.010);
    shaped = smin(shaped, halfPlane([-0.66, 0.56, -0.50], 0.74), 0.010);
    shaped = smin(shaped, halfPlane([0.54, 0.72, 0.44], 0.72), 0.010);
    shaped = smin(shaped, halfPlane([0.62, -0.58, -0.53], 0.76), 0.010);
    shaped = smin(shaped, halfPlane([-0.64, -0.62, 0.45], 0.78), 0.008);
    shaped = smin(shaped, halfPlane([-0.70, -0.50, -0.51], 0.80), 0.007);
    const slipA = (smoothstep(-0.20, 0.20, faultDist) - 0.5) * 0.19;
    const slipB = (smoothstep(-0.20, 0.20, jointBDist) - 0.5) * 0.17;
    slip = slipA + slipB;
    notch = Math.max(fault * 0.042, jointB * 0.054) + Math.min(fault, jointB) * 0.020;
    lip = faultLip * 0.024;
  }

  return Math.max(0.52, Math.min(1.1, shaped + slip - notch + lip));
}

// Per-family fractured rock silhouettes (metal, ice, crystal, exotic, gas, optic_mirror).
// Every family builds asymmetric broken geology from planar cleavage cuts, stepped fault terraces,
// and directional elongation rotated per variant so neighbours never match and none reads as a ball.
const FAMILY_ROT_YAW = Object.freeze([0.0, 1.24, 2.51, 3.82, 5.06]);
const FAMILY_ROT_PITCH = Object.freeze([0.12, -0.28, 0.34, -0.18, 0.24]);
const FAMILY_AXES = Object.freeze({
  metal: Object.freeze([[1.18, 0.68, 0.78], [0.92, 0.82, 1.14], [1.16, 0.64, 0.86], [0.84, 0.94, 1.08], [1.12, 0.74, 0.74]]),
  ice: Object.freeze([[1.20, 0.60, 0.80], [0.98, 0.72, 1.16], [1.22, 0.56, 0.74], [0.86, 0.84, 1.12], [1.16, 0.66, 0.82]]),
  crystal: Object.freeze([[1.12, 0.82, 0.80], [0.88, 0.94, 1.12], [1.16, 0.72, 0.82], [0.84, 1.00, 0.90], [1.10, 0.80, 0.84]]),
  exotic: Object.freeze([[1.18, 0.74, 0.72], [0.82, 1.02, 0.86], [1.14, 0.76, 0.90], [0.92, 0.70, 1.16], [1.08, 0.88, 0.76]]),
  gas: Object.freeze([[1.08, 0.78, 0.90], [0.92, 0.90, 0.84], [1.12, 0.72, 0.86], [0.86, 0.94, 0.98], [1.08, 0.80, 0.82]]),
  optic_mirror: Object.freeze([[1.14, 0.70, 0.92], [1.06, 0.74, 0.98], [1.16, 0.68, 0.88], [0.96, 0.78, 1.08], [1.10, 0.72, 0.90]]),
});
const CLEAVE_PLANES = Object.freeze([
  // [nx, ny, nz, dist] — unit normals slicing bold asymmetric fracture planes into the hull
  Object.freeze([0.80, 0.38, 0.46, 0.70]),
  Object.freeze([-0.68, 0.52, 0.51, 0.68]),
  Object.freeze([0.38, -0.48, -0.79, 0.72]),
  Object.freeze([-0.82, -0.26, -0.51, 0.72]),
  Object.freeze([0.14, 0.92, -0.36, 0.64]),
  Object.freeze([-0.24, -0.88, 0.41, 0.66]),
  Object.freeze([0.92, -0.18, -0.34, 0.76]),
  Object.freeze([-0.46, 0.20, -0.86, 0.72]),
]);

export function familySilhouette(x, y, z, family = 'metal', variantIndex = 0) {
  const v = ((Number(variantIndex) || 0) % 5 + 5) % 5;
  const yaw = FAMILY_ROT_YAW[v];
  const pitch = FAMILY_ROT_PITCH[v];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Rotate query vector into the variant's fractured frame so every neighbour has a distinct posture.
  const rx0 = x * cy + z * sy;
  const rz0 = -x * sy + z * cy;
  const ry = y * cp - rz0 * sp;
  const rz = y * sp + rz0 * cp;
  const rx = rx0;

  const axesTable = FAMILY_AXES[family] || FAMILY_AXES.metal;
  const [sx, syA, sz] = axesTable[v];
  let r = 1 / Math.sqrt((rx * rx) / (sx * sx) + (ry * ry) / (syA * syA) + (rz * rz) / (sz * sz));

  const cut = (nx, ny, nz, dist) => {
    const a = rx * nx + ry * ny + rz * nz;
    return a > 1e-4 ? dist / a : Infinity;
  };
  // Tight smooth-min preserves crisp angular fracture corners without zero-area slivers.
  const smin = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };

  if (family === 'optic_mirror') {
    // Sculpted cleaved dark-iron reflector monolith: crisp planar bevel cuts + stepped iron shoulders.
    const k = 0.006;
    r = smin(r, cut(0.86, 0.24, 0.45, 0.72), k);
    r = smin(r, cut(-0.84, 0.28, 0.46, 0.74), k);
    r = smin(r, cut(0.42, 0.22, -0.88, 0.70), k);
    r = smin(r, cut(-0.46, 0.26, -0.85, 0.74), k);
    r = smin(r, cut(0.08, 0.98, 0.16, 0.56), k);
    r = smin(r, cut(-0.10, -0.97, -0.20, 0.58), k);
    r = smin(r, cut(0.22, -0.32, 0.92, 0.74), k);
    r = smin(r, cut(-0.56, 0.64, 0.52, 0.70), k);
    const step = (smoothstep(-0.04, 0.04, rx * 0.72 - rz * 0.68) - 0.5) * 0.07;
    return Math.max(0.54, Math.min(1.06, r + step));
  }

  const k = family === 'ice' ? 0.008 : family === 'metal' || family === 'exotic' ? 0.012 : 0.018;
  const planeCount = family === 'ice' ? 6 : 5;
  for (let p = 0; p < planeCount; p++) {
    const plane = CLEAVE_PLANES[(p + v * 2) % CLEAVE_PLANES.length];
    const jitter = ((p * 7 + v * 13) % 5 - 2) * 0.035;
    const tighten = family === 'ice' ? -0.025 : family === 'exotic' ? -0.015 : 0.0;
    r = smin(r, cut(plane[0], plane[1], plane[2], plane[3] + jitter + tighten), k);
  }

  // Deep stepped fault terrace + cleft grooves (creates unmistakable broken quarry notches in silhouette).
  const faultCoord = rx * 0.68 - rz * 0.62 + ry * 0.39 + (v - 2) * 0.09;
  const faultStep = (smoothstep(-0.05, 0.05, faultCoord) - 0.5) * (family === 'ice' ? 0.18 : 0.14);
  const faultGroove = Math.exp(-faultCoord * faultCoord * 32) * (family === 'gas' ? 0.18 : 0.13);

  const crossCoord = rz * 0.76 + rx * 0.54 - ry * 0.36 - (v - 2) * 0.07;
  const crossStep = (smoothstep(-0.06, 0.06, crossCoord) - 0.5) * 0.09;
  const crossGroove = Math.exp(-crossCoord * crossCoord * 36) * 0.10;

  // Ridged geological crag (sharp rocky edges and chipped ribs, NOT soft sinusoidal blobs).
  const w1 = 1 - Math.abs(Math.sin(rx * 2.8 + rz * 2.3 + v * 1.9));
  const w2 = 1 - Math.abs(Math.cos(ry * 3.4 - rx * 2.6 + rz * 1.7 + v * 1.1));
  const crag = ((w1 * w1 * 0.6 + w2 * w2 * 0.4) - 0.45) * (family === 'gas' ? 0.16 : family === 'ice' ? 0.09 : 0.14);

  // Porous craters on volatile gas rock so it reads as craggy cinder/pumice stone.
  let crater = 0;
  if (family === 'gas') {
    const c1 = Math.max(0, 1 - Math.hypot(rx - 0.52, ry - 0.35, rz + 0.44) * 1.50);
    const c2 = Math.max(0, 1 - Math.hypot(rx + 0.48, ry + 0.28, rz - 0.50) * 1.55);
    const c3 = Math.max(0, 1 - Math.hypot(rx + 0.10, ry - 0.55, rz + 0.55) * 1.65);
    crater = (c1 * c1 + c2 * c2 + c3 * c3) * 0.18;
  }

  return Math.max(0.52, Math.min(1.08, r + faultStep + crossStep - faultGroove - crossGroove + crag - crater));
}

function materialRoleWeights(sample) {
  const ferrite = smoothstep(0.08, 0.78, sample.mineral);
  const fracture = smoothstep(0.2, 0.86, sample.fracture) * (1 - ferrite);
  // Accumulation needs enough area to survive the gameplay camera and mip filtering. It remains
  // gravity/orientation-linked by sample.regolith, but the response can now become a real surface
  // identity on the lower shelves instead of an imperceptible tint mixed under the matrix.
  const regolithGain = sample.variantName === 'blocky-regolith' ? 1.45 : 2.15;
  const regolith = clamp01Number(sample.regolith * regolithGain) * (1 - fracture) * (1 - ferrite);
  const matrix = Math.max(0.025, 1 - ferrite - fracture - regolith);
  const total = matrix + fracture + regolith + ferrite;
  return {
    matrix: matrix / total,
    fracture: fracture / total,
    regolith: regolith / total,
    ferrite: ferrite / total,
  };
}

const materialRoles = Object.keys(COMMON_ROCK_MATERIAL_ROLES);

function blendRoleProperty(weights, property, channel = null) {
  let value = 0;
  for (const role of materialRoles) {
    const response = COMMON_ROCK_MATERIAL_ROLES[role][property];
    value += weights[role] * (channel == null ? response : response[channel]);
  }
  return value;
}

/** Macro/mid-scale material response stored once in shared vertex attributes at geometry build. */
export function surfaceResponse(x, y, z, variantIndex = 0) {
  return responseForSample(sampleGeology(x, y, z, variantIndex));
}

// The band follows the very bedding that displaces the stone. Exposed
// graphite, rust, silt, chalk and blue slate break at the fracture wall.
const beds = {
  'slab-strata': [0.44, 0.53, 0.62],
  'shear-fault': [1.12, 0.66, 0.41],
  'blocky-regolith': [0.68, 0.57, 0.46],
  'layered-ledge': [1.35, 1.28, 1.13],
  'cross-jointed': [0.48, 0.65, 0.81],
};

export function responseForSample(sample) {
  const weights = materialRoleWeights(sample);
  const heightTone = Math.max(0.78, Math.min(1.08, 0.93 + sample.height * 0.55));
  const bed = beds[sample.variantName];
  const band = smoothstep(.48, .55, sample.strata) * (1 - smoothstep(.59, .69, sample.strata))
    * (weights.matrix + .38 * weights.regolith);
  return {
    ...sample,
    roleWeights: weights,
    baseColor: [0, 1, 2].map((channel) => (
      blendRoleProperty(weights, 'color', channel) * heightTone * (1 + band * (bed[channel] - 1))
    )),
    ao: blendRoleProperty(weights, 'ao') * (1 - .24 * weights.fracture),
    roughness: blendRoleProperty(weights, 'roughness'),
    metalness: blendRoleProperty(weights, 'metalness'),
    normalStrength: blendRoleProperty(weights, 'normalStrength'),
    roleContrast: Math.max(weights.fracture, weights.regolith, weights.ferrite),
  };
}

export function displacementScalar(x, y, z, variantIndex = 0) {
  const profile = faultProfile(x, y, z, variantIndex);
  return sampleAt(x, y, z, profile).height * profile.variant.displace;
}
