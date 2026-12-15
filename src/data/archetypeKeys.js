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
for (const name of ARCHETYPE_NAMES.slice(1)) {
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

/** Index of a cooked record key, or 0 when the union does not carry it. */
export function archetypeIndexOfKey(key) {
  const index = INDEX_BY_KEY.get(key);
  return index == null ? ARCHETYPE_INDEX_UNNAMED : index;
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
  const shipShaped = type === 'ship' || type === 'drone' || type === 'freighter' || !type
    || (defId && type !== 'wreck' && type !== 'asteroid' && type !== 'pickup' && type !== 'station');
  if (shipShaped) {
    const bossKind = data.bossDressing && typeof data.bossDressing === 'object' ? str(data.bossDressing.kind) : null;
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
    const hulkLoot = data.hulkVisual && typeof data.hulkVisual === 'object'
      ? str(data.hulkVisual.lootTableId) : null;
    if (hulkLoot) push(`enemy-wreck|${hulkLoot}`);
    if (hostileId) push(`enemy-wreck|${hostileId}`);
    const wreckClass = str(data.wreckClass);
    if (wreckClass) push(`wreck-class|${wreckClass}`);
  }

  if (type === 'asteroid' || type === 'boulder' || type === 'rock' || type === 'debris') {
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
  const data = entityOrDef.data;
  const hasData = data !== null && typeof data === 'object';
  const type = entityOrDef.type;
  const isPlayer = entityOrDef.isPlayer;
  const defId = hasData ? data.defId : undefined;
  const hullDefId = hasData ? data.hullDefId : undefined;
  const silhouette = hasData ? data.silhouette : undefined;
  const lootTableId = hasData ? data.lootTableId : undefined;
  const enemyId = hasData ? data.enemyId : undefined;
  const enemyTypeId = hasData ? data.enemyTypeId : undefined;
  const bossDressing = hasData ? data.bossDressing : undefined;
  const bossKind = bossDressing && typeof bossDressing === 'object' ? bossDressing.kind : undefined;
  const appearance = hasData ? data.appearance : undefined;
  const appearanceVariantId = appearance ? appearance.variantId : undefined;
  const trafficRole = hasData ? data.trafficRole : undefined;
  const worldRecordId = hasData ? data.worldRecordId : undefined;
  const itinerary = hasData ? data.itinerary : undefined;
  const itineraryKind = itinerary ? itinerary.kind : undefined;
  const itineraryRole = itinerary ? itinerary.role : undefined;
  const activityCastId = hasData ? data.activityCastId : undefined;
  const activityId = hasData ? data.activityId : undefined;
  const broodFamilyId = hasData ? data.broodFamilyId : undefined;
  const familyId = hasData ? data.familyId : undefined;
  const broodId = hasData ? data.broodId : undefined;
  const hulkVisual = hasData ? data.hulkVisual : undefined;
  const hulkLootTableId = hulkVisual && typeof hulkVisual === 'object' ? hulkVisual.lootTableId : undefined;
  const wreckClass = hasData ? data.wreckClass : undefined;
  const typeId = hasData ? data.typeId : undefined;
  const rockType = hasData ? data.rockType : undefined;
  const bodyId = hasData ? data.bodyId : undefined;
  const placeId = hasData ? data.placeId : undefined;
  const rockPlaceId = hasData ? data.rockPlaceId : undefined;
  const archetypeGlb = hasData ? data.archetypeGlb : undefined;
  const pickupKind = type === 'pickup' && hasData ? data.kind : undefined;
  const dropId = hasData ? data.dropId : undefined;
  const weaponDefId = hasData ? data.weaponDefId : undefined;
  const weaponId = hasData ? data.weaponId : undefined;
  const isGate = hasData ? data.isGate : undefined;
  const stationTypeId = hasData ? data.stationTypeId : undefined;
  const stationType = hasData ? data.stationType : undefined;
  const authoredPayloadAssetId = hasData ? data.authoredPayloadAssetId : undefined;
  const dressingId = hasData ? data.dressingId : undefined;
  const modelId = hasData ? data.modelId : undefined;
  const cached = archetypeIndexCache.get(entityOrDef);
  if (cached
    && cached.type === type && cached.isPlayer === isPlayer
    && cached.defId === defId && cached.hullDefId === hullDefId
    && cached.silhouette === silhouette
    && cached.lootTableId === lootTableId && cached.enemyId === enemyId && cached.enemyTypeId === enemyTypeId
    && cached.bossKind === bossKind && cached.appearanceVariantId === appearanceVariantId
    && cached.trafficRole === trafficRole && cached.worldRecordId === worldRecordId
    && cached.itineraryKind === itineraryKind && cached.itineraryRole === itineraryRole
    && cached.activityCastId === activityCastId && cached.activityId === activityId
    && cached.broodFamilyId === broodFamilyId && cached.familyId === familyId && cached.broodId === broodId
    && cached.hulkLootTableId === hulkLootTableId && cached.wreckClass === wreckClass
    && cached.typeId === typeId && cached.rockType === rockType && cached.bodyId === bodyId
    && cached.placeId === placeId && cached.rockPlaceId === rockPlaceId && cached.archetypeGlb === archetypeGlb
    && cached.pickupKind === pickupKind && cached.dropId === dropId && cached.weaponDefId === weaponDefId && cached.weaponId === weaponId
    && cached.isGate === isGate && cached.stationTypeId === stationTypeId && cached.stationType === stationType
    && cached.authoredPayloadAssetId === authoredPayloadAssetId
    && cached.dressingId === dressingId && cached.modelId === modelId) {
    return cached.index;
  }
  archetypeKeyBuilds++;
  const key = archetypeKeyOf(entityOrDef);
  const index = key ? INDEX_BY_KEY.get(key) : ARCHETYPE_INDEX_UNNAMED;
  archetypeIndexCache.set(entityOrDef, {
    type, isPlayer, defId, hullDefId, silhouette, lootTableId, enemyId, enemyTypeId,
    bossKind, appearanceVariantId, trafficRole, worldRecordId, itineraryKind, itineraryRole,
    activityCastId, activityId, broodFamilyId, familyId, broodId, hulkLootTableId, wreckClass,
    typeId, rockType, bodyId, placeId, rockPlaceId, archetypeGlb, pickupKind, dropId, weaponDefId, weaponId,
    isGate, stationTypeId, stationType, authoredPayloadAssetId, dressingId, modelId, index,
  });
  return index;
}
