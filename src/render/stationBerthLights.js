// Station berth floodlights — the fixtures on the hull become real light.
//
// The assets job modelled the lamps: every berth of the Helios trade hub carries a
// floodlight mast whose lens node is named `Light_Berth_<n>_Beacon_Amber_floodlamp`
// (LOD0/LOD1 variants) and a green lane-beacon post beside it. The lane beacons stay
// signage (`dockApproachBeacons.js`); this layer makes the modelled floodlight lenses
// light the world:
//
//   one lamp, one light  each live fixture claims ONE sustained slot from the existing
//                        event-light pool through the station owner's preset in
//                        vfxColorLightDirector.js. Yards and outlaws use sodium.
//                        The lens is a solid fixture on the station.
//   one deck pool        ONE soft elliptical splat under each lit mast, written into a
//                        single shared mesh with an additive radial mask. The old sodium
//                        rig cards in apronFloodlights.js are deleted for stations that
//                        carry these fixtures — the modelled mast replaces the card.
//   nearest first        at most BERTH_FLOOD_MAX_LIVE fixtures are lit, nearest the
//                        player first; the pool's own sustained-resident cap and the
//                        farthest-first eviction below keep combat cues fed.
//
// Pure decision (selection, envelope, splat buffers) plus a thin census adapter over
// station view roots, in the stationNightLights.js habit: a 1 s traverse finds the
// fixture nodes, per-frame reads are plain getWorldPosition calls on the ≤4 selected.
// Yard hulls with a docking plate but no modelled fixtures get a pair of work masts.
import * as THREE from 'three';

import { hash32, mulberry32 } from '../core/rng.js';
import { proxyScaleFor, resolveBerthWorld, resolveCollisionProxyManifest, resolveCorridorAxisWorld } from '../data/collisionProxyManifests.js';
import { stationOwnerClass } from '../data/stationOwnerClass.js';
import { acceptClearanceMesh } from './clearanceQuery.js';
import { FLOOR_MARK_KIND, FLOOR_MARK_SCORCH_FILL, FLOOR_MARK_SHAPES_PER_KIND } from './floorMarks.js';
import { presetFor } from './vfxColorLightDirector.js';
import { mountYardLoader, releaseYardLoader } from './machineVisuals.js';

/** At most this many berth floods are live at once — nearest to the player first. */
export const BERTH_FLOOD_MAX_LIVE = 4;
/** Ramps in when a fixture enters the live set, out when it leaves (seconds). */
export const BERTH_FLOOD_RAMP_IN_S = 0.4;
export const BERTH_FLOOD_RAMP_OUT_S = 0.25;
/** Fixtures farther than this from the player are dark — the light would land nowhere seen. */
export const BERTH_FLOOD_RANGE_WU = 600;
/** Census cadence for finding fixture nodes on station roots (seconds, world clock). */
export const BERTH_FLOOD_CENSUS_S = 1;

/** Deck splat geometry: one UV-mapped quad per lit fixture. */
export const BERTH_SPLAT_RADIUS_X_WU = 28;
export const BERTH_SPLAT_RADIUS_Z_WU = 18;
export const BERTH_SPLAT_Y = 0.6;
export const BERTH_SPLAT_VERTICES_PER_QUAD = 4;
export const BERTH_SPLAT_INDICES_PER_QUAD = 6;
export const BERTH_SPLAT_CAP = 16;
function isWorkingApron(ownerClass) {
  return ownerClass === 'yard' || ownerClass === 'outlaw';
}

/** Yard and outlaw docks share the sodium work-light row. */
export function berthFloodPreset(ownerClass) {
  return isWorkingApron(ownerClass) ? YARD_SODIUM : CIVIL_FLOOD;
}

const CIVIL_FLOOD = presetFor('berth', 'flood');
const YARD_SODIUM = presetFor('yard_sodium');
const YARD_MAST_HEIGHT = 5;
const DOWN = new THREE.Vector3(0, -1, 0);

/** Stamp cold soot and lengthwise scrape runs into the deck's existing mark ring. */
export function stationApronWear(stationId, ownerClass, apron, ring) {
  if (!isWorkingApron(ownerClass)) return;
  const { ax, az, halfLength, halfWidth } = apron.wear;
  const heading = Math.atan2(az, ax);
  for (let i = 0; i < 16; i++) {
    const random = mulberry32(hash32(stationId, i));
    const scorch = i < 10;
    const size = 6 + random() * 8;
    const width = scorch ? Math.min(size, halfWidth * 1.3) : 1.7;
    const along = (random() * 2 - 1) * Math.max(0, halfLength - size / 2);
    const across = (random() * 2 - 1) * Math.max(0, halfWidth - width);
    const x = apron.x + ax * along - az * across;
    const z = apron.z + az * along + ax * across;
    const kind = scorch ? FLOOR_MARK_KIND.scorch : FLOOR_MARK_KIND.scrape;
    const angle = heading + (random() - 0.5) * 0.12;
    const length = scorch ? size / FLOOR_MARK_SCORCH_FILL : Math.min(size, halfLength * 1.6);
    const slot = ring.add(kind, x, z, length,
      angle, 0, scorch ? width / FLOOR_MARK_SCORCH_FILL : width);
    if (slot >= 0) ring.shape[slot] = Math.floor(random() * FLOOR_MARK_SHAPES_PER_KIND);
  }
}

function fitApronWear(apron, height) {
  const heading = Math.atan2(apron.az, apron.ax);
  for (const [halfLength, halfWidth] of [[13, 6], [10, 4], [7, 2.5]]) {
    for (const turn of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      const ax = Math.cos(heading + turn), az = Math.sin(heading + turn);
      const supported = (u, v) => height(apron.frameX + ax * u - az * v, apron.frameZ + az * u + ax * v)
        >= apron.y - 0.35;
      if (supported(halfLength, halfWidth) && supported(halfLength, -halfWidth)
          && supported(-halfLength, halfWidth) && supported(-halfLength, -halfWidth)) {
        return { ax, az, halfLength, halfWidth };
      }
    }
  }
  return { ax: apron.ax, az: apron.az, halfLength: 7, halfWidth: 1.5 };
}

// Legacy yard hulls have no Light_Berth nodes. Find a flat plate just inboard of the
// actual docking mouth once, on the mounted LOD, to seat the wear and work masts.
function findWorkingApron(entity, root) {
  const manifest = resolveCollisionProxyManifest(entity);
  if (!manifest?.docking || !root.isObject3D) return null;
  const berth = resolveBerthWorld(entity, manifest);
  const { x: ax, z: az } = resolveCorridorAxisWorld(entity, manifest);
  root.updateWorldMatrix(true, true);
  const center = root.getWorldPosition(new THREE.Vector3());
  const approachX = center.x + berth.x - entity.pos.x;
  const approachZ = center.z + berth.z - entity.pos.z;
  const ray = new THREE.Raycaster(center.clone(), DOWN);
  const hits = [];
  const meshes = [];
  root.traverseVisible((node) => {
    if (node.name !== 'COLLISION_HULL' && acceptClearanceMesh(node)) meshes.push(node);
  });
  const height = (x, z) => {
    ray.ray.origin.set(x, center.y + 200, z);
    hits.length = 0;
    ray.intersectObjects(meshes, false, hits);
    return hits[0]?.point.y ?? -Infinity;
  };
  let best = null;
  let bestScore = -Infinity;
  for (const inward of [-12, 0, 12, 24]) {
    for (const across of [0, -18, 18, -30, 30]) {
      const x = approachX - ax * inward - az * across;
      const z = approachZ - az * inward + ax * across;
      const y = height(x, z);
      if (!Number.isFinite(y)) continue;
      const proximity = -0.6 * Math.abs(y - center.y) - 0.12 * Math.hypot(inward, across);
      if (proximity + 18 <= bestScore) continue;
      const onPlate = (dx, dz) => Math.abs(height(x + dx, z + dz) - y) < 0.4;
      const length = onPlate(ax * 8, az * 8) && onPlate(-ax * 8, -az * 8);
      const width = onPlate(-az * 6, ax * 6) && onPlate(az * 6, -ax * 6);
      // Approach plating is broad and low. The refinery's tank caps may have a
      // flat point but stand well above the flight lane and its service walks.
      const score = 9 * (Number(length) + Number(width)) + proximity;
      if (score <= bestScore) continue;
      bestScore = score;
      best = {
        frameX: x, frameZ: z,
        x: entity.pos.x + x - center.x,
        z: entity.pos.z + z - center.z,
        y, ax, az,
      };
    }
  }
  if (!best) return null;
  best.wear = fitApronWear(best, height);
  best.mounts = [];
  for (const side of [-1, 1]) {
    for (const offset of [11, 7, 4]) {
      const x = best.frameX - az * side * offset;
      const z = best.frameZ + ax * side * offset;
      const y = height(x, z);
      if (!Number.isFinite(y) || Math.abs(y - best.y) > 3) continue;
      const poolX = best.frameX + (x - best.frameX) * 0.3;
      const poolZ = best.frameZ + (z - best.frameZ) * 0.3;
      // Keep the shared fan inside the plate; depth testing alone can't clip its
      // fringes across the gaps between bars on an open-sided yard.
      const poolRadius = [8, 6, 4, 2].find((radius) =>
        Math.abs(height(poolX - radius, poolZ - radius) - best.y) < 0.55
        && Math.abs(height(poolX - radius, poolZ + radius) - best.y) < 0.55
        && Math.abs(height(poolX + radius, poolZ - radius) - best.y) < 0.55
        && Math.abs(height(poolX + radius, poolZ + radius) - best.y) < 0.55) ?? 0;
      best.mounts.push({
        local: root.worldToLocal(new THREE.Vector3(x, y, z)),
        x: x - best.frameX, z: z - best.frameZ, poolRadius,
      });
      break;
    }
  }
  return best;
}

const FIXTURE_NAME = /Light_Berth_(\d+)/;

// The packaged Helios lenses share one draw. Their semantic marker
// transforms are identity, so a marker's origin would put all four lamps
// at the hub. Split the lens vertices by berth quadrant once per geometry.
const lensCenters = new WeakMap();
function packedLensCenters(geometry) {
  let centers = lensCenters.get(geometry);
  if (centers) return centers;
  const position = geometry.attributes.position;
  const boxes = Array.from({ length: 4 }, () => new THREE.Box3());
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const index = point.z < 0 ? (point.x > 0 ? 0 : 1) : (point.x < 0 ? 2 : 3);
    boxes[index].expandByPoint(point);
  }
  centers = boxes.map(box => box.isEmpty() ? null : box.getCenter(new THREE.Vector3()));
  lensCenters.set(geometry, centers);
  return centers;
}

/** Berth number named by a GLB node, or 0 when the node is not a berth fixture. */
export function berthFixtureNumber(nodeName) {
  const m = FIXTURE_NAME.exec(String(nodeName || ''));
  return m ? Number.parseInt(m[1], 10) : 0;
}

/** Stable sustained-slot key for one fixture: one lamp, one slot, re-found every frame. */
export function berthFixtureKey(stationId, berth) {
  return `berth-flood:${stationId}:${berth}`;
}

/**
 * Rank one berth's candidate nodes (LOD0/LOD1 × mast parts sharing the `Light_Berth_<n>`
 * prefix): the floodlamp lens is the lamp head we light from; LOD0 beats LOD1 when the
 * scene somehow carries both. Higher wins.
 */
function fixtureNodeScore(name) {
  let score = 0;
  if (name.includes('floodlamp')) score += 4;
  if (name.includes('LOD0')) score += 2;
  return score;
}

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

/**
 * SHIFT-24: the docking lip for one station, from the same manifest owners the corridor
 * uses — berth point plus one mouthRadius along the corridor axis (mouthRadius scaled
 * exactly as the frozen docking row scales it). Null when the station carries no docking
 * manifest truth, so fixture-centred pools keep their old seat.
 */
function berthLipPoint(entity) {
  if (!entity || !entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return null;
  const manifest = resolveCollisionProxyManifest(entity);
  const mouth = manifest && manifest.docking && manifest.docking.corridor
    ? manifest.docking.corridor.mouthRadius : NaN;
  if (!manifest || !manifest.docking || !Number.isFinite(mouth) || !(mouth > 0)) return null;
  const berth = resolveBerthWorld(entity, manifest);
  const axis = resolveCorridorAxisWorld(entity, manifest);
  const mouthWu = mouth * proxyScaleFor(entity, manifest);
  if (!berth || !axis || !Number.isFinite(mouthWu)) return null;
  const x = berth.x + axis.x * mouthWu;
  const z = berth.z + axis.z * mouthWu;
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

/**
 * Pure selection: nearest fixtures to (cx, cz) within range, at most `maxLive`.
 * `fixtures` rows are { key, stationId, berth, x, z } in frame-local XZ. Returns a new
 * array nearest-first; ties keep input order (stable enough at fixture counts ≤ 16).
 */
export function selectBerthFixtures(fixtures, cx, cz, maxLive = BERTH_FLOOD_MAX_LIVE) {
  const out = [];
  if (!Array.isArray(fixtures) || !Number.isFinite(cx) || !Number.isFinite(cz)) return out;
  const cap = Math.max(0, Math.trunc(finite(maxLive, BERTH_FLOOD_MAX_LIVE)));
  const range2 = BERTH_FLOOD_RANGE_WU * BERTH_FLOOD_RANGE_WU;
  const scored = [];
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    const dx = f.x - cx, dz = f.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 <= range2) scored.push({ f, d2, i });
  }
  scored.sort((a, b) => (a.d2 - b.d2) || (a.i - b.i));
  for (let i = 0; i < scored.length && i < cap; i++) out.push(scored[i].f);
  return out;
}

/** Ramp in over 0.4 s and out over 0.25 s, with Helios's numbered lamps staggered at arrival. */
export function berthFloodEnvelope(level, wantOn, dt, arrivalAge = Infinity, berth = 1, ceiling = 1) {
  const step = Math.max(0, finite(dt));
  let next = finite(level);
  if (wantOn) {
    const age = arrivalAge < 6 ? Math.max(0, arrivalAge - (berth - 1) * 0.5) : Infinity;
    next = next > ceiling ? Math.max(ceiling, next - step / BERTH_FLOOD_RAMP_OUT_S)
      : Math.min(ceiling, next + Math.min(step, age) / BERTH_FLOOD_RAMP_IN_S, age / BERTH_FLOOD_RAMP_IN_S);
  } else next -= step / BERTH_FLOOD_RAMP_OUT_S;
  return next < 0 ? 0 : next > 1 ? 1 : next;
}

/**
 * Combat eviction: an incoming cue at `incomingPriority` may take a berth slot when it
 * outranks the berth row (0.5) — combat and impact cues are 0.8 and above. Returns the
 * farthest live berth key to evict (the caller retires its slot and re-claims), or null
 * when the newcomer does not outrank berth light. `liveNearestFirst` is the selection
 * order from selectBerthFixtures, so the eviction candidate is its last entry.
 */
export function berthEvictionCandidate(liveNearestFirst, incomingPriority) {
  const preset = berthFloodPreset();
  const floor = preset ? preset.priority : 0.5;
  if (!Number.isFinite(incomingPriority) || incomingPriority <= floor) return null;
  if (!Array.isArray(liveNearestFirst) || !liveNearestFirst.length) return null;
  return liveNearestFirst[liveNearestFirst.length - 1].key || null;
}

// A centre vertex interpolates four flat wedges with visible diagonal seams.
// The shared Basic shader samples this mask in UV space, so the same round
// profile stretches to the fixture's ellipse without changing its peak tint.
export function createBerthSplatTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; ++y) {
    const v = (2 * y + 1) / size - 1;
    for (let x = 0; x < size; ++x) {
      const u = (2 * x + 1) / size - 1;
      const t = Math.max(0, 1 - u * u - v * v);
      data[(y * size + x) * 4 + 3] = Math.round(255 * t * t * t);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = 'sf-berth-falloff';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Positions and tint change with the fixtures. UVs and topology stay resident. */
export function createBerthSplatGeometry(capacity = BERTH_SPLAT_CAP) {
  const cap = Math.max(1, Math.trunc(finite(capacity, BERTH_SPLAT_CAP)));
  const positions = new Float32Array(cap * BERTH_SPLAT_VERTICES_PER_QUAD * 3);
  const colors = new Float32Array(positions.length);
  const uvs = new Float32Array(cap * BERTH_SPLAT_VERTICES_PER_QUAD * 2);
  const indices = new Uint16Array(cap * BERTH_SPLAT_INDICES_PER_QUAD);
  for (let q = 0; q < cap; q++) {
    const i = q * BERTH_SPLAT_VERTICES_PER_QUAD;
    uvs.set([0, 0, 1, 0, 1, 1, 0, 1], i * 2);
    indices.set([i, i + 1, i + 2, i, i + 2, i + 3], q * BERTH_SPLAT_INDICES_PER_QUAD);
  }
  return { positions, colors, uvs, indices, indexCount: 0, quadCapacity: cap };
}

/**
 * Write one soft elliptical pool per lit fixture into the shared splat pool. `lit` rows
 * are { x, z, level } in frame-local XZ (the adapter's mesh lives in scene space, so no
 * global→local conversion happens here). The mask fades level × gain to zero
 * at the rim. Returns the pool total in indices.
 */
export function writeBerthSplatGeometry(out, lit, opts = {}) {
  if (!out) return out;
  out.indexCount = 0;
  if (!out.quadCapacity || !Array.isArray(lit)) return out;
  const gain = Math.min(1, Math.max(0, finite(opts.gain, 1)));
  if (!(gain > 0)) return out;
  let emitted = 0;
  for (let i = 0; i < lit.length && emitted < out.quadCapacity; i++) {
    const f = lit[i];
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    if (f.poolRadius === 0) continue;
    const wash = isWorkingApron(f.ownerClass) ? 0.38 : 1;
    const bright = Math.min(1, Math.max(0, finite(f.level))) * gain * wash;
    if (!(bright > 0.005)) continue;
    const o = emitted * BERTH_SPLAT_VERTICES_PER_QUAD * 3;
    const p = out.positions, c = out.colors;
    const x = f.poolX ?? f.x, z = f.poolZ ?? f.z, y = f.deckY ?? BERTH_SPLAT_Y;
    const rx = f.poolRadius ?? BERTH_SPLAT_RADIUS_X_WU;
    const rz = f.poolRadius ?? BERTH_SPLAT_RADIUS_Z_WU;
    const hex = Number.parseInt(berthFloodPreset(f.ownerClass).color.slice(1), 16);
    const cr = ((hex >> 16) & 255) / 255;
    const cg = ((hex >> 8) & 255) / 255;
    const cb = (hex & 255) / 255;
    p[o] = x - rx; p[o + 1] = y; p[o + 2] = z - rz;
    p[o + 3] = x + rx; p[o + 4] = y; p[o + 5] = z - rz;
    p[o + 6] = x + rx; p[o + 7] = y; p[o + 8] = z + rz;
    p[o + 9] = x - rx; p[o + 10] = y; p[o + 11] = z + rz;
    for (let v = 0; v < BERTH_SPLAT_VERTICES_PER_QUAD; v++) {
      c[o + v * 3] = cr * bright;
      c[o + v * 3 + 1] = cg * bright;
      c[o + v * 3 + 2] = cb * bright;
    }
    emitted += 1;
  }
  out.indexCount = emitted * BERTH_SPLAT_INDICES_PER_QUAD;
  return out;
}

/**
 * Thin census adapter: finds `Light_Berth_<n>` fixture nodes under station view roots
 * (1 s traverse, stationNightLights habit) and reports their frame-local world positions.
 * Yard hulls without fixture nodes get solid work masts when their apron is first visible.
 */
export class StationBerthLightLayer {
  constructor() {
    this.slots = new Map(); // station entity -> { root, fixtures, nextScan }
    this._seen = new Set();
    this._world = new THREE.Vector3();
    this._visitSlot = null;
    this._visit = (node) => this._collect(this._visitSlot, node);
  }

  _collect(slot, node) {
    if (!slot || !node) return;
    const mat = node.material;
    if ((mat?.userData?.spacefaceAuthoredMaterialName || mat?.name) === 'Material_Emissive_Amber_floodlamp'
        && node.geometry?.attributes?.position && !berthFixtureNumber(node.name)) {
      const centers = packedLensCenters(node.geometry);
      const score = node.userData?.spacefaceTags?.lod === 'lod1' ? 5 : 7;
      for (let i = 0; i < centers.length; i++) {
        const berth = i + 1;
        if (centers[i] && !(slot.byBerth.get(berth)?.score >= score)) {
          slot.byBerth.set(berth, { berth, node, score, local: centers[i] });
        }
      }
      return;
    }
    const berth = berthFixtureNumber(node.name);
    if (!berth || (node.isObject3D && !node.isMesh && !node.geometry)) return;
    const score = fixtureNodeScore(String(node.name));
    const previous = slot.byBerth.get(berth);
    if (!previous || score > previous.score) {
      slot.byBerth.set(berth, { berth, node, score });
    }
  }

  _mountWorkMasts(slot) {
    const { apron, root } = slot;
    if (!apron.mounts.length) return;
    const scale = root.getWorldScale(new THREE.Vector3());
    const kit = this.mastKit || (this.mastKit = {
      box: new THREE.BoxGeometry(1, 1, 1),
      steel: new THREE.MeshStandardMaterial({ color: 0x353036, roughness: 0.72, metalness: 0.5 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xd39a50, roughness: 0.42, metalness: 0.68 }),
      lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(YARD_SODIUM.color).multiplyScalar(1.7) }),
    });
    for (const mount of apron.mounts) {
      const group = new THREE.Group();
      group.name = 'Yard work mast';
      group.position.copy(mount.local);
      group.scale.set(1 / scale.x, 1 / scale.y, 1 / scale.z);
      const stem = new THREE.Mesh(kit.box, kit.steel);
      stem.userData.borrowedGeometryMaterial = true;
      stem.scale.set(1.1, YARD_MAST_HEIGHT, 1.1);
      stem.position.y = YARD_MAST_HEIGHT / 2;
      const hood = new THREE.Mesh(kit.box, kit.steel);
      hood.userData.borrowedGeometryMaterial = true;
      hood.scale.set(3.5, 0.9, 1.9);
      hood.position.y = YARD_MAST_HEIGHT + 0.6;
      const lens = new THREE.Mesh(kit.box, kit.lens);
      lens.userData.borrowedGeometryMaterial = true;
      lens.scale.set(3, 0.55, 2.2);
      lens.position.y = YARD_MAST_HEIGHT;
      group.add(stem, hood, lens);
      root.add(group);
      if (!slot.masts.length) mountYardLoader(root, group, kit, mount);
      slot.masts.push({ berth: slot.masts.length + 1, node: lens, group, mount });
    }
  }

  _drop(slot) {
    if (slot.masts.length) releaseYardLoader(slot.root);
    for (const mast of slot.masts) mast.group.removeFromParent();
    slot.masts.length = 0;
    slot.apronMounted = false;
    slot.apron = null;
  }

  /** Refresh fixture node references at census cadence; drops stations that left the sector. */
  census(stations, now, player) {
    const t = finite(now);
    const seen = this._seen;
    seen.clear();
    if (Array.isArray(stations)) {
      for (let i = 0; i < stations.length; i++) {
        const entity = stations[i];
        if (!entity || entity.type !== 'station' || entity.alive === false) continue;
        const root = entity.view?.root;
        if (!root?.traverse) continue;
        const stationId = entity.data?.stationId ?? entity.id;
        seen.add(entity);
        let slot = this.slots.get(entity);
        if (slot && (slot.root !== root || slot.stationId !== stationId)) {
          this._drop(slot);
          this.slots.delete(entity);
          slot = null;
        }
        if (!slot) {
          const ownerClass = stationOwnerClass(entity.factionId || entity.data?.factionId ? entity : stationId);
          slot = { root, stationId, ownerClass, byBerth: new Map(), nextScan: -Infinity,
            apron: null, apronMounted: false, masts: [] };
          this.slots.set(entity, slot);
        }
        slot.stationId = stationId;
        slot.entity = entity;
        // A committed station publishes a new parts array when the exterior is
        // grafted. Rebind immediately on replacement, even on a paused clock.
        // Stable authored hulls have no reason to rewalk their GLB every second.
        const assetState = root.userData?.authoredAssetState;
        const parts = root.userData?.authoredParts;
        const changed = assetState !== slot.assetState || parts !== slot.parts;
        const unversioned = !parts || assetState !== 'authored';
        if (changed || slot.nextScan === -Infinity
            || (unversioned && (t >= slot.nextScan || t < slot.nextScan - BERTH_FLOOD_CENSUS_S))) {
          if (changed && slot.apronMounted) this._drop(slot);
          slot.assetState = assetState;
          slot.parts = parts;
          slot.byBerth.clear();
          this._visitSlot = slot;
          root.traverse(this._visit);
          this._visitSlot = null;
          slot.nextScan = t + BERTH_FLOOD_CENSUS_S;
        }
        // The approach can cross the light range between census ticks. Prepare
        // the apron just outside that range while keeping the actual light cap.
        if (!slot.apronMounted && isWorkingApron(slot.ownerClass)) {
          const dx = entity.pos?.x - player?.x, dz = entity.pos?.z - player?.z;
          if (dx * dx + dz * dz <= (BERTH_FLOOD_RANGE_WU + (entity.radius || 0)) ** 2
              && (!assetState || assetState === 'authored' || assetState === 'procedural-settled')) {
            slot.apronMounted = true;
            const apron = findWorkingApron(entity, root);
            if (apron) {
              slot.apron = { ...apron, stationId, ownerClass: slot.ownerClass };
              if (!slot.byBerth.size) this._mountWorkMasts(slot);
              slot.apron.lamps = slot.masts.map(({ mount }) => (
                { x: mount.x, z: mount.z, radius: 28, strength: 1 }
              ));
            }
          }
        }
      }
    }
    for (const entity of this.slots.keys()) {
      if (seen.has(entity)) continue;
      this._drop(this.slots.get(entity));
      this.slots.delete(entity);
    }
  }

  /** True when this station's solid fixtures replace its legacy apron cards. */
  hasBerthFixtures(stationId) {
    for (const slot of this.slots.values()) {
      if (slot.stationId === stationId && (slot.byBerth.size > 0 || slot.masts.length > 0)) return true;
    }
    return false;
  }

  nearestApron(player) {
    let nearest = null;
    let distance2 = BERTH_FLOOD_RANGE_WU ** 2;
    for (const slot of this.slots.values()) {
      const apron = slot.apron;
      if (!apron) continue;
      const dx = apron.x - player.x, dz = apron.z - player.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= distance2) continue;
      distance2 = d2;
      nearest = apron;
    }
    return nearest;
  }

  /** Live fixture reads in frame-local space: [{ key, stationId, berth, x, y, z }]. */
  readFixtures(out = []) {
    out.length = 0;
    for (const slot of this.slots.values()) {
      // SHIFT-24: one lip per station per read; modelled fixtures seat their deck pool
      // midway along the approach from the actual lens to the docking lip. Work-mast
      // pools keep their plate-fitted seat (poolRadius was measured inside that plate).
      const lip = berthLipPoint(slot.entity);
      for (const fixture of (slot.byBerth.size ? slot.byBerth.values() : slot.masts)) {
        const node = fixture.node;
        if (!node?.getWorldPosition) continue;
        if (fixture.local) node.localToWorld(this._world.copy(fixture.local));
        else node.getWorldPosition(this._world);
        if (!Number.isFinite(this._world.x) || !Number.isFinite(this._world.z)) continue;
        out.push({
          key: berthFixtureKey(slot.stationId, fixture.berth),
          stationId: slot.stationId,
          berth: fixture.berth,
          ownerClass: slot.ownerClass,
          deckY: slot.apron ? slot.apron.y + 0.16 : undefined,
          poolX: fixture.mount ? this._world.x - fixture.mount.x * 0.7 : lip ? (lip.x + this._world.x) * 0.5 : undefined,
          poolZ: fixture.mount ? this._world.z - fixture.mount.z * 0.7 : lip ? (lip.z + this._world.z) * 0.5 : undefined,
          poolRadius: fixture.mount?.poolRadius,
          x: this._world.x,
          y: this._world.y,
          z: this._world.z,
        });
      }
    }
    return out;
  }

  clear() {
    this._seen.clear();
    for (const slot of this.slots.values()) this._drop(slot);
    this.slots.clear();
  }

  dispose() {
    this.clear();
    if (this.mastKit) {
      this.mastKit.box.dispose();
      this.mastKit.steel.dispose();
      this.mastKit.brass.dispose();
      this.mastKit.lens.dispose();
      this.mastKit = null;
    }
  }
}
