// Universal Sector Archetype Bank.
//
// Coordinates closed-cast sector preloading and pinning so all unique models and canonical
// textures for the active sector (peak Adventure sector static cast = 47.4 MB VRAM) stay
// GPU-resident for the entire stay in that sector, while predicted jump destinations stream
// only their delta ahead of arrival.

import { levelStackFor } from './contentManifest.js';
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
import { RENDER_PACKAGE_PILOTS } from './renderPackageManifest.js';

const RELEASE_PARTS_PREFIX = 'assets/ships/release/parts/';

let pilotLookupCache = null;

function getPilotLookup() {
  if (pilotLookupCache) return pilotLookupCache;
  const bySource = new Map();
  const byRelPath = new Map();
  const byBaseName = new Map();
  const byRuntimeId = new Map();
  const byKey = new Map();
  for (const pilot of RENDER_PACKAGE_PILOTS || []) {
    if (!pilot || !pilot.sourceUrl) continue;
    const src = String(pilot.sourceUrl).replace(/\\/g, '/').replace(/^\.\//, '');
    bySource.set(src.toLowerCase(), pilot);
    if (src.startsWith(RELEASE_PARTS_PREFIX)) {
      byRelPath.set(src.slice(RELEASE_PARTS_PREFIX.length).toLowerCase(), pilot);
    }
    const base = src.split('/').pop().replace(/\.glb$/i, '').toLowerCase();
    if (base && !byBaseName.has(base)) byBaseName.set(base, pilot);
    if (pilot.runtimeAssetId) {
      const rid = String(pilot.runtimeAssetId).toLowerCase();
      if (!byRuntimeId.has(rid)) byRuntimeId.set(rid, pilot);
    }
    if (pilot.key) {
      const k = String(pilot.key).toLowerCase();
      if (!byKey.has(k)) byKey.set(k, pilot);
    }
  }
  pilotLookupCache = { bySource, byRelPath, byBaseName, byRuntimeId, byKey };
  return pilotLookupCache;
}

/**
 * Resolve a closed-cast manifest entry (`ref`, `kind`) to its canonical `{ url, slot }`
 * load target in `assets/ships/release/parts/`, or null if it has no packaged GLB file.
 */
export function resolveSectorCastItemLoadSpec(item) {
  const raw = typeof item === 'string' ? item : item?.ref;
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const lookup = getPilotLookup();
  const pilot = lookup.bySource.get(lower)
    || lookup.byRelPath.get(lower)
    || lookup.byRuntimeId.get(lower)
    || lookup.byRuntimeId.get(`sf_${lower}`)
    || lookup.byBaseName.get(lower.replace(/\.glb$/i, ''))
    || lookup.byKey.get(lower.replace(/_/g, '-'));
  if (pilot && pilot.sourceUrl) {
    return Object.freeze({
      url: pilot.sourceUrl,
      slot: pilot.slot || ((item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place'),
    });
  }
  if (/\.glb$/i.test(clean)) {
    const url = clean.startsWith('assets/') ? clean : `${RELEASE_PARTS_PREFIX}${clean}`;
    const slot = (item?.kind === 'ship' || item?.kind === 'enemy' || item?.kind === 'player') ? 'hull' : 'place';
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

function addCastItem(byKey, ref, kind, sourceTag) {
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
  byKey.set(key, { key, ref: resolved, kind, priority, sources: new Set(sourceTag ? [sourceTag] : []) });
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
        for (const file of row.files) addCastItem(byKey, file, castKindOfRow(row), row.family);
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
  const resident = residentKeySet instanceof Set ? residentKeySet : new Set(residentKeySet || []);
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
  const loadedKeysBySector = new Map(); // sectorId -> Set<string>
  const residentArchetypeKeys = new Set();
  const inFlightBySector = new Map(); // sectorId -> Promise
  let activeSectorId = null;
  let predictedSectorId = null;

  function makeDefaultLoadItem(renderer, role) {
    if (!renderer || !renderer.domElement) return null;
    return async (item, { sectorId }) => {
      const spec = resolveSectorCastItemLoadSpec(item);
      if (!spec) return null;
      return loadAuthoredPart(spec.url, {
        renderer,
        slot: spec.slot,
        optional: true,
        residencyRole: role,
        sectorId,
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

    const pending = diffSectorCastManifest(manifest, residentArchetypeKeys);
    if (inFlightBySector.has(sid)) {
      await inFlightBySector.get(sid);
    }

    const loadedSet = loadedKeysBySector.get(sid) || new Set();
    loadedKeysBySector.set(sid, loadedSet);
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
        loadedSet.add(item.key);
        residentArchetypeKeys.add(item.key);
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
      residentCount: residentArchetypeKeys.size,
    });
  }

  /**
   * Stream only the uncached delta for a predicted jump destination (jump-gate approach or
   * jump:chargeStart). Uses lower background concurrency so live flight stays smooth.
   */
  async function preloadPredictedSectorDelta({
    targetSectorId,
    state,
    loadItem,
    concurrency = Math.max(2, Math.floor(defaultConcurrency() / 2)),
    isAborted = null,
  } = {}) {
    const target = String(targetSectorId || '');
    if (!target || target === activeSectorId) {
      return { sectorId: target || null, skipped: true, reason: 'already-active' };
    }
    predictedSectorId = target;
    return prepareSectorCast({
      sectorId: target,
      state,
      loadItem,
      concurrency,
      isAborted: () => (typeof isAborted === 'function' && isAborted())
        || predictedSectorId !== target
        || activeSectorId === target,
      pinActive: false,
    });
  }

  function cancelPredictedPreload() {
    predictedSectorId = null;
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
    const norm = String(key).toLowerCase();
    residentArchetypeKeys.delete(norm);
    for (const set of loadedKeysBySector.values()) set.delete(norm);
  }

  function isSectorCastResident(sectorId, state = null) {
    const sid = String(sectorId || '');
    if (!sid) return false;
    if (!state) return (loadedKeysBySector.get(sid)?.size || 0) > 0;
    const manifest = collectSectorCastSpecs(state, sid);
    return diffSectorCastManifest(manifest, residentArchetypeKeys).length === 0;
  }

  function stats() {
    return Object.freeze({
      activeSectorId,
      predictedSectorId,
      residentArchetypes: residentArchetypeKeys.size,
      trackedSectors: loadedKeysBySector.size,
      inFlightSectors: inFlightBySector.size,
    });
  }

  return Object.freeze({
    prepareSectorCast,
    preloadPredictedSectorDelta,
    cancelPredictedPreload,
    releaseSectorPin,
    noteArchetypeEvicted,
    isSectorCastResident,
    stats,
  });
}
