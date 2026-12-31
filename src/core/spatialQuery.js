import { STEP_QUERIES, NO_BODIES, addSupplement, currentGrid } from './spatialStep.js';
export { recordStepSpatialSpawn } from './spatialStep.js';
import { entityIndexLane, entityIndexMarked, entityIndexReady } from './entityIndexRead.js';
import { entityIndexFresh, entityListPosition } from './entityQuery.js';
import { isPlainBoundBullet, projectileStoreFor } from './projectileFlight.js';
import { createCsrGrid, CSR_COORD_LIMIT } from './csrGrid.js';
import { ColumnVec3 } from './transformTable.js';
import { dressingStaticLayerFor } from '../world/dressingTable.js';

// Each changed slot joins the existing per-query exception list until the
// next counting sort. Bound that extra work even in a dense projectile wave.
const MAX_RELOCATED_ROWS = 8;
// Sensor padding, strike reach and wing grouping use a 160-unit sector.
// Physical bins can be finer without shrinking those gameplay distances.
const SPATIAL_SECTOR = 160;
const SWARM_BIN = SPATIAL_SECTOR / 2;
// Verify mode cross-checks a short mover refit against the full walk.
const REST_VERIFY = typeof process !== 'undefined' && process.env?.SF_REST_VERIFY === '1';

// Select a domain before ordering the results. Decorations participate in solid
// sweeps only, never in entity queries (including field and mine membership).
const CRAFT = 1, MASS = 2, OTHER = 4, DRESSING = 8, PICKUP = 512;
const ENTITIES = CRAFT | MASS | OTHER;
const OPEN_RADIUS = 1024, EXCLUDE_PROJECTILES = 2048;
const SOLID = 16, FOOTPRINT = 32, COLLIDABLE = 64, EXCLUDE_BOLTS = 128, COLLISION_RADIUS = 256;
export const STEP_MASK = Object.freeze({
  ENTITIES, CRAFT, MASS, FOOTPRINT,
  COLLISION_FOOTPRINT: FOOTPRINT | COLLISION_RADIUS,
  COLLIDERS: ENTITIES | DRESSING | SOLID,
});

function createLayer() {
  return {
    grid: createCsrGrid(), rows: [], exceptions: [], relocated: [], exceptional: new Uint8Array(0),
    x: new Float64Array(0), z: new Float64Array(0), hits: new Int32Array(0), slot: new Int32Array(0),
    transforms: null, baseExceptions: 0, baseRadius: 0, baseBodyRadius: 0, baseReady: false,
    originX: 0, originZ: 0, maxRadius: 0, maxBodyRadius: 0, displacement: 0,
    count: 0, rebuild: false, gridBuilds: 0, skinsPending: false, numericLane: false,
  };
}

function resetBounds(layer) {
  layer.exceptions.length = 0;
  layer.maxRadius = layer.maxBodyRadius = layer.displacement = 0;
  layer.skinsPending = layer.numericLane;
}

function hasFinitePose(pos) {
  return Number.isFinite(pos.x) && Number.isFinite(pos.z);
}

function isSweepCollider(body) {
  return body.collides && body.type !== 'projectile';
}

// A physical effect can reach a larger skin than the displayed body. Track
// that bound during binning/refit, without broadening ordinary hit tests.
function outerRadius(body, radius) {
  const physical = body.physicsBody?.radius;
  return physical > radius ? physical : radius;
}

// One cell of motion or outer radius, or a binned centre past the grid
// coordinate limit, puts a row outside the regular gather.
function rejectsRow(layer, row, outer, displacement) {
  const size = layer.grid.cellSize;
  return displacement > size || outer > size ||
    Math.abs(layer.x[row]) > CSR_COORD_LIMIT || Math.abs(layer.z[row]) > CSR_COORD_LIMIT;
}

// The grid holds one centre per row. Pad the cell window by the motion since
// binning and the appropriate radius. A teleport or a giant station must not
// turn every local gather into a sector walk, so visit those rows separately.
function boundRow(layer, row, body, displacement) {
  const authored = body.radius;
  const radius = authored > 0 ? authored : 0;
  const outer = layer.skinsPending ? radius : outerRadius(body, radius);
  if (rejectsRow(layer, row, outer, displacement)) {
    layer.exceptional[row] = 1;
    layer.exceptions.push(row);
    return;
  }
  layer.exceptional[row] = 0;
  if (displacement > layer.displacement) layer.displacement = displacement;
  if (outer > layer.maxBodyRadius) layer.maxBodyRadius = outer;
  if (radius > layer.maxRadius && isSweepCollider(body)) layer.maxRadius = radius;
}

// Ordinary motion, weapons and sensors need only the authored radius. Fit
// physical skins once on demand for powers and effects, after any refit.
// Only reconciled numeric lanes defer this work. Mixed-id ties preserve the
// original exception order, and resident cover is fitted once at publication.
function fitPhysicalSkins(layer) {
  const { rows, exceptional, exceptions, grid } = layer;
  for (let i = 0; i < rows.length; i++) {
    if (exceptional[i]) continue;
    const radius = rows[i].physicsBody?.radius;
    if (!Number.isFinite(radius) || radius <= layer.maxBodyRadius) continue;
    if (radius > grid.cellSize) {
      exceptional[i] = 1;
      exceptions.push(i);
    } else layer.maxBodyRadius = radius;
  }
  layer.skinsPending = false;
}

function includeRelocatedRows(layer) {
  for (let i = 0; i < layer.relocated.length; i++) {
    const row = layer.relocated[i];
    if (layer.exceptional[row]) continue;
    // Code 2 marks a relocated-only row. Readers use the code as true/false.
    layer.exceptional[row] = 2;
    layer.exceptions.push(row);
  }
}

function beginBins(layer, origin, moving, size = SPATIAL_SECTOR) {
  if (layer.grid.cellSize !== size) layer.grid = createCsrGrid({ cellSize: size });
  // Cover is already revision-gated. Moving slots can keep their cell across
  // ticks even if the body occupying a slot changed. Refit live poses, radii
  // and membership in the same walk, without a second roster comparison.
  layer.rebuild = !moving || layer.grid.count === 0;
  layer.relocated.length = 0;
  layer.count = 0;
  layer.originX = origin?.x ?? 0;
  layer.originZ = origin?.z ?? 0;
  resetBounds(layer);
}

function binBody(layer, body, px, pz) {
  const row = layer.count++;
  if (row === layer.x.length) {
    const capacity = Math.max(row * 2, 128);
    const x = new Float64Array(capacity), z = new Float64Array(capacity);
    const exceptional = new Uint8Array(capacity);
    const slot = new Int32Array(capacity);
    x.set(layer.x);
    z.set(layer.z);
    exceptional.set(layer.exceptional);
    slot.set(layer.slot);
    layer.x = x;
    layer.z = z;
    layer.exceptional = exceptional;
    layer.slot = slot;
    layer.hits = new Int32Array(capacity * 2); // [begin, end) per nonempty strip
    layer.rebuild = true;
  }
  layer.rows[row] = body;
  const x = layer.x[row] = px - layer.originX;
  const z = layer.z[row] = pz - layer.originZ;
  // A foreign table or a plain pose stays -1, so the refit reads that row every time.
  let slot = -1;
  const transforms = layer.transforms;
  if (transforms && ColumnVec3.tableOf(body.pos) === transforms) slot = ColumnVec3.slotOf(body.pos);
  layer.slot[row] = slot;
  if (!layer.rebuild && !layer.grid.containsRow(row, x, z)) {
    if (layer.relocated.length === MAX_RELOCATED_ROWS) layer.rebuild = true;
    else layer.relocated.push(row);
  }
  boundRow(layer, row, body, 0);
}

function finishBins(layer) {
  const { rows, count, grid } = layer;
  rows.length = count;
  if (count) {
    if (layer.rebuild || grid.count - count > MAX_RELOCATED_ROWS) {
      layer.relocated.length = 0;
      layer.gridBuilds++;
      grid.build(layer.x, layer.z, count);
    } else includeRelocatedRows(layer);
  }
  // The mover layer alone records the built bounds a short refit starts from.
  // A skin fit raises the live numbers past these base values.
  if (layer.transforms) {
    layer.baseExceptions = layer.exceptions.length;
    layer.baseRadius = layer.maxRadius;
    layer.baseBodyRadius = layer.maxBodyRadius;
    layer.baseReady = true;
  }
}

// A solid sweep can never hit another round. Partition during the one source
// walk so a volley neither expands the hull search bounds nor visits itself.
function binLayer(layer, source, origin, exclude) {
  const shots = layer.shots;
  beginBins(layer, origin, !!shots);
  if (shots) beginBins(shots, origin, true);
  for (let i = 0; i < source.length; i++) {
    const body = source[i];
    if (!body?.pos || body.alive === false || exclude?.has(body) || !hasFinitePose(body.pos)) continue;
    binBody(shots && body.type === 'projectile' ? shots : layer, body, body.pos.x, body.pos.z);
  }
  finishBins(layer);
  if (shots) finishBins(shots);
}


// Core publishes spatialStaticVersion on repair removal, reclassification
// and geometry refresh. The dressing owner folds its own physical generation
// into the same roster identity. Check it even between sweeps in one tick.
function refreshCover(query, state, midStep) {
  const index = entityIndexReady(state) ? state.entityIndex : null;
  // Clearing the index empties its arrays in place. If no statics are added
  // back, the version is unchanged, so the empty roster needs its own key.
  const statics = index?.spatialStatics?.length ? index.spatialStatics : NO_BODIES;
  const roster = dressingStaticLayerFor(state, statics, index?.spatialStaticVersion);
  const sector = state.world?.currentSectorId;
  const cover = query.cover;
  if (cover.roster === roster && cover.sector === sector) return;
  cover.roster = roster;
  cover.sector = sector;
  query.obstacleCover.length = 0;
  query.counts.coverRebuilds++;
  cover.members.clear();
  for (let i = 0; i < statics.length; i++) cover.members.add(statics[i]);
  if (midStep) {
    // A released piece can become movable without a birth event. Give it the
    // same single supplemental slot as a spawn until the next moving build.
    for (let i = 0; i < cover.entityCount; i++) {
      const body = cover.rows[i];
      if (body.alive !== false && !cover.members.has(body) && state.entities?.get(body.id) === body) {
        addSupplement(query, body);
      }
    }
  }
  binLayer(cover, roster.statics, state.world?.frameOrigin);
  cover.entityCount = cover.rows.length;
  while (cover.entityCount && !cover.members.has(cover.rows[cover.entityCount - 1])) cover.entityCount--;
}

export function buildStepSpatialQuery(state, snapshotMovers = null) {
  const query = buildGrid(state, snapshotMovers);
  query.published = true;
  return query;
}

function buildGrid(state, snapshotMovers) {
  let query = STEP_QUERIES.get(state);
  if (!query) {
    query = createLayer();
    query.shots = createLayer();
    query.shots.spawned = new Set();
    query.cover = createLayer();
    query.cover.members = new Set();
    query.spawned = new Set();
    query.byOffset = { slots: [], words: new Int32Array(0) };
    query.request = {};
    // Pending perf counters; core flushes them into state.perfRuntime once per step.
    query.counts = { builds: 0, rebuilds: 0, coverRebuilds: 0, refits: 0, queries: 0, candidates: 0 };
    query.byListPosition = (a, b) => entityListPosition(query.source, a) - entityListPosition(query.source, b);
    query.obstacleCover = [];
    // Only the reconciled, disjoint mover/shot/passive lanes take this path.
    // A foreign or incomplete roster goes through binLayer's cover check.
    query.admitPose = (body, x, z) => {
      if (Number.isFinite(x) && Number.isFinite(z)) {
        binBody(body.type === 'projectile' ? query.shots : query, body, x, z);
      }
    };
    STEP_QUERIES.set(state, query);
  }
  query.published = false;
  query.counts.builds++;
  query.tick = state.tick;
  query.transforms = state.transforms || null;
  query.source = state.entityList || NO_BODIES;
  query.spawned.clear();
  query.shots.spawned.clear();
  query.mayOverlap = false;
  refreshCover(query, state, false);
  // Moving bins exclude fixed cover at build time. Recheck membership only
  // if cover is replaced between the build and a query in this same tick.
  query.binnedCover = query.cover.roster;
  const index = state.entityIndex;
  const origin = state.world?.frameOrigin;
  // Core's mover, bound shot, passive and cover lanes partition a reconciled list. Queries sort by unique numeric id,
  // so their result is independent of lane order. Mixed keys can tie by String(id);
  // keep the original list order for those, foreign rows and standalone callers.
  if (snapshotMovers && index?.ready && index._numericSpatialIds === true
      && index._sourceList === query.source && index._sourceLength === query.source.length
      && index.movables.length + index.spatialPassive.length + query.cover.members.size
        + projectileStoreFor(state).boundCount === query.source.length) {
    query.numericLane = query.shots.numericLane = true;
    // Short sweeps dominate packed Swarm fights. Quarter the area of each
    // visited cell there. Only disjoint numeric lanes allow a different
    // traversal order. Mixed-key ties retain the source grid above.
    const size = state.run?.ruleset === 'swarm' ? SWARM_BIN : SPATIAL_SECTOR;
    beginBins(query, origin, true, size);
    beginBins(query.shots, origin, true, size);
    snapshotMovers(state, query.admitPose);
    for (const body of index.spatialPassive) {
      if (body?.pos && body.alive !== false) query.admitPose(body, body.pos.x, body.pos.z);
    }
    finishBins(query);
    finishBins(query.shots);
  } else {
    query.numericLane = query.shots.numericLane = false;
    binLayer(query, query.source, origin, query.cover.members);
    if (snapshotMovers) snapshotMovers(state);
  }
  return query;
}


export function hasStepSpatialQuery(state) {
  return currentGrid(state)?.published === true;
}

export function stepSpatialCellSize() {
  return SPATIAL_SECTOR;
}

function stepSpatialQuery(state) {
  const query = currentGrid(state);
  // A standalone sweep or preview can need a grid without running core's prelude.
  // It must not switch unrelated callers away from their explicit fallback.
  if (!query) return buildGrid(state, null);
  refreshCover(query, state, true);
  return query;
}

// Restored sleepers are physics table rows, not entities, and their owner holds no game
// state for the step query to key on. One private CSR grid over table rows serves the
// first pre-step sweep after a restore, before Rapier has a broad phase. The square
// query padded by the largest row radius (plus one cell) is a superset of the old
// disc-bucket neighbourhood; callers still gate every candidate exactly.
export function createRestoredSleepGrid() {
  return {
    grid: createCsrGrid({ cellSize: 64 }), rows: [], xs: [], zs: [],
    maxRadius: 0, hits: new Int32Array(256), built: false,
  };
}

export function addRestoredSleepRow(index, row, x, z, radius) {
  index.rows.push(row);
  index.xs.push(x);
  index.zs.push(z);
  if (radius > index.maxRadius) index.maxRadius = radius;
}

export function buildRestoredSleepGrid(index) {
  index.grid.build(Float64Array.from(index.xs), Float64Array.from(index.zs), index.rows.length);
  index.built = true;
}

export function queryRestoredSleepGrid(index, x, z, radius, out) {
  out.length = 0;
  if (!index.built || !index.rows.length) return out;
  const pad = radius + index.maxRadius + index.grid.cellSize;
  let hits = index.hits;
  for (;;) {
    const count = index.grid.queryBounds(x - pad, z - pad, x + pad, z + pad, hits);
    if (count < hits.length) {
      for (let i = 0; i < count; i++) out.push(index.rows[hits[i]]);
      return out;
    }
    hits = new Int32Array(hits.length * 2);
    index.hits = hits;
  }
}


// Moves this step's grid work into the perf runtime (Combat Lab, perf reports). Counting is a
// few integer adds per query; the flush happens once per step beside the lifetime sweep.
export function flushStepSpatialCounters(state, perfRuntime) {
  const query = STEP_QUERIES.get(state);
  if (!query) return;
  const counts = query.counts;
  counts.rebuilds = query.gridBuilds + query.shots.gridBuilds;
  query.gridBuilds = query.shots.gridBuilds = 0;
  if (perfRuntime && typeof perfRuntime.recordSpatialQuery === 'function') perfRuntime.recordSpatialQuery(counts);
  counts.builds = counts.rebuilds = counts.coverRebuilds = counts.refits = counts.queries = counts.candidates = 0;
}

// The prelude bins once. Fields, mines and native motion refit the bounds at
// their phase boundaries. Mines also test the previous velocity segment.
// The core opens a pose boundary after binning, so a mover row with no
// column write since the build keeps its binned displacement and radius.
// The short refit measures only written rows, rows without a column slot, and
// a body whose vector was replaced or whose radius outgrew the bound.
export function syncStepSpatialQuery(state, stepS = 0) {
  const query = stepSpatialQuery(state);
  query.counts.refits++;
  refitBounds(query, stepS, true);
  if (query.shots.rows.length) refitBounds(query.shots, 0);
}

// Permanent placement must see post-physics snaps, even on normally fixed
// cover. Refit once per placement search, outside the per-tick physics path.
export function syncPlacementSpatialQuery(state) {
  const query = stepSpatialQuery(state);
  query.counts.refits++;
  refitBounds(query, 0);
  refitBounds(query.cover, 0);
}

function refitAll(layer, stepS) {
  resetBounds(layer);
  const { rows, x, z, originX, originZ } = layer;
  for (let row = 0; row < rows.length; row++) {
    const body = rows[row], pos = body.pos;
    if (body.alive === false || !pos) continue;
    const dx = pos.x - originX - x[row], dz = pos.z - originZ - z[row];
    let displacement = Math.max(Math.abs(dx), Math.abs(dz));
    const vel = stepS && body.vel;
    if (vel && body.type !== 'projectile') {
      displacement += stepS * Math.max(Math.abs(vel.x || 0), Math.abs(vel.z || 0));
    }
    boundRow(layer, row, body, displacement);
  }
  includeRelocatedRows(layer);
}

// Short mover refit. A row whose slot stamp differs from the epoch has no
// column pose write since the build, so it keeps its built bound. A vector put
// in place of the column view and a body that grew list no pose write, so those
// rows are read too. Any read row whose rejection verdict differs from its built
// code 1 verdict fails the attempt, and the caller walks every row again.
function refitMoved(layer) {
  if (!layer.baseReady || !layer.transforms) return false;
  const transforms = layer.transforms;
  const stamps = transforms.poseStamp;
  const { rows, x, z, originX, originZ, exceptional, slot } = layer;
  for (let i = layer.baseExceptions; i < layer.exceptions.length; i++) {
    exceptional[layer.exceptions[i]] = 0;
  }
  layer.exceptions.length = layer.baseExceptions;
  layer.maxRadius = layer.baseRadius;
  layer.maxBodyRadius = layer.baseBodyRadius;
  layer.displacement = 0;
  // The numeric lane is required here, so skins stay pending and radius is the outer bound.
  layer.skinsPending = true;
  const epoch = transforms.poseEpoch;
  for (let row = 0; row < rows.length; row++) {
    const body = rows[row], pos = body.pos, s = slot[row];
    if (s >= 0 && stamps[s] !== epoch && ColumnVec3.atSlot(pos, transforms, s) && !(body.radius > layer.maxRadius)) continue;
    if (body.alive === false || !pos) continue;
    const dx = pos.x - originX - x[row], dz = pos.z - originZ - z[row];
    const displacement = Math.max(Math.abs(dx), Math.abs(dz));
    const authored = body.radius;
    const radius = authored > 0 ? authored : 0;
    const over = rejectsRow(layer, row, radius, displacement);
    if (over !== (exceptional[row] === 1)) return false;
    if (over) continue;
    if (displacement > layer.displacement) layer.displacement = displacement;
    if (radius > layer.maxBodyRadius) layer.maxBodyRadius = radius;
    if (radius > layer.maxRadius && isSweepCollider(body)) layer.maxRadius = radius;
  }
  return true;
}

function verifyMoved(layer, stepS) {
  const savedExceptions = layer.exceptions.slice();
  const savedExceptional = layer.exceptional.slice();
  const savedRadius = layer.maxRadius, savedBodyRadius = layer.maxBodyRadius;
  const savedDisplacement = layer.displacement, savedSkins = layer.skinsPending;
  refitAll(layer, stepS);
  const liveRows = (list) => list.filter((row) => layer.rows[row] && layer.rows[row].alive !== false && layer.rows[row].pos);
  const shortRows = liveRows(savedExceptions), fullRows = liveRows(layer.exceptions);
  let differ = savedRadius < layer.maxRadius || savedBodyRadius < layer.maxBodyRadius ||
    savedDisplacement < layer.displacement || shortRows.length !== fullRows.length ||
    shortRows.some((row, i) => row !== fullRows[i]);
  if (differ) {
    let body = null;
    for (let row = 0; row < layer.rows.length && !body; row++) {
      const b = layer.rows[row];
      if (b.alive === false || !b.pos) continue;
      const radius = b.radius > 0 ? b.radius : 0;
      const outer = layer.skinsPending ? radius : outerRadius(b, radius);
      const moved = Math.max(Math.abs(b.pos.x - layer.originX - layer.x[row]), Math.abs(b.pos.z - layer.originZ - layer.z[row]));
      if ((radius > savedRadius && isSweepCollider(b)) || outer > savedBodyRadius ||
          moved > savedDisplacement || savedExceptions.includes(row) !== layer.exceptions.includes(row)) body = b;
    }
    throw new Error(`[SF_REST_VERIFY] step grid: body ${body?.id} (${body?.type}) changed without its pose being written`);
  }
  layer.exceptions.length = 0;
  for (const row of savedExceptions) layer.exceptions.push(row);
  layer.exceptional.set(savedExceptional);
  layer.maxRadius = savedRadius; layer.maxBodyRadius = savedBodyRadius;
  layer.displacement = savedDisplacement; layer.skinsPending = savedSkins;
}

function refitBounds(layer, stepS, stepMover = false) {
  if (stepMover && stepS === 0 && layer.numericLane && refitMoved(layer)) {
    if (REST_VERIFY) verifyMoved(layer, stepS);
    return;
  }
  refitAll(layer, stepS);
  // The full walk overwrites the built bounds. The next build sets them again.
  layer.baseReady = false;
}

function compareBodies(a, b) {
  return compareStableIds(a.id, b.id);
}

// Numeric ids dominate flight. A sparse span still only needs one occupancy
// word per 32 ids. Non-numeric ids and duplicates retain the stable general sort.
function orderBodies(out, scratch) {
  const n = out.length;
  let lo = Infinity, hi = -Infinity, sorted = true;
  for (let i = 0; i < n; i++) {
    const id = out[i].id;
    if (!Number.isSafeInteger(id)) return out.sort(compareBodies);
    if (id < lo) lo = id;
    if (id < hi) sorted = false;
    else hi = id;
  }
  if (sorted) return out;
  if (n <= 20) {
    for (let i = 1; i < n; i++) {
      const body = out[i];
      let j = i;
      while (j && out[j - 1].id > body.id) { out[j] = out[j - 1]; j--; }
      out[j] = body;
    }
    return out;
  }
  const span = hi - lo + 1;
  if (span > n * 128 || span > 65536) return out.sort(compareBodies);
  const wordCount = (span + 31) >>> 5;
  if (scratch.words.length < wordCount) {
    const capacity = Math.max(wordCount, scratch.words.length * 2, 8);
    scratch.words = new Int32Array(capacity);
    scratch.slots = new Array(capacity * 32).fill(null);
  }
  const { slots, words } = scratch;
  for (let i = 0; i < n; i++) {
    const slot = out[i].id - lo;
    if (slots[slot]) {
      slots.fill(null, 0, span);
      words.fill(0, 0, wordCount);
      return out.sort(compareBodies);
    }
    slots[slot] = out[i];
    words[slot >>> 5] |= 1 << slot;
  }
  for (let w = 0, j = 0; w < wordCount; w++) {
    let bits = words[w];
    if (!bits) continue;
    words[w] = 0;
    do {
      const slot = w * 32 + 31 - Math.clz32(bits & -bits);
      out[j++] = slots[slot];
      slots[slot] = null;
      bits &= bits - 1;
    } while (bits);
  }
  return out;
}

// Order a narrowed query without re-gathering the rejected candidates.
export function orderStepBodies(state, out) {
  if (out.length > 1) orderBodies(out, (currentGrid(state) ?? stepSpatialQuery(state)).byOffset);
  return out;
}

function appendCandidate(body, dressing, request, out, count) {
  const { mask, x, z, radius, stepS } = request;
  const pos = body.pos;
  if (body.alive === false || !pos || ((mask & SOLID) && !isSweepCollider(body))) return count;
  if ((mask & COLLIDABLE) && (!body.alive || !body.collides)) return count;
  if (dressing) {
    if (!(mask & DRESSING)) return count;
  } else if ((mask & ENTITIES) !== ENTITIES) {
    const type = body.type;
    const group = type === 'ship' || type === 'drone' ? CRAFT
      : type === 'asteroid' || type === 'wreck' ? MASS : type === 'pickup' ? PICKUP | OTHER : OTHER;
    if (!(mask & group)) return count;
  }
  const reach = radius + (mask & COLLISION_RADIUS ? outerRadius(body, body.radius || 0)
    : (mask & (SOLID | FOOTPRINT)) ? body.radius || 0 : 0);
  if (request.box) {
    const vel = stepS && body.vel;
    const travelX = vel ? Math.abs(vel.x || 0) * stepS : 0;
    const px = pos.x;
    if (px < request.left - reach - travelX || px > request.right + reach + travelX) return count;
    const travelZ = vel ? Math.abs(vel.z || 0) * stepS : 0;
    const pz = pos.z;
    if (pz < request.top - reach - travelZ || pz > request.bottom + reach + travelZ) return count;
  } else {
    const dx = pos.x - x, dz = pos.z - z;
    const d2 = dx * dx + dz * dz;
    if (mask & OPEN_RADIUS ? !(d2 < reach * reach) : !(d2 <= reach * reach)) return count;
  }
  if ((mask & (EXCLUDE_BOLTS | EXCLUDE_PROJECTILES)) && body.type === 'projectile'
      && ((mask & EXCLUDE_PROJECTILES) || isPlainBoundBullet(body))) return count;
  out[count++] = body;
  return count;
}

function gatherLayer(query, layer, request, out, outCount) {
  const { mask, radius, left, right, top, bottom } = request;
  const cover = query.cover;
  // Resident dressing is a suffix of cover. Entity-only queries can skip
  // whole dressing-only sectors, including their oversized exception rows.
  const limit = layer === cover && !(mask & DRESSING) ? cover.entityCount : layer.rows.length;
  if (!limit) return outCount;
  const { grid, rows, hits, exceptions, exceptional, originX, originZ } = layer;
  if ((mask & COLLISION_RADIUS) && layer.skinsPending) fitPhysicalSkins(layer);
  const pad = radius + layer.displacement +
    (mask & SOLID ? layer.maxRadius : mask & FOOTPRINT ? layer.maxBodyRadius : 0);
  const count = grid.queryRanges(left - originX - pad, top - originZ - pad,
    right - originX + pad, bottom - originZ + pad, hits, true);
  const checkCover = layer !== cover && cover.roster !== query.binnedCover;
  const checkSpawns = layer !== cover && query.mayOverlap;
  // Read the matching runs directly, then visit displaced and oversized
  // rows exactly once at the end. No per-neighbour copying into scratch.
  const sorted = grid.sortedRows;
  for (let i = 0; i <= count; i += 2) {
    const regular = i < count;
    const source = regular ? sorted : exceptions;
    const end = regular ? hits[i + 1] : exceptions.length;
    for (let k = regular ? hits[i] : 0; k < end; k++) {
      const row = source[k];
      if (row >= limit || (regular && exceptional[row])) continue;
      const body = rows[row];
      if (checkCover && cover.members.has(body)) continue;
      if (checkSpawns && (body.type === 'projectile' ? query.shots : query).spawned.has(body)) continue;
      outCount = appendCandidate(body, layer === cover && row >= cover.entityCount, request, out, outCount);
    }
  }
  return outCount;
}

// A point queries a disc. A segment queries its padded box, leaving the exact
// time of contact to the proxy or mine owner. Select the order after gathering
// so a steering query doesn't have to sort its neighbours twice.
function collectStepCandidates(state, pos, radius, out, mask, end, stepS, splitCover = false) {
  if (!pos || !hasFinitePose(pos) || !(radius >= 0) || (end && !hasFinitePose(end))) {
    out.length = 0;
    return;
  }
  const query = stepSpatialQuery(state);
  gatherCandidates(query, pos, radius, out, mask, end, stepS, splitCover ? query.obstacleCover : out, false);
  return query;
}

export function queryStepCandidates(state, pos, radius, out, mask, end = null, stepS = 0) {
  const query = collectStepCandidates(state, pos, radius, out, mask, end, stepS);
  return out.length > 1 ? orderBodies(out, query.byOffset) : out;
}

// Nearby shots share a conservative box only between hit/promotion callbacks.
// Keep its raw grid order. Filter each segment with its own exact radius before
// ordering, including mixed-id ties and the oversized cover exceptions.
export function queryStepVolley(state, start, end, radius, out, group) {
  const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
  const top = Math.min(start.z, end.z), bottom = Math.max(start.z, end.z);
  const { lo, hi, rows } = group;
  if (!(radius >= 0 && radius <= group.radius && left >= lo.x && right <= hi.x && top >= lo.z && bottom <= hi.z)) {
    // Fraction of a physical bin, independent of projectile speed and range.
    const extra = SWARM_BIN / 4;
    lo.x = left - extra; lo.z = top - extra;
    hi.x = right + extra; hi.z = bottom + extra;
    group.radius = collectStepCandidates(state, lo, radius, rows, STEP_MASK.COLLIDERS, hi) ? radius : -1;
  }
  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const body = rows[i], pos = body.pos;
    const reach = radius + (body.radius || 0);
    const x = pos.x;
    if (x < left - reach || x > right + reach) continue;
    const z = pos.z;
    if (z < top - reach || z > bottom + reach) continue;
    out[count++] = body;
  }
  out.length = count;
  return orderStepBodies(state, out);
}

// Keep physical neighbours unordered until the caller has narrowed its
// domain. Cohorts query centres, surface witnesses include body footprints.
export function gatherStepNeighbors(state, pos, radius, out, footprint = false) {
  collectStepCandidates(state, pos, radius, out, ENTITIES | COLLIDABLE | EXCLUDE_BOLTS | (footprint ? FOOTPRINT : 0));
  return out;
}

// Pickup contention follows the collector/pod lane, not spatial id order.
// Skip the shot layer and leave ranking to the owner after its live checks.
export function gatherPickupPartners(state, source, byCollector, out) {
  collectStepCandidates(state, source.pos, source.radius || 0, out, (byCollector ? PICKUP : CRAFT) | FOOTPRINT);
  return out;
}

// Hulls have their own reciprocal steering grid. Keep moving obstacles (including
// new arrivals) ahead of fixed cover on equal gaps, then break ties by stable id.
export function queryStepObstacles(state, pos, radius, out) {
  const query = collectStepCandidates(state, pos, radius, out, (MASS | OTHER) | SOLID | FOOTPRINT, null, 0, true);
  if (!query) return out;
  // The grid already separates fixed and moving obstacles. Preserve that
  // split instead of asking the cover Set twice on every sort comparison.
  const fixed = query.obstacleCover;
  if (out.length > 1) orderBodies(out, query.byOffset);
  if (fixed.length > 1) orderBodies(fixed, query.byOffset);
  let n = out.length;
  for (let i = 0; i < fixed.length; i++) out[n++] = fixed[i];
  return out;
}

function gatherCandidates(query, pos, radius, out, mask, end = null, stepS = 0, coverOut = out, append = true) {
  const split = coverOut !== out;
  const before = append ? out.length : 0;
  const coverBefore = split && append ? coverOut.length : 0;
  let outCount = before;
  let coverCount = coverBefore;
  const request = query.request;
  request.mask = mask;
  request.radius = radius;
  request.stepS = stepS;
  request.box = !!end || !!(mask & FOOTPRINT);
  const { x, z } = pos;
  request.x = x;
  request.z = z;
  request.left = end ? Math.min(x, end.x) : x;
  request.right = end ? Math.max(x, end.x) : x;
  request.top = end ? Math.min(z, end.z) : z;
  request.bottom = end ? Math.max(z, end.z) : z;
  const includeShots = (mask & OTHER) && !(mask & (SOLID | EXCLUDE_PROJECTILES));
  outCount = gatherLayer(query, query, request, out, outCount);
  if (includeShots) outCount = gatherLayer(query, query.shots, request, out, outCount);
  // Pickups, like craft, always live in the movable lane.
  if (mask & (MASS | OTHER | DRESSING)) {
    if (split) coverCount = gatherLayer(query, query.cover, request, coverOut, coverCount);
    else outCount = gatherLayer(query, query.cover, request, out, outCount);
  }
  const checkCover = query.mayOverlap || query.cover.roster !== query.binnedCover;
  if (query.spawned.size) for (const body of query.spawned) {
    if (!checkCover || !query.cover.members.has(body)) outCount = appendCandidate(body, false, request, out, outCount);
  }
  if (includeShots && query.shots.spawned.size) for (const body of query.shots.spawned) {
    if (!checkCover || !query.cover.members.has(body)) outCount = appendCandidate(body, false, request, out, outCount);
  }
  out.length = outCount;
  if (split) coverOut.length = coverCount;
  query.counts.queries++;
  query.counts.candidates += (outCount - before) + (split ? coverCount - coverBefore : 0);
}

// Nearby is a broad phase. Keep a body's authored footprint even when its
// centre lies outside the caller's window (e.g. a blink beside a station).
// Ordinary gun bolts fly outside the physical roster. They must not block
// doorways or tractor beams. Fields and explicit projectile queries see them.
export function queryNearbyEntities(state, pos, radius, out, fallback) {
  if (pos && hasStepSpatialQuery(state)) {
    return queryStepCandidates(state, pos, radius, out, ENTITIES | FOOTPRINT | EXCLUDE_BOLTS);
  }
  out.length = 0;
  if (fallback) return fallback;
  // Tether callers append to scratch and some consume it without reading the
  // return value. Never give them a mutable alias of the entity roster.
  for (const body of state?.entityList || NO_BODIES) out.push(body);
  return out;
}

// Core's radius helper is a centre test, including colliding projectiles but
// excluding dressing. It also serves setup code before the first flight step.
export function queryCollidableCenters(state, pos, radius, out = []) {
  if (hasStepSpatialQuery(state)) {
    return queryStepCandidates(state, pos, radius, out, ENTITIES | COLLIDABLE);
  }
  if (!pos || !hasFinitePose(pos) || !(radius >= 0)) {
    out.length = 0;
    return out;
  }
  const request = { mask: ENTITIES | COLLIDABLE, x: pos.x, z: pos.z, radius };
  let count = 0;
  for (const body of entityIndexLane(state, 'collidables') || state.entityList || NO_BODIES) {
    if (body) count = appendCandidate(body, false, request, out, count);
  }
  out.length = count;
  return out;
}

// Planet bands can span most of a sector. The two typed lanes avoid gathering
// and sorting every collidable rock, prop and projectile inside that radius.
// A cold or mixed-id grid retains the original source order and stable ties.
export function queryCraftAndPayloadCenters(state, pos, radius, out = []) {
  const grid = currentGrid(state);
  const index = state.entityIndex;
  if (!grid?.published || grid.mayOverlap || !index?._numericSpatialIds || !entityIndexFresh(state)
      || index._indexedIds.size !== state.entityList.length
      || !Array.isArray(index.shipLike) || !Array.isArray(index.payloads)) {
    queryCollidableCenters(state, pos, radius, out);
    let count = 0;
    for (const body of out) {
      if (body.type === 'ship' || body.type === 'drone' || body.type === 'payload') out[count++] = body;
    }
    out.length = count;
    return out;
  }
  if (!pos || !hasFinitePose(pos) || !(radius >= 0)) {
    out.length = 0;
    return out;
  }
  const request = { mask: ENTITIES | COLLIDABLE, x: pos.x, z: pos.z, radius };
  let count = 0;
  for (const body of index.shipLike) count = appendCandidate(body, false, request, out, count);
  for (const body of index.payloads) count = appendCandidate(body, false, request, out, count);
  out.length = count;
  grid.counts.queries++;
  grid.counts.candidates += count;
  return count > 1 ? orderBodies(out, grid.byOffset) : out;
}

// Callers with a narrower contact set can order only the surviving rows.
export function gatherStepRadius(state, pos, radius, out, open = false) {
  collectStepCandidates(state, pos, radius, out, open ? ENTITIES | OPEN_RADIUS : ENTITIES);
  return out;
}

// Attack sensors need craft and authored targets on arbitrary body types.
// Skip the whole shot grid, including arrivals since publication. The mask
// also rejects shots in an irregular fixed-cover or fallback roster.
export function gatherStepNonProjectiles(state, pos, radius, out) {
  collectStepCandidates(state, pos, radius, out, ENTITIES | EXCLUDE_PROJECTILES);
  return out;
}

export function queryStepRadius(state, pos, radius, out) {
  return queryStepCandidates(state, pos, radius, out, ENTITIES);
}

export function queryStepCraft(state, pos, radius, out) {
  return queryStepCandidates(state, pos, radius, out, CRAFT);
}

export function queryStepColliders(state, pos, radius, out) {
  return queryStepCandidates(state, pos, radius, out, STEP_MASK.COLLIDERS);
}

export function queryStepStrikeCandidates(state, pos, radius, out) {
  return queryStepCandidates(state, pos, radius + stepSpatialCellSize(state), out, ENTITIES | FOOTPRINT);
}

function compareStableIds(left, right) {
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  const a = String(left);
  const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

function hasNonNumericId(body) {
  return !Number.isFinite(body.id);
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

function candidateMatches(entity, entityType, team) {
  return entity?.pos && (entityType == null || entity.type === entityType)
    && (team == null || entity.team === team);
}

function eligibleCandidate(entity, eligible, eligibleForRequest, request, state) {
  return (!eligible || eligible(entity))
    && (!eligibleForRequest || eligibleForRequest(entity, request, state));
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
    if (!candidateMatches(entity, entityType, team)
      || !eligibleCandidate(entity, eligible, eligibleForRequest, request, state)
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
 * Resolve a batch against the current step grid. Requests are pooled. Their candidate array
 * and dedupe set are shared scratch, released before execute() returns. Only scalar request
 * and result IDs survive the batch.
 * `eligible` is a shared candidate gate; optional `eligibleForRequest(candidate, request, state)`
 * handles observer-specific filtering before accepting a winner. Both must be pure predicates.
 * Out-of-range and already outranked candidates may skip them. Do not retain the pooled request.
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
  const candidates = [], seenIds = new Set();
  const mask = entityType === 'ship' || entityType === 'drone' ? CRAFT : ENTITIES;
  // An external, non-stepping owner can publish a birth before updating its fallback lane.
  const fallbackSpawns = new Set();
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
    shadowChecks: 0,
    shadowMismatches: 0,
    lastBatchRequests: 0,
    lastBatchCandidates: 0,
    highWaterRequests: 0,
  };

  function setState(nextState) {
    if (state !== nextState) {
      state = nextState;
      fallbackSpawns.clear();
    }
    return service;
  }

  function begin() {
    // A predicate may have thrown before execute released the scratch.
    if (candidates.length) candidates.length = 0;
    if (seenIds.size) seenIds.clear();
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index];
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
        out: candidates,
        seenIds,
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
    entry.resultId = null;
    entry.bestDistanceSq = entry.radiusSq;
    requests.push(entry);
    if (requests.length > diagnostics.highWaterRequests) diagnostics.highWaterRequests = requests.length;
    return entry;
  }

  function recordSpawn(payload) {
    const entity = payload && typeof payload === 'object' && payload.entity || null;
    const id = payload && typeof payload === 'object'
      ? (payload.id != null ? payload.id : entity && entity.id)
      : payload;
    if (id == null) return;
    const live = liveEntityForId(state, id);
    if (entity && live !== entity) return;
    const grid = currentGrid(state);
    if (grid?.published && live) addSupplement(grid, live);
    else fallbackSpawns.add(id);
  }

  function recordDestroy(payload) {
    const id = payload && typeof payload === 'object'
      ? (payload.id != null ? payload.id : payload.entityId)
      : payload;
    if (id != null && !liveEntityForId(state, id)) fallbackSpawns.delete(id);
  }

  function fallbackSource() {
    const index = state && state.entityIndex;
    if (fallbackIndex && entityIndexMarked(index)
      && Array.isArray(index[fallbackIndex])) return index[fallbackIndex];
    return state && Array.isArray(state.entityList) ? state.entityList : [];
  }

  function consider(entry, id, entity, distanceSq) {
    if (id === entry.sourceEntityId) return;
    diagnostics.queryCandidates++;
    if (entity && !entity.collides) diagnostics.exceptionalCandidates++;
    if (!candidateMatches(entity, entityType, team)) return;
    if (distanceSq === undefined) {
      const dx = entity.pos.x - entry.x, dz = entity.pos.z - entry.z;
      distanceSq = dx * dx + dz * dz;
    }
    if (distanceSq < entry.bestDistanceSq || (
      entry.resultId != null && distanceSq === entry.bestDistanceSq
        && compareStableIds(id, entry.resultId) < 0
    )) {
      // Only a potential winner needs the observer's full hostility decision.
      if (!eligibleCandidate(entity, eligible, eligibleForRequest, entry, state)) return;
      entry.bestDistanceSq = distanceSq;
      entry.resultId = id;
    }
  }

  // The unindexed source and its late arrivals are common to the whole batch.
  function considerFallback(id) {
    if (id == null || seenIds.has(id)) return;
    seenIds.add(id);
    const entity = liveEntityForId(state, id);
    for (const entry of requests) consider(entry, id, entity);
  }

  // Several haulers often ask about the same small fleet. One walk over the
  // numeric moving lane resolves each craft once, then tests each pilot's
  // own radius. Preserve the spatial route for sparse, mixed or changing rosters.
  function scanFleet(grid) {
    // These cutovers only select the cheaper traversal. Neither path limits results.
    if (mask !== CRAFT || requests.length < 3 || !grid.numericLane || grid.spawned.size
      || grid.cover.roster !== grid.binnedCover || grid.rows.length > requests.length * 32
      || !(state.entityIndex?.shipLike?.length <= 64)) return false;
    for (let i = 0; i < grid.rows.length; i++) {
      const body = grid.rows[i];
      if ((body.type !== 'ship' && body.type !== 'drone') || body.alive === false || !body.pos) continue;
      const id = body.id;
      // A raw teleport before synchronization may still be in a distant
      // bucket. Use the original cell search until that pose is refitted.
      if (!Number.isFinite(id) || seenIds.has(id) || liveEntityForId(state, id) !== body
        || (!grid.exceptional[i] && (Math.abs(body.pos.x - grid.originX - grid.x[i]) > grid.displacement
          || Math.abs(body.pos.z - grid.originZ - grid.z[i]) > grid.displacement))) {
        candidates.length = 0;
        seenIds.clear();
        return false;
      }
      seenIds.add(id);
      candidates.push(body);
    }
    seenIds.clear();
    for (const entry of requests) {
      if (!entry.r) continue;
      grid.counts.queries++;
      for (const entity of candidates) {
        const dx = entity.pos.x - entry.x, dz = entity.pos.z - entry.z;
        const distanceSq = dx * dx + dz * dz;
        if (!(distanceSq <= entry.radiusSq)) continue;
        grid.counts.candidates++;
        consider(entry, entity.id, entity, distanceSq);
      }
    }
    return true;
  }

  function scanCells(grid) {
    for (const entry of requests) {
      if (!entry.r) continue;
      seenIds.clear();
      gatherCandidates(grid, entry, entry.r, candidates, mask, null, 0, candidates, false);
      // Numeric ties have a total order. With mixed keys, 7 and '7' compare
      // equal, so replay the oracle's list order across cells and layers.
      if (candidates.length > 1 && candidates.some(hasNonNumericId)) candidates.sort(grid.byListPosition);
      for (const candidate of candidates) {
        const id = candidate.id;
        if (id == null || id === entry.sourceEntityId || seenIds.has(id)) continue;
        seenIds.add(id);
        consider(entry, id, liveEntityForId(state, id));
      }
    }
  }

  function execute() {
    const requestCount = requests.length;
    diagnostics.lastBatchRequests = requestCount;
    diagnostics.lastBatchCandidates = 0;
    if (requestCount === 0) {
      fallbackSpawns.clear();
      return requests;
    }

    diagnostics.queryBatches++;
    diagnostics.queryRequests += requestCount;
    const candidatesBefore = diagnostics.queryCandidates;
    const grid = currentGrid(state);
    if (grid?.published) {
      diagnostics.spatialBatches++;
      refreshCover(grid, state, true);
      if (!scanFleet(grid)) scanCells(grid);
    } else {
      diagnostics.fallbackBatches++;
      for (const candidate of fallbackSource()) considerFallback(candidate?.id);
      for (const id of fallbackSpawns) considerFallback(id);
      diagnostics.spawnSupplements += fallbackSpawns.size;
    }
    fallbackSpawns.clear();
    candidates.length = 0;
    seenIds.clear();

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
    }

    diagnostics.lastBatchCandidates = diagnostics.queryCandidates - candidatesBefore;
    if (mismatch && rejectShadowMismatch) throw new Error(mismatch);
    return requests;
  }

  function reset() {
    begin();
    fallbackSpawns.clear();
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
