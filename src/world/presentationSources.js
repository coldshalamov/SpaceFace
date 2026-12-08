// Presentation sources that are not combat-list entities.
// Field rocks, dressing rows, and far-actor rows keep reserved ids and may draw, but they are not
// GameState.entityList members until promote (mine / ram / tether / decode-runway traffic).

import { clearEntityRuntime } from '../core/entity.js';
import { ASTEROID_FIELD_CELL, getAsteroidFieldRock, queryAsteroidField, queryAsteroidFieldSteps } from './asteroidField.js';
import { getDressingRow } from './dressingTable.js';
import { getFarActor, promoteFarActor, queryFarActors, queryFarActorsSteps } from './farActorTable.js';
import {
  authoredPrefetchRadius,
  farLedgerScanRadius,
  glassCornerWu,
  residencyPrefetchRadius,
  tableLookAtOrigin,
  tablePrefetchZoomFromState,
  tableTravelSpeed,
  timeToEnterRadiusSeconds,
  TABLE_COLLECT_HORIZON_SECONDS,
  TABLE_DECODE_RUNWAY_SECONDS,
  TABLE_PROMOTE_HORIZON_SECONDS,
} from '../render/tabletopPolicy.js';
import { projectileSkipsVisualFactoryMesh } from '../render/weapons/recipes.js';
import { itineraryPositionInto } from './worldCatchup.js';
import { ENEMY_BY_ID } from '../data/enemies.js';

const _farPromoteScratch = [];
const _farPromoteIds = [];
const _meshRockScratch = [];
const _meshFarScratch = [];
// Two memoized ledger walks, one per side: far actors ride the authored decode
// runway (multi-thousand-WU disc) while field rocks build procedurally inside
// the collect horizon. Sharing the far disc for both paid tens of thousands of
// asteroid cell visits for rows a 4.5 s horizon already covers — the rock key
// tracks its own (much smaller) disc and adds a sim-time bucket so a parked
// player still revalidates dormant drift rows' stored↔ballistic gap growth.
const _meshRockKey = {
  state: null,
  field: null,
  originX: NaN,
  originZ: NaN,
  radius: NaN,
  collectRadius: NaN,
  fieldVersion: -1,
  bucket: -1,
};
const _meshFarKey = {
  state: null,
  far: null,
  originX: NaN,
  originZ: NaN,
  radius: NaN,
  collectRadius: NaN,
  farVersion: -1,
};

export function isPresentationLedgerRow(entity) {
  return !!(entity && (
    entity.farResident === true
    || entity.fieldResident === true
    || entity.dressingResident === true
  ));
}

// Shelf-time pos for dormant ledger rows freezes at shelf; the sim's own freshness sweep
// catches them up the same way — itinerary when the row carries an intent, ballistic
// otherwise. Returns a shared scratch — callers must consume it before the next call.
const _ledgerPredPos = { x: 0, z: 0 };
export function ledgerAwarePos(entity, state) {
  if (!isPresentationLedgerRow(entity) || !Number.isFinite(entity.lastExactT)) return entity.pos;
  const simTime = Number.isFinite(state && state.simTime)
    ? state.simTime
    : ((state && state.tick) | 0) / 60;
  const drift = Math.max(0, simTime - entity.lastExactT);
  if (!(drift > 0)) return entity.pos;
  if (entity.intent) {
    const along = itineraryPositionInto(entity.intent, simTime, _ledgerPredPos);
    if (along) return along;
  }
  _ledgerPredPos.x = (Number(entity.pos.x) || 0) + (Number(entity.vel && entity.vel.x) || 0) * drift;
  _ledgerPredPos.z = (Number(entity.pos.z) || 0) + (Number(entity.vel && entity.vel.z) || 0) * drift;
  return _ledgerPredPos;
}

export function resolveWorldPresentationEntity(state, id) {
  if (id == null || !state) return null;
  const live = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id)
    : null;
  if (live && live.alive !== false) return live;
  const rock = getAsteroidFieldRock(state, id);
  if (rock && rock.alive !== false && rock.liveEntityId == null) return rock;
  const dressing = getDressingRow(state, id);
  if (dressing && dressing.alive !== false) return dressing;
  const far = getFarActor(state, id);
  if (far && far.alive !== false) return far;
  return live && live.alive !== false ? live : null;
}

// Single source for journal writer-side eligibility — every lane that produces journal
// records (main runner, whole-sim worker) must share this predicate or a mesh-less lane
// journals a spawn the collect set can never republish (the once-per-tick rebuild storm
// class). Mirrors pushAlive's mesh test; `alive` is per-record data, not eligibility.
function isTargetableWorldSiteSensor(e) {
  const data = e?.data;
  return e?.type === 'wreck' && e._noMesh === true && data?.role === 'world_site_component'
    && data.worldSiteTargetable === true && data.worldSiteProxy?.bodyType === 'sensor'
    && typeof data.worldSiteId === 'string' && typeof data.worldSiteComponentId === 'string';
}

export function entityIsJournaled(e) {
  return !!(e && (e._noMesh !== true || isTargetableWorldSiteSensor(e))
    && !(e.type === 'projectile' && projectileSkipsVisualFactoryMesh(e)));
}

// Industrial-disaster site bodies are `_noMesh` natives: the ordinary journal never ships them, their own
// feature packet (`industrialDisasters:poses`, workerAdapter) carries the pose and the view draws them.
function isIndustrialDisasterBody(e) {
  return e?._noMesh === true && e.data?.industrialDisasterSiteId != null;
}

/** The ONE answer to "does the main thread draw this body": the ordinary journal ships it, or the
 * industrial-disaster packet does. The Line (tetherGameplay) takes only bodies this accepts, so F never
 * latches a body the pilot cannot see (a Foundry hall wall, a setpiece collider). */
export function entityIsPresented(e) {
  return entityIsJournaled(e) || isIndustrialDisasterBody(e);
}

function pushAlive(out, row) {
  if (!row || row.alive === false || !entityIsJournaled(row)) return;
  out.push(row);
}

// Chunked twin: yields per row so the sector cook can drive the journal walk across
// its slice clock. Row order (therefore `out` contents) is identical to the sync drain.
export function* collectJournalPresentationEntitiesChunked(state, out = []) {
  out.length = 0;
  // Snapshot the walked arrays at mint: a suspended walk resumes after providers
  // splice/swap-pop these same arrays, and a live-index cursor silently skips the
  // row moved under it (or drops it from the committed set entirely). Dead refs
  // still filter through pushAlive's alive check at push time.
  const list = state && state.entityList ? state.entityList.slice() : null;
  if (list) {
    for (let i = 0; i < list.length; i++) { pushAlive(out, list[i]); yield; }
  }
  const dressing = state && state.world && state.world.dressing;
  const rows = dressing && Array.isArray(dressing.rows) ? dressing.rows.slice() : null;
  if (rows) {
    for (let i = 0; i < rows.length; i++) { pushAlive(out, rows[i]); yield; }
  }
  // Rows appended while the walk was suspended do not only sit past the snapshot
  // tail: a destroy's swap-pop plus a later spawn leaves the live list no longer
  // than the snapshot while the newcomer hides inside it. Sweep every disturbed
  // position (identity mismatch or beyond the snapshot span) in both walked
  // arrays; the Set dedupe keeps each committed row exactly-once.
  const liveList = state && state.entityList;
  if (liveList && list) {
    const seen = new Set(list);
    let scanned = 0;
    for (let i = 0; i < liveList.length; i++) {
      const row = liveList[i];
      if ((i >= list.length || list[i] !== row) && !seen.has(row)) {
        seen.add(row);
        pushAlive(out, row);
        yield;
      } else if ((scanned += 1) % 64 === 0) yield;
    }
  }
  const liveRows = dressing && Array.isArray(dressing.rows) ? dressing.rows : null;
  if (liveRows && rows) {
    const seen = new Set(rows);
    let scanned = 0;
    for (let i = 0; i < liveRows.length; i++) {
      const row = liveRows[i];
      if ((i >= rows.length || rows[i] !== row) && !seen.has(row)) {
        seen.add(row);
        pushAlive(out, row);
        yield;
      } else if ((scanned += 1) % 64 === 0) yield;
    }
  }
  return out;
}
export function collectJournalPresentationEntities(state, out = []) {
  const it = collectJournalPresentationEntitiesChunked(state, out);
  while (!it.next().done) { /* inline drain — identical order */ }
  return out;
}

/** Same prefetch horizon `isEntityRenderRelevant` uses for ledger rows. */
export function presentationCollectRadius(state) {
  const speed = tableTravelSpeed(state);
  const camera = (state && state.camera) || {};
  const video = (state && state.settings && state.settings.video) || {};
  const prefetchZoom = tablePrefetchZoomFromState(state);
  const fov = Number.isFinite(camera.fov) ? camera.fov
    : (Number.isFinite(video.fov) ? video.fov : 50);
  const tilt = Number.isFinite(camera.tilt) ? camera.tilt : 60;
  const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9;
  return residencyPrefetchRadius(speed, prefetchZoom, fov, aspect, tilt);
}

/** The live table corner the collect pass is feeding — same envelope as the radius. */
export function presentationGlassCorner(state) {
  const camera = (state && state.camera) || {};
  const video = (state && state.settings && state.settings.video) || {};
  const prefetchZoom = tablePrefetchZoomFromState(state);
  const fov = Number.isFinite(camera.fov) ? camera.fov
    : (Number.isFinite(video.fov) ? video.fov : 50);
  const tilt = Number.isFinite(camera.tilt) ? camera.tilt : 60;
  const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9;
  return glassCornerWu(prefetchZoom, fov, aspect, tilt);
}

function finite(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Ballistic-now position for a ledger row. Shelf-time `pos` is stale for anything
 * that kept moving; far rows also carry `vel`, so project both ends before the
 * collect/admit tests see them.
 */
function ledgerPredictedPos(rec, simTime, out) {
  const drift = Math.max(0, finite(simTime) - finite(rec && rec.lastExactT));
  out.x = finite(rec && rec.pos && rec.pos.x) + finite(rec && rec.vel && rec.vel.x) * drift;
  out.z = finite(rec && rec.pos && rec.pos.z) + finite(rec && rec.vel && rec.vel.z) * drift;
  return out;
}

const _ledgerPredictedScratch = { x: 0, z: 0 };

// Seconds of sim time the rock memo may hold before dormant drift rows force a
// revalidation — the stored↔ballistic gap of a vel-carrying shelf row grows at
// its own speed even while the player (and therefore every other key) holds still.
const ROCK_WALK_REVISIT_SECONDS = 10;

// A dormant rock row is admitted on its ballistic pose (ledgerPredictedPos) while
// the grid walk finds it by its stored shelf pos, so the rock disc margin covers
// the worst closing speed the per-row verdict can measure — player travel plus
// the fastest drifting row's own speed (travel+v is the |relV| bound the verdict
// tests against the collect horizon) — plus that row's stored↔ballistic gap
// |vel|·(now - lastExactT) and one revisit window of further gap growth. Field
// markers (asteroidField noteFieldRockMotion) are conservative high/low waters,
// so a removed or slowed row only ever widens the disc.
function rockLedgerScanMargin(field, simTime, travel) {
  let margin = travel * TABLE_COLLECT_HORIZON_SECONDS;
  const maxRockSpeed = field && Number.isFinite(field.maxRockSpeed) ? field.maxRockSpeed : 0;
  if (maxRockSpeed > 0) {
    const oldest = Number.isFinite(field.minDriftRockLastExactT)
      ? field.minDriftRockLastExactT
      : simTime;
    const gapSeconds = Math.max(0, simTime - oldest) + ROCK_WALK_REVISIT_SECONDS;
    const need = (travel + maxRockSpeed) * TABLE_COLLECT_HORIZON_SECONDS
      + maxRockSpeed * gapSeconds;
    if (need > margin) margin = need;
  }
  return margin;
}

// Marker backfill for a field object populated without the drift markers (a
// hand-built fixture or a pre-marker runtime object). One scan per field
// lifetime; insertAsteroidFieldRock/catchUpFieldRock keep them exact after that.
function ensureFieldDriftMarkers(field) {
  if (!field || field.maxRockSpeed !== undefined) return;
  let maxV = 0;
  let minT = null;
  const rocks = field.rocks;
  if (Array.isArray(rocks)) {
    for (let i = 0; i < rocks.length; i++) {
      const rec = rocks[i];
      if (!rec) continue;
      const vx = finite(rec.vel && rec.vel.x);
      const vz = finite(rec.vel && rec.vel.z);
      const speed = (vx !== 0 || vz !== 0) ? Math.hypot(vx, vz) : 0;
      if (!(speed > 0)) continue;
      if (speed > maxV) maxV = speed;
      const t = rec.lastExactT;
      if (Number.isFinite(t) && (!Number.isFinite(minT) || t < minT)) minT = t;
    }
  }
  field.maxRockSpeed = maxV;
  field.minDriftRockLastExactT = minT;
}

function meshRockKeyMatches(state, walkX, walkZ, radius, bucket) {
  const world = state && state.world;
  const field = world && world.asteroidField;
  const key = _meshRockKey;
  return key.state === state
    && key.field === field
    && key.originX === walkX
    && key.originZ === walkZ
    && key.radius === radius
    && key.bucket === bucket
    && key.fieldVersion === (field && Number.isFinite(field.version) ? field.version : 0);
}

function rememberMeshRockKey(state, walkX, walkZ, radius, bucket, collectRadius, fieldVersion) {
  const world = state && state.world;
  const field = world && world.asteroidField;
  _meshRockKey.state = state;
  _meshRockKey.field = field;
  _meshRockKey.originX = walkX;
  _meshRockKey.originZ = walkZ;
  _meshRockKey.radius = radius;
  _meshRockKey.bucket = bucket;
  _meshRockKey.collectRadius = collectRadius;
  // The walk's mint-time version, not the live one: a membership bump landing
  // while a stepped refill was suspended must leave this stamp honestly stale
  // so the 'covered'/key gates re-fetch instead of claiming rows never walked.
  _meshRockKey.fieldVersion = fieldVersion != null
    ? fieldVersion
    : (field && Number.isFinite(field.version) ? field.version : 0);
}

function meshFarKeyMatches(state, walkX, walkZ, radius) {
  const world = state && state.world;
  const far = world && world.farActors;
  const key = _meshFarKey;
  return key.state === state
    && key.far === far
    && key.originX === walkX
    && key.originZ === walkZ
    && key.radius === radius
    && key.farVersion === (far && Number.isFinite(far.version) ? far.version : 0);
}

function rememberMeshFarKey(state, walkX, walkZ, radius, collectRadius, farVersion) {
  const world = state && state.world;
  const far = world && world.farActors;
  _meshFarKey.state = state;
  _meshFarKey.far = far;
  _meshFarKey.originX = walkX;
  _meshFarKey.originZ = walkZ;
  _meshFarKey.radius = radius;
  // The radius actually queried — the 'covered' ride's containment test measures
  // against this, while key equality keys the needed radius above.
  _meshFarKey.collectRadius = collectRadius;
  // The walk's mint-time version, not the live one: a membership bump landing
  // while a stepped refill was suspended must leave this stamp honestly stale
  // so the 'covered'/key gates re-fetch instead of claiming rows never walked.
  _meshFarKey.farVersion = farVersion != null
    ? farVersion
    : (far && Number.isFinite(far.version) ? far.version : 0);
  // The collect disc the scratch set answers for. catchUpFarRecord reads it to stamp a
  // version bump when a within-cell advance moves a row across its rim — the only motion
  // class that can silently enter the memoized scratch's coverage.
  if (far && typeof far === 'object') {
    const disc = far.collectDisc || (far.collectDisc = { x: 0, z: 0, r: 0 });
    disc.x = walkX;
    disc.z = walkZ;
    disc.r = collectRadius;
  }
}

const _meshWalkOrigin = { x: 0, z: 0 };

const _ledgerCollectOrigin = { x: 0, z: 0 };

// Shared walk plan for the sync + chunked ledger collects and the stepped refill:
// player/origin/disc resolution plus every refill verdict — which disc misses,
// which can ride, and at what radius. Returns null on the early-outs so all
// three drains short-circuit identically.
// `opts.tolerateMiss` lets a caller ride the previous disc's scratch when the spatial
// key flips — the per-row verdicts below filter against the live origin, so a stale
// disc under-collects (a subset) but never mis-collects; the next non-tolerating
// call refills.
function _nearbyLedgerWalkPlan(state, opts = null, farOnly = false) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  if (!player || !player.pos) return null;
  // Collect and keep must share one origin. The keep radius (entityWithinPlayerRadius →
  // tableLookAtDelta) measures from the live look-at, which velocity-lead pushes ahead of
  // the hull; a player-centered collect disc then feeds rows the keep radius already
  // dropped and skips rows it still holds — the leading-edge pop the on-glass-disposals
  // counter exists to prove is gone.
  const origin = tableLookAtOrigin(state, player.pos, _ledgerCollectOrigin);
  // After a relocate the frame-local focus can trail the player by thousands of WU while
  // it crawls over (the same class admissionAnchorPos's lead cap exists for): a disc
  // anchored only on the focus gives the destination cohort zero decode runway until the
  // glass lands. The collect disc therefore unions the player leg — dormant rows near the
  // player enter `out` and kick their decode during the crawl — while the per-row
  // keep/evict-anchored tests below still measure from the exact focus origin.
  const playerX = finite(player.pos.x);
  const playerZ = finite(player.pos.z);
  const radius = presentationCollectRadius(state);
  if (!(radius > 0)) return;
  // The scan disc must hold every row that can still reach the glass inside the
  // longest admit window — hulls ride the decode runway, which exceeds both the
  // collect and promote horizons, so sizing to either would strand a fast inbound
  // ship between "scannable" and "admissible". The per-row time-to-glass test below
  // decides admission, so the disc leaning wide does not wake receding traffic. The
  // far table's freshness sweep keys this same disc so collect and sim stay in step.
  const scanRadius = farLedgerScanRadius(state);
  // The collect disc moves with the look-at every frame, so keying the memo on the
  // exact origin meant it never hit while the player travelled — every poll walked
  // every grid cell inside the multi-thousand-WU decode runway disc. Walk a quantized
  // cell centre padded by the cell's half-diagonal instead: any live origin inside the
  // cell is covered by the same superset, and the per-row tests below still filter
  // against the exact origin on every call. The walk radius is bucketed the same way
  // so small speed changes do not churn the key either.
  const simTime = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
  const legSpan = Math.hypot(origin.x - playerX, origin.z - playerZ);
  const unionX = (origin.x + playerX) * 0.5;
  const unionZ = (origin.z + playerZ) * 0.5;
  const walkX = (Math.floor(unionX / ASTEROID_FIELD_CELL) + 0.5) * ASTEROID_FIELD_CELL;
  const walkZ = (Math.floor(unionZ / ASTEROID_FIELD_CELL) + 0.5) * ASTEROID_FIELD_CELL;
  const radiusPad = Math.ceil(ASTEROID_FIELD_CELL * Math.SQRT1_2);
  const walkRadius = Math.ceil((scanRadius + legSpan / 2 + radiusPad) / 500) * 500;
  // The minted discs collect past the needed radius so a quantized-cell flip of
  // the union origin stays inside the stamped coverage ('covered' rides the flip
  // instead of paying the grid refill). Two cell-diagonals: a stepped refill
  // suspended across beats arrives at a fresh plan whose origin may already be
  // a hop past the mint's — the second diagonal keeps the committed disc
  // containable for a completing collect's containment gate without another
  // refill leg. The needed radius stays unpadded: containment is a true
  // superset because the collect paid for the overlap.
  const collectOverlap = Math.ceil(ASTEROID_FIELD_CELL * Math.SQRT2 * 2);
  const toleration = opts && opts.tolerateMiss;
  const world = state && state.world;
  const field = world && world.asteroidField;
  const far = world && world.farActors;
  // A ride is only possible off a disc stamped for THIS state and its CURRENT
  // field/far objects — otherwise the scratches hold no usable rows at all and
  // tolerating a miss would starve the collect instead of debiting a refill.
  const hasLiveFarDisc = _meshFarKey.state === state
    && _meshFarKey.far === far;
  const hasLiveRockDisc = _meshRockKey.state === state
    && _meshRockKey.field === field;
  // 'covered' is the strict form: the stamped disc must version-match AND fully
  // contain the needed walk disc — a true superset, so the stale scratch answers
  // the same rows the refill would (no subset drift). Anything weaker refills.
  const farVersionNow = far && Number.isFinite(far.version) ? far.version : 0;
  const farCovered = hasLiveFarDisc
    && _meshFarKey.farVersion === farVersionNow
    && Math.hypot(_meshFarKey.originX - walkX, _meshFarKey.originZ - walkZ)
        + walkRadius <= (_meshFarKey.collectRadius || _meshFarKey.radius || 0);
  const ridesFar = hasLiveFarDisc
    && (toleration === true || (toleration === 'covered' && farCovered));
  const farPlan = {
    player, origin, playerX, playerZ, simTime, radius, walkX, walkZ, walkRadius,
    collectOverlap, toleration, far, hasLiveFarDisc, farCovered, ridesFar, farVersionNow,
  };
  if (farOnly) return farPlan;
  // Field rocks build procedurally on the collect horizon — they never ride the
  // authored decode runway — so their walk disc needs only the collect radius
  // plus the closing/staleness margin, not the far scan disc. Never larger than
  // the far disc, so worst case is exactly the old shared walk. The own time
  // bucket revalidates drift gaps while a parked player holds every other key.
  ensureFieldDriftMarkers(field);
  const travel = tableTravelSpeed(state);
  const rockScanRadius = radius + ASTEROID_FIELD_CELL
    + rockLedgerScanMargin(field, simTime, travel);
  const rockWalkRadius = Math.min(
    walkRadius,
    Math.ceil((rockScanRadius + legSpan / 2 + radiusPad) / 500) * 500,
  );
  const rockBucket = Math.floor(simTime / ROCK_WALK_REVISIT_SECONDS);
  const fieldVersionNow = field && Number.isFinite(field.version) ? field.version : 0;
  const rockCovered = hasLiveRockDisc
    && _meshRockKey.fieldVersion === fieldVersionNow
    && Math.hypot(_meshRockKey.originX - walkX, _meshRockKey.originZ - walkZ)
        + rockWalkRadius <= (_meshRockKey.collectRadius || _meshRockKey.radius || 0);
  const ridesRock = hasLiveRockDisc
    && (toleration === true || (toleration === 'covered' && rockCovered));
  return Object.assign(farPlan, {
    field,
    hasLiveRockDisc,
    rockWalkRadius,
    rockBucket,
    rockCovered,
    ridesRock,
    fieldVersionNow,
  });
}

// Executes the plan's two refill verdicts synchronously and returns the collect's
// pinned context. Shared by the sync and chunked drains (the stepped twin below
// walks the same verdicts behind a slice clock).
function _nearbyLedgerRowsContext(state, opts = null, farOnly = false) {
  const plan = _nearbyLedgerWalkPlan(state, opts, farOnly);
  if (!plan) return null;
  const {
    player,
    origin,
    playerX,
    playerZ,
    simTime,
    radius,
    walkX,
    walkZ,
    walkRadius,
    collectOverlap,
    toleration,
    hasLiveFarDisc,
    hasLiveRockDisc,
    ridesFar,
    rockWalkRadius,
    rockBucket,
    ridesRock,
    farVersionNow,
    fieldVersionNow,
  } = plan;
  if (!meshFarKeyMatches(state, walkX, walkZ, walkRadius) && !ridesFar) {
    if (toleration === true && !hasLiveFarDisc) {
      // A loose-tolerance remint with no live disc means the far object was
      // swapped (or never minted): a refill here pays the unbounded grid query
      // inside the beat remainder, and the stale scratch describes a dead set.
      // Serve an empty row set for this beat — the next clean-start mint
      // refills under the strict 'covered' gate on a fresh clock.
      _meshFarScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      queryFarActors(state, _meshWalkOrigin, walkRadius + collectOverlap, _meshFarScratch);
      rememberMeshFarKey(state, walkX, walkZ, walkRadius, walkRadius + collectOverlap, farVersionNow);
    }
  }
  if (!farOnly && !meshRockKeyMatches(state, walkX, walkZ, rockWalkRadius, rockBucket) && !ridesRock) {
    if (toleration === true && !hasLiveRockDisc) {
      _meshRockScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      queryAsteroidField(state, _meshWalkOrigin, rockWalkRadius + collectOverlap, _meshRockScratch);
      rememberMeshRockKey(state, walkX, walkZ, rockWalkRadius, rockBucket, rockWalkRadius + collectOverlap, fieldVersionNow);
    }
  }
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);
  // Snapshot every scalar the row loops read: a chunked drain resumes across yields,
  // and a frame beat's own collect could rewrite the module scratches (`_ledgerCollectOrigin`,
  // `_ledgerPredictedScratch` stays per-call) mid-walk — the context pins the verdict inputs.
  return {
    originX: origin.x,
    originZ: origin.z,
    playerX,
    playerZ,
    pvx,
    pvz,
    simTime,
    glassR: presentationGlassCorner(state),
    radius2: radius * radius,
    live: state.entities,
  };
}

// Stepped twin of _nearbyLedgerRowsContext: the refill verdicts yield* the
// stepped grid queries instead of paying the unbounded corridor walk inside
// one step — a memo key that went stale mid-warm (a membership version bump
// inside the warm's own suspended walk) would otherwise re-run the whole disc
// query inside the first next() of a presented-frame collect. Each leg stages
// privately and publishes + stamps in the same step, so a suspended refill
// never leaves a half-filled disc observable through the shared scratches.
function* _nearbyLedgerRowsContextSteps(state, opts = null) {
  const plan = _nearbyLedgerWalkPlan(state, opts);
  if (!plan) return null;
  const {
    player,
    origin,
    playerX,
    playerZ,
    simTime,
    radius,
    walkX,
    walkZ,
    walkRadius,
    collectOverlap,
    toleration,
    hasLiveFarDisc,
    hasLiveRockDisc,
    ridesFar,
    rockWalkRadius,
    rockBucket,
    ridesRock,
    farVersionNow,
    fieldVersionNow,
  } = plan;
  if (!meshFarKeyMatches(state, walkX, walkZ, walkRadius) && !ridesFar) {
    if (toleration === true && !hasLiveFarDisc) {
      _meshFarScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      const staged = [];
      yield* queryFarActorsSteps(state, _meshWalkOrigin, walkRadius + collectOverlap, staged);
      _meshFarScratch.length = 0;
      for (const rec of staged) _meshFarScratch.push(rec);
      rememberMeshFarKey(state, walkX, walkZ, walkRadius, walkRadius + collectOverlap, farVersionNow);
    }
  }
  if (!meshRockKeyMatches(state, walkX, walkZ, rockWalkRadius, rockBucket) && !ridesRock) {
    if (toleration === true && !hasLiveRockDisc) {
      _meshRockScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      const staged = [];
      yield* queryAsteroidFieldSteps(state, _meshWalkOrigin, rockWalkRadius + collectOverlap, staged);
      _meshRockScratch.length = 0;
      for (const rec of staged) _meshRockScratch.push(rec);
      rememberMeshRockKey(state, walkX, walkZ, rockWalkRadius, rockBucket, rockWalkRadius + collectOverlap, fieldVersionNow);
    }
  }
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);
  return {
    originX: origin.x,
    originZ: origin.z,
    playerX,
    playerZ,
    pvx,
    pvz,
    simTime,
    glassR: presentationGlassCorner(state),
    radius2: radius * radius,
    live: state.entities,
  };
}

// One field-rock row's collect verdict — shared by the sync and chunked drains.
function _appendLedgerRockRow(rec, ctx, out) {
  if (!rec || rec.alive === false || rec.liveEntityId != null || !rec.pos) return;
  // Shelf-time pos + "static row" relative velocity was wrong for drifting rocks: the record
  // carries vel/lastExactT (asteroidField) but the test measured from the frozen pos and
  // ignored the rock's own motion, so a rock already closing fast read as stationary and
  // admitted late. Same ballistic extrapolation the far-actor branch uses; vel=0 rocks
  // reduce to the old math exactly.
  const eff = ledgerPredictedPos(rec, ctx.simTime, _ledgerPredictedScratch);
  const relX = eff.x - ctx.originX;
  const relZ = eff.z - ctx.originZ;
  const relPx = eff.x - ctx.playerX;
  const relPz = eff.z - ctx.playerZ;
  if (relX * relX + relZ * relZ <= ctx.radius2
    || relPx * relPx + relPz * relPz <= ctx.radius2) {
    out.push(rec);
    return;
  }
  const relVx = finite(rec.vel && rec.vel.x) - ctx.pvx;
  const relVz = finite(rec.vel && rec.vel.z) - ctx.pvz;
  const tEnter = Math.min(
    timeToEnterRadiusSeconds(
      relX, relZ, relVx, relVz,
      ctx.glassR + finite(rec.radius),
      TABLE_COLLECT_HORIZON_SECONDS,
    ),
    timeToEnterRadiusSeconds(
      relPx, relPz, relVx, relVz,
      ctx.glassR + finite(rec.radius),
      TABLE_COLLECT_HORIZON_SECONDS,
    ),
  );
  if (tEnter <= TABLE_COLLECT_HORIZON_SECONDS) out.push(rec);
}

// One far-actor row's collect verdict — shared by the sync and chunked drains.
function _appendLedgerFarRow(rec, ctx, out) {
  if (!rec || rec.alive === false) return;
  if (ctx.live && typeof ctx.live.has === 'function' && ctx.live.has(rec.id)) return;
  const eff = ledgerPredictedPos(rec, ctx.simTime, _ledgerPredictedScratch);
  const relX = eff.x - ctx.originX;
  const relZ = eff.z - ctx.originZ;
  const relPx = eff.x - ctx.playerX;
  const relPz = eff.z - ctx.playerZ;
  if (relX * relX + relZ * relZ <= ctx.radius2
    || relPx * relPx + relPz * relPz <= ctx.radius2) {
    out.push(rec);
    return;
  }
  const relVx = finite(rec.vel && rec.vel.x) - ctx.pvx;
  const relVz = finite(rec.vel && rec.vel.z) - ctx.pvz;
  // Ship-like rows ride the decode runway: their authored GLB decode is the long
  // pole, so the collect must surface them early enough for the prefetch kick to
  // finish before contact. Boundary builds still gate on the tighter promote
  // horizon inside isEntityRenderRelevant. The player leg mirrors the static disc:
  // an inbound hull closing on the player during a focus lag would otherwise read
  // as receding from the stale corner and stay off the runway.
  const tEnter = Math.min(
    timeToEnterRadiusSeconds(
      relX, relZ, relVx, relVz,
      ctx.glassR + finite(rec.radius, 8),
      TABLE_DECODE_RUNWAY_SECONDS,
    ),
    timeToEnterRadiusSeconds(
      relPx, relPz, relVx, relVz,
      ctx.glassR + finite(rec.radius, 8),
      TABLE_DECODE_RUNWAY_SECONDS,
    ),
  );
  if (tEnter <= TABLE_DECODE_RUNWAY_SECONDS) out.push(rec);
}

function appendNearbyLedgerRows(state, out) {
  const ctx = _nearbyLedgerRowsContext(state);
  if (!ctx) return;
  for (let i = 0; i < _meshRockScratch.length; i++) _appendLedgerRockRow(_meshRockScratch[i], ctx, out);
  for (let i = 0; i < _meshFarScratch.length; i++) _appendLedgerFarRow(_meshFarScratch[i], ctx, out);
}

// The worker picture owns a separate live journal and field layer. Reuse the
// normal far ledger disc and admission verdict without collecting either layer.
export function collectNearbyFarPresentationRows(state, out = []) {
  out.length = 0;
  const ctx = _nearbyLedgerRowsContext(state, null, true);
  if (!ctx) return null;
  for (let i = 0; i < _meshFarScratch.length; i++) _appendLedgerFarRow(_meshFarScratch[i], ctx, out);
  return out;
}

// Driver-side warm step for the chunked collect: the memo-miss refill inside
// _nearbyLedgerRowsContext (queryAsteroidField + queryFarActors over the union
// walk disc, which spans the whole post-jump corridor) is the collect's largest
// unbounded single step, and inside the generator it runs in the FIRST next()
// before any yield — slicing can't bound inside a step. Drivers call this as
// their own step before minting the chunked iterator so the refill lands
// between slice boundaries; the generator's ctx call then serves from the memo.
export function warmNearbyLedgerRows(state, opts = null) {
  _nearbyLedgerRowsContext(state, opts);
}

// Stepped twin: the memo-miss refills ride the same slice clock as the collect
// that consumes the scratches — a corridor-wide grid walk no longer lands
// inside one presented frame on a cell flip or version bump. Each leg walks a
// private staging array and publishes it into the shared scratch inside the
// same step that stamps the memo key, so readers (who snapshot or iterate the
// scratches) always see either the last committed disc or the new complete one
// — never a partial fill, and never rows torn by a second interleaved drive
// (a cook warm, another sweep warm, or a ctx mint's sync refill can all run
// while this generator is parked). The stamp carries the plan-minted table
// version, so a membership bump mid-walk leaves the key honestly stale and the
// strict 'covered' gate re-fetches. Verdicts (`tolerateMiss`, rides, radii,
// buckets) are the plan's — identical to the sync warm.
export function* warmNearbyLedgerRowsSteps(state, opts = null, batchRows = 1024) {
  const plan = _nearbyLedgerWalkPlan(state, opts);
  if (!plan) return;
  const {
    walkX,
    walkZ,
    walkRadius,
    collectOverlap,
    toleration,
    hasLiveFarDisc,
    hasLiveRockDisc,
    ridesFar,
    rockWalkRadius,
    rockBucket,
    ridesRock,
    farVersionNow,
    fieldVersionNow,
  } = plan;
  if (!meshFarKeyMatches(state, walkX, walkZ, walkRadius) && !ridesFar) {
    if (toleration === true && !hasLiveFarDisc) {
      _meshFarScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      const staged = [];
      yield* queryFarActorsSteps(
        state, _meshWalkOrigin, walkRadius + collectOverlap, staged, batchRows);
      _meshFarScratch.length = 0;
      for (const row of staged) _meshFarScratch.push(row);
      rememberMeshFarKey(state, walkX, walkZ, walkRadius, walkRadius + collectOverlap, farVersionNow);
    }
  }
  if (!meshRockKeyMatches(state, walkX, walkZ, rockWalkRadius, rockBucket) && !ridesRock) {
    if (toleration === true && !hasLiveRockDisc) {
      _meshRockScratch.length = 0;
    } else {
      _meshWalkOrigin.x = walkX;
      _meshWalkOrigin.z = walkZ;
      const staged = [];
      yield* queryAsteroidFieldSteps(
        state, _meshWalkOrigin, rockWalkRadius + collectOverlap, staged, batchRows);
      _meshRockScratch.length = 0;
      for (const row of staged) _meshRockScratch.push(row);
      rememberMeshRockKey(state, walkX, walkZ, rockWalkRadius, rockBucket, rockWalkRadius + collectOverlap, fieldVersionNow);
    }
  }
}

// Chunked twin: yields per row so the sector cook can drive the ledger walks across its
// slice clock. Row order (therefore `out` contents) is identical to the sync drain.
// The module scratches are shared by every collect: a reconcile drain's own collect
// refills them while this generator is suspended mid-walk, so the row refs are
// snapshotted at creation — the walk answers the set it was created against.
function* _appendLedgerRowsWithCtx(ctx, rocks, fars, out) {
  if (!ctx) return;
  for (let i = 0; i < rocks.length; i++) {
    _appendLedgerRockRow(rocks[i], ctx, out);
    yield;
  }
  for (let i = 0; i < fars.length; i++) {
    _appendLedgerFarRow(fars[i], ctx, out);
    yield;
  }
}

export function* appendNearbyLedgerRowsChunked(state, out) {
  const ctx = yield* _nearbyLedgerRowsContextSteps(state);
  if (!ctx) return;
  yield* _appendLedgerRowsWithCtx(ctx, _meshRockScratch.slice(), _meshFarScratch.slice(), out);
}

export function collectMeshPresentationEntities(state, out = []) {
  collectJournalPresentationEntities(state, out);
  appendNearbyLedgerRows(state, out);
  return out;
}

// Chunked twin of the pair — the sector cook's collect seam drives this under its slice
// clock instead of paying the whole journal + ledger walk inside one task.
export function* collectMeshPresentationEntitiesChunked(state, out = [], opts = null) {
  // Mint the ledger ctx (and freeze the scratch row set) up front: the journal
  // walk can span several slices, and a quantized-cell crossing mid-walk would
  // otherwise land the memo-miss refill — the unbounded grid query the warm
  // exists to hoist — inside a next() step.
  const ctx = yield* _nearbyLedgerRowsContextSteps(state, opts);
  const rocks = ctx ? _meshRockScratch.slice() : null;
  const fars = ctx ? _meshFarScratch.slice() : null;
  yield* collectJournalPresentationEntitiesChunked(state, out);
  yield* _appendLedgerRowsWithCtx(ctx, rocks, fars, out);
}

/**
 * Ask Lane A helpers to rematerialize anything inside the authored decode runway
 * (TABLE_AUTHORED_DECODE_SECONDS × current top speed). Does not invent membership.
 * Field rocks already draw from the ledger — mass-promoting them would refill entityList.
 */
function admitPromotedToRunwayFrame(state, id) {
  const frame = state && state.render && state.render.activityFrame;
  if (!frame || id == null) return;
  let runway = frame.renderRunwayIds;
  if (!runway) {
    runway = [];
    frame.renderRunwayIds = runway;
  }
  if (typeof runway.add === 'function') {
    runway.add(id);
    return;
  }
  if (Array.isArray(runway) && !runway.includes(id)) runway.push(id);
}

export function requestDecodeRunwayPromote(state, helpers) {
  const result = {
    farSeen: 0,
    farPromoted: 0,
    rocksSeen: 0,
    rocksPromoted: 0,
    helpersMissing: !(helpers && typeof helpers.spawnEntity === 'function'),
  };
  if (!state) return result;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos;
  if (!origin) return result;
  const decodeR = authoredPrefetchRadius(tableTravelSpeed(state));
  const farHits = queryFarActors(state, origin, decodeR, _farPromoteScratch);
  result.farSeen = farHits.length;
  _farPromoteIds.length = 0;
  // Promote stays a sim-tier decision: rows beyond the disc get their decode and
  // mesh from the ledger via the approach-aware collect/relevance path instead —
  // spawning a live body this far out would re-shelve next tick and thrash.
  for (let i = 0; i < farHits.length; i++) {
    const rec = farHits[i];
    if (rec && rec.id != null) _farPromoteIds.push(rec.id);
  }
  if (!result.helpersMissing) {
    for (let i = 0; i < _farPromoteIds.length; i++) {
      const ent = promoteFarActor(state, _farPromoteIds[i], helpers);
      if (!ent) continue;
      result.farPromoted += 1;
      admitPromotedToRunwayFrame(state, ent.id);
    }
  }
  // Field rocks already draw from the ledger (collectMeshPresentationEntities).
  // A 30 Hz queryAsteroidField over the decode disc only fed rocksSeen telemetry —
  // rocksPromoted is always 0 by design. Report field presence without the walk.
  const field = state.world && state.world.asteroidField;
  result.rocksSeen = (field && Array.isArray(field.rocks)) ? field.rocks.length : 0;
  return result;
}




/**
 * Lane C — wave-planned hull decode keys. Real next-contact keys from the wave
 * schedule/packages/swarm roster only (no dummy catalog). Silhouette matters:
 * wasp_swarmer decodes ashline_dart, not wasp_production.
 */
export function enemyHullDecodeKey(enemyId, factionId = null, trafficRole = null) {
  if (typeof enemyId !== 'string' || enemyId.length === 0) return null;
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def || typeof def.shipId !== 'string' || !def.shipId) return null;
  const silhouette = typeof def.silhouette === 'string' ? def.silhouette : '';
  const faction = typeof factionId === 'string' && factionId ? factionId : null;
  const role = typeof trafficRole === 'string' && trafficRole ? trafficRole : null;
  // Faction kits swap the resolved whole-ship file (applyFactionWholeShipKit), and wasp kits
  // additionally gate on the traffic role — both axes must separate the decode key or one
  // squad's warm silently covers a different livery.
  const token = `${def.shipId}|${silhouette}`
    + (faction ? `|f:${faction}` : '')
    + (role ? `|r:${role}` : '');
  return Object.freeze({
    defId: def.shipId,
    silhouette,
    enemyId,
    factionId: faction,
    trafficRole: role,
    key: token,
  });
}

/**
 * Faction an enemy-catalog spawn resolves when the caller leaves factionId unset — caller
 * override > archetype's own faction > lawful/hostile fallback (mirrors makeEnemySpawnSpec).
 * Warm keys must carry the same faction or they decode the un-kitted file.
 */
export function enemySpawnFactionId(enemyId, explicit = null) {
  const def = ENEMY_BY_ID.get(enemyId) || null;
  return (typeof explicit === 'string' && explicit) || (def && def.factionId)
    || (def && def.factionLawful ? 'faction_scn' : 'faction_reach');
}

/**
 * Same decode key for a squad row that already carries a complete ship spec: the spec's own
 * defId selects the hull (no enemy-id indirection), faction still separates kitted files.
 */
export function shipDefHullDecodeKey(defId, factionId = null) {
  if (typeof defId !== 'string' || !defId) return null;
  const faction = typeof factionId === 'string' && factionId ? factionId : null;
  return Object.freeze({
    defId,
    silhouette: '',
    enemyId: null,
    factionId: faction,
    trafficRole: null,
    key: `${defId}|` + (faction ? `|f:${faction}` : ''),
  });
}

export function collectWaveHullDecodeKeys(plan) {
  const keys = new Map();
  const takeEnemy = (entry) => {
    const key = entry && enemyHullDecodeKey(entry.enemyId, entry.factionId, entry.trafficRole);
    if (!key || keys.has(key.key)) return;
    keys.set(key.key, key);
  };
  if (!plan || plan.ok === false) return [];
  const schedule = Array.isArray(plan.schedule) ? plan.schedule : [];
  for (const entry of schedule) takeEnemy(entry);
  const packages = Array.isArray(plan.packages) ? plan.packages : [];
  for (const pkg of packages) takeEnemy(pkg);
  const swarmRoster = plan.swarm && Array.isArray(plan.swarm.roster) ? plan.swarm.roster : [];
  for (const entry of swarmRoster) takeEnemy(entry);
  return [...keys.values()];
}

/** Stub entity whose authoredPreloadPlan matches a live wave hull of this key. */
export function makeWaveHullDecodeStub(hullKey) {
  if (!hullKey || typeof hullKey.defId !== 'string' || !hullKey.defId) return null;
  const silhouette = typeof hullKey.silhouette === 'string' ? hullKey.silhouette : '';
  const data = { defId: hullKey.defId };
  if (silhouette) data.silhouette = silhouette;
  // Live spawns resolve whole ships by lootTableId before silhouette — carry the enemy id so
  // the stub's authoredPreloadPlan follows the same selection.
  if (typeof hullKey.enemyId === 'string' && hullKey.enemyId) data.lootTableId = hullKey.enemyId;
  // Faction kits swap both the hull file and the 'place'-slot kill hulk
  // (applyFactionWholeShipKit / hulkPackagedFileForEntity) — the stub must carry the squad's
  // faction and traffic role or every warm resolves the un-kitted file.
  if (typeof hullKey.factionId === 'string' && hullKey.factionId) data.factionId = hullKey.factionId;
  if (typeof hullKey.trafficRole === 'string' && hullKey.trafficRole) data.trafficRole = hullKey.trafficRole;
  return {
    id: `wave-hull-decode:${hullKey.key || hullKey.defId}`,
    type: 'ship',
    alive: true,
    factionId: typeof hullKey.factionId === 'string' && hullKey.factionId
      ? hullKey.factionId : null,
    pos: { x: 0, z: 0 },
    data,
  };
}

/**
 * Remember planned wave hull keys on state.render so residency consumers can
 * prioritize decode/admission without inventing a parallel prewarm path.
 */
export function noteWaveHullRunwayKeys(state, hullKeys) {
  if (!state) return [];
  const render = state.render || (state.render = {});
  const next = new Set();
  const list = Array.isArray(hullKeys) ? hullKeys : [];
  for (const key of list) {
    if (!key || typeof key.defId !== 'string' || !key.defId) continue;
    const silhouette = typeof key.silhouette === 'string' ? key.silhouette : '';
    next.add(`${key.defId}|${silhouette}`);
  }
  render.waveHullRunwayKeys = next;
  return [...next];
}

export function clearWaveHullRunwayKeys(state) {
  if (!state || !state.render) return;
  state.render.waveHullRunwayKeys = null;
}

export function entityMatchesWaveHullRunway(entity, state) {
  const keys = state && state.render && state.render.waveHullRunwayKeys;
  if (!keys || typeof keys.has !== 'function' || !entity || entity.type !== 'ship') return false;
  const data = entity.data || {};
  const defId = typeof data.defId === 'string' ? data.defId : '';
  if (!defId) return false;
  const silhouette = typeof data.silhouette === 'string' ? data.silhouette : '';
  return keys.has(`${defId}|${silhouette}`);
}

export function resetWorldPresentationTables(state) {
  if (!state || !state.world) return;
  // Rows are presentation entities: dropping the table without clearing their render
  // attachments leaves every mesh tree reachable through any stale row retainer.
  const dressing = state.world.dressing;
  if (dressing && Array.isArray(dressing.rows)) {
    for (let i = 0; i < dressing.rows.length; i++) clearEntityRuntime(dressing.rows[i]);
  }
  const field = state.world.asteroidField;
  if (field && Array.isArray(field.rocks)) {
    for (let i = 0; i < field.rocks.length; i++) clearEntityRuntime(field.rocks[i]);
  }
  const far = state.world.farActors;
  if (far && Array.isArray(far.rows)) {
    for (let i = 0; i < far.rows.length; i++) clearEntityRuntime(far.rows[i]);
  }
  state.world.asteroidField = null;
  state.world.dressing = null;
  clearWaveHullRunwayKeys(state);
}
