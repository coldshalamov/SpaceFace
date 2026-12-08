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
// The archetype step (the `bodies` step of a load): once a sector's files settled, the loader reads the
// cooked record of each level tier (assets/cooked/archetypes.<level>.json, registerLevel) and hands the
// level's keys to the renderer's `makeBodiesResident`, which appends the missing archetypes to the live
// instance layer (append-only; existing keys and buffers untouched) and proves each new draw key. It runs
// inside the same run as the file decode, so the charge prefetch does it during the jump charge and the
// tunnel, and isSectorLoaded only turns true after it. Leaving a sector drops the level's keys from the bank.
// A bounded LRU keyed on the sector-tier manifest id keeps recent destinations; it never evicts a
// leased sector (the one the player stands in holds the 'arrival' lease).
//
// prepareSectorCast below is the launch warm's pinned closed-cast preload (the opening owns it).

import { levelStackFor, needSetFor } from './contentManifest.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { DEADLINE_CLASS, RESOURCE_STATE, createFrameWallet, createResidencyPlanTable } from './residencyManager.js';
import { postTaskAtBackgroundPriorityBounded } from '../core/backgroundPost.js';
import {
  WHOLE_SHIP_FILE_BY_DEF_ID,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID,
  WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
} from '../data/wholeShipVisualIdentity.js';
import { EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { WRECK_AFTERMATH_PLACE_FILE_BY_ID } from '../data/wreckAftermathDressing.js';
import { resolveDecodeTaskBudgetLimit } from './decodeTaskBudget.js';
import { pinTextureBankForSector, unpinTextureBankSector } from './textureBank.js';
import { loadAuthoredPart } from './assetLoader.js';
import { lookupAsset } from './assetIndex.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';

const ARCHETYPE_TABLE_ROOT = 'assets/cooked/';
const ARCHETYPE_TABLE_INDEX = `${ARCHETYPE_TABLE_ROOT}archetypes.index.json`;

/** One cooked level table as the loader reads it: { levelId, records: { key: record } } -> a frozen summary. */
export function summarizeLevelTable(levelId, table) {
  const records = table && typeof table === 'object' && table.records && typeof table.records === 'object' ? table.records : {};
  const keys = Object.keys(records).sort();
  const families = new Set();
  const ids = new Map(); // family -> Set of ids
  let budget = 0;
  for (const key of keys) {
    const record = records[key] || {};
    const family = String(record.family || key.split('|')[0]);
    families.add(family);
    if (!ids.has(family)) ids.set(family, new Set());
    ids.get(family).add(String(record.id != null ? record.id : key.split('|')[1] || ''));
    budget += Number(record.budget) || 0;
  }
  return Object.freeze({ levelId: String(levelId), keys: Object.freeze(keys), records, families, idsByFamily: ids, budget });
}

/** Default reader of a cooked level table: the index names the file, the table is fetched once. */
export function createCookedTableReader({ fetchJson = null } = {}) {
  const load = fetchJson || (async (path) => {
    if (typeof globalThis.fetch !== 'function') return null;
    const response = await globalThis.fetch(runtimeAssetUrl(path, import.meta.url));
    return response && response.ok ? response.json() : null;
  });
  let indexPromise = null;
  const tables = new Map();
  return async function readLevelTable(levelId) {
    const id = String(levelId);
    if (tables.has(id)) return tables.get(id);
    if (!indexPromise) indexPromise = Promise.resolve(load(ARCHETYPE_TABLE_INDEX)).catch(() => null);
    const index = await indexPromise;
    const row = index && Array.isArray(index.levels) ? index.levels.find((level) => level.levelId === id) : null;
    const promise = row ? Promise.resolve(load(`${ARCHETYPE_TABLE_ROOT}${row.file}`)).catch(() => null) : Promise.resolve(null);
    tables.set(id, promise);
    return promise;
  };
}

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
      slot: entry.slot || item?.slot || ((item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place'),
    });
  }
  if (/\.glb$/i.test(clean)) {
    const url = clean.startsWith('assets/') ? clean : `${RELEASE_PARTS_PREFIX}${clean}`;
    const slot = item?.slot || (item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place';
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
  player: 0, station: 1, gate: 1, ship: 2, enemy: 2, rock: 3, wreck: 4, payload: 4, place: 5, dressing: 6,
});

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

function addCastItem(byKey, ref, kind, sourceTag, slot = null) {
  const resolved = normalizePlaceRef(ref);
  if (!resolved) return;
  // Procedural fauna/machine identifiers have no GLB asset file.
  if (/^(alien_growth_|machine_)/.test(resolved)) return;
  const key = resolved.toLowerCase();
  const priority = SECTOR_CAST_PRIORITY[kind] ?? 6;
  const existing = byKey.get(key);
  if (existing) {
    if (priority < existing.priority) {
      existing.priority = priority;
      existing.kind = kind;
    }
    if (sourceTag) existing.sources.add(sourceTag);
    return;
  }
  byKey.set(key, { key, ref: resolved, kind, priority, sources: new Set(sourceTag ? [sourceTag] : []), ...(slot ? { slot } : null) });
}

function inspectObjectIntoCast(byKey, obj, defaultKind, sourceTag) {
  if (!obj || typeof obj !== 'object') return;
  const data = obj.data || {};
  const kind = obj.isPlayer === true
    ? 'player'
    : obj.type === 'station'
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
  if (data.placeId) addCastItem(byKey, data.placeId, kind, sourceTag);
  if (data.archetypeGlb) addCastItem(byKey, data.archetypeGlb, kind, sourceTag);
  if (data.authoredPayloadAssetId) addCastItem(byKey, data.authoredPayloadAssetId, kind, sourceTag);
  if (data.rockPlaceId) addCastItem(byKey, data.rockPlaceId, 'rock', sourceTag);
  if (obj.placeId) addCastItem(byKey, obj.placeId, kind, sourceTag);
  if (data.defId) addCastItem(byKey, WHOLE_SHIP_FILE_BY_DEF_ID?.[data.defId] || data.defId, kind, sourceTag);
  if (data.hostileId && WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[data.hostileId]) {
    addCastItem(byKey, WHOLE_SHIP_FILE_BY_HOSTILE_ID[data.hostileId], 'enemy', sourceTag);
  }
  if (data.trafficRole && WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE?.[data.trafficRole]) {
    addCastItem(byKey, WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE[data.trafficRole], 'ship', sourceTag);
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

/**
 * The cast items one level stack names, minus its mode tier (the mode tier is resident from
 * launch). Pure: the manifest rows only, never the live world, so a load's file set is fixed the
 * moment it starts and cannot grow while arrival materialization spawns.
 */
export function stackCastItems(stack, { includeMode = false } = {}) {
  const byKey = new Map();
  for (const level of stack || []) {
    // An Adventure launch keeps its mode tier resident; a Swarm run has nothing resident, so its
    // load is the whole stack, mode tier (every hull the run can field) included.
    if (level.tier === 'mode' && !includeMode) continue;
    for (const row of level.rows) {
      for (const file of row.files) addCastItem(byKey, file, castKindOfRow(row), row.family, row.slot);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => a.priority - b.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * The closed visual cast for `sectorId` (an Adventure sector) or a Swarm run (`options.isSurvival`
 * or `state.run.kind === 'survival'`): every file the manifest rows of that level stack name, plus
 * the live entities, dressing rows, field rocks and far actors the world holds. The static part is
 * state-tolerant: a null state still gives the whole closed list.
 */
export function collectSectorCastSpecs(state, sectorId = null, options = {}) {
  const sid = String(sectorId || state?.world?.currentSectorId || state?.world?.activeSector?.id || '');
  const isSurvival = options.isSurvival === true || state?.run?.kind === 'survival';
  const byKey = new Map();

  // 1. The manifest's closed list for this level stack.
  if (options.includeAmbientShips !== false) {
    const stack = isSurvival
      ? levelStackFor({ mode: 'swarm', arenaId: options.arenaId || state?.run?.arenaId || null })
      : levelStackFor({ mode: 'adventure', sectorId: sid || null });
    for (const level of stack) {
      for (const row of level.rows) {
        for (const file of row.files) addCastItem(byKey, file, castKindOfRow(row), row.family, row.slot);
      }
    }
  }

  // 2. What the live world holds: entities, dressing rows, field rocks, shelved far actors.
  const entities = Array.isArray(state?.entityList) ? state.entityList : [...(state?.entities?.values?.() || [])];
  for (const entity of entities) {
    if (!entity || entity.alive === false) continue;
    const home = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId || null;
    if (entity.isPlayer !== true && sid && home && String(home) !== sid) continue;
    inspectObjectIntoCast(byKey, entity, 'place', 'entity');
  }
  const live = (rows, kind, tag) => {
    for (const row of rows || []) {
      if (!row || row.alive === false) continue;
      const home = row.homeSectorId || row.data?.homeSectorId || null;
      if (sid && home && String(home) !== sid) continue;
      inspectObjectIntoCast(byKey, row, kind, tag);
    }
  };
  live(state?.world?.dressing?.rows, 'dressing', 'dressing');
  live(state?.world?.asteroidField?.rocks, 'rock', 'asteroid-field');
  live(state?.world?.farActors?.rows, 'ship', 'far-actor');

  const items = [...byKey.values()]
    .map((entry) => Object.freeze({
      key: entry.key, ref: entry.ref, kind: entry.kind, priority: entry.priority, sources: Object.freeze([...entry.sources].sort()),
    }))
    .sort((a, b) => a.priority - b.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return Object.freeze({ schema: 'spaceface.sectorCast.v1', sectorId: sid || null, isSurvival, items: Object.freeze(items) });
}

export function sectorCastSummary(cast) {
  const byKind = {};
  for (const item of cast?.items || []) byKind[item.kind] = (byKind[item.kind] || 0) + 1;
  return Object.freeze({ sectorId: cast?.sectorId || null, total: cast?.items?.length || 0, byKind: Object.freeze(byKind) });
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

async function runBoundedParallel(items, concurrency, workerFn, isAborted) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return { completed: 0, failed: 0, aborted: false };
  const limit = Math.max(1, Math.min(list.length, Math.floor(concurrency) || 4));
  let cursor = 0;
  let completed = 0;
  let failed = 0;
  let aborted = false;

  const lane = async () => {
    while (cursor < list.length) {
      if (typeof isAborted === 'function' && isAborted()) {
        aborted = true;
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
  await Promise.all(Array.from({ length: limit }, lane));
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
  const readLevelTable = typeof options.readLevelTable === 'function' ? options.readLevelTable : createCookedTableReader();
  const makeBodiesResident = typeof options.makeBodiesResident === 'function' ? options.makeBodiesResident : null;
  // Asked once per load: false when the renderer holds no crowd registry to append to (the default launch), so
  // the step is skipped outright: no table fetch and no extra await before the run clears.
  const bodiesAvailable = typeof options.bodiesAvailable === 'function' ? options.bodiesAvailable : () => true;
  const registeredLevels = new Map(); // levelId -> summary (registerLevel)
  let activeSectorId = null;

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
  } = {}) {
    const sid = String(sectorId || state?.world?.currentSectorId || '');
    if (!sid) return { sectorId: null, skipped: true, reason: 'missing-sector-id' };

    const manifest = collectSectorCastSpecs(state, sid);
    if (pinActive) {
      if (activeSectorId && activeSectorId !== sid) {
        releaseSectorPin(activeSectorId);
      }
      activeSectorId = sid;
      if (residency && typeof residency.pinSectorResidency === 'function') {
        residency.pinSectorResidency(sid);
      }
    }

    const pending = diffSectorCastManifest(manifest, residentKeys);
    if (inFlightBySector.has(sid)) {
      await inFlightBySector.get(sid);
    }

    const texturesToPin = [];
    const effectiveLoadItem = typeof loadItem === 'function'
      ? loadItem
      : makeDefaultLoadItem(defaultRenderer, pinActive ? 'sector-cast-bank' : 'sector-cast-predicted');

    const work = runBoundedParallel(
      pending,
      concurrency,
      async (item) => {
        if (typeof effectiveLoadItem === 'function') {
          const result = await effectiveLoadItem(item, { sectorId: sid, manifest });
          if (result === null) return;
          if (result) collectTexturesFromRecord(result, texturesToPin);
        }
        planTable.notePlanKey(item.key, RESOURCE_STATE.DECODED, { sectorId: sid });
      },
      isAborted,
    );
    inFlightBySector.set(sid, work);
    let outcome;
    try {
      outcome = await work;
    } finally {
      if (inFlightBySector.get(sid) === work) inFlightBySector.delete(sid);
    }

    if (pinActive && texturesToPin.length > 0) {
      pinTextureBankForSector(sid, texturesToPin);
    }
    return Object.freeze({
      sectorId: sid,
      summary: sectorCastSummary(manifest),
      requested: pending.length,
      completed: outcome.completed,
      failed: outcome.failed,
      aborted: outcome.aborted,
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
  const stackFor = typeof options.stackFor === 'function' ? options.stackFor : levelStackFor;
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

  function entryForSector(sid, loadOptions = {}) {
    const known = entryIdBySector.get(sid);
    if (known && sectorLoads.has(known)) return sectorLoads.get(known);
    const stack = loadStackFor(sid, loadOptions);
    const sectorTier = stack.find((level) => level.tier === 'sector') || stack[stack.length - 1];
    const manifestId = (sectorTier && sectorTier.manifestId) || `sector:${sid}`;
    let entry = sectorLoads.get(manifestId);
    if (!entry) {
      const items = stackCastItems(stack, { includeMode: loadOptions.isSurvival === true });
      entry = {
        sectorId: sid,
        manifestId,
        manifestIds: Object.freeze(stack.filter((level) => level.tier !== 'mode').map((level) => level.manifestId)),
        // The cooked tables are keyed on the bare levelId ('sector:sector_helios_prime'), not the hashed manifestId.
        levelIds: Object.freeze(stack.filter((level) => level.tier !== 'mode').map((level) => level.levelId)),
        items,
        bytes: items.length * FILE_BYTES_ESTIMATE,
        leases: new Set(),
        lastUsed: 0,
        owner: Object.freeze({ type: 'asset-incoming-sector', sectorId: sid, generation: ++ownerGeneration }),
        pinned: false,
        run: null,
        plan: null,
        textures: [],
        touchEpoch: undefined,
        arrivalEpoch: undefined,
        survival: loadOptions.isSurvival === true,
      };
      sectorLoads.set(manifestId, entry);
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

  function retireEntry(entry, reason) {
    entry.leases.clear();
    planTable.cancelPlan(entry.plan);
    if (entry.pinned) {
      entry.pinned = false;
      unpinTextureBankSector(entry.sectorId);
      if (residency && typeof residency.unpinSectorResidency === 'function') residency.unpinSectorResidency(entry.sectorId);
    }
    if (residency && typeof residency.releaseOwner === 'function') {
      try { residency.releaseOwner(entry.owner, reason); } catch (_) { /* residency tears down on its own slices */ }
    }
  }

  /** Evict least-recently-used unleased entries over budget: non-adjacent to the arrival sector first. */
  function enforceLoaderBudget() {
    const need = needSetFor(getPresetId());
    const presetId = getPresetId();
    if (!modeBytesByPreset.has(presetId)) {
      modeBytesByPreset.set(presetId, (stackFor({ mode: 'adventure', presetId })[0]?.files.length || 0) * FILE_BYTES_ESTIMATE);
    }
    const modeBytes = modeBytesByPreset.get(presetId);
    const capacity = Math.max(0, need.byteBudgetMB * 1024 * 1024 - modeBytes);
    let total = 0;
    for (const entry of sectorLoads.values()) total += entry.bytes;
    if (total <= capacity) return 0;
    const arrivalSector = leaseSector.get('arrival') || null;
    const near = new Set(arrivalSector ? neighborsOf(arrivalSector) : []);
    const candidates = [...sectorLoads.values()]
      .filter((entry) => entry.leases.size === 0)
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
    // The arrival lease went while files may still be pending: the Plan is a runway again (or nothing's).
    if (owner === 'arrival' && entry.plan) planTable.demotePlan(entry.plan, entry.leases.size > 0 ? DEADLINE_CLASS.RUNWAY : DEADLINE_CLASS.BACKGROUND);
    if (entry.leases.size === 0) {
      // Leaving a sector releases its keys: the next visit reads its cooked tables again.
      for (const levelId of entry.levelIds) registeredLevels.delete(levelId);
      entry.bodies = null;
    }
    if (entry.leases.size === 0 && entry.pinned) {
      // Pin goes; the decoded files stay cached and evictable (disposal is residency's own slices).
      entry.pinned = false;
      unpinTextureBankSector(entry.sectorId);
      if (residency && typeof residency.unpinSectorResidency === 'function') residency.unpinSectorResidency(entry.sectorId);
    }
    return true;
  }

  function takeLease(owner, entry) {
    const previousId = leaseSector.get(owner);
    if (previousId && previousId !== entry.sectorId) {
      const previous = sectorLoads.get(entryIdBySector.get(previousId));
      if (previous) dropLease(previous, owner);
    }
    leaseSector.set(owner, entry.sectorId);
    addLease(entry, owner);
    // A charge prefetch that the arrival joins becomes BLOCKING (the veil waits on it); every other
    // owner makes or keeps it a runway load.
    planTable.promotePlan(ensurePlan(entry), owner === 'arrival' ? DEADLINE_CLASS.BLOCKING : DEADLINE_CLASS.RUNWAY);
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

  /** Register one cooked level table (the tier records of a level); returns its summary. */
  function registerLevel(levelId, table) {
    const summary = summarizeLevelTable(levelId, table);
    registeredLevels.set(summary.levelId, summary);
    return summary;
  }

  /** The keys the bank holds for the levels of a sector (what leaving it releases). */
  function levelKeys(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    const out = [];
    if (entry) for (const levelId of entry.levelIds) { const level = registeredLevels.get(levelId); if (level) out.push(...level.keys); }
    return out;
  }

  /**
   * The `bodies` step of one sector load: read each tier's cooked table, register it, hand the levels to the
   * renderer to append to the instance layer. Once per entry; an abort leaves it to run again.
   */
  async function runBodiesStep(entry, { state = null, isActive = () => true } = {}) {
    if (entry.bodies) return entry.bodies;
    if (!makeBodiesResident) return null;
    const started = Date.now();
    const levels = [];
    for (const levelId of entry.levelIds) {
      if (!isActive()) return null;
      let level = registeredLevels.get(levelId);
      if (!level) {
        let table = null;
        try { table = await readLevelTable(levelId); } catch (_) { table = null; }
        if (table) level = registerLevel(levelId, table);
      }
      if (level) levels.push(level);
    }
    if (!isActive()) return null;
    let report = null;
    try {
      report = await makeBodiesResident({ sectorId: entry.sectorId, levels, state, isActive });
    } catch (error) {
      warn(`[render] sector load ${entry.sectorId}: bodies step failed; ${(error && error.message) || error}`);
      report = { ok: false, error: String((error && error.message) || error) };
    }
    if (!isActive()) return null;
    entry.bodies = Object.freeze({ levels: levels.map((level) => level.levelId), keys: levels.reduce((n, level) => n + level.keys.length, 0), ms: Date.now() - started, report });
    return entry.bodies;
  }

  function startRun(entry, { state = null, loadItem = null, concurrency = 2 } = {}) {
    if (entry.run) return entry.run;
    const filesRun = startFileRun(entry, { state, loadItem, concurrency });
    const isActive = () => entry.leases.size > 0 && sectorLoads.get(entry.manifestId) === entry;
    const run = filesRun.then((outcome) => {
      if (!makeBodiesResident || !bodiesAvailable()) return outcome;
      return runBodiesAndJoin(outcome);
    }).finally(() => { if (entry.run === run) entry.run = null; });
    const runBodiesAndJoin = async (outcome) => {
      const bodies = await runBodiesStep(entry, { state, isActive });
      return bodies ? Object.freeze({ ...outcome, bodies }) : outcome;
    };
    entry.run = run;
    return run;
  }

  function startFileRun(entry, { state = null, loadItem = null, concurrency = 2 } = {}) {
    const plan = ensurePlan(entry);
    const pending = entry.items.filter((item) => !planTable.isResident(item.key));
    if (pending.length === 0) {
      return Promise.resolve(Object.freeze({ sectorId: entry.sectorId, requested: 0, completed: 0, failed: 0, aborted: false }));
    }
    for (const item of pending) planTable.notePlanKey(item.key, RESOURCE_STATE.REQUESTED);
    let unresolved = 0;
    const effectiveLoadItem = typeof loadItem === 'function'
      ? loadItem
      : makeDefaultLoadItem(defaultRenderer, 'sector-prewarm');
    const isActive = () => entry.leases.size > 0 && sectorLoads.get(entry.manifestId) === entry;
    const chained = runBoundedParallel(pending, concurrency, async (item) => {
      await pacedTurn(plan.deadlineClass);
      if (!isActive()) return;
      let result = null;
      try {
        if (typeof effectiveLoadItem === 'function') {
          result = await effectiveLoadItem(item, { sectorId: entry.sectorId, owner: entry.owner, isActive, state });
        }
      } catch (error) {
        planTable.notePlanKey(item.key, RESOURCE_STATE.FAILED);
        throw error;
      }
      if (result === null) { unresolved += 1; planTable.notePlanKey(item.key, RESOURCE_STATE.FAILED); return; }
      if (result) collectTexturesFromRecord(result, entry.textures);
      planTable.notePlanKey(item.key, RESOURCE_STATE.DECODED, { sectorId: entry.sectorId });
    }, () => !isActive()).then((outcome) => {
      // The run reached its end: a file that cannot load is FAILED, keeps the procedural boundary and
      // never holds the veil (logged once). An aborted run leaves its keys REQUESTED, never open.
      if ((outcome.failed > 0 || unresolved > 0) && !warnedLoadFailures.has(entry.manifestId)) {
        warnedLoadFailures.add(entry.manifestId);
        warn(`[render] sector load ${entry.sectorId}: ${outcome.failed} failed, ${unresolved} unresolved; keeping procedural bodies`);
      }
      return Object.freeze({
        sectorId: entry.sectorId, requested: pending.length, completed: outcome.completed,
        failed: outcome.failed, aborted: outcome.aborted,
      });
    });
    return chained;
  }

  function handleFor(entry, owner, run) {
    return Object.freeze({
      sectorId: entry.sectorId,
      manifestIds: entry.manifestIds,
      ready: run,
      cancel: () => releaseSectorLease(entry.sectorId, owner),
    });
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
    const entry = entryForSector(sid, { isSurvival, arenaId, playerShipId });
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
    // The arrival lease first, so folding the charge lease in never leaves the sector with no owner
    // (an unowned sector releases its archetype keys).
    takeLease('arrival', entry);
    // A charge lease naming this sector folds into the arrival; a candidate or recovery lease for
    // anywhere else is a plan the player did not take, and goes with this enter.
    if (leaseSector.get('charge') === sid) { leaseSector.delete('charge'); dropLease(entry, 'charge'); }
    for (const owner of ['crossing', 'recovery', 'mission']) {
      const heldId = leaseSector.get(owner);
      if (!heldId) continue;
      leaseSector.delete(owner);
      const held = sectorLoads.get(entryIdBySector.get(heldId));
      if (held && held !== entry) dropLease(held, owner);
      else if (held) dropLease(held, owner);
    }
    entry.arrivalEpoch = enterEpoch;
    entry.touchEpoch = undefined;
    activeSectorId = sid;
    if (entry.textures.length > 0) pinTextureBankForSector(sid, entry.textures);
    enforceLoaderBudget();
    return entry;
  }

  /** The fenced touch draw of an arrival epoch ran: the one remaining GPU step. */
  function noteTouchDraw(sectorId, enterEpoch = null) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    if (!entry || entry.arrivalEpoch !== enterEpoch) return false;
    entry.touchEpoch = enterEpoch;
    return true;
  }

  /** Every file of the stack settled (decoded, or counted failed). */
  function isSectorLoaded(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    return !!entry && entry.run === null && !!entry.plan && planTable.gate(entry.plan).complete;
  }

  /** The Plan of a sector's load, or null: the one thing that answers finished, how far, and who owns it. */
  function planOf(sectorId) {
    const id = entryIdBySector.get(String(sectorId || ''));
    const entry = id ? sectorLoads.get(id) : null;
    return entry ? entry.plan : null;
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
    for (const entry of sectorLoads.values()) {
      entry.leases.clear();
      planTable.cancelPlan(entry.plan);
      if (entry.pinned) {
        entry.pinned = false;
        unpinTextureBankSector(entry.sectorId);
        if (residency && typeof residency.unpinSectorResidency === 'function') residency.unpinSectorResidency(entry.sectorId);
      }
    }
    leaseSector.clear();
    registeredLevels.clear();
    return reason;
  }

  /** The renderer is torn down: retire every entry and its residency owner. */
  function dispose(reason = 'renderer-destroyed') {
    for (const entry of [...sectorLoads.values()]) retireEntry(entry, reason);
    sectorLoads.clear();
    entryIdBySector.clear();
    leaseSector.clear();
  }

  /** The load requests ({ url, slot }) of a sector's stack, for callers that need the decoded records. */
  function sectorLoadRequests(sectorId, loadOptions = {}) {
    const sid = String(sectorId || '');
    if (!sid) return [];
    const entry = entryForSector(sid, loadOptions);
    const out = [];
    for (const item of entry.items) {
      const spec = resolveSectorCastItemLoadSpec(item);
      if (spec) out.push({ url: spec.url, slot: spec.slot });
    }
    return out;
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
    if (activeSectorId === sid) activeSectorId = null;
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
    const manifest = collectSectorCastSpecs(state, sid);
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
    registerLevel,
    levelKeys,
    prefetchSector,
    loadSector,
    releaseSector,
    beginArrival,
    noteTouchDraw,
    isSectorLoaded,
    isSectorReady,
    planOf,
    loadProgress,
    leaseTable,
    releaseAll,
    dispose,
    sectorLoadRequests,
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
