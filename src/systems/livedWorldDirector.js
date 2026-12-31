import { SWEEP_WINDOW_ID, SWEEP_WINDOW_LANE, sweepWindowAdmission } from './sweepWindowRuntime.js';
// Asks the campaign director for one externalOnly lived vignette when the player
// is actually standing in that vignette's kind of place. Never enters planEncounters.
// Occupies dir.live only while the phase machine is unresolved, and refuses to
// start if any other encounter is already live.

import { hash32 } from '../core/rng.js';
import { ENCOUNTERS } from '../data/encounters.js';
import { livedOverlayFor } from '../data/livedSectorOverlays.js';
import { zoneAt } from '../data/sectorZones.js';
import { globalToSectorLocalForSector, sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { isOpeningSettling } from '../onboarding/opportunityAdmission.js';
import { ALIEN_SITES } from '../data/alienEcology.js';
import { localFurnaceWorksite } from '../missions/furnaceWorksite.js';
import { sceneIsOn } from './sceneGround.js';

import { STRUCK_BELL_ID, struckBellAnchor } from './struckBellRuntime.js';

const SCAN_S = 6;
const STRANGER_RETRY_S = 600;
const STRANGER_SCAN_S = 1;
const STRANGER_INNER_R = 400;
const STRANGER_HOLD_R = 2200;
const GAP_S = 90;
const AMBIENT_GAP_S = 15;

let STRANGERS = null;
function strangerList() {
  if (!STRANGERS) {
    STRANGERS = Object.values(ENCOUNTERS).filter((enc) => enc && enc.livedVignette === true && enc.stranger && typeof enc.stranger.sectorId === 'string');
  }
  return STRANGERS;
}
function strangerRetryMap(dir) {
  if (!dir.stats) dir.stats = {};
  if (!dir.stats.strangerRetryAt || typeof dir.stats.strangerRetryAt !== 'object') dir.stats.strangerRetryAt = {};
  return dir.stats.strangerRetryAt;
}
export function __setStrangersForTest(list) { STRANGERS = list; }
export function pickStranger(dir, sectorId, player, now, list = strangerList()) {
  return nearestStranger(dir, sectorId, player, now, list, STRANGER_INNER_R);
}

/** The nearest stranger still waiting between `innerR` and `outerR` (default: their own notice ring). */
function nearestStranger(dir, sectorId, player, now, list, innerR, outerR = null) {
  const seen = (dir.stats && dir.stats.livedSeen) || {};
  const retry = (dir.stats && dir.stats.strangerRetryAt) || {};
  let best = null;
  let bestDist = Infinity;
  for (const enc of list) {
    if (!enc || !enc.stranger || enc.stranger.sectorId !== sectorId) continue;
    if (seen[enc.id] != null) continue;
    if (retry[enc.id] > now) continue;
    if (now < (Number(enc.stranger.minSimS) || 0)) continue;
    const mark = sectorLocalToGlobalForSector(enc.stranger.at, sectorId);
    const dist = Math.hypot(player.pos.x - mark.x, player.pos.z - mark.z);
    if (dist < innerR || dist > (outerR || Number(enc.stranger.noticeR) || 700)) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = { enc, mark };
    }
  }
  return best;
}

function seenMap(dir) {
  if (!dir.stats || typeof dir.stats !== 'object') dir.stats = {};
  if (!dir.stats.livedSeen || typeof dir.stats.livedSeen !== 'object' || Array.isArray(dir.stats.livedSeen)) {
    dir.stats.livedSeen = {};
  }
  return dir.stats.livedSeen;
}

// Once-ever rotation (row 459): a curated vignette that actually fired is out of the pool
// for good — including one that fired and immediately aborted. A fumbled tow consumes the
// scene; that permanence is the product intent, not an accident of the mechanism.
function startedMap(dir) {
  if (!dir.stats || typeof dir.stats !== 'object') dir.stats = {};
  if (!dir.stats.livedStarted || typeof dir.stats.livedStarted !== 'object' || Array.isArray(dir.stats.livedStarted)) {
    dir.stats.livedStarted = {};
  }
  return dir.stats.livedStarted;
}

function ambientLastAtMap(dir) {
  if (!dir.stats || typeof dir.stats !== 'object') dir.stats = {};
  if (!dir.stats.ambientLastAt || typeof dir.stats.ambientLastAt !== 'object' || Array.isArray(dir.stats.ambientLastAt)) {
    dir.stats.ambientLastAt = {};
  }
  return dir.stats.ambientLastAt;
}

/** When a forced ambient fire aborts in the same call, _fire has already stamped
 * lastAmbientAt. Retrying inside that gap refreshes the stamp forever. A refusal
 * that never reached _fire only needs one gap so a full spawn budget is not a hammer. */
export function livedNextAtFor(now, lastAmbientAt, ok) {
  if (ok) return now + GAP_S;
  const stamped = Number.isFinite(lastAmbientAt) && lastAmbientAt >= now - 0.05;
  return stamped ? lastAmbientAt + AMBIENT_GAP_S * 2 : now + AMBIENT_GAP_S;
}

export function pickLivedVignette({
  candidates, overlay, seed, sectorId, zoneKey, day, now = 0, ambientLastAt = {},
}) {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  // Ambient scenes keep their own lane: sector-filtered, 1200 s per-scene cooldown, and a
  // per-scan bucket so the pick varies inside a day instead of freezing on one entry.
  const ambient = candidates
    .filter((enc) => enc && enc.ambientScene === true
      && Array.isArray(enc.sectorIds)
      && enc.sectorIds.includes(sectorId)
      && now - (ambientLastAt[enc.id] ?? -Infinity) >= 1200)
    .sort((a, b) => a.id.localeCompare(b.id));
  const ambientBucket = hash32(seed, sectorId, zoneKey, day, Math.floor(now / SCAN_S), 'lived-ambient');
  if (ambient.length && ambientBucket % 3 === 0) {
    return ambient[ambientBucket % ambient.length];
  }
  const ordered = candidates
    .filter((enc) => enc && enc.ambientScene !== true)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!ordered.length) return null;
  const authored = ordered.filter((enc) => !String(enc.id).startsWith('lived_'));
  const bucket = hash32(seed, sectorId, zoneKey, day, 'lived-vignette');
  const pool = authored.length && (bucket % 5) !== 0 ? authored : ordered;
  const preferred = overlay && Array.isArray(overlay.situations)
    ? ordered.filter((enc) => overlay.situations.includes(enc.shape && enc.shape.situation))
    : [];
  if (preferred.length && (bucket % 3) !== 0) {
    const preferredPool = preferred.filter((enc) => pool.includes(enc));
    const choicePool = preferredPool.length ? preferredPool : preferred;
    return choicePool[bucket % choicePool.length];
  }
  return pool[bucket % pool.length] || null;
}

export function livedScenePlacement(player, seed, sectorId, zoneKey, day, encounterId) {
  const vx = Number(player.vel && player.vel.x) || 0;
  const vz = Number(player.vel && player.vel.z) || 0;
  const speed = Math.hypot(vx, vz);
  const heading = speed > 5
    ? { x: vx / speed, z: vz / speed }
    : { x: Math.cos(player.rot || 0), z: Math.sin(player.rot || 0) };
  const sign = (hash32(seed, sectorId, zoneKey, day, encounterId, 'lived-ambient-axis') & 1) ? -1 : 1;
  const axis = { ux: -heading.z * sign, uz: heading.x * sign };
  const centre = {
    x: player.pos.x + heading.x * 200,
    z: player.pos.z + heading.z * 200,
  };
  return {
    centre,
    axis,
    anchor: {
      x: centre.x - axis.ux * 320,
      z: centre.z - axis.uz * 320,
    },
  };
}

export function livedSceneRequestData({ ambient, overlay, seed, encounterId, day, axis, livedRotation }) {
  const data = {};
  // Curated scenes carry their own authored instruction — the six-line sector overlay
  // would substitute for it at work_line time, so it is skipped for livedRotation entries.
  if (overlay && !ambient && !livedRotation) {
    data.livedOverlay = {
      sectorId: overlay.sectorId,
      crew: overlay.crew,
      line: overlay.lines[hash32(seed, encounterId, day, 'lived-line') % overlay.lines.length],
    };
  }
  if (axis) data.sceneAxis = axis;
  return Object.keys(data).length ? data : undefined;
}

function survivalLive(state) {
  const run = state.run;
  return !!(run && run.kind === 'survival' && run.phase && run.phase !== 'inactive');
}

function playerInLawFight(state) {
  const incidents = state.lawSecurity && state.lawSecurity.incidents;
  const playerId = state.playerId;
  if (!incidents || playerId == null) return false;
  for (const incident of Object.values(incidents)) {
    if (!incident || incident.status === 'resolved') continue;
    if (incident.attackerId === playerId || incident.victimId === playerId) return true;
  }
  return false;
}

function worldAlreadyFighting(state) {
  if (survivalLive(state) || playerInLawFight(state)) return true;
  const playerId = state.playerId;
  const list = state.entityList;
  if (!Array.isArray(list)) return false;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || entity.type !== 'ship') continue;
    const data = entity.data;
    if (!data) continue;
    if (data.predationRole === 'raider') return true;
    if (playerId == null || entity.id === playerId) continue;
    const combat = data.combat;
    const locked = combat && (combat.targetId === playerId || combat.lockTarget === playerId);
    if (!locked) continue;
    if (entity.team === 0 || entity.team === 2) continue;
    if (data.ai && data.ai.passive === true) continue;
    return true;
  }
  return false;
}

function tickStrangers(runtime, state, now) {
  if (runtime._strangerScanAt != null && now < runtime._strangerScanAt && runtime._strangerScanAt - now <= STRANGER_SCAN_S) return false;
  runtime._strangerScanAt = now + STRANGER_SCAN_S;
  const director = runtime.registry && runtime.registry.get && runtime.registry.get('encounterDirector');
  if (!director || typeof director.requestAuthoredEncounter !== 'function') return false;
  const dir = state.encounterDirector;
  if (!dir || !dir.live) return false;
  if (Object.keys(dir.live).length > 0) return false;
  if (dir.stats && dir.stats.livedNextAt > now) return false;
  if (worldAlreadyFighting(state)) return false;
  const sectorId = state.world && state.world.currentSectorId;
  const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
  if (!sectorId || !player || player.alive === false || !player.pos) return false;
  const stranger = pickStranger(dir, sectorId, player, now);
  if (!stranger) return false;
  {
    const firedBefore = Number.isFinite(dir.stats?.fired) ? dir.stats.fired : 0;
    const result = director.requestAuthoredEncounter({ shapeId: stranger.enc.id, encounterId: `lived:${stranger.enc.id}`, sectorId, anchor: { x: stranger.mark.x, z: stranger.mark.z }, zoneType: (stranger.enc.zoneTypes || [])[0] || 'trade_lane', zoneName: stranger.enc.title || stranger.enc.id, data: { stranger: true }, force: true });
    if (!dir.stats) dir.stats = {};
    const firedAfter = Number.isFinite(dir.stats.fired) ? dir.stats.fired : 0;
    if (firedAfter > firedBefore) strangerRetryMap(dir)[stranger.enc.id] = now + STRANGER_RETRY_S;
    dir.stats.livedNextAt = livedNextAtFor(now, Number(dir.lastAmbientAt), !!(result && result.ok));
    return true;
  }
}

export function tickLivedVignettes(runtime) {
  const state = runtime && runtime.state;
  if (!state || state.mode !== 'flight') return;
  if (isRacingCorridorSession(state)) return;
  if (state.ui && state.ui.docked) return;
  if (state.player && state.player.flags && state.player.flags.docked) return;
  // The first job after the opening gets the harbour to itself (a timed patrol hail used to land
  // twenty seconds after the first undock).
  if (isOpeningSettling(state)) return;
  if (survivalLive(state)) return;
  const now = Number(state.simTime) || 0;
  // One thing at a time: not on top of a roadside meeting or a find he is standing at.
  if (sceneIsOn(state, now)) return;
  if (tickStrangers(runtime, state, now)) return;
  // A deadline more than one scan ahead belongs to a previous clock.
  if (runtime._livedScanAt != null && now < runtime._livedScanAt && runtime._livedScanAt - now <= SCAN_S) return;
  runtime._livedScanAt = now + SCAN_S;
  const director = runtime.registry && runtime.registry.get && runtime.registry.get('encounterDirector');
  if (!director || typeof director.requestAuthoredEncounter !== 'function') return;
  const dir = state.encounterDirector;
  if (!dir || !dir.live) return;
  if (Object.keys(dir.live).length > 0) return;
  if (dir.stats && dir.stats.livedNextAt > now) return;
  if (worldAlreadyFighting(state)) return;
  const sectorId = state.world && state.world.currentSectorId;
  const overlay = livedOverlayFor(sectorId);
  const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
  if (!sectorId || !player || player.alive === false || !player.pos) return;
  // One visitor at a time, and a person at their place comes before a rolled scene: without this the
  // rotation takes the slot the moment the pilot enters the zone and the stranger is never met.
  if (nearestStranger(dir, sectorId, player, now, strangerList(), 0, STRANGER_HOLD_R)) return;
  const local = globalToSectorLocalForSector(player.pos, sectorId);
  if (!local) return;
  const authoredZone = zoneAt(sectorId, local.x, local.z);
  if (authoredZone?.id === ALIEN_SITES.closed_refinery.zoneId) {
    const focused = state.missions?.active?.find(mission => mission.id === state.ui?.trackedMissionId);
    // Keep new optional scenes available for a later visit while the pilot works this objective.
    if (localFurnaceWorksite(focused, state)) return;
  }
  const bellAnchor = struckBellAnchor(state, player);
  const bellNearby = !!bellAnchor;
  const sweepNearby = sweepWindowAdmission(state, runtime.registry, player);
  // Only this placed practice scene can use the site outside an authored zone.
  const zone = authoredZone || (bellNearby
    ? { id: 'struck_bell_practice', type: 'mining_belt', name: 'The practice bell' }
    : sweepNearby ? { id: 'metronome_crossing', type: 'anomaly_deep', name: 'The Metronome crossing' } : null);
  if (!zone || !zone.type) return;
  const seen = seenMap(dir);
  const started = startedMap(dir);
  const ambientLastAt = ambientLastAtMap(dir);
  // Curated rotation only: `livedRotation` marks the thirty physically gated encounters.
  // Ambient scenes and the rest of the compatibility catalog stay generated and playable
  // through authored requests, but they no longer fire uninvited (row 459 — deliberate).
  const candidates = [];
  for (const enc of Object.values(ENCOUNTERS)) {
    if (!enc || enc.livedVignette !== true) continue;
    if (!authoredZone && enc.id !== STRUCK_BELL_ID && enc.id !== SWEEP_WINDOW_ID) continue;
    if (enc.id === STRUCK_BELL_ID) {
      if (!bellNearby) continue;
    } else if (enc.id === SWEEP_WINDOW_ID) {
      if (!sweepNearby) continue;
    } else if (enc.livedRotation !== true) continue;
    // `!= null`: a stamp of exactly 0 (a fire inside the first sim frame, or a
    // round-tripped save) still means consumed — presence, not truthiness, is the check.
    if (seen[enc.id] != null || started[enc.id] != null) continue;
    const zones = enc.zoneTypes || [];
    if (!zones.includes(zone.type)) continue;
    candidates.push(enc);
  }
  if (!candidates.length) return;
  const seed = (state.meta && state.meta.seed) || 1;
  const day = Math.floor(now / 600);
  const zoneKey = zone.id || zone.type;
  // First-hour prop preference (row 459): while eligible prop vignettes exist inside the
  // first 3,600 s, the pick comes from that subset before any other preference applies.
  // After the hour the full eligible curated pool shares the picker's seeded hash.
  let pool = candidates;
  if (now < 3600) {
    const withProp = candidates.filter((enc) => enc.id === STRUCK_BELL_ID || enc.id === SWEEP_WINDOW_ID
      || enc.livedPhysical && enc.livedPhysical.hasProp === true);
    if (withProp.length) pool = withProp;
  }
  const pick = pool.find((enc) => enc.id === STRUCK_BELL_ID)
    || pool.find((enc) => enc.id === SWEEP_WINDOW_ID)
    || pickLivedVignette({ candidates: pool, overlay, seed, sectorId, zoneKey, day, now, ambientLastAt });
  if (!pick) return;
  const ambient = pick.ambientScene === true;
  const placement = pick.id === STRUCK_BELL_ID
    ? { anchor: { ...bellAnchor }, axis: null }
    : pick.id === SWEEP_WINDOW_ID ? { anchor: { ...SWEEP_WINDOW_LANE.start }, axis: null }
    : ambient ? livedScenePlacement(player, seed, sectorId, zoneKey, day, pick.id) : null;
  const ang = ambient ? 0 : (hash32(seed, pick.id, day, 'lived-angle') % 628) / 100;
  const data = livedSceneRequestData({
    ambient,
    overlay,
    seed,
    encounterId: pick.id,
    day,
    axis: placement && placement.axis,
    livedRotation: pick.livedRotation === true,
  });
  const firedBefore = dir.stats && Number.isFinite(dir.stats.fired) ? dir.stats.fired : 0;
  const result = director.requestAuthoredEncounter({
    shapeId: pick.id,
    encounterId: `lived:${pick.id}`,
    sectorId,
    anchor: placement ? placement.anchor : {
      x: player.pos.x + Math.cos(ang) * 720,
      z: player.pos.z + Math.sin(ang) * 720,
    },
    zoneType: zone.type,
    zoneName: zone.name || zone.id,
    data,
    force: true,
  });
  if (!dir.stats) dir.stats = {};
  // Once-ever: a fire that reached the fired counter consumed the scene for this save —
  // even one that fires and aborts on the same tick. A refusal that never fired stays
  // retryable (the gap timer still throttles re-picks).
  const firedAfter = Number.isFinite(dir.stats.fired) ? dir.stats.fired : 0;
  if (firedAfter > firedBefore) startedMap(dir)[pick.id] = now;
  const stampedAt = Number(dir.lastAmbientAt);
  dir.stats.livedNextAt = livedNextAtFor(now, stampedAt, !!(result && result.ok));
  if (ambient && result && result.ok) ambientLastAt[pick.id] = now;
}
