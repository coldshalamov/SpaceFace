/** Pure identity and ordering rules for save-slot keys and SFS cards. */
import STORAGE_KEYS from './storageKeys.json' with { type: 'json' };
import { SHIPS } from '../data/ships.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { PILOT_NODES, PILOT_EVOLUTIONS } from '../data/pilotTree.js';

const LIVE_SHIP_IDS = new Set(SHIPS.map((ship) => ship.id));
const LIVE_PILOT_NODE_IDS = new Set([
  ...PILOT_NODES.map((node) => node.id),
  ...PILOT_EVOLUTIONS.map((evolution) => evolution.id),
]);

function retiredHullIn(data) {
  if (!data || typeof data !== 'object') return false;
  const owned = data.player && Array.isArray(data.player.ownedShips) ? data.player.ownedShips : [];
  for (const ship of owned) {
    const id = ship && typeof ship === 'object' ? ship.defId : null;
    if (typeof id === 'string' && id && !LIVE_SHIP_IDS.has(id)) return true;
  }
  const entity = data.entities && data.entities.player;
  const entityHull = entity && ((entity.data && typeof entity.data === 'object' && entity.data.defId) || entity.defId);
  if (typeof entityHull === 'string' && entityHull && !LIVE_SHIP_IDS.has(entityHull)) return true;
  return false;
}

function retiredSectorIn(data) {
  if (!data || typeof data !== 'object') return false;
  const current = data.world && data.world.currentSectorId;
  if (typeof current === 'string' && current && !SECTOR_BY_ID.has(current)) return true;
  const missions = data.missions && Array.isArray(data.missions.active) ? data.missions.active : [];
  for (const mission of missions) {
    if (!mission || typeof mission !== 'object') continue;
    for (const id of [mission.sectorId, mission.destSectorId]) {
      if (typeof id === 'string' && id && !SECTOR_BY_ID.has(id)) return true;
    }
  }
  return false;
}

function retiredPilotNodeIn(data) {
  const pilot = data && data.player && data.player.pilot;
  const nodes = pilot && Array.isArray(pilot.nodes) ? pilot.nodes : [];
  return nodes.some((id) => typeof id === 'string' && id && !LIVE_PILOT_NODE_IDS.has(id));
}

export function isUnsafePlainKey(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

export function isSaveSlotId(slot, {
  savePrefix = STORAGE_KEYS.savePrefix,
  achievementsStorageKey = STORAGE_KEYS.achievementsKey,
  crucibleMetaStorageKey = STORAGE_KEYS.crucibleMetaKey,
} = {}) {
  return typeof slot === 'string' && slot.length > 0 && slot !== 'index'
    && !slot.startsWith(STORAGE_KEYS.tombstoneInfix)
    && !isUnsafePlainKey(slot)
    && savePrefix + slot !== achievementsStorageKey
    && savePrefix + slot !== crucibleMetaStorageKey
    && savePrefix + slot !== STORAGE_KEYS.crucibleResumeKey;
}

// Older Adventure saves can carry both Round 1 and a leaked Crucible loadout.
export function adventureSaveIssue(record) {
  const data = record?.data;
  const run = data?.run;
  // The pre-v31 rig migration reads a draft ledger whose wave numbers
  // belong to the fitted modifiers. It has neither an arena nor a world.
  const legacyLedger = record?.version < 31 && run?.phase === 'draft' && Array.isArray(run.modifiers)
    && !run.ruleset && !run.arenaId && !data.world?.currentSectorId;
  const liveRun = !legacyLedger && run?.phase && run.phase !== 'inactive'
    && (run.ruleset === 'swarm' || run.kind === 'survival');
  if (liveRun || record?.mode === 'swarm' || record?.mode === 'crucible'
    || [record?.summary?.round, record?.round, run?.round].some(round => Number.isInteger(round) && round > 1)
    || (!legacyLedger && Number.isInteger(run?.wave) && run.wave > 0)) return 'swarm_run';
  // Content that no longer exists (retired hulls or sectors) refuses the same way an
  // out-of-window save does: the player gets the plain older-version message and Delete.
  if (data) {
    if (retiredHullIn(data) || retiredSectorIn(data)) return 'older_version';
  } else {
    for (const id of [record?.shipName, record?.build]) {
      if (typeof id === 'string' && id.startsWith('ship_') && !LIVE_SHIP_IDS.has(id)) return 'older_version';
    }
  }
  return null;
}

/** Post-migration content check: retired pilot-tree nodes are refused, never silently kept. */
export function savedContentIssue(data) {
  if (data && typeof data === 'object' && (retiredHullIn(data) || retiredSectorIn(data) || retiredPilotNodeIn(data))) {
    return 'older_version';
  }
  return null;
}

export function isUnavailableAdventure(card) {
  return card?.reason === 'swarm_run' || card?.reason === 'older_version';
}

export function earlierSaveLine(meta, shipName, includeLabel = true) {
  if (meta?.integrity !== 'recovery') return '';
  const minutes = meta.minutes ?? Math.floor(meta.playtimeS / 60);
  return [includeLabel && (meta.autoRank != null || meta.slot === 'auto' ? 'Earlier autosave' : 'Earlier save'), meta.sectorName,
    meta.shipName === 'ship_kestrel' ? 'Kestrel' : meta.shipName && shipName(meta.shipName),
    Number.isFinite(minutes) && minutes + ' min']
    .filter(Boolean).join(' · ');
}

function isOccupiedSlotMeta(meta) {
  return !!meta && (meta.savedAt || meta.lastSavedAt || meta.playtimeS != null);
}

export function slotMetaScore(meta) {
  const t = Date.parse((meta && (meta.savedAt || meta.lastSavedAt)) || '') || 0;
  if (t) return t;
  const playtimeS = Number(meta && meta.playtimeS);
  return Number.isFinite(playtimeS) ? playtimeS : 0;
}

function slotPlaytimeScore(meta) {
  const playtimeS = Number(meta && meta.playtimeS);
  return Number.isFinite(playtimeS) ? playtimeS : 0;
}

export function slotMetaBeats(candidate, incumbent) {
  const scoreDelta = slotMetaScore(candidate) - slotMetaScore(incumbent);
  if (scoreDelta !== 0) return scoreDelta > 0;
  const playDelta = slotPlaytimeScore(candidate) - slotPlaytimeScore(incumbent);
  if (playDelta !== 0) return playDelta > 0;
  return String(candidate.slot) > String(incumbent.slot);
}

/**
 * Latest-slot authority for Continue, load('latest'), and New Run+.
 * Higher saved-at time wins. When those times match, higher playtime wins.
 * When both match, the greater slot id in UTF-16 code-unit order wins.
 */
export function selectLatestOccupiedSlot(slots, isSlotId = isSaveSlotId) {
  if (!slots || typeof slots !== 'object') return null;
  let bestKey = null;
  let bestMeta = null;
  for (const key of Object.keys(slots)) {
    if (!isSlotId(key)) continue;
    const meta = slots[key];
    if (!isOccupiedSlotMeta(meta) || meta.reason) continue;
    const candidate = {
      slot: key,
      savedAt: meta.savedAt,
      lastSavedAt: meta.lastSavedAt,
      playtimeS: meta.playtimeS,
    };
    if (bestMeta == null || slotMetaBeats(candidate, bestMeta)) {
      bestKey = key;
      bestMeta = candidate;
    }
  }
  return bestKey;
}

/**
 * The small slot-header summary a card can show without reading the save body:
 * the round the run resumes at, the active ship build, the purse, and the
 * minutes flown. Built at envelope assembly from the captured data (and the
 * live run state, for the round); every field is null/empty when the run has
 * none, so an old envelope without a summary derives the same card from its
 * data instead of throwing.
 */
export function buildSlotSummary({ data = null, state = null, playtimeS = null } = {}) {
  const player = (data && data.player && typeof data.player === 'object' && !Array.isArray(data.player))
    ? data.player
    : (state && state.player && typeof state.player === 'object' ? state.player : {});
  const owned = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const activeIndex = Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0;
  const activeShip = owned[activeIndex] || owned[0] || {};
  const build = typeof activeShip.defId === 'string' ? activeShip.defId : '';
  // Adventure also initializes wave to zero. Only a live Swarm run has rounds.
  const run = state && state.run;
  const wave = run && run.kind === 'survival' && run.phase !== 'inactive'
    && Number.isInteger(run.wave) && run.wave >= 0
    ? run.wave
    : (data && data.run && Number.isInteger(data.run.wave) && data.run.wave >= 0 ? data.run.wave : null);
  const secs = Number.isFinite(playtimeS)
    ? playtimeS
    : (data && data.meta && Number.isFinite(data.meta.playtimeS)
      ? data.meta.playtimeS
      : (state && state.meta && Number.isFinite(state.meta.playtimeS) ? state.meta.playtimeS : null));
  return {
    round: wave != null ? wave + 1 : null,
    build,
    credits: Number.isFinite(player.credits) ? Math.round(player.credits) : null,
    minutes: secs != null && secs >= 0 ? Math.floor(secs / 60) : null,
  };
}

/** A stored header summary, field-checked; anything unusable falls back to the derived one. */
export function normalizeSlotSummary(raw, derived) {
  const base = derived && typeof derived === 'object' ? derived : buildSlotSummary();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  return {
    // Older campaign headers stamped Round 1 even though the save has no rounds.
    round: base.round != null && Number.isInteger(raw.round) && raw.round >= 1 ? raw.round : base.round,
    build: typeof raw.build === 'string' && raw.build ? raw.build.slice(0, 80) : base.build,
    credits: Number.isFinite(raw.credits) ? Math.round(raw.credits) : base.credits,
    minutes: Number.isFinite(raw.minutes) && raw.minutes >= 0 ? Math.floor(raw.minutes) : base.minutes,
  };
}

export function compareOccupiedSlotNewestFirst(a, b) {
  const left = {
    slot: String((a && a.slot) || ''),
    savedAt: a && a.savedAt,
    lastSavedAt: a && a.lastSavedAt,
    playtimeS: a && a.playtimeS,
  };
  const right = {
    slot: String((b && b.slot) || ''),
    savedAt: b && b.savedAt,
    lastSavedAt: b && b.lastSavedAt,
    playtimeS: b && b.playtimeS,
  };
  if (slotMetaBeats(left, right)) return -1;
  if (slotMetaBeats(right, left)) return 1;
  return 0;
}
