// Pure envelope projection shared by the live writer and the legacy import worker.
import { readSaveVersion } from './saveWorker.js';
import { buildSlotSummary, normalizeSlotSummary } from './saveSlotIdentity.js';
import { SECTOR_NAME_BY_ID } from '../data/sectors.js';
import { playerFacingContractTitle } from '../data/contractTitle.js';
import { STORY_BEATS } from '../data/missions.js';
import { completedEndingChoiceFromSaveData } from '../core/newGamePlus.js';
import { isSafeSlotThumbnail, SLOT_LABEL_MAX } from './slotCardFields.js';

export const FMT = 'spaceface-save';

export function navString(value) {
  return typeof value === 'string' && value ? value : null;
}

export function normalizeMissionSavePayload(d) {
  if (!d || typeof d !== 'object') return {};
  // Legacy saves stored { missions:{...}, story:{...} } before the save system delegated to the
  // missions system's own serializer.
  if (d.missions && !d.boards && !d.active) {
    return Object.assign({}, d.missions, { story: d.story || d.missions.story });
  }
  return d;
}

function navObjectiveSummary(nav) {
  const waypoint = nav && nav.waypoint;
  if (!waypoint || typeof waypoint !== 'object' || Array.isArray(waypoint)) return '';
  const label = navString(waypoint.label);
  const reason = navString(waypoint.reason);
  const text = label || reason;
  if (waypoint.kind === 'trade') return clipSaveSummary('Route: ' + (text || 'Trade destination'));
  if (waypoint.kind === 'mission') return clipSaveSummary('Mission: ' + (text || 'Tracked contract'));
  if (waypoint.kind === 'story') return clipSaveSummary('Story: ' + (text || 'Story objective'));
  if (waypoint.onboarding) return clipSaveSummary('Tutorial: ' + (text || 'Tutorial objective'));
  return clipSaveSummary('Objective: ' + (text || 'Waypoint'));
}

function missionObjectiveSummary(missions, trackedMissionId) {
  const active = missions && Array.isArray(missions.active) ? missions.active.filter((m) => m && m.status === 'active') : [];
  if (!active.length) return '';
  const tracked = trackedMissionId ? active.find((m) => m.id === trackedMissionId) : null;
  const mission = tracked || active[0];
  const title = playerFacingContractTitle(mission);
  return clipSaveSummary('Mission: ' + (title || 'Active contract'));
}

function storyObjectiveSummary(story) {
  const beatIndex = Number.isFinite(story && story.beatIndex) ? story.beatIndex : 0;
  const beat = STORY_BEATS[beatIndex];
  if (!beat) return '';
  const title = readableMissionType(beat.id || ('beat_' + beatIndex));
  const objective = beat.objective || 'Follow the current story objective.';
  return clipSaveSummary('Story: ' + title + ' - ' + objective);
}

function resumeObjectiveSummary(parts) {
  return parts.navSummary || parts.missionSummary || parts.storySummary || '';
}

/**
 * The slot's game-mode word, resolved from the envelope the card already reads.
 * PRO-20: swarm and gauntlet runs never reach a campaign slot (autosave and every
 * write path refuse them while a survival run is live, and physics-venue flights
 * are lifetime-owned), so the only modes a stored envelope can hold are adventure
 * and racing — an adventure file with a live authored circuit race aboard. The word
 * is DERIVED on the read path; the envelope bytes are untouched.
 */
export function resolveSlotModeWord(data) {
  const missions = normalizeMissionSavePayload(data && data.missions);
  const active = Array.isArray(missions.active) ? missions.active : [];
  for (const mission of active) {
    if (!mission || mission.status !== 'active' || mission.type !== 'race') continue;
    const params = mission.params && typeof mission.params === 'object' ? mission.params : null;
    // An authored circuit race (board, board race, time trial, cup heat) carries the
    // circuit's contract id. Adventure speed contracts share type 'race' but name an
    // adventureSpeedId with racingKind 'adventure' — those stay adventure content.
    if (!params || typeof params.racingContractId !== 'string' || !params.racingContractId) continue;
    if (typeof params.adventureSpeedId === 'string' && params.adventureSpeedId) continue;
    if (params.racingKind === 'adventure') continue;
    return 'racing';
  }
  return 'adventure';
}

/**
 * Menu card for one written envelope. Credits, ship, route, and story come from that envelope,
 * not from whatever the live run did while the bytes were encoding. `sectorNameOf` resolves the
 * frozen sector id against the authored table; it must not read the live current sector.
 * Untrusted disk scans keep the checksum gate in `slotMetaFromEnvelope` so this write path does
 * not stringify the whole save a second time.
 */
export function slotCardFromEnvelopeData(slot, env, sectorNameOf = null) {
  if (!env || typeof env !== 'object' || env.fmt !== FMT) return null;
  const versionRead = readSaveVersion(env.version);
  if (!versionRead.ok) return null;
  const data = env.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const player = data.player && typeof data.player === 'object' && !Array.isArray(data.player) ? data.player : {};
  const world = data.world && typeof data.world === 'object' && !Array.isArray(data.world) ? data.world : {};
  const meta = data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta) ? data.meta : {};
  const sectorId = typeof world.currentSectorId === 'string' ? world.currentSectorId : '';
  const named = typeof sectorNameOf === 'function' ? sectorNameOf(sectorId) : '';
  const sector = sectorId && world.sectors && world.sectors[sectorId];
  const activeIndex = Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0;
  const ownedShips = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const activeShip = ownedShips[activeIndex] || ownedShips[0] || {};
  const missions = normalizeMissionSavePayload(data.missions);
  const story = data.story || missions.story;
  const navSummary = navObjectiveSummary(data.nav);
  const missionSummary = missionObjectiveSummary(missions, null);
  const storySummary = storyObjectiveSummary(story);
  const playtimeS = Number.isFinite(env.playtimeS) ? env.playtimeS : meta.playtimeS;
  // The header summary wins when the writer stamped one; an older envelope derives
  // the same card from its data, so no slot ever lists blank for want of the stamp.
  const summary = normalizeSlotSummary(env.summary, buildSlotSummary({ data, playtimeS }));
  return {
    slot,
    savedAt: env.savedAt || meta.lastSavedAt || meta.savedAt || '',
    playtimeS: Number.isFinite(playtimeS) ? playtimeS : 0,
    summary,
    round: summary.round,
    build: summary.build,
    minutes: summary.minutes,
    credits: Number.isFinite(player.credits) ? player.credits : undefined,
    sectorName: named || sector?.name || SECTOR_NAME_BY_ID.get(sectorId) || sector?.id || sectorId || '',
    shipName: activeShip.defId || '',
    navObjectiveSummary: navSummary,
    missionSummary,
    storySummary,
    objectiveSummary: resumeObjectiveSummary({ navSummary, missionSummary, storySummary }),
    endingChoice: completedEndingChoiceFromSaveData(data) || undefined,
    mode: resolveSlotModeWord(data),
    version: env.version,
    ...(typeof env.label === 'string' && env.label.trim() ? { label: env.label.trim().slice(0, SLOT_LABEL_MAX) } : {}),
    ...(isSafeSlotThumbnail(env.thumbnail) ? { thumbnail: env.thumbnail } : {}),
  };
}

function readableMissionType(value) {
  return String(value || 'contract')
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function clipSaveSummary(value) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  return s.length > 96 ? s.slice(0, 93).trimEnd() + '...' : s;
}
