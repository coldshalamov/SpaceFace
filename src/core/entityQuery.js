// One entity query API: type lanes, tag lanes, and the order every old full-entity walk used.
//
// Systems that scan every entity to find a handful of their own ask here instead:
//   queryLane(state, 'stations', out)        members of a type-pure index lane
//   queryTypes(state, ['ship', 'drone'], out) members whose type is in the list (any type)
//   queryTagged(state, 'lawWitness', out)    members a registered tag predicate accepts
//   queryRoomSolid(state, solidId)           live owner of an arena placement
//   queryVersion(state, ['type:ship'])       latch key for caches over those sets
//
// Contract (what an exact conversion of a walk may rely on):
// - The set is the live members (alive !== false) the walk's predicate accepts. Dead bodies that
//   lifetimeSweep has not compacted yet are never returned: a rebuild drops them from the lanes,
//   so serving them would make the answer depend on when the index was last rebuilt. A converted
//   loop that did not skip dead entities is therefore NOT exact through this API.
// - order 'list' (the default) returns entityList order; order 'map' returns state.entities
//   (Map insertion) order. Pass the order the replaced loop iterated.
// - Every query is read-only on the index. When the index is not fresh (not ready, or the list
//   was swapped/pushed/spliced by a foreign mutator since core last synced it) the query answers
//   with the full filtered walk instead of repairing the index mid-tick: a rebuild re-orders every
//   lane, and lane readers later in the tick would see a different order than before. A cached
//   position/member that no longer matches the live list proves the index lost freshness: the
//   query falls back to the walk and marks the index unready so core reconciles it once on its
//   next write/step rather than serving an untracked lane.
// - Map order sees only entities core indexed (the lanes are built from entityList). An entity
//   that lives only in state.entities (feature facades) is not in a type lane; queryLane still
//   serves foreign lane pushes after the lane-type filter. SF_QUERY_VERIFY=1 reports any gap.
//
// Upkeep lives beside core's own list/Map writes (coreSystem calls the note* hooks): list
// positions on push and swap-pop, Map insertion sequences on set and delete. Foreign mutators are
// caught by validation — list[pos] === e for list order, a stamped-count vs Map size check plus
// entities.get(id) === e plus a stamped-object check for Map order — and the side tables re-derive
// in one pass. The tables are id-indexed Int32Array columns held per list / per Map in module scope:
// never on the entity (sealed shapes), never on the index (staged spawn publication copies and
// compares the index's own keys) and never on state.
//
// Known hole: one object deleted from state.entities and re-added (it moves to the end of Map
// order) with no map-order query in between keeps its old sequence. The size check catches every
// other foreign Map write; same-size value replacement is validated by member identity. The
// industrialDisasters worker facade now goes through the note* hooks, so it no longer takes
// the delete/re-add path.
//
// SF_QUERY_VERIFY=1: every query also runs the full walk and throws on any difference in set or
// order, and core audits every queryable lane, type and tag in both orders twice per tick.
//
// The module is a leaf (only livingWorldViews' pure version helper) so coreSystem can import the
// upkeep hooks without a cycle, and the data layout can move into the crowd core later: positions
// and sequences are integer columns keyed by entity id, lanes are flat member sets.

import { entityIndexLaneVersion } from '../world/livingWorldViews.js';
import { entityIndexMarked, entityIndexReady, setEntityIndexReadVerify } from './entityIndexRead.js';
import { FIXED_VERIFY, fixedWallMarks, visitFixedWallMarks } from './fixedWalls.js';

// ---------------------------------------------------------------------------------------------
// Verify switch

function readVerifyEnv() {
  const proc = typeof process !== 'undefined' ? process : null;
  return !!(proc && proc.env && proc.env.SF_QUERY_VERIFY === '1');
}
let verifyQueries = readVerifyEnv();

/** Tests and harnesses flip the walk cross-check without re-importing. */
export function setEntityQueryVerify(on) {
  verifyQueries = !!on;
  // The leaf's marker/ready/version assertion rides the same switch: a verify run must fail
  // loudly if the contract drifts, not silently fall back to the full entityList walk.
  setEntityIndexReadVerify(on);
}
export function entityQueryVerifyEnabled() { return verifyQueries; }

// ---------------------------------------------------------------------------------------------
// Queryable lanes. Only type-pure lanes are served: their walk predicate is a type test, so the
// answer is provable against the walk. Volatile lanes (aiShips/weaponShips refresh on a cadence)
// and data-keyed lanes (gates, dockStations, mineables, collidables, movables, physics/spatial
// tiers) are refused — a stale verdict there would be a silent divergence from the walk.

export const QUERY_LANE_TYPES = Object.freeze({
  ships: Object.freeze(['ship']),
  drones: Object.freeze(['drone']),
  shipLike: Object.freeze(['ship', 'drone']),
  projectiles: Object.freeze(['projectile']),
  pickups: Object.freeze(['pickup']),
  payloads: Object.freeze(['payload']),
  containers: Object.freeze(['container']),
  stations: Object.freeze(['station']),
  asteroids: Object.freeze(['asteroid']),
  wrecks: Object.freeze(['wreck']),
  fauna: Object.freeze(['fauna']),
  fx: Object.freeze(['fx']),
  mines: Object.freeze(['mine']),
  vectorMines: Object.freeze(['vectormine']),
  snares: Object.freeze(['masslineSnare']),
  charges: Object.freeze(['charge']),
  bombs: Object.freeze(['bomb']),
  statics: Object.freeze(['station', 'asteroid']),
  damageables: Object.freeze(['ship', 'drone', 'station', 'mine', 'massSeed', 'fieldEmitter', 'masslineSnareAnchor']),
});
export const QUERY_LANES = Object.freeze(Object.keys(QUERY_LANE_TYPES));

function typePredicate(types) {
  if (types.length === 1) {
    const t = types[0];
    return (e) => e.type === t;
  }
  if (types.length === 2) {
    const a = types[0], b = types[1];
    return (e) => e.type === a || e.type === b;
  }
  const set = new Set(types);
  return (e) => set.has(e.type);
}

const LANE_PREDICATES = Object.create(null);
for (const lane of QUERY_LANES) LANE_PREDICATES[lane] = typePredicate(QUERY_LANE_TYPES[lane]);

// ---------------------------------------------------------------------------------------------
// Version keys

const TYPE_KEYS = new Map();
/** laneVersions key bumped on every type-lane add/remove of `type`. */
export function typeVersionKey(type) {
  let key = TYPE_KEYS.get(type);
  if (key === undefined) { key = 'type:' + type; TYPE_KEYS.set(type, key); }
  return key;
}
/** laneVersions key bumped on every membership change of tag `tag`. */
export function tagVersionKey(tag) { return 'tag:' + tag; }

function bumpLane(index, key) {
  const laneVersions = index.laneVersions;
  if (laneVersions) laneVersions[key] = (laneVersions[key] || 0) + 1;
}

// ---------------------------------------------------------------------------------------------
// Type lanes (index.byType: type -> Set<entity>). Maintained by coreSystem's typed-lane append and
// removal, keyed on the type the entity was indexed under (its _indexType stamp), so a synced type
// flip re-keys it. A Map of Sets survives staged spawn publication (it captures Map/Set storage).

/**
 * Interned string key of an entity id: each numeric id mints its string once, not once per kill, contact
 * or lookup. Strings pass through. Never saved; the cache is bounded and simply refills.
 */
const ID_KEYS = new Map();
const ID_KEYS_MAX = 8192;
export function idKey(id) {
  if (typeof id === 'string') return id;
  let key = ID_KEYS.get(id);
  if (key === undefined) {
    if (ID_KEYS.size >= ID_KEYS_MAX) ID_KEYS.clear();
    key = String(id);
    ID_KEYS.set(id, key);
  }
  return key;
}

/** Called by coreSystem after an entity is appended to its typed lanes. */
export function addEntityTypeMember(index, e) {
  const byType = index.byType;
  if (!(byType instanceof Map)) return;
  const type = e.type;
  let set = byType.get(type);
  if (!set) { set = new Set(); byType.set(type, set); }
  if (set.has(e)) return;
  set.add(e);
  bumpLane(index, typeVersionKey(type));
}

/** Called by coreSystem when an entity leaves the typed lanes of `stampedType`. */
export function removeEntityTypeMember(index, e, stampedType) {
  const byType = index.byType;
  if (!(byType instanceof Map)) return;
  const set = byType.get(stampedType);
  if (set && set.delete(e)) bumpLane(index, typeVersionKey(stampedType));
}

// ---------------------------------------------------------------------------------------------
// Tag lanes (index.byTag: tag -> Set<entity>). A tag is a pure predicate over one entity,
// registered once per module (registerEntityTag at import). Spawn-literal markers are covered by
// the append; marker writes after spawn call syncEntityTags(state, e). A tag change bumps only
// laneVersions['tag:'+tag] — never version or classifiableVersion.

const TAGS = new Map();
const TAGS_BY_KEY = new Map();
const TAG_LIST = [];

/**
 * Register a tag lane. Idempotent for the same predicate; a second predicate under one name is a
 * programming error. Indexes built before registration backfill the tag on first use.
 */
export function registerEntityTag(tag, predicate) {
  if (typeof tag !== 'string' || tag.length === 0) throw new TypeError('registerEntityTag: tag must be a non-empty string');
  if (typeof predicate !== 'function') throw new TypeError(`registerEntityTag('${tag}'): predicate must be a function`);
  const prev = TAGS.get(tag);
  if (prev) {
    if (prev.predicate === predicate) return tag;
    throw new Error(`registerEntityTag: tag '${tag}' is already registered with a different predicate`);
  }
  const def = { tag, predicate, key: tagVersionKey(tag) };
  TAGS.set(tag, def);
  TAGS_BY_KEY.set(def.key, def);
  TAG_LIST.push(def);
  return tag;
}

export function registeredEntityTags() {
  return TAG_LIST.map((def) => def.tag);
}

/** Fresh tag-lane map for a new or cleared index: one empty Set per registered tag. */
export function seedEntityTagSets(index) {
  if (!(index.byTag instanceof Map)) index.byTag = new Map();
  else index.byTag.clear();
  for (let i = 0; i < TAG_LIST.length; i++) index.byTag.set(TAG_LIST[i].tag, new Set());
}

// Record only matching definitions. Most entities have none, so plain rounds
// pay no allocation. Removing a tagged body touches just its own lanes.
const ENTITY_TAGS = new WeakMap();
function rememberTag(e, def) {
  const tags = ENTITY_TAGS.get(e);
  if (!tags) ENTITY_TAGS.set(e, [def]);
  else if (!tags.includes(def)) tags.push(def);
}

export function appendEntityTags(index, e) {
  const byTag = index.byTag;
  if (!(byTag instanceof Map)) return;
  for (const def of TAG_LIST) {
    if (!def.predicate(e)) continue;
    const set = byTag.get(def.tag);
    if (!set) continue; // First use backfills a late registration.
    set.add(e);
    rememberTag(e, def);
    bumpLane(index, def.key);
  }
}

export function removeEntityTags(index, e) {
  const tags = ENTITY_TAGS.get(e);
  if (!tags) return;
  ENTITY_TAGS.delete(e);
  for (const def of tags) {
    if (index.byTag?.get(def.tag)?.delete(e)) bumpLane(index, def.key);
  }
}

/** Re-evaluate one body's memberships when its markers or type change. */
export function syncEntityTagsInIndex(index, e) {
  if (!entityIndexMarked(index) || !e || e.alive === false || e.id == null
      || !(index.byTag instanceof Map) || !index._indexedIds?.has(e.id)) return false;
  let changed = false;
  for (const def of TAG_LIST) {
    const set = index.byTag.get(def.tag);
    if (!set) continue;
    if (def.predicate(e)) {
      if (set.has(e)) continue;
      set.add(e);
      rememberTag(e, def);
    } else {
      if (!set.delete(e)) continue;
      const tags = ENTITY_TAGS.get(e);
      const at = tags?.indexOf(def);
      if (at >= 0) tags.splice(at, 1);
      if (!tags?.length) ENTITY_TAGS.delete(e);
    }
    bumpLane(index, def.key);
    changed = true;
  }
  return changed;
}

/** Marker writes after spawn: re-evaluate the entity's tags. Never touches version counters. */
export function syncEntityTags(state, e) {
  return syncEntityTagsInIndex(state && state.entityIndex, e);
}

// First use of a tag registered after this index was built: one list pass over the indexed live
// members. Only runs on a fresh index, so the list is exactly the indexed population.
function ensureTagSet(state, index, def) {
  const byTag = index.byTag;
  let set = byTag.get(def.tag);
  if (set) return set;
  set = new Set();
  const list = state.entityList;
  const ids = index._indexedIds;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e !== 'object' || e.alive === false || !ids.has(e.id) || !def.predicate(e)) continue;
    set.add(e);
    rememberTag(e, def);
  }
  byTag.set(def.tag, set);
  bumpLane(index, def.key);
  return set;
}

// ---------------------------------------------------------------------------------------------
// Id-indexed integer columns. Upkeep runs on every spawn and removal, so it must not allocate per
// entity: a WeakMap entry per fresh entity measured ~5% of a churn-heavy core tick (ephemeron
// growth plus GC), where an Int32Array slot write is free. Ids are small recycled integers; an id
// outside [0, ID_COLUMN_CAP) falls back to a Map. Every read is validated against the entity
// object itself, so a recycled id can never serve another occupant's value.

const ID_COLUMN_CAP = 1 << 22;

function makeIdColumn() {
  return { col: new Int32Array(1024), far: null };
}

function columnGet(c, id) {
  if (id >= 0 && id < ID_COLUMN_CAP && Number.isInteger(id)) return id < c.col.length ? c.col[id] : 0;
  if (c.far === null) return 0;
  const v = c.far.get(id);
  return v === undefined ? 0 : v;
}

function columnSet(c, id, v) {
  if (id >= 0 && id < ID_COLUMN_CAP && Number.isInteger(id)) {
    if (id >= c.col.length) {
      let n = c.col.length;
      while (n <= id) n *= 2;
      const grown = new Int32Array(n);
      grown.set(c.col);
      c.col = grown;
    }
    c.col[id] = v;
    return;
  }
  (c.far || (c.far = new Map())).set(id, v);
}

// ---------------------------------------------------------------------------------------------
// List positions: column[e.id] = position + 1 in the entityList it lives in (0 = unknown),
// validated per read with list[pos] === e. A member proven absent from the list after a full
// re-derive is marked -(laneEpoch + 1): every way it could re-enter the list (a foreign push
// changes the length, so core rebuilds the index and bumps laneEpoch) expires the mark.

const POS_BY_LIST = new WeakMap();
let lastPosList = null;
let lastPosColumn = null;

function listColumn(list) {
  if (list === lastPosList) return lastPosColumn;
  let c = POS_BY_LIST.get(list);
  if (!c) { c = makeIdColumn(); POS_BY_LIST.set(list, c); }
  lastPosList = list;
  lastPosColumn = c;
  return c;
}

/** core spawn / staged publish: e was pushed onto list. */
export function noteEntityListPush(list, e) {
  if (e && e.id != null) columnSet(listColumn(list), e.id, list.length);
}

/** core swap-pop: `removed` left slot i; the old last element (if any) now sits there. */
export function noteEntityListSwapPop(list, removed, i) {
  const c = listColumn(list);
  if (removed && removed.id != null) columnSet(c, removed.id, 0);
  if (i < list.length) {
    const moved = list[i];
    if (moved && moved.id != null) columnSet(c, moved.id, i + 1);
  }
}

/** A pending removal may have moved since the write. Validate the occupant
 * before using the cached position, just as the ordered gather does. */
export function entityListPosition(list, entity) {
  if (!Array.isArray(list) || !entity || typeof entity !== 'object') return -1;
  const i = columnGet(listColumn(list), entity.id) - 1;
  if (i >= 0 && list[i] === entity) return i;
  // Foreign insertions and splices bypass the normal push and swap-pop hooks.
  return list.indexOf(entity);
}

function rebuildListPositions(list) {
  const c = listColumn(list);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e && typeof e === 'object' && e.id != null) columnSet(c, e.id, i + 1);
  }
}
/** Core reconcile recomputes the cached list positions once after rebuilding its lanes. */
export function syncEntityListPositions(list) {
  if (Array.isArray(list)) rebuildListPositions(list);
}

// ---------------------------------------------------------------------------------------------
// Map insertion sequences: per entities Map, column[e.id] = sequence (0 = unstamped) plus the
// object it was stamped for, so a different object under a recycled id reads as unstamped. The
// stamped count (`size`) equals entities.size while only core writes the Map.

const SEQ_BY_MAP = new WeakMap();
let lastSeqMap = null;
let lastSeqMeta = null;
const SEQ_LIMIT = 2 ** 30;
const KEY_SPAN = 2 ** 21;
// Occupants that recently left a core-written Map, so a holder of per-body records can ask
// whether any of ITS bodies went instead of re-reading every one of them. A reader further
// behind than the ring, or behind an unexplained change, is told "yes".
const GONE_CAP = 256;

function peekMapMeta(entities) {
  if (entities === lastSeqMap) return lastSeqMeta;
  const meta = SEQ_BY_MAP.get(entities) || null;
  if (meta) { lastSeqMap = entities; lastSeqMeta = meta; }
  return meta;
}

function newMapMeta() {
  return { seq: makeIdColumn(), owner: [], farOwner: null, size: 0, next: 0, gone: [], removed: 0 };
}

function noteGone(meta, e) { meta.gone[meta.removed++ % GONE_CAP] = e; }
function noteAnyGone(meta) { meta.removed += GONE_CAP + 1; }

/** Where this Map's removals stand, or -1 when something other than core changed it. */
export function entityRemovalCursor(entities) {
  const meta = peekMapMeta(entities);
  return meta && meta.size === entities.size ? meta.removed : -1;
}

/** Whether an occupant `test` accepts may have left since `cursor` (from entityRemovalCursor). */
export function someEntityRemovedSince(entities, cursor, test) {
  const meta = peekMapMeta(entities);
  if (!meta || !(meta.removed - cursor <= GONE_CAP)) return true;
  for (let i = cursor; i < meta.removed; i++) if (test(meta.gone[i % GONE_CAP])) return true;
  return false;
}

function stampSequence(meta, e, seq) {
  const id = e.id;
  columnSet(meta.seq, id, seq);
  if (id >= 0 && id < ID_COLUMN_CAP && Number.isInteger(id)) meta.owner[id] = e;
  else (meta.farOwner || (meta.farOwner = new Map())).set(id, e);
}

function sequenceOf(meta, e) {
  const id = e.id;
  const owner = id >= 0 && id < ID_COLUMN_CAP && Number.isInteger(id)
    ? meta.owner[id]
    : (meta.farOwner ? meta.farOwner.get(id) : undefined);
  return owner === e ? columnGet(meta.seq, id) : 0;
}

/** core Map set. hadKey: the id was already present (value replaced in place). */
export function noteEntityMapAdd(entities, e, hadKey) {
  let meta = peekMapMeta(entities);
  if (!meta) {
    // First spawn on a fresh state: the Map held nothing before this set, so its
    // insertion sequence starts at this entity with no roster scan needed.
    if (!(entities instanceof Map) || entities.size !== 1
        || !e || e.id == null || entities.get(e.id) !== e) return;
    meta = newMapMeta();
    SEQ_BY_MAP.set(entities, meta);
    lastSeqMap = entities;
    lastSeqMeta = meta;
  } else if (!hadKey && entities.size === 1 && meta.size !== 0) {
    // The Map was cleared behind core's back and is filling again.
    meta.size = 0;
    noteAnyGone(meta);
  }
  if (hadKey) {
    const id = e && e.id;
    if (id != null && meta.owner[id] === e) return;
    if (id != null && meta.owner[id] !== undefined) noteGone(meta, meta.owner[id]);
    else noteAnyGone(meta);
    // Replacing a value for an existing key keeps the key's Map insertion position.
    const seq = id != null ? columnGet(meta.seq, id) : 0;
    if (seq > 0) { stampSequence(meta, e, seq); return; }
    meta.size = -1;
    return;
  }
  meta.size++;
  if (e && e.id != null) stampSequence(meta, e, ++meta.next);
}

/** core Map delete. deleted: Map.prototype.delete's result. */
export function noteEntityMapDelete(entities, e, deleted) {
  const meta = peekMapMeta(entities);
  if (!meta) return;
  if (deleted) { meta.size--; noteGone(meta, e); }
  const id = e && e.id;
  if (id >= 0 && id < ID_COLUMN_CAP && Number.isInteger(id) && meta.owner[id] === e) {
    meta.owner[id] = undefined;
    columnSet(meta.seq, id, 0);
  }
}

function restampMapSequences(entities) {
  let meta = SEQ_BY_MAP.get(entities);
  if (!meta) {
    meta = newMapMeta();
    SEQ_BY_MAP.set(entities, meta);
  }
  // A restamp means the Map was not followed entry by entry.
  noteAnyGone(meta);
  let next = 0;
  for (const e of entities.values()) {
    if (e && typeof e === 'object' && e.id != null) stampSequence(meta, e, ++next);
  }
  meta.size = entities.size;
  meta.next = next;
  lastSeqMap = entities;
  lastSeqMeta = meta;
  return meta;
}

// ---------------------------------------------------------------------------------------------
// Freshness — the same test core's reconcileEntityIndexSource applies, read-only.

export function entityIndexFresh(state) {
  const index = state && state.entityIndex;
  const list = state && state.entityList;
  return !!(entityIndexReady(state)
    && Array.isArray(list) && index._sourceList === list && index._sourceLength === list.length
    && index.byType instanceof Map && index.byTag instanceof Map && index._indexedIds instanceof Set);
}

// ---------------------------------------------------------------------------------------------
// The walk: the oracle every query answers equal to. Reads only entityList or state.entities.

const ORDER_LIST = 0;
const ORDER_MAP = 1;

function readOrder(order) {
  if (order == null || order === 'list') return ORDER_LIST;
  if (order === 'map') return ORDER_MAP;
  if (typeof order === 'object') return readOrder(order.order);
  throw new TypeError(`entity query order must be 'list' or 'map', got ${String(order)}`);
}

// Full entity-list/map walks since load: the sim budget gate (fh2-engine-sim-10) reads the delta per tick.
let entityListWalks = 0;
export function entityListWalkCount() { return entityListWalks; }

function walkInto(state, mode, pred, out) {
  entityListWalks++;
  out.length = 0;
  if (mode === ORDER_MAP) {
    const entities = state && state.entities;
    if (!entities || typeof entities.values !== 'function') return out;
    // A map-order answer served from the walk still re-derives stale sequences: a foreign
    // delete observed here must not survive into a later re-add that restores the size.
    if (entities instanceof Map) {
      const meta = peekMapMeta(entities);
      if (meta && meta.size !== entities.size) restampMapSequences(entities);
    }
    for (const e of entities.values()) {
      if (e && typeof e === 'object' && e.alive !== false && pred(e)) out.push(e);
    }
    return out;
  }
  const list = state && state.entityList;
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e && typeof e === 'object' && e.alive !== false && pred(e)) out.push(e);
  }
  return out;
}

/** The full filtered walk a query must equal (tests and the verify mode share it). */
export function walkEntityQuery(state, predicate, out = [], order = 'list') {
  return walkInto(state, readOrder(order), predicate, out);
}

const verifyScratch = [];
function verifyAgainstWalk(state, mode, pred, got, label) {
  const want = walkInto(state, mode, pred, verifyScratch);
  let bad = want.length !== got.length;
  let at = -1;
  for (let i = 0; !bad && i < want.length; i++) {
    if (want[i] !== got[i]) { bad = true; at = i; }
  }
  if (!bad) { want.length = 0; return; }
  const describe = (rows) => rows.slice(0, 12).map((e) => `${e && e.type}#${e && e.id}`).join(',');
  const msg = `entity query mismatch: ${label} order=${mode === ORDER_MAP ? 'map' : 'list'} `
    + `tick=${state && state.tick} query=${got.length} walk=${want.length}`
    + (at >= 0 ? ` firstDiff=${at} (${describe([got[at]])} vs ${describe([want[at]])})` : '')
    + ` query=[${describe(got)}] walk=[${describe(want)}]`;
  want.length = 0;
  throw new Error(msg);
}

// ---------------------------------------------------------------------------------------------
// Ordered gather over member sources (arrays or Sets). Returns false when the cached order can no
// longer describe the live list/Map, so the caller falls back to the full walk (never a partial
// lane answer). Healthy states answer from the cached position/sequence columns with no scan.

let posScratch = new Int32Array(256);
let keyScratch = new Float64Array(256);
const candScratch = [];
// keyScratch/candScratch are module scratch: predicates must not re-enter a gather mid-collect.
// Map sortedness is not shared scratch — collectSequences returns it packed with the count.

function growInt32(a) { const b = new Int32Array(a.length * 2); b.set(a); return b; }
function growFloat64(a) { const b = new Float64Array(a.length * 2); b.set(a); return b; }

function gatherListOrder(state, sources, pred, out) {
  const list = state.entityList;
  const c = listColumn(list);
  let n = 0;
  // Sortedness is tracked over the accepted positions as they are collected, so the
  // already-ordered single-lane pass pays no second scan of the scratch before output.
  let sorted = true;
  let prevPos = -1;
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (!src) continue;
    for (const e of src) {
      if (!e || typeof e !== 'object' || e.alive === false || !pred(e)) continue;
      const v = columnGet(c, e.id);
      if (v <= 0 || list[v - 1] !== e) return false;
      const p = v - 1;
      if (p < prevPos) sorted = false;
      prevPos = p;
      if (n === posScratch.length) posScratch = growInt32(posScratch);
      posScratch[n++] = p;
    }
  }
  if (!sorted) posScratch.subarray(0, n).sort();
  let last = -1;
  for (let k = 0; k < n; k++) {
    const p = posScratch[k];
    if (p === last) continue;
    last = p;
    out.push(list[p]);
  }
  return true;
}

// Returns (count << 1) | unsortedBit (1 on a seq drop; count <= KEY_SPAN by the guard below, so
// the shift cannot overflow). -1 asks for one restamp; -2 means a lane member left the Map
// (fall back to the walk). Sortedness rides the return, so a nested gather in pred cannot flip it.
function collectSequences(entities, meta, sources, pred, final, dead) {
  let n = 0;
  let prevSeq = 0;
  let sorted = true;
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (!src) continue;
    for (const e of src) {
      if (!e || typeof e !== 'object' || (!dead && e.alive === false) || !pred(e)) continue;
      if (entities.get(e.id) !== e) return -2;
      const seq = sequenceOf(meta, e);
      if (seq <= 0) {
        if (!final) return -1;
        return -2;
      }
      if (n >= KEY_SPAN) return -2;
      // Packed keys increase exactly when seq is non-decreasing: consecutive stored
      // candidates differ in collect index by one (both < KEY_SPAN), so a seq rise of
      // one or more outweighs the index step and a seq drop reverses it. Recording
      // that here saves gatherMapOrder its second scan of keyScratch.
      if (seq < prevSeq) sorted = false;
      prevSeq = seq;
      if (n === keyScratch.length) keyScratch = growFloat64(keyScratch);
      keyScratch[n] = seq * KEY_SPAN + n;
      candScratch[n] = e;
      n++;
    }
  }
  return (n << 1) | (sorted ? 0 : 1);
}

function gatherMapOrder(state, sources, pred, out, dead = false) {
  const entities = state.entities;
  if (!(entities instanceof Map)) return false;
  let meta = peekMapMeta(entities);
  let restamped = false;
  if (!meta || meta.size !== entities.size || meta.next >= SEQ_LIMIT) {
    meta = restampMapSequences(entities);
    restamped = true;
  }
  // A Map-size mismatch against the indexed ids means the Map gained or lost a key the lanes
  // never saw: restamping keeps the sequence state honest, and the walk answers this call.
  const indexed = state.entityIndex && state.entityIndex._indexedIds;
  if (indexed instanceof Set && entities.size !== indexed.size) return false;
  let n = collectSequences(entities, meta, sources, pred, restamped, dead);
  if (n === -1) {
    meta = restampMapSequences(entities);
    n = collectSequences(entities, meta, sources, pred, true, dead);
  }
  if (n < 0) {
    candScratch.length = 0;
    return false;
  }
  const sorted = (n & 1) === 0;
  n >>= 1;
  // Packed keys are unique (the collect index breaks seq ties), so equal-seq
  // duplicates still increase; a non-decreasing prefix is already in seq order
  // and dedupe below keeps the same first occurrence the sort would have kept.
  // collectSequences returned exactly that monotonicity packed with the count.
  if (!sorted) keyScratch.subarray(0, n).sort();
  let lastSeq = -1;
  for (let k = 0; k < n; k++) {
    const key = keyScratch[k];
    const seq = Math.floor(key / KEY_SPAN);
    const at = key - seq * KEY_SPAN;
    if (seq !== lastSeq) out.push(candScratch[at]);
    lastSeq = seq;
  }
  for (let k = 0; k < n; k++) candScratch[k] = null;
  return true;
}

function gather(state, mode, sources, pred, out) {
  out.length = 0;
  return mode === ORDER_MAP
    ? gatherMapOrder(state, sources, pred, out)
    : gatherListOrder(state, sources, pred, out);
}

// A failed gather proved the lane no longer describes a live list/Map mutation core never saw.
// Mark the index unready so direct lane readers fall back and the next reconcile rebuilds once.
function markIndexListStale(state) {
  const index = state && state.entityIndex;
  if (!entityIndexMarked(index)) return;
  index.ready = false;
  index._sourceLength = -1;
}

// Only used on the slow path after a Map-order gather failed: does any queried lane member no
// longer sit at its cached list position? Then the failure is list staleness, not a Map-only edit.
function sourcesListSynced(state, sources) {
  const list = state.entityList;
  if (!Array.isArray(list)) return false;
  const c = listColumn(list);
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (!src) continue;
    for (const e of src) {
      if (!e || typeof e !== 'object' || e.alive === false) continue;
      const v = columnGet(c, e.id);
      if (v <= 0 || list[v - 1] !== e) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Public queries

const sourceScratch = [];

/** Live members of a type-pure index lane (see QUERY_LANE_TYPES), in list or Map order. */
function gatherMatches(state, mode, sources, pred, out) {
  if (gather(state, mode, sources, pred, out)) return true;
  if (mode !== ORDER_MAP || !sourcesListSynced(state, sources)) markIndexListStale(state);
  return false;
}

// Spatial and other bounded indexes can supply candidates in a different order
// from the Map. Reuse its insertion stamps and the same stale-index fallback.
export function queryMapCandidates(state, candidates, predicate, out) {
  if (!candidates) return walkInto(state, ORDER_MAP, predicate, out);
  sourceScratch.push(candidates);
  const served = gatherMatches(state, ORDER_MAP, sourceScratch, predicate, out);
  sourceScratch.length = 0;
  if (!served) return walkInto(state, ORDER_MAP, predicate, out);
  if (verifyQueries) verifyAgainstWalk(state, ORDER_MAP, predicate, out, 'queryMapCandidates');
  return out;
}

export function queryLane(state, lane, out = [], order) {
  const pred = LANE_PREDICATES[lane];
  if (!pred) {
    throw new Error(`queryLane: '${lane}' is not a queryable lane (served: ${QUERY_LANES.join(', ')})`);
  }
  const mode = readOrder(order);
  if (!entityIndexFresh(state)) return walkInto(state, mode, pred, out);
  const members = state.entityIndex[lane];
  if (!Array.isArray(members)) return walkInto(state, mode, pred, out);
  sourceScratch.length = 0;
  sourceScratch.push(members);
  const served = gatherMatches(state, mode, sourceScratch, pred, out);
  sourceScratch.length = 0;
  if (!served) return walkInto(state, mode, pred, out);
  if (verifyQueries) verifyAgainstWalk(state, mode, pred, out, `queryLane(${lane})`);
  return out;
}

const typePredicates = new Map();
function predicateForTypes(types) {
  if (types.length === 1) {
    let pred = typePredicates.get(types[0]);
    if (!pred) { pred = typePredicate(types); typePredicates.set(types[0], pred); }
    return pred;
  }
  return typePredicate(types);
}

const singleType = [null];
/** Live entities whose type is in `types` (a type string or an array), in list or Map order. */
export function queryTypes(state, types, out = [], order) {
  let list = types;
  if (typeof types === 'string') { singleType[0] = types; list = singleType; }
  else if (!Array.isArray(types) || types.length === 0) throw new TypeError('queryTypes: types must be a type string or a non-empty array');
  const pred = predicateForTypes(list);
  const mode = readOrder(order);
  if (!entityIndexFresh(state)) { walkInto(state, mode, pred, out); singleType[0] = null; return out; }
  const byType = state.entityIndex.byType;
  sourceScratch.length = 0;
  for (let i = 0; i < list.length; i++) {
    const set = byType.get(list[i]);
    if (set) sourceScratch.push(set);
  }
  const served = gatherMatches(state, mode, sourceScratch, pred, out);
  sourceScratch.length = 0;
  if (!served) { walkInto(state, mode, pred, out); singleType[0] = null; return out; }
  if (verifyQueries) verifyAgainstWalk(state, mode, pred, out, `queryTypes(${list.join('|')})`);
  singleType[0] = null;
  return out;
}

// A type lane can supplement a tag whose other members are authored
// dynamically (for example hull allegiance). Gather once, in scene order,
// deduplicating bodies that qualify through both sources.
function taggedOrLane(def, lane) {
  const belongs = LANE_PREDICATES[lane];
  if (!belongs) throw new Error(`queryTagged: '${lane}' is not a queryable lane`);
  const predicates = def.unions ||= Object.create(null);
  return predicates[lane] ||= e => belongs(e) || def.predicate(e);
}

/** Live tagged entities and optionally one entire lane, in list or Map order. */
export function queryTagged(state, tag, out = [], order, lane = null) {
  const def = TAGS.get(tag);
  if (!def) throw new Error(`queryTagged: tag '${tag}' is not registered`);
  const mode = readOrder(order);
  const pred = lane == null ? def.predicate : taggedOrLane(def, lane);
  if (!entityIndexFresh(state)) return walkInto(state, mode, pred, out);
  const index = state.entityIndex;
  if (lane != null && !Array.isArray(index[lane])) return walkInto(state, mode, pred, out);
  sourceScratch.length = 0;
  if (lane != null) sourceScratch.push(index[lane]);
  sourceScratch.push(ensureTagSet(state, index, def));
  const served = gatherMatches(state, mode, sourceScratch, pred, out);
  sourceScratch.length = 0;
  if (!served) return walkInto(state, mode, pred, out);
  if (verifyQueries) verifyAgainstWalk(state, mode, pred, out, `queryTagged(${tag})`);
  return out;
}

const singleKey = [null];
/**
 * Latch key over laneVersions keys (lane names such as 'stations', typeVersionKey(type),
 * tagVersionKey(tag)), folded with the clear epoch. -1 when the index is not fresh: a caller must
 * never treat -1 as "unchanged".
 */
export function queryVersion(state, keys) {
  if (!entityIndexFresh(state)) return -1;
  let list = keys;
  if (typeof keys === 'string') { singleKey[0] = keys; list = singleKey; }
  const index = state.entityIndex;
  for (let i = 0; i < list.length; i++) {
    const key = list[i];
    if (typeof key === 'string' && key.startsWith('tag:')) {
      const def = TAGS_BY_KEY.get(key);
      if (def) ensureTagSet(state, index, def);
    }
  }
  const v = entityIndexLaneVersion(state, list);
  singleKey[0] = null;
  return v;
}

// ---------------------------------------------------------------------------------------------
// Verify-mode audit: core calls this twice per tick when SF_QUERY_VERIFY=1. Every served lane,
// every type present and every tag, in both orders, against the walk.

const auditOut = [];
export function auditEntityQueries(state) {
  if (!verifyQueries || !entityIndexFresh(state)) return;
  for (let o = 0; o < 2; o++) {
    const order = o === 0 ? 'list' : 'map';
    for (let i = 0; i < QUERY_LANES.length; i++) queryLane(state, QUERY_LANES[i], auditOut, order);
    for (const type of state.entityIndex.byType.keys()) queryTypes(state, type, auditOut, order);
    for (let i = 0; i < TAG_LIST.length; i++) queryTagged(state, TAG_LIST[i].tag, auditOut, order);
  }
  auditOut.length = 0;
}

function liveRoomOwner(entities, e, solidId) {
  return e && e.alive !== false && e.data?.roomSolidId === solidId && entities.get(e.id) === e;
}

/**
 * A hall placement remains occupied across type/physics changes, including a
 * movable shutter. A dead or recycled numeric id cannot reserve its old key.
 * Use the original list-order tie break if a restored room contains duplicates.
 */
export function queryRoomSolid(state, solidId) {
  const entities = state?.entities;
  if (solidId == null || typeof entities?.get !== 'function') return null;
  const owners = state.entityIndex?.byRoomSolidId;
  if (owners instanceof Map && entityIndexFresh(state)) {
    const owner = owners.get(solidId);
    if (!(owner instanceof Set)) return liveRoomOwner(entities, owner, solidId) ? owner : null;
    const ordered = [];
    if (gatherListOrder(state, [owner], e => liveRoomOwner(entities, e, solidId), ordered)) return ordered[0] ?? null;
    markIndexListStale(state);
  }
  // Unindexed harnesses and the interval before a replaced list is reconciled.
  const source = Array.isArray(state.entityList) ? state.entityList : entities.values?.();
  if (!source) return null;
  entityListWalks++;
  for (const e of source) if (liveRoomOwner(entities, e, solidId)) return e;
  return null;
}

// ---------------------------------------------------------------------------------------------
// The combat roster: an active set, not a walk. Combat's per-tick pass (statuses, heat, response,
// actions) only has work on bodies that fight: ships, drones, wrecks (a wreck is a tether anchor
// with a book) and real stations. A room's fixed solids are typed `station` for collision and
// material rules (301 of 407 mean entities at swarm12) but never carry a status, heat or action;
// inert walls get a combat record only on actual damage via ensureCombatant. The tag
// follows the entity's CURRENT type: a type flip goes through setEntityType, which re-keys the
// type lanes and re-evaluates this tag in one place.

export function isFixedRoomSolid(e) {
  const d = e?.data;
  return e?.type === 'station' && !!(d && d.roomOwner && d.roomDynamic !== true);
}

// Only these inert placements can share a fixed native body. A repair
// still needs its own impact owner until it breaks into salvage.
export function isFixedRoomWall(entity) {
  const d = entity.data;
  return entity.type === 'station' && d?.roomSolidId != null && d.roomDynamic === false
    && (d.foundryHallPiece || d.levelSolidBox) && (d.roomKind === 'plate' || d.roomKind === 'block')
    && !d.foundryBreach && !d.propRole && !d.masslineTetherable && !d.dockable;
}

// A room's steel, its shutters included, is born steel and leaves by dying. Nothing in it drives, fights or flies.
const isRoomSteel = (e) => e.type === 'station' && e.data?.roomSolidId != null && e.data.roomDynamic === false;
/**
 * Everything but a room's steel and the shots, which have a lane of their own: a tag would cost every bullet
 * an allocation at birth. Dead bodies stay until core removes them.
 */
export const LOOSE_TAG = registerEntityTag('loose', (e) => e.type !== 'projectile' && !isRoomSteel(e));

const NEAR_KEEP_WU = 128, NEAR_SPRING_WU = 4; // a struck panel springs 3 WU without another mark

/**
 * Stations whose disc may touch a box, in lane order: every loose one, and the room's steel nearby. A few too many,
 * never one too few, so the caller still measures. `keeps` is the caller's own WeakMap. Null without a fresh index.
 */
export function stationsNear(keeps, state, minX, minZ, maxX, maxZ) {
  const version = queryVersion(state, 'stations');
  if (version === -1) return null;
  const index = state.entityIndex, marks = fixedWallMarks();
  let kept = keeps.get(index);
  let ready = kept?.version === version && minX >= kept.minX && maxX <= kept.maxX && minZ >= kept.minZ && maxZ <= kept.maxZ;
  if (ready && kept.marks !== marks) {
    // A marked wall that is already here costs nothing. One that came near makes the list again.
    ready = visitFixedWallMarks(kept.marks, (e) => { ready &&= kept.rows.includes(e) || !mayTouch(kept, e); }) && ready;
    kept.marks = marks;
  }
  if (!ready) {
    kept = { version, marks, rows: [], minX: minX - NEAR_KEEP_WU, minZ: minZ - NEAR_KEEP_WU,
      maxX: maxX + NEAR_KEEP_WU, maxZ: maxZ + NEAR_KEEP_WU };
    for (const e of index.stations) if (!isRoomSteel(e) || mayTouch(kept, e)) kept.rows.push(e);
    keeps.set(index, kept);
  }
  if (FIXED_VERIFY) {
    const box = { minX, minZ, maxX, maxZ };
    const missed = index.stations.find((e) => mayTouch(box, e, 0) && !kept.rows.includes(e));
    if (missed) throw new Error(`[SF_FIXED_VERIFY] stations near, tick ${state.tick}: ${missed.id} is not among them`);
  }
  return kept.rows;
}

function mayTouch(box, e, spare = NEAR_SPRING_WU) {
  const r = Math.max(e.radius || 0, e.physicsBody?.radius || 0, 8) + spare, pos = e.pos;
  return !!pos && pos.x + r >= box.minX && pos.x - r <= box.maxX && pos.z + r >= box.minZ && pos.z - r <= box.maxZ;
}

/** Everything in Map order that `pred` accepts, dead bodies included, from the loose bodies, the shots and `stations`. */
export function queryLooseAndStations(state, stations, pred, out) {
  out.length = 0;
  if (!stations || !gatherMapOrder(state, [queryTagMembers(state, LOOSE_TAG), state.entityIndex.byType.get('projectile'), stations], pred, out, true)) {
    out.length = 0;
    for (const e of state.entities.values()) if (e && pred(e)) out.push(e);
  } else if (FIXED_VERIFY || verifyQueries) {
    const all = [];
    for (const e of state.entities.values()) if (e && pred(e)) all.push(e);
    const at = all.findIndex((e, i) => out[i] !== e);
    if (at >= 0 || all.length !== out.length) {
      throw new Error(`[SF_FIXED_VERIFY] loose and stations, tick ${state.tick}: ${out.length} found, ${all.length} there, first difference ${all[at]?.id}`);
    }
  }
  return out;
}

export function needsRoomPose(entity) {
  // The assembled room already supplies the transforms of its invisible
  // collision proxies. Moving machinery and repairs keep their own rows.
  return !entity._noMesh || !isFixedRoomWall(entity) || entity.physicsBody?.dynamic !== false;
}

export function isCombatRosterMember(e) {
  const type = e.type;
  return type === 'ship' || type === 'drone' || type === 'wreck'
    || (type === 'station' && !isFixedRoomSolid(e));
}

export const COMBAT_ACTIVE_TAG = registerEntityTag('combatActive', isCombatRosterMember);

/**
 * Detonator darts: hulls whose spawn data carries a proximity fuse (impulseCharges owns the pop).
 * The fuse tick reads this census instead of walking every ship-like hull each tick to find the
 * (usually zero) armed darts. The marker is written only in spawn-spec data literals, so the
 * core's append-time tag evaluation (and the index rebuild on save load) keeps the lane exact.
 */
function isProximityHull(e) {
  return e && (e.type === 'ship' || e.type === 'drone');
}

function isDetonatorDart(e) {
  return !!(isProximityHull(e) && e.data?.detonator);
}

export const DETONATOR_TAG = registerEntityTag('detonator', isDetonatorDart);

/** Read-only tag members in the same append/removal order as the ship-like lane. */
export function queryTagMembers(state, tag, scratch) {
  if (!entityIndexFresh(state)) return queryTagged(state, tag, scratch);
  return ensureTagSet(state, state.entityIndex, TAGS.get(tag));
}

const uncoveredProximityHulls = new WeakMap();
const recentProximityHulls = new WeakMap();

/** Both ordnance owners run before physics syncs new hulls into the spatial hash. */
export function watchProximityHullSpawns(state, bus) {
  if (!state || !bus?.on || recentProximityHulls.get(state)?.bus === bus) return;
  const recent = { bus, list: null, byTick: new Map() };
  recentProximityHulls.set(state, recent);
  bus.on('entity:spawned', ({ entity }) => {
    if (!isProximityHull(entity)) return;
    if (recent.list !== state.entityList) {
      recent.byTick.clear();
      recent.list = state.entityList;
    }
    const tick = state.tick;
    let batch = recent.byTick.get(tick);
    if (!batch) {
      for (const stamp of recent.byTick.keys()) {
        if (stamp < tick - 1 || stamp > tick) recent.byTick.delete(stamp);
      }
      recent.byTick.set(tick, batch = []);
    }
    batch.push(entity);
  });
}

/** Add the live hulls the collider gather cannot see, without scanning the ship-like lane. */
export function appendProximityHullSupplements(state, out, partitionEpoch, collisionEpoch) {
  const version = queryVersion(state, 'shipLike');
  const index = state.entityIndex;
  const staticVersion = index?.physicsStaticVersion;
  let uncovered = uncoveredProximityHulls.get(state);
  if (!uncovered) {
    uncovered = { hulls: [] };
    uncoveredProximityHulls.set(state, uncovered);
  }
  if (uncovered.index !== index || version < 0 || uncovered.version !== version
    || uncovered.partitionEpoch !== partitionEpoch || uncovered.collisionEpoch !== collisionEpoch
    || uncovered.staticVersion !== staticVersion) {
    uncovered.index = index;
    uncovered.version = version;
    uncovered.partitionEpoch = partitionEpoch;
    uncovered.collisionEpoch = collisionEpoch;
    uncovered.staticVersion = staticVersion;
    uncovered.hulls.length = 0;
    const shipLike = version >= 0 ? index.shipLike : state.entityList || [];
    for (const e of shipLike) {
      if (isProximityHull(e) && (!e.collides || (e._physicsPartition !== 1 && e._physicsPartition !== 2))) {
        uncovered.hulls.push(e);
      }
    }
  }
  // The first live supplement is checked against the caller's prefix directly.
  // Only when a second live supplement in this same gather needs checking is a
  // membership Set seeded (once, from the current out, so it includes that
  // first addition); every remaining candidate in both sources then tests and
  // adds by object identity in O(1). No live candidate allocates or scans out,
  // and the Set is local: a reused out with a different prefix re-seeds next
  // gather. The caller's prefix is never deduped or reordered.
  let membership = null;
  let liveChecked = 0;
  for (const e of uncovered.hulls) {
    if (!e.alive) continue;
    if (liveChecked === 0) {
      liveChecked = 1;
      if (!out.includes(e)) out.push(e);
    } else {
      if (!membership) membership = new Set(out);
      if (!membership.has(e)) {
        membership.add(e);
        out.push(e);
      }
    }
  }
  const recent = recentProximityHulls.get(state);
  if (!recent || recent.list !== state.entityList) return;
  // A hull spawned after last tick's physics pass also misses the current gather.
  for (const [tick, batch] of recent.byTick) {
    if (tick < state.tick - 1 || tick > state.tick) {
      recent.byTick.delete(tick);
      continue;
    }
    for (const e of batch) {
      if (!e.alive || state.entities.get(e.id) !== e) continue;
      if (liveChecked === 0) {
        liveChecked = 1;
        if (!out.includes(e)) out.push(e);
      } else {
        if (!membership) membership = new Set(out);
        if (!membership.has(e)) {
          membership.add(e);
          out.push(e);
        }
      }
    }
  }
}

/**
 * Combatants that need per-tick combat work, in insertion order for the kernel to sort by id.
 * A stale index falls back to the same predicate over the live list.
 */
export function activeCombatants(state, out = []) {
  if (!entityIndexFresh(state)) return walkInto(state, ORDER_LIST, isCombatRosterMember, out);
  out.length = 0;
  const set = ensureTagSet(state, state.entityIndex, TAGS.get(COMBAT_ACTIVE_TAG));
  for (const e of set) {
    if (e.alive !== false) out.push(e);
  }
  return out;
}

const typeChangeListeners = new WeakMap();

/** Combat rebuilds its runtime using the catalog that owns this simulation. */
export function bindEntityTypeChange(state, listener) {
  if (listener) typeChangeListeners.set(state, listener);
  else typeChangeListeners.delete(state);
}

let typeLaneSync = null;
/** coreSystem binds its type-lane re-key here (entityQuery stays a leaf with no core import). */
export function bindTypeLaneSync(fn) { typeLaneSync = fn; }

/**
 * The one way to change a live entity's type after spawn (ship to wreck, anomaly to wreck). Re-keys
 * the type lanes and re-evaluates every tag lane, so the combat roster, the archive tag and every
 * type reader follow the flip at once. Never write `entity.type =` on an indexed entity directly.
 */
export function setEntityType(state, e, type) {
  if (!e) return e;
  const previousType = e.type;
  e.type = type;
  // Far encounter rows can share a numeric id with a different live body.
  if (e.alive === false || state?.entities?.get?.(e.id) !== e) return e;
  const index = state.entityIndex;
  if (typeLaneSync && e._indexType !== type) typeLaneSync(index, e, state);
  else syncEntityTagsInIndex(index, e);
  if (previousType !== type) typeChangeListeners.get(state)?.(e, isCombatRosterMember(e));
  return e;
}

/**
 * Which of a table's keys `object` carries, as one bit mask. One room's `data` bags have about
 * a hundred shapes, so V8 answers "no such field" the slow way, per probe per body per step.
 * Walking the keys a bag does have costs less than asking for the ones it lacks. Only enumerable
 * keys count: every key a gate names must be an ordinary field.
 */
export function keyBits(object, table) {
  let bits = 0;
  for (const key in object) bits |= table.get(key) | 0;
  return bits;
}
