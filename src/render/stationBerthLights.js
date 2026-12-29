// Station berth floodlights — the fixtures on the hull become real light.
//
// The assets job modelled the lamps: every berth of the Helios trade hub carries a
// floodlight mast whose lens node is named `Light_Berth_<n>_Beacon_Amber_floodlamp`
// (LOD0/LOD1 variants) and a green lane-beacon post beside it. This layer makes the modelled floodlight
// lenses light the world:
//
//   one lamp, one light  each live fixture claims ONE sustained slot from the existing
//                        event-light pool through the station owner's preset in
//                        vfxColorLightDirector.js. Yards and outlaws use sodium.
//                        The lens is a solid fixture on the station.
//   one deck pool        ONE soft elliptical splat on each measured deck, written into a
//                        single shared mesh with an additive radial mask.
//   nearest first        at most BERTH_FLOOD_MAX_LIVE fixtures are lit, nearest the
//                        player first; the pool's own sustained-resident cap and the
//                        farthest-first eviction below keep combat cues fed.
//
// The census owns fixture references and placement. Unversioned roots are
// rescanned once a second, authored hulls when their exterior changes.
// Yard hulls with a docking plate but no modelled fixtures get a pair of work masts.
import { finite } from '../core/math.js';
import * as THREE from 'three';

import { hash32, mulberry32 } from '../core/rng.js';
import { resolveBerthWorld, resolveCollisionProxyManifest, resolveCorridorAxisWorld } from '../data/collisionProxyManifests.js';
import { stationOwnerClass } from '../data/stationOwnerClass.js';
import { acceptClearanceMesh } from './clearanceQuery.js';
import { FLOOR_MARK_KIND, FLOOR_MARK_SCORCH_FILL, FLOOR_MARK_SHAPES_PER_KIND } from './floorMarks.js';
import { presetFor } from './vfxColorLightDirector.js';
import { mountYardLoader, releaseYardLoader } from './machineVisuals.js';
import { aimReceiverBank, createReceiverBank, createReceiverKit, removeReceiverBank } from './stationReceivers.js';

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
  centers = boxes.map(box => box.isEmpty() ? null : {
    point: box.getCenter(new THREE.Vector3()), height: box.max.y - box.min.y,
  });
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

function fixtureRanking() {
  return { rows: [], distances: [], numbers: [] };
}

/** Keep only the nearest lamps. Ties favour berth number then census order. */
export function selectBerthFixtures(fixtures, cx, cz, maxLive = BERTH_FLOOD_MAX_LIVE, ranking = fixtureRanking()) {
  const { rows, distances, numbers } = ranking;
  rows.length = 0;
  if (!Array.isArray(fixtures) || !Number.isFinite(cx) || !Number.isFinite(cz)) return rows;
  const cap = Math.max(0, Math.trunc(finite(maxLive, BERTH_FLOOD_MAX_LIVE)));
  const range2 = BERTH_FLOOD_RANGE_WU * BERTH_FLOOD_RANGE_WU;
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    const dx = f.x - cx, dz = f.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > range2) continue;
    const number = finite(f.berth, i + 1);
    let j = rows.length;
    while (j && (d2 < distances[j - 1] || (d2 === distances[j - 1] && number < numbers[j - 1]))) {
      if (j < cap) {
        rows[j] = rows[j - 1];
        distances[j] = distances[j - 1];
        numbers[j] = numbers[j - 1];
      }
      j--;
    }
    if (j < cap) {
      rows[j] = f;
      distances[j] = d2;
      numbers[j] = number;
    }
  }
  return rows;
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
    this._epoch = 0;
    this._lit = [];
    this._fixtures = [];
    this._ranking = fixtureRanking();
    this._dirty = false;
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
          slot.byBerth.set(berth, { berth, node, score, local: centers[i].point, lensHeight: centers[i].height });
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
    removeReceiverBank(slot.receivers);
    slot.receivers = slot.seats = null;
    if (slot.byBerth.size || slot.masts.length) this._dirty = true;
    if (slot.masts.length) releaseYardLoader(slot.root);
    for (const mast of slot.masts) mast.group.removeFromParent();
    slot.masts.length = 0;
    slot.apronMounted = false;
    slot.apron = null;
  }

  /** Refresh fixture node references at census cadence; drops stations that left the sector. */
  census(stations, now, player) {
    const t = finite(now);
    const epoch = ++this._epoch;
    if (Array.isArray(stations)) {
      for (let i = 0; i < stations.length; i++) {
        const entity = stations[i];
        if (!entity || entity.type !== 'station' || entity.alive === false) continue;
        const root = entity.view?.root;
        if (!root?.traverse) continue;
        const stationId = entity.data?.stationId ?? entity.id;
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
        slot.seen = epoch;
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
          if (changed && (slot.apronMounted || slot.receivers)) this._drop(slot);
          slot.assetState = assetState;
          slot.parts = parts;
          if (slot.byBerth.size) this._dirty = true;
          slot.byBerth.clear();
          this._visitSlot = slot;
          root.traverse(this._visit);
          this._visitSlot = null;
          if (!slot.byBerth.size && !slot.masts.length && slot.receivers) {
            removeReceiverBank(slot.receivers);
            slot.receivers = slot.seats = null;
          }
          if (slot.byBerth.size) this._dirty = true;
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
              this._dirty = true;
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
    // Preserve station insertion order for distance ties. A station with
    // neither an apron nor a lens needs no placement or matrix work.
    let count = 0;
    for (const slot of this.slots.values()) {
      if (slot.seen !== epoch) {
        this._drop(slot);
        this.slots.delete(slot.entity);
      } else if (slot.apron || slot.byBerth.size || slot.masts.length) this._lit[count++] = slot;
    }
    this._lit.length = count;
  }

  // The mounting points are fixed to the station between census changes.
  // Compare the actual root matrix so an origin shift takes effect at once.
  currentFixtures() {
    for (const slot of this._lit) {
      const root = slot.root;
      root.updateWorldMatrix?.(true, false);
      if (!root.matrixWorld) this._dirty = true;
      else if (!slot.fixturePose?.equals(root.matrixWorld)) {
        (slot.fixturePose ??= new THREE.Matrix4()).copy(root.matrixWorld);
        this._dirty = true;
      }
    }
    if (this._dirty) {
      this.readFixtures(this._fixtures);
      this._dirty = false;
    }
    return this._fixtures;
  }

  nearestFixtures(x, z) {
    return selectBerthFixtures(this._fixtures, x, z, BERTH_FLOOD_MAX_LIVE, this._ranking);
  }

  // Open the work light at the assigned mouth, even if the pilot skirts a
  // different pier on the way in. The capture gate owns the final swell.
  // Keep levels on the station so a render rebase cannot restart the fade.
  guideApproach(dock, pilot, local, dt, worldTime, reducedMotion) {
    let target = null, nearest = Infinity;
    const signal = dock?.phase === 'capture' || dock?.phase === 'berthed' ? 1
      : dock?.phase === 'corridor' ? .52 : 0;
    if (signal && dock.berth) {
      const x = local.x + (dock.berth.x - pilot.x), z = local.z + (dock.berth.z - pilot.z);
      for (const f of this._fixtures) {
        if ((!f.approach && !f.receiverScale) || f.stationId !== dock.stationId) continue;
        const distance = (f.x-x)**2 + (f.z-z)**2;
        if (distance < nearest) { target = f; nearest = distance; }
      }
    }
    const step = finite(dt) / BERTH_FLOOD_RAMP_IN_S;
    for (const f of this._fixtures) {
      const levels = f.approach;
      if (!levels) continue;
      const i = f.berth-1, level = levels[i];
      if (f === target) levels[i] = level + Math.max(-step, Math.min(step, signal-level));
      else if (level > 0) levels[i] = Math.max(0, level-step);
    }
    if (!Number.isFinite(worldTime)) return;
    for (const slot of this._lit) {
      let near = false;
      if (slot.seats && slot.root.visible !== false) {
        for (const f of slot.seats) {
          if (f.receiverScale && (local.x-f.x)**2 + (local.z-f.z)**2 <= BERTH_FLOOD_RANGE_WU**2) {
            near = true;
            break;
          }
        }
      }
      if (near) {
        slot.receivers ??= createReceiverBank(slot, this.receiverKit ??= createReceiverKit());
        aimReceiverBank(slot, target, local, worldTime, reducedMotion);
      } else if (slot.receivers) {
        slot.receivers.yokes.visible = slot.receivers.dishes.visible = false;
        slot.receivers.last = null;
      }
    }
  }

  approachFor(station) { return this.slots.get(station)?.approach; }

  nearestApron(player) {
    let nearest = null;
    let distance2 = BERTH_FLOOD_RANGE_WU ** 2;
    for (const slot of this._lit) {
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
    for (const slot of this._lit) {
      if (out === this._fixtures) slot.seats = [];
      // The docking lip is a navigation point in open space. Only a mast fitted to
      // a measured deck can add a surface wash. The modelled lights still illuminate
      // passing hulls and the station through the ordinary light pool.
      for (const fixture of (slot.byBerth.size ? slot.byBerth.values() : slot.masts)) {
        const node = fixture.node;
        if (!node?.getWorldPosition) continue;
        if (fixture.local) node.localToWorld(this._world.copy(fixture.local));
        else node.getWorldPosition(this._world);
        if (!Number.isFinite(this._world.x) || !Number.isFinite(this._world.z)) continue;
        // Read the physical height of the .9-unit Helios lens, including
        // meshopt decode scale, or seat a smaller race on the yard hood.
        const lens = fixture.lensHeight ? fixture.lensHeight * node.matrixWorld.getMaxScaleOnAxis() : 0;
        const seat = {
          key: berthFixtureKey(slot.stationId, fixture.berth),
          receiverScale: fixture.mount ? .79 : lens / .9,
          receiverLift: fixture.mount ? 1.04 : lens / 2,
          approach: !fixture.mount && fixture.berth <= 4 ? (slot.approach ??= new Float32Array(4)) : null,
          stationId: slot.stationId,
          berth: fixture.berth,
          ownerClass: slot.ownerClass,
          deckY: slot.apron ? slot.apron.y + 0.16 : undefined,
          poolX: fixture.mount ? this._world.x - fixture.mount.x * 0.7 : undefined,
          poolZ: fixture.mount ? this._world.z - fixture.mount.z * 0.7 : undefined,
          poolRadius: fixture.mount?.poolRadius ?? 0,
          x: this._world.x,
          y: this._world.y,
          z: this._world.z,
        };
        out.push(seat);
        if (out === this._fixtures) slot.seats.push(seat);
      }
    }
    return out;
  }

  clear() {
    this._lit.length = this._fixtures.length = this._ranking.rows.length = 0;
    for (const slot of this.slots.values()) this._drop(slot);
    this.slots.clear();
  }

  dispose() {
    this.clear();
    if (this.receiverKit) {
      this.receiverKit.yoke.dispose();
      this.receiverKit.dish.dispose();
      this.receiverKit.material.dispose();
      this.receiverKit = null;
    }
    if (this.mastKit) {
      this.mastKit.box.dispose();
      this.mastKit.steel.dispose();
      this.mastKit.brass.dispose();
      this.mastKit.lens.dispose();
      this.mastKit = null;
    }
  }
}
