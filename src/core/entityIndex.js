// Live membership and ordered query lanes. Core owns entity lifetimes, this module owns all index mutations.
// See entityIndexRead.js for readers that do not need the mutation machinery.
import { isPlainBoundBullet, projectileStoreOf, restoreProjectileStore } from './projectileFlight.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from './physicsAuthority.js';
import { recordStepSpatialSpawn } from './spatialStep.js';
import { refreshNearWorkAlwaysAwake } from './activityScheduler.js';
import {
  addEntityTypeMember, removeEntityTypeMember, appendEntityTags, removeEntityTags,
  seedEntityTagSets, syncEntityTagsInIndex, bindTypeLaneSync, syncEntityListPositions,
} from './entityQuery.js';
import { noteActivityEntityTypeChangedForIndex } from '../world/activityJournal.js';

function ensureEntityIndex(state) {
  const existing = state.entityIndex;
  if (existing && existing.__spacefaceEntityIndexV1) {
    // This is the admission boundary for both preStep and every spawn.
    reconcileEntityIndexSource(existing, state.entityList, state);
    return existing;
  }
  const index = {
    __spacefaceEntityIndexV1: true,
    version: 0,
    // Classifier-domain membership: every `version` bump except bare projectile
    // append/remove. The activity classifier's discovery paths (unstamped rescan,
    // shelved-member cell map) can never find anything new when only projectiles
    // churned — the projectiles lane already visits every live round — so its
    // staleness gates latch this counter instead of the global version.
    classifiableVersion: 0,
    // Per-lane membership counters: the global version dies on every projectile/fx churn,
    // so readers whose domain is a fixed lane set latch the laneVersions sum instead.
    laneVersions: Object.create(null),
    // Bumped on every clear: lane counters reset to zero and can re-accrue to the identical
    // sum while membership differs — the epoch fold keeps lane-version latches honest.
    laneEpoch: 0,
    ready: false,
    ships: [],
    drones: [],
    shipLike: [],
    projectiles: [],
    pickups: [],
    payloads: [],
    containers: [],
    movables: [],
    stations: [],
    dockStations: [],
    gates: [],
    asteroids: [],
    mineables: [],
    wrecks: [],
    fauna: [],
    fx: [],
    mines: [],
    vectorMines: [],
    snares: [],
    charges: [],
    bombs: [],
    statics: [],
    damageables: [],
    aiShips: [],
    weaponShips: [],
    collidables: [],
    spatialStatics: [],
    spatialDynamics: [],
    // Raw field queries also see stationary non-colliders. They belong to neither
    // the static collision cover nor the interpolation lane.
    spatialPassive: [],
    _numericSpatialIds: true,
    spatialStaticVersion: 0,
    spatialDynamicsVersion: 0,
    physicsBodies: [],
    physicsStatics: [],
    physicsDynamics: [],
    physicsStaticVersion: 0,
    radarContacts: [],
    radarAsteroids: [],
    byStationId: new Map(),
    byRoomSolidId: new Map(),
    byWorldSiteId: new Map(),
    // Ceres activity slot ids: slotId -> Set<entity>. Spawn literals carry them, and the
    // durable-identity stamp helpers write them post-append via
    // syncEntityActivitySlotMembership — the same coverage contract byWorldRecordId keeps.
    byActivityObjectSlotId: new Map(),
    byActivityActorSlotId: new Map(),
    capitalBossCast: new Set(),
    byWorldRecordId: new Map(),
    // Parallel carrier count for byWorldRecordId: O(1) "exactly one carrier" answers — any
    // ambiguity (0, ≥2, or a missing count) keeps the entityList walk callers already run.
    byWorldRecordIdCount: new Map(),
    // Canonical sector key -> Set<entity> under entitySectorIndexKey. Spawn literals
    // index at append; post-append re-homes re-key through syncEntitySectorMembership.
    // Entities with no sector stamp live in the null bucket — they are global,
    // on-stage in every sector, and must stay in every sector-scoped roster.
    bySectorId: new Map(),
    // Query lanes (entityQuery.js): type -> Set<entity> keyed on the indexed type, and
    // tag -> Set<entity> for registered tag predicates. Maps of Sets so staged spawn publication
    // captures them like bySectorId.
    byType: new Map(),
    byTag: new Map(),
    _indexedIds: new Set(),
    _sourceList: null,
    _sourceLength: -1,
  };
  state.entityIndex = index;
  seedEntityTagSets(index);
  if (Array.isArray(state.entityList) && state.entityList.length > 0) {
    // Hydrated state (save restore / fixture): the first full stepping state is immediately
    // reconciled and ready rather than waiting for a step or spawn.
    reconcileEntityIndexSource(index, state.entityList, state);
  } else if (Array.isArray(state.entityList)) {
    // Fresh empty stepping state: empty lanes already describe its empty list.
    markEntityIndexSourceSynced(index, state.entityList);
    syncEntityListPositions(state.entityList);
    index.ready = true;
  }
  return index;
}

function repairEntityIndex(index) {
  if (!index || !index.__spacefaceEntityIndexV1) return index;
  if (!Array.isArray(index.ships)) index.ships = [];
  if (!Array.isArray(index.drones)) index.drones = [];
  if (!Array.isArray(index.shipLike)) index.shipLike = [];
  if (!Array.isArray(index.projectiles)) index.projectiles = [];
  if (!Array.isArray(index.pickups)) index.pickups = [];
  if (!Array.isArray(index.payloads)) index.payloads = [];
  if (!Array.isArray(index.containers)) index.containers = [];
  if (!Array.isArray(index.movables)) index.movables = [];
  if (!Array.isArray(index.stations)) index.stations = [];
  if (!Array.isArray(index.dockStations)) index.dockStations = [];
  if (!Array.isArray(index.gates)) index.gates = [];
  if (!Array.isArray(index.asteroids)) index.asteroids = [];
  if (!Array.isArray(index.mineables)) index.mineables = [];
  if (!Array.isArray(index.wrecks)) index.wrecks = [];
  if (!Array.isArray(index.fx)) {
    index.fx = [];
    index.ready = false;
  }
  if (!Array.isArray(index.mines)) {
    index.mines = [];
    index.ready = false;
  }
  if (!Array.isArray(index.vectorMines)) {
    index.vectorMines = [];
    index.ready = false;
  }
  if (!Array.isArray(index.snares)) index.snares = [];
  if (!Array.isArray(index.fauna)) index.fauna = [];
  if (!Array.isArray(index.charges)) {
    index.charges = [];
    index.ready = false;
  }
  if (!Array.isArray(index.bombs)) {
    index.bombs = [];
    index.ready = false;
  }
  if (!Array.isArray(index.statics)) index.statics = [];
  if (!Array.isArray(index.damageables)) index.damageables = [];
  // Repairing a volatile lane leaves it valid-but-empty; force the next refresh
  // to rebuild rather than wait out the cadence on a corrupt index.
  if (!index.laneVersions) index.laneVersions = Object.create(null);
  if (!Number.isFinite(index.laneEpoch)) index.laneEpoch = 0;
  // A pre-field index keeps counting projectile churn as classifier membership —
  // never a missed rescan, only the old wasted one.
  if (!Number.isFinite(index.classifiableVersion)) {
    index.classifiableVersion = Number.isFinite(index.version) ? index.version : 0;
  }
  if (!Array.isArray(index.aiShips)) { index.aiShips = []; index._volatileReady = false; }
  if (!Array.isArray(index.weaponShips)) { index.weaponShips = []; index._volatileReady = false; }
  if (!Array.isArray(index.collidables)) index.collidables = [];
  if (!Array.isArray(index.spatialStatics)) index.spatialStatics = [];
  if (!Array.isArray(index.spatialDynamics)) index.spatialDynamics = [];
  if (!Array.isArray(index.spatialPassive)) index.spatialPassive = [];
  if (!Number.isFinite(index.spatialStaticVersion)) index.spatialStaticVersion = 0;
  if (!Number.isFinite(index.spatialDynamicsVersion)) index.spatialDynamicsVersion = 0;
  if (!Array.isArray(index.physicsBodies)) index.physicsBodies = [];
  if (!Array.isArray(index.physicsStatics)) index.physicsStatics = [];
  if (!Array.isArray(index.physicsDynamics)) index.physicsDynamics = [];
  if (!Number.isFinite(index.physicsStaticVersion)) index.physicsStaticVersion = 0;
  if (!Array.isArray(index.radarContacts)) index.radarContacts = [];
  if (!Array.isArray(index.radarAsteroids)) index.radarAsteroids = [];
  if (!(index.byStationId instanceof Map)) index.byStationId = new Map();
  if (!(index.byRoomSolidId instanceof Map)) {
    index.byRoomSolidId = new Map();
    index.ready = false;
  }
  if (!(index.byWorldSiteId instanceof Map)) index.byWorldSiteId = new Map();
  if (!(index.byActivityObjectSlotId instanceof Map)) index.byActivityObjectSlotId = new Map();
  if (!(index.byActivityActorSlotId instanceof Map)) index.byActivityActorSlotId = new Map();
  if (!(index.capitalBossCast instanceof Set)) index.capitalBossCast = new Set();
  if (!(index.byWorldRecordId instanceof Map)) {
    index.byWorldRecordId = new Map();
    index.ready = false;
  }
  if (!(index.byWorldRecordIdCount instanceof Map)) {
    index.byWorldRecordIdCount = new Map();
    index.ready = false;
  }
  // A missing sector lane means members were appended without it — the map alone
  // is not coverage. Force the rebuild so bucket readers never serve a partial set.
  if (!(index.bySectorId instanceof Map)) {
    index.bySectorId = new Map();
    index.ready = false;
  }
  if (!(index._indexedIds instanceof Set)) {
    index._indexedIds = new Set();
    index.ready = false;
  }
  if (!('_sourceList' in index)) index._sourceList = null;
  if (!Number.isFinite(index._sourceLength)) index._sourceLength = -1;
  return index;
}

function clearEntityIndex(index) {
  // Membership may already be gone when this runs (entities.clear() precedes the index wipe on
  // the wholesale-save path). Version-latched caches must see a bump so no stale row outlives
  // the wipe — an extra bump only costs a re-walk, a missed one leaks a dead entity.
  index.version = (Number.isFinite(index.version) ? index.version : 0) + 1;
  index.classifiableVersion = (Number.isFinite(index.classifiableVersion) ? index.classifiableVersion : 0) + 1;
  index.ships.length = 0;
  index.drones.length = 0;
  index.shipLike.length = 0;
  index.projectiles.length = 0;
  index.pickups.length = 0;
  index.payloads.length = 0;
  index.containers.length = 0;
  index.movables.length = 0;
  index.stations.length = 0;
  index.dockStations.length = 0;
  index.gates.length = 0;
  index.asteroids.length = 0;
  index.mineables.length = 0;
  index.wrecks.length = 0;
  index.fauna.length = 0;
  index.fx.length = 0;
  index.mines.length = 0;
  index.vectorMines.length = 0;
  index.snares.length = 0;
  index.charges.length = 0;
  index.bombs.length = 0;
  index.statics.length = 0;
  index.damageables.length = 0;
  index.aiShips.length = 0;
  index.weaponShips.length = 0;
  index.collidables.length = 0;
  index.spatialStatics.length = 0;
  index.spatialDynamics.length = 0;
  index.spatialPassive.length = 0;
  index._numericSpatialIds = true;
  index.spatialDynamicsVersion++;
  index.physicsBodies.length = 0;
  index.physicsStatics.length = 0;
  index.physicsDynamics.length = 0;
  index.radarContacts.length = 0;
  index.radarAsteroids.length = 0;
  index.byStationId.clear();
  index.byRoomSolidId.clear();
  index.byWorldSiteId.clear();
  index.byActivityObjectSlotId.clear();
  index.byActivityActorSlotId.clear();
  index.capitalBossCast.clear();
  index.byWorldRecordId.clear();
  index.byWorldRecordIdCount.clear();
  index.bySectorId.clear();
  // Created here when a hand-built index lacks them: a cleared index is empty, so empty query
  // lanes are exact, and the re-append that follows every clear repopulates them.
  if (index.byType instanceof Map) index.byType.clear();
  else index.byType = new Map();
  seedEntityTagSets(index);
  index._indexedIds.clear();
  index.laneEpoch = (Number.isFinite(index.laneEpoch) ? index.laneEpoch : 0) + 1;
  index.laneVersions = Object.create(null);
  index._volatileReady = false;
}

const PHYSICS_INDEX_REFRESH = new WeakMap();

// Monotonic superset bitmask of index array buckets each entity has entered.
// Eliminates scanning 25+ unrelated buckets (e.g. asteroids/mineables/statics/collidables)
// whenever a projectile or fx entity expires. Unknown entities fall back to IDX_MASK_ALL.
const ENTITY_INDEX_MASK = new WeakMap();
const IDX_M_COLLIDABLE      = 1 << 0;
const IDX_M_SPATIAL_STATIC  = 1 << 1;
const IDX_M_SPATIAL_DYNAMIC = 1 << 2;
const IDX_M_PHYSICS         = 1 << 3;
const IDX_M_PHYSICS_STATIC  = 1 << 4;
const IDX_M_PHYSICS_DYNAMIC = 1 << 5;
const IDX_M_MOVABLE         = 1 << 6;
const IDX_M_RADAR_CONTACT   = 1 << 7;
const IDX_M_RADAR_ASTEROID  = 1 << 8;
const IDX_M_SHIP            = 1 << 9;
const IDX_M_DRONE           = 1 << 10;
const IDX_M_PROJECTILE      = 1 << 11;
const IDX_M_PICKUP          = 1 << 12;
const IDX_M_PAYLOAD         = 1 << 13;
const IDX_M_CONTAINER       = 1 << 14;
const IDX_M_STATION         = 1 << 15;
const IDX_M_ASTEROID        = 1 << 16;
const IDX_M_WRECK           = 1 << 17;
const IDX_M_FAUNA           = 1 << 18;
const IDX_M_FX              = 1 << 19;
const IDX_M_MINE            = 1 << 20;
const IDX_M_VECTOR_MINE     = 1 << 21;
const IDX_M_SNARE           = 1 << 22;
const IDX_M_CHARGE          = 1 << 23;
const IDX_M_BOMB            = 1 << 24;
const IDX_M_DAMAGEABLE_MISC = 1 << 25;
const IDX_M_SPATIAL_PASSIVE = 1 << 26;
const IDX_MASK_ALL          = (1 << 27) - 1;

// A staged body can publish a new lane set without passing through append.
export function invalidateIndexMask(entity) {
  ENTITY_INDEX_MASK.set(entity, IDX_MASK_ALL);
}

// Rare same-life body publication. Preserve row order in unchanged lanes and invalidate
// cached static geometry once; the next normal classify pass batches all changed owners.
export function refreshEntityPhysicsIndex(state, entity, occupantGeneration) {
  const index=state?.entityIndex;
  if (!entity || !index?.__spacefaceEntityIndexV1 || state.entities?.get(entity?.id)!==entity
      || entity?.alive===false || entity.occupantGeneration!==occupantGeneration
      || !index._indexedIds.has(entity.id)) return false;
  const body=entity.physicsBody, previous=PHYSICS_INDEX_REFRESH.get(entity);
  if(previous?.index===index && previous.life===occupantGeneration && previous.body===body
      && previous.revision===body?.revision && previous.proxy===body?.collisionProxyManifest
      && previous.collides===entity.collides)return false;
  PHYSICS_INDEX_REFRESH.set(entity,{index,life:occupantGeneration,body,revision:body?.revision,
    proxy:body?.collisionProxyManifest,collides:entity.collides});
  const movable=isMovableEntity(entity), physical=shouldSyncPhysicsBodyEntity(entity);
  const inMovers = movable && !isBoundShotEntity(entity);
  const dynamic=isDynamicPhysicsBodyEntity(entity), collides=entity.collides===true;
  let membershipChanged=false;
  const set=(rows,wanted)=>{
    const at=rows.indexOf(entity);
    if(wanted && at<0){rows.push(entity);membershipChanged=true;}
    else if(!wanted && at>=0){rows.splice(at,1);membershipChanged=true;}
  };
  set(index.collidables,collides);
  set(index.spatialStatics,collides&&!movable);set(index.spatialDynamics,collides&&movable);
  set(index.spatialPassive,!collides&&!movable);
  set(index.physicsBodies,physical);
  set(index.physicsStatics,physical&&!dynamic);set(index.physicsDynamics,physical&&dynamic);
  set(index.movables,inMovers);
  const prevMask = ENTITY_INDEX_MASK.get(entity);
  if (prevMask !== undefined) {
    let addMask = 0;
    if (collides) addMask |= IDX_M_COLLIDABLE | (movable ? IDX_M_SPATIAL_DYNAMIC : IDX_M_SPATIAL_STATIC);
    else if (!movable) addMask |= IDX_M_SPATIAL_PASSIVE;
    if (physical) addMask |= IDX_M_PHYSICS | (dynamic ? IDX_M_PHYSICS_DYNAMIC : IDX_M_PHYSICS_STATIC);
    if (inMovers) addMask |= IDX_M_MOVABLE;
    ENTITY_INDEX_MASK.set(entity, prevMask | addMask);
  }
  if(membershipChanged){index.version++;index.classifiableVersion++;}
  index.physicsStaticVersion++;
  index.spatialStaticVersion++;
  return true;
}

// One mask for every plain bullet this append admits: the exact buckets below
// and nothing else. Removal specialises on this mask (plus the absence of the
// bucket stamps the generic path would have written), so a shot that gained a
// body, a sector home or a world record after spawn falls back to generic.
const PLAIN_BULLET_MASK = IDX_M_COLLIDABLE | IDX_M_SPATIAL_DYNAMIC
  | IDX_M_PHYSICS | IDX_M_PHYSICS_DYNAMIC | IDX_M_PROJECTILE;

function isPlainBulletIndexShot(e, bindingShot) {
  if (e.type !== 'projectile' || e.data?.kind !== 'bullet' || e.collides !== true) return false;
  if (!(Number.isFinite(e.radius) && e.radius > 0) || e.physicsBody != null) return false;
  if (!bindingShot && !isPlainBoundBullet(e)) return false;
  const d = e.data;
  return e.homeSectorId == null && d.homeSectorId == null && d.sectorId == null
    && d.worldRecordId == null && d.roomSolidId == null && d.worldSiteId == null
    && d.capitalBossActorKey == null && d.capitalBossWingKey == null
    && d.activityObjectSlotId == null && d.activityActorSlotId == null
    && !d.machine && d.flavorTargetRef == null && d.flavorSourceId == null
    && d.role !== 'world_site_root';
}

// The plain-bullet append: only the memberships a bound shot actually joins
// (collidables/spatial-dynamics for the fallback hash and radius queries, the
// physics lanes, the projectiles lane and its type set) and only their
// versions. No sector bucket, no data-keyed buckets, no radar or mover
// evaluation — a volley no longer invalidates sector-latched rosters.
function appendPlainBulletIndex(index, e) {
  index.collidables.push(e);
  bumpLaneVersion(index, 'collidables');
  index.spatialDynamics.push(e);
  index.spatialDynamicsVersion++;
  index.physicsBodies.push(e);
  index.physicsDynamics.push(e);
  index.projectiles.push(e);
  bumpLaneVersion(index, 'projectiles');
  addEntityTypeMember(index, e);
  e._indexType = 'projectile';
  appendEntityTags(index, e);
  ENTITY_INDEX_MASK.set(e, PLAIN_BULLET_MASK);
  index.version++;
}

function isPlainBulletMaskCorpse(e, m) {
  return m === PLAIN_BULLET_MASK && e._indexType === 'projectile'
    && e._indexSectorKey === undefined && e._wrIndexStamp === undefined
    && e._indexActivityObjectSlotId === undefined && e._indexActivityActorSlotId === undefined;
}

function appendEntityIndex(index, e, bindingShot = false) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e) return;
  if (!e.alive) return;
  if (e.id != null) {
    if (index._indexedIds.has(e.id)) return;
    index._indexedIds.add(e.id);
  }
  let mask = 0;
  if (!Number.isFinite(e.id)) index._numericSpatialIds = false;
  if (isPlainBulletIndexShot(e, bindingShot)) { appendPlainBulletIndex(index, e); return; }
  const movable = isMovableEntity(e);
  if (e.collides) {
    index.collidables.push(e);
    bumpLaneVersion(index, 'collidables');
    mask |= IDX_M_COLLIDABLE;
    if (movable) {
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
      mask |= IDX_M_SPATIAL_DYNAMIC;
    } else {
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
      mask |= IDX_M_SPATIAL_STATIC;
    }
  }
  if (shouldSyncPhysicsBodyEntity(e)) {
    index.physicsBodies.push(e);
    mask |= IDX_M_PHYSICS;
    if (isDynamicPhysicsBodyEntity(e)) {
      index.physicsDynamics.push(e);
      mask |= IDX_M_PHYSICS_DYNAMIC;
    } else {
      index.physicsStatics.push(e);
      index.physicsStaticVersion++;
      mask |= IDX_M_PHYSICS_STATIC;
    }
  }
  if (movable) {
    // Bound shots ride their store rows; the mixed mover lane only carries
    // body-driven ordnance and ordinary movers.
    if (!bindingShot && !isBoundShotEntity(e)) {
      index.movables.push(e);
      mask |= IDX_M_MOVABLE;
    }
  } else if (!e.collides) {
    index.spatialPassive.push(e);
    mask |= IDX_M_SPATIAL_PASSIVE;
  }
  if (e.type !== 'projectile' && e.type !== 'fx'
      && e.type !== 'masslineSnare' && e.type !== 'masslineSnareAnchor') {
    if (e.type === 'asteroid') {
      index.radarAsteroids.push(e);
      mask |= IDX_M_RADAR_ASTEROID;
    } else {
      index.radarContacts.push(e);
      mask |= IDX_M_RADAR_CONTACT;
    }
  }
  // Freighters carry no dedicated bucket (radarContacts only) — a counter-only lane lets
  // remote-engine-type readers latch shipLike+freighters instead of the whole version.
  if (e.type === 'freighter') bumpLaneVersion(index, 'freighters');
  // Machines stay counter-only — their member sets are data predicates readers latch on
  // (fauna graduated to a member lane in appendTypedLaneMembership).
  if (e.data && e.data.machine) bumpLaneVersion(index, 'machines');
  // Band-landmark carriers stamp flavor refs in their spawn-time data literal — append-time
  // decidable, so a counter-only lane lets the proximity sampler ignore projectile churn.
  if (e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)) {
    bumpLaneVersion(index, 'flavorCarriers');
  }
  // world_site_root entities carry their role in the spawn literal — append-time decidable,
  // so the markerless-POI carrier lookup latches this lane instead of the whole version.
  if (e.data && e.data.role === 'world_site_root') bumpLaneVersion(index, 'worldSiteRoots');
  // First holder wins, matching the entities-map walk every worldRecordId lookup used to run.
  const worldRecordId = e.data && e.data.worldRecordId;
  if (worldRecordId != null) {
    if (!index.byWorldRecordId.has(worldRecordId)) {
      index.byWorldRecordId.set(worldRecordId, e);
    }
    if (index.byWorldRecordIdCount instanceof Map) {
      index.byWorldRecordIdCount.set(worldRecordId, (index.byWorldRecordIdCount.get(worldRecordId) || 0) + 1);
    }
    // Same stamp registerEntityWorldRecordId reads: the id this entity is counted under, so a
    // post-spawn re-stamp decrements the right lane and remove decrements what was incremented.
    e._wrIndexStamp = worldRecordId;
    bumpLaneVersion(index, 'worldRecordIds');
  }
  // The room key is authored at spawn and survives promotion to a dynamic
  // body. Keep the common single-owner case a single reference, so a staged
  // spawn need not copy a Set per wall. Only overlapping live keys share a set.
  const solidId = e.data?.roomSolidId;
  if (solidId != null) {
    const owner = index.byRoomSolidId.get(solidId);
    if (!owner || owner.alive === false) index.byRoomSolidId.set(solidId, e);
    else if (owner instanceof Set) owner.add(e);
    else index.byRoomSolidId.set(solidId, new Set([owner, e]));
  }
  // worldSiteId lives only in the spawn literal — append-time decidable, so site
  // materialization syncs read one bucket instead of walking the whole entity map.
  const worldSiteId = e.data && e.data.worldSiteId;
  if (worldSiteId != null) {
    let bucket = index.byWorldSiteId.get(worldSiteId);
    if (!bucket) { bucket = new Set(); index.byWorldSiteId.set(worldSiteId, bucket); }
    if (!bucket.has(e)) { bucket.add(e); bumpLaneVersion(index, 'worldSites'); }
  }
  // Capital-boss cast keys are also spawn-literal only; the reconcile event walks
  // this handful instead of the whole entity map per boss fight.
  if (e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey)) {
    if (!index.capitalBossCast.has(e)) { index.capitalBossCast.add(e); bumpLaneVersion(index, 'capitalBossCast'); }
  }
  // Ceres activity slot ids — spawn-literal carriers index here; post-append writers
  // (durable-identity stamps, ore-carrier reclassify, faction presence, helios starters)
  // sync through syncEntityActivitySlotMembership. The stamp on the entity records the
  // indexed key so removal vacates the same slot a later re-stamp moved it out of.
  const activityObjectSlotId = e.data && e.data.activityObjectSlotId;
  if (activityObjectSlotId != null) {
    indexSlotMember(index.byActivityObjectSlotId, activityObjectSlotId, e);
    e._indexActivityObjectSlotId = activityObjectSlotId;
  }
  const activityActorSlotId = e.data && e.data.activityActorSlotId;
  if (activityActorSlotId != null) {
    indexSlotMember(index.byActivityActorSlotId, activityActorSlotId, e);
    e._indexActivityActorSlotId = activityActorSlotId;
  }
  // Sector claim — spawn literals land in their bucket here; post-append re-homes
  // (traffic assignment, activity adoption, aftermath/materialize restamps) re-key
  // through syncEntitySectorMembership. The stamp records the indexed key so removal
  // vacates the same bucket a later re-stamp moved it out of. Appends count as sector-
  // membership changes — the lane bumps here too or sector-scoped rosters serve stale.
  e._indexSectorKey = entitySectorIndexKey(e);
  indexSlotMember(index.bySectorId, e._indexSectorKey, e);
  bumpLaneVersion(index, 'sectorMemberships');

  mask |= appendTypedLaneMembership(index, e);
  appendEntityTags(index, e);
  ENTITY_INDEX_MASK.set(e, mask);
  index.version++;
  // Projectiles are the one member the classifier never needs discovery for — the
  // live lane is visited every pass — so their churn stays off classifiableVersion.
  if (e.type !== 'projectile') index.classifiableVersion++;
}

// Type-keyed lane membership for appendEntityIndex — extracted so post-spawn type flips
// (syncEntityTypeLaneMembership) re-derive it without duplicating the switch. Every append
// records the type it was indexed under as _indexType; removal keys on that stamp so a
// drifted entity still vacates the lanes it actually occupies.
function appendTypedLaneMembership(index, e) {
  const mask = appendTypeRows(index, e);
  addEntityTypeMember(index, e);
  e._indexType = e.type;
  return mask;
}

function appendTypeRows(index, e) {
  switch (e.type) {
    case 'ship':
      index.ships.push(e);
      index.shipLike.push(e);
      bumpLaneVersion(index, 'shipLike');
      index.damageables.push(e);
      if (e.data && e.data.ai) index.aiShips.push(e);
      if (e.data && e.data.weapons && e.data.weapons.length) index.weaponShips.push(e);
      return IDX_M_SHIP;
    case 'drone':
      index.drones.push(e);
      index.shipLike.push(e);
      bumpLaneVersion(index, 'shipLike');
      index.damageables.push(e);
      return IDX_M_DRONE;
    case 'projectile':
      index.projectiles.push(e);
      bumpLaneVersion(index, 'projectiles');
      return IDX_M_PROJECTILE;
    case 'pickup':
      index.pickups.push(e);
      bumpLaneVersion(index, 'pickups');
      return IDX_M_PICKUP;
    case 'payload':
      index.payloads.push(e);
      bumpLaneVersion(index, 'payloads');
      return IDX_M_PAYLOAD;
    case 'container':
      index.containers.push(e);
      return IDX_M_CONTAINER;
    case 'station': {
      index.stations.push(e);
      bumpLaneVersion(index, 'stations');
      index.statics.push(e);
      index.damageables.push(e);
      const data = e.data || {};
      if (data.isGate) index.gates.push(e);
      else if (data.dockless !== true) index.dockStations.push(e);
      if (data.stationId && !index.byStationId.has(data.stationId)) index.byStationId.set(data.stationId, e);
      return IDX_M_STATION;
    }
    case 'asteroid':
      index.asteroids.push(e);
      bumpLaneVersion(index, 'asteroids');
      index.statics.push(e);
      if (!(e.data && e.data.respawnAt != null)) index.mineables.push(e);
      return IDX_M_ASTEROID;
    case 'wreck':
      index.wrecks.push(e);
      bumpLaneVersion(index, 'wrecks');
      index.mineables.push(e);
      return IDX_M_WRECK;
    case 'fauna':
      index.fauna.push(e);
      bumpLaneVersion(index, 'fauna');
      return IDX_M_FAUNA;
    case 'fx':
      index.fx.push(e);
      return IDX_M_FX;
    case 'mine':
      // W03 physical mines: shootable (damageables) so clearing a wake is counterplay.
      index.damageables.push(e);
      index.mines.push(e);
      return IDX_M_MINE;
    case 'vectormine':
      index.vectorMines.push(e);
      return IDX_M_VECTOR_MINE;
    case 'masslineSnare':
      index.snares.push(e);
      return IDX_M_SNARE;
    case 'charge':
      index.charges.push(e);
      return IDX_M_CHARGE;
    case 'bomb':
      // Drift bombs: kinematic fuze entities. Collidable for projectile sweeps (PQ-205.02)
      // while physicsBody stays false — bombs own their pose. Not a combat damageable;
      // projectile:hit is retired by the bombs owner exactly once.
      index.bombs.push(e);
      bumpLaneVersion(index, 'bombs');
      return IDX_M_BOMB;
    case 'massSeed':
    case 'fieldEmitter':
    case 'masslineSnareAnchor':
      // Fixed ghost targets can still be hit by ordinary gunfire.
      index.damageables.push(e);
      return IDX_M_DAMAGEABLE_MISC;
    default: return 0;
  }
}

function removeEntityIndex(index, e) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  if (e.id != null) index._indexedIds.delete(e.id);
  // Capture before the stamps clear below: the type the entity was indexed under
  // decides whether its removal ever mattered to classifier discovery.
  const stampedType = e._indexType !== undefined ? e._indexType : e.type;
  const mask = ENTITY_INDEX_MASK.get(e);
  const m = mask !== undefined ? mask : IDX_MASK_ALL;
  ENTITY_INDEX_MASK.delete(e);
  if (isPlainBulletMaskCorpse(e, m)) {
    if (removeFromIndexArray(index.collidables, e)) bumpLaneVersion(index, 'collidables');
    if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
    removeFromIndexArray(index.physicsBodies, e);
    removeFromIndexArray(index.physicsDynamics, e);
    if (removeFromIndexArray(index.projectiles, e)) bumpLaneVersion(index, 'projectiles');
    removeEntityTypeMember(index, e, 'projectile');
    removeEntityTags(index, e);
    e._indexType = undefined;
    index.version++;
    return;
  }
  removePhysicalRows(index, m, e, removeFromIndexArray);
  removeTypedLaneMembership(index, e, m);
  const countedWorldRecordId = releaseIndexKeys(index, e);
  if (countedWorldRecordId != null) {
    const source = index._sourceList;
    if (Array.isArray(source)) {
      for (const survivor of source) {
        if (survivor && survivor !== e && survivor.alive !== false
          && survivor.data && survivor.data.worldRecordId === countedWorldRecordId) {
          index.byWorldRecordId.set(countedWorldRecordId, survivor);
          break;
        }
      }
    }
  }
  index.version++;
  if (stampedType !== 'projectile') index.classifiableVersion++;
}

// Single removals and bulk sweeps retire exactly the keys recorded at admission.
// Return a vacated world record so the caller can find its next live owner.
function releaseIndexKeys(index, e) {
  removeEntityTags(index, e);
  if (e.data?.roomSolidId != null) unindexRoomSolid(index, e);
  if (e.data && e.data.machine) bumpLaneVersion(index, 'machines');
  if (e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)) {
    bumpLaneVersion(index, 'flavorCarriers');
  }
  if (e.data && e.data.role === 'world_site_root') bumpLaneVersion(index, 'worldSiteRoots');
  const removedWorldSiteId = e.data && e.data.worldSiteId;
  if (removedWorldSiteId != null) {
    const bucket = index.byWorldSiteId.get(removedWorldSiteId);
    if (bucket && bucket.delete(e)) {
      if (bucket.size === 0) index.byWorldSiteId.delete(removedWorldSiteId);
      bumpLaneVersion(index, 'worldSites');
    }
  }
  if (e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey)
      && index.capitalBossCast.delete(e)) {
    bumpLaneVersion(index, 'capitalBossCast');
  }
  if (e._indexActivityObjectSlotId !== undefined) {
    unindexSlotMember(index.byActivityObjectSlotId, e._indexActivityObjectSlotId, e);
    e._indexActivityObjectSlotId = undefined;
  }
  if (e._indexActivityActorSlotId !== undefined) {
    unindexSlotMember(index.byActivityActorSlotId, e._indexActivityActorSlotId, e);
    e._indexActivityActorSlotId = undefined;
  }
  if (e._indexSectorKey !== undefined) {
    unindexSlotMember(index.bySectorId, e._indexSectorKey, e);
    e._indexSectorKey = undefined;
    bumpLaneVersion(index, 'sectorMemberships');
  }
  // Vacated worldRecordId slots remap to the next live holder so map lookups answer the same
  // entity the entityList walk would have found (duplicate keepers exist for malformed rows).
  // Decrement the id the entity was COUNTED under — a post-spawn re-stamp can leave
  // data.worldRecordId pointing at a later id than the one the count incremented.
  const worldRecordId = e.data && e.data.worldRecordId;
  const countedWorldRecordId = e._wrIndexStamp !== undefined ? e._wrIndexStamp : worldRecordId;
  if (countedWorldRecordId != null && index.byWorldRecordIdCount instanceof Map) {
    const n = (index.byWorldRecordIdCount.get(countedWorldRecordId) || 0) - 1;
    if (n > 0) index.byWorldRecordIdCount.set(countedWorldRecordId, n);
    else index.byWorldRecordIdCount.delete(countedWorldRecordId);
  }
  if (countedWorldRecordId != null) {
    bumpLaneVersion(index, 'worldRecordIds');
    e._wrIndexStamp = undefined;
  }
  e._indexType = undefined;
  if (countedWorldRecordId != null && index.byWorldRecordId.get(countedWorldRecordId) === e) {
    index.byWorldRecordId.delete(countedWorldRecordId);
    return countedWorldRecordId;
  }
  return null;
}

function bumpLaneVersion(index, lane) {
  const laneVersions = index.laneVersions;
  if (laneVersions) laneVersions[lane] = (laneVersions[lane] || 0) + 1;
}

// Canonical sector identity — first non-null of homeSectorId, data.homeSectorId,
// data.sectorId (the same chain the scoped-despawn and kill-capture readers run).
// The index does NOT apply a current-sector default: no stamp means the entity is
// global and belongs in every sector-scoped roster via the null bucket.
function entitySectorIndexKey(e) {
  if (!e) return null;
  const data = e.data;
  return e.homeSectorId || (data && (data.homeSectorId || data.sectorId)) || null;
}

// Multi-member keyed maps (slotId -> Set<entity>) — the ceres activity predicates require
// an exactly-one answer, so a key keeps every carrier, not just the first holder.
function unindexRoomSolid(index, e) {
  const key = e.data.roomSolidId;
  const owner = index.byRoomSolidId.get(key);
  // A same-wave replacement can already own this tag before its predecessor's sweep.
  if (owner === e) index.byRoomSolidId.delete(key);
  else if (owner instanceof Set) unindexSlotMember(index.byRoomSolidId, key, e);
}

function indexSlotMember(map, key, e) {
  let bucket = map.get(key);
  if (!bucket) { bucket = new Set(); map.set(key, bucket); }
  bucket.add(e);
}

function unindexSlotMember(map, key, e) {
  const bucket = map.get(key);
  if (!bucket) return;
  bucket.delete(e);
  if (bucket.size === 0) map.delete(key);
}

function removeFromIndexArray(list, e) {
  const at = Array.isArray(list) ? list.indexOf(e) : -1;
  if (at < 0) return 0;
  list.splice(at, 1);
  return 1;
}

// Single retirements splice one record, batch retirements compact survivors.
// The lane mask and version rules are identical for both.
function removeVersionedRows(index, lane, removed, remove) {
  const count = remove(index[lane], removed);
  if (count || remove === removeCorpsesFromIndexArray) {
    index.laneVersions[lane] = (index.laneVersions[lane] || 0) + count;
  }
}

function removePhysicalRows(index, mask, removed, remove) {
  if (mask & IDX_M_COLLIDABLE) removeVersionedRows(index, 'collidables', removed, remove);
  if (mask & IDX_M_SPATIAL_STATIC) index.spatialStaticVersion += remove(index.spatialStatics, removed);
  if (mask & IDX_M_SPATIAL_DYNAMIC) index.spatialDynamicsVersion += remove(index.spatialDynamics, removed);
  if (mask & IDX_M_PHYSICS) remove(index.physicsBodies, removed);
  if (mask & IDX_M_PHYSICS_STATIC) index.physicsStaticVersion += remove(index.physicsStatics, removed);
  if (mask & IDX_M_PHYSICS_DYNAMIC) remove(index.physicsDynamics, removed);
  if (mask & IDX_M_MOVABLE) remove(index.movables, removed);
  if (mask & IDX_M_SPATIAL_PASSIVE) remove(index.spatialPassive, removed);
  if (mask & IDX_M_RADAR_CONTACT) remove(index.radarContacts, removed);
  if (mask & IDX_M_RADAR_ASTEROID) remove(index.radarAsteroids, removed);
}

function removeTypedRows(index, mask, removed, remove) {
  if (mask & IDX_M_SHIP) remove(index.ships, removed);
  if (mask & IDX_M_DRONE) remove(index.drones, removed);
  if (mask & (IDX_M_SHIP | IDX_M_DRONE)) removeVersionedRows(index, 'shipLike', removed, remove);
  if (mask & IDX_M_PROJECTILE) removeVersionedRows(index, 'projectiles', removed, remove);
  if (mask & IDX_M_PICKUP) removeVersionedRows(index, 'pickups', removed, remove);
  if (mask & IDX_M_PAYLOAD) removeVersionedRows(index, 'payloads', removed, remove);
  if (mask & IDX_M_CONTAINER) remove(index.containers, removed);
  if (mask & IDX_M_STATION) {
    removeVersionedRows(index, 'stations', removed, remove);
    remove(index.dockStations, removed);
    remove(index.gates, removed);
  }
  if (mask & IDX_M_ASTEROID) removeVersionedRows(index, 'asteroids', removed, remove);
  if (mask & IDX_M_FAUNA) removeVersionedRows(index, 'fauna', removed, remove);
  if (mask & (IDX_M_ASTEROID | IDX_M_WRECK)) remove(index.mineables, removed);
  if (mask & IDX_M_WRECK) removeVersionedRows(index, 'wrecks', removed, remove);
  if (mask & IDX_M_FX) remove(index.fx, removed);
  if (mask & IDX_M_MINE) remove(index.mines, removed);
  if (mask & IDX_M_VECTOR_MINE) remove(index.vectorMines, removed);
  if (mask & IDX_M_SNARE) remove(index.snares, removed);
  if (mask & IDX_M_CHARGE) remove(index.charges, removed);
  if (mask & IDX_M_BOMB) removeVersionedRows(index, 'bombs', removed, remove);
  if (mask & (IDX_M_STATION | IDX_M_ASTEROID)) remove(index.statics, removed);
  if (mask & (IDX_M_SHIP | IDX_M_DRONE | IDX_M_STATION | IDX_M_MINE | IDX_M_DAMAGEABLE_MISC)) {
    remove(index.damageables, removed);
  }
  if (mask & IDX_M_SHIP) {
    remove(index.aiShips, removed);
    remove(index.weaponShips, removed);
  }
}

function removeTypedLaneMembership(index, e, mask = ENTITY_INDEX_MASK.get(e) ?? IDX_MASK_ALL) {
  const stamped = e._indexType !== undefined ? e._indexType : e.type;
  removeEntityTypeMember(index, e, stamped);
  if (stamped !== 'container') mask &= ~IDX_M_CONTAINER;
  removeTypedRows(index, mask, e, removeFromIndexArray);
  if (stamped === 'freighter') bumpLaneVersion(index, 'freighters');
  if (stamped === 'station') releaseStation(index, e);
}

function releaseStation(index, e) {
  const stationId = e.data && e.data.stationId;
  if (stationId && index.byStationId.get(stationId) === e) {
    index.byStationId.delete(stationId);
    for (const station of index.stations) {
      if (station && station.alive && station.data && station.data.stationId === stationId) {
        index.byStationId.set(stationId, station);
        break;
      }
    }
  }
}

/**
 * Post-spawn type flips. appendTypedLaneMembership runs the type switch exactly once at
 * spawn and flips never re-key, so a ship rebadged 'wreck'/'anomaly' keeps shipLike and
 * damageables membership while wrecks/mineables readers never see it. Re-keys just the
 * type-derived slice to match e.type — the typed switch plus the verdict lanes it feeds
 * (movables, radar split, spatial/physics static-dynamic tiers); data-keyed buckets and
 * the collidables set itself are untouched.
 */
export function syncEntityTypeLaneMembership(index, e, state = null) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e || e.alive === false) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const prev = e._indexType;
  if (prev === e.type) return;
  // Verdict lanes outside the typed switch key on type too (movables, the radar split, the
  // spatial/physics static-dynamic tiers). Evaluate the append predicates under the stamped
  // type, then the live one — the readers are pure functions of the entity.
  const next = e.type;
  e.type = prev;
  const wasMovable = isMovableEntity(e);
  const wasInMovables = wasMovable && !isBoundShotEntity(e);
  const wasPhysicsSynced = shouldSyncPhysicsBodyEntity(e);
  const wasPhysicsDynamic = wasPhysicsSynced && isDynamicPhysicsBodyEntity(e);
  const wasRadar = radarLaneForEntity(e);
  e.type = next;
  const isMovable = isMovableEntity(e);
  const isInMovables = isMovable && !isBoundShotEntity(e);
  const isPhysicsSynced = shouldSyncPhysicsBodyEntity(e);
  const isPhysicsDynamic = isPhysicsSynced && isDynamicPhysicsBodyEntity(e);
  const isRadar = radarLaneForEntity(e);
  removeTypedLaneMembership(index, e);
  const typeMask = appendTypedLaneMembership(index, e);
  // Counter-only lanes sit outside the switch — mirror the append-time bumps for the new type.
  if (e.type === 'freighter') bumpLaneVersion(index, 'freighters');
  if (wasInMovables !== isInMovables) {
    if (isInMovables) index.movables.push(e);
    else removeFromIndexArray(index.movables, e);
  }
  if (wasMovable !== isMovable && !e.collides) {
    if (isMovable) removeFromIndexArray(index.spatialPassive, e);
    else index.spatialPassive.push(e);
  }
  if (wasRadar !== isRadar) {
    if (wasRadar === 'asteroids') removeFromIndexArray(index.radarAsteroids, e);
    else if (wasRadar === 'contacts') removeFromIndexArray(index.radarContacts, e);
    if (isRadar === 'asteroids') index.radarAsteroids.push(e);
    else if (isRadar === 'contacts') index.radarContacts.push(e);
  }
  if (e.collides && wasMovable !== isMovable) {
    if (isMovable) {
      if (removeFromIndexArray(index.spatialStatics, e)) index.spatialStaticVersion++;
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
    } else {
      if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
    }
  }
  if (wasPhysicsSynced !== isPhysicsSynced) {
    if (isPhysicsSynced) {
      index.physicsBodies.push(e);
      if (isPhysicsDynamic) index.physicsDynamics.push(e);
      else {
        index.physicsStatics.push(e);
        index.physicsStaticVersion++;
      }
    } else {
      removeFromIndexArray(index.physicsBodies, e);
      removeFromIndexArray(index.physicsDynamics, e);
      if (removeFromIndexArray(index.physicsStatics, e)) index.physicsStaticVersion++;
    }
  } else if (isPhysicsSynced && wasPhysicsDynamic !== isPhysicsDynamic) {
    if (isPhysicsDynamic) {
      if (removeFromIndexArray(index.physicsStatics, e)) index.physicsStaticVersion++;
      index.physicsDynamics.push(e);
    } else {
      removeFromIndexArray(index.physicsDynamics, e);
      index.physicsStatics.push(e);
      index.physicsStaticVersion++;
    }
  }
  const prevMask = ENTITY_INDEX_MASK.get(e);
  if (prevMask !== undefined) {
    let addMask = typeMask;
    if (isInMovables) addMask |= IDX_M_MOVABLE;
    if (isRadar === 'asteroids') addMask |= IDX_M_RADAR_ASTEROID;
    else if (isRadar === 'contacts') addMask |= IDX_M_RADAR_CONTACT;
    if (e.collides) addMask |= IDX_M_COLLIDABLE | (isMovable ? IDX_M_SPATIAL_DYNAMIC : IDX_M_SPATIAL_STATIC);
    else if (!isMovable) addMask |= IDX_M_SPATIAL_PASSIVE;
    if (isPhysicsSynced) addMask |= IDX_M_PHYSICS | (isPhysicsDynamic ? IDX_M_PHYSICS_DYNAMIC : IDX_M_PHYSICS_STATIC);
    ENTITY_INDEX_MASK.set(e, prevMask | addMask);
  }
  // Tag predicates may read the type; re-evaluate them (bumps only the tag lanes).
  syncEntityTagsInIndex(index, e);
  index.version++;
  index.classifiableVersion++;
  // A live type flip can move a body across the shot/solid boundary between
  // two contacts. Reuse the same supplemental slot as a mid-step birth.
  if (state?.mode === 'flight' && (prev === 'projectile') !== (next === 'projectile')) {
    recordStepSpatialSpawn(state, e);
  }
  noteActivityEntityTypeChangedForIndex(index, e);
}
bindTypeLaneSync(syncEntityTypeLaneMembership);

/**
 * Post-spawn activity slot-id writes. data.activityObjectSlotId / data.activityActorSlotId
 * arrive in spawn literals (append-covered) and in the durable-identity stamp helpers that
 * mutate live entity.data — those call sites run this so the keyed maps re-key exactly like
 * the type-lane sync does for type flips. Keys are compared against the indexed stamp the
 * same way removal is, so an entity stamped twice vacates the slot it actually occupies.
 */
export function syncEntityActivitySlotMembership(index, e) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || !e) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const data = e.data;
  const objectSlotId = data ? data.activityObjectSlotId : undefined;
  if (e._indexActivityObjectSlotId !== objectSlotId) {
    if (e._indexActivityObjectSlotId !== undefined) {
      unindexSlotMember(index.byActivityObjectSlotId, e._indexActivityObjectSlotId, e);
    }
    e._indexActivityObjectSlotId = objectSlotId != null ? objectSlotId : undefined;
    if (objectSlotId != null) indexSlotMember(index.byActivityObjectSlotId, objectSlotId, e);
  }
  const actorSlotId = data ? data.activityActorSlotId : undefined;
  if (e._indexActivityActorSlotId !== actorSlotId) {
    if (e._indexActivityActorSlotId !== undefined) {
      unindexSlotMember(index.byActivityActorSlotId, e._indexActivityActorSlotId, e);
    }
    e._indexActivityActorSlotId = actorSlotId != null ? actorSlotId : undefined;
    if (actorSlotId != null) indexSlotMember(index.byActivityActorSlotId, actorSlotId, e);
  }
}

/**
 * Post-spawn sector re-homes. e.homeSectorId / data.homeSectorId / data.sectorId arrive in
 * spawn literals (append-covered) and in the post-append restamps — traffic lane assignment,
 * activity-cast adoption, aftermath/materialize/record re-binds, mission targets, pallet-jack
 * escape. The stamp records the indexed key so a re-stamp vacates the bucket it actually
 * occupies — the same coverage contract the slot sync keeps. Effective changes bump the
 * sectorMemberships lane so (laneVersion, sectorId)-latched caches stop serving pre-move
 * membership, and sector-scoped roster builders read one bucket instead of entityList.
 */
export function syncEntitySectorMembership(index, e) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || !e) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const key = entitySectorIndexKey(e);
  if (e._indexSectorKey === key) return;
  unindexSlotMember(index.bySectorId, e._indexSectorKey, e);
  e._indexSectorKey = key;
  indexSlotMember(index.bySectorId, key, e);
  bumpLaneVersion(index, 'sectorMemberships');
}

// Radar split at append (excluded types, then asteroid vs everything else) — evaluated under
// whatever type the caller needs so the type-flip sync can diff old vs new membership.
function radarLaneForEntity(e) {
  const t = e && e.type;
  if (t === 'projectile' || t === 'fx' || t === 'masslineSnare' || t === 'masslineSnareAnchor') {
    return null;
  }
  return t === 'asteroid' ? 'asteroids' : 'contacts';
}

/**
 * Post-spawn collides flips. append ran `if (e.collides)` exactly once at spawn and flips
 * never re-key, so an F→T body keeps real Rapier collision (physics syncs entityList) while
 * every bucket consumer — projectile broadphase (spatialStatics/spatialDynamics), autopilot
 * obstacles, optic-lane bodies, framing and spawn clearance �� treats it as absent. The flip
 * sites bump collidesFlipEpoch for the epoch-keyed caches; this re-keys just the collision
 * slice to match e.collides. Direction-agnostic, though today only F→T sites call it:
 * T→F stale presence is the separate, conservative over-inclusion caveat.
 */
export function syncEntityCollisionIndexMembership(index, e) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e || e.alive === false) return;
  repairEntityIndex(index);
  // An entity the index never tracked must not enter a bucket here — removeEntityIndex
  // early-returns on unindexed ids, which would strand the row permanently.
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const present = index.collidables.indexOf(e) !== -1;
  const want = !!e.collides;
  if (want === present) return;
  bumpLaneVersion(index, 'collidables');
  if (want) {
    index.collidables.push(e);
    removeFromIndexArray(index.spatialPassive, e);
    if (isMovableEntity(e)) {
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_COLLIDABLE | IDX_M_SPATIAL_DYNAMIC);
    } else {
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_COLLIDABLE | IDX_M_SPATIAL_STATIC);
    }
  } else {
    removeFromIndexArray(index.collidables, e);
    if (removeFromIndexArray(index.spatialStatics, e)) {
      index.spatialStaticVersion++;
      index.spatialPassive.push(e);
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_SPATIAL_PASSIVE);
    }
    if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
  }
  index.version++;
  index.classifiableVersion++;
}

// Batch counterpart of removeEntityIndex for multi-corpse ticks (sweep, sector despawn). One
// membership filter per bucket drops the whole corpse set while preserving survivor order
// exactly as the sequential indexOf+splice pass did — same final index state, and the version
// counters keep their exact per-corpse increments.
function removeEntitiesFromIndex(index, corpses) {
  if (!index || !index.__spacefaceEntityIndexV1 || !corpses || corpses.length === 0) return;
  repairEntityIndex(index);
  // Corpses whose id is no longer indexed were already stripped once — same early-return
  // removeEntityIndex applies per entity, so they must not be filtered a second time.
  const removed = new Set();
  let departingStations = null, vacatedWorldRecordIds = null;
  let indexed = 0;
  let classifiableIndexed = 0;
  let unionMask = 0;
  for (let i = 0; i < corpses.length; i++) {
    const e = corpses[i];
    if (!e || (e.id != null && !index._indexedIds.has(e.id))) continue;
    if (e.id != null) index._indexedIds.delete(e.id);
    removed.add(e);
    indexed++;
    const mask = ENTITY_INDEX_MASK.get(e) ?? IDX_MASK_ALL;
    unionMask |= mask;
    ENTITY_INDEX_MASK.delete(e);
    const stampedType = e._indexType !== undefined ? e._indexType : e.type;
    removeEntityTypeMember(index, e, stampedType);
    if (isPlainBulletMaskCorpse(e, mask)) {
      removeEntityTags(index, e);
      e._indexType = undefined;
      continue;
    }
    if (stampedType !== 'projectile') classifiableIndexed++;
    if (stampedType === 'station') (departingStations ??= []).push(e);
    if (stampedType === 'freighter') bumpLaneVersion(index, 'freighters');
    const vacated = releaseIndexKeys(index, e);
    if (vacated != null) (vacatedWorldRecordIds ??= new Set()).add(vacated);
  }
  if (indexed === 0) return;
  removePhysicalRows(index, unionMask, removed, removeCorpsesFromIndexArray);
  removeTypedRows(index, unionMask, removed, removeCorpsesFromIndexArray);
  // Rebind only after the old stations have left the ordered array. A single
  // roster walk repairs all world-record keys vacated by this batch.
  if (departingStations) for (const station of departingStations) releaseStation(index, station);
  if (vacatedWorldRecordIds && Array.isArray(index._sourceList)) {
    for (const survivor of index._sourceList) {
      if (!survivor || survivor.alive === false || !survivor.data) continue;
      const key = survivor.data.worldRecordId;
      if (key != null && vacatedWorldRecordIds.has(key) && !index.byWorldRecordId.has(key)) {
        index.byWorldRecordId.set(key, survivor);
      }
    }
  }
  index.version += indexed;
  index.classifiableVersion += classifiableIndexed;
}

// In-place order-preserving removal of every corpse in `removed` from one index bucket.
// Returns the dropped count so the version counters keep sequential semantics.
function removeCorpsesFromIndexArray(list, removed) {
  if (!Array.isArray(list)) return 0;
  let w = 0, dropped = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (removed.has(e)) { dropped++; continue; }
    if (i !== w) list[w] = e;
    w++;
  }
  if (dropped) list.length = w;
  return dropped;
}

function reconcileEntityIndexSource(index, list, state) {
  repairEntityIndex(index);
  if (!Array.isArray(list)) return;
  if (index.__spacefaceEntityIndexV1 === true && index.ready === true && entityIndexSourceSynced(index, list)
      && index.byType instanceof Map && index.byTag instanceof Map && index._indexedIds instanceof Set) return;
  clearEntityIndex(index);
  for (const e of list) appendEntityIndex(index, e);
  syncEntityListPositions(list);
  markEntityIndexSourceSynced(index, list);
  index.ready = true;
  restoreProjectileStore(state, index.projectiles);
}

// Core list writes keep the source stamp only when it was already true: after a foreign push or
// splice the lanes no longer describe the list, and re-stamping would make the mismatch permanent.
function entityIndexSourceSynced(index, list) {
  return !!(index && index.__spacefaceEntityIndexV1 && index._sourceList === list
    && index._sourceLength === list.length);
}

function settleEntityIndexSource(index, list, wasSynced) {
  if (!index || !index.__spacefaceEntityIndexV1) return;
  if (wasSynced) markEntityIndexSourceSynced(index, list);
  else index._sourceLength = -1;
}

function markEntityIndexSourceSynced(index, list) {
  if (!index || !index.__spacefaceEntityIndexV1) return;
  index._sourceList = list;
  index._sourceLength = list.length;
}

// Mid-life ai/weapons attach without a spawn/despawn is rare. append/remove already keep
// aiShips/weaponShips correct for membership. Rebuilding every preStep was O(ships) on the
// quiet registry pole; catch up on a fixed cadence so a hot attach still lands within a few
// ticks without paying the walk 60 Hz. Exported so contract checks (check-gameplay-core)
// bound their wait by the real window instead of a stale constant.
export const VOLATILE_INDEX_PERIOD_TICKS = 8;

function refreshVolatileEntityIndex(index, stateOrTick = 0) {
  if (!index || !index.__spacefaceEntityIndexV1) return false;
  const state = stateOrTick && typeof stateOrTick === 'object' ? stateOrTick : null;
  const tick = state ? (state.tick | 0) : (Number.isInteger(stateOrTick) ? stateOrTick : Math.floor(Number(stateOrTick) || 0));
  if (index._volatileReady === true) {
    const period = VOLATILE_INDEX_PERIOD_TICKS;
    if (((tick % period) + period) % period !== 0) return false;
  }
  index.aiShips.length = 0;
  index.weaponShips.length = 0;
  const ships = index.ships;
  for (let i = 0; i < ships.length; i++) {
    const e = ships[i];
    if (!e || !e.alive || e.type !== 'ship') continue;
    if (e.data && e.data.ai) index.aiShips.push(e);
    if (e.data && e.data.weapons && e.data.weapons.length) index.weaponShips.push(e);
  }
  // Mid-life combatant / activity-slot attach shares this cadence. Refresh the
  // near-work always-awake cache here so stampNearWorkBudget stays a boolean
  // read on the quiet 60 Hz path (same staleness window as aiShips).
  const shipLike = index.shipLike;
  for (let i = 0; i < shipLike.length; i++) {
    refreshNearWorkAlwaysAwake(shipLike[i], state);
  }
  index._volatileReady = true;
  return true;
}

// A rehydrated body can be a bullet without a bound flight row.
function isBoundShotEntity(e) {
  return e?.type === 'projectile' && projectileStoreOf(e)?.boundSlot(e) >= 0;
}

function isMovableEntity(e) {
  switch (e.type) {
    case 'ship':
    case 'drone':
    case 'projectile':
    case 'pickup':
    case 'payload':
    case 'fx':
      return true;
    // PQ-011: a Mass Seed's Rapier body stays FIXED (physicsStatics), but the entity itself moves
    // kinematically during travel — and the spatial-hash STATIC layer caches positions by version,
    // so classing it static would leave it bucketed at its spawn point and unacquirable at its lock
    // point. Movable membership puts it in the incremental dynamic layer (rehash follows pos) and
    // earns prevPos snapshots so renderer interpolation doesn't judder the travel animation.
    case 'massSeed':
      return true;
    // Alien Ecology: fauna are kinematic (physicsBody:false, collides:false) but move every
    // tick — movable membership keeps their spatial bucket + prevPos interpolation honest.
    case 'fauna':
      return true;
    // PQ-205.02: kinematic drift bombs participate in the spatial-dynamic layer so the
    // projectile-sweep hash follows the capsule. Pose is still bomb-owned (physicsBody:false).
    case 'bomb':
      return true;
    default:
      // A shift can move one gold lamp between gates or after a moving echo.
      if (e.type === 'beacon' && e.data?.passageShift === true) return true;
      // A wreck stuck to a haul has no body of its own, and is carried every tick.
      if (e._haul) return true;
      // Wrecks and fracture chunks still follow the live physics authority so their
      // render interpolation snapshots stay current as the bodies move.
      return isDynamicPhysicsBodyEntity(e);
  }
}

export {
  ensureEntityIndex, appendEntityIndex, removeEntityIndex,
  removeEntitiesFromIndex, reconcileEntityIndexSource, entityIndexSourceSynced,
  settleEntityIndexSource, markEntityIndexSourceSynced, refreshVolatileEntityIndex,
  isMovableEntity,
};
