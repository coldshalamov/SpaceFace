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
//   isSectorReady(id)   files settled and the fenced touch draw of the arrival epoch is done.
// A bounded LRU keyed on the sector-tier manifest id keeps recent destinations; it never evicts a
// leased sector (the one the player stands in holds the 'arrival' lease).
//
// prepareSectorCast below is the launch warm's pinned closed-cast preload (the opening owns it).

import { levelStackFor, needSetFor } from './contentManifest.js';
import { SECTORS } from '../data/sectors.js';
import { pacedFrameSpend, PACED_FRAME_BUDGET_MS } from './decodeTaskBudget.js';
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
 * The cast items one level stack names, minus its mode tier (the mode tier is resident from
 * launch). Pure: the manifest rows only, never the live world, so a load's file set is fixed the
 * moment it starts and cannot grow while arrival materialization spawns.
 */
export function stackCastItems(stack) {
  const byKey = new Map();
  for (const level of stack || []) {
    if (level.tier === 'mode') continue;
    for (const row of level.rows) {
      for (const file of row.files) addCastItem(byKey, file, castKindOfRow(row), row.family);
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

  // -------------------------------------------------------------------------------------------
  // THE SECTOR LOADER. One entry per destination, keyed on its sector-tier manifest id.
  // -------------------------------------------------------------------------------------------
  const FILE_BYTES_ESTIMATE = options.fileBytesEstimate || (1.3 * 1024 * 1024);
  const getPresetId = typeof options.getPresetId === 'function' ? options.getPresetId : () => 'medium';
  const isVeiled = typeof options.isVeiled === 'function' ? options.isVeiled : () => false;
  const stackFor = typeof options.stackFor === 'function' ? options.stackFor : levelStackFor;
  const neighborsOf = typeof options.neighborsOf === 'function'
    ? options.neighborsOf
    : (sid) => (SECTORS.find((row) => row.id === sid)?.neighbors || []);
  const sectorLoads = new Map(); // sector-tier manifestId -> entry
  const entryIdBySector = new Map(); // sectorId -> manifestId
  const leaseSector = new Map(); // single-lease owner ('charge','crossing','recovery','arrival') -> sectorId
  const warnedLoadFailures = new Set();
  const modeBytesByPreset = new Map();
  let ownerGeneration = 0;
  const warn = typeof options.warn === 'function' ? options.warn : (...args) => { try { console.warn(...args); } catch (_) { /* diagnostics only */ } };

  function loadStackFor(sid, { isSurvival = false, arenaId = null } = {}) {
    const presetId = getPresetId();
    return isSurvival
      ? stackFor({ mode: 'swarm', arenaId: arenaId || sid, presetId })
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
      const items = stackCastItems(stack);
      entry = {
        sectorId: sid,
        manifestId,
        manifestIds: Object.freeze(stack.filter((level) => level.tier !== 'mode').map((level) => level.manifestId)),
        items,
        bytes: items.length * FILE_BYTES_ESTIMATE,
        leases: new Set(),
        lastUsed: 0,
        owner: Object.freeze({ type: 'asset-incoming-sector', sectorId: sid, generation: ++ownerGeneration }),
        pinned: false,
        run: null,
        settled: false,
        failed: 0,
        unresolved: 0,
        textures: [],
        loadedKeys: new Set(),
        touchEpoch: undefined,
        arrivalEpoch: undefined,
        survival: loadOptions.isSurvival === true,
      };
      sectorLoads.set(manifestId, entry);
    }
    entryIdBySector.set(sid, manifestId);
    return entry;
  }

  let useClock = 0;
  const touch = (entry) => { entry.lastUsed = ++useClock; };

  function retireEntry(entry, reason) {
    entry.leases.clear();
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
  }

  async function pacedTurn() {
    // Unveiled legs ride the shared per-frame wallet: a frame already spent parks this leg to the next
    // background turn (bounded, so a permanently busy stretch cannot starve it). Under the veil the
    // full wallet is the loader's.
    if (isVeiled()) return;
    for (let guard = 0; guard < 4 && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS; guard += 1) {
      await new Promise((resolve) => postTaskAtBackgroundPriorityBounded(resolve));
    }
  }

  function startRun(entry, { state = null, loadItem = null, concurrency = 2 } = {}) {
    if (entry.run) return entry.run;
    const pending = entry.items.filter((item) => !residentArchetypeKeys.has(item.key));
    if (pending.length === 0) {
      entry.settled = true;
      return Promise.resolve(Object.freeze({ sectorId: entry.sectorId, requested: 0, completed: 0, failed: 0, aborted: false }));
    }
    entry.settled = false;
    const effectiveLoadItem = typeof loadItem === 'function'
      ? loadItem
      : makeDefaultLoadItem(defaultRenderer, 'sector-prewarm');
    const isActive = () => entry.leases.size > 0 && sectorLoads.get(entry.manifestId) === entry;
    const chained = runBoundedParallel(pending, concurrency, async (item) => {
      await pacedTurn();
      if (!isActive()) return;
      let result = null;
      if (typeof effectiveLoadItem === 'function') {
        result = await effectiveLoadItem(item, { sectorId: entry.sectorId, owner: entry.owner, isActive, state });
      }
      if (result === null) { entry.unresolved += 1; return; }
      if (result) collectTexturesFromRecord(result, entry.textures);
      entry.loadedKeys.add(item.key);
      loadedKeysBySector.set(entry.sectorId, entry.loadedKeys);
      residentArchetypeKeys.add(item.key);
    }, () => !isActive()).then((outcome) => {
      if (entry.run === chained) entry.run = null;
      // Settled means the run reached its end, whether or not every file decoded: a file that cannot
      // load keeps the procedural boundary and never holds the veil (logged once).
      entry.settled = outcome.aborted !== true && isActive();
      entry.failed += outcome.failed;
      if ((outcome.failed > 0 || entry.unresolved > 0) && !warnedLoadFailures.has(entry.manifestId)) {
        warnedLoadFailures.add(entry.manifestId);
        warn(`[render] sector load ${entry.sectorId}: ${outcome.failed} failed, ${entry.unresolved} unresolved; keeping procedural bodies`);
      }
      return Object.freeze({
        sectorId: entry.sectorId, requested: pending.length, completed: outcome.completed,
        failed: outcome.failed, aborted: outcome.aborted,
      });
    });
    entry.run = chained;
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
  function prefetchSector(sectorId, { owner = 'charge', state = null, loadItem = null, concurrency = 2, isSurvival = false, arenaId = null } = {}) {
    const sid = String(sectorId || '');
    if (!sid) return null;
    const entry = entryForSector(sid, { isSurvival, arenaId });
    takeLease(owner, entry);
    const run = startRun(entry, { state, loadItem, concurrency });
    enforceLoaderBudget();
    return handleFor(entry, owner, run);
  }

  /** The tunnel and the arrival: joins an in-flight prefetch, repeats nothing it finished. */
  function loadSector(sectorId, { owner = 'arrival', state = null, loadItem = null, concurrency = 2, isSurvival = false, arenaId = null } = {}) {
    return prefetchSector(sectorId, { owner, state, loadItem, concurrency, isSurvival, arenaId });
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
    // A charge lease naming this sector folds into the arrival; a candidate or recovery lease for
    // anywhere else is a plan the player did not take, and goes with this enter.
    if (leaseSector.get('charge') === sid) { leaseSector.delete('charge'); dropLease(entry, 'charge'); }
    for (const owner of ['crossing', 'recovery']) {
      const heldId = leaseSector.get(owner);
      if (!heldId) continue;
      leaseSector.delete(owner);
      const held = sectorLoads.get(entryIdBySector.get(heldId));
      if (held && held !== entry) dropLease(held, owner);
      else if (held) dropLease(held, owner);
    }
    takeLease('arrival', entry);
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
    return !!entry && entry.settled === true && entry.run === null;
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
      if (entry.pinned) {
        entry.pinned = false;
        unpinTextureBankSector(entry.sectorId);
        if (residency && typeof residency.unpinSectorResidency === 'function') residency.unpinSectorResidency(entry.sectorId);
      }
    }
    leaseSector.clear();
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
      loaderEntries: sectorLoads.size,
      leases: leaseTable(),
      residentArchetypes: residentArchetypeKeys.size,
      trackedSectors: loadedKeysBySector.size,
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
}
