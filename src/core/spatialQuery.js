import { entityIndexMarked } from './entityIndexRead.js';
export function hasActiveSpatialHash(hash) {
  return !!(hash && typeof hash.queryRadius === 'function' &&
    hash.diagnostics && hash.diagnostics.activeBuckets > 0);
}

export function queryNearbyEntities(state, pos, radius, out, fallback) {
  out.length = 0;
  if (pos && hasActiveSpatialHash(state && state.spatialHash)) {
    state.spatialHash.queryRadius(pos.x, pos.z, radius, out);
    return out;
  }
  return fallback || (state && state.entityList) || out;
}

import { createCsrGrid } from './csrGrid.js';
import { dressingStaticLayerFor } from '../world/solidDressing.js';

const STEP_QUERIES = new WeakMap();
const NO_BODIES = Object.freeze([]);
const CENTERS = 0;
const COLLIDERS = 1;
const STRIKE_FOOTPRINT = 2;
const CRAFT_CENTERS = 3;

export function buildStepSpatialQuery(state) {
  let query = STEP_QUERIES.get(state);
  if (!query) {
    query = { grid: createCsrGrid(), rows: [], byOffset: [], spawned: new Set(), displaced: new Set(),
      spawnedColliders: [], displacedColliders: [], wideRows: [], wide: new Uint8Array(0),
      x: new Float64Array(0), z: new Float64Array(0), hits: new Int32Array(0) };
    STEP_QUERIES.set(state, query);
  }
  const source = state.entityList || NO_BODIES;
  const dressing = dressingStaticLayerFor(state).statics;
  const size = source.length + dressing.length;
  if (query.hits.length < size) {
    const capacity = Math.max(size, query.hits.length * 2, 128);
    query.x = new Float64Array(capacity);
    query.z = new Float64Array(capacity);
    query.hits = new Int32Array(capacity);
    query.wide = new Uint8Array(capacity);
  }
  query.tick = state.tick;
  query.source = source;
  query.originX = state.world?.frameOrigin?.x ?? 0;
  query.originZ = state.world?.frameOrigin?.z ?? 0;
  query.rows.length = 0;
  query.spawned.clear();
  query.displaced.clear();
  query.spawnedColliders.length = 0;
  query.displacedColliders.length = 0;
  query.dressing = dressing;
  query.dressingChanged = false;
  resetFootprint(query);
  appendStepRows(query, source);
  query.dressingStart = query.rows.length;
  appendStepRows(query, dressing);
  query.grid.build(query.x, query.z, query.rows.length);
  return query;
}

function appendStepRows(query, source) {
  const { rows, x, z, originX, originZ } = query;
  for (let i = 0; i < source.length; i++) {
    const body = source[i];
    if (!body || body.alive === false || !body.pos || !hasFinitePose(body.pos)) continue;
    const row = rows.length;
    x[row] = body.pos.x - originX;
    z[row] = body.pos.z - originZ;
    rows.push(body);
    if (Math.abs(x[row]) > 1e8 || Math.abs(z[row]) > 1e8) {
      if (source !== query.dressing) query.displaced.add(body);
      if (isSweepCollider(body)) query.displacedColliders.push(body);
      continue;
    }
    noteColliderRadius(query, row, body);
  }
}

function hasFinitePose(pos) {
  return Number.isFinite(pos.x) && Number.isFinite(pos.z);
}

// A station on the far side of the sector must not widen every bolt sweep.
// Keep exceptionally wide bodies in the center grid for field queries and
// test their real footprint separately for contact queries.
function resetFootprint(query) {
  query.wideRows.length = 0;
  query.maxRadius = query.maxBodyRadius = 0;
}

function noteColliderRadius(query, row, body) {
  const r = body.radius;
  const large = Number.isFinite(r) && r > query.grid.cellSize;
  query.wide[row] = large ? 1 : 0;
  if (large) query.wideRows.push(row);
  else if (r > 0 && Number.isFinite(r)) {
    if (r > query.maxBodyRadius) query.maxBodyRadius = r;
    if (r > query.maxRadius && isSweepCollider(body)) query.maxRadius = r;
  }
}

function stepSpatialQuery(state) {
  const query = STEP_QUERIES.get(state);
  return query && query.tick === state.tick && query.source === (state.entityList || NO_BODIES)
    ? query : buildStepSpatialQuery(state);
}

export function recordStepSpatialSpawn(state, body) {
  const query = STEP_QUERIES.get(state);
  if (!query || query.tick !== state.tick || query.spawned.has(body)) return;
  query.spawned.add(body);
  if (isSweepCollider(body)) query.spawnedColliders.push(body);
}

function staysInStepCell(query, row, pos) {
  const { x, z, originX, originZ, grid } = query;
  const size = grid.cellSize;
  if (Math.abs(x[row]) > 1e8 || Math.abs(z[row]) > 1e8) return false;
  const nx = pos.x - originX, nz = pos.z - originZ;
  return (x[row] === nx || Math.floor(x[row] / size) === Math.floor(nx / size))
    && (z[row] === nz || Math.floor(z[row] / size) === Math.floor(nz / size));
}

// The tick prelude owns the counting sort. Later phases reconcile only the exceptions
// to those cells, while exact geometry always uses the entity's current pose.
export function syncStepSpatialQuery(state) {
  const query = stepSpatialQuery(state);
  const { rows, displaced } = query;
  const dressing = dressingStaticLayerFor(state).statics;
  query.dressingChanged = query.dressing !== dressing;
  displaced.clear();
  query.displacedColliders.length = 0;
  resetFootprint(query);
  const count = query.dressingChanged ? query.dressingStart : rows.length;
  for (let row = 0; row < count; row++) {
    const body = rows[row];
    if (body.alive === false || !body.pos) continue;
    if (!query.spawned.has(body) && !staysInStepCell(query, row, body.pos)) {
      if (row < query.dressingStart) displaced.add(body);
      if (isSweepCollider(body)) query.displacedColliders.push(body);
      continue;
    }
    noteColliderRadius(query, row, body);
  }
  if (query.dressingChanged) {
    for (const body of dressing) {
      if (isSweepCollider(body)) query.displacedColliders.push(body);
    }
  }
}

function compareBodies(a, b) {
  return compareStableIds(a.id, b.id);
}

// A whole wing can see most of a wave. Scatter contiguous ids into reusable
// slots instead of comparison sorting hundreds of contacts every fixed step.
// Sparse sector ids, mixed keys and duplicates keep the stable general order.
function orderBodies(out, slots) {
  if (out.length < 48) return out.sort(compareBodies);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const id = out[i].id;
    if (!Number.isSafeInteger(id)) return out.sort(compareBodies);
    if (id < lo) lo = id;
    if (id > hi) hi = id;
    if (hi - lo > out.length * 4) return out.sort(compareBodies);
  }
  const span = hi - lo + 1;
  for (let i = 0; i < out.length; i++) {
    const slot = out[i].id - lo;
    if (slots[slot]) {
      slots.fill(null, 0, span);
      return out.sort(compareBodies);
    }
    slots[slot] = out[i];
  }
  for (let i = 0, j = 0; i < span; i++) {
    if (slots[i]) out[j++] = slots[i];
    slots[i] = null;
  }
  return out;
}

function isSweepCollider(body) {
  return body.collides && body.type !== 'projectile';
}

function appendStepCandidate(body, x, z, radius, kind, out) {
  if (!body?.pos || body.alive === false || (kind === COLLIDERS && !isSweepCollider(body))) return;
  if (kind === CRAFT_CENTERS && body.type !== 'ship' && body.type !== 'drone') return;
  const dx = body.pos.x - x;
  const dz = body.pos.z - z;
  const reach = kind === CENTERS || kind === CRAFT_CENTERS ? radius : radius + (body.radius || 0);
  if (kind === STRIKE_FOOTPRINT ? Math.max(Math.abs(dx), Math.abs(dz)) <= reach : dx * dx + dz * dz <= reach * reach) {
    out.push(body);
  }
}

function queryStepBodies(state, pos, radius, out, kind) {
  out.length = 0;
  if (!pos || !hasFinitePose(pos) || !(radius >= 0)) return out;
  const query = stepSpatialQuery(state);
  const { grid, rows, hits, originX, originZ, spawned, displaced } = query;
  const colliders = kind === COLLIDERS;
  const span = radius + (colliders ? query.maxRadius : kind === STRIKE_FOOTPRINT ? query.maxBodyRadius : 0);
  const x = pos.x;
  const z = pos.z;
  const cx = x - originX;
  const cz = z - originZ;
  const count = grid.queryBounds(cx - span, cz - span, cx + span, cz + span, hits);
  const extra = colliders || kind === STRIKE_FOOTPRINT ? query.wideRows.length : 0;
  for (let i = 0; i < count + extra; i++) {
    const row = i < count ? hits[i] : query.wideRows[i - count];
    if (extra && i < count && query.wide[row]) continue;
    const body = rows[row];
    if (row >= query.dressingStart && (!colliders || query.dressingChanged)) continue;
    if ((spawned.size && spawned.has(body)) || (displaced.size && displaced.has(body))) continue;
    appendStepCandidate(body, x, z, radius, kind, out);
  }
  if (colliders) {
    for (const body of query.displacedColliders) appendStepCandidate(body, x, z, radius, kind, out);
    for (const body of query.spawnedColliders) appendStepCandidate(body, x, z, radius, kind, out);
  } else {
    for (const body of displaced) appendStepCandidate(body, x, z, radius, kind, out);
    for (const body of spawned) appendStepCandidate(body, x, z, radius, kind, out);
  }
  return out.length > 1 ? orderBodies(out, query.byOffset) : out;
}

export function queryStepField(state, pos, radius, radial, contains, out) {
  out.length = 0;
  const query = stepSpatialQuery(state);
  const { grid, rows, originX, originZ, spawned, displaced } = query;
  const r2 = radius * radius;
  function add(body, insideCell) {
    if (!body?.pos || body.alive === false) return;
    if (!insideCell || !radial) {
      const dx = body.pos.x - pos.x, dz = body.pos.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (radial ? !(d2 < r2) : d2 > r2 || !contains(body.pos.x, body.pos.z)) return;
    }
    out.push(body);
  }
  grid.visitCircleCells(pos.x - originX, pos.z - originZ, radius, (entries, start, end, inside) => {
    for (let i = start; i < end; i++) {
      const row = entries[i], body = rows[row];
      if (row >= query.dressingStart || spawned.has(body) || displaced.has(body)) continue;
      add(body, inside);
    }
  });
  for (const body of displaced) add(body, false);
  for (const body of spawned) add(body, false);
  if (out.length > 1) out.sort(compareBodies);
  return out;
}

export function queryStepRadius(state, pos, radius, out) {
  return queryStepBodies(state, pos, radius, out, CENTERS);
}

// Hull fuses ignore passing shots. Filter them in the shared gather, before
// the sort, instead of repeatedly sorting a volley for every nearby fuse.
export function queryStepCraft(state, pos, radius, out) {
  return queryStepBodies(state, pos, radius, out, CRAFT_CENTERS);
}

export function queryStepColliders(state, pos, radius, out) {
  return queryStepBodies(state, pos, radius, out, COLLIDERS);
}

export function queryStepStrikeCandidates(state, pos, radius, out) {
  // A mine tests a relative motion segment. Keep the old bucket footprint's
  // conservative edge and body extents before the exact segment test.
  return queryStepBodies(state, pos, radius + (state.spatialHash?.cell ?? 64), out, STRIKE_FOOTPRINT);
}

function compareStableIds(left, right) {
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  const a = String(left);
  const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function liveEntityForId(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const entity = state.entities.get(id);
  return entity && entity.alive ? entity : null;
}

function candidateMatches(
  entity,
  entityType,
  team,
  eligible = null,
  eligibleForRequest = null,
  request = null,
  state = null,
) {
  return !!(entity && entity.pos
    && (entityType == null || entity.type === entityType)
    && (team == null || entity.team === team)
    && (!eligible || eligible(entity))
    && (!eligibleForRequest || eligibleForRequest(entity, request, state)));
}

function considerNearest(state, request, id, entityType, team, eligible, eligibleForRequest, diagnostics = null) {
  if (id == null || id === request.sourceEntityId || request.seenIds.has(id)) return;
  request.seenIds.add(id);
  if (diagnostics) diagnostics.queryCandidates++;

  const entity = liveEntityForId(state, id);
  if (!candidateMatches(entity, entityType, team, eligible, eligibleForRequest, request, state)) return;
  const dx = entity.pos.x - request.x;
  const dz = entity.pos.z - request.z;
  const distanceSq = dx * dx + dz * dz;
  if (distanceSq < request.bestDistanceSq || (
    request.resultId != null && distanceSq === request.bestDistanceSq
      && compareStableIds(id, request.resultId) < 0
  )) {
    request.bestDistanceSq = distanceSq;
    request.resultId = id;
  }
}

/**
 * Deterministic full-domain oracle for the nearest-query contract. It resolves every candidate
 * through the authoritative entity map and orders exact ties by stable entity ID.
 */
export function findNearestEntityIdFullScan(state, request, options = {}) {
  const entityType = options.entityType ?? null;
  const team = options.team ?? null;
  const eligible = typeof options.eligible === 'function' ? options.eligible : null;
  const eligibleForRequest = typeof options.eligibleForRequest === 'function' ? options.eligibleForRequest : null;
  const source = state && Array.isArray(state.entityList) ? state.entityList : [];
  const radius = positive(request && request.r);
  const x = Number(request && request.x);
  const z = Number(request && request.z);
  let resultId = null;
  let bestDistanceSq = radius * radius;

  if (!Number.isFinite(x) || !Number.isFinite(z) || radius <= 0) return null;
  for (let index = 0; index < source.length; index++) {
    const sourceEntity = source[index];
    const entity = liveEntityForId(state, sourceEntity && sourceEntity.id);
    if (!candidateMatches(entity, entityType, team, eligible, eligibleForRequest, request, state)
      || entity.id === request.sourceEntityId) continue;
    const dx = entity.pos.x - x;
    const dz = entity.pos.z - z;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < bestDistanceSq || (
      resultId != null && distanceSq === bestDistanceSq
        && compareStableIds(entity.id, resultId) < 0
    )) {
      bestDistanceSq = distanceSq;
      resultId = entity.id;
    }
  }
  return resultId;
}

/**
 * Create one bounded nearest-entity batch owner around the existing SpatialHash. Request objects,
 * candidate arrays, and dedupe sets grow to a high-water mark and are then reused. Candidate object
 * references are cleared before execute() returns; callers retain only scalar request/result IDs.
 * `eligible` is a shared candidate gate; optional `eligibleForRequest(candidate, request, state)`
 * handles observer-specific filtering before nearest/tie selection. Do not retain the pooled request.
 */
export function createNearestEntityQueryService(initialState, options = {}) {
  let state = initialState;
  const entityType = options.entityType ?? null;
  const team = options.team ?? null;
  const eligible = typeof options.eligible === 'function' ? options.eligible : null;
  const eligibleForRequest = typeof options.eligibleForRequest === 'function' ? options.eligibleForRequest : null;
  const fallbackIndex = typeof options.fallbackIndex === 'string' ? options.fallbackIndex : null;
  const shadow = options.shadow === true;
  const rejectShadowMismatch = options.rejectShadowMismatch !== false;
  const requests = [];
  const requestPool = [];
  const spawnedEntityIds = [];
  const spawnedEntitySet = new Set();
  const exceptionalEntityIds = [];
  const exceptionalEntityPositions = new Map();
  let exceptionalSeeded = false;
  const diagnostics = {
    queryBatches: 0,
    spatialBatches: 0,
    fallbackBatches: 0,
    queryRequests: 0,
    queryCandidates: 0,
    queryResults: 0,
    queryScratchGrowth: 0,
    spawnSupplements: 0,
    exceptionalCandidates: 0,
    exceptionalEntities: 0,
    shadowChecks: 0,
    shadowMismatches: 0,
    lastBatchRequests: 0,
    lastBatchCandidates: 0,
    highWaterRequests: 0,
  };

  function setState(nextState) {
    if (state !== nextState) {
      state = nextState;
      spawnedEntityIds.length = 0;
      spawnedEntitySet.clear();
      exceptionalEntityIds.length = 0;
      exceptionalEntityPositions.clear();
      exceptionalSeeded = false;
      diagnostics.exceptionalEntities = 0;
    }
    return service;
  }

  function begin() {
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index];
      request.out.length = 0;
      request.seenIds.clear();
      request.requestId = null;
      request.sourceEntityId = null;
      request.resultId = null;
    }
    requests.length = 0;
    return service;
  }

  function request(requestId, sourceEntityId, x, z, radius) {
    const index = requests.length;
    let entry = requestPool[index];
    if (!entry) {
      entry = {
        requestId: null,
        sourceEntityId: null,
        entityType,
        team,
        limit: 1,
        x: 0,
        z: 0,
        r: 0,
        radiusSq: 0,
        out: [],
        seenIds: new Set(),
        resultId: null,
        bestDistanceSq: 0,
      };
      requestPool[index] = entry;
      diagnostics.queryScratchGrowth++;
    }

    const nextX = Number(x);
    const nextZ = Number(z);
    const nextRadius = positive(radius);
    entry.requestId = requestId;
    entry.sourceEntityId = sourceEntityId;
    entry.x = Number.isFinite(nextX) ? nextX : 0;
    entry.z = Number.isFinite(nextZ) ? nextZ : 0;
    entry.r = Number.isFinite(nextX) && Number.isFinite(nextZ) ? nextRadius : 0;
    entry.radiusSq = entry.r * entry.r;
    entry.out.length = 0;
    entry.seenIds.clear();
    entry.resultId = null;
    entry.bestDistanceSq = entry.radiusSq;
    requests.push(entry);
    if (requests.length > diagnostics.highWaterRequests) diagnostics.highWaterRequests = requests.length;
    return entry;
  }

  function addExceptionalEntityId(id) {
    if (id == null || exceptionalEntityPositions.has(id)) return;
    exceptionalEntityPositions.set(id, exceptionalEntityIds.length);
    exceptionalEntityIds.push(id);
    diagnostics.exceptionalEntities = exceptionalEntityIds.length;
  }

  function removeExceptionalEntityId(id) {
    const index = exceptionalEntityPositions.get(id);
    if (index == null) return;
    const lastIndex = exceptionalEntityIds.length - 1;
    const lastId = exceptionalEntityIds[lastIndex];
    exceptionalEntityIds.pop();
    exceptionalEntityPositions.delete(id);
    if (index !== lastIndex) {
      exceptionalEntityIds[index] = lastId;
      exceptionalEntityPositions.set(lastId, index);
    }
    diagnostics.exceptionalEntities = exceptionalEntityIds.length;
  }

  function recordSpawn(payload) {
    const entity = payload && typeof payload === 'object' && payload.entity || null;
    const id = payload && typeof payload === 'object'
      ? (payload.id != null ? payload.id : entity && entity.id)
      : payload;
    if (id == null) return;
    if (!spawnedEntitySet.has(id)) {
      spawnedEntitySet.add(id);
      spawnedEntityIds.push(id);
    }
    const live = entity || liveEntityForId(state, id);
    if (live && !live.collides) addExceptionalEntityId(id);
  }

  function recordDestroy(payload) {
    const id = payload && typeof payload === 'object'
      ? (payload.id != null ? payload.id : payload.entityId)
      : payload;
    if (id != null) removeExceptionalEntityId(id);
  }

  function fallbackSource() {
    const index = state && state.entityIndex;
    if (fallbackIndex && entityIndexMarked(index)
      && Array.isArray(index[fallbackIndex])) return index[fallbackIndex];
    return state && Array.isArray(state.entityList) ? state.entityList : [];
  }

  function seedExceptionalEntities() {
    if (exceptionalSeeded) return;
    exceptionalSeeded = true;
    const source = fallbackSource();
    for (let index = 0; index < source.length; index++) {
      const sourceEntity = source[index];
      const entity = liveEntityForId(state, sourceEntity && sourceEntity.id);
      if (entity && !entity.collides) addExceptionalEntityId(entity.id);
    }
    diagnostics.exceptionalEntities = exceptionalEntityIds.length;
  }

  function execute() {
    const requestCount = requests.length;
    diagnostics.lastBatchRequests = requestCount;
    diagnostics.lastBatchCandidates = 0;
    if (requestCount === 0) {
      spawnedEntityIds.length = 0;
      spawnedEntitySet.clear();
      return requests;
    }

    diagnostics.queryBatches++;
    diagnostics.queryRequests += requestCount;
    const candidatesBefore = diagnostics.queryCandidates;
    const hash = state && state.spatialHash;

    if (hasActiveSpatialHash(hash) && typeof hash.queryRadiusBatch === 'function') {
      seedExceptionalEntities();
      hash.queryRadiusBatch(requests);
      diagnostics.spatialBatches++;
      for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
        const entry = requests[requestIndex];
        for (let candidateIndex = 0; candidateIndex < entry.out.length; candidateIndex++) {
          const candidate = entry.out[candidateIndex];
          considerNearest(
            state, entry, candidate && candidate.id, entityType, team, eligible, eligibleForRequest, diagnostics,
          );
        }
      }
      for (let candidateIndex = 0; candidateIndex < exceptionalEntityIds.length; candidateIndex++) {
        const id = exceptionalEntityIds[candidateIndex];
        for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
          diagnostics.exceptionalCandidates++;
          considerNearest(
            state, requests[requestIndex], id, entityType, team, eligible, eligibleForRequest, diagnostics,
          );
        }
      }
    } else {
      diagnostics.fallbackBatches++;
      const source = fallbackSource();
      for (let candidateIndex = 0; candidateIndex < source.length; candidateIndex++) {
        const candidate = source[candidateIndex];
        const id = candidate && candidate.id;
        for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
          considerNearest(
            state, requests[requestIndex], id, entityType, team, eligible, eligibleForRequest, diagnostics,
          );
        }
      }
    }

    for (let candidateIndex = 0; candidateIndex < spawnedEntityIds.length; candidateIndex++) {
      const id = spawnedEntityIds[candidateIndex];
      for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
        considerNearest(
          state, requests[requestIndex], id, entityType, team, eligible, eligibleForRequest, diagnostics,
        );
      }
    }
    diagnostics.spawnSupplements += spawnedEntityIds.length;
    spawnedEntityIds.length = 0;
    spawnedEntitySet.clear();

    let mismatch = null;
    for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
      const entry = requests[requestIndex];
      if (entry.resultId != null) diagnostics.queryResults++;
      if (shadow) {
        diagnostics.shadowChecks++;
        const expected = findNearestEntityIdFullScan(state, entry, { entityType, team, eligible, eligibleForRequest });
        if (expected !== entry.resultId) {
          diagnostics.shadowMismatches++;
          if (!mismatch) {
            mismatch = `nearest-query mismatch for ${entry.requestId}: expected ${expected}, got ${entry.resultId}`;
          }
        }
      }
      entry.out.length = 0;
      entry.seenIds.clear();
    }

    diagnostics.lastBatchCandidates = diagnostics.queryCandidates - candidatesBefore;
    if (mismatch && rejectShadowMismatch) throw new Error(mismatch);
    return requests;
  }

  function reset() {
    begin();
    spawnedEntityIds.length = 0;
    spawnedEntitySet.clear();
    exceptionalEntityIds.length = 0;
    exceptionalEntityPositions.clear();
    exceptionalSeeded = false;
    diagnostics.exceptionalEntities = 0;
    diagnostics.lastBatchRequests = 0;
    diagnostics.lastBatchCandidates = 0;
    return service;
  }

  const service = {
    setState,
    begin,
    request,
    recordSpawn,
    recordDestroy,
    execute,
    reset,
    getRequests: () => requests,
    getRequestPool: () => requestPool,
    getDiagnostics: () => diagnostics,
  };
  return service;
}
