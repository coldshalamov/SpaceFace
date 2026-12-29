// Read-only physical obstacles across the core-entity and cold-dressing domains.
import { queryNearbyEntities } from './spatialQuery.js';
import { physicsBodyNativeReady, resolvePhysicsBodySpec } from './physicsAuthority.js';
import { stoneSweep } from './physics/passageStone.js';
import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { resolveCollisionProxyManifest, proxyOuterRadiusWu, proxyScaleFor } from '../data/collisionProxyManifests.js';
import { DRESSING_TABLE_SCHEMA, dressingStaticLayerFor, getDressingRow } from '../world/dressingTable.js';

function nativeDressingSpec(e) {
  if (!e || e.alive === false || !e.pos || e.collides === false || !physicsBodyNativeReady(e)
    || !e.physicsBody || typeof e.physicsBody !== 'object') return null;
  const spec = resolvePhysicsBodySpec(e);
  return spec && !PHYSICS_MATERIALS[spec.material]?.ghost ? spec : null;
}

// Cold dressing is static: the manifest hull walk is pure in these inputs, so memoize per row.
const FX_RADIUS_CACHE = new WeakMap();
const OBSTACLE_CARRIERS = new WeakMap();

// Authored carried props stay physical. The carry owner publishes this runtime-only relationship
// so navigation can separate the carrier's own body envelope from independent obstacles.
export function setPhysicalObstacleCarrier(body, carrier) {
  if (!carrier) {
    OBSTACLE_CARRIERS.delete(body);
    return;
  }
  const previous = OBSTACLE_CARRIERS.get(body);
  if (previous?.carrier !== carrier || previous.carrierLife !== carrier.occupantGeneration
    || previous.bodyLife !== body.occupantGeneration) {
    OBSTACLE_CARRIERS.set(body, { carrier, carrierLife: carrier.occupantGeneration, bodyLife: body.occupantGeneration });
  }
}

export function physicalObstacleRadius(e) {
  if (!e || e.alive === false || e.collides === false || !e.pos
    || e.type === 'projectile' || e.type === 'pickup') return null;
  if (e.type === 'fx') {
    const spec = nativeDressingSpec(e);
    if (!spec) return null;
    const data = e.data;
    const dockRadius = data ? data.dockRadius : undefined;
    const proxyId = data ? data.collisionProxy : undefined;
    const defId = data ? data.defId : undefined;
    const hit = FX_RADIUS_CACHE.get(e);
    if (hit && hit.spec === spec && hit.radius === e.radius && hit.dockRadius === dockRadius
      && hit.proxyId === proxyId && hit.defId === defId && hit.data === data) return hit.value;
    const value = fxObstacleRadius(e, spec);
    FX_RADIUS_CACHE.set(e, { spec, radius: e.radius, dockRadius, proxyId, defId, data, value });
    return value;
  }
  const radius = Number.isFinite(e.radius) ? e.radius : 0;
  return radius > 0 || ['station', 'asteroid', 'wreck', 'ship'].includes(e.type) ? radius : null;
}

function fxObstacleRadius(e, spec) {
  {
    const manifest = resolveCollisionProxyManifest(e);
    let hullReach = 0;
    for (const vertex of manifest?.compactHull || []) {
      if (Number.isFinite(vertex.x) && Number.isFinite(vertex.z)) {
        hullReach = Math.max(hullReach, Math.hypot(vertex.x, vertex.z));
      }
    }
    return Math.max(Number.isFinite(e.radius) ? e.radius : 0, spec.radius,
      manifest ? Math.max(proxyOuterRadiusWu(manifest, e), hullReach * proxyScaleFor(e, manifest)) : 0);
  }
}

// Bound views describe contacts without replacing the original row or its life token.
export function physicalObstacleBody(e, bounds, index, relativeTo = null) {
  const binding = relativeTo && OBSTACLE_CARRIERS.get(e);
  if (binding?.carrier === relativeTo && binding.carrierLife === relativeTo.occupantGeneration
    && binding.bodyLife === e.occupantGeneration) return null;
  const radius = physicalObstacleRadius(e);
  if (radius == null) return null;
  if (e.type !== 'fx') return e;
  const bound = bounds[index] || (bounds[index] = {});
  bound.id = e.id;
  bound.type = e.type;
  bound.alive = e.alive;
  bound.occupantGeneration = e.occupantGeneration;
  bound.pos = e.pos;
  bound.vel = e.vel;
  bound.radius = radius;
  return bound;
}

const COHORTS = new WeakMap();
const EMPTY = Object.freeze([]);

function inSector(row, sectorId) {
  const home = row.homeSectorId || row.data?.homeSectorId;
  return !sectorId || !home || home === sectorId;
}

const stoneHit = {};

// Perception can outlive a collider. Revalidate one contact against the
// same sector and body rules as the sensor's full roster.
export function dressingBlocksManeuver(state, id, self, recovering, matching) {
  if (!recovering && !matching) return false;
  const row = getDressingRow(state, id);
  if (row?.collides !== true || !inSector(row, state.world.currentSectorId) || !nativeDressingSpec(row)) return false;
  const reach = physicalObstacleRadius(row) + self.radius;
  const dx = row.pos.x - self.pos.x, dz = row.pos.z - self.pos.z;
  const distanceSq = dx * dx + dz * dz;
  // The outer radius can span open lanes. Use it only to free a stalled hull.
  if (recovering && distanceSq <= reach * reach) return true;
  if (!matching || !row.data?.passageStoneScale) return false;
  // A moving slot can carry the tug into a sloped face without stopping.
  // Sweep its actual braking distance against the same facets as native contact.
  const hull = state.entities.get(self.id);
  const brake = hull?.flightModel?.reverseAccel, v = hull?.vel;
  if (!(brake > 0) || !v || dx * v.x + dz * v.z <= 0) return false;
  const speed = Math.hypot(v.x, v.z);
  const scale = speed / (2 * brake);
  if (distanceSq > (reach + speed * scale) ** 2) return false;
  return stoneSweep(stoneHit, row, hull.pos, v.x * scale, (v.y || 0) * scale, v.z * scale, self.radius);
}

// Dressing insertion/removal and home/pose changes are journalled by table.version.
// The physics owner already caches the ordered solid-row roster; reuse it so a query
// or sight ray does not rescan every non-solid row in the table. Live admission,
// material and sector checks still run per call, and malformed/hand-built tables keep
// the original sector-cohort walk.
// The returned scratch array is consumed synchronously, never retained by a caller.
export function currentSolidDressingRows(state) {
  const table = state?.world?.dressing;
  if (!table || !Array.isArray(table.rows)) return EMPTY;
  const sectorId = state.world.currentSectorId || null;
  let cache = COHORTS.get(table);
  if (!cache) {
    cache = {
      version: -1, rows: null, length: -1, sectorId: undefined, schema: false,
      layer: null, layerRowsLength: -1, directShapeDrift: false,
      solidSectorId: undefined, solid: [], cohort: [], live: [],
    };
    COHORTS.set(table, cache);
  }
  // Hand-built tables keep the serial cohort walk; normalize only owner-built tables.
  const schema = table.schema === DRESSING_TABLE_SCHEMA && Number.isFinite(table.version)
    && table.byId instanceof Map && table.dirtyPoseIds instanceof Set;
  const layer = schema ? dressingStaticLayerFor(state) : null;
  if (cache.layer !== layer) {
    cache.layer = layer;
    cache.layerRowsLength = table.rows.length;
    cache.directShapeDrift = false;
    cache.solidSectorId = undefined;
  } else if (cache.layerRowsLength !== table.rows.length || cache.rows !== table.rows) {
    // A direct table write bypassed the dressing owner's version. Keep the full walk
    // until the next published layer rebuild includes the changed rows.
    cache.directShapeDrift = true;
  }
  const useSolidLayer = !!layer && !cache.directShapeDrift;
  const rebuildCohort = cache.version !== table.version || cache.rows !== table.rows
    || cache.length !== table.rows.length || cache.sectorId !== sectorId || cache.schema !== schema;
  if (rebuildCohort) {
    cache.version = table.version;
    cache.rows = table.rows;
    cache.length = table.rows.length;
    cache.sectorId = sectorId;
    cache.schema = schema;
    cache.cohort.length = 0;
    if (!useSolidLayer) {
      for (const row of table.rows) {
        if (row && inSector(row, sectorId)) cache.cohort.push(row);
      }
    }
  }
  cache.live.length = 0;
  if (useSolidLayer) {
    if (cache.solidSectorId !== sectorId) {
      cache.solidSectorId = sectorId;
      cache.solid.length = 0;
      const statics = layer.statics;
      for (let i = 0; i < statics.length; i++) {
        const row = statics[i];
        if (!row) continue;
        if (!inSector(row, sectorId)) continue;
        cache.solid.push(row);
      }
    }
    for (let i = 0; i < cache.solid.length; i++) {
      const row = cache.solid[i];
      if (row.alive === false || row.collides !== true) continue;
      if (nativeDressingSpec(row)) cache.live.push(row);
    }
  } else {
    for (const row of cache.cohort) if (row.collides === true && nativeDressingSpec(row)) cache.live.push(row);
  }
  return cache.live;
}

const SEEN = new Set();
export function queryNearbyPhysicalObstacles(state, pos, radius, out) {
  const core = queryNearbyEntities(state, pos, radius, out);
  if (core !== out) {
    out.length = 0;
    for (const entity of core) out.push(entity);
  }
  SEEN.clear();
  for (const entity of out) if (entity) SEEN.add(entity.id);
  for (const row of currentSolidDressingRows(state)) {
    if (SEEN.has(row.id)) continue;
    const reach = radius + physicalObstacleRadius(row);
    const dx = row.pos.x - pos.x, dz = row.pos.z - pos.z;
    if (dx * dx + dz * dz > reach * reach) continue;
    out.push(row);
    SEEN.add(row.id);
  }
  return out;
}
