// The archetype name table: the one integer <-> cooked-key naming shared by the simulation
// worker (which writes each body's archetype id into render-table column ARCHETYPE at publish)
// and the renderer (which reads it back to the cooked record it must draw). Pure data and pure
// functions: no Three.js, no DOM, so both realms load this module as-is.
//
// Index space: 0 is the unnamed sentinel (a body this table cannot name yet; the renderer keeps
// its existing draw path for it). Indices 1..N are the sorted union of every record key in the
// cooked tables the release cook emits (assets/cooked/archetypes.*.json, named by
// assets/cooked/archetypes.index.json; see scripts/build-archetype-table.mjs). Sorted order is
// the whole contract: it is stable across levels and rebuilds.
//
// Resolution mirrors the choices the renderer already makes for a body, in the same precedence:
// a ship's look is its boss dressing, then its owned-appearance variant, then its hostile
// (enemy) identity, then its silhouette, then its traffic role, then its ship def — the order
// ordinaryWholeShipVisualForEntity (src/data/wholeShipVisualIdentity.js) and the content
// manifest's hull rows use. Non-ship bodies name by the fields their spawners stamp at spawn
// (a wreck's class, a rock's typeId, a drop's dropId, a brood body's familyId, a place's
// placeId/archetypeGlb). The first candidate present in the cooked union wins; a body with no
// candidate in the union is unnamed (0), never a guessed index.

import { ARCHETYPE_NAMES } from './archetypeNames.generated.js';
export { ARCHETYPE_NAMES };

/** Unnamed sentinel: no cooked record names this body (yet). */
export const ARCHETYPE_INDEX_UNNAMED = 0;

const INDEX_BY_KEY = new Map(ARCHETYPE_NAMES.slice(1).map((name, i) => [name, i + 1]));

/** First cooked enemy-hull key carrying this silhouette suffix, or null (sorted-union order). */
const ENEMY_HULL_KEY_BY_SILHOUETTE = new Map();
const FIELD_INDEX = new Map();
for (const name of ARCHETYPE_NAMES.slice(1)) {
  if (name.startsWith('sector-field|')) FIELD_INDEX.set(name.slice('sector-field|'.length), INDEX_BY_KEY.get(name));
  if (!name.startsWith('enemy-hull|')) continue;
  const silhouette = name.slice(name.lastIndexOf('|') + 1);
  if (silhouette && !ENEMY_HULL_KEY_BY_SILHOUETTE.has(silhouette)) ENEMY_HULL_KEY_BY_SILHOUETTE.set(silhouette, name);
}
const str = (value) => (typeof value === 'string' && value ? value : null);

/** A place ref as cooked sector-place/arena-prop ids carry it (no places/ prefix, no .glb). */
function placeIdOf(ref) {
  const raw = str(ref);
  if (!raw) return null;
  return raw.replace(/\\/g, '/').replace(/^.*places\//, '').replace(/\.glb$/i, '') || null;
}

/** The cooked record key an archetype index names, or null for the unnamed sentinel / out of range. */
export function archetypeNameForIndex(index) {
  if (!Number.isSafeInteger(index) || index < 1 || index >= ARCHETYPE_NAMES.length) return null;
  return ARCHETYPE_NAMES[index];
}

/**
 * Candidate cooked keys for a spawn definition: `def` is a ship def id, an enemy id, or another
 * spawn-def id (drop, rock type, wreck class, place, family); `role` is a traffic role or, for
 * an enemy hull, its ship def id; `variant` is a silhouette or an appearance variant id.
 * The first candidate present in the cooked union wins.
 */
export function archetypeKeyFor(def, role, variant) {
  const d = str(def);
  const r = str(role);
  const v = str(variant);
  if (!d && !r) return null;
  const candidates = [];
  const push = (...keys) => { for (const key of keys) if (key) candidates.push(key); };
  // Owned appearance carried on the hull itself (the captured customs cutter).
  if (d === 'ship_hornet' && v === 'customs_cutter') push('enemy-hull|customs_cutter|ship_hornet|customs_prow');
  // An enemy hull: def is the enemy id, role its ship def, variant its silhouette.
  if (d && r && r.startsWith('ship_')) {
    push(`enemy-hull|${d}|${r}|${v || 'base'}`, `enemy-hull|${d}|${r}|base`);
  }
  if (v && ENEMY_HULL_KEY_BY_SILHOUETTE.has(v)) push(ENEMY_HULL_KEY_BY_SILHOUETTE.get(v));
  // Traffic roles (the sector cast names them under both families).
  const trafficRole = r === 'stormshift_receiver' ? 'hauler' : r;
  if (trafficRole && !trafficRole.startsWith('ship_')) {
    push(`traffic-role|${trafficRole}`, `sector-ambient|role:${trafficRole}`);
    if (r === 'stormshift_receiver') push('traffic-role|stormshift_receiver', 'sector-ambient|role:stormshift_receiver');
  }
  if (d) {
    push(
      `sector-ambient|enemy:${d}`, `sector-ambient|encounter:${d}`,
      `traffic-hull|${d}`, `sector-ambient|traffic:${d}`, `dock-preview|${d}`,
      `pickup|${d}`, `brood-body|${d}`, `enemy-wreck|${d}`, `wreck-class|${d}`,
      `debris-rock|${d}`, `sector-field|${d}`, `debris-body|${d}`,
      `sector-place|${d}`, `arena-prop|${d}`, `weapon-projectile|${d}`,
    );
  }
  for (const key of candidates) if (INDEX_BY_KEY.has(key)) return key;
  return null;
}

/** Index of a spawn definition (see archetypeKeyFor), or 0 when unnamed. */
export function archetypeIndexFor(def, role, variant) {
  const key = archetypeKeyFor(def, role, variant);
  return key ? INDEX_BY_KEY.get(key) : ARCHETYPE_INDEX_UNNAMED;
}

function isShipShaped(type, defId) {
  return type === 'ship' || type === 'drone' || type === 'freighter' || !type
    || (!!defId && type !== 'wreck' && type !== 'asteroid' && type !== 'pickup' && type !== 'station');
}

function isRockBody(type) {
  return type === 'asteroid' || type === 'boulder' || type === 'rock' || type === 'debris';
}

const hulkLootOf = d => d.hulkVisual && typeof d.hulkVisual === 'object' ? d.hulkVisual.lootTableId : undefined;
const bossKindOf = d => d.bossDressing && typeof d.bossDressing === 'object' ? d.bossDressing.kind : undefined;

/**
 * The cooked key naming one live entity (or an entity-spec-shaped object, as spawners build
 * before the body exists). Pure: reads only fields stamped at spawn, so the worker's publish
 * step can call it on the sim entity it already holds. Null when no candidate is in the union.
 */
export function archetypeKeyOf(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
  const type = str(entity.type);
  const defId = str(data.defId) || str(data.hullDefId);
  const silhouette = str(data.silhouette);
  // A captured cutter keeps its loot tag after the piloted hull changes; its current hull owns the look.
  const hostileId = entity.isPlayer === true && str(data.lootTableId) === 'customs_cutter'
    ? null : str(data.lootTableId) || str(data.enemyId) || str(data.enemyTypeId);
  const candidates = [];
  const push = (...keys) => { for (const key of keys) if (key) candidates.push(key); };

  // Only ships (and ship-shaped specs) name by hull identity; every other type names below.
  const shipShaped = isShipShaped(type, defId);
  if (shipShaped) {
    const bossKind = str(bossKindOf(data));
    if (bossKind) push(`enemy-hull|${bossKind}`);
    if (defId === 'ship_hornet' && str(data.appearance && data.appearance.variantId) === 'customs_cutter') {
      push('enemy-hull|customs_cutter|ship_hornet|customs_prow');
    }
    if (hostileId) {
      if (defId && silhouette) push(`enemy-hull|${hostileId}|${defId}|${silhouette}`);
      if (defId) push(`enemy-hull|${hostileId}|${defId}|base`);
      push(`sector-ambient|enemy:${hostileId}`, `sector-ambient|encounter:${hostileId}`);
    }
    if (silhouette && ENEMY_HULL_KEY_BY_SILHOUETTE.has(silhouette)) {
      push(ENEMY_HULL_KEY_BY_SILHOUETTE.get(silhouette));
    }
    // Traffic role, with the receiver normalization the visual identity applies: a bare
    // stormshift_receiver tag on an ordinary hauler is the hauler look, the anvil receiver keeps its own.
    const requestedRole = str(data.trafficRole);
    const trafficRole = requestedRole === 'stormshift_receiver'
      && !(data.worldRecordId && data.itinerary?.kind === 'anvil_work' && data.itinerary.role === 'receiver')
      ? 'hauler' : requestedRole;
    if (trafficRole) {
      push(`traffic-role|${trafficRole}`, `sector-ambient|role:${trafficRole}`);
      if (requestedRole === 'stormshift_receiver') {
        push('traffic-role|stormshift_receiver', 'sector-ambient|role:stormshift_receiver');
      }
    }
    const activityCast = str(data.activityCastId) || str(data.activityId);
    if (activityCast) push(`traffic-role|activity:${activityCast}`);
    // The brood's crowd bodies are ships by type with a family stamp instead of a ship def.
    const broodFamily = str(data.broodFamilyId) || str(data.familyId) || str(data.broodId);
    if (broodFamily) push(`brood-body|${broodFamily}`);
    if (defId) push(`brood-body|${defId}`);
    if (entity.isPlayer && defId) push(`player-hull|${defId}`);
    if (defId) push(`traffic-hull|${defId}`, `sector-ambient|traffic:${defId}`, `dock-preview|${defId}`);
  }

  if (type === 'wreck') {
    const hulkLoot = str(hulkLootOf(data));
    if (hulkLoot) push(`enemy-wreck|${hulkLoot}`);
    if (hostileId) push(`enemy-wreck|${hostileId}`);
    const wreckClass = str(data.wreckClass);
    if (wreckClass) push(`wreck-class|${wreckClass}`);
  }

  if (isRockBody(type)) {
    const rockType = str(data.typeId) || str(data.rockType) || str(data.bodyId);
    if (rockType) push(`sector-field|${rockType}`, `debris-rock|${rockType}`, `debris-body|${rockType}`);
    const place = placeIdOf(data.placeId) || placeIdOf(data.rockPlaceId);
    if (place) push(`arena-prop|${place}`, `sector-place|${place}`);
  }

  if (type === 'pickup') {
    const dropId = str(data.dropId);
    if (dropId) push(`pickup|${dropId}`);
    if (data.kind) push(`pickup|${data.kind}`);
  }

  if (type === 'projectile') {
    const weaponId = str(data.weaponDefId) || str(data.weaponId) || defId;
    if (weaponId) push(`weapon-projectile|${weaponId}`);
  }

  // Places and payloads, by whatever ref the spawner stamped.
  const place = placeIdOf(data.placeId) || placeIdOf(data.archetypeGlb);
  if (type === 'station' || type === 'gate' || data.isGate === true) {
    if (data.isGate === true) push('sector-place|place_gate_jump_ring');
    if (place) push(`sector-place|${place}`, `arena-prop|${place}`);
    const stationType = str(data.stationTypeId) || str(data.stationType);
    if (stationType) push(`sector-place|place_station_${stationType}`);
  }
  const payloadAsset = str(data.authoredPayloadAssetId);
  if (payloadAsset) push(`sector-place|heist-payload:${payloadAsset}`, `sector-place|${payloadAsset}`);
  const dressingModel = str(data.dressingId) || str(data.modelId);
  if (dressingModel) push(`sector-place|dressing:${dressingModel}`);
  if (place && type !== 'station' && type !== 'gate') push(`sector-place|${place}`, `arena-prop|${place}`);

  for (const key of candidates) if (INDEX_BY_KEY.has(key)) return key;
  return null;
}

// Per-entity cache for archetypeIndexOf(entity): the worker publish step asks for every body's
// id on every tick, and archetypeKeyOf builds a candidates array and template strings per call —
// per-tick garbage in the hottest loop of the sim worker. The entry stores the raw spawn fields
// archetypeKeyOf reads (compared with ===; the hit path reads fields and allocates nothing) and
// the resolved index; any field change (a visual change, what ship:appearanceChanged announces)
// misses, rebuilds once, and the next published row carries the new id.
const archetypeIndexCache = new WeakMap();
let archetypeKeyBuilds = 0;

/** How many times archetypeIndexOf(entity) has rebuilt a key (cache misses since realm load). */
export function archetypeKeyBuildCount() {
  return archetypeKeyBuilds;
}

/**
 * The archetype id of one body: its index into ARCHETYPE_NAMES, or 0 (unnamed).
 * Two forms, one function:
 *   archetypeIndexOf(entity)          a live entity or spawn spec (the worker's publish step)
 *   archetypeIndexOf(def, role, variant)  a spawn definition (see archetypeIndexFor)
 * The entity form is cached per entity on the fields above, so a visual change (an appearance
 * swap, a loot/role change) is carried by the next published row with no separate notification
 * path, and an unchanged body costs no key rebuild.
 */
export function archetypeIndexOf(entityOrDef, role, variant) {
  if (typeof entityOrDef === 'string') return archetypeIndexFor(entityOrDef, role, variant);
  if (!entityOrDef || typeof entityOrDef !== 'object') return ARCHETYPE_INDEX_UNNAMED;
  const d = entityOrDef.data;
  const data = d !== null && typeof d === 'object' ? d : EMPTY;
  // A known field type is the first candidate for an asteroid, even when its
  // rock also has a place model. Resolve it directly on every read so a change
  // of type or a newly unnamed rock immediately takes the correct path.
  if (entityOrDef.type === 'asteroid') {
    const field = FIELD_INDEX.get(data.typeId);
    if (field) return field;
  }
  const cached = archetypeIndexCache.get(entityOrDef);
  if (cached && significantFieldsUnchanged(cached, entityOrDef, data)) return cached.index;
  return rememberIndex(entityOrDef, data);
}

// Compare only fields that can name this kind of body. Changes to nested
// data (an appearance swap, a traffic reassignment) must be visible on
// the very next publish, even if the object references never change.
const EMPTY = Object.freeze({});
function significantFieldsUnchanged(c, e, d) {
  const type = c.type;
  if (type !== e.type || c.placeId !== d.placeId || c.archetypeGlb !== d.archetypeGlb
      || c.authoredPayloadAssetId !== d.authoredPayloadAssetId
      || c.dressingId !== d.dressingId || c.modelId !== d.modelId || c.isGate !== d.isGate) return false;
  if ((type === 'station' || type === 'gate' || d.isGate === true)
      && (c.stationTypeId !== d.stationTypeId || c.stationType !== d.stationType)) return false;
  if (type === 'station') return true;
  if (type === 'pickup') return c.pickupKind === d.kind && c.dropId === d.dropId;
  if (isRockBody(type) && (c.typeId !== d.typeId || c.rockType !== d.rockType
      || c.bodyId !== d.bodyId || c.rockPlaceId !== d.rockPlaceId)) return false;
  if (type === 'asteroid') return true;
  if (type === 'wreck') {
    return c.isPlayer === e.isPlayer && c.lootTableId === d.lootTableId
      && c.enemyId === d.enemyId && c.enemyTypeId === d.enemyTypeId
      && c.hulkLootTableId === hulkLootOf(d) && c.wreckClass === d.wreckClass;
  }
  if (c.defId !== d.defId || c.hullDefId !== d.hullDefId) return false;
  if (type === 'projectile' && (c.weaponDefId !== d.weaponDefId || c.weaponId !== d.weaponId)) return false;
  // The two hull stamps and the type above fully determine shipShaped.
  if (!c.shipShaped) return true;
  return c.isPlayer === e.isPlayer && c.silhouette === d.silhouette
    && c.lootTableId === d.lootTableId && c.enemyId === d.enemyId && c.enemyTypeId === d.enemyTypeId
    && c.bossKind === bossKindOf(d) && c.appearanceVariantId === d.appearance?.variantId
    && c.trafficRole === d.trafficRole && c.worldRecordId === d.worldRecordId
    && c.itineraryKind === d.itinerary?.kind && c.itineraryRole === d.itinerary?.role
    && c.activityCastId === d.activityCastId && c.activityId === d.activityId
    && c.broodFamilyId === d.broodFamilyId && c.familyId === d.familyId && c.broodId === d.broodId;
}

function rememberIndex(e, d) {
  archetypeKeyBuilds++;
  const key = archetypeKeyOf(e);
  const index = key ? INDEX_BY_KEY.get(key) : ARCHETYPE_INDEX_UNNAMED;
  archetypeIndexCache.set(e, {
    index, type: e.type, isPlayer: e.isPlayer,
    shipShaped: isShipShaped(str(e.type), str(d.defId) || str(d.hullDefId)),
    defId: d.defId, hullDefId: d.hullDefId, silhouette: d.silhouette,
    lootTableId: d.lootTableId, enemyId: d.enemyId, enemyTypeId: d.enemyTypeId,
    bossKind: bossKindOf(d), appearanceVariantId: d.appearance?.variantId,
    trafficRole: d.trafficRole, worldRecordId: d.worldRecordId,
    itineraryKind: d.itinerary?.kind, itineraryRole: d.itinerary?.role,
    activityCastId: d.activityCastId, activityId: d.activityId,
    broodFamilyId: d.broodFamilyId, familyId: d.familyId, broodId: d.broodId,
    hulkLootTableId: hulkLootOf(d), wreckClass: d.wreckClass,
    typeId: d.typeId, rockType: d.rockType, bodyId: d.bodyId, rockPlaceId: d.rockPlaceId,
    pickupKind: d.kind, dropId: d.dropId, weaponDefId: d.weaponDefId, weaponId: d.weaponId,
    isGate: d.isGate, stationTypeId: d.stationTypeId, stationType: d.stationType,
    placeId: d.placeId, archetypeGlb: d.archetypeGlb, authoredPayloadAssetId: d.authoredPayloadAssetId,
    dressingId: d.dressingId, modelId: d.modelId,
  });
  return index;
}
