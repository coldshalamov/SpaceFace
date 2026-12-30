import { currentSolidDressingRows } from '../core/physicalObstacleQuery.js';
import { ceresWorkfleetSlideRole } from '../data/ceresWorkfleetArticulation.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { physicsBodyNativeReady } from '../core/physicsAuthority.js';
// Segment-vs-body line-of-sight primitives shared by the PQ-146 observers. Leaf module: reads
// entity geometry and collision proxy manifests only; no journal, physics or state writes.
import { resolveCollisionProxyManifest, borrowProxyWorldPrimitives, proxyScaleFor, expandProxyPrimitives } from '../data/collisionProxyManifests.js';
import { modelTruthProxyRowForEntity } from '../data/modelTruth.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { collidesFlipEpoch, entityIndexVersion } from '../world/livingWorldViews.js';
import { sweepCompactHullInto } from '../core/collisionProxySweep.js';
import { heightSweep, measuredPoiCover } from '../core/physics/projectileSweep.js';
import { isFloorLawBody } from '../data/arenaFloorLaw.js';
import { finiteXZ } from '../core/math.js';
import { occupantGenerationOf } from '../core/entity.js';
// Scalar, allocation-free geometry (ENGINE spikes): these run thousands of times per tick under
// the law/witness and AI line-of-sight queries; the old object/closure/array forms were the
// single largest allocator in the Adventure step (~1.1 MB per tick). Verdicts are unchanged.
function pointSegmentDistanceXZ(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, square = dx * dx + dz * dz;
  const t = square ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / square)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}
function pointSegmentDistance(p, a, b) {
  return pointSegmentDistanceXZ(p.x, p.z, a.x, a.z, b.x, b.z);
}
function crossesBox(a, b, p) {
  const c = Math.cos(-p.rot), s = Math.sin(-p.rot);
  const ax = a.x - p.x, az = a.z - p.z, bx = b.x - p.x, bz = b.z - p.z;
  const fromX = ax * c - az * s, fromZ = ax * s + az * c;
  const toX = bx * c - bz * s, toZ = bx * s + bz * c;
  let low = 0, high = 1;
  for (let axis = 0; axis < 2; axis++) {
    const from = axis === 0 ? fromX : fromZ;
    const half = axis === 0 ? p.hx : p.hz;
    const d = (axis === 0 ? toX : toZ) - from;
    if (Math.abs(d) < 1e-9) { if (Math.abs(from) > half) return false; continue; }
    const t1 = (-half - from) / d, t2 = (half - from) / d;
    low = Math.max(low, Math.min(t1, t2)); high = Math.min(high, Math.max(t1, t2)); if (low > high) return false;
  }
  return high > 0 && low < 1;
}
function cross3(px, pz, qx, qz, rx, rz) { return (qx - px) * (rz - pz) - (rx - px) * (qz - pz); }
function segmentIntersectsXZ(ax, az, bx, bz, cx, cz, dx, dz) {
  if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx)
    || Math.max(az, bz) < Math.min(cz, dz) || Math.max(cz, dz) < Math.min(az, bz)) return false;
  return cross3(ax, az, bx, bz, cx, cz) * cross3(ax, az, bx, bz, dx, dz) <= 0
    && cross3(cx, cz, dx, dz, ax, az) * cross3(cx, cz, dx, dz, bx, bz) <= 0;
}
export function primitiveBlocksSegment(a, b, p) {
  if (p.kind === 'circle' && p.r > 0 && pointSegmentDistanceXZ(p.x, p.z, a.x, a.z, b.x, b.z) < p.r) return true;
  if (p.kind === 'obb' && crossesBox(a, b, p)) return true;
  if (p.kind === 'capsule') {
    const sx = p.ax, sz = p.az, ex = p.bx, ez = p.bz;
    if (segmentIntersectsXZ(a.x, a.z, b.x, b.z, sx, sz, ex, ez)
      || Math.min(
        pointSegmentDistanceXZ(sx, sz, a.x, a.z, b.x, b.z),
        pointSegmentDistanceXZ(ex, ez, a.x, a.z, b.x, b.z),
        pointSegmentDistanceXZ(a.x, a.z, sx, sz, ex, ez),
        pointSegmentDistanceXZ(b.x, b.z, sx, sz, ex, ez),
      ) < p.r) return true;
  }
  return false;
}

/** True when the segment crosses the entity's measured skin, or its gameplay ball when it has none. */
export function segmentHitsProxy(entity, a, b) {
  if (!entity || !physicsBodyNativeReady(entity) || !finiteXZ(entity.pos) || !finiteXZ(a) || !finiteXZ(b)) return false;
  const manifest = resolveCollisionProxyManifest(entity);
  if (!manifest) {
    const radius = entity.physicsBody?.radius ?? entity.radius ?? entity.r ?? 0;
    return radius > 0 && pointSegmentDistance(entity.pos, a, b) < radius;
  }
  if (manifest.compactHull) {
    const compact = sweepCompactHullInto(null, entity, manifest, a, b);
    if (compact !== null) return compact;
  }
  for (const primitive of borrowProxyWorldPrimitives(entity, manifest)) {
    if (primitiveBlocksSegment(a, b, primitive)) return true;
  }
  return false;
}

// Furthest primitive surface distance from an entity's own origin — rotation-invariant (a
// rotated offset keeps its magnitude), so it caches per (manifest, scale) and lets
// witnessLineOfSight skip proxy expansion for every entity whose reach cannot touch the
// segment. The skip is verdict-identical: every primitive surface sits within reach of
// entity.pos, so distance(pos, segment) > reach proves no primitive can intersect.
const _occluderReachMemo = new WeakMap();
function occluderReach(entity, manifest) {
  if (!manifest) {
    return Math.max(0, entity.physicsBody?.radius ?? entity.radius ?? entity.r ?? 0);
  }
  const scale = proxyScaleFor(entity, manifest);
  const data = entity.data;
  const slide = data?.ceresWorkfleetSlide;
  const bearing = data?.corridorBearingDeg;
  const hit = _occluderReachMemo.get(entity);
  if (hit && hit.manifest === manifest && hit.scale === scale
      && hit.slide === slide && hit.bearing === bearing) return hit.reach;
  const local = expandProxyPrimitives(manifest, { entity });
  // Compact native skins can extend beyond their legacy primitive fallback.
  // Keep the upstream broadphase conservative for the exact query owner.
  let reach = 0;
  for (const vertex of manifest.compactHull || []) {
    if (finiteXZ(vertex)) reach = Math.max(reach, Math.hypot(vertex.x, vertex.z));
  }
  for (const p of local) {
    let extent = 0;
    if (p.kind === 'capsule') {
      extent = Math.max(
        Math.hypot(Number(p.ax) || 0, Number(p.az) || 0),
        Math.hypot(Number(p.bx) || 0, Number(p.bz) || 0),
      ) + Math.max(0, Number(p.r) || 0);
    } else {
      const body = p.kind === 'obb'
        ? Math.hypot(Number(p.hx) || 0, Number(p.hz) || 0)
        : Math.max(0, Number(p.r) || 0);
      extent = Math.hypot(Number(p.x) || 0, Number(p.z) || 0) + body;
    }
    if (extent > reach) reach = extent;
  }
  reach *= scale;
  _occluderReachMemo.set(entity, { manifest, scale, reach, slide, bearing });
  return reach;
}

// One fused memo per body on the full input space of resolve + scale + reach — a call hit
// pays field reads + compares and skips the resolver's helper walks entirely. `data` object
// identity alone can't serve as the key: canonical identity mutates in place (a hull swap
// rewrites data.defId on the same object), so the resolved row rides the key with it. The
// raw corridorBearingDeg stamp rides too — chain expansion and approach-framed manifests
// reshape the primitive set inside the reach bound.
const _occluderBodyMemo = new WeakMap();
function occluderBodyView(entity) {
  const data = entity.data;
  const body = entity.physicsBody && typeof entity.physicsBody === 'object' ? entity.physicsBody : null;
  const hit = _occluderBodyMemo.get(entity);
  if (hit && hit.data === data && hit.type === entity.type && hit.collides === entity.collides
    && hit.row === modelTruthProxyRowForEntity(entity)
    && hit.dynamic === isDynamicPhysicsBodyEntity(entity)
    && hit.body === body
    && hit.bodyRevision === (body ? Math.max(0, Math.trunc(Number(body.revision) || 0)) : -1)
    && hit.bodyShape === (body && body.shape) && hit.bodySkin === (body && body.useMeasuredSkin)
    && hit.authored === (body && body.collisionProxyManifest)
    && hit.proxyId === (data && data.collisionProxy)
    && hit.dockRadius === (data && data.dockRadius) && hit.radius === entity.radius
    && hit.bearing === (data && data.corridorBearingDeg)
    && hit.slide === data?.ceresWorkfleetSlide) {
    return hit.view;
  }
  const manifest = resolveCollisionProxyManifest(entity);
  const view = { manifest, reach: occluderReach(entity, manifest) };
  _occluderBodyMemo.set(entity, {
    data, type: entity.type, collides: entity.collides,
    row: modelTruthProxyRowForEntity(entity), dynamic: isDynamicPhysicsBodyEntity(entity),
    body, bodyRevision: body ? Math.max(0, Math.trunc(Number(body.revision) || 0)) : -1,
    bodyShape: body && body.shape, bodySkin: body && body.useMeasuredSkin,
    authored: body && body.collisionProxyManifest,
    proxyId: data && data.collisionProxy,
    dockRadius: data && data.dockRadius, radius: entity.radius,
    bearing: data && data.corridorBearingDeg,
    slide: data?.ceresWorkfleetSlide,
    view,
  });
  return view;
}

// The accept predicate requires entity.collides, so the candidate domain is a subset of the
// collidables index lane — iterate it directly when the index provably covers every map
// entity (the proven-coverage gate the other lanes use), else fall back to the full walk.
// Stale T→F members (the syncEntityCollisionIndexMembership caveat) are excluded by the
// per-call collides check below; observer/ignored are per-call inputs and stay per-call.
function occluderScanDomain(state) {
  const index = state && state.entityIndex;
  const entities = state && state.entities;
  if (entityIndexMarked(index) && index.ready === true
    && Array.isArray(index.collidables) && index._indexedIds instanceof Set
    && entities && entities.size === index._indexedIds.size) {
    return index.collidables;
  }
  return (entities && typeof entities.values === 'function' ? entities.values() : []);
}

// Prepared occluder rows shared by every witness call under one membership — mirrors the
// adjudicated LAW_WITNESS_PLAN_MEMO. Rows are pos-free (reach is pose-invariant; eval reads
// live pos), so the key is membership only: index version (spawns/removals), map size and
// _indexedIds.size (uncovered-domain and coverage-mode changes), and the collides flip epoch
// (a mid-tick F→T flip joins the lane without a version bump — post-flip queries must see
// the new member or the verdict diverges). The type/sensorBlocking filter is stamp-stable
// (zero post-spawn writers — verified in the W44 audit) and hoists to build time.
const WITNESS_OCCLUDER_PLAN_MEMO = new WeakMap();
// The solid dressing rows a witness ray tests, with their reach. The admission read behind
// currentSolidDressingRows (a physics-spec resolve per solid row) is the dominant cost of a ray.
// A stunt-witness pass casts up to a dozen rays inside one tick over a dressing table nothing
// writes to meanwhile, so while a pass holds the scope open (beginWitnessPass .. endWitnessPass)
// the cohort is resolved once; every other caller reads it fresh on each ray.
let witnessPassOpen = false;
export function beginWitnessPass() { witnessPassOpen = true; }
export function endWitnessPass() { witnessPassOpen = false; }
const WITNESS_DRESSING_COHORT = new WeakMap();
const EMPTY_COHORT = Object.freeze({ rows: Object.freeze([]), reach: Object.freeze([]) });
function witnessDressingCohort(state) {
  const table = state && state.world && state.world.dressing;
  if (!table) return EMPTY_COHORT;
  const tick = Number.isInteger(state.tick) ? state.tick : -1;
  const hit = witnessPassOpen ? WITNESS_DRESSING_COHORT.get(table) : null;
  if (hit && tick >= 0 && hit.tick === tick && hit.version === table.version && hit.length === table.rows.length) return hit;
  const rows = [];
  const reach = [];
  for (const row of currentSolidDressingRows(state)) {
    if (!row) continue;
    rows.push(row);
    reach.push(occluderBodyView(row).reach);
  }
  const cohort = { tick, version: table.version, length: table.rows.length, rows, reach };
  if (witnessPassOpen) WITNESS_DRESSING_COHORT.set(table, cohort);
  return cohort;
}

// Plan rows partition at build: physics-fixed occluders (stations, gates, landmarks and any
// body past the isFixedPhysicsEntity radius threshold — the contract behind
// isDynamicPhysicsBodyEntity) cannot move inside a membership-stable memo, so they bucket by
// pos±reach once and only grid cells near the segment are walked. Reach beyond the cell size
// stays always-evaluated like a mobile row — a fat station would otherwise own most of the
// grid. Mobile rows never grid: a center that moved into the segment ball while its bucket
// stayed outside is a miss direction nothing downstream re-verifies.
const WITNESS_SPATIAL_CELL = 256;
let witnessSpatialQueryStamp = 0;

function witnessPlanInsert(plan, rec) {
  const entity = rec.occ;
  const px = entity && entity.pos ? Number(entity.pos.x) : NaN;
  const pz = entity && entity.pos ? Number(entity.pos.z) : NaN;
  if (!isDynamicPhysicsBodyEntity(entity) && !ceresWorkfleetSlideRole(entity) && Number.isFinite(px) && Number.isFinite(pz)
      && rec.reach <= WITNESS_SPATIAL_CELL) {
    const x0 = Math.floor((px - rec.reach) / WITNESS_SPATIAL_CELL);
    const x1 = Math.floor((px + rec.reach) / WITNESS_SPATIAL_CELL);
    const z0 = Math.floor((pz - rec.reach) / WITNESS_SPATIAL_CELL);
    const z1 = Math.floor((pz + rec.reach) / WITNESS_SPATIAL_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      let row = plan.grid.get(cx);
      if (!row) { row = new Map(); plan.grid.set(cx, row); }
      for (let cz = z0; cz <= z1; cz++) {
        let bucket = row.get(cz);
        if (!bucket) { bucket = []; row.set(cz, bucket); }
        bucket.push(rec);
      }
    }
    return;
  }
  plan.dynamic.push(rec);
}

function witnessOccluderPlan(state) {
  const index = state && state.entityIndex;
  const entities = state && state.entities;
  const covered = !!(entityIndexMarked(index) && index.ready === true
    && Array.isArray(index.collidables) && index._indexedIds instanceof Set
    && entities && entities.size === index._indexedIds.size);
  const idxV = entityIndexVersion(state);
  const key = `${idxV == null ? 'nv' : idxV}`
    + `|${entities && Number.isFinite(entities.size) ? entities.size : -1}`
    + `|${collidesFlipEpoch()}`
    + `|${index && index._indexedIds instanceof Set ? index._indexedIds.size : -1}`
    + `|${covered ? 1 : 0}`;
  const hit = WITNESS_OCCLUDER_PLAN_MEMO.get(state);
  if (hit && hit.key === key) return hit.plan;
  // A membership move (a spawn or a death every few ticks in a fight) does not rebuild the plan:
  // the entities it already holds keep their prepared rows (a dead or de-collided row fails the
  // per-call accept chain, so it can only be a miss), and only entities it has not seen yet are
  // prepared and inserted. Past twice the live count in dead weight, or when the domain mode
  // changes, it starts over.
  const liveCount = entities && Number.isFinite(entities.size) ? entities.size : 0;
  let plan = hit && hit.covered === covered && hit.plan.seen.size <= liveCount * 2 + 64 ? hit.plan : null;
  if (!plan) plan = { dynamic: [], grid: new Map(), seen: new Map() };
  for (const entity of occluderScanDomain(state)) {
    if (!entity || plan.seen.get(entity) === entity.type) continue;
    plan.seen.set(entity, entity.type);
    if (!['ship','station','asteroid','planet','wreck','debris'].includes(entity.type)
      && entity.data?.sensorBlocking !== true) continue;
    witnessPlanInsert(plan, { occ: entity, reach: occluderBodyView(entity).reach });
  }
  WITNESS_OCCLUDER_PLAN_MEMO.set(state, { key, plan, covered });
  return plan;
}

// The shot can start off-axis and end ahead of the target. Check each socket
// against loose rocks and suspended decks. Floor bodies own their sweep.
const coverHit = {};
function volleyHitsBody(body, bound, volley) {
  if (!physicsBodyNativeReady(body)) return false;
  for (const shot of volley) {
    const reach = Math.max(bound, body.radius || 0) + shot.radius;
    if (pointSegmentDistance(body.pos, shot.from, shot.to) > reach) continue;
    if (heightSweep(coverHit, body, resolveCollisionProxyManifest(body), shot.from, shot.to,
      shot.radius, reach, false)) return true;
  }
  return false;
}

function witnessRowBlocks(rec, observer, ignored, observerPos, destination, mx, mz, halfLen, volley = null) {
  const entity = rec.occ;
  if(!entity?.alive||!entity.collides||entity.id===observer.id||ignored.includes(entity.id)||!finiteXZ(entity.pos))return false;
  if (ceresWorkfleetSlideRole(entity)) rec.reach = occluderBodyView(entity).reach;
  const dxm = entity.pos.x - mx, dzm = entity.pos.z - mz;
  const bound = halfLen + rec.reach;
  if (dxm * dxm + dzm * dzm > bound * bound) return false;
  if (volley && measuredPoiCover(entity)) return volleyHitsBody(entity, rec.reach, volley);
  if (volley && entity.type === 'asteroid' && !isFloorLawBody(entity) && !entity.data?.sensorBlocking
    && !entity.data?.opticStructureId && isDynamicPhysicsBodyEntity(entity)) return volleyHitsBody(entity, rec.reach, volley);
  if (pointSegmentDistance(entity.pos, observerPos, destination) > rec.reach) return false;
  return segmentHitsProxy(entity, observerPos, destination);
}

/** Uses the same station primitives as physics, preserving real gaps through compound geometry. */
export function witnessLineOfSight(state, observer, destination, ignored = []) {
  return clearSegment(state, observer, destination, ignored, null);
}

export function pitchedVolleyLineOfSight(state, observer, destination, ignored, volley) {
  return clearSegment(state, observer, destination, ignored, volley);
}

function clearSegment(state, observer, destination, ignored, volley) {
  if (!finiteXZ(observer?.pos)||!finiteXZ(destination))return false;
  const ax = observer.pos.x, az = observer.pos.z, bx = destination.x, bz = destination.z;
  const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
  const halfLen = Math.hypot(bx - ax, bz - az) * 0.5;
  // A banked socket and the predicted intercept can be outside the centre ray.
  let dynamicHalf = halfLen;
  if (volley) for (const { from, to, radius } of volley) {
    dynamicHalf = Math.max(dynamicHalf, Math.hypot(from.x - mx, from.z - mz) + radius,
      Math.hypot(to.x - mx, to.z - mz) + radius);
  }
  // Dressing is a separate native static layer, not an entity-index lane.
  // Re-read its current cohort once per sim tick (and on any dressing journal move) so removal, restore and sector changes
  // cannot leave an old blocker in the memoized combat-entity plan.
  const dressing = witnessDressingCohort(state);
  for (let di = 0; di < dressing.rows.length; di++) {
    const row = dressing.rows[di];
    if (row.id === observer.id || ignored.includes(row.id) || !finiteXZ(row.pos)) continue;
    const reach = dressing.reach[di];
    if (!(reach > 0)) continue;
    // Check the actual bolt chord against both ends of a measured obstacle.
    // A low target beyond the deck can still be screened by its front lip.
    const pitched = volley && (row.data?.passageKeel > 0 || row.data?.vaultBulkhead || row.data?.passageStoneScale);
    const dx = row.pos.x - mx, dz = row.pos.z - mz, bound = (pitched ? dynamicHalf : halfLen) + reach;
    if (dx * dx + dz * dz > bound * bound) continue;
    if (pitched) {
      if (volleyHitsBody(row, reach, volley)) return false;
      continue;
    }
    if (pointSegmentDistance(row.pos, observer.pos, destination) > reach) continue;
    if (segmentHitsProxy(row, observer.pos, destination)) return false;
  }
  const plan = witnessOccluderPlan(state);
  for (const rec of plan.dynamic) {
    if (witnessRowBlocks(rec, observer, ignored, observer.pos, destination, mx, mz, dynamicHalf, volley)) return false;
  }
  // Cells overlapped by the segment ball dilated by the cell size: a grid row's bucket span
  // covers pos±reach with reach <= cell, so any possible blocker has its own center inside
  // this square — the cell containing it is visited. Superset of the bound test, identical
  // verdict once each returned row re-runs the full chain.
  // A pitched muzzle socket or its intercept can fall in a neighbouring
  // cell. Fixed wrecks need the same chord as mobile cover.
  const span = dynamicHalf + WITNESS_SPATIAL_CELL;
  const gx0 = Math.floor((mx - span) / WITNESS_SPATIAL_CELL);
  const gx1 = Math.floor((mx + span) / WITNESS_SPATIAL_CELL);
  const gz0 = Math.floor((mz - span) / WITNESS_SPATIAL_CELL);
  const gz1 = Math.floor((mz + span) / WITNESS_SPATIAL_CELL);
  const stamp = ++witnessSpatialQueryStamp;
  for (let cx = gx0; cx <= gx1; cx++) {
    const gridRow = plan.grid.get(cx);
    if (!gridRow) continue;
    for (let cz = gz0; cz <= gz1; cz++) {
      const bucket = gridRow.get(cz);
      if (!bucket) continue;
      for (const rec of bucket) {
        if (rec._wq === stamp) continue;
        rec._wq = stamp;
        if (witnessRowBlocks(rec, observer, ignored, observer.pos, destination, mx, mz, dynamicHalf, volley)) return false;
      }
    }
  }
  // BENDS-SCREEN: a body the pilot holds as cover — a telekinesis cold grip or an orbiting
  // plate — occludes regardless of entity type (a caught payload slab screens exactly like
  // the rock the plan above already admits; loose payloads stay non-occluders). The held set
  // is read live on every call because catches and releases change it without any membership
  // change the memoized plan keys on: release or destruction removes the cover the same
  // tick, never an invisible wall on the next one.
  const held = state && state.player && state.player.telekinesis;
  if (held) {
    for (let li = 0; li < 2; li++) {
      const list = li === 0 ? held.coldHeld : held.orbit;
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        const id = entry && typeof entry === 'object' ? entry.id : entry;
        if (id == null || id === observer.id || ignored.includes(id)) continue;
        const body = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
        if (!body || !body.alive || !body.collides || !finiteXZ(body.pos)) continue;
        // Orbit entries carry the generation they captured at; a recycled id under a new
        // generation is a different body and inherits no cover from the stale entry.
        if (entry && typeof entry === 'object' && entry.generation != null
          && occupantGenerationOf(body) !== entry.generation) continue;
        // Reach pre-check before proxy expansion, exactly as the plan rows gate it: a held
        // body this far off the segment cannot be hit and costs one distance test, not a
        // manifest resolve, on the thousands-of-calls-per-tick witness path.
        // Manifest-less bodies (a payload slab with no physics body) report reach 0 while
        // segmentHitsProxy still tests their radius sphere — the pre-check must never
        // discount more than the proxy test itself can hit.
        const reach = Math.max(occluderBodyView(body).reach, Number(body.radius) || 0);
        if (volley) {
          let heldHit = false;
          for (const shot of volley) {
            if (pointSegmentDistance(body.pos, shot.from, shot.to) > reach) continue;
            if (segmentHitsProxy(body, shot.from, shot.to)) { heldHit = true; break; }
          }
          if (heldHit) return false;
        } else if (pointSegmentDistance(body.pos, observer.pos, destination) <= reach
          && segmentHitsProxy(body, observer.pos, destination)) return false;
      }
    }
  }
  return true;
}
