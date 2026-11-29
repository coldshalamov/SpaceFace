// Universal deterministic Sector Cast Manifest.
//
// Simulation-safe (zero Three.js, zero DOM). Produces the complete closed visual cast
// required by any Adventure sector (all 25 sectors) or Swarm arena so the renderer's
// SectorArchetypeBank can load, decode, and GPU-pin the entire sector cast behind the
// entry/jump veil — eliminating mid-flight asset loading, stand-ins, and invisible collisions.

import { SECTORS } from '../data/sectors.js';
import { SHIPS } from '../data/ships.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { SWARM_ROSTER } from '../data/swarmMode.js';
import {
  WHOLE_SHIP_FILE_BY_DEF_ID,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID,
  WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
} from '../data/wholeShipVisualIdentity.js';
import { EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { WRECK_AFTERMATH_PLACE_FILE_BY_ID } from '../data/wreckAftermathDressing.js';

const SECTOR_BY_ID = new Map((SECTORS || []).map((s) => [s.id, s]));
const SHIP_BY_ID = new Map((SHIPS || []).map((s) => [s.id, s]));
const ENEMY_BY_ID = new Map((ENEMY_TYPES || []).map((e) => [e.id, e]));

const DEFAULT_TRAFFIC_SHIP_DEF_IDS = Object.freeze([
  'ship_wasp',
  'ship_kestrel',
  'ship_mule',
  'ship_pelican',
  'ship_drifter',
  'ship_hornet',
  'ship_hawser',
]);

const SECTOR_CAST_PRIORITY = Object.freeze({
  player: 0,
  station: 1,
  gate: 1,
  ship: 2,
  enemy: 2,
  rock: 3,
  wreck: 4,
  payload: 4,
  place: 5,
  dressing: 6,
});

function normalizePlaceRef(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID?.[trimmed]) {
    return EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[trimmed];
  }
  if (WRECK_AFTERMATH_PLACE_FILE_BY_ID?.[trimmed]) {
    return WRECK_AFTERMATH_PLACE_FILE_BY_ID[trimmed];
  }
  if (WHOLE_SHIP_FILE_BY_DEF_ID?.[trimmed]) {
    return WHOLE_SHIP_FILE_BY_DEF_ID[trimmed];
  }
  if (WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[trimmed]) {
    return WHOLE_SHIP_FILE_BY_HOSTILE_ID[trimmed];
  }
  if (WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE?.[trimmed]) {
    return WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE[trimmed];
  }
  return trimmed;
}

function addCastItem(byKey, ref, kind, sourceTag) {
  const resolved = normalizePlaceRef(ref);
  if (!resolved) return;
  // Skip procedural fauna/machine identifiers that have no GLB asset file.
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
  byKey.set(key, {
    key,
    ref: resolved,
    kind,
    priority,
    sources: new Set(sourceTag ? [sourceTag] : []),
  });
}

function inspectObjectIntoManifest(byKey, obj, defaultKind, sourceTag) {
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

  if (data.defId) {
    const file = WHOLE_SHIP_FILE_BY_DEF_ID?.[data.defId] || data.defId;
    addCastItem(byKey, file, kind, sourceTag);
  }
  if (data.hostileId && WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[data.hostileId]) {
    addCastItem(byKey, WHOLE_SHIP_FILE_BY_HOSTILE_ID[data.hostileId], 'enemy', sourceTag);
  }
  if (data.trafficRole && WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE?.[data.trafficRole]) {
    addCastItem(byKey, WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE[data.trafficRole], 'ship', sourceTag);
  }
}

function addSectorAmbientShipCast(byKey, sectorDef, isSurvival) {
  if (isSurvival) {
    for (const entry of SWARM_ROSTER || []) {
      const defId = entry?.shipDefId || entry?.defId;
      if (defId && WHOLE_SHIP_FILE_BY_DEF_ID?.[defId]) {
        addCastItem(byKey, WHOLE_SHIP_FILE_BY_DEF_ID[defId], 'enemy', 'swarm-roster');
      }
      if (entry?.id && WHOLE_SHIP_FILE_BY_HOSTILE_ID?.[entry.id]) {
        addCastItem(byKey, WHOLE_SHIP_FILE_BY_HOSTILE_ID[entry.id], 'enemy', 'swarm-roster');
      }
    }
    return;
  }
  if (!sectorDef) return;
  if ((Number(sectorDef.trafficPerMin) || 0) > 0) {
    for (const defId of DEFAULT_TRAFFIC_SHIP_DEF_IDS) {
      if (WHOLE_SHIP_FILE_BY_DEF_ID?.[defId]) {
        addCastItem(byKey, WHOLE_SHIP_FILE_BY_DEF_ID[defId], 'ship', 'sector-traffic');
      }
    }
    for (const file of Object.values(WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE || {})) {
      if (typeof file === 'string') addCastItem(byKey, file, 'ship', 'sector-traffic-role');
    }
  }
  if ((Number(sectorDef.enemyDensity) || 0) > 0) {
    for (const enemy of ENEMY_BY_ID.values()) {
      const defId = enemy?.shipDefId || enemy?.shipId || enemy?.defId;
      if (defId && SHIP_BY_ID.has(defId) && WHOLE_SHIP_FILE_BY_DEF_ID?.[defId]) {
        addCastItem(byKey, WHOLE_SHIP_FILE_BY_DEF_ID[defId], 'enemy', 'sector-enemy-pool');
      }
    }
  }
}

/**
 * Compute the closed visual cast manifest for `sectorId` from live simulation state plus
 * sector definitions (stations, gates, field rocks, dressing, far actors, POIs, wrecks,
 * payloads, ambient traffic, and enemy rosters).
 */
export function collectSectorCastSpecs(state, sectorId = null, options = {}) {
  const sid = String(
    sectorId
    || state?.world?.currentSectorId
    || state?.world?.activeSector?.id
    || '',
  );
  const sectorDef = SECTOR_BY_ID.get(sid) || state?.world?.activeSector || null;
  const isSurvival = options.isSurvival === true || state?.run?.kind === 'survival';
  const byKey = new Map();

  // 1. Live entities belonging to this sector (plus the player ship).
  const entities = Array.isArray(state?.entityList)
    ? state.entityList
    : [...(state?.entities?.values?.() || [])];
  for (const entity of entities) {
    if (!entity || entity.alive === false) continue;
    const home = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId || null;
    if (entity.isPlayer !== true && sid && home && String(home) !== sid) continue;
    inspectObjectIntoManifest(byKey, entity, 'place', 'entity');
  }

  // 2. Dressing rows, asteroid-field rocks, and shelved far actors.
  for (const row of state?.world?.dressing?.rows || []) {
    if (!row || row.alive === false) continue;
    const home = row.homeSectorId || row.data?.homeSectorId || null;
    if (sid && home && String(home) !== sid) continue;
    inspectObjectIntoManifest(byKey, row, 'dressing', 'dressing');
  }
  for (const rock of state?.world?.asteroidField?.rocks || []) {
    if (!rock || rock.alive === false) continue;
    const home = rock.homeSectorId || rock.data?.homeSectorId || null;
    if (sid && home && String(home) !== sid) continue;
    inspectObjectIntoManifest(byKey, rock, 'rock', 'asteroid-field');
  }
  for (const far of state?.world?.farActors?.rows || []) {
    if (!far || far.alive === false) continue;
    const home = far.homeSectorId || far.data?.homeSectorId || null;
    if (sid && home && String(home) !== sid) continue;
    inspectObjectIntoManifest(byKey, far, 'ship', 'far-actor');
  }

  // 3. Static sector definition fallback (guarantees completeness when preloading an
  // unmaterialized jump destination before entering it).
  if (sectorDef) {
    if ((sectorDef.gates || []).length > 0) {
      addCastItem(byKey, 'place_gate_jump_ring', 'gate', 'sector-def-gate');
    }
    for (const station of sectorDef.stations || []) {
      const placeId = station?.placeId || (station?.type ? `place_station_${station.type}` : null);
      if (placeId) addCastItem(byKey, placeId, 'station', 'sector-def-station');
    }
  }

  // 4. Sector ambient traffic + hostile roster (or Swarm roster in survival).
  if (options.includeAmbientShips !== false) {
    addSectorAmbientShipCast(byKey, sectorDef, isSurvival);
  }

  const items = [...byKey.values()]
    .map((entry) => Object.freeze({
      key: entry.key,
      ref: entry.ref,
      kind: entry.kind,
      priority: entry.priority,
      sources: Object.freeze([...entry.sources].sort()),
    }))
    .sort((a, b) => a.priority - b.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  return Object.freeze({
    schema: 'spaceface.sectorCastManifest.v1',
    sectorId: sid || null,
    isSurvival,
    items: Object.freeze(items),
  });
}

export function sectorCastSummary(manifest) {
  const byKind = {};
  for (const item of manifest?.items || []) {
    byKind[item.kind] = (byKind[item.kind] || 0) + 1;
  }
  return Object.freeze({
    sectorId: manifest?.sectorId || null,
    total: manifest?.items?.length || 0,
    byKind: Object.freeze(byKind),
  });
}

/** Compute items present in `targetManifest` that are not already in `residentKeySet`. */
export function diffSectorCastManifest(targetManifest, residentKeySet) {
  const resident = residentKeySet instanceof Set ? residentKeySet : new Set(residentKeySet || []);
  return (targetManifest?.items || []).filter((item) => !resident.has(item.key));
}
