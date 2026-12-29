import * as THREE from 'three';
import {
  commitDynamicBufferOwner,
  createRowPublisher,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  unregisterDynamicBufferOwner,
} from '../dynamicBufferRanges.js';

import { resolveWeaponPresentationFamily } from '../vfxProfiles.js';
import { weaponEffectSeed } from './energyBoltPool.js';
import { PLATE_BLOCK, plateBlocks } from './plateContact.js';
import { finiteOr } from '../../core/math.js';

export const HULL_SCORCH_CAPACITY = 96;

// W2-3 — lasting enemy battle scars: a scorch burned into an enemy hull stays readable
// across the whole fight instead of evaporating in 4-8 s.
export const ENEMY_HULL_SCORCH_MIN_LIFE_S = 24;

// Cooling curve shared by the pool and the tests: heat starts at the weapon's initial
// temperature and falls with a 1.5-power blackbody tail, so scars linger visibly through
// orange and cherry before settling to charcoal.
export function scorchHeatForAge(age, life, heat0 = 0.8) {
  const l = Math.max(0.001, Number(life) || 0.001);
  const t = Math.min(1, Math.max(0, (Number(age) || 0) / l));
  const h0 = Math.min(1, Math.max(0, Number(heat0) || 0));
  return h0 * Math.pow(1 - t, 1.5);
}

// Initial scar temperature by weapon dialect. Plasma and heavy slugs strike white-hot;
// kinetic needles run cooler; pulse leaves a warm sting, not a forge mark.
const SCORCH_HEAT_BY_VARIANT = Object.freeze({
  'thermal-bolt': 1.0,
  'continuous-beam': 0.95,
  'siege-lance': 0.95,
  'concussion-slug': 0.9,
  torpedo: 0.9,
  missile: 0.85,
  railgun: 0.85,
  'vector-mine': 0.85,
  autocannon: 0.8,
  flak: 0.75,
  disruptor: 0.7,
  'pulse-bolt': 0.65,
});

export function heatForWeaponVariant(variant) {
  if (typeof variant === 'string' && SCORCH_HEAT_BY_VARIANT[variant] !== undefined) {
    return SCORCH_HEAT_BY_VARIANT[variant];
  }
  const resolved = resolveWeaponPresentationFamily(variant);
  if (resolved && resolved.variant && SCORCH_HEAT_BY_VARIANT[resolved.variant] !== undefined) {
    return SCORCH_HEAT_BY_VARIANT[resolved.variant];
  }
  return 0.8;
}

// The slot owns how long a wound stays on the ship. The weapon owns how
// quickly it loses heat. Reuse the sign of aMark.x for metal only.
const DENT = Object.freeze({ profile: -1, heatLife: 1.1, fracture: 0.28 });
const BURN = Object.freeze({ profile: -2, heatLife: 3.4, fracture: 0.34 });
const CUT = Object.freeze({ profile: -3, heatLife: 2.2, fracture: 0.30 });
const PULSE = Object.freeze({ profile: -2, heatLife: 1.5, fracture: 0.14 });

export function metalScarForVariant(variant) {
  switch (variant) {
    case 'thermal-bolt':
    case 'torpedo':
    case 'vector-mine':
    case 'missile': return BURN;
    case 'siege-lance':
    case 'continuous-beam': return CUT;
    case 'pulse-bolt': return PULSE;
    default: return DENT;
  }
}

/**
 * What kind of mark a contact leaves. Before this, every scar in the game — a slug through a hull,
 * a mining head working an ore face, a chip off an ice body — was the same molten blackbody gouge.
 * The mark is part of the material's identity, so it gets the same treatment the impact grammar
 * gives the burst: rock chips out to a fresh pale face, ice frosts and sublimates, ceramic crazes.
 *
 * `scorch` is the default and is bit-for-bit the behaviour every existing caller already gets.
 */
export const CONTACT_MARK_KINDS = Object.freeze({
  scorch: 0,
  gouge: 1,
  frost: 2,
  craze: 3,
  mineralSplash: 4,
  thermalSeat: 5,
  inductionBranch: 6,
});

/** Map a material id from the impact grammar onto the mark this surface actually takes. */
export function markKindForMaterial(materialId) {
  switch (materialId) {
    case 'rock': return CONTACT_MARK_KINDS.gouge;
    case 'ice': return CONTACT_MARK_KINDS.frost;
    case 'ceramic': return CONTACT_MARK_KINDS.craze;
    default: return CONTACT_MARK_KINDS.scorch;
  }
}

const VERTEX_SHADER = /* glsl */`
  uniform highp sampler2D receiverFaces;
  attribute vec3 aPos;
  attribute vec3 aNormal;
  attribute vec4 aSize; // width, height, opacity, heat (0 cold .. 1 white-hot)
  attribute vec3 aColor;
  attribute vec3 aMark; // kind+phase for transient reactions, fracture, stable seed
  attribute vec4 aSurface; // world-space receiver centre XYZ and approximate collision radius
  attribute vec4 aSkid; // surface-projected shot skid axis XYZ (0 = round mark) + stretch
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vHeat;
  varying float vCut;
  varying float vSeed;
  varying float vKind;
  varying float vFracture;
  void main() {
    vUv = uv;
    vColor = aColor;
    vOpacity = aSize.z;
    vHeat = aSize.w;
    vCut = step(aSkid.w, 0.0);
    vKind = aMark.x;
    vFracture = aMark.y;
    vSeed = aMark.z;
    vec3 n = normalize(aNormal);
    // The card's width axis (uv.x, aSize.x) aligns with the incoming shot's surface-projected
    // skid when the mark carries one (inf-scar-skid): a grazing hit smears downrange, a head-on
    // strike (zero skid) keeps the legacy frame. Same two-step cross construction as the legacy
    // path, so handedness never flips between the two frames.
    vec3 skid = aSkid.xyz;
    vec3 tangent = abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    if (dot(skid, skid) > 0.01) {
      vec3 along = skid - n * dot(n, skid);
      if (dot(along, along) > 0.0001) tangent = along;
    }
    vec3 bitangent = normalize(cross(n, tangent));
    tangent = normalize(cross(bitangent, n));
    vec3 world = aPos + n * 0.16
      + tangent * (uv.x - 0.5) * aSize.x
      + bitangent * (uv.y - 0.5) * aSize.y;
    if (aSurface.w < 0.0) {
      // Rasterize only real plate triangles. Project the mark into their UVs,
      // so a hollow or a concavity has no fragments, even at a grazing angle.
      if (gl_VertexID >= int(aSurface.y)) {
        gl_Position = vec4(2., 2., 2., 1.);
        return;
      }
      vec3 vertex = texelFetch(receiverFaces, ivec2(gl_VertexID, int(aSurface.x)), 0).xyz;
      world = (instanceMatrix * vec4(vertex, 1.)).xyz;
      vec3 delta = world - aPos;
      vUv = vec2(.5) + vec2(dot(delta, tangent), dot(delta, bitangent)) / aSize.xy;
    } else if (aSurface.w > 0.0) {
      // Approximate receiver sphere, no per-particle physics or new draw. The authored rock
      // depth test occludes the patch; irregular concavities remain a known R1 limitation.
      vec3 fromCentre = world - aSurface.xyz;
      float lengthToCentre = length(fromCentre);
      if (lengthToCentre > 0.001) {
        world = aSurface.xyz + fromCentre / lengthToCentre * (aSurface.w + 0.19);
      }
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */`
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vHeat;
  varying float vCut;
  varying float vSeed;
  varying float vKind;
  varying float vFracture;
  // Blackbody cooling ramp: white-hot core, fiery orange, deep cherry red, ember,
  // and finally cold charcoal. Temperature, not opacity, carries the fade.
  vec3 scorchBlackbody(float h) {
    vec3 charcoal = vec3(0.05, 0.04, 0.045);
    vec3 ember = vec3(0.30, 0.04, 0.015);
    vec3 cherry = vec3(0.78, 0.10, 0.02);
    vec3 orange = vec3(1.0, 0.42, 0.06) * 1.6;
    vec3 white = vec3(1.0, 0.97, 0.90) * 2.4;
    vec3 col = mix(charcoal, ember, smoothstep(0.0, 0.22, h));
    col = mix(col, cherry, smoothstep(0.18, 0.45, h));
    col = mix(col, orange, smoothstep(0.42, 0.68, h));
    col = mix(col, white, smoothstep(0.66, 0.92, h));
    return col;
  }
  // Radial crack field: straight fractures running out of the contact, their count rising with
  // how far the surface has been worked. This is what makes a mining face read as PROGRESSING
  // rather than as one mark getting bigger.
  float radialCracks(vec2 d, float r, float fracture, float seed) {
    float spokes = 3.0 + floor(fracture * 5.0);
    float a = atan(d.y, d.x) + seed * 6.2831;
    float ridge = abs(fract(a * spokes / 6.2831 + 0.5) - 0.5) * 2.0;
    float width = 0.16 + 0.10 * fracture;
    float filtered = max(width, fwidth(ridge));
    float line = (1.0 - smoothstep(0.0, filtered, ridge)) * width / filtered;
    return line * (1.0 - smoothstep(0.2, 1.05, r)) * smoothstep(0.03, 0.30, r);
  }

  void main() {
    if (any(lessThan(vUv, vec2(0.))) || any(greaterThan(vUv, vec2(1.)))) discard;
    vec2 d = vUv * 2.0 - 1.0;
    // Irregular gouge edge: a carved wound, not a printed disc.
    float wob = sin(vUv.x * 17.0 + vSeed * 12.9) * sin(vUv.y * 13.0 - vSeed * 7.7);
    // A travelling cutter keeps the leading end molten and its wake charcoal.
    float r = length(vec2(d.x * (1.0 - 0.55 * vCut), d.y)) + wob * 0.07;
    float scorch = 1.0 - smoothstep(0.15, 1.0, r);
    // The core stays molten longest; the rim cools first.
    float core = 1.0 - smoothstep(0.05, 0.62, r);
    float heat = clamp(vHeat * (0.45 + 0.55 * core) * mix(1.0, 0.42 + 0.58 * vUv.x, vCut), 0.0, 1.0);
    vec3 molten = scorchBlackbody(heat);
    // Weapon tint survives only as a faint rim stain over the charcoal.
    float rim = (1.0 - smoothstep(0.45, 0.9, r)) * smoothstep(0.05, 0.5, r);
    vec3 col = mix(molten, vColor * 0.35, rim * 0.4 * (1.0 - heat));
    col = mix(col, vec3(0.022, 0.012, 0.009), rim * 0.86);
    float alpha = (scorch * 0.85 + rim * 0.45) * vOpacity;

    if (vKind < -0.5) {
      // The deformation survives the heat. Grazing strikes inherit the
      // plate-local tangent, so the lips turn with the receiver.
      float wear = vFracture;
      float edge = 0.28 + wear * 0.19;
      float profile = r;
      float cracks = 0.0;
      if (vKind < -2.5) {
        profile = length(vec2(d.x * 0.62, d.y * 1.95)) + wob * 0.05;
      } else if (vKind < -1.5) {
        // Blistered pool with a bead of melt settled around its perimeter.
        profile = r + wob * 0.065;
        edge += 0.09;
      } else {
        profile = length(vec2(d.x * 0.88, d.y * 1.22)) + wob * 0.10;
        cracks = radialCracks(d, r, wear, vSeed) * wear;
      }
      float aa = clamp(fwidth(profile), 0.045, 0.30);
      float lip = 1.0 - smoothstep(0.02, 0.09 + aa, abs(profile - edge));
      float pit = 1.0 - smoothstep(edge - aa, edge + aa, profile);
      float top = clamp(0.42 + d.y + wob * 0.31, 0.0, 1.0);
      vec3 cold = vec3(0.019, 0.015, 0.018) + vec3(0.40, 0.38, 0.34) * top * lip;
      float hot = vHeat * max(cracks, pit * 0.82 + lip * 0.35);
      col = mix(cold, scorchBlackbody(hot), smoothstep(0.0, 0.19, hot));
      alpha = max(max(pit, lip), max(scorch * 0.68, cracks)) * vOpacity;
    } else if (vKind > 0.5 && vKind < 4.0) {
      float cracks = radialCracks(d, r, vFracture, vSeed);
      if (vKind < 1.5) {
        // GOUGE. Rock does not melt, it chips: a dark shadowed rim around a FRESH pale face that
        // the surrounding weathered surface has not had time to darken, plus radial cracks.
        vec3 fresh = vColor * (1.15 + 0.35 * core);
        vec3 shadow = vColor * 0.18;
        col = mix(shadow, fresh, core);
        col = mix(col, fresh * 1.35, cracks * 0.55);
        // A little residual heat only where a beam actually cut. No blackbody glow.
        col += vec3(1.0, 0.44, 0.10) * heat * 0.55 * core;
        alpha = (scorch * 0.92 + cracks * 0.35) * vOpacity;
      } else if (vKind < 2.5) {
        // FROST. Ice takes a bright rime rim and a sublimated, near-transparent centre, so the
        // mark reads as material LEAVING rather than as material charring.
        float rime = smoothstep(0.35, 0.95, r) * (1.0 - smoothstep(0.92, 1.05, r));
        vec3 pale = vColor * 1.25 + vec3(0.18, 0.24, 0.30);
        col = mix(pale * 0.55, pale * 1.5, rime);
        col = mix(col, pale * 1.8, cracks * 0.4);
        alpha = (rime * 0.85 + cracks * 0.3 + scorch * 0.16) * vOpacity;
      } else {
        // CRAZE. Ceramic keeps its face and fails as a dense web of fine bright cracks.
        float web = radialCracks(d, r, min(1.0, vFracture + 0.55), vSeed + 0.37);
        float fine = radialCracks(d * 1.7, r, 1.0, vSeed + 0.71);
        float net = max(web, fine * 0.7);
        col = mix(vColor * 0.55, vColor * 1.6 + vec3(0.2), net);
        alpha = (net * 0.9 + scorch * 0.22) * vOpacity;
      }
    }

    if (vKind >= 4.0) {
      // The receiver answers the real contact. Mineral, heat and charge each have their own
      // distinct aftermath, not one uniformly illuminated expanding/moving object.
      float progress = fract(vKind);
      float nature = floor(vKind);
      float angle = atan(d.y, d.x);
      float sector = sin(angle * 7.0 + vSeed * 6.2831) * 0.09
        + sin(angle * 13.0 - vSeed * 12.83) * 0.045;
      float skew = dot(d, vec2(cos(vSeed * 6.2831), sin(vSeed * 6.2831)));
      float rBroken = r + sector * smoothstep(0.10, 0.8, r);
      float footprint = 1.0 - smoothstep(0.68, 0.93, rBroken);
      float reach = smoothstep(rBroken * 0.45, rBroken * 0.45 + 0.13, progress * 1.9 + 0.08);
      float cooling = 1.0 - smoothstep(0.42, 0.98, progress);
      float ignition = exp(-progress * 16.0) * exp(-rBroken * rBroken * 14.0);
      float cracks = radialCracks(d + skew * vec2(0.035, -0.026), rBroken, 0.82, vSeed);
      if (nature < 4.5) {
        float fresh = footprint * reach * (0.55 + 0.45 * max(0.0, sin(angle * 6.0 + vSeed * 10.0)));
        col = mix(vec3(0.09, 0.105, 0.12), vec3(0.67, 0.77, 0.79), fresh);
        col += vec3(1.75, 1.45, 0.94) * (ignition * 3.0 + cracks * cooling * 0.48);
        alpha = (fresh * 0.75 + cracks * 0.55 + ignition) * cooling * vOpacity;
      } else if (nature < 5.5) {
        float tongues = smoothstep(0.47, 0.82,
          0.5 + 0.3 * sin(angle * 5.0 + vSeed * 8.0 + rBroken * 10.0)
          + 0.18 * sin(angle * 11.0 - rBroken * 17.0));
        float hot = footprint * reach * tongues * exp(-progress * 5.0);
        col = vec3(0.12, 0.037, 0.018) + vec3(3.2, 1.15, 0.27) * hot
          + vec3(3.1, 2.8, 2.1) * ignition;
        alpha = (footprint * 0.40 + hot * 0.75 + ignition) * cooling * vOpacity;
      } else {
        float forks = max(cracks, radialCracks(d * 1.33, rBroken, 0.75, vSeed + 0.41));
        float charge = forks * footprint * reach * exp(-progress * 4.0);
        col = vec3(0.04, 0.07, 0.11) + vec3(0.38, 1.55, 3.05) * charge
          + vec3(2.0, 2.5, 3.1) * ignition;
        alpha = (charge + ignition + footprint * 0.10) * cooling * vOpacity;
      }
    }
    // GRAPHICS BAR: the wobbled radius let the char and crack terms reach the quad's edge
    // midpoints at a few percent alpha, which drew a faint hard-edged card at grazing angles.
    // Every mark kind now reaches exactly zero inside the quad.
    alpha *= 1.0 - smoothstep(0.80, 0.97, max(abs(d.x), abs(d.y)));
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const SCORCH_STRIDE = 24;
const FACE_VERTICES = 384;
const tri = new THREE.Triangle(), centre = new THREE.Vector3(), closest = new THREE.Vector3();
const faceNormal = new THREE.Vector3(), outward = new THREE.Vector3();
const inversePart = new THREE.Matrix4();

export function onVisiblePlate(part, anchor) {
  for (let node = part; node; node = node.parent) {
    if (!node.visible && !(node === part && anchor.userData.asteroidInstanceBody === part
      && part.userData.asteroidInstanceAdopted)) return false;
    if (node === anchor) return true;
  }
  return false;
}

// One fixed texture row per pool slot, independent of instance compaction.
// Keep the nearest triangles on dense receivers. Saturation can trim a mark
// but can never substitute a rectangle across a gap.
function gatherFaces(slot, anchor, texture, row) {
  const part = slot.part, geometry = part.geometry;
  const pos = geometry.attributes.position, index = geometry.index;
  inversePart.copy(part.matrixWorld).invert();
  const scale = inversePart.getMaxScaleOnAxis();
  inversePart.multiply(anchor.matrixWorld);
  centre.set(slot.localX, slot.localY, slot.localZ).applyMatrix4(inversePart);
  outward.set(slot.nx, slot.ny, slot.nz).transformDirection(inversePart);
  const radius = .5 * Math.hypot(slot.width, slot.height) * scale;
  const minX = centre.x - radius, maxX = centre.x + radius;
  const minY = centre.y - radius, maxY = centre.y + radius;
  const minZ = centre.z - radius, maxZ = centre.z + radius;
  const distances = slot.distances ||= new Float32Array(FACE_VERTICES / 3);
  const data = texture.image.data;
  let count = 0, worst = 0;
  const end = Math.min(index?.count ?? pos.count, geometry.drawRange.start + geometry.drawRange.count);
  const bounds = plateBlocks(geometry);
  let next = 0;
  for (let i = geometry.drawRange.start; i + 2 < end; i += 3) {
    if (bounds && i >= next) {
      const block = Math.floor(i / PLATE_BLOCK), j = block * 6;
      next = (block + 1) * PLATE_BLOCK;
      if (bounds[j] > maxX || bounds[j + 1] > maxY || bounds[j + 2] > maxZ
          || bounds[j + 3] < minX || bounds[j + 4] < minY || bounds[j + 5] < minZ) {
        i = next - 3;
        continue;
      }
    }
    tri.a.fromBufferAttribute(pos, index ? index.getX(i) : i);
    tri.b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1);
    tri.c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2);
    // Reject only triangles wholly beyond one face of the mark's bounding
    // cube. A distant centroid alone can still belong to a crossing plate.
    const { a, b, c } = tri;
    if ((a.x < minX && b.x < minX && c.x < minX) || (a.x > maxX && b.x > maxX && c.x > maxX)
      || (a.y < minY && b.y < minY && c.y < minY) || (a.y > maxY && b.y > maxY && c.y > maxY)
      || (a.z < minZ && b.z < minZ && c.z < minZ) || (a.z > maxZ && b.z > maxZ && c.z > maxZ)) continue;
    if (tri.getNormal(faceNormal).dot(outward) <= 0) continue;
    const distance = tri.closestPointToPoint(centre, closest).distanceToSquared(centre);
    if (distance > radius * radius) continue;
    const full = count === distances.length;
    if (full && distance >= distances[worst]) continue;
    const at = full ? worst : count++;
    distances[at] = distance;
    const base = (row * FACE_VERTICES + at * 3) * 4;
    tri.a.toArray(data, base);
    tri.b.toArray(data, base + 4);
    tri.c.toArray(data, base + 8);
    if (full) {
      worst = 0;
      for (let j = 1; j < count; j++) if (distances[j] > distances[worst]) worst = j;
    } else if (distance > distances[worst]) worst = at;
  }
  slot.faceCount = count * 3;
  slot.faceGeometry = geometry;
  slot.faceX = slot.localX; slot.faceY = slot.localY; slot.faceZ = slot.localZ;
  slot.faceWidth = slot.width; slot.faceHeight = slot.height;
}

export class HullScorchPool {
  constructor(scene, options = {}) {
    this.capacity = Math.max(1, options.capacity || HULL_SCORCH_CAPACITY);
    this.slots = Array.from({ length: this.capacity }, () => ({
      alive: 0,
      targetId: null,
      localX: 0,
      localY: 0,
      localZ: 0,
      nx: 1,
      ny: 0,
      nz: 0,
      width: 1.6,
      height: 1.1,
      life: 4,
      age: 0,
      opacity: 1,
      heat0: 0.8,
      markKind: 0,
      fracture: 0,
      seed: 0,
      surfaceSplash: false,
      r: 0.2,
      g: 0.55,
      b: 0.85,
      attached: false,
      persistent: false,
      boundKey: null,
      scarId: null,
      skidX: 0,
      skidY: 0,
      skidZ: 0,
      stretch: 1,
      cutKey: null, cutOwner: null, cutSource: null, cutLife: null, cutBurst: null, cutTick: -1,
      startX: 0, startY: 0, startZ: 0, endX: 0, endY: 0, endZ: 0,
    }));
    // Keep the legacy subdivided splash in the first 150 vertices. The
    // remaining triangles collapse to zero area for unattached instances.
    const plane = new THREE.PlaneGeometry(1, 1, 5, 5);
    this.geometry = new THREE.BufferGeometry();
    this.cardVertices = plane.index.count;
    const uv = new THREE.BufferAttribute(new Float32Array(FACE_VERTICES * 2), 2);
    for (let i = 0; i < plane.index.count; i++) uv.copyAt(i, plane.attributes.uv, plane.index.getX(i));
    this.geometry.setAttribute('uv', uv);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FACE_VERTICES * 3), 3));
    plane.dispose();
    this.faces = new THREE.DataTexture(new Float32Array(FACE_VERTICES * this.capacity * 4),
      FACE_VERTICES, this.capacity, THREE.RGBAFormat, THREE.FloatType);
    this.faces.needsUpdate = true;
    this.faceRows = createRowPublisher(this.faces, 4);
    this.updateSerial = 0;
    this.partUpdates = new WeakMap();
    this.stream = new THREE.InstancedInterleavedBuffer(new Float32Array(this.capacity * SCORCH_STRIDE), SCORCH_STRIDE);
    this.stream.setUsage(THREE.DynamicDrawUsage);
    this.pos = new THREE.InterleavedBufferAttribute(this.stream, 3, 0);
    this.normal = new THREE.InterleavedBufferAttribute(this.stream, 3, 3);
    this.size = new THREE.InterleavedBufferAttribute(this.stream, 4, 6);
    this.color = new THREE.InterleavedBufferAttribute(this.stream, 3, 10);
    this.mark = new THREE.InterleavedBufferAttribute(this.stream, 3, 13);
    this.surface = new THREE.InterleavedBufferAttribute(this.stream, 4, 16);
    this.skid = new THREE.InterleavedBufferAttribute(this.stream, 4, 20);
    this.geometry.setAttribute('aPos', this.pos);
    this.geometry.setAttribute('aNormal', this.normal);
    this.geometry.setAttribute('aSize', this.size);
    this.geometry.setAttribute('aColor', this.color);
    this.geometry.setAttribute('aMark', this.mark);
    this.geometry.setAttribute('aSurface', this.surface);
    this.geometry.setAttribute('aSkid', this.skid);
    this.material = new THREE.ShaderMaterial({
      uniforms: { receiverFaces: { value: this.faces } },
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'SF_WeaponHullScorch';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.plateRows = createRowPublisher(this.mesh.instanceMatrix);
    this._cursor = 0;
    this._spawnSerial = 0;
    this.live = 0;
    this.cutHeads = new Map();
    this.retainedScars = [];
    this._disposed = false;
    this.dynamicBufferOwner = scene ? registerDynamicBufferOwner(scene, {
      id: 'weapon-hull-scorch',
      mesh: this.mesh,
      attributes: [{ name: 'scorch', attribute: this.stream }],
    }) : null;
    if (scene) scene.add(this.mesh);
  }

  // A single short-lived thermal tongue per beam, refreshed in place.
  // No persistent history and no independent sprite emitter on the twin path.
  workFace(p, local, nx, nz, flash, y = .35, ny = .25) {
    const tick = p.simTick ?? p.tick;
    if (p.beamKey == null || !Number.isSafeInteger(tick)) return;
    let slot = this.slots.find(s => s.alive && s.workKey === p.beamKey
      && s.targetId === p.contactId && s.workLife === p.contactLife && s.workOwner === p.ownerId);
    if (!slot) {
      const i = this.spawn({ targetId: p.contactId, ephemeral: true, surfaceSplash: true,
        markKind: CONTACT_MARK_KINDS.thermalSeat, width: 1.35, height: .85, opacity: flash });
      if (i < 0) return;
      slot = this.slots[i];
      Object.assign(slot, { workKey: p.beamKey, workLife: p.contactLife, workOwner: p.ownerId, life: .16 });
    }
    if (slot.workTick === tick) return;
    Object.assign(slot, { workTick: tick, localX: local.x, localY: y, localZ: local.z,
      nx, ny, nz, age: .025, heat0: flash, opacity: flash });
  }

  endCut(key) {
    this.cutHeads.delete(key);
  }

  // Only a live slot may be a head. Extend a short chord in receiver space, then
  // leave it cooling and continue from the last real point. Never bridge a gap.
  cut(p, seat, flash) {
    const key = p.beamKey, tick = p.simTick ?? p.tick;
    if (key == null || !Number.isSafeInteger(tick) || !seat.attached) return;
    let head = this.cutHeads.get(key);
    const same = head?.alive && head.targetId === p.contactId && head.cutLife === p.contactLife
      && head.part === seat.part && head.boundKey === seat.boundKey && head.cutBurst === p.beamBurst
      && head.cutOwner === p.ownerId && head.cutSource === p.sourceLife;
    if (same && head.cutTick === tick) return;
    const join = same && tick === head.cutTick + 1
      && Math.hypot(seat.x - head.endX, seat.y - head.endY, seat.z - head.endZ) <= 1.5;
    if (!join || Math.hypot(seat.x - head.startX, seat.y - head.startY, seat.z - head.startZ) > 2.5) {
      const x = join ? head.endX : seat.x, y = join ? head.endY : seat.y, z = join ? head.endZ : seat.z;
      const index = this.spawn({
        attached: true, part: seat.part, boundKey: seat.boundKey, targetId: p.contactId, ephemeral: true,
        localX: x, localY: y, localZ: z, nx: seat.nx, ny: seat.ny, nz: seat.nz,
        width: .7, height: .55, life: 1.6, heat: flash, r: 1, g: .24, b: .04,
      });
      if (index < 0) return;
      head = this.slots[index];
      Object.assign(head, { cutKey: key, cutOwner: p.ownerId, cutSource: p.sourceLife,
        cutLife: p.contactLife, cutBurst: p.beamBurst, startX: x, startY: y, startZ: z });
      this.cutHeads.set(key, head);
    }
    head.cutTick = tick;
    head.endX = seat.x; head.endY = seat.y; head.endZ = seat.z;
    head.localX = (head.startX + seat.x) * .5;
    head.localY = (head.startY + seat.y) * .5;
    head.localZ = (head.startZ + seat.z) * .5;
    const dx = seat.x - head.startX, dy = seat.y - head.startY, dz = seat.z - head.startZ;
    const length = Math.hypot(dx, dy, dz);
    const inv = length > .001 ? 1 / length : 0;
    head.skidX = dx * inv; head.skidY = dy * inv; head.skidZ = dz * inv;
    head.width = .7 + length;
    head.age = .08;
    head.heat0 = flash;
  }

  spawn(spec) {
    let slot = -1;
    for (let n = 0; n < this.capacity; n++) {
      const i = this._cursor;
      this._cursor = (this._cursor + 1) % this.capacity;
      if (!this.slots[i].alive) { slot = i; break; }
    }
    if (slot < 0) {
      for (let n = 0; n < this.capacity; n++) {
        const i = this._cursor;
        this._cursor = (this._cursor + 1) % this.capacity;
        if (!this.slots[i].persistent) { slot = i; break; }
      }
    }
    // Optional player splashes must never evict persistent damage history.
    if (slot < 0 && (spec.surfaceSplash === true || spec.ephemeral === true)) return -1;
    if (slot < 0) {
      slot = this._cursor;
      this._cursor = (this._cursor + 1) % this.capacity;
    }
    const s = this.slots[slot];
    // Quiet settled flight: update walked CAP + commit(0) every frame. Trust live
    // (spawn ++ when taking a dead slot / retire -- / dispose clear); picture unchanged at 0.
    if (s.cutKey != null && this.cutHeads.get(s.cutKey) === s) this.endCut(s.cutKey);
    s.cutKey = s.cutLife = s.workKey = s.workTick = null;
    s.part = spec.part ?? null;
    s.faceGeometry = null;
    const wasAlive = !!s.alive;
    s.alive = 1;
    if (!wasAlive) this.live += 1;
    s.targetId = spec.targetId != null ? spec.targetId : null;
    s.localX = finiteOr(spec.localX, 0);
    s.localY = finiteOr(spec.localY, 0);
    s.localZ = finiteOr(spec.localZ, 0);
    s.nx = finiteOr(spec.nx, 1);
    s.ny = finiteOr(spec.ny, 0);
    s.nz = finiteOr(spec.nz, 0);
    s.width = spec.width || 1.6;
    s.height = spec.height || 1.1;
    s.life = Math.max(0.6, spec.life || 4);
    if (spec.targetId != null && !spec.persistent && !spec.ephemeral
      && (spec.markKind == null || spec.markKind === CONTACT_MARK_KINDS.scorch)) {
      s.life = Math.max(ENEMY_HULL_SCORCH_MIN_LIFE_S, finiteOr(spec.life, 4));
    }
    s.metalProfile = spec.metal?.profile || 0;
    s.heatLife = spec.metal?.heatLife || spec.heatLife || 0;
    s.age = 0;
    s.opacity = Math.max(0, finiteOr(spec.opacity, 1));
    s.heat0 = Math.min(1, Math.max(0, finiteOr(spec.heat, 0.8)));
    // Default 0 (scorch) and 0 (fresh) keep every existing caller's mark exactly as it was.
    s.markKind = Math.max(0, Math.min(6, Math.round(finiteOr(spec.markKind, 0))));
    s.surfaceSplash = spec.surfaceSplash === true;
    s.fracture = Math.min(1, Math.max(0, finiteOr(spec.fracture, spec.metal?.fracture || 0)));
    s.seed = Number.isFinite(spec.seed) ? spec.seed : weaponEffectSeed(`${s.targetId}:${++this._spawnSerial}`);
    s.r = finiteOr(spec.r, 0.2);
    s.g = finiteOr(spec.g, 0.55);
    s.b = finiteOr(spec.b, 0.85);
    s.attached = spec.attached === true;
    s.persistent = spec.persistent === true;
    s.boundKey = spec.boundKey != null ? spec.boundKey : null;
    s.scarId = spec.scarId != null ? spec.scarId : null;
    // Skid axis (hull-local or world per `attached`) + stretch along it. All zero / 1 keeps
    // the legacy round mark bit-for-bit (inf-scar-skid).
    s.skidX = finiteOr(spec.skidX, 0);
    s.skidY = finiteOr(spec.skidY, 0);
    s.skidZ = finiteOr(spec.skidZ, 0);
    s.stretch = Math.min(1 + 2.35, Math.max(1, finiteOr(spec.stretch, 1)));
    if (s.attached && s.stretch > 1) {
      // Keep the tangent chord inside the local plate footprint. The mark's
      // existing depth test handles occlusion by the receiving mesh.
      const radius = Math.hypot(s.localX, s.localY, s.localZ);
      s.width = Math.min(s.width, Math.max(.4, radius * .72));
      s.height /= Math.sqrt(s.stretch);
    }
    return slot;
  }

  // Drop transient flashes for one entity. Persistent scars and the shared material stay.
  releaseTransient(entityId = null) {
    let alive = 0;
    for (const s of this.slots) {
      if (!s.alive) continue;
      if (!s.persistent && (entityId == null || s.targetId === entityId)) {
        if (s.cutKey != null && this.cutHeads.get(s.cutKey) === s) this.endCut(s.cutKey);
        s.alive = 0;
        continue;
      }
      alive++;
    }
    this.live = alive;
    return alive;
  }

  update(dt, resolvePose) {
    // Quiet path: capacity walk + 5-attr commit(0) when live===0 was pure CPU;
    // mesh already count=0/visible=false after the frame that retired the last slot.
    // Keep one idle publish when mesh.count>0 so a trailing clear still hides.
    if (!(this.live > 0) && !(this.mesh.count > 0)) return 0;
    this.updateSerial++;
    let vertices = 0;
    let drawn = 0;
    let alive = 0;
    const step = Math.max(0, finiteOr(dt, 0));
    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      if (s.persistent) {
        if (s.age < s.life) s.age = Math.min(s.life, s.age + step);
      } else {
        s.age += step;
        if (s.age >= s.life) {
          if (s.cutKey != null && this.cutHeads.get(s.cutKey) === s) this.endCut(s.cutKey);
          s.alive = 0;
          continue;
        }
      }
      let x = s.localX;
      let y = s.localY;
      let z = s.localZ;
      let nx = s.nx;
      let ny = s.ny;
      let nz = s.nz;
      let pose = null;
      if (resolvePose) {
        pose = resolvePose(s);
        // false retires a transient flash. null holds the slot and draws nothing,
        // so a LOD/refit gap cannot publish the local offset as a world card.
        if (pose === false) {
          if (!s.persistent) {
            s.alive = 0;
            continue;
          }
          alive++;
          continue;
        }
        if (!pose) {
          alive++;
          continue;
        }
        x = pose.x; y = pose.y; z = pose.z;
        if (pose.nx != null) { nx = pose.nx; ny = pose.ny; nz = pose.nz; }
      }
      alive++;
      const fadeRaw = (s.age < 0.08 ? s.age / 0.08 : Math.max(0, 1 - (s.age - 0.08) / (s.life - 0.08))) * s.opacity;
      const fade = s.persistent ? Math.max(fadeRaw, 0.7 * s.opacity) : fadeRaw;
      const heat = scorchHeatForAge(s.age, s.heatLife || s.life, s.heat0);
      this.pos.setXYZ(drawn, x, y, z);
      this.normal.setXYZ(drawn, nx, ny, nz);
      this.size.setXYZW(drawn, s.width, s.height, fade, heat);
      const poseSkid = pose && pose.skidX != null;
      this.skid.setXYZW(drawn,
        poseSkid ? pose.skidX : s.skidX,
        poseSkid ? pose.skidY : s.skidY,
        poseSkid ? pose.skidZ : s.skidZ,
        s.cutKey != null ? 0 : s.stretch);
      this.color.setXYZ(drawn, s.r, s.g, s.b);
      this.mark.setXYZ(drawn,
        s.surfaceSplash ? s.markKind + Math.min(0.98, s.age / s.life * 0.98) : s.markKind || s.metalProfile,
        s.fracture, s.seed);
      if (s.part && pose?.anchor) {
        const part = s.part;
        if (!onVisiblePlate(part, pose.anchor)) continue;
        if (this.partUpdates.get(part) !== this.updateSerial) {
          part.updateWorldMatrix(true, false);
          this.partUpdates.set(part, this.updateSerial);
        }
        if (s.faceGeometry !== part.geometry || s.faceX !== s.localX || s.faceY !== s.localY
          || s.faceZ !== s.localZ || s.faceWidth !== s.width || s.faceHeight !== s.height) {
          gatherFaces(s, pose.anchor, this.faces, i);
          // The shader only samples the selected triangles in this slot's row.
          this.faceRows.mark(i * FACE_VERTICES, s.faceCount);
        }
        if (!s.faceCount) continue;
        vertices = Math.max(vertices, s.faceCount);
        const packed = this.mesh.instanceMatrix.array;
        const matrix = part.matrixWorld.elements;
        for (let j = 0; j < 16; j++) {
          if (packed[drawn * 16 + j] === Math.fround(matrix[j])) continue;
          this.mesh.setMatrixAt(drawn, part.matrixWorld);
          this.plateRows.mark(drawn);
          break;
        }
        this.surface.setXYZW(drawn, i, s.faceCount, 0, -1);
      } else {
        vertices = Math.max(vertices, this.cardVertices);
        if (s.surfaceSplash && Number.isFinite(pose?.surfaceRadius) && pose.surfaceRadius > 0) {
          this.surface.setXYZW(drawn, pose.surfaceX, pose.surfaceY, pose.surfaceZ, pose.surfaceRadius);
        } else this.surface.setXYZW(drawn, 0, 0, 0, 0);
      }
      drawn++;
    }
    // Trim only the shared tail. Cards have degenerate triangles beyond the
    // plane indices, and projected marks clip vertices past their face count.
    if (drawn) this.geometry.setDrawRange(0, vertices);
    this.faceRows.flush();
    this.plateRows.flush();
    this.live = alive;
    if (this.dynamicBufferOwner) {
      if (drawn) markDynamicBufferItems(this.dynamicBufferOwner, 0, 0, drawn);
      commitDynamicBufferOwner(this.dynamicBufferOwner, drawn);
    } else {
      this.mesh.count = drawn;
      if (drawn) {
        this.stream.clearUpdateRanges();
        this.stream.addUpdateRange(0, drawn * SCORCH_STRIDE);
        this.stream.needsUpdate = true;
      }
    }
    this.mesh.visible = drawn > 0;
    return drawn;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.cutHeads.clear();
    const retained = [];
    for (const s of this.slots) {
      if (!s.alive || !s.persistent) continue;
      retained.push({
        scarId: s.scarId,
        targetId: s.targetId,
        boundKey: s.boundKey,
        localX: s.localX,
        localY: s.localY,
        localZ: s.localZ,
        nx: s.nx,
        ny: s.ny,
        nz: s.nz,
        skidX: s.skidX,
        skidY: s.skidY,
        skidZ: s.skidZ,
        stretch: s.stretch,
      });
    }
    this.retainedScars = retained;
    unregisterDynamicBufferOwner(this.dynamicBufferOwner);
    this.dynamicBufferOwner = null;
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
    this.mesh.dispose();
    this.faces.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.live = 0;
    for (const s of this.slots) {
      s.alive = 0;
      s.part = s.faceGeometry = null;
    }
  }
}
