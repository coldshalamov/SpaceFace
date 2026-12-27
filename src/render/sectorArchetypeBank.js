// The sector loader (the one place a sector's closed cast is made resident).
//
// Sector travel runs through the jump machine, so adjacency is data and nothing is predicted:
//   prefetchSector(id)  jump charge / recoverable death / continuous-crossing candidate: the
//                       destination's sector and pack tiers (the mode tier is resident from
//                       launch) decode at low concurrency, paced, under a lease owner.
//   loadSector(id)      the tunnel and the arrival: joins what the prefetch started, repeats none
//                       of it, settles when every file of the stack settled.
//   releaseSector(id)   a lease owner lets go; the pin goes when no owner holds the sector, the
//                       decoded files stay cached and evictable.
//   isSectorReady(id)   files settled, every body of the level resident, and the fenced touch draw of
//                       the arrival epoch is done.
//
// A bounded LRU keyed on the sector-tier manifest id keeps recent destinations; it never evicts a
// leased sector (the one the player stands in holds the 'arrival' lease).
//
// prepareSectorCast below is the launch warm's pinned closed-cast preload (the opening owns it).

import { levelStackFor, needSetFor } from './contentManifest.js';
import cooked from '../../assets/cooked/archetypes.index.json' with { type: 'json' };
import { collectPlayerTowBodies } from '../core/loadSession.js';
import { authoredPrewarmRequestsForEntities } from './partsLibrary.js';
import { wreckPackagedFile } from './visualFactory.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { CERES_NINTH_MOUTH } from '../data/ceresNinthMouth.js';
import { WORLD_SITE_MANIFESTS } from '../data/worldSiteManifests.js';
import { worldSiteAssetBinding } from '../data/worldSiteAssetBindings.js';
import { HULL_HALF_FILES } from '../data/hullHalves.js';
import { DEADLINE_CLASS, RESOURCE_STATE, createFrameWallet, createResidencyPlanTable } from './residency/planTable.js';
import { postTaskAtBackgroundPriorityBounded } from '../core/backgroundPost.js';
import {
  WHOLE_SHIP_FILE_BY_DEF_ID,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID,
  WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
} from '../data/wholeShipVisualIdentity.js';
import { EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { WRECK_AFTERMATH_PLACE_FILE_BY_ID } from '../data/wreckAftermathDressing.js';
import { resolveDecodeTaskBudgetLimit } from './decodeTasks.js';
import { pinTextureBankForSector, unpinTextureBankSector } from './textureBank.js';
import { loadAuthoredPart } from './assetLoader.js';
import { lookupAsset } from './assetIndex.js';

const RELEASE_PARTS_PREFIX = 'assets/ships/release/parts/';

/**
 * Resolve a closed-cast manifest entry (`ref`, `kind`) to its canonical `{ url, slot }`
 * load target in `assets/ships/release/parts/`, or null if it has no packaged GLB file.
 */
export function resolveSectorCastItemLoadSpec(item) {
  const raw = typeof item === 'string' ? item : item?.ref;
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean) return null;
  const entry = lookupAsset(raw);
  if (entry?.sourceUrl) {
    return Object.freeze({
      url: entry.sourceUrl,
      slot: item?.slot || entry.slot || ((item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place'),
    });
  }
  if (/\.glb$/i.test(clean)) {
    const url = clean.startsWith('assets/') ? clean : `${RELEASE_PARTS_PREFIX}${clean}`;
    const slot = item?.slot || ((item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place');
    return Object.freeze({ url, slot });
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The cast of one sector or Swarm run: the manifest's closed list (rows and their files, read
// through levelStackFor) plus what the live world holds right now (entities, dressing rows, rocks,
// far actors). The closed list is the content manifest; only the live scan lives here.
// ---------------------------------------------------------------------------------------------

const SECTOR_CAST_PRIORITY = Object.freeze({
  player: 0, tow: 0, station: 1, gate: 1, landmark: 1, ship: 2, enemy: 2, part: 2, rock: 3, wreck: 4, payload: 4, place: 5, dressing: 6,
});
const WRECK_SURFACE_KINDS = new Set(['ship', 'player', 'enemy', 'wreck']);

function normalizePlaceRef(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID?.[trimmed]
    || WRECK_AFTERMATH_PLACE_FILE_BY_ID?.[trimmed]
    || WHOLE_SHIP_FILE_BY_DEF_ID?.[trimmed]
    || WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[trimmed]
    || WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE?.[trimmed]
    || trimmed;
}

function releaseRefFromUrl(url) {
  const clean = String(url || '').trim().replace(/\\/g, '/');
  if (!clean) return null;
  return clean.startsWith(RELEASE_PARTS_PREFIX) ? clean.slice(RELEASE_PARTS_PREFIX.length) : clean;
}

// Keep the ordinary manifest key for the file's default slot. A wreck can use
// the very same GLB through the place loader while a live ship uses the hull slot.
function addCastItem(byKey, ref, kind, sourceTag, slot = null) {
  const resolved = normalizePlaceRef(ref);
  if (!resolved || /^(alien_growth_|machine_)/.test(resolved)) return;
  const base = resolveSectorCastItemLoadSpec({ ref: resolved, kind });
  if (!base) return; // procedural dressing has no package to lease
  const file = releaseRefFromUrl(base.url);
  const key = file.toLowerCase() + (slot && slot !== base.slot ? '::' + slot : '');
  const sources = Array.isArray(sourceTag) ? sourceTag : [sourceTag];
  const priority = SECTOR_CAST_PRIORITY[kind] ?? 6;
  mergeCastEntry(byKey, {
    key, ref: file, url: base.url, slot: slot || base.slot, kind, priority,
    wreck: WRECK_SURFACE_KINDS.has(kind), sources,
  });
}

function mergeCastEntry(map, entry) {
  const existing = map.get(entry.key);
  if (!existing) {
    map.set(entry.key, { ...entry, sources: new Set(entry.sources) });
    return;
  }
  if (entry.priority < existing.priority) {
    existing.priority = entry.priority;
    existing.kind = entry.kind;
  }
  existing.wreck ||= entry.wreck;
  for (const tag of entry.sources) existing.sources.add(tag);
}

function freezeCastEntry(entry) {
  return Object.freeze({
    key: entry.key,
    ref: entry.ref,
    url: entry.url || null,
    kind: entry.kind,
    priority: entry.priority,
    wreck: entry.wreck === true,
    surfaces: Object.freeze(entry.wreck ? ['live', 'wreck'] : ['live']),
    sources: Object.freeze([...entry.sources].sort()),
    ...(entry.slot ? { slot: entry.slot } : null),
  });
}

function sortedCastEntries(byKey) {
  return [...byKey.values()].sort((a, b) => a.priority - b.priority
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    || ((a.slot || '') < (b.slot || '') ? -1 : (a.slot || '') > (b.slot || '') ? 1 : 0));
}

/** A hull and, when it parts in two, both halves of its wreck. */
function addHull(byKey, file, kind, tag, slot) {
  addCastItem(byKey, file, kind, tag, slot);
  for (const half of HULL_HALF_FILES[file] || []) addCastItem(byKey, half, 'wreck', 'hull-fracture', 'place');
}

function castKindOfEntity(obj, defaultKind, state) {
  if (obj.isPlayer === true || (state?.playerId != null && obj.id === state.playerId)) return 'player';
  const data = obj.data || {};
  return obj.type === 'station'
    ? (data.isGate === true ? 'gate' : 'station')
    : obj.type === 'asteroid' || obj.type === 'boulder' || obj.type === 'rock'
      ? 'rock'
      : obj.type === 'ship'
        ? (obj.team === 1 ? 'enemy' : 'ship')
        : obj.type === 'wreck'
          ? 'wreck'
          : obj.type === 'payload'
            ? 'payload'
            : defaultKind;
}

function inspectObjectIntoCast(byKey, obj, defaultKind, sourceTag, state = null) {
  if (!obj || typeof obj !== 'object') return;
  const data = obj.data || {};
  const kind = castKindOfEntity(obj, defaultKind, state);
  if (data.placeId) addCastItem(byKey, data.placeId, kind, sourceTag);
  if (data.archetypeGlb) addCastItem(byKey, data.archetypeGlb, kind, sourceTag);
  if (data.authoredPayloadAssetId) addCastItem(byKey, data.authoredPayloadAssetId, kind, sourceTag);
  if (data.rockPlaceId) addCastItem(byKey, data.rockPlaceId, 'rock', sourceTag);
  if (obj.placeId) addCastItem(byKey, obj.placeId, kind, sourceTag);
  const defId = data.defId || data.hullDefId;
  if (defId) addCastItem(byKey, WHOLE_SHIP_FILE_BY_DEF_ID?.[defId] || defId, kind, sourceTag);
  const hostile = data.hostileId || (WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[data.lootTableId] ? data.lootTableId : null);
  if (hostile && WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[hostile]) {
    addHull(byKey, WHOLE_SHIP_FILE_BY_HOSTILE_ID[hostile], 'enemy', sourceTag);
  }
  if (data.trafficRole && WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE?.[data.trafficRole]) {
    addCastItem(byKey, WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE[data.trafficRole], 'ship', sourceTag);
  }
}

// Resolve the same plans the renderer will attach. Batch a group in one pass
// so ships sharing equipment don't allocate and sort a request list per body.
function addFittedParts(byKey, entities, kind, tags) {
  if (!entities.length) return;
  for (const { url, slot } of authoredPrewarmRequestsForEntities(entities, {
    includeSpawnableArchetypes: false, includePlayer: true,
  })) {
    const part = slot === 'hull' ? kind : slot === 'place' || slot === 'pod' ? 'place' : 'part';
    addCastItem(byKey, releaseRefFromUrl(url), part, tags, slot);
  }
}

/** The cast kind a manifest row's files load as. */
function castKindOfRow(row) {
  switch (row.family) {
    case 'player-hull': return 'player';
    case 'enemy-hull': return 'enemy';
    case 'sector-ambient': return (String(row.id).startsWith('enemy:') || String(row.id).startsWith('encounter:')) ? 'enemy' : 'ship';
    case 'traffic-hull': case 'traffic-role': case 'dock-preview': return 'ship';
    case 'sector-place':
      return row.id === 'place_gate_jump_ring' ? 'gate' : String(row.id).startsWith('place_station_') ? 'station' : 'place';
    default: return 'place';
  }
}

function addCastRow(byKey, row) {
  const kind = castKindOfRow(row);
  for (const file of row.files) addHull(byKey, file, kind, row.family, row.slot);
}

function buildStaticCastEntries(stack, { includeMode = true, approach = null } = {}) {
  const byKey = new Map();
  for (const level of stack || []) {
    // An Adventure launch keeps its mode tier resident; a Swarm run has nothing resident, so its
    // load is the whole stack, mode tier (every hull the run can field) included.
    if (level.tier === 'mode' && !includeMode) continue;
    // The world-site kernel publishes these roots on arrival. Start their
    // actual place packages with the gates, before the destination has bodies.
    // A local departure scan still loads only the sites in its approach.
    if (!approach && level.tier === 'sector') {
      for (const site of WORLD_SITE_MANIFESTS) {
        if (level.levelId !== 'sector:' + site.sectorId || site.producer?.kind !== 'authored_static'
          || !(site.visualRoot?.visualRadius >= 160)) continue;
        const file = worldSiteAssetBinding(site.visualRoot.placeId)?.release?.path;
        if (file) addCastItem(byKey, file, 'landmark', 'world-site', 'place');
      }
    }
    for (const row of level.rows) {
      // Shipyard inventories, all possible encounters and the unrolled
      // dressing pool are alternatives. During departure, take their actual
      // live selections below. Retain the authored raid, law and station kits.
      if (approach && level.tier === 'sector'
        && (row.family === 'dock-preview' || row.family === 'sector-ambient'
          || row.family === 'traffic-role' || String(row.id).startsWith('dressing:'))) continue;
      addCastRow(byKey, row);
    }
    if (!approach && level.levelId === 'sector:' + CERES_NINTH_MOUTH.sectorId) {
      // Crew in trouble on the arrival lane. Pull their existing hull, cut
      // faces and worklights forward without expanding the sector lease.
      const lift = file => {
        const item = file && byKey.get(file.toLowerCase());
        if (item && item.priority > SECTOR_CAST_PRIORITY.landmark) {
          item.priority = SECTOR_CAST_PRIORITY.landmark;
        }
      };
      lift(WHOLE_SHIP_FILE_BY_DEF_ID[CERES_NINTH_MOUTH.barge.defId]);
      for (const body of CERES_NINTH_MOUTH.definitions) lift(body.file);
    }
  }
  return byKey;
}

/**
 * The cast items one level stack names, minus its mode tier (the mode tier is resident from
 * launch). Pure: the manifest rows only, never the live world, so a load's file set is fixed the
 * moment it starts and cannot grow while arrival materialization spawns.
 */
export function stackCastItems(stack, { includeMode = false } = {}) {
  return sortedCastEntries(buildStaticCastEntries(stack, { includeMode })).map(freezeCastEntry);
}

// Only expand the selected place. Shared rows stay interned in the cooked index.
const places = new Map(cooked.places.filter(p => p.cast).map(p => [p.id, p.cast]));
const stacks = new Map();
function sectorStack({ mode, sectorId, presetId = 'medium', ...rest }) {
  const cast = mode === 'adventure' && places.get(sectorId);
  if (!cast || needSetFor(presetId).dropFamilies.length) {
    return levelStackFor({ mode, sectorId, presetId, ...rest });
  }
  if (!stacks.has(sectorId)) {
    stacks.set(sectorId, cast.map(level => ({ ...level, rows: level.rows.map(index => cooked.sectorRows[index]) })));
  }
  return stacks.get(sectorId);
}

function buildOverlayEntries(state, sid, { approach, resolvePackage } = {}) {
  const byKey = new Map();
  if (!state) return byKey;
  const current = state.world?.currentSectorId || state.world?.activeSector?.id;
  const travelling = [], seen = new Set();
  collectPlayerTowBodies(state, seen, travelling);

  function inspect(entity, fallback, tags) {
    // A restored wreck uses the dead layout and the place slot, even when
    // the asset index calls the intact ship's very same file a hull.
    if (entity.type === 'wreck') {
      const file = resolvePackage?.(entity)?.file || wreckPackagedFile(entity);
      if (file) addCastItem(byKey, file, 'wreck', [...tags, 'restored-wreck'], 'place');
      return;
    }
    const spec = approach && entity.type !== 'ship' && resolvePackage?.(entity);
    if (spec?.file) addCastItem(byKey, spec.file, castKindOfEntity(entity, fallback, state), tags, spec.slot);
    else inspectObjectIntoCast(byKey, entity, fallback, tags, state);
  }

  for (const body of travelling) {
    const pilot = body.id === state.playerId;
    const tags = ['entity', pilot ? 'player' : 'tow'];
    inspect(body, 'place', tags);
    if (body.type !== 'wreck') addFittedParts(byKey, [body], pilot ? 'player' : 'ship', tags);
  }
  // Destination prefetch needs only the line table. Never copy or walk the
  // departure world's entities, combat actors or dressing on a charge.
  if (sid && current && current !== sid) return byKey;

  const ships = [], cargo = [], wrecks = [], others = [];
  function local(entity) {
    if (!entity || entity.alive === false || entity._noMesh
        || (entity.id != null && seen.has(entity.id))) return false;
    const home = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId;
    if (sid && home && String(home) !== sid) return false;
    if (approach && !approach(entity)) return false;
    if (entity.id != null) seen.add(entity.id);
    return true;
  }
  for (const entity of state.entityList ?? state.entities?.values?.() ?? []) {
    if (!local(entity)) continue;
    if (entity.type === 'ship') ships.push(entity);
    else if (entity.type === 'payload') cargo.push(entity);
    else if (entity.type === 'wreck') wrecks.push(entity);
    else others.push(entity);
  }
  function group(rows, kind, tag) {
    for (const entity of rows) inspect(entity, kind, [tag]);
    if (kind !== 'wreck') addFittedParts(byKey, rows, kind, [tag]);
  }
  group(ships, 'ship', 'entity');
  group(cargo, 'payload', 'entity');
  group(wrecks, 'wreck', 'entity');
  group(others, 'place', 'entity');
  const actors = [];
  for (const actor of state.render?.combatActors?.entities?.values?.() ?? []) {
    if (local(actor)) actors.push(actor);
  }
  group(actors, 'ship', 'actor');
  function scenery(rows, kind, tag) {
    for (const row of rows || []) if (local(row)) inspect(row, kind, [tag]);
  }
  scenery(state.world?.dressing?.rows, 'dressing', 'dressing');
  scenery(state.world?.asteroidField?.rocks, 'rock', 'asteroid-field');
  scenery(state.world?.farActors?.rows, 'ship', 'far-actor');
  return byKey;
}

/**
 * The closed visual cast for `sectorId` (an Adventure sector) or a Swarm run (`options.isSurvival`
 * or `state.run.kind === 'survival'`). Static content comes from the sector's level stack (the
 * same place the release cook writes); the ordered live overlay holds the player, both tow ends,
 * fitted parts, restored cargo, mission wrecks and locally spawned actors. `items` is their
 * deduplicated union keyed on the actual release file and slot, with required surface variants
 * merged onto that one item.
 */
export function collectSectorCastSpecs(state, sectorId = null, options = {}) {
  const sid = String(sectorId || state?.world?.currentSectorId || state?.world?.activeSector?.id || '');
  const isSurvival = options.isSurvival === true || state?.run?.kind === 'survival';
  const includeAmbientShips = options.includeAmbientShips !== false;
  const includeMode = options.includeMode !== false;
  const approach = isSurvival ? null : (options.approach || null);

  const stack = !includeAmbientShips ? [] : options.stack || (isSurvival
    ? levelStackFor({ mode: 'swarm', arenaId: options.arenaId || state?.run?.arenaId || null })
    : sectorStack({ mode: 'adventure', sectorId: sid, presetId: options.presetId }));
  const staticEntries = buildStaticCastEntries(stack, { includeMode, approach });
  const overlayEntries = buildOverlayEntries(state, sid, { approach, resolvePackage: options.resolvePackage });
  const union = new Map();
  for (const entry of staticEntries.values()) mergeCastEntry(union, entry);
  for (const entry of overlayEntries.values()) mergeCastEntry(union, entry);

  const staticItems = Object.freeze(sortedCastEntries(staticEntries).map(freezeCastEntry));
  const overlayItems = Object.freeze([...overlayEntries.values()].map(freezeCastEntry));
  const items = Object.freeze(sortedCastEntries(union).map(freezeCastEntry));
  return Object.freeze({
    schema: 'spaceface.sectorCast.v1',
    sectorId: sid || null,
    isSurvival,
    static: staticItems,
    overlay: overlayItems,
    items,
  });
}

export function sectorCastSummary(cast) {
  const byKind = {};
  for (const item of cast?.items || []) byKind[item.kind] = (byKind[item.kind] || 0) + 1;
  return Object.freeze({
    sectorId: cast?.sectorId || null,
    total: cast?.items?.length || 0,
    staticTotal: cast?.static?.length || 0,
    overlayTotal: cast?.overlay?.length || 0,
    byKind: Object.freeze(byKind),
  });
}

/** Items present in `targetCast` that are not already in `residentKeySet`. */
export function diffSectorCastManifest(targetCast, residentKeySet) {
  const resident = residentKeySet && typeof residentKeySet.has === 'function' ? residentKeySet : new Set(residentKeySet || []);
  return (targetCast?.items || []).filter((item) => !resident.has(item.key));
}

function defaultConcurrency() {
  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
  return Math.max(4, resolveDecodeTaskBudgetLimit(hw));
}

async function runBoundedParallel(items, concurrency, workerFn, isAborted, control = null) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return { completed: 0, failed: 0, aborted: false };
  let cursor = 0;
  let completed = 0;
  let failed = 0;
  let aborted = false;

  const lane = async () => {
    while (cursor < list.length) {
      if (typeof isAborted === 'function' && isAborted()) {
        aborted = true;
        // A retry must not inherit a draining queue with a lane already stopped.
        if (control) control.fill = null;
        return;
      }
      const item = list[cursor++];
      try {
        await workerFn(item);
        completed += 1;
      } catch (_) {
        failed += 1;
      }
    }
  };
  // A title prefetch can become the blocking launch while the first files decode.
  // Grow the same queue. Joining must include lanes added after the initial await.
  const lanes = new Set();
  const fill = (width) => {
    const limit = Math.max(1, Math.floor(width) || 4);
    while (!aborted && lanes.size < limit && cursor < list.length) {
      const work = lane().finally(() => lanes.delete(work));
      lanes.add(work);
    }
  };
  if (control) control.fill = fill;
  fill(concurrency);
  while (lanes.size) await Promise.all(lanes);
  if (control) control.fill = null;
  return { completed, failed, aborted };
}

export function createSectorArchetypeBank(options = {}) {
  const residency = options.residency || null;
  const defaultRenderer = options.renderer || null;
  // The one table of resource states: every decoded file of a sector load or a closed-cast top-up is a
  // row here, and a sector load is a Plan over its manifest rows. The renderer passes the shared table.
  const planTable = options.planTable || createResidencyPlanTable({ fileBytesEstimate: options.fileBytesEstimate });
  const residentKeys = Object.freeze({ has: (key) => planTable.isResident(key) });
  const inFlightBySector = new Map(); // sectorId -> Promise
  let activeSectorId = null;
  let castEpoch = 0;

  function makeDefaultLoadItem(renderer, role) {
    if (!renderer || !renderer.domElement) return null;
    return async (item, { sectorId, owner = null, isActive = null }) => {
      const spec = resolveSectorCastItemLoadSpec(item);
      if (!spec) return null;
      return loadAuthoredPart(spec.url, {
        renderer,
        slot: spec.slot,
        optional: true,
        residencyRole: role,
        sectorId,
        ...(owner ? { residencyOwner: owner } : null),
        ...(typeof isActive === 'function' ? { isResidencyOwnerActive: isActive } : null),
      }).catch(() => null);
    };
  }

  function collectTexturesFromRecord(record, out) {
    if (!record) return;
    if (Array.isArray(record.resources)) {
      for (const r of record.resources) if (r && r.isTexture === true) out.push(r);
    }
    const root = record.scene || record.root || null;
    if (root && typeof root.traverse === 'function') {
      root.traverse((obj) => {
        const mats = Array.isArray(obj?.material) ? obj.material : obj?.material ? [obj.material] : [];
        for (const mat of mats) {
          if (!mat) continue;
          for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
            if (mat[slot] && mat[slot].isTexture === true) out.push(mat[slot]);
          }
        }
      });
    }
  }

  /**
   * Prepare and pin the complete closed visual cast for `sectorId`.
   * Preloads all missing cast members in parallel (never serial 1-by-1) and pins both
   * residency assets and canonical texture-bank entries for the active sector.
   */
  async function prepareSectorCast({
    sectorId,
    state,
    loadItem,
    concurrency = defaultConcurrency(),
    isAborted = null,
    pinActive = true,
    approach = null,
  } = {}) {
    const sid = String(sectorId || state?.world?.currentSectorId || '');
    if (!sid) return { sectorId: null, skipped: true, reason: 'missing-sector-id' };

    const manifest = collectSectorCastSpecs(state, sid, approach ? { ...options, approach } : options);
    if (pinActive) {
      if (activeSectorId && activeSectorId !== sid) {
        releaseSectorPin(activeSectorId);
      }
      activeSectorId = sid;
      if (residency && typeof residency.pinSectorResidency === 'function') {
        residency.pinSectorResidency(sid);
      }
    }

    const epoch = castEpoch;
    const active = () => epoch === castEpoch && (!pinActive || activeSectorId === sid) && !isAborted?.();
    while (active() && inFlightBySector.has(sid)) {
      await inFlightBySector.get(sid);
    }
    // A joined request may have satisfied most of this cast while we waited.
    if (!active()) return { sectorId: sid, aborted: true, requested: 0 };
    const pending = diffSectorCastManifest(manifest, residentKeys);
    const texturesToPin = [];
    const failedItems = [];
    const effectiveLoadItem = typeof loadItem === 'function'
      ? loadItem
      : makeDefaultLoadItem(defaultRenderer, pinActive ? 'sector-cast-bank' : 'sector-cast-predicted');

    const work = runBoundedParallel(
      pending,
      concurrency,
      async (item) => {
        try {
          if (typeof effectiveLoadItem === 'function') {
            const result = await effectiveLoadItem(item, { sectorId: sid, manifest, isActive: active });
            if (!active()) return;
            if (result === null) { failedItems.push(item); return; }
            if (result) collectTexturesFromRecord(result, texturesToPin);
          }
        } catch (error) {
          failedItems.push(item);
          throw error;
        }
        planTable.notePlanKey(item.key, RESOURCE_STATE.DECODED, { sectorId: sid });
      },
      () => !active(),
    );
    inFlightBySector.set(sid, work);
    let outcome;
    try {
      outcome = await work;
    } finally {
      if (inFlightBySector.get(sid) === work) inFlightBySector.delete(sid);
    }

    if (pinActive && active() && texturesToPin.length > 0) {
      pinTextureBankForSector(sid, texturesToPin);
    }
    return Object.freeze({
      sectorId: sid,
      summary: sectorCastSummary(manifest),
      requested: pending.length,
      completed: outcome.completed,
      failed: outcome.failed,
      aborted: outcome.aborted || !active(),
      failedKeys: Object.freeze(failedItems.map((item) => item.key)),
      failedFamilies: Object.freeze([...new Set(failedItems.map((item) => item.sources?.values().next().value || item.kind))]),
      residentCount: planTable.residentCount(),
    });
  }

  // -------------------------------------------------------------------------------------------
  // THE SECTOR LOADER. One entry per destination, keyed on its sector-tier manifest id.
  // -------------------------------------------------------------------------------------------
  const FILE_BYTES_ESTIMATE = options.fileBytesEstimate || (1.3 * 1024 * 1024);
  const getPresetId = typeof options.getPresetId === 'function' ? options.getPresetId : () => 'medium';
  const isVeiled = typeof options.isVeiled === 'function' ? options.isVeiled : () => false;
  const wallet = options.wallet || createFrameWallet();
  const stackFor = typeof options.stackFor === 'function' ? options.stackFor : sectorStack;
  const neighborsOf = typeof options.neighborsOf === 'function'
    ? options.neighborsOf
    : (sid) => (SECTOR_BY_ID.get(sid)?.neighbors || []);
  const sectorLoads = new Map(); // sector-tier manifestId -> entry
  const entryIdBySector = new Map(); // sectorId -> manifestId
  const leaseSector = new Map(); // single-lease owner ('charge','crossing','recovery','arrival') -> sectorId
  const warnedLoadFailures = new Set();
  const modeBytesByPreset = new Map();
  let ownerGeneration = 0;
  const warn = typeof options.warn === 'function' ? options.warn : (...args) => { try { console.warn(...args); } catch (_) { /* diagnostics only */ } };

  function loadStackFor(sid, { isSurvival = false, arenaId = null, playerShipId = null } = {}) {
    const presetId = getPresetId();
    return isSurvival
      ? stackFor({ mode: 'swarm', arenaId: arenaId || sid, presetId, playerShipId })
      : stackFor({ mode: 'adventure', sectorId: sid, presetId });
  }

  function sectorItemsFor(sid, stack, loadOptions = {}) {
    if (loadOptions.isSurvival === true) return stackCastItems(stack, { includeMode: true });
    return collectSectorCastSpecs(loadOptions.state || null, sid, {
      resolvePackage: options.resolvePackage || null,
      stack,
      includeMode: false,
    }).items;
  }

  function syncEntryItems(entry, items) {
    if (entry.items.length === items.length && entry.items.every((item, i) =>
      item.key === items[i].key && item.wreck === items[i].wreck)) return;
    entry.items = items;
    // A live decode run keeps one queue: keys that just departed (tow dropped, fit changed,
    // wreck gone) are skipped when a lane reaches them, never decoded for a roster that no
    // longer names them. A key already loading finishes and publishes as cache truth.
    if (entry.run) entry.run.liveKeys = new Set(items.map((item) => item.key));
    entry.bytes = items.length * FILE_BYTES_ESTIMATE;
    if (entry.plan) {
      planTable.cancelPlan(entry.plan);
      entry.plan = null;
    }
  }

  function entryForSector(sid, loadOptions = {}) {
    const known = entryIdBySector.get(sid);
    const cached = known && sectorLoads.get(known);
    // The arena hash excludes the mode rows. The title has no selected player,
    // and the same room can be launched again with a different player recipe.
    const selected = loadOptions.isSurvival && loadOptions.playerShipId || null;
    const stack = loadStackFor(sid, loadOptions);
    const sectorTier = stack.find((level) => level.tier === 'sector') || stack[stack.length - 1];
    const manifestId = (sectorTier && sectorTier.manifestId) || `sector:${sid}`;
    if (cached && (!selected || cached.playerShipId === selected) && cached.manifestId === manifestId) {
      // A live Adventure cast (fitted loadout, tow ends, restored wrecks and actors) can grow or
      // shrink between leases: refresh the one union, keep the same entry and plan keys honest.
      if (!loadOptions.isSurvival && loadOptions.state) syncEntryItems(cached, sectorItemsFor(sid, stack, loadOptions));
      ensurePlan(cached);
      entryIdBySector.set(sid, manifestId);
      return cached;
    }
    let entry = sectorLoads.get(manifestId);
    if (!entry) {
      const items = sectorItemsFor(sid, stack, loadOptions);
      entry = {
        sectorId: sid,
        manifestId,
        manifestIds: Object.freeze(stack.filter((level) => level.tier !== 'mode').map((level) => level.manifestId)),
        // The cooked tables are keyed on the bare levelId ('sector:sector_helios_prime'), not the hashed manifestId.
        levelIds: Object.freeze(stack.filter((level) => level.tier !== 'mode').map((level) => level.levelId)),
        items,
        bytes: items.length * FILE_BYTES_ESTIMATE,
        leases: new Set(),
        handles: new Map(),
        lastUsed: 0,
        owner: Object.freeze({ type: 'asset-incoming-sector', sectorId: sid, generation: ++ownerGeneration }),
        pinned: false,
        run: null,
        failedKeys: [],
        failedFamilies: [],
        plan: null,
        textures: [],
        touchEpoch: undefined,
        arrivalEpoch: undefined,
        survival: loadOptions.isSurvival === true,
        playerShipId: selected,
      };
      sectorLoads.set(manifestId, entry);
    } else if (entry.survival !== (loadOptions.isSurvival === true) || (selected && entry.playerShipId !== selected)) {
      entry.survival = loadOptions.isSurvival === true;
      syncEntryItems(entry, sectorItemsFor(sid, stack, loadOptions));
      entry.playerShipId = selected;
    } else if (!entry.survival && loadOptions.state) {
      syncEntryItems(entry, sectorItemsFor(sid, stack, loadOptions));
    }
    ensurePlan(entry);
    entryIdBySector.set(sid, manifestId);
    return entry;
  }

  /** A sector load is one Plan over its manifest rows; a cancelled Plan is made again when the entry is wanted. */
  function ensurePlan(entry) {
    if (entry.plan && !entry.plan.cancelled) return entry.plan;
    entry.plan = planTable.createPlan({
      id: entry.manifestId,
      keys: entry.items.map((item) => item.key),
      deadlineClass: DEADLINE_CLASS.BACKGROUND,
      owner: entry.owner,
      sectorId: entry.sectorId,
    });
    for (const owner of entry.leases) planTable.promotePlan(entry.plan, owner === 'arrival' ? DEADLINE_CLASS.BLOCKING : DEADLINE_CLASS.RUNWAY);
    return entry.plan;
  }

  let useClock = 0;
  const touch = (entry) => { entry.lastUsed = ++useClock; };

  function unpin(entry) {
    if (!entry.pinned) return;
    entry.pinned = false;
    unpinTextureBankSector(entry.sectorId);
    residency?.unpinSectorResidency?.(entry.sectorId);
  }

  function resetEntry(entry) {
    entry.run = null;
    entry.arrivalEpoch = entry.touchEpoch = undefined;
    entry.leases.clear();
    entry.handles.clear();
    planTable.cancelPlan(entry.plan);
    unpin(entry);
  }

  function retireEntry(entry, reason) {
    resetEntry(entry);
    if (residency && typeof residency.releaseOwner === 'function') {
      try { residency.releaseOwner(entry.owner, reason); } catch (_) { /* residency tears down on its own slices */ }
    }
  }

  function loaderCapacity() {
    const presetId = getPresetId();
    if (!modeBytesByPreset.has(presetId)) {
      modeBytesByPreset.set(presetId, (stackFor({ mode: 'adventure', presetId })[0]?.files.length || 0) * FILE_BYTES_ESTIMATE);
    }
    return Math.max(0, needSetFor(presetId).byteBudgetMB * 1024 * 1024 - modeBytesByPreset.get(presetId));
  }

  // Count the departure (including its opening cast), other live reservations and shared
  // resources once. Unleased entries are replaceable under the same loader budget below.
  function speculativeSlots() {
    const held = new Set();
    if (activeSectorId) planTable.forEachSectorKey?.(activeSectorId, key => held.add(key));
    for (const entry of sectorLoads.values()) {
      if (!entry.leases.size) continue;
      const committed = entry.leases.has('arrival');
      for (const item of entry.items) if (committed || planTable.isResident(item.key)) held.add(item.key);
      if (entry.run) for (const item of entry.run.pending) held.add(item.key);
    }
    return Math.max(0, Math.floor(loaderCapacity() / FILE_BYTES_ESTIMATE) - held.size);
  }

  /** Evict least-recently-used unleased entries over budget: non-adjacent to the arrival sector first. */
  function enforceLoaderBudget() {
    const capacity = loaderCapacity();
    let total = 0;
    for (const entry of sectorLoads.values()) total += entry.bytes;
    if (total <= capacity) return 0;
    const arrivalSector = leaseSector.get('arrival') || null;
    const near = new Set(arrivalSector ? neighborsOf(arrivalSector) : []);
    // A sector another lane pinned in residency (the launch cast, a recook) is required even
    // between leases: the loader budget never evicts the next entrance to make room.
    const pinnedSectors = residency && typeof residency.pinnedSectorIds === 'function'
      ? new Set(residency.pinnedSectorIds()) : null;
    const candidates = [...sectorLoads.values()]
      .filter((entry) => entry.leases.size === 0 && !(pinnedSectors && pinnedSectors.has(entry.sectorId)))
      .sort((a, b) => (near.has(a.sectorId) ? 1 : 0) - (near.has(b.sectorId) ? 1 : 0) || a.lastUsed - b.lastUsed);
    let evicted = 0;
    for (const entry of candidates) {
      if (total <= capacity) break;
      total -= entry.bytes;
      retireEntry(entry, 'sector-load-evicted');
      sectorLoads.delete(entry.manifestId);
      if (entryIdBySector.get(entry.sectorId) === entry.manifestId) entryIdBySector.delete(entry.sectorId);
      evicted += 1;
    }
    return evicted;
  }

  function addLease(entry, owner) {
    entry.leases.add(owner);
    touch(entry);
    if (!entry.pinned) {
      entry.pinned = true;
      if (residency && typeof residency.pinSectorResidency === 'function') residency.pinSectorResidency(entry.sectorId);
    }
  }

  function dropLease(entry, owner) {
    if (!entry.leases.delete(owner)) return false;
    entry.handles.delete(owner);
    if (owner === 'arrival') {
      entry.arrivalEpoch = entry.touchEpoch = undefined;
      planTable.demotePlan(entry.plan, DEADLINE_CLASS.RUNWAY);
    }
    if (!entry.leases.size) {
      // Detach immediately. A same-sector retry can take a fresh lease before any lane
      // resumes, but its predecessor can no longer publish to the plan or its failure state.
      entry.run = null;
      planTable.demotePlan(entry.plan, DEADLINE_CLASS.BACKGROUND);
      unpin(entry);
    }
    return true;
  }

  function takeLease(owner, entry) {
    const previousId = leaseSector.get(owner);
    leaseSector.set(owner, entry.sectorId);
    addLease(entry, owner);
    planTable.promotePlan(ensurePlan(entry), owner === 'arrival' ? DEADLINE_CLASS.BLOCKING : DEADLINE_CLASS.RUNWAY);
    if (previousId && previousId !== entry.sectorId) {
      const previous = sectorLoads.get(entryIdBySector.get(previousId));
      if (previous) dropLease(previous, owner);
    }
  }

  async function pacedTurn(deadlineClass = DEADLINE_CLASS.BACKGROUND) {
    // Unveiled legs ride the one frame wallet by their deadline class: a frame already spent parks
    // this leg to the next background turn (bounded, so a permanently busy stretch cannot starve
    // it). Under the veil the player waits, so the leg is BLOCKING and the wallet is the loader's.
    const cls = isVeiled() ? DEADLINE_CLASS.BLOCKING : deadlineClass;
    for (let guard = 0; guard < 4 && wallet.allowanceMs(cls) <= 0; guard += 1) {
      await new Promise((resolve) => postTaskAtBackgroundPriorityBounded(resolve));
    }
  }

  function startRun(entry, { state = null, loadItem = null, concurrency = 2 } = {}) {
    const current = entry.run;
    const speculative = !entry.survival && !entry.leases.has('arrival') && !entry.leases.has('continue') && !isVeiled();
    if (current?.fill) {
      if (current.items !== entry.items || (current.deferred && !speculative)) {
        current.deferred = 0;
        const issued = new Set(current.pending.map(item => item.key));
        for (const item of entry.items) {
          if (issued.has(item.key) || planTable.isResident(item.key)) continue;
          planTable.notePlanKey(item.key, RESOURCE_STATE.REQUESTED);
          current.pending.push(item);
        }
        current.items = entry.items;
      }
      current.fill(concurrency);
      return current.ready;
    }
    const pending = entry.items.filter((item) => !planTable.isResident(item.key));
    const deferred = speculative && pending.length ? Math.max(0, pending.length - speculativeSlots()) : 0;
    pending.length -= deferred;
    if (pending.length === 0) {
      return Promise.resolve(Object.freeze({ sectorId: entry.sectorId, requested: 0, deferred, completed: 0, failed: 0, aborted: false }));
    }
    for (const item of pending) planTable.notePlanKey(item.key, RESOURCE_STATE.REQUESTED);
    let unresolved = 0;
    const failedItems = [];
    const effectiveLoadItem = typeof loadItem === 'function'
      ? loadItem
      : makeDefaultLoadItem(defaultRenderer, 'sector-prewarm');
    const run = { items: entry.items, pending, deferred, fill: null, ready: null, liveKeys: new Set(entry.items.map((item) => item.key)) };
    const isActive = () => entry.run === run && entry.leases.size > 0 && sectorLoads.get(entry.manifestId) === entry;
    entry.run = run;
    run.ready = runBoundedParallel(pending, concurrency, async (item) => {
      await pacedTurn(entry.plan.deadlineClass);
      if (!isActive()) {
        run.fill = null;
        return;
      }
      if (run.liveKeys && !run.liveKeys.has(item.key)) return; // departed while queued: delta only, no decode
      let result = null;
      try {
        if (typeof effectiveLoadItem === 'function') {
          result = await effectiveLoadItem(item, { sectorId: entry.sectorId, owner: entry.owner, isActive, state });
        }
      } catch (error) {
        if (isActive()) { planTable.notePlanKey(item.key, RESOURCE_STATE.FAILED); failedItems.push(item); }
        throw error;
      }
      if (!isActive()) {
        run.fill = null;
        return;
      }
      if (result === null) { unresolved += 1; failedItems.push(item); planTable.notePlanKey(item.key, RESOURCE_STATE.FAILED); return; }
      if (result) collectTexturesFromRecord(result, entry.textures);
      planTable.notePlanKey(item.key, RESOURCE_STATE.DECODED, { sectorId: entry.sectorId });
    }, () => !isActive(), run).then((outcome) => {
      if (!isActive()) return Object.freeze({ sectorId: entry.sectorId, requested: pending.length,
        completed: outcome.completed, failed: outcome.failed, aborted: true });
      // The run reached its end: a file that cannot load is FAILED, keeps the procedural boundary and
      // never holds the veil (logged once, naming the offending keys and families so recovery can
      // say what is missing instead of a bare count). An aborted run leaves its keys REQUESTED.
      entry.failedKeys = failedItems.map((item) => item.key);
      entry.failedFamilies = [...new Set(failedItems.map((item) => item.sources?.values().next().value || item.kind))];
      if ((outcome.failed > 0 || unresolved > 0) && !warnedLoadFailures.has(entry.manifestId)) {
        warnedLoadFailures.add(entry.manifestId);
        warn(`[render] sector load ${entry.sectorId}: ${outcome.failed} failed, ${unresolved} unresolved`
          + ` (keys: ${entry.failedKeys.slice(0, 6).join(', ') || 'none'}; families: ${entry.failedFamilies.join(', ') || 'none'})`
          + '; keeping procedural bodies');
      }
      return Object.freeze({
        sectorId: entry.sectorId, requested: pending.length, deferred: run.deferred, completed: outcome.completed,
        failed: outcome.failed, aborted: outcome.aborted,
        failedKeys: Object.freeze([...entry.failedKeys]),
        failedFamilies: Object.freeze([...entry.failedFamilies]),
      });
    }).finally(() => { if (entry.run === run) entry.run = null; });
    return run.ready;
  }

  function handleFor(entry, owner, run) {
    const handle = Object.freeze({
      sectorId: entry.sectorId,
      manifestIds: entry.manifestIds,
      ready: run,
      cancel: () => entry.handles.get(owner) === handle && releaseSectorLease(entry.sectorId, owner),
    });
    entry.handles.set(owner, handle);
    return handle;
  }

  function releaseSectorLease(sectorId, owner) {
    const sid = sectorId == null ? leaseSector.get(owner) : String(sectorId);
    if (!sid) return false;
    if (leaseSector.get(owner) === sid) leaseSector.delete(owner);
    const id = entryIdBySector.get(sid);
    const entry = id ? sectorLoads.get(id) : null;
    if (!entry) return false;
    const dropped = dropLease(entry, owner);
    enforceLoaderBudget();
    return dropped;
  }

  /**
   * Start readying a destination at background concurrency (jump charge, recoverable death, a
   * continuous-crossing candidate). Idempotent per sector: a second call joins the first. A second
   * destination under the same single-lease owner releases the first one's lease (retarget).
   */
  function prefetchSector(sectorId, { owner = 'charge', state = null, loadItem = null, concurrency = 2, isSurvival = false, arenaId = null, playerShipId = null } = {}) {
    const sid = String(sectorId || '');
    if (!sid) return null;
    // The entry carries the one union for this place: its static stack plus the ordered live
    // overlay (player, tow ends, fitted loadout, restored cargo, wrecks, locally spawned actors).
    const entry = entryForSector(sid, { isSurvival, arenaId, playerShipId, state });
    takeLease(owner, entry);
    const run = startRun(entry, { state, loadItem, concurrency });
    enforceLoaderBudget();
    return handleFor(entry, owner, run);
  }

  /** The tunnel and the arrival: joins an in-flight prefetch, repeats nothing it finished. */
  function loadSector(sectorId, { owner = 'arrival', state = null, loadItem = null, concurrency = 2, isSurvival = false, arenaId = null, playerShipId = null } = {}) {
    return prefetchSector(sectorId, { owner, state, loadItem, concurrency, isSurvival, arenaId, playerShipId });
  }

  /**
   * The arrival conversion at sector:enter: the sector the player now stands in takes the
   * 'arrival' lease (the previous arrival sector's lease goes), the charge/crossing/recovery leases
   * naming it fold into it, and the canonical textures it decoded are pinned for the stay.
   */
  function beginArrival(sectorId, enterEpoch = null, loadOptions = {}) {
    const sid = String(sectorId || '');
    if (!sid) return null;
    const entry = entryForSector(sid, loadOptions);
    const previous = activeSectorId;
    const hadLease = previous && sectorLoads.get(entryIdBySector.get(previous))?.pinned;
    takeLease('arrival', entry);
    if (previous && previous !== sid) {
      // An opening cast can hold the departure directly, without an arrival lease.
      if (!hadLease) releaseSectorPin(previous);
      else {
        castEpoch++;
        inFlightBySector.delete(previous);
      }
    }
    for (const owner of ['charge', 'crossing', 'recovery', 'mission', 'continue']) {
      const heldId = leaseSector.get(owner);
      if (!heldId) continue;
      leaseSector.delete(owner);
      const held = sectorLoads.get(entryIdBySector.get(heldId));
      if (held) dropLease(held, owner);
    }
    if (entry.arrivalEpoch !== enterEpoch) entry.touchEpoch = undefined;
    entry.arrivalEpoch = enterEpoch;
    activeSectorId = sid;
    if (entry.textures.length > 0) pinTextureBankForSector(sid, entry.textures);
    enforceLoaderBudget();
    return entry;
  }

  /** The fenced touch draw of an arrival epoch ran: the one remaining GPU step. */
  function noteTouchDraw(sectorId, enterEpoch = null) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    if (!entry?.leases.has('arrival') || entry.arrivalEpoch !== enterEpoch) return false;
    entry.touchEpoch = enterEpoch;
    return true;
  }

  /** Every file of the stack settled (decoded, or counted failed). */
  function isSectorLoaded(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    return !!entry && entry.run === null && !!entry.plan && planTable.gate(entry.plan).settled;
  }

  /** The Plan of a sector's load, or null: the one thing that answers finished, how far, and who owns it. */
  function planOf(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    return entry ? entry.plan : null;
  }

  /**
   * What the last finished run of a sector's load failed to deliver, named: the failed cast keys
   * and the manifest families they belong to. This is the veil/recovery surface for an
   * unsatisfiable load — a failed file still settles the gate (procedural boundary), but the
   * missing mandatory pieces are named, never an anonymous count. Null when nothing failed.
   */
  function loadFailure(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    if (!entry || entry.failedKeys.length === 0) return null;
    return Object.freeze({
      sectorId: entry.sectorId,
      failedKeys: Object.freeze([...entry.failedKeys]),
      failedFamilies: Object.freeze([...entry.failedFamilies]),
    });
  }

  /** Finished cost over planned cost (0..1) of a sector's load; null when none is known. */
  function loadProgress(sectorId) {
    const plan = planOf(sectorId);
    return plan ? planTable.progress(plan) : null;
  }

  /** Loaded, and the fenced touch draw of the current arrival epoch has run. */
  function isSectorReady(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    return !!entry && isSectorLoaded(sectorId)
      && entry.arrivalEpoch !== undefined && entry.touchEpoch === entry.arrivalEpoch;
  }

  /**
   * Drop an owner's lease. `sectorId` null releases whatever the owner holds (the jump abort carries no
   * target). Decoded files stay cached; the pin goes only when no owner holds the sector.
   */
  function releaseSector(sectorId, { owner = 'charge' } = {}) {
    return releaseSectorLease(sectorId, owner);
  }

  /** Every lease goes (a new game or a loading reset); decoded files stay cached. */
  function releaseAll(reason = 'sector-load-reset') {
    // Opening casts pin directly, without an arrival lease. A same-sector
    // retry must not wait on a canceled decoder or accept its old callback.
    if (activeSectorId && !sectorLoads.get(entryIdBySector.get(activeSectorId))?.pinned) releaseSectorPin(activeSectorId);
    activeSectorId = null;
    castEpoch++;
    inFlightBySector.clear();
    for (const entry of sectorLoads.values()) resetEntry(entry);
    leaseSector.clear();
    return reason;
  }

  /** The renderer is torn down: retire every entry and its residency owner. */
  function dispose(reason = 'renderer-destroyed') {
    releaseAll(reason);
    for (const entry of [...sectorLoads.values()]) retireEntry(entry, reason);
    sectorLoads.clear();
    entryIdBySector.clear();
    leaseSector.clear();
  }

  function leaseTable() {
    const out = {};
    for (const [owner, sid] of leaseSector) out[owner] = sid;
    return Object.freeze(out);
  }

  /**
   * Release active-sector pins for a departed sector. Its assets remain warm in the 256 MiB
   * cross-sector soft LRU cache (instant return jumps) and only evict under memory pressure.
   */
  function releaseSectorPin(sectorId) {
    const sid = String(sectorId || '');
    if (!sid) return false;
    unpinTextureBankSector(sid);
    if (residency && typeof residency.unpinSectorResidency === 'function') {
      residency.unpinSectorResidency(sid);
    }
    if (activeSectorId === sid) {
      activeSectorId = null;
      castEpoch++;
      inFlightBySector.delete(sid);
    }
    return true;
  }

  function noteArchetypeEvicted(key) {
    if (!key) return;
    planTable.noteEvicted(key);
  }

  function isSectorCastResident(sectorId, state = null) {
    const sid = String(sectorId || '');
    if (!sid) return false;
    if (!state) return planTable.sectorResident(sid);
    const manifest = collectSectorCastSpecs(state, sid, options);
    return diffSectorCastManifest(manifest, residentKeys).length === 0;
  }

  function stats() {
    return Object.freeze({
      activeSectorId,
      loaderEntries: sectorLoads.size,
      leases: leaseTable(),
      residentArchetypes: planTable.residentCount(),
      trackedSectors: planTable.trackedSectors(),
      inFlightSectors: inFlightBySector.size,
    });
  }

  return Object.freeze({
    prepareSectorCast,
    prefetchSector,
    loadSector,
    releaseSector,
    beginArrival,
    noteTouchDraw,
    isSectorLoaded,
    isSectorReady,
    planOf,
    loadFailure,
    loadProgress,
    leaseTable,
    releaseAll,
    dispose,
    releaseSectorPin,
    noteArchetypeEvicted,
    isSectorCastResident,
    stats,
  });
}

/**
 * The jump machine's triggers for the sector loader. Sector travel is data, never a prediction:
 * each trigger leases the destination under its own owner. The charge window (about 3 s) is the
 * lead time. The tunnel start joins the charge prefetch and must NOT arm the sector shell veil
 * (that latch freezes the full-tick systems that carry the tunnel to sector:enter). The abort
 * releases by owner, only the charge lease.
 */
export function wireSectorLoaderTriggers(onBus, getBank, state) {
  const prefetchDestination = (sectorId, owner) => {
    const bank = getBank();
    const exact = sectorId == null ? null : String(sectorId);
    if (!bank || !exact) return null;
    return bank.prefetchSector(exact, { owner, state });
  };
  onBus('jump:chargeStart', ({ targetSectorId } = {}) => {
    prefetchDestination(targetSectorId, 'charge');
  }, { presentation: true });
  onBus('jump:unfiledConfirmed', ({ returnSectorId } = {}) => {
    prefetchDestination(returnSectorId, 'charge');
  }, { presentation: true });
  onBus('jump:start', ({ to } = {}) => {
    const bank = getBank();
    if (!bank) return;
    const target = to != null ? String(to) : bank.leaseTable().charge;
    if (target) bank.loadSector(target, { owner: 'charge', state });
  });
  // Free-flight membership latches a candidate MEMBERSHIP_DWELL_S before the continuous
  // enterSector: that dwell is the crossing's lead. One crossing lease; a new candidate replaces it.
  onBus('sector:membershipCandidate', ({ sectorId } = {}) => {
    prefetchDestination(sectorId, 'crossing');
  }, { presentation: true });
  // A recoverable defeat fixes its recovery dock in the receipt while the after-action modal
  // dwells: the destination loads through that window.
  onBus('player:death', ({ recoverable, recovery } = {}) => {
    const targetSectorId = recovery && recovery.sectorId;
    if (recoverable !== true || targetSectorId == null) return;
    if (String(targetSectorId) === String(state && state.world && state.world.currentSectorId || '')) return;
    prefetchDestination(targetSectorId, 'recovery');
  });
  onBus('jump:chargeAbort', () => {
    const bank = getBank();
    if (bank) bank.releaseSector(null, { owner: 'charge' });
  });
  // The mission system publishes the destination of its targets at accept and on jump intent. A null
  // destination means the current sector's rows already apply. `mission` is a single-lease owner like
  // `charge`: a second destination replaces the first, the arrival folds it, and a finished mission releases it.
  onBus('mission:targetsProjected', ({ destSectorId } = {}) => {
    if (destSectorId == null) return;
    if (String(destSectorId) === String(state && state.world && state.world.currentSectorId || '')) return;
    prefetchDestination(destSectorId, 'mission');
  });
  const releaseMission = () => {
    const bank = getBank();
    if (bank) bank.releaseSector(null, { owner: 'mission' });
  };
  onBus('mission:completed', releaseMission);
  onBus('mission:failed', releaseMission);
}
