// Second-generation tactical radar.
//
// The radar is a decision instrument, not a miniature screenshot of space. Its primary classes are
// drawn natively as crisp semantic glyphs. Shape, fill, outline weight, direction, and scale carry
// identity before colour does; colour is the fast second channel (owner ruling 2026-10-03). Since
// 2026-10-04 every class also carries a GLOW: a pre-rendered radial-gradient sprite under its glyph
// (geometry, never a blur filter and never a shadow), so the scope stands out of a bright world.
// Contact classes ride the kit's authored silhouettes (its radar glyph path data); the primitives
// below remain as fallbacks for classes the kit does not name.
//
// World projection (fixed chase camera):
//   bx = C - (entity.x - player.x) / range * R
//   by = C - (entity.z - player.z) / range * R
//
// +X reads left and +Z reads up, matching the player-facing world view.
// Off-range threat policy: the nearest hostile becomes a hollow chevron at the rim; persistent
// infrastructure keeps its own hex/ring identity rather than masquerading as another arrow.

import { semanticColor, semanticShape, getFlashReduced } from './accessibility.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { canvasFont } from './canvasFonts.js';
import { isHostileToPlayer } from '../systems/scanner.js';
import { heatZoneInCurrentSector } from '../systems/heat.js';
import { resolveWaypointPresentationEntity, resolveWaypointPresentationPosition, resolveObjectiveGatePresentation } from './navigationWaypoint.js';
import { objectiveIsOffSector } from './objectiveSector.js';
import { isSwarmGlass } from './swarmGlass.js';
import { resolveHudAttention } from './hudAttention.js';
import { tetherReachScale } from '../combat/attachments.js';
import { activeFieldSnapshot } from '../core/fields/fieldReadModel.js';
import { FURNACE_INTAKE } from '../data/furnace.js';
import { SHIPS } from '../data/ships.js';
import { prefersReducedMotion } from './effects/effectRuntime.js';
import {
  CHART_KEY_MARKS,
  MAP_LEGEND_ORDER,
  TACTICAL_MAP_PALETTE,
  drawGateGlyph,
  drawHostileGlyph,
  drawObjectiveBracket,
  drawObjectiveCorridor,
  drawPlayerHull,
  drawStationGlyph,
  formatMinimapDistance,
  formatRadarDistance,
  planObjectiveCue,
  planUnresolvedObjectiveCue,
  projectRadarPoint,
  sanitizeMapLabel,
  symbolDescriptor,
  tacticalRadarMetrics,
} from './map/tacticalMapGrammar.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';
import { canNavigateToKnowledge, discoveryKnowledge } from './sim/discoveryKnowledge.js';
import { resolveEntitySelection } from './sim/stableSelection.js';
import { createChartMinimap } from './chart/chartMinimap.js';
import { chartContactRead, radarBoardBlind, nebulaVeilActive, nebulaVeilBand, VEIL_CLEAR, VEIL_GHOST } from './map/contactVisibility.js';
export { radarBoardBlind, nebulaVeilActive, nebulaVeilBand, VEIL_CLEAR, VEIL_GHOST, VEIL_HIDDEN, NEBULA_VEIL_GHOST_FRACTION, NEBULA_VEIL_HIDE_FRACTION } from './map/contactVisibility.js';
import { MAP_FOCUS, openGalaxyMap } from './mapAuthority.js';
import { contextUiAllowed } from '../data/inputContexts.js';
import { BINDINGS } from './bindings.js';
import { svg as orrSvg, circularText } from './orrery/svg.js';
import { orbitRing, ring as orrRing, hand as orrHand } from './orrery/instruments.js';
import { injectOrrery } from './orrery/tokens.js';
import { flightHudSize, hudCanvasTextPx } from './hudSize.js';
import GLYPHS from '../../assets/ui/kit/assets/radar/radar-glyph-paths.json' with { type: 'json' };

// Radar lead pip: the shared lead solution, dropped when the shot would take over 20 s.
const _simLeadAim = { x: 0, z: 0 };
// The one lead: the sim's `state.player.aimLead` (an offset from the locked target; combat/aimPoint.js publishes it every
// flight tick), not a solve of the radar's own. Returns the world point the guns lead the locked target to, or null when
// the lead is invalid or belongs to another lock.
function simLeadAim(state, tgt) {
  const rec = state.player && state.player.aimLead;
  if (!rec || rec.valid !== true || !tgt || !tgt.pos || rec.targetId !== tgt.id || state.player.targetId !== tgt.id) return null;
  _simLeadAim.x = tgt.pos.x + rec.dx; _simLeadAim.z = tgt.pos.z + rec.dz;
  return _simLeadAim;
}

export const MOBILE_RADAR_METRICS = Object.freeze({ size: 96, center: 48, radius: 44 });
const COMPACT_SIZE = 208;
const COMPACT_C = COMPACT_SIZE / 2;
const COMPACT_R = 100;
const EXPAND_SIZE = 290;
const EXPAND_C = EXPAND_SIZE / 2;
const EXPAND_R = 141;
/* Self-mark clearance for the on-dial objective bracket: the player hull's non-rotating centre
   brackets reach 22 px and the objective bracket reaches 12 px around its point, so below this
   the two marks overlap (the corridor grammar already goes quiet at 34 px). */
const OBJECTIVE_SELF_CLEARANCE_PX = 34;

export const SWARM_DENSITY_THRESHOLD = 8;

/**
 * Distance text the DIAL prints ("RANGE 4.0K", "◆ BEACON · 457"). The shared formatter appends the
 * internal " WU" unit; that shorthand is jargon a new player cannot read (owner 2026-10-27), so the
 * display layer strips it here and the bare number rides the same scale as the RANGE label.
 */
function dialDistance(worldUnits) {
  // The shared formatter emits `m`/`km` (plain-units sweep 2026-11-20); strip either unit
  // spelling so the dial prints a bare number on the RANGE scale, never "457 M".
  return String(formatRadarDistance(worldUnits)).replace(/\s+(?:wu|u|km|m)$/i, '');
}

/** Clock bearing of the nearest hostile glyph that this draw actually painted. */
export function radarHostileCourseText(marks, center, offRangeMarker = null, drawnLimit = MAX_SEMANTIC_HOSTILES) {
  let nearest = null; let distanceSq = Infinity;
  const consider = (mark) => {
    if (!mark || !Number.isFinite(mark.x) || !Number.isFinite(mark.y)) return;
    const d = (mark.x - center) ** 2 + (mark.y - center) ** 2;
    if (d >= 0.25 && d < distanceSq) { nearest = mark; distanceSq = d; }
  };
  for (let i = 0; i < Math.min(marks.length, drawnLimit); i++) consider(marks[i]);
  consider(offRangeMarker);
  if (!nearest) return '';
  const degrees = Math.round((Math.atan2(nearest.x - center, center - nearest.y) * 180 / Math.PI + 360) % 360) % 360;
  const clock = Math.round(degrees / 30) % 12 || 12;
  return `Nearest hostile at ${clock} o'clock, dial bearing ${degrees} degrees.`;
}

/** Accessible copy follows the drawn instrument; menu/empty draws clear its previous course. */
export function publishRadarHostileCourse(canvas, { baseLabel, courseText = '', mode, simTime }) {
  const live = mode === 'flight' && courseText && Number.isFinite(simTime);
  const label = live ? `${baseLabel} ${courseText}` : baseLabel;
  if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
  // The stamp is the actor's freshness check (0.5 s tolerance): a raw per-frame simTime write
  // invalidated this subtree every frame. 0.1 s floor-quantized stays below simTime and cuts
  // ~6/7 of the attribute churn; the label itself still turns on a real bearing change.
  const stamp = live ? String(Math.floor(simTime * 10) / 10) : null;
  const cur = canvas.getAttribute('data-radar-bearing-sim');
  if (stamp == null) { if (cur != null) canvas.removeAttribute('data-radar-bearing-sim'); }
  else if (cur !== stamp) canvas.setAttribute('data-radar-bearing-sim', stamp);
}

const TRAIL_MAX = 7;
const MAX_TRAIL_UPDATES = 72;
const TRAIL_PRUNE_INTERVAL = 20;
const RADAR_QUERY_RADIUS_PAD = 32;
const RADAR_SPATIAL_MIN_ASTEROIDS = 96;
const RADAR_QUERY_VISIT_RATIO_LIMIT = 0.4;
const MAX_SEMANTIC_HOSTILES = 32;
const MAX_SEMANTIC_INFRASTRUCTURE = 20;
/* Priority dial (owner 2026-10-03): ordinary small traffic resolves only inside the close band —
   half the radar range — instead of fogging the whole dial. Stations and gates read sector-wide at
   the rim, hostiles always, and salient ships (selected target, mission targets, named lane
   contacts, POI anchors, capitals) ignore the band. */
export const RADAR_TRAFFIC_RANGE_FRACTION = 0.5;
// Asteroids are cartography, not contacts: the belt renders as a faint density field on a coarse
// grid, and only the nearest few rocks earn individual dots. Hundreds of blips at 4 km scale read
// as grey fog that drowns every real signal on the dial.
const ASTEROID_FIELD_CELLS = 9;
const ASTEROID_DOT_LIMIT = 14;

/** Bench A/B: production default ON. Quantized-player + contact-pose still-layer skips contact census. */
let RADAR_CONTACTS_STILL_LAYER = true;
export function setRadarContactsStillLayerForBench(enabled) {
  RADAR_CONTACTS_STILL_LAYER = enabled !== false;
}
export function getRadarContactsStillLayerForBench() {
  return RADAR_CONTACTS_STILL_LAYER !== false;
}

/** Rescan while contacts still-latched (~0.5 s at 10 Hz radar). */
const RADAR_CONTACTS_STILL_RESCAN_DRAWS = 5;

export function createRadarContactsStillCache() {
  return {
    armed: false,
    qx: 0,
    qz: 0,
    range: 0,
    targetId: null,
    sig: 0,
    hostileCount: 0,
    infraCount: 0,
    neutralCount: 0,
    ghostCount: 0,
    veil: false,
    blind: false,
    crucible: false,
    nearestOffRangeHostile: null,
    salients: 0,
    rescanDraws: 0,
    skipped: false,
  };
}

/**
 * Contact census for radar.draw. When the still-layer latch is armed and the
 * quantized player pose / range / target / contact-pose signature match, skips
 * projection + hostility and reuses retained mark lists (picture-identical at
 * ≤1 wu / ≤1 radar px). `cache` is owned by createRadar (or the microbench).
 */
export function censusRadarContactsStillLayer({
  contacts,
  player,
  playerTeam,
  state,
  range,
  rangeSq,
  metrics,
  targetId,
  projectScratch,
  pushHostileMark,
  pushInfrastructureMark,
  pushNeutralMark,
  hostileMarks,
  infrastructureMarks,
  neutralMarks,
  cache,
  updateTrailFn = null,
  maxTrailUpdates = MAX_TRAIL_UPDATES,
  hostileOf = null,
  veil = false,
  ghostMarks = null,
  pushGhostMark = null,
}) {
  const playerX = player.pos.x;
  const playerZ = player.pos.z;
  const blind = radarBoardBlind(state, player);
  const crucible = state?.run?.kind === 'survival' && state.run.phase !== 'inactive';
  const radarScale = metrics.radius / range;
  const trafficRangeSq = rangeSq * RADAR_TRAFFIC_RANGE_FRACTION * RADAR_TRAFFIC_RANGE_FRACTION;
  const stillQx = Math.round(playerX * radarScale);
  const stillQz = Math.round(playerZ * radarScale);
  const stillLayerOn = RADAR_CONTACTS_STILL_LAYER !== false;

  // Cheap player/range/target gate before contact signature walk.
  const playerStill = stillLayerOn
    && cache.armed
    && stillQx === cache.qx
    && stillQz === cache.qz
    && range === cache.range
    && targetId === cache.targetId
    && (veil === true) === cache.veil
    && (blind === true) === (cache.blind === true)
    && crucible === cache.crucible
    && cache.rescanDraws > 0;

  // FB-035 — live POI plans ride the mark: the readout's radarKind is the blip class and its
  // progress sweeps a small arc. state.world.poiReadouts is the single reader path (keyed by
  // zoneId; the anchor entity carries the stamped link), so no subscriptions reach the census.
  const poiReadouts = state && state.world && state.world.poiReadouts || null;

  let sig = contacts.length * 1315423911;
  if (playerStill || !cache.armed) {
    for (let i = 0; i < contacts.length; i += 1) {
      const e = contacts[i];
      if (!e || !e.pos || !e.alive || e === player) continue;
      const qx = Math.round(e.pos.x);
      const qz = Math.round(e.pos.z);
      const qh = Math.round((Number(e.rot) || 0) * 32);
      const poiBit = e.data && e.data.poiBehavior ? 1 : 0;
      sig = (Math.imul(sig ^ (e.id >>> 0), 0x01000193) ^ qx ^ (qz << 11) ^ (qh << 3) ^ (e.team | 0) ^ (poiBit << 4)) >>> 0;
    }
  }

  const stillHit = playerStill && sig === cache.sig;
  if (stillHit) {
    cache.rescanDraws -= 1;
    cache.skipped = true;
    hostileMarks.length = cache.hostileCount;
    infrastructureMarks.length = cache.infraCount;
    neutralMarks.length = cache.neutralCount;
    if (ghostMarks) ghostMarks.length = cache.ghostCount;
    return {
      skipped: true,
      hostileCount: cache.hostileCount,
      salients: cache.salients,
      nearestOffRangeHostile: cache.nearestOffRangeHostile,
      trailUpdates: 0,
    };
  }

  hostileMarks.length = 0;
  infrastructureMarks.length = 0;
  neutralMarks.length = 0;
  if (ghostMarks) ghostMarks.length = 0;
  let hostileCount = 0;
  let salientContactCount = 0;
  let nearestOffRangeHostile = null;
  let nearestOffRangeHostileDistanceSq = Infinity;
  let trailUpdates = 0;

  for (let i = 0; i < contacts.length; i += 1) {
    const entity = contacts[i];
    if (!entity || !entity.pos || !entity.alive || entity === player) continue;
    const data = entity.data;
    if (crucible && (entity.type === 'station' || entity.type === 'beacon')
      && !(data && (data.roomOwner || data.swarmGateFlare || data.circuitCore || data.circuitMark))) continue;
    const dx = entity.pos.x - playerX;
    const dz = entity.pos.z - playerZ;
    const distanceSq = dx * dx + dz * dz;
    const hostile = hostileOf ? hostileOf(entity) : isHostileToPlayer(entity, playerTeam, state);
    const station = entity.type === 'station';
    const gate = station && !!(entity.data && entity.data.isGate);
    const poiStamped = entity.data && entity.data.poiBehavior;
    const poi = poiStamped && poiReadouts ? poiReadouts[poiStamped.zoneId] || null : null;
    // A dead bank drops everything the scope sensed. A berth is on the chart.
    if (blind && !station) continue;
    const sensedHostile = hostile && !blind;
    if (sensedHostile || station || entity.id === targetId) salientContactCount += 1;

    if (veil && !station) {
      const band = nebulaVeilBand(distanceSq, rangeSq);
      if (band !== VEIL_CLEAR) {
        // Only a contact the radar would normally draw may leave a ghost: the veil never reveals
        // ordinary traffic the close-band dial already hides.
        const hiddenTraffic = !hostile && (entity.type === 'ship' || entity.type === 'drone')
          && !isSalientShip(entity, targetId) && distanceSq > trafficRangeSq;
        // The locked target is never erased: beyond the hide band it stays a ghost while on the dial.
        const lockedGhost = entity.id === targetId && distanceSq <= rangeSq;
        if ((band === VEIL_GHOST || lockedGhost) && pushGhostMark && !hiddenTraffic) {
          const ghost = projectRadarPoint(player.pos, entity.pos, range, metrics, projectScratch);
          if (ghost) pushGhostMark(entity, ghost, distanceSq);
        }
        continue;
      }
    }

    if (distanceSq > rangeSq) {
      if (sensedHostile && distanceSq < nearestOffRangeHostileDistanceSq) {
        nearestOffRangeHostileDistanceSq = distanceSq;
        nearestOffRangeHostile = entity;
      }
      if (station) {
        const projected = projectRadarPoint(player.pos, entity.pos, range, metrics, projectScratch);
        if (projected) pushInfrastructureMark(entity, projected, gate, distanceSq, poi);
      }
      continue;
    }

    // Priority dial: ordinary small traffic (unselected, unmissioned, unnamed, non-capital ships
    // and drones) resolves only inside the close band; everything salient draws sector-wide.
    if (!sensedHostile && !station) {
      const contactType = entity.type;
      if ((contactType === 'ship' || contactType === 'drone')
        && !isSalientShip(entity, targetId)
        && distanceSq > trafficRangeSq) continue;
    }

    const projected = projectRadarPoint(player.pos, entity.pos, range, metrics, projectScratch);
    if (!projected) continue;
    const type = entity.type;
    const wantsTrail = (type === 'ship' || type === 'drone') && trailUpdates < maxTrailUpdates;

    if (sensedHostile) {
      if (wantsTrail && updateTrailFn) {
        updateTrailFn(entity);
        trailUpdates += 1;
      }
      hostileCount += 1;
      pushHostileMark(entity, projected, distanceSq);
      continue;
    }
    if (station) {
      pushInfrastructureMark(entity, projected, gate, distanceSq, poi);
      continue;
    }

    if (wantsTrail && updateTrailFn) {
      updateTrailFn(entity);
      trailUpdates += 1;
    }
    pushNeutralMark(entity, projected, distanceSq, {
      heading: entityHeading(entity),
      type,
      selected: entity.id === targetId,
      named: !!(entity.data && entity.data.namedLaneContactId),
      wantsTrail,
      poi,
    });
  }

  // Recompute sig after walk when player moved (playerStill was false).
  if (!playerStill) {
    sig = contacts.length * 1315423911;
    for (let i = 0; i < contacts.length; i += 1) {
      const e = contacts[i];
      if (!e || !e.pos || !e.alive || e === player) continue;
      const qx = Math.round(e.pos.x);
      const qz = Math.round(e.pos.z);
      const qh = Math.round((Number(e.rot) || 0) * 32);
      const poiBit = e.data && e.data.poiBehavior ? 1 : 0;
      sig = (Math.imul(sig ^ (e.id >>> 0), 0x01000193) ^ qx ^ (qz << 11) ^ (qh << 3) ^ (e.team | 0) ^ (poiBit << 4)) >>> 0;
    }
  }

  cache.armed = true;
  cache.qx = stillQx;
  cache.qz = stillQz;
  cache.range = range;
  cache.targetId = targetId;
  cache.sig = sig;
  cache.hostileCount = hostileMarks.length;
  cache.infraCount = infrastructureMarks.length;
  cache.neutralCount = neutralMarks.length;
  cache.ghostCount = ghostMarks ? ghostMarks.length : 0;
  cache.veil = veil === true;
  cache.blind = blind === true;
  cache.crucible = crucible;
  cache.salients = salientContactCount;
  cache.nearestOffRangeHostile = nearestOffRangeHostile;
  cache.rescanDraws = RADAR_CONTACTS_STILL_RESCAN_DRAWS;
  cache.skipped = false;

  return {
    skipped: false,
    hostileCount,
    salients: salientContactCount,
    nearestOffRangeHostile,
    trailUpdates,
  };
}



/** Bench A/B: production default ON. Quantized-player still-layer skips asteroid field walk. */
let RADAR_ASTEROID_STILL_LAYER = true;
export function setRadarAsteroidStillLayerForBench(enabled) {
  RADAR_ASTEROID_STILL_LAYER = enabled !== false;
}
export function getRadarAsteroidStillLayerForBench() {
  return RADAR_ASTEROID_STILL_LAYER !== false;
}

/** Bench A/B: production default ON. drawTrail uses one path/stroke instead of per-segment. */
let RADAR_DRAW_TRAIL_BATCH = true;
export function setRadarDrawTrailBatchForBench(enabled) {
  RADAR_DRAW_TRAIL_BATCH = enabled !== false;
}
export function getRadarDrawTrailBatchForBench() {
  return RADAR_DRAW_TRAIL_BATCH !== false;
}

/** Rescan while still-latched (~0.5 s at 10 Hz radar). */
const RADAR_ASTEROID_STILL_RESCAN_DRAWS = 5;

/**
 * Asteroid field census for radar.draw. When the still-layer latch is armed and the
 * quantized player pose / range / target / field+index versions match, skips the source
 * walk and reuses the retained cell counts + near-dot slots (picture-identical at ≤1 px).
 * `cache` is a retained record owned by createRadar (or the microbench).
 */
export function censusRadarAsteroidStillLayer({
  asteroidSource,
  player,
  playerX,
  playerZ,
  range,
  rangeSq,
  radarScale,
  center,
  size,
  targetId,
  fieldVersion,
  indexVersion,
  entities,
  fieldCellCounts,
  nearRockSlots,
  cache,
}) {
  const fieldCellPx = size / ASTEROID_FIELD_CELLS;
  const stillQx = Math.round(playerX * radarScale);
  const stillQz = Math.round(playerZ * radarScale);
  const stillLayerOn = RADAR_ASTEROID_STILL_LAYER !== false;
  const stillHit = stillLayerOn
    && cache.armed
    && stillQx === cache.qx
    && stillQz === cache.qz
    && range === cache.range
    && size === cache.size
    && targetId === cache.targetId
    && fieldVersion === cache.fieldVersion
    && indexVersion === cache.indexVersion
    && cache.rescanDraws > 0;

  if (stillHit) {
    cache.rescanDraws -= 1;
    cache.skipped = true;
    return {
      fieldOccupied: cache.fieldOccupied,
      nearRockCount: cache.nearRockCount,
      targetAsteroid: cache.targetValid
        ? (cache.targetOut.x = cache.targetX, cache.targetOut.y = cache.targetY, cache.targetOut)
        : null,
      skipped: true,
    };
  }

  fieldCellCounts.fill(0);
  let fieldOccupied = 0;
  let nearRockCount = 0;
  let targetAsteroid = null;
  const get = entities && typeof entities.get === 'function' ? entities.get.bind(entities) : null;
  // Individual rock dots are close-band detail; the density field stays full-range cartography.
  const nearBandSq = rangeSq * RADAR_TRAFFIC_RANGE_FRACTION * RADAR_TRAFFIC_RANGE_FRACTION;

  for (let i = 0; i < asteroidSource.length; i += 1) {
    const entity = asteroidSource[i];
    if (
      !entity
      || !entity.pos
      || !entity.alive
      || entity === player
      || entity.type !== 'asteroid'
    ) continue;
    const liveRock = get ? get(entity.id) : null;
    if (liveRock && liveRock !== entity) continue;
    if (!liveRock && !entity.fieldResident) continue;
    const dx = entity.pos.x - playerX;
    const dz = entity.pos.z - playerZ;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq > rangeSq) continue;
    const x = center - dx * radarScale;
    const y = center - dz * radarScale;
    const gx = Math.max(0, Math.min(ASTEROID_FIELD_CELLS - 1, Math.floor(x / fieldCellPx)));
    const gy = Math.max(0, Math.min(ASTEROID_FIELD_CELLS - 1, Math.floor(y / fieldCellPx)));
    const key = gy * ASTEROID_FIELD_CELLS + gx;
    if (fieldCellCounts[key] === 0) fieldOccupied += 1;
    fieldCellCounts[key] += 1;
    if (distanceSq <= nearBandSq) {
      if (nearRockCount < ASTEROID_DOT_LIMIT) {
        const slot = nearRockSlots[nearRockCount++];
        slot.x = x; slot.y = y; slot.distanceSq = distanceSq;
        for (let k = nearRockCount - 1; k > 0 && nearRockSlots[k].distanceSq < nearRockSlots[k - 1].distanceSq; k--) {
          const tmp = nearRockSlots[k];
          nearRockSlots[k] = nearRockSlots[k - 1];
          nearRockSlots[k - 1] = tmp;
        }
      } else if (distanceSq < nearRockSlots[nearRockCount - 1].distanceSq) {
        const slot = nearRockSlots[nearRockCount - 1];
        slot.x = x; slot.y = y; slot.distanceSq = distanceSq;
        for (let k = nearRockCount - 1; k > 0 && nearRockSlots[k].distanceSq < nearRockSlots[k - 1].distanceSq; k--) {
          const tmp = nearRockSlots[k];
          nearRockSlots[k] = nearRockSlots[k - 1];
          nearRockSlots[k - 1] = tmp;
        }
      }
    }
    if (entity.id === targetId) {
      if (!cache.targetOut) cache.targetOut = { x: 0, y: 0 };
      cache.targetOut.x = x;
      cache.targetOut.y = y;
      targetAsteroid = cache.targetOut;
    }
  }

  cache.qx = stillQx;
  cache.qz = stillQz;
  cache.range = range;
  cache.size = size;
  cache.targetId = targetId;
  cache.fieldVersion = fieldVersion;
  cache.indexVersion = indexVersion;
  cache.fieldOccupied = fieldOccupied;
  cache.nearRockCount = nearRockCount;
  if (targetAsteroid) {
    cache.targetX = targetAsteroid.x;
    cache.targetY = targetAsteroid.y;
    cache.targetValid = true;
  } else {
    cache.targetValid = false;
  }
  cache.rescanDraws = RADAR_ASTEROID_STILL_RESCAN_DRAWS;
  cache.armed = true;
  cache.skipped = false;
  return {
    fieldOccupied,
    nearRockCount,
    targetAsteroid,
    skipped: false,
  };
}

export function createRadarAsteroidStillCache() {
  return {
    armed: false,
    qx: NaN,
    qz: NaN,
    range: NaN,
    size: 0,
    targetId: null,
    fieldVersion: NaN,
    indexVersion: NaN,
    fieldOccupied: 0,
    nearRockCount: 0,
    targetX: 0,
    targetY: 0,
    targetValid: false,
    targetOut: { x: 0, y: 0 },
    rescanDraws: 0,
    skipped: false,
  };
}

/* Contact colour, owner ruling 2026-10-03 (supersedes the 2026-09-18 one-accent law): the all-bone
   scope read as one monochrome wash — the pilot could not tell stations from traffic from wrecks.
   Class carries hue again, in the accessibility semantic register: allies green, unaligned traffic
   blue-grey, stations cyan, gates violet, wrecks rust; hostile stays the red lamp and the objective
   keeps the amber. Shape still carries role — hue is the fast channel, never the only one. The keys
   stay: shipState() uses membership here to decide "friendly". */
const FRIENDLY_CONTACT = TACTICAL_MAP_PALETTE.friendly;
const FACTION_COLOR = Object.freeze({
  faction_scn: FRIENDLY_CONTACT,
  faction_mts: FRIENDLY_CONTACT,
  faction_dmc: FRIENDLY_CONTACT,
  faction_reach: FRIENDLY_CONTACT,
  faction_quiet: FRIENDLY_CONTACT,
  faction_vael: FRIENDLY_CONTACT,
  faction_free: FRIENDLY_CONTACT,
  faction_choir: FRIENDLY_CONTACT,
});

const CAPITAL_ROLES = new Set(['battlecruiser', 'flagship', 'gunship', 'carrier', 'dreadnought']);
const CAPITAL_DEFS = new Set(
  SHIPS
    .filter((ship) => (ship.tier != null && ship.tier >= 4) || CAPITAL_ROLES.has(ship.role))
    .map((ship) => ship.id),
);

// ---- Contact-class silhouettes (the kit's radar glyph paths) ------------------
// The kit authored twelve Path2D silhouettes explicitly for this canvas (ORRERY §6 promises
// "contacts as class silhouettes"). Each key is one merged Path2D in a 24x24 box centred on
// (12,12), nose up — the same pose the fallback primitives use — so it drops into the existing
// translate / rotate(Math.PI + heading) transform unchanged. Colour keeps carrying stance
// (hostile red / green friendly / blue-grey neutral — TACTICAL_MAP_PALETTE); shape now carries the
// contact's class, so
// the pairing stays colourblind-safe: hostility is still the red fill plus the threat pulse,
// class is the silhouette. Paths are built once at first paint; the 10 Hz draw path only
// ever reads them.
let glyphPathCache = null;
function glyphPathFor(key) {
  if (!glyphPathCache) {
    // Headless tests import this module for its census math — no canvas there.
    if (typeof Path2D === 'undefined') return null;
    const cache = new Map();
    for (const [glyphKey, pathData] of Object.entries(GLYPHS)) {
      const merged = new Path2D();
      for (const d of pathData) merged.addPath(new Path2D(d));
      cache.set(glyphKey, merged);
    }
    glyphPathCache = cache;
  }
  return glyphPathCache.get(key) || null;
}

// Traffic/hull role word → silhouette key. Vocabulary from src/systems/scanner.js,
// src/systems/npcJobsRuntime.js and the roles in src/data/ships.js. Capitals ride the military
// shield at capital weight; anything unmapped keeps its primitive shape below.
const SHIP_DEF_ROLE = new Map(SHIPS.map((ship) => [ship.id, String(ship.role || '').toLowerCase()]));
const ROLE_GLYPH = new Map(Object.entries({
  // combat small craft
  fighter: 'fighter', interceptor: 'fighter', starter: 'fighter', multirole: 'fighter',
  corvette: 'fighter', explorer: 'fighter', exotic: 'fighter', brawler: 'fighter',
  sniper: 'fighter', swarmer: 'fighter',
  // industry and bulk
  hauler: 'freighter', freighter: 'freighter', heavy_hauler: 'freighter',
  ore_carrier: 'freighter', tug: 'freighter', tender: 'freighter',
  miner: 'miner', mining: 'miner', mining_barge: 'miner', surveyor: 'miner',
  // lawful traffic
  patrol: 'patrol', escort: 'patrol', courier: 'patrol', rescue: 'patrol',
  // capitals (military shield)
  gunship: 'patrol', battlecruiser: 'patrol', flagship: 'patrol', carrier: 'patrol', dreadnought: 'patrol',
  // irregulars
  pirate: 'pirate', raider: 'pirate', marauder: 'pirate', corsair: 'pirate', outlaw: 'pirate',
  smuggler: 'pirate', scavenger: 'pirate', salvor: 'pirate',
}));

function contactGlyphKey(entity) {
  const type = entity && entity.type;
  if (type === 'station') return entity.data && entity.data.isGate ? 'gate' : 'station';
  if (type === 'wreck') return 'wreck';
  if (type === 'pickup') return 'beacon';
  if (type === 'payload') return 'freighter';
  if (type === 'drone') return 'fighter';
  if (type !== 'ship') return null;
  const data = entity.data || {};
  const role = String(
    data.trafficRole
    || data.role
    || data.presentationRole
    || (data.defId && SHIP_DEF_ROLE.get(data.defId))
    || (data.ai && data.ai.encounterRole)
    || '',
  ).toLowerCase();
  return ROLE_GLYPH.get(role) || null;
}

const GLYPH_SCALE_NEUTRAL = 0.75;
const GLYPH_SCALE_HOSTILE = 0.85;

// ---- Glow: one soft sprite per colour and size, drawn additively under a glyph -----------------
// Pre-rendered once (a radial gradient on a tiny canvas), so the 10 Hz draw only ever blits.
const GLOW_RGB = Object.freeze({
  neutral: '154,168,188', objective: '242,185,80',
});
const glowSprites = new Map();
function glowSprite(rgb, radius) {
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2.5);
  const key = `${rgb}|${radius}|${dpr}`;
  let sprite = glowSprites.get(key);
  if (sprite !== undefined) return sprite;
  sprite = null;
  try {
    if (typeof document !== 'undefined') {
      const px = Math.max(4, Math.ceil(radius * 2 * dpr));
      const c = document.createElement('canvas');
      c.width = px; c.height = px;
      const sg = c.getContext('2d');
      if (sg && typeof sg.createRadialGradient === 'function') {
        const grad = sg.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
        if (grad && typeof grad.addColorStop === 'function') {
          grad.addColorStop(0, `rgba(${rgb},0.7)`);
          grad.addColorStop(0.2, `rgba(${rgb},0.36)`);
          grad.addColorStop(0.55, `rgba(${rgb},0.1)`);
          grad.addColorStop(1, `rgba(${rgb},0)`);
          sg.fillStyle = grad;
          sg.fillRect(0, 0, px, px);
          sprite = c;
        }
      }
    }
  } catch (_) { sprite = null; }
  glowSprites.set(key, sprite);
  return sprite;
}
function drawGlow(g, x, y, radius, rgb, alpha) {
  if (!(alpha > 0.02)) return;
  const sprite = glowSprite(rgb, radius);
  if (!sprite) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.imageSmoothingEnabled = true;
  g.globalAlpha = Math.min(1, alpha);
  g.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  g.restore();
}
const rgbCache = new Map();
/** "#rrggbb" -> "r,g,b" (the glow's colour), neutral grey-blue for anything unparsable. */
function glowRgbOf(colour) {
  let hit = rgbCache.get(colour);
  if (hit) return hit;
  const m = /^#([0-9a-f]{6})$/i.exec(String(colour || ''));
  hit = m ? `${parseInt(m[1].slice(0, 2), 16)},${parseInt(m[1].slice(2, 4), 16)},${parseInt(m[1].slice(4, 6), 16)}` : GLOW_RGB.neutral;
  rgbCache.set(colour, hit);
  return hit;
}

function drawNeutralSilhouette(g, key, x, y, heading, colour, { selected = false, scale = GLYPH_SCALE_NEUTRAL }) {
  const path = glyphPathFor(key);
  if (!path) return false;
  g.save();
  g.translate(x, y);
  if (Number.isFinite(heading)) g.rotate(Math.PI + heading);
  g.scale(scale, scale);
  g.translate(-12, -12); // the kit's paths are authored in a 24 box centred on (12,12)
  g.globalAlpha = selected ? 1 : 0.8;
  g.strokeStyle = colour;
  g.fillStyle = selected ? colour : TACTICAL_MAP_PALETTE.groundPlate;
  g.lineWidth = (selected ? 1.8 : 1.35) / scale;
  g.fill(path);
  g.stroke(path);
  g.restore();
  return true;
}

function drawHostileSilhouette(g, key, x, y, heading, { selected = false, capital = false }) {
  const path = glyphPathFor(key);
  if (!path) return false;
  const scale = GLYPH_SCALE_HOSTILE * (capital ? 1.35 : 1);
  g.save();
  g.translate(x, y);
  if (Number.isFinite(heading)) g.rotate(Math.PI + heading);
  g.scale(scale, scale);
  g.translate(-12, -12);
  // Threats stay always-filled (grammar law): red fill plus class shape, thin dark edge to stay
  // crisp over bright scene bleed at the rim.
  g.fillStyle = TACTICAL_MAP_PALETTE.hostile;
  g.strokeStyle = selected ? TACTICAL_MAP_PALETTE.ink : 'rgba(5,12,16,0.85)';
  g.lineWidth = (selected ? 1.4 : 1) / scale;
  g.fill(path);
  g.stroke(path);
  g.restore();
  return true;
}

const trailMap = new Map();
// Retained {x,z} slots for contact trails. updateTrail used to allocate a fresh point and
// shift() the dropped one into GC every time a contact moved ~20 wu — steady radar.draw churn.
const trailPointPool = [];

function releaseTrailHistory(history) {
  if (!history || !history.length) return;
  for (let i = 0; i < history.length; i += 1) trailPointPool.push(history[i]);
  history.length = 0;
}

function clearAllTrails() {
  for (const history of trailMap.values()) releaseTrailHistory(history);
  trailMap.clear();
}

export function radarScopeRange(state, expanded = false) {
  const sensorRange = state.ui?.radarRange;
  const shipRange = Number.isFinite(sensorRange) && sensorRange > 0 ? sensorRange : 4000;
  // The arena spans hundreds of units. A sector-wide scale piles its ships onto the pilot mark.
  const localRange = isSwarmGlass(state) ? Math.min(shipRange, 600) : shipRange;
  return expanded ? localRange * 2 : localRange;
}

const DEFAULT_LINE_REACH_WU = 390;
const DEFAULT_GUN_RANGE_WU = 650;

/** Live weapon or mining-beam range in world units for the minimap gun ring. */
export function gunRangeForEntity(entity) {
  const data = entity && entity.data;
  let maxRange = 0;
  const weapons = data && data.weapons;
  if (Array.isArray(weapons)) {
    for (let i = 0; i < weapons.length; i += 1) {
      const r = weapons[i] && Number(weapons[i].range ?? weapons[i].maxRange ?? weapons[i].fireRange);
      if (Number.isFinite(r) && r > maxRange) maxRange = r;
    }
  }
  const miningRange = data && data.miningBeam && Number(data.miningBeam.range);
  if (Number.isFinite(miningRange) && miningRange > maxRange) maxRange = miningRange;
  if (maxRange > 0) return maxRange;
  return Array.isArray(weapons) && weapons.length > 0 ? DEFAULT_GUN_RANGE_WU : 0;
}

/** Live Line latch reach in world units for the minimap Line ring. */
export function lineReachForEntity(state, entity) {
  if (!entity) return DEFAULT_LINE_REACH_WU;
  const data = entity.data || {};
  const derivedSpool = Number(data.derived && data.derived.tetherSpoolMult);
  const runSpool = Number(data.swarmMods && data.swarmMods.tetherLenMult);
  const spoolMult = Math.max(1, Math.min(6,
    (Number.isFinite(derivedSpool) && derivedSpool > 0 ? derivedSpool : 1)
    * (Number.isFinite(runSpool) && runSpool > 0 ? runSpool : 1)));
  const reachScale = tetherReachScale(state, entity);
  return Math.round(DEFAULT_LINE_REACH_WU * spoolMult * (Number.isFinite(reachScale) && reachScale > 0 ? reachScale : 1));
}

/**
 * Breathing minimap sensor range: tightens for a fight and eases wider with ship speed;
 * `expanded` toggles between tight tactical and wide survey coverage in both modes.
 */
export function resolveMinimapTargetRange(state, {
  attention = 'calm',
  expanded = false,
  speed = 0,
  maxSpeed = 180,
  gunRange = 0,
} = {}) {
  const sensorRange = state?.ui?.radarRange;
  const shipRange = Number.isFinite(sensorRange) && sensorRange > 0 ? sensorRange : 4000;
  const speedRatio = Math.max(0, Math.min(1, (Number(speed) || 0) / Math.max(80, Number(maxSpeed) || 180)));
  // A fight is read at the ship's own gun range: the gun ring sits near the scope's edge, so the
  // cast spreads across the instrument instead of clumping on the ship, and a Reach enemy beyond
  // the guns still shows in the frame's wide flanks or pins to the rim.
  const gun = Number(gunRange) > 0 ? Number(gunRange) : DEFAULT_GUN_RANGE_WU;
  const fightRange = Math.max(340, Math.min(760, gun * 1.06));
  if (isSwarmGlass(state)) {
    if (expanded) return Math.round(Math.min(shipRange, 1120 + speedRatio * 240));
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 120));
  }
  if (expanded) {
    return Math.round(Math.min(Math.max(shipRange, 2800) * 1.5, 6000));
  }
  if (attention === 'fight') {
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 160));
  }
  const calmFloor = Math.min(shipRange, 1450);
  const calmCeil = Math.min(shipRange, 3400);
  return Math.round(calmFloor + speedRatio * Math.max(0, calmCeil - calmFloor));
}

/** Show the farthest live weapon or mining beam range. Read the fit each draw so refits move the ring. */
export function rangeRingRatioForEntity(entity, radarRange) {
  const data = entity && entity.data;
  let maxRange = 0;
  const weapons = data && data.weapons;
  if (Array.isArray(weapons)) {
    for (const weapon of weapons) {
      const weaponRange = weapon && weapon.range;
      if (Number.isFinite(weaponRange) && weaponRange > maxRange) maxRange = weaponRange;
    }
  }
  const miningRange = data && data.miningBeam && data.miningBeam.range;
  if (Number.isFinite(miningRange) && miningRange > maxRange) maxRange = miningRange;
  if (!Number.isFinite(radarRange) || radarRange <= 0 || maxRange <= 0) return 0.6;
  return Math.min(maxRange / radarRange, 1);
}

function isCapitalContact(entity) {
  const data = entity && entity.data;
  if (!data) return false;
  if (data.defId && CAPITAL_DEFS.has(data.defId)) return true;
  return CAPITAL_ROLES.has(String(data.trafficRole || data.role || '').toLowerCase());
}

/* A ship too important to hide behind the traffic close-band: the locked target, a mission
   target, a named lane contact, a POI anchor, or a capital hull. */
function isSalientShip(entity, targetId) {
  if (!entity || entity.id === targetId) return true;
  const data = entity.data;
  if (!data) return false;
  if (data.missionTargetSlot != null) return true;
  if (data.namedLaneContactId) return true;
  if (data.poiBehavior) return true;
  return isCapitalContact(entity);
}

function entityHeading(entity) {
  if (entity && Number.isFinite(entity.rot)) return entity.rot;
  const velocity = entity && entity.vel;
  if (velocity && (Math.abs(velocity.x) > 1e-4 || Math.abs(velocity.z) > 1e-4)) {
    return Math.atan2(velocity.x, velocity.z);
  }
  return null;
}

// hostileOf (optional): a frame-scoped `(entity) => boolean` stance resolver. The 10 Hz draw asks
// the same entity's stance from several passes (glow, trail, glyph) — a per-draw memo keeps stance
// live per frame while paying for one isHostileToPlayer evaluation per contact per frame.
function shipState(entity, playerTeam, state, hostileOf) {
  const hostile = hostileOf ? hostileOf(entity) : isHostileToPlayer(entity, playerTeam, state);
  if (hostile) return 'hostile';
  if (entity && entity.factionId && FACTION_COLOR[entity.factionId]) return 'friendly';
  return 'neutral';
}

function contactColor(entity, playerTeam, colorblindMode, state, hostileOf) {
  const semanticState = shipState(entity, playerTeam, state, hostileOf);
  if (colorblindMode && colorblindMode !== 'none') {
    return semanticColor(semanticState, colorblindMode);
  }
  if (semanticState === 'hostile') return TACTICAL_MAP_PALETTE.hostile;
  if (semanticState === 'friendly') return TACTICAL_MAP_PALETTE.friendly;
  // Unaligned traffic reads its trade: industrial hulls sage, lawful hulls steel-blue, everything
  // else the quiet neutral. Stance already won above; colourblind mode keeps the stance-only map.
  const glyphKey = contactGlyphKey(entity);
  if (glyphKey === 'freighter' || glyphKey === 'miner') return TACTICAL_MAP_PALETTE.worker;
  if (glyphKey === 'patrol') return TACTICAL_MAP_PALETTE.lawful;
  return TACTICAL_MAP_PALETTE.neutral;
}

function contactShape(entity, playerTeam, state, hostileOf) {
  const hostile = hostileOf ? hostileOf(entity) : isHostileToPlayer(entity, playerTeam, state);
  if (hostile) return semanticShape('hostile');
  const role = String((entity.data && (entity.data.trafficRole || entity.data.role)) || '').toLowerCase();
  if (role === 'hauler' || role === 'miner' || role === 'smuggler' || role === 'tug') return 'square';
  if (role === 'patrol' || role === 'escort' || role === 'courier' || role === 'rescue') return 'diamond';
  return semanticShape(shipState(entity, playerTeam, state, hostileOf));
}

function updateTrail(entity) {
  let history = trailMap.get(entity.id);
  if (!history) {
    history = [];
    trailMap.set(entity.id, history);
  }
  const last = history[history.length - 1];
  const dx = last ? entity.pos.x - last.x : Infinity;
  const dz = last ? entity.pos.z - last.z : Infinity;
  if (!last || dx * dx + dz * dz > 400) {
    let pt;
    if (history.length >= TRAIL_MAX) {
      // Recycle the dropped tip — same FIFO picture, no alloc and no orphaned point.
      pt = history.shift();
      pt.x = entity.pos.x;
      pt.z = entity.pos.z;
      history.push(pt);
    } else {
      pt = trailPointPool.length ? trailPointPool.pop() : { x: 0, z: 0 };
      pt.x = entity.pos.x;
      pt.z = entity.pos.z;
      history.push(pt);
    }
  }
}

function drawTrail(g, entity, playerX, playerZ, scale, center, colour) {
  const history = trailMap.get(entity.id);
  if (!history || history.length < 2) return;
  g.save();
  g.lineWidth = 1;
  g.strokeStyle = colour;
  if (RADAR_DRAW_TRAIL_BATCH !== false) {
    // One continuous path, one stroke. Prior per-segment stroke faded 0→0.2; a single mid
    // alpha keeps the same readable wake without N canvas strokes on the 10 Hz draw path.
    g.globalAlpha = 0.12;
    g.beginPath();
    for (let i = 0; i < history.length; i += 1) {
      const x = center - (history[i].x - playerX) * scale;
      const y = center - (history[i].z - playerZ) * scale;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  } else {
    for (let i = 1; i < history.length; i += 1) {
      g.globalAlpha = (i / history.length) * 0.2;
      const x0 = center - (history[i - 1].x - playerX) * scale;
      const y0 = center - (history[i - 1].z - playerZ) * scale;
      const x1 = center - (history[i].x - playerX) * scale;
      const y1 = center - (history[i].z - playerZ) * scale;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
  }
  g.restore();
}

// Plain-loop ping census (10 Hz draw path): the old `contacts.some` allocated a closure per draw.
function contactsHaveLivePing(contacts, simTime) {
  const until = Number.isFinite(simTime) ? simTime : 0;
  for (let i = 0; i < contacts.length; i += 1) {
    const entity = contacts[i];
    if (entity && entity.alive && entity.data && entity.data.pingedUntil > until) return true;
  }
  return false;
}

function drawNeutralContact(g, entity, x, y, heading, colour, {
  selected = false,
  named = false,
  playerTeam = null,
  state = null,
  hostileOf = null,
} = {}) {
  const namedScale = named ? 1.25 : 1;
  const glyphKey = contactGlyphKey(entity);
  if (glyphKey) {
    // Class silhouette: the shape names the contact's trade, the colour names its stance.
    drawNeutralSilhouette(g, glyphKey, x, y, heading, colour, {
      selected,
      scale: GLYPH_SCALE_NEUTRAL * namedScale * (isCapitalContact(entity) ? 1.3 : 1),
    });
  } else {
    const shape = contactShape(entity, playerTeam, state, hostileOf);
    const scale = namedScale;
    g.save();
    g.translate(x, y);
    if (Number.isFinite(heading)) g.rotate(Math.PI + heading);
    g.globalAlpha = selected ? 1 : 0.8;
    g.strokeStyle = colour;
    g.fillStyle = selected ? colour : TACTICAL_MAP_PALETTE.groundPlate;
    g.lineWidth = selected ? 1.8 : 1.35;
    if (shape === 'square') {
      g.beginPath();
      g.rect(-3.4 * scale, -3.4 * scale, 6.8 * scale, 6.8 * scale);
    } else if (shape === 'diamond') {
      g.beginPath();
      g.moveTo(0, -4 * scale);
      g.lineTo(3.5 * scale, 0);
      g.lineTo(0, 4 * scale);
      g.lineTo(-3.5 * scale, 0);
      g.closePath();
    } else {
      g.beginPath();
      g.moveTo(0, -4.5 * scale);
      g.lineTo(3.5 * scale, 3.4 * scale);
      g.lineTo(0, 1.3 * scale);
      g.lineTo(-3.5 * scale, 3.4 * scale);
      g.closePath();
    }
    g.fill();
    g.stroke();
    g.restore();
  }
}

function poiProgressRatio(readout) {
  if (!readout) return 0;
  const required = Number(readout.required) || 0;
  if (required <= 0) return 0;
  return Math.max(0, Math.min(1, (Number(readout.progress) || 0) / required));
}

// FB-035 — radarKind rides the mark as the blip class; a planned place gets one shared additive
// cue (open diamond + small progress arc) in the objective lamp. The glyph underneath keeps its
// own shape and colour — per-kind restyle belongs to the ORRERY lane.
function drawPoiClassMark(g, x, y, ratio) {
  g.save();
  g.strokeStyle = TACTICAL_MAP_PALETTE.objective;
  g.globalAlpha = 0.55;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, y - 8);
  g.lineTo(x + 8, y);
  g.lineTo(x, y + 8);
  g.lineTo(x - 8, y);
  g.closePath();
  g.stroke();
  const sweep = Math.max(0, Math.min(1, Number(ratio) || 0));
  if (sweep > 0) {
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(x, y, 10.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sweep);
    g.stroke();
  }
  g.restore();
}

function drawHostileEdgeMarker(g, x, y, angle, selected = false) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.strokeStyle = TACTICAL_MAP_PALETTE.hostile;
  g.fillStyle = selected ? TACTICAL_MAP_PALETTE.hostile : TACTICAL_MAP_PALETTE.groundPlate;
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(-5.5, -5);
  g.lineTo(5.5, 0);
  g.lineTo(-5.5, 5);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

// The selected contact reads by its bright glyph edge and this dashed bearing line from the ship;
// no ring is drawn round any glyph.
function drawTargetRing(g, x, y, center) {
  g.save();
  g.strokeStyle = 'rgba(244,240,230,0.52)';
  g.lineWidth = 1;
  g.setLineDash([3, 4]);
  g.beginPath();
  g.moveTo(center, center);
  g.lineTo(x, y);
  g.stroke();
  g.restore();
}

function drawThreatRing(g, metrics, hostileCount, now, reducedMotion) {
  if (hostileCount < 4) return;
  const severity = Math.min(1, hostileCount / SWARM_DENSITY_THRESHOLD);
  const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.0045);
  const alpha = 0.22 + severity * 0.24 + pulse * 0.08;
  const radius = metrics.radius - 3;
  g.save();
  g.strokeStyle = TACTICAL_MAP_PALETTE.hostile;
  g.lineWidth = hostileCount >= SWARM_DENSITY_THRESHOLD ? 2 : 1.25;
  g.globalAlpha = alpha;
  for (const angle of [-Math.PI * 0.78, -Math.PI * 0.22, Math.PI * 0.22, Math.PI * 0.78]) {
    g.beginPath();
    g.arc(metrics.center, metrics.center, radius, angle - 0.08, angle + 0.08);
    g.stroke();
  }
  g.restore();
}

function waypointLabel(waypoint, hasLocalPosition) {
  const placeLabel = waypoint?.label || waypoint?.mapLabel;
  const sectorLabel = waypoint?.sectorName;
  const raw = (hasLocalPosition ? placeLabel || sectorLabel : sectorLabel || placeLabel) || 'OBJECTIVE';
  // Producers append a distance with a unit ("Beacon 419 u"). Require the unit in the strip —
  // the old optional group also swallowed a bare " 419" and glued the neighbours ("Beaconu").
  const cleaned = String(raw || '').replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').trim();
  return sanitizeMapLabel(cleaned || 'OBJECTIVE', 20);
}

export function resolveRadarObjective(state, sensors = null) {
  // A live Swarm round has no campaign objective to point at: the arena's round readout is the
  // only goal, and a leftover Adventure waypoint is a station the player cannot dock at from here.
  // Explicit Swarm-native objectives (`swarmObjective: true`, e.g. extraction / crate / boss fix)
  // still resolve cleanly on the minimap.
  const waypoint = state && state.nav && state.nav.waypoint;
  if (isSwarmGlass(state) && !(waypoint && waypoint.swarmObjective === true)) return null;
  // A foreign-sector coordinate is not a physical target on this local scope.
  if (objectiveIsOffSector(state, waypoint)) return null;
  let waypointPos = resolveWaypointPresentationPosition(state, waypoint);
  if (sensors && waypoint) {
    const entity = waypoint.stable ? resolveEntitySelection(state, waypoint.stable)
      : resolveWaypointPresentationEntity(state, waypoint);
    if ((entity?.type === 'ship' || entity?.type === 'drone') && !sensors.sees(entity)) {
      waypointPos = waypoint.pos;
    }
  }
  let cueOwner = waypoint;
  if (!waypointPos) {
    const gateFix = resolveObjectiveGatePresentation(state);
    if (gateFix) {
      cueOwner = { label: gateFix.label, kind: 'gate-fallback' };
      waypointPos = gateFix.pos;
    }
  }
  return cueOwner ? { cueOwner, waypointPos, label: waypointLabel(cueOwner, !!waypointPos) } : null;
}

function drawWaypointDiamond(g, cue, now, reducedMotion) {
  const pulse = reducedMotion ? 0 : 0.5 + 0.5 * Math.sin(now * 0.0042);
  drawObjectiveBracket(g, cue.x, cue.y, { pulse });
}

function drawWaypointEdgeArrow(g, cue, now, reducedMotion) {
  const pulse = reducedMotion ? 0 : 0.35 + 0.35 * Math.sin(now * 0.0042);
  drawObjectiveBracket(g, cue.x, cue.y, {
    offRange: true,
    unresolved: !cue.resolved,
    angle: cue.angle,
    pulse,
  });
}

export function placeRadarObjectiveLabel(textWidth, markerX, markerY, size, center, radius) {
  const viewport = Math.max(24, Number(size) || 0);
  const c = Number.isFinite(center) ? center : viewport / 2;
  const r = Math.max(12, Number(radius) || viewport / 2 - 4);
  const width = Math.min(viewport - 8, Math.max(36, Math.ceil(Number(textWidth) || 0) + 10));
  const height = 18;
  const x = Number(markerX) || c;
  const y = Number(markerY) || c;
  const horizontalGap = 14;
  const verticalGap = 13;
  const preferLeft = x >= c;
  const preferAbove = y >= c;
  const candidates = [
    { x: preferLeft ? x - horizontalGap - width : x + horizontalGap, y: y - height / 2 },
    { x: x - width / 2, y: preferAbove ? y - verticalGap - height : y + verticalGap },
    { x: preferLeft ? x + horizontalGap : x - horizontalGap - width, y: y - height / 2 },
    { x: x - width / 2, y: preferAbove ? y + verticalGap : y - verticalGap - height },
  ];
  const playerSafe = { x: c - 16, y: c - 16, width: 32, height: 32 };
  const markerSafe = { x: x - 8, y: y - 8, width: 16, height: 16 };
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  let markerClear = null;
  for (const candidate of candidates) {
    const rect = {
      x: clamp(candidate.x, 4, viewport - 4 - width),
      y: clamp(candidate.y, 4, viewport - 4 - height),
      width,
      height,
    };
    if (hit(rect, markerSafe)) continue;
    if (!hit(rect, playerSafe) || Math.hypot(x - c, y - c) < 20) return rect;
    if (!markerClear) markerClear = rect;
  }
  if (markerClear) return markerClear;
  const angle = Math.atan2(y - c, x - c);
  return {
    x: clamp(c + Math.cos(angle) * Math.min(r * 0.55, 36) - width / 2, 4, viewport - 4 - width),
    y: clamp(c + Math.sin(angle) * Math.min(r * 0.55, 36) - height / 2, 4, viewport - 4 - height),
    width,
    height,
  };
}

// The old drawObjectiveLabel canvas chip (filled + amber-stroked box beside the bracket) is gone:
// a bordered rectangle on the dial broke the instrument law, and the rim Hand plus the objective
// key plate carry the name and distance without it. placeRadarObjectiveLabel stays exported —
// the label solver is shared grammar.

// Range plate layout is a pure function of (range, expanded, metrics.size). Cache it so
// settled flight does not re-measureText + lift-search every HUD frame (cpu-profile-flight:
// drawRangePlate ~102 ms self over 60 s settled).
// The one canvas word size on the dial: renders at the HUD text floor or more at the size the dial is shown
// (hudCanvasTextPx). The radar instance sets it from the dial's measured on-screen scale (syncDialTextScale).
let dialTextPx = hudCanvasTextPx(1);
const dialFont = () => canvasFont(700, dialTextPx, 'data');

const _rangePlateCache = {
  textPx: NaN,
  range: NaN,
  expanded: null,
  size: NaN,
  text: '',
  width: 0,
  height: 18,
  x: 0,
  y: 0,
};

function rangePlateLayout(metrics, range, expanded) {
  const size = metrics.size;
  if (
    _rangePlateCache.textPx === dialTextPx
    && _rangePlateCache.range === range
    && _rangePlateCache.expanded === expanded
    && _rangePlateCache.size === size
  ) {
    return _rangePlateCache;
  }
  const text = `RANGE ${dialDistance(range)}`;
  if (!_rangePlateCache._probe) {
    const c = typeof document !== 'undefined' && document.createElement
      ? document.createElement('canvas')
      : null;
    _rangePlateCache._probe = c ? c.getContext('2d') : null;
  }
  const probe = _rangePlateCache._probe;
  let width;
  if (probe) {
    probe.font = dialFont();
    width = Math.ceil(probe.measureText(text).width) + 12;
  } else {
    width = text.length * 7 + 12;
  }
  const height = Math.max(18, Math.ceil(dialTextPx) + 6);
  const radius = size / 2;
  let lift = 8;
  for (let i = 0; i < 40; i++) {
    const dx = width / 2;
    const dy = radius - lift;
    if (Math.hypot(dx, dy) <= radius - 4) break;
    lift += 2;
  }
  _rangePlateCache.textPx = dialTextPx;
  _rangePlateCache.range = range;
  _rangePlateCache.expanded = expanded;
  _rangePlateCache.size = size;
  _rangePlateCache.text = text;
  _rangePlateCache.width = width;
  _rangePlateCache.height = height;
  _rangePlateCache.x = Math.round(radius - width / 2);
  _rangePlateCache.y = size - lift - height;
  return _rangePlateCache;
}

function drawRangePlate(g, metrics, range, expanded) {
  const layout = rangePlateLayout(metrics, range, expanded);
  g.save();
  g.font = dialFont();
  g.fillStyle = 'rgba(11,13,16,0.90)';
  g.fillRect(layout.x, layout.y, layout.width, layout.height);
  g.strokeStyle = 'rgba(174,183,182,0.42)';
  g.lineWidth = 1;
  g.strokeRect(layout.x + 0.5, layout.y + 0.5, layout.width - 1, layout.height - 1);
  g.fillStyle = expanded ? TACTICAL_MAP_PALETTE.ink : TACTICAL_MAP_PALETTE.inkDim;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(layout.text, layout.x + 6, layout.y + layout.height / 2 + 0.5);
  g.restore();
}

// The heat ring is the costliest single layer (clip + huge-arc fill + dashed stroke). Its look is a pure
// function of the dial-space geometry, so keep the last render on an offscreen layer and blit it while the
// ring has moved less than half a pixel (hovering, slow drift, mining). Fast flight misses and repaints.
const heatLayer = { canvas: null, ctx: null, key: '', owner: null };
function drawHeatZone(g, zone, playerX, playerZ, scale, center, radius) {
  if (!zone || !zone.active || !(zone.radius > 0) || !(zone.level > 0)) return;
  const target = g.canvas;
  if (!target || typeof document === 'undefined' || typeof g.getTransform !== 'function') {
    drawHeatZoneDirect(g, zone, playerX, playerZ, scale, center, radius);
    return;
  }
  const zx = Number.isFinite(zone.center && zone.center.x) ? zone.center.x : 0;
  const zz = Number.isFinite(zone.center && zone.center.z) ? zone.center.z : 0;
  const dx = zx - playerX;
  const dz = zz - playerZ;
  const outside = dx * dx + dz * dz > zone.radius * zone.radius;
  const remaining = outside && (zone.clearAfterS || 0) > 0
    ? Math.max(0, Math.ceil(zone.clearAfterS - (zone.outsideS || 0))) : 0;
  const key = [Math.round((center - dx * scale) * 2), Math.round((center - dz * scale) * 2),
    Math.round(Math.max(2, zone.radius * scale) * 2), outside ? 1 : 0, zone.level, remaining,
    center, radius, target.width, target.height].join('|');
  if (!heatLayer.canvas || heatLayer.owner !== target || heatLayer.canvas.width !== target.width
    || heatLayer.canvas.height !== target.height) {
    heatLayer.canvas = heatLayer.canvas || document.createElement('canvas');
    heatLayer.canvas.width = target.width;
    heatLayer.canvas.height = target.height;
    heatLayer.ctx = heatLayer.canvas.getContext('2d');
    heatLayer.owner = target;
    heatLayer.key = '';
  }
  const lg = heatLayer.ctx;
  if (!lg) { drawHeatZoneDirect(g, zone, playerX, playerZ, scale, center, radius); return; }
  if (heatLayer.key !== key) {
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, heatLayer.canvas.width, heatLayer.canvas.height);
    lg.setTransform(g.getTransform());
    drawHeatZoneDirect(lg, zone, playerX, playerZ, scale, center, radius);
    heatLayer.key = key;
  }
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(heatLayer.canvas, 0, 0);
  g.restore();
}

function drawHeatZoneDirect(g, zone, playerX, playerZ, scale, center, radius) {
  const zoneX = Number.isFinite(zone.center && zone.center.x) ? zone.center.x : 0;
  const zoneZ = Number.isFinite(zone.center && zone.center.z) ? zone.center.z : 0;
  const dx = zoneX - playerX;
  const dz = zoneZ - playerZ;
  const x = center - dx * scale;
  const y = center - dz * scale;
  const zoneRadius = Math.max(2, zone.radius * scale);
  const outside = dx * dx + dz * dz > zone.radius * zone.radius;
  const clearAfter = zone.clearAfterS || 0;
  const remaining = outside && clearAfter > 0
    ? Math.max(0, Math.ceil(clearAfter - (zone.outsideS || 0)))
    : 0;

  g.save();
  g.beginPath();
  g.arc(center, center, radius, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = 'rgba(255,84,112,0.03)';
  g.strokeStyle = outside ? 'rgba(255,205,95,0.68)' : 'rgba(255,84,112,0.58)';
  g.lineWidth = outside ? 1.25 : 1;
  const dash = outside ? [7, 4] : [4, 5];
  const toDial = Math.hypot(center - x, center - y);
  if (toDial + radius < zoneRadius - 2) {
    // Dial wholly inside the zone: no ring visible, just the tint.
    g.fillRect(center - radius, center - radius, radius * 2, radius * 2);
  } else {
    g.beginPath();
    g.arc(x, y, zoneRadius, 0, Math.PI * 2);
    g.fill();
    // Dashing a huge circle is expensive; stroke only the arc that can reach the dial.
    let a0 = 0;
    let a1 = Math.PI * 2;
    let offset = 0;
    if (zoneRadius > radius * 3 && toDial > 1e-3) {
      const cosA = (zoneRadius * zoneRadius + toDial * toDial - radius * radius) / (2 * zoneRadius * toDial);
      if (cosA > -1 && cosA < 1) {
        const half = Math.min(Math.PI, Math.acos(cosA) + 0.05);
        const mid = Math.atan2(center - y, center - x);
        a0 = mid - half;
        a1 = mid + half;
        const period = dash[0] + dash[1];
        offset = -(((a0 * zoneRadius) % period) + period) % period;
      }
    }
    g.setLineDash(dash);
    g.lineDashOffset = a1 - a0 < Math.PI * 2 ? offset : 0;
    g.beginPath();
    g.arc(x, y, zoneRadius, a0, a1);
    g.stroke();
    g.lineDashOffset = 0;
  }
  g.setLineDash([]);
  g.restore();

  g.save();
  g.font = dialFont();
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  g.fillStyle = outside ? 'rgba(255,205,95,0.94)' : 'rgba(255,84,112,0.88)';
  g.fillText(remaining > 0 ? `HEAT ${zone.level}  ${remaining}S` : `HEAT ${zone.level}`, center, center + radius - 5);
  g.restore();
}

// Kit sweep geometry (the kit's radar sweep drawing): a short sector trailing
// the sweep line — bright at the leading edge, falling off across a 45° tail — ported to this
// canvas as a conic gradient so it scales with the dial. Instrument-grade: the wedge peaks at the
// same alpha family as the old line, it does not glow. Reduced motion keeps the same wedge frozen
// at north, exactly where the old static line sat.
const SWEEP_TRAIL_ANGLE = Math.PI / 3;
function drawRadarSweep(g, center, radius, angle) {
  g.save();
  g.beginPath();
  g.moveTo(center, center);
  g.arc(center, center, radius, angle - SWEEP_TRAIL_ANGLE, angle);
  g.closePath();
  // Guard on the RETURNED gradient, not just the API: headless canvas stubs answer every
  // property with a no-op function, so an existence check alone still yields undefined here.
  let gradient = null;
  if (typeof g.createConicGradient === 'function') {
    gradient = g.createConicGradient(angle - SWEEP_TRAIL_ANGLE, center, center);
  }
  if (gradient) {
    gradient.addColorStop(0, 'rgba(143,203,255,0)');
    gradient.addColorStop(SWEEP_TRAIL_ANGLE / (Math.PI * 2), 'rgba(143,203,255,0.10)');
    gradient.addColorStop(1, 'rgba(143,203,255,0)');
    g.fillStyle = gradient;
  } else {
    g.fillStyle = 'rgba(143,203,255,0.035)';
  }
  g.fill();
  // The sweep is underneath the contacts, so it reads as motion without flaring them.
  const ex = center + Math.cos(angle) * radius;
  const ey = center + Math.sin(angle) * radius;
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(205,232,255,0.33)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(center, center); g.lineTo(ex, ey); g.stroke();
  g.restore();
}

function drawBackground(g, center, radius, { grid = true } = {}) {
  g.clearRect(0, 0, center * 2, center * 2);
  // The plate: deep glass, nearly opaque. The old plate was translucent, so a bright structure behind
  // the dial showed straight through it and the scope never stood out of the world.
  const gradient = g.createRadialGradient(center, center, 0, center, center, radius);
  gradient.addColorStop(0, 'rgba(9,13,18,0.96)');
  gradient.addColorStop(0.62, 'rgba(11,16,22,0.94)');
  gradient.addColorStop(0.9, 'rgba(19,25,33,0.93)');
  gradient.addColorStop(1, 'rgba(30,37,47,0.93)');
  g.fillStyle = gradient;
  g.beginPath();
  g.arc(center, center, radius, 0, Math.PI * 2);
  g.fill();

  g.save();
  g.beginPath();
  g.arc(center, center, radius, 0, Math.PI * 2);
  g.clip();
  // range zones: alternate faint bands, so distance reads at a glance
  g.fillStyle = 'rgba(232,226,212,0.04)';
  for (const [r0, r1] of [[0.25, 0.5], [0.75, 1]]) {
    g.beginPath();
    g.arc(center, center, radius * r1, 0, Math.PI * 2);
    g.arc(center, center, radius * r0, 0, Math.PI * 2, true);
    g.fill('evenodd');
  }
  g.strokeStyle = 'rgba(232,226,212,0.05)';
  g.lineWidth = 1;
  // The square grid is the legacy face; under the ORRERY frame the scope is rings and a dotted cross.
  const step = grid ? radius / 3 : Infinity;
  for (let d = step; d <= radius; d += step) {
    g.beginPath();
    g.moveTo(center - d, center - radius);
    g.lineTo(center - d, center + radius);
    g.moveTo(center + d, center - radius);
    g.lineTo(center + d, center + radius);
    g.moveTo(center - radius, center - d);
    g.lineTo(center + radius, center - d);
    g.moveTo(center - radius, center + d);
    g.lineTo(center + radius, center + d);
    g.stroke();
  }
  // The half-range ring is the reference for distance and incoming traffic.
  for (const fraction of [0.5, 1]) {
    g.strokeStyle = fraction === 1 ? 'rgba(236,230,216,0.5)' : 'rgba(232,226,212,0.23)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(center, center, radius * fraction, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = 'rgba(232,226,212,0.10)';
  g.lineWidth = 1;
  const muteR = 18;
  g.beginPath();
  g.moveTo(center, center - radius);
  g.lineTo(center, center - muteR);
  g.moveTo(center, center + muteR);
  g.lineTo(center, center + radius);
  g.moveTo(center - radius, center);
  g.lineTo(center - muteR, center);
  g.moveTo(center + muteR, center);
  g.lineTo(center + radius, center);
  g.stroke();
  g.restore();
}

// ---- ORRERY frame (design/frontend/ORRERY.md §6 Radar Orrery) ------------------------------------
// The canvas stays the dense data layer (contacts, rocks, trails, the lead pip); the instrument
// around it is ORRERY light: the rim, a drifting tick orbit, north, the range ENGRAVED along the
// lower rim (it was a boxed chip on the canvas), and the amber Hand pointing at the objective. It is
// built in canvas coordinates, so every mark lines up with what the canvas draws.
const FRAME_PAD = 26;
function createRadarFrame(size, center, radius) {
  injectOrrery();
  const phone = size === MOBILE_RADAR_METRICS.size;
  const pad = phone ? 16 : FRAME_PAD;
  const root = orrSvg('svg', {
    class: 'orr-svg sf-radar-orrery',
    viewBox: `${-pad} ${-pad} ${size + pad * 2} ${size + pad * 2}`,
    'aria-hidden': 'true',
  });
  const rim = orrRing({ cx: center, cy: center, r: radius + 1, tone: 'rest', width: 1.3, bloom: 0 });
  root.appendChild(rim);
  root.appendChild(orbitRing({ cx: center, cy: center, r: radius + 4, count: 24, major: 6, len: 2, majorLen: 5, tone: 'faint', inward: false }).el);
  if (!phone) root.appendChild(orrSvg('path', {
    d: `M ${center - 4.5} ${center - radius - 13} L ${center} ${center - radius - 19} L ${center + 4.5} ${center - radius - 13}`,
    class: 'orr-core orr-hi', 'stroke-width': 1.2, fill: 'none',
  }));
  const north = orrSvg('text', { x: center, y: center - radius - (phone ? 3 : 22), 'text-anchor': 'middle', 'font-size': 12 });
  if (phone) {
    north.setAttribute('paint-order', 'stroke');
    north.setAttribute('stroke', 'var(--dp-void,#05070a)');
    north.setAttribute('stroke-width', '3');
  }
  north.textContent = 'N';
  root.appendChild(north);
  const objective = orrHand({ cx: center, cy: center, r0: radius - 18, r1: radius + 13, width: 1.5, pip: 4 });
  objective.el.setAttribute('opacity', '0');
  root.appendChild(objective.el);
  // Hover/focus emphasis: a dashed reach-ring outside the rim — the instrument's way of saying
  // "the scope reaches further; activate". Never lit at rest, and a plain static stroke either
  // way, so reduced motion needs no separate path.
  const hintRing = orrSvg('circle', {
    cx: center, cy: center, r: radius + 10, class: 'orr-core orr-rest', fill: 'none',
    'stroke-width': 1, 'stroke-dasharray': '2 5', opacity: 0,
  });
  root.appendChild(hintRing);
  let rangeText = null;
  let rangeNode = null;
  let bearingNow = null;
  let hintNow = false;
  return {
    el: root,
    pad,
    setRange(text) {
      if (text === rangeText) return;
      rangeText = text;
      if (rangeNode) rangeNode.remove();
      // The phone mini dial skips the engraved RANGE legend; it returns on the expanded scope.
      if (phone) { rangeNode = null; return; }
      rangeNode = circularText(center, center, radius + 19, `RANGE  ${text}`.toUpperCase(),
        { startDeg: 270, size: 12, className: 'orr-micro orr-micro--hi', anchor: 'middle', upright: true });
      root.appendChild(rangeNode);
    },
    /** bearing in degrees (0 = up, clockwise) or null for no objective */
    setObjective(bearing) {
      if (bearing === bearingNow) return;
      if (bearing == null) { objective.el.setAttribute('opacity', '0'); bearingNow = null; return; }
      if (bearingNow == null) { objective.el.setAttribute('opacity', '1'); objective.pointTo(bearing, { instant: true }); }
      else objective.pointTo(bearing);
      bearingNow = bearing;
    },
    /** pointer/keyboard emphasis on the dial: light the reach-ring (idempotent). */
    setEmphasis(on) {
      const next = !!on;
      if (next === hintNow) return;
      hintNow = next;
      hintRing.setAttribute('opacity', next ? '0.75' : '0');
    },
    dispose() { objective.dispose(); root.remove(); },
  };
}

/* Contact colour key shown under the dial while no objective is set. Dots borrow the same palette
   the glyphs paint with, so the key can never drift from the scope; the longer explanation for
   each class rides the chip's hover title instead of the plate (a one-line colour-word dump —
   "YOU HULL · RED HOSTILE · …" — was a memory test, not a key). */
const RADAR_LEGEND_ITEMS = [
  { label: 'YOU', colour: TACTICAL_MAP_PALETTE.player, title: 'You are the lit hull at the centre of the dial.' },
  { label: 'HOSTILE', colour: TACTICAL_MAP_PALETTE.hostile, semantic: 'hostile', title: 'Red — ships hostile to you. Always on the dial; the nearest one past the rim becomes an edge chevron.' },
  { label: 'STATION', colour: TACTICAL_MAP_PALETTE.station, title: 'Cyan hex — stations you can dock and trade at. Read sector-wide, even past the rim.' },
  { label: 'GATE', colour: TACTICAL_MAP_PALETTE.gate, title: 'Violet ring — jump gates. Read sector-wide, even past the rim.' },
  { label: 'ALLY', colour: TACTICAL_MAP_PALETTE.friendly, semantic: 'friendly', title: 'Green — allied faction ships.' },
  { label: 'HAULER', colour: TACTICAL_MAP_PALETTE.worker, semantic: 'neutral', title: 'Sage — industrial traffic: haulers, miners, tenders.' },
  { label: 'PATROL', colour: TACTICAL_MAP_PALETTE.lawful, semantic: 'neutral', title: 'Steel-blue — lawful traffic: patrols, escorts, couriers.' },
  { label: 'NEUTRAL', colour: TACTICAL_MAP_PALETTE.neutral, semantic: 'neutral', title: 'Blue-grey — neutral contacts: nearby ships that are neither friend nor foe. Ordinary ships resolve only in the close band (half the dial radius); your target, mission contacts and capitals always show.' },
];

const PING_HIT_PX = 14;

/** Unresolved scanner pings in the current sector, as named courses. No exact wreck position. */
export function radarPingCourses(state) {
  const sectorId = state && state.world && state.world.currentSectorId != null
    ? String(state.world.currentSectorId)
    : null;
  const courses = [];
  for (const entry of discoveryKnowledge(state).entries) {
    if (!entry || entry.tier !== 'ping' || entry.source !== 'ping' || !entry.pos) continue;
    if (canNavigateToKnowledge(entry)) continue;
    if (sectorId && entry.sectorId !== sectorId) continue;
    const prefix = `ping:${entry.sectorId}:`;
    const pingId = entry.id.startsWith(prefix) ? entry.id.slice(prefix.length) : entry.id;
    courses.push({
      type: 'ping',
      pos: { x: entry.pos.x, z: entry.pos.z },
      label: entry.label || 'Unresolved contact',
      reason: entry.label || 'Unresolved contact',
      waypointKind: 'local',
      arrivalRadius: 44,
      autopilot: true,
      targetEntityId: pingId,
    });
  }
  return courses;
}

/** The course under a radar click, or null when the click is empty dial (expand instead). */
export function radarDialCourse(state, playerPos, range, metrics, clickX, clickY) {
  let best = null;
  let bestD = PING_HIT_PX * PING_HIT_PX;
  for (const course of radarPingCourses(state)) {
    const projected = projectRadarPoint(playerPos, course.pos, range, metrics);
    if (!projected || projected.offRange) continue;
    const dx = projected.x - clickX;
    const dy = projected.y - clickY;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD) {
      best = course;
      bestD = d2;
    }
  }
  return best;
}

export function createRadar(ctx) {
  const { state, bus } = ctx;
  const wrap = document.createElement('div');
  wrap.className = 'sf-radar-wrap';

  const dial = document.createElement('div');
  dial.className = 'sf-radar';
  dial.title = 'Local tactical radar — click for expanded sensor range';
  dial.style.position = 'relative';
  // The dial is a control (click: expand / set course), so it takes the full interaction
  // contract: keyboard reach, pressed state, and an expanded announcement. Hover and
  // focus-visible light the frame's reach-ring — the authored hover state.
  dial.setAttribute('role', 'button');
  dial.setAttribute('tabindex', '0');
  dial.setAttribute('aria-expanded', 'false');
  dial.setAttribute('aria-label', 'Local tactical radar. Activate to expand sensor range; with a route set the amber hand marks the objective bearing.');

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const canvas = document.createElement('canvas');
  canvas.className = 'sf-radar-semantic-canvas';
  canvas.setAttribute('role', 'img');
  const backgroundCanvas = document.createElement('canvas');
  // HUD-FRAME-BREADTH: the legacy scope's 'N' is a fixed glyph — raster it into a sprite at
  // configure time so the per-tick paint is a blit, not a text shaping pass.
  const northSprite = document.createElement('canvas');
  const northSpriteLogical = { w: 24, h: 18 };
  let dialTextScaleKey = '';
  const g = canvas.getContext('2d');
  const background = backgroundCanvas.getContext('2d');
  if (!g || !background) {
    wrap.appendChild(dial);
    return { el: wrap, draw() {}, invalidate() {}, destroy() {} };
  }

  let configuredSize = 0;
  let configuredCenter = COMPACT_C;
  let configuredRadius = COMPACT_R;
  let expanded = false;
  let orreryFrame = false;
  let frame = null;
  function mountOrreryFrame() {
    if (frame) frame.dispose();
    frame = createRadarFrame(configuredSize, configuredCenter, configuredRadius);
    // Inside the dial, sized in percent of it, so the frame tracks the dial through every responsive
    // size (208 / 172 / 132) and the expanded scope without a layout read.
    const span = `${(((configuredSize + frame.pad * 2) / configuredSize) * 100).toFixed(3)}%`;
    frame.el.style.cssText = `position:absolute;left:50%;top:50%;width:${span};height:${span};transform:translate(-50%,-50%);pointer-events:none;overflow:visible;z-index:1;`;
    dial.appendChild(frame.el);
  }
  /** Hand the instrument's frame to ORRERY: the canvas keeps the data, the rim/range/north move out. */
  function setOrreryFrame(on) {
    orreryFrame = !!on;
    wrap.classList.toggle('sf-radar-wrap--orrery', orreryFrame);
    drawBackground(background, configuredCenter, configuredRadius, { grid: !orreryFrame });
    if (orreryFrame) mountOrreryFrame();
    else if (frame) { frame.dispose(); frame = null; }
  }

  function restingMetrics() {
    const root = document.documentElement;
    return root?.dataset?.sfMobile === '1' && root?.dataset?.sfMobileFlight === '1'
      ? MOBILE_RADAR_METRICS : tacticalRadarMetrics(false);
  }

  function configureCanvas(size, center, radius) {
    if (configuredSize === size) return;
    configuredSize = size;
    configuredCenter = center;
    configuredRadius = radius;
    const pixels = Math.round(size * dpr);
    canvas.width = pixels;
    canvas.height = pixels;
    backgroundCanvas.width = pixels;
    backgroundCanvas.height = pixels;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    background.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    background.imageSmoothingEnabled = true;
    drawBackground(background, center, radius, { grid: !orreryFrame });
    // Raster the 'N' once at this DPR: the sprite's bottom edge aligns with the old baseline.
    rasterNorth();
    if (orreryFrame) mountOrreryFrame();
  }

  function rasterNorth() {
    northSpriteLogical.w = Math.max(24, Math.ceil(dialTextPx * 2));
    northSpriteLogical.h = Math.max(18, Math.ceil(dialTextPx) + 6);
    northSprite.width = Math.round(northSpriteLogical.w * dpr);
    northSprite.height = Math.round(northSpriteLogical.h * dpr);
    const ng = northSprite.getContext('2d');
    if (ng) {
      ng.setTransform(dpr, 0, 0, dpr, 0, 0);
      ng.fillStyle = 'rgba(232,226,212,0.62)';
      ng.font = dialFont();
      ng.textAlign = 'center';
      ng.textBaseline = 'bottom';
      ng.fillText('N', northSpriteLogical.w / 2, northSpriteLogical.h);
    }
  }

  // The dial's words are sized from how big the dial is SHOWN (CSS box over logical size, with any CSS scale
  // on it). Measured only when the dial's size, the window or the HUD size changes, never per paint.
  function syncDialTextScale() {
    const key = `${configuredSize}|${window.innerWidth}x${window.innerHeight}|${state.settings && state.settings.uiScale}|${state.settings && state.settings.video && state.settings.video.hudScale}`;
    if (key === dialTextScaleKey) return;
    const rect = canvas.getBoundingClientRect();
    const measured = rect.width > 0 && configuredSize > 0;
    if (measured) dialTextScaleKey = key;
    const next = hudCanvasTextPx(measured ? rect.width / configuredSize : 1);
    if (Math.abs(next - dialTextPx) < 0.01) return;
    dialTextPx = next;
    rasterNorth();
  }

  configureCanvas(COMPACT_SIZE, COMPACT_C, COMPACT_R);
  dial.appendChild(canvas);

  const objectiveKey = document.createElement('div');
  objectiveKey.className = 'sf-radar-objective-key sf-radar-semantic-key mono';
  objectiveKey.hidden = false;
  // The key plate serves two masters: the objective readout while a course is set, otherwise the
  // contact legend. Both live here so the plate never changes size or position.
  const objectiveReadout = document.createElement('span');
  objectiveReadout.className = 'sf-radar-objective-readout';
  const legendRow = document.createElement('span');
  legendRow.className = 'sf-radar-legend';
  legendRow.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:1px 12px;';
  const legendDots = [];
  for (const item of RADAR_LEGEND_ITEMS) {
    const chip = document.createElement('span');
    chip.className = 'sf-radar-legend-item';
    chip.title = item.title;
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;white-space:nowrap;';
    const dot = document.createElement('i');
    dot.className = 'sf-radar-legend-dot';
    dot.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:50%;flex:none;background:${item.colour};box-shadow:0 0 5px ${item.colour}59;`;
    chip.append(dot, document.createTextNode(item.label));
    legendRow.appendChild(chip);
    legendDots.push({ dot, item });
  }
  // The dial remaps ship hues under a colorblind mode; the key follows on mode change so the two
  // never disagree. Fixed-hue chips (YOU/STATION/GATE) match the dial in every mode — no remap.
  let legendMode = 'none';
  function refreshLegendDots(mode) {
    legendMode = mode || 'none';
    for (const { dot, item } of legendDots) {
      const c = (legendMode !== 'none' && item.semantic) ? semanticColor(item.semantic, legendMode) : item.colour;
      dot.style.background = c;
    }
  }
  objectiveKey.append(objectiveReadout, legendRow);
  wrap.append(dial, objectiveKey);

  const minimap = createChartMinimap(document, dpr, () => draw(true));
  const chartFooter = document.createElement('div');
  chartFooter.className = 'sf-flight-chart__footer';
  chartFooter.hidden = true;
  const chartButton = document.createElement('button');
  chartButton.type = 'button';
  chartButton.className = 'sf-flight-chart__open';
  const chartKey = document.createElement('kbd');
  chartKey.textContent = BINDINGS.localmap.label;
  chartButton.append(chartKey, document.createTextNode(' · Chart'));
  chartButton.setAttribute('aria-label', `Open sector chart (${BINDINGS.localmap.label})`);
  chartButton.addEventListener('click', () => {
    if (contextUiAllowed(state, 'localmap')) openGalaxyMap(ctx, { focus: MAP_FOCUS.LOCAL, source: 'hud' });
  });
  const footerSep = document.createElement('span');
  footerSep.className = 'sf-flight-chart__sep';
  footerSep.setAttribute('aria-hidden', 'true');
  footerSep.textContent = '·';
  const rangeButton = document.createElement('button');
  rangeButton.type = 'button';
  rangeButton.className = 'sf-flight-chart__range';
  rangeButton.setAttribute('aria-pressed', 'false');
  rangeButton.setAttribute('aria-label', 'Toggle minimap sensor range between tactical and survey');
  rangeButton.textContent = 'Survey';
  rangeButton.addEventListener('click', () => setExpanded(!expanded));
  chartFooter.append(chartButton, footerSep, rangeButton);
  if (minimap) {
    minimap.canvas.hidden = true;
    minimap.plate.hidden = true;
    dial.append(minimap.plate, minimap.canvas);
    wrap.appendChild(chartFooter);
    wrap.__minimapStats = () => ({ ...minimap.getStats(), censusReuses: chartCensusReuses });
    if (typeof window !== 'undefined') window.__SF_MINIMAP_STATS__ = () => ({ ...minimap.getStats(), censusReuses: chartCensusReuses });
  }
  let chartShown = false;
  let chartFooterHidden = true;

  function syncRangeButton() {
    const label = expanded ? 'Tactical' : 'Survey';
    if (rangeButton.textContent !== label) rangeButton.textContent = label;
    const pressed = expanded ? 'true' : 'false';
    if (rangeButton.getAttribute('aria-pressed') !== pressed) rangeButton.setAttribute('aria-pressed', pressed);
  }

  function syncChart() {
    const isTouchFlight = document.documentElement?.dataset?.sfMobileFlight === '1';
    const shows = !!minimap && orreryFrame && !isTouchFlight;
    const footerHidden = !shows || isSwarmGlass(state);
    if (footerHidden !== chartFooterHidden) {
      chartFooterHidden = footerHidden;
      chartFooter.hidden = footerHidden;
    }
    if (shows !== chartShown) {
      chartShown = shows;
      wrap.classList.toggle('sf-radar-wrap--chart', shows);
      minimap.canvas.hidden = !shows;
      minimap.plate.hidden = !shows;
      if (shows) {
        dial.setAttribute('aria-label', expanded
          ? 'Flight minimap, wide survey range. Activate to switch to tactical range.'
          : 'Flight minimap, tactical range. Activate to switch to wide survey range.');
      }
      if (shows && expandedHome && wrap.parentElement !== expandedHome) {
        expandedHome.appendChild(wrap);
        expandedHome = null;
        wrap.style.cssText = '';
      }
    }
    return shows;
  }

  const parityTeardown = installMapParityBridge();

  // Where the wrap lives while expanded (legacy/mobile round dial only). In unified visor mode,
  // toggling range switches between tight tactical and wide survey right inside the same frame.
  let expandedHome = null;

  function setExpanded(value) {
    expanded = !!value;
    syncRangeButton();
    const rootEl = wrap.ownerDocument?.documentElement;
    if (rootEl) rootEl.dataset.sfRadarExpanded = expanded ? '1' : '0';
    dial.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (chartShown) {
      dial.classList.remove('sf-radar--expanded');
      wrap.classList.remove('sf-radar-wrap--expanded');
      dial.setAttribute('aria-label', expanded
        ? 'Flight minimap, wide survey range. Activate to switch to tactical range.'
        : 'Flight minimap, tactical range. Activate to switch to wide survey range.');
      draw(true);
      return;
    }
    dial.classList.toggle('sf-radar--expanded', expanded);
    wrap.classList.toggle('sf-radar-wrap--expanded', expanded);
    dial.setAttribute('aria-label', expanded
      ? 'Local tactical radar, expanded. Activate to collapse to the flight dial.'
      : 'Local tactical radar. Activate to expand sensor range; with a route set the amber hand marks the objective bearing.');
    if (expanded) {
      if (!expandedHome) {
        expandedHome = wrap.parentElement || null;
        const host = wrap.closest('#hud') || document.body;
        host.appendChild(wrap);
      }
    } else if (expandedHome && wrap.parentElement !== expandedHome) {
      expandedHome.appendChild(wrap);
      expandedHome = null;
    }
    if (expanded) configureCanvas(EXPAND_SIZE, EXPAND_C, EXPAND_R);
    else { const m = restingMetrics(); configureCanvas(m.size, m.center, m.radius); }
    wrap.style.cssText = expanded
      ? 'position:fixed;bottom:18px;right:18px;z-index:200;display:flex;flex-direction:column;align-items:center;gap:6px;'
      : '';
    bus?.emit?.('hud:layoutChanged', { key: 'radar' });
    draw(true);
  }

  const onDialClick = (ev) => {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (chartShown) {
      const hit = !radarBoardBlind(state, player) && minimap.findCourse(ev);
      const course = hit && radarPingCourses(state).find(candidate => candidate.targetEntityId === hit.targetEntityId);
      if (course && bus && contextUiAllowed(state, 'localmap')) {
        bus.emit('ui:setCourse', course);
        bus.emit('toast', { text: 'Autopilot set: ' + course.label, kind: 'info', ttl: 3 });
      } else setExpanded(!expanded);
      return;
    }
    if (!contextUiAllowed(state, 'localmap')) return;
    const rect = canvas.getBoundingClientRect();
    if (player && player.pos && !radarBoardBlind(state, player) && rect.width > 0 && rect.height > 0 && bus) {
      const x = ((ev.clientX - rect.left) / rect.width) * configuredSize;
      const y = ((ev.clientY - rect.top) / rect.height) * configuredSize;
      const range = radarScopeRange(state, expanded);
      const course = radarDialCourse(state, player.pos, range, (expanded ? tacticalRadarMetrics(true) : restingMetrics()), x, y);
      if (course) {
        bus.emit('ui:setCourse', course);
        bus.emit('toast', { text: 'Autopilot set: ' + course.label, kind: 'info', ttl: 3 });
        return;
      }
    }
    setExpanded(!expanded);
  };
  const onDialKeydown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
    if (!chartShown && !contextUiAllowed(state, 'localmap')) return;
    ev.preventDefault();
    setExpanded(!expanded);
  };
  // Authored hover/focus states: the frame lights its reach-ring. focus-visible is matched so
  // mouse activation never flashes the ring — keyboard arrival does.
  const dialEmphasis = (on) => { if (frame) frame.setEmphasis(on); };
  const onDialEnter = () => dialEmphasis(true);
  const onDialLeave = () => dialEmphasis(false);
  const onDialFocus = () => {
    try { dialEmphasis(dial.matches(':focus-visible')); } catch (_) { dialEmphasis(true); }
  };
  const onDialBlur = () => dialEmphasis(false);
  dial.addEventListener('click', onDialClick);
  dial.addEventListener('keydown', onDialKeydown);
  dial.addEventListener('mouseenter', onDialEnter);
  dial.addEventListener('mouseleave', onDialLeave);
  dial.addEventListener('focus', onDialFocus);
  dial.addEventListener('blur', onDialBlur);

  let contactList = [];
  let asteroidList = [];
  let contactsDirty = true;
  let cachedEntityList = null;
  let cachedLength = -1;
  let cachedPlayerId = null;
  let mergedAsteroids = null;
  let cachedFieldVersion = -1;
  let cachedLiveAsteroids = null;
  let cachedLiveLen = -1;
  const radarQueryScratch = [];
  const fieldCellCounts = new Uint16Array(ASTEROID_FIELD_CELLS * ASTEROID_FIELD_CELLS);
  const nearRockSlots = Array.from({ length: ASTEROID_DOT_LIMIT }, () => ({ x: 0, y: 0, distanceSq: Infinity }));
  // Asteroid still-layer cache (see censusRadarAsteroidStillLayer).
  const asteroidStillCache = createRadarAsteroidStillCache();
  const hostileMarks = [];
  const renderedHostiles = [];
  const occupiedCells = new Set();
  const infrastructureMarks = [];
  // Retained projection + mark slots: projectRadarPoint used to Object.freeze a fresh record
  // per contact, and each mark held that record. Scratch + pooled mark rows keep picture
  // identical (x/y/angle/offRange copied into the mark) without per-draw alloc.
  const projectScratch = {
    x: 0, y: 0, dx: 0, dz: 0, distance: 0, offRange: false, angle: 0, scale: 0, resolved: true,
  };
  // Second scratch for the lead-line path: aim point and target point are both projected in one
  // stroke, so they cannot share a single out record.
  const projectScratchB = {
    x: 0, y: 0, dx: 0, dz: 0, distance: 0, offRange: false, angle: 0, scale: 0, resolved: true,
  };
  const hostileMarkPool = [];
  const infrastructureMarkPool = [];
  const neutralMarkPool = [];
  const neutralMarks = [];
  const contactsStillCache = createRadarContactsStillCache();
  function pushHostileMark(entity, projected, distanceSq) {
    let mark = hostileMarkPool[hostileMarks.length];
    if (!mark) {
      mark = { entity: null, x: 0, y: 0, distanceSq: 0 };
      hostileMarkPool[hostileMarks.length] = mark;
    }
    mark.entity = entity;
    mark.x = projected.x;
    mark.y = projected.y;
    mark.distanceSq = distanceSq;
    hostileMarks.push(mark);
  }
  function pushInfrastructureMark(entity, projected, gate, distanceSq, poi) {
    let mark = infrastructureMarkPool[infrastructureMarks.length];
    if (!mark) {
      mark = {
        entity: null, x: 0, y: 0, gate: false, offRange: false, angle: 0, distanceSq: 0,
        poiKind: null, poiProgress: 0,
      };
      infrastructureMarkPool[infrastructureMarks.length] = mark;
    }
    mark.entity = entity;
    mark.x = projected.x;
    mark.y = projected.y;
    mark.gate = gate;
    mark.offRange = projected.offRange;
    mark.angle = projected.angle;
    mark.distanceSq = distanceSq;
    mark.poiKind = poi && poi.radarKind || null;
    mark.poiProgress = poiProgressRatio(poi);
    infrastructureMarks.push(mark);
  }
  const ghostMarks = [];
  const ghostMarkPool = [];
  function pushGhostMark(entity, projected, distanceSq) {
    let mark = ghostMarkPool[ghostMarks.length];
    if (!mark) {
      mark = { entity: null, x: 0, y: 0, distanceSq: 0 };
      ghostMarkPool[ghostMarks.length] = mark;
    }
    mark.entity = entity;
    mark.x = projected.x;
    mark.y = projected.y;
    mark.distanceSq = distanceSq;
    ghostMarks.push(mark);
  }
  function pushNeutralMark(entity, projected, distanceSq, meta) {
    let mark = neutralMarkPool[neutralMarks.length];
    if (!mark) {
      mark = {
        entity: null, x: 0, y: 0, distanceSq: 0,
        heading: null, type: '', selected: false, named: false, wantsTrail: false,
        poiKind: null, poiProgress: 0,
      };
      neutralMarkPool[neutralMarks.length] = mark;
    }
    mark.entity = entity;
    mark.x = projected.x;
    mark.y = projected.y;
    mark.distanceSq = distanceSq;
    mark.heading = meta.heading;
    mark.type = meta.type;
    mark.selected = meta.selected;
    mark.named = meta.named;
    mark.wantsTrail = meta.wantsTrail;
    mark.poiKind = meta.poi && meta.poi.radarKind || null;
    mark.poiProgress = poiProgressRatio(meta.poi);
    neutralMarks.push(mark);
  }
  // Reused option records for the glyph draw calls. The draw functions destructure and read
  // only; nothing retains these between contacts.
  const neutralOpts = { selected: false, named: false, playerTeam: null, state: null };
  const hostileOpts = { selected: false, capital: false };
  const glyphOpts = { offRange: false, angle: 0 };
  const zeroVel = { x: 0, z: 0 };
  // Retain the stance memo across draws.  The radar still clears it at the start of each draw so
  // combat/rep changes are live, but the Map and resolver closure no longer allocate at 10 Hz.
  const stanceMemo = new Map();
  let stancePlayerTeam = null;
  function hostileOf(entity) {
    let verdict = stanceMemo.get(entity);
    if (verdict === undefined) {
      verdict = isHostileToPlayer(entity, stancePlayerTeam, state);
      stanceMemo.set(entity, verdict);
    }
    return verdict;
  }
  let trailPruneCountdown = 0;
  let lastAriaLabel = '';
  let lastPlayerHullHitAt = -Infinity;
  let displayRange = null;
  let lastRangeStepSimS = null;
  let lastChartHostiles = 0;
  let castAnnounce = null;
  let castAnnouncements = 0;
  let lastChartCensusSimS = null;
  let lastChartCensusTarget = null;
  let lastChartCensusRange = 0;
  let chartCensusReuses = 0;
  let quietTick = 0;
  const offRangeHostileScratch = [];
  const mineScratch = [];
  const roomWallScratch = [];
  const staticHazardScratch = [];
  const unsubscribers = [];

  function markContactsDirty() {
    contactsDirty = true;
  }

  function recordPlayerDamageHit(payload) {
    if (!payload || !minimap) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (!player || !player.pos) return;
    const hullHit = (Number(payload.hullDamage) > 0)
      || (Number(payload.hullDelta) < 0)
      || payload.hullHit === true
      || payload.dominantLayer === 'hull'
      || payload.kind === 'hull'
      || (!payload.shieldHit && Number(payload.damage) > 0);
    if (hullHit && Number.isFinite(state.simTime)) lastPlayerHullHitAt = state.simTime;
    const attacker = payload.attackerId != null && state.entities?.get ? state.entities.get(payload.attackerId) : null;
    const sourcePos = payload.attackerPos || payload.sourcePos || payload.hitPoint || payload.pos || attacker?.pos;
    if (!sourcePos || !Number.isFinite(sourcePos.x) || !Number.isFinite(sourcePos.z)) return;
    const dxScreen = -(sourcePos.x - player.pos.x);
    const dyScreen = -(sourcePos.z - player.pos.z);
    if (Math.hypot(dxScreen, dyScreen) < 1e-3) return;
    const nowMs = (Number.isFinite(state.simTime) ? state.simTime : 0) * 1000;
    minimap.recordHit({
      angle: Math.atan2(dyScreen, dxScreen),
      atMs: nowMs,
      strength: hullHit ? 1.0 : 0.62,
      layer: hullHit ? 'hull' : 'shield',
    });
  }

  function onSectorEnter() {
    clearHostileCourse();
    clearAllTrails();
    displayRange = null;
    lastRangeStepSimS = null;
    minimap?.resetSector();
    if (expanded) setExpanded(false);
    markContactsDirty();
    asteroidStillCache.armed = false;
    asteroidStillCache.rescanDraws = 0;
  }

  if (bus && typeof bus.on === 'function') {
    for (const [event, handler] of [
      // Contact bookkeeping is aggregate: the dirty flag re-scans the live map,
      // so the coalesced batch covers a materialization burst in one dispatch.
      ['entity:spawnedBatch', markContactsDirty],
      ['entity:destroyed', markContactsDirty],
      ['game:started', markContactsDirty],
      ['save:loaded', markContactsDirty],
      ['sector:enter', onSectorEnter],
      // Swarm arenas announce their own enter; the radar's trails and expanded state
      // belong to the departed sector and reset exactly like an ordinary sector enter.
      ['swarm:arenaEntered', onSectorEnter],
      ['mode:changed', ({ mode } = {}) => { if (mode !== 'flight') clearHostileCourse(); }],
      ['combat:damage', (p) => { if (p && p.targetId === state.playerId) recordPlayerDamageHit(p); }],
      // A composed round names its cast before contact: the minimap shows the arriving jobs.
      ['encounter:castAnnounced', (p) => {
        const jobs = p && Array.isArray(p.jobs) ? p.jobs.filter((j) => typeof j === 'string') : [];
        if (!jobs.length) return;
        castAnnounce = { jobs: jobs.slice(0, 6), atS: Number.isFinite(state.simTime) ? state.simTime : 0 };
        castAnnouncements += 1;
        if (typeof window !== 'undefined') window.__SF_CAST_ANNOUNCED__ = (window.__SF_CAST_ANNOUNCED__ || 0) + 1;
      }],
      ['physics:impact', (p) => {
        if (!p || (p.aId !== state.playerId && p.bId !== state.playerId)) return;
        if (!(Number(p.damage) > 0 || Number(p.hullDamage) > 0 || Number(p.impulse) > 120)) return;
        const otherId = p.aId === state.playerId ? p.bId : p.aId;
        const other = state.entities?.get ? state.entities.get(otherId) : null;
        recordPlayerDamageHit({ hullHit: true, sourcePos: other?.pos || p.pos, hullDamage: p.hullDamage || p.damage || 1 });
      }],
    ]) {
      const off = bus.on(event, handler);
      if (typeof off === 'function') unsubscribers.push(off);
    }
  }

  function isRadarContact(entity, player) {
    if (!entity || entity === player) return false;
    return entity.type !== 'projectile' && entity.type !== 'fx';
  }

  function indexedRadarContacts() {
    const index = state.entityIndex;
    if (!entityIndexMarked(index)) return null;
    if (!Array.isArray(index.radarContacts) || !Array.isArray(index.radarAsteroids)) return null;
    return index;
  }

  function refreshContacts(player) {
    if (indexedRadarContacts()) return;
    const list = state.entityList;
    if (!Array.isArray(list)) return;
    if (
      !contactsDirty
      && cachedEntityList === list
      && cachedLength === list.length
      && cachedPlayerId === state.playerId
    ) return;

    contactList = [];
    asteroidList = [];
    for (let i = 0; i < list.length; i += 1) {
      const entity = list[i];
      if (!isRadarContact(entity, player)) continue;
      if (entity.type === 'asteroid') asteroidList.push(entity);
      else contactList.push(entity);
    }
    cachedEntityList = list;
    cachedLength = list.length;
    cachedPlayerId = state.playerId;
    contactsDirty = false;
  }

  function contactsFor(player) {
    const index = indexedRadarContacts();
    if (index) return index.radarContacts;
    refreshContacts(player);
    return contactList;
  }

  function asteroidsFor(player) {
    const index = indexedRadarContacts();
    const live = index ? index.radarAsteroids : (refreshContacts(player), asteroidList);
    const field = state.world && state.world.asteroidField;
    const rocks = field && Array.isArray(field.rocks) ? field.rocks : null;
    if (!rocks || rocks.length === 0) return live;
    if (
      mergedAsteroids
      && cachedFieldVersion === field.version
      && cachedLiveAsteroids === live
      && cachedLiveLen === live.length
    ) return mergedAsteroids;
    mergedAsteroids = live.slice();
    for (let i = 0; i < rocks.length; i++) {
      const rec = rocks[i];
      if (!rec || rec.alive === false || rec.liveEntityId != null) continue;
      mergedAsteroids.push(rec);
    }
    cachedFieldVersion = field.version;
    cachedLiveAsteroids = live;
    cachedLiveLen = live.length;
    return mergedAsteroids;
  }

  function nearbyAsteroidCandidates(playerX, playerZ, range, asteroidCount) {
    const hash = state.spatialHash;
    if (!hash || typeof hash.queryRadius !== 'function') return null;
    if (!hash.diagnostics || !(hash.diagnostics.activeBuckets > 0)) return null;
    if (asteroidCount < RADAR_SPATIAL_MIN_ASTEROIDS) return null;
    const queryRadius = range + RADAR_QUERY_RADIUS_PAD;
    const cell = Math.max(1, hash.cell || 64);
    const x0 = Math.floor((playerX - queryRadius) / cell);
    const x1 = Math.floor((playerX + queryRadius) / cell);
    const z0 = Math.floor((playerZ - queryRadius) / cell);
    const z1 = Math.floor((playerZ + queryRadius) / cell);
    const rectangularVisits = (x1 - x0 + 1) * (z1 - z0 + 1);
    const activeBuckets = hash.diagnostics.activeBuckets
      || (hash._activeBuckets && hash._activeBuckets.length)
      || 0;
    const estimatedVisits = rectangularVisits > activeBuckets * 3
      ? activeBuckets
      : rectangularVisits;
    if (estimatedVisits > asteroidCount * RADAR_QUERY_VISIT_RATIO_LIMIT) return null;
    radarQueryScratch.length = 0;
    hash.queryRadius(playerX, playerZ, queryRadius, radarQueryScratch, { countDiagnostics: false });
    return radarQueryScratch;
  }

  let objectiveKeyMode = '';
  function setObjectiveKeyMode(mode) {
    if (objectiveKeyMode === mode) return;
    objectiveKeyMode = mode;
    const legendOn = mode === 'legend';
    legendRow.style.display = legendOn ? 'flex' : 'none';
    objectiveReadout.style.display = legendOn ? 'none' : '';
    objectiveKey.dataset.mode = mode;
  }

  function updateObjectiveKey(label, cue) {
    if (label) {
      const distance = cue && cue.resolved ? dialDistance(cue.distance) : 'ROUTE PENDING';
      // The diamond alone keys the objective (the amber Hand on the rim points the same bearing),
      // so the plate leads with the NAME — the thing a pilot scans for — then the distance. The
      // old "OBJECTIVE 457 WU · BEACON" buried the name and wrapped past the dial's width.
      const nextText = `◆ ${label} · ${distance}`;
      if (objectiveReadout.textContent !== nextText) {
        const node = objectiveReadout.firstChild;
        if (node && node.nodeType === 3 && node === objectiveReadout.lastChild) node.data = nextText;
        else objectiveReadout.textContent = nextText;
      }
      objectiveKey.title = `The amber diamond marks your objective (${label}). ${distance}.`;
      setObjectiveKeyMode('objective');
      return;
    }
    objectiveKey.title = 'Contact key — colours match the dial. Hover an entry for detail.';
    setObjectiveKeyMode('legend');
  }

  function draw(force = false) {
    stanceMemo.clear();
    if (state.mode !== 'flight') clearHostileCourse();
    if (expanded) configureCanvas(EXPAND_SIZE, EXPAND_C, EXPAND_R);
    else { const m = restingMetrics(); configureCanvas(m.size, m.center, m.radius); }

    syncDialTextScale();
    const metrics = expanded ? tacticalRadarMetrics(true) : restingMetrics();
    const size = configuredSize;
    const center = configuredCenter;
    const radius = configuredRadius;
    const now = (Number.isFinite(state.simTime) ? state.simTime : 0) * 1000;
    const reducedMotion = prefersReducedMotion()
      || !!(state.settings && state.settings.video && state.settings.video.motionReduce)
      || !!document.documentElement?.classList?.contains('sf-reduce-motion');
    const showChart = syncChart();
    // The minimap paints at the HUD's 20 Hz only while something hostile is on it or a hit is
    // flashing; a calm scope paints at 10 Hz (every other tick).
    if (showChart) {
      const hitFresh = Number.isFinite(state.simTime) && state.simTime - lastPlayerHullHitAt < 0.7;
      quietTick = (lastChartHostiles > 0 || hitFresh) ? 0 : quietTick + 1;
      // An explicit redraw (resize, range toggle) always paints; only the steady tick is halved.
      if (!force && quietTick % 2 === 1) return;
    }

    if (!showChart) {
      g.clearRect(0, 0, size, size);
      g.drawImage(backgroundCanvas, 0, 0, size, size);
    }

    // One crisp sweep line preserves sensor motion without washing the entire instrument in bloom.
    const sweepAngle = reducedMotion ? -Math.PI / 2 : ((now % 3600) / 3600) * Math.PI * 2;
    if (!showChart && !reducedMotion) drawRadarSweep(g, center, radius, sweepAngle);

    // HUD-FRAME-BREADTH: the static 'N' is rastered once at configure time and blitted back —
    // one drawImage instead of a full text shape + raster on every scope paint.
    if (!showChart && !frame && northSprite) {
      g.drawImage(northSprite, 0, 0, northSprite.width, northSprite.height,
        center - northSpriteLogical.w / 2, center - radius + 14 - northSpriteLogical.h,
        northSpriteLogical.w, northSpriteLogical.h);
    }

    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (!player || !player.pos) {
      clearHostileCourse();
      updateObjectiveKey(null, null);
      return;
    }

    const playerX = player.pos.x;
    const playerZ = player.pos.z;
    const targetId = state.player && state.player.targetId;
    const playerTeam = player.team;
    stancePlayerTeam = playerTeam;

    let range = radarScopeRange(state, expanded);
    if (showChart) {
      const attention = resolveHudAttention(state, { lastPlayerHullHitAt });
      const speed = player.vel ? Math.hypot(player.vel.x || 0, player.vel.z || 0) : 0;
      const targetRange = resolveMinimapTargetRange(state, {
        attention,
        expanded,
        speed,
        maxSpeed: Number(player.maxSpeed) || 180,
        gunRange: gunRangeForEntity(player),
      });
      const simS = Number.isFinite(state.simTime) ? state.simTime : 0;
      const dtS = lastRangeStepSimS != null ? simS - lastRangeStepSimS : 0;
      lastRangeStepSimS = simS;
      if (displayRange == null || reducedMotion || !(dtS > 0 && dtS < 2)) {
        displayRange = targetRange;
      } else {
        const alpha = 1 - Math.exp(-dtS * 4.5);
        displayRange += (targetRange - displayRange) * alpha;
        if (Math.abs(displayRange - targetRange) < 4) displayRange = targetRange;
      }
      range = displayRange;
      syncRangeButton();
    }
    const censusRange = showChart ? Math.round(range * 2.15) : range;
    const rangeSq = censusRange * censusRange;
    const radarScale = radius / range;

    // One stance verdict per contact per draw: the census and the glow/trail/glyph passes all ask
    // isHostileToPlayer for the same entities; a frame-scoped memo keeps stance live per frame
    // (combat lock / rep changes still repaint next draw) while paying for one evaluation each.
    const colorblindMode = (
      state.settings
      && state.settings.accessibility
      && state.settings.accessibility.colorblindMode
    ) || 'none';
    if (colorblindMode !== legendMode) refreshLegendDots(colorblindMode);
    const contacts = contactsFor(player);
    // MAPS-1 cost: in minimap mode the census only decides WHO is on the scope (the minimap reads
    // positions live from the entities), so its membership is reused for 200 ms of game time.
    const censusSimS = Number.isFinite(state.simTime) ? state.simTime : 0;
    const reuseCensus = showChart && lastChartCensusSimS != null
      && censusSimS >= lastChartCensusSimS && censusSimS - lastChartCensusSimS < 0.2
      && lastChartCensusTarget === targetId && lastChartCensusRange === Math.round(censusRange / 25);
    if (showChart && !reuseCensus) {
      lastChartCensusSimS = censusSimS;
      lastChartCensusTarget = targetId;
      lastChartCensusRange = Math.round(censusRange / 25);
    }
    chartCensusReuses += reuseCensus ? 1 : 0;
    const contactCensus = reuseCensus ? null : censusRadarContactsStillLayer({
      contacts, player, playerTeam, state, range: censusRange, rangeSq, metrics, targetId, projectScratch,
      pushHostileMark, pushInfrastructureMark, pushNeutralMark, hostileMarks, infrastructureMarks,
      neutralMarks, cache: contactsStillCache, updateTrailFn: showChart ? null : updateTrail,
      maxTrailUpdates: MAX_TRAIL_UPDATES, hostileOf, veil: nebulaVeilActive(state), ghostMarks, pushGhostMark,
    });

    if (showChart) {
      const objective = resolveRadarObjective(state, chartContactRead(state, player));
      const blind = radarBoardBlind(state, player);
      const veil = nebulaVeilActive(state);
      const isSwarm = isSwarmGlass(state);
      const sectorId = String((state.world && state.world.currentSectorId) || '');

      // Collect mines, solid arena walls/furnaces, and distant off-range hostiles using pooled scratch arrays.
      if (!reuseCensus) mineScratch.length = 0;
      if (!reuseCensus) roomWallScratch.length = 0;
      if (!reuseCensus) offRangeHostileScratch.length = 0;
      for (let i = 0; i < (reuseCensus ? 0 : contacts.length); i += 1) {
        const entity = contacts[i];
        if (!entity || !entity.pos || !entity.alive || entity === player) continue;
        if (entity.type === 'mine') {
          if (!blind) mineScratch.push(entity);
          continue;
        }
        if (entity.type === 'station' && entity.data && entity.data.roomOwner) {
          roomWallScratch.push(entity);
          continue;
        }
        if (!blind && !veil && (entity.type === 'ship' || entity.type === 'drone')) {
          const dx = entity.pos.x - playerX;
          const dz = entity.pos.z - playerZ;
          if (dx * dx + dz * dz > rangeSq && hostileOf(entity)) {
            offRangeHostileScratch.push(entity);
          }
        }
      }

      // Rocks (cover monoliths + throwable boulders) from the existing snapshot
      const asteroidFallback = asteroidsFor(player);
      const rocks = nearbyAsteroidCandidates(playerX, playerZ, censusRange, asteroidFallback.length) || asteroidFallback;
      const field = state.world && state.world.asteroidField;
      const asteroidVersion = (field && Number.isFinite(field.version) ? field.version : 0)
        ^ ((state.entityIndex && state.entityIndex.version) || 0);

      // Static sector hazards + Ceres furnace intake
      staticHazardScratch.length = 0;
      const sectorHazards = state.world && state.world.activeSector && state.world.activeSector.hazards;
      if (Array.isArray(sectorHazards)) {
        for (let i = 0; i < sectorHazards.length; i += 1) staticHazardScratch.push(sectorHazards[i]);
      }
      if (sectorId === FURNACE_INTAKE.sectorId) {
        staticHazardScratch.push({
          type: 'furnace',
          center: FURNACE_INTAKE.mouth,
          radius: FURNACE_INTAKE.mouthRadius,
        });
      }

      // Ballistic lead pip for selected target
      let leadAimPos = null;
      if (targetId != null && !blind) {
        const tgt = state.entities.get(targetId);
        if (tgt && tgt.alive && tgt.pos) {
          leadAimPos = simLeadAim(state, tgt);
        }
      }

      // Optional deterministic bench fixture hook for directional rim hit flash
      const benchHit = state.ui && state.ui.minimapBenchHit;
      if (benchHit && benchHit.fromPos) {
        const hdx = -(benchHit.fromPos.x - playerX);
        const hdz = -(benchHit.fromPos.z - playerZ);
        if (Math.hypot(hdx, hdz) > 1e-3) {
          minimap.recordHit({
            angle: Math.atan2(hdz, hdx),
            atMs: now - (Number(benchHit.ageMs) || 120),
            strength: 1,
            layer: benchHit.layer || 'hull',
          });
        }
      }

      // The chart draws as sharp as the HUD is drawn large (pure settings read; rebuilds only on a change).
      minimap.setDisplayScale(flightHudSize(state.settings, window.innerWidth, window.innerHeight,
        document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1'));
      const { namedPort, market, wreck, visibleHostiles, edgeBearing, target } = minimap.paint({
        player,
        state,
        range,
        gunRange: gunRangeForEntity(player),
        lineReach: lineReachForEntity(state, player),
        objective,
        infrastructure: infrastructureMarks,
        neutral: neutralMarks,
        hostile: hostileMarks,
        offRangeHostiles: offRangeHostileScratch,
        ghosts: ghostMarks,
        courses: blind ? [] : radarPingCourses(state),
        rocks,
        roomWalls: roomWallScratch,
        mines: mineScratch,
        activeFields: activeFieldSnapshot(state),
        staticHazards: staticHazardScratch,
        heatZone: heatZoneInCurrentSector(state),
        targetId,
        leadAimPos,
        blind,
        reducedMotion,
        reduceFlash: getFlashReduced(),
        nowMs: now,
        sectorId,
        asteroidVersion,
        isSwarm,
        expanded,
        stanceOf: (entity) => shipState(entity, playerTeam, state, hostileOf),
        colorOf: (entity) => contactColor(entity, playerTeam, colorblindMode, state, hostileOf),
        jobColors: colorblindMode === 'none',
        // The fly-to-berth autopilot (E): the minimap draws its approach lane to the station.
        berthTarget: (() => {
          const ap = state.nav && state.nav.autopilot;
          if (!ap || !ap.active || ap.targetEntityId == null || state.ui?.berthAutopilotStationId !== ap.targetEntityId) return null;
          const st = state.entities && typeof state.entities.get === 'function' ? state.entities.get(ap.targetEntityId) : null;
          return st && st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.z) ? st.pos : null;
        })(),
        castAnnounce: castAnnounce && Number.isFinite(state.simTime) && state.simTime - castAnnounce.atS < 6
          ? { jobs: castAnnounce.jobs, ageS: state.simTime - castAnnounce.atS } : null,
      });

      lastChartHostiles = visibleHostiles.length + offRangeHostileScratch.length
        + (castAnnounce && Number.isFinite(state.simTime) && state.simTime - castAnnounce.atS < 6 ? 1 : 0);
      const cue = target ? {
        resolved: true, distance: Math.hypot(target.x - playerX, target.z - playerZ),
      } : null;
      updateObjectiveKey(objective?.label, cue);
      const ariaLabel = `Flight minimap, range ${formatMinimapDistance(range)}. The cyan heading mark is your ship. ${blind ? 'Sensors blocked. ' : ''}${objective?.label ? `Objective ${objective.label}${cue ? `, ${formatMinimapDistance(cue.distance)}` : ''}. ` : ''}${namedPort ? `${namedPort}${market ? ', market' : ''}. ` : ''}${wreck ? 'Wreck nearby.' : ''}`;
      lastAriaLabel = ariaLabel;
      const announcement = {
        baseLabel: ariaLabel,
        mode: state.mode,
        simTime: state.simTime,
        courseText: radarHostileCourseText(visibleHostiles, 0, edgeBearing, visibleHostiles.length),
      };
      publishRadarHostileCourse(minimap.canvas, announcement);
      publishRadarHostileCourse(canvas, announcement);
      return;
    }

    drawHeatZone(g, heatZoneInCurrentSector(state), playerX, playerZ, radarScale, center, radius);

    const rangeRatio = rangeRingRatioForEntity(player, range);
    const weaponRingRadius = radius * rangeRatio;
    g.save();
    g.lineWidth = 1;
    // Graduated two-tone: a major dash plus a minor tick riding each gap, the instrument-grammar
    // way of making the engagement ring read as a measurement rather than a decorative circle.
    // Amber routed through the shared objective lamp so the dial carries exactly one amber.
    g.strokeStyle = `rgba(${glowRgbOf(TACTICAL_MAP_PALETTE.objective)},0.15)`;
    g.setLineDash([3, 4]);
    g.beginPath();
    g.arc(center, center, weaponRingRadius, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = `rgba(${glowRgbOf(TACTICAL_MAP_PALETTE.objective)},0.07)`;
    g.setLineDash([1, 6]);
    g.lineDashOffset = 4.5;
    g.stroke();
    g.setLineDash([]);
    g.lineDashOffset = 0;
    g.restore();

    const asteroidFallback = asteroidsFor(player);
    const asteroidSource = nearbyAsteroidCandidates(
      playerX,
      playerZ,
      range,
      asteroidFallback.length,
    ) || asteroidFallback;

    if (trailPruneCountdown-- <= 0) {
      trailPruneCountdown = TRAIL_PRUNE_INTERVAL;
      for (const id of trailMap.keys()) {
        if (!state.entities.has(id)) {
          releaseTrailHistory(trailMap.get(id));
          trailMap.delete(id);
        }
      }
    }

    const field = state.world && state.world.asteroidField;
    const fieldVersion = field && Number.isFinite(field.version) ? field.version : 0;
    const index = state.entityIndex;
    const indexVersion = entityIndexMarked(index) ? (index.version || 0) : -1;
    const asteroidCensus = censusRadarAsteroidStillLayer({
      asteroidSource,
      player,
      playerX,
      playerZ,
      range,
      rangeSq,
      radarScale,
      center,
      size,
      targetId,
      fieldVersion,
      indexVersion,
      entities: state.entities,
      fieldCellCounts,
      nearRockSlots,
      cache: asteroidStillCache,
    });
    const fieldOccupied = asteroidCensus.fieldOccupied;
    const nearRockCount = asteroidCensus.nearRockCount;
    const targetAsteroid = asteroidCensus.targetAsteroid;
    const fieldCellPx = size / ASTEROID_FIELD_CELLS;
    if (fieldOccupied) {
      g.save();
      g.beginPath();
      g.arc(center, center, radius, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = TACTICAL_MAP_PALETTE.asteroid;
      for (let key = 0; key < fieldCellCounts.length; key++) {
        const count = fieldCellCounts[key];
        if (!count) continue;
        const gx = key % ASTEROID_FIELD_CELLS;
        const gy = (key - gx) / ASTEROID_FIELD_CELLS;
        g.globalAlpha = Math.min(0.13, 0.03 + count * 0.011);
        g.beginPath();
        g.arc((gx + 0.5) * fieldCellPx, (gy + 0.5) * fieldCellPx, fieldCellPx * 0.58, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    g.save();
    g.globalAlpha = 0.55;
    g.fillStyle = TACTICAL_MAP_PALETTE.asteroid;
    // One path, one fill: identical pixels to per-blip fills (same colour, non-overlapping diamonds).
    g.beginPath();
    const rockDotCount = expanded ? nearRockCount : Math.min(5, nearRockCount);
    for (let i = 0; i < rockDotCount; i++) {
      const slot = nearRockSlots[i];
      g.moveTo(slot.x, slot.y - 1.7);
      g.lineTo(slot.x + 1.7, slot.y);
      g.lineTo(slot.x, slot.y + 1.7);
      g.lineTo(slot.x - 1.7, slot.y);
      g.closePath();
    }
    if (rockDotCount) g.fill();
    g.restore();
    if (targetAsteroid) drawTargetRing(g, targetAsteroid.x, targetAsteroid.y, center);

    // Contact still-layer census: when quantized player + contact-pose signature hold,
    // reuse retained marks (skip projection/hostility). Glyph paint always runs so pickup
    // pulses and threat rings keep live `now` (picture contract).
    const boardBlind = radarBoardBlind(state, player);
    // Nebula ghosts: an unknown, colourless smudge. Static (no flicker), so reduced motion needs
    // no separate path.
    if (ghostMarks.length) {
      g.save();
      g.globalAlpha = 0.32;
      g.fillStyle = '#9aa7b8';
      g.beginPath();
      for (let i = 0; i < ghostMarks.length; i += 1) {
        const ghost = ghostMarks[i];
        g.moveTo(ghost.x + 2.6, ghost.y);
        g.arc(ghost.x, ghost.y, 2.6, 0, Math.PI * 2);
      }
      g.fill();
      g.restore();
    }
    const hostileCount = contactCensus.hostileCount;
    const salientContactCount = contactCensus.salients;
    const nearestOffRangeHostile = contactCensus.nearestOffRangeHostile;
    occupiedCells.clear();

    // Self is the bracketed filled hull at the centre — painted BEFORE the contact passes, so a
    // contact sitting on top of you (a hostile at 100 WU reads as zero separation on the dial)
    // bleeds over the hull instead of vanishing under it. A YOU caption under it collided with
    // the nearest contacts at every radar size, so the scope draws none.
    drawPlayerHull(g, center, center, player.rot, { label: false });

    // Paint trails + neutral glyphs from retained marks (live colour / pulse).
    for (let i = 0; i < hostileMarks.length; i += 1) {
      const mark = hostileMarks[i];
      const entity = mark.entity;
      if (!entity) continue;
      const type = entity.type;
      if ((entity.id === targetId || (expanded && hostileCount < SWARM_DENSITY_THRESHOLD))
        && (type === 'ship' || type === 'drone') && trailMap.has(entity.id)) {
        const colour = contactColor(entity, playerTeam, colorblindMode, state, hostileOf);
        drawTrail(g, entity, playerX, playerZ, radarScale, center, colour);
      }
    }
    if (!expanded) neutralMarks.sort((a, b) => Number(b.selected) - Number(a.selected) || a.distanceSq - b.distanceSq);
    let salvageMarks = 0;
    for (let i = 0; i < neutralMarks.length; i += 1) {
      const mark = neutralMarks[i];
      const entity = mark.entity;
      if (!entity) continue;
      const x = mark.x;
      const y = mark.y;
      const type = mark.type;
      const ship = type === 'ship' || type === 'drone';
      const important = mark.selected || mark.named || mark.poiKind || (ship && isSalientShip(entity, targetId));
      const salvage = type === 'pickup' || type === 'wreck';
      if (!expanded && !important && (!salvage || salvageMarks >= 3)) continue;
      if (!expanded || (ship && !important)) {
        const cell = Math.floor(x / 15) + 32 * Math.floor(y / 15);
        if (!mark.selected && occupiedCells.has(cell)) continue;
        occupiedCells.add(cell);
      }
      if (salvage && !important) salvageMarks += 1;
      const colour = contactColor(entity, playerTeam, colorblindMode, state, hostileOf);
      if ((mark.selected || expanded) && (mark.wantsTrail || trailMap.has(entity.id))) {
        drawTrail(g, entity, playerX, playerZ, radarScale, center, colour);
      }
      if (type === 'pickup') {
        const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.005);
        const beaconPath = glyphPathFor('beacon');
        g.save();
        g.globalAlpha = 0.7 + 0.3 * pulse;
        g.fillStyle = TACTICAL_MAP_PALETTE.objective;
        g.translate(x, y);
        if (!reducedMotion) g.rotate((now * 0.0008) % (Math.PI * 2));
        if (beaconPath) {
          g.scale(GLYPH_SCALE_NEUTRAL, GLYPH_SCALE_NEUTRAL);
          g.translate(-12, -12);
          g.fill(beaconPath);
        } else {
          g.beginPath();
          g.moveTo(0, -4.5);
          g.lineTo(4, 0);
          g.lineTo(0, 4.5);
          g.lineTo(-4, 0);
          g.closePath();
          g.fill();
        }
        g.restore();
      } else if (type === 'wreck') {
        const wreckPath = glyphPathFor('wreck');
        g.save();
        g.strokeStyle = TACTICAL_MAP_PALETTE.wreck;
        g.lineWidth = 1.5;
        if (wreckPath) {
          g.translate(x, y);
          g.scale(GLYPH_SCALE_NEUTRAL, GLYPH_SCALE_NEUTRAL);
          g.translate(-12, -12);
          g.lineWidth = 1.5 / GLYPH_SCALE_NEUTRAL;
          g.stroke(wreckPath);
        } else {
          g.beginPath();
          g.moveTo(x - 3, y - 3);
          g.lineTo(x + 3, y + 3);
          g.moveTo(x - 3, y + 3);
          g.lineTo(x + 3, y - 3);
          g.stroke();
        }
        g.restore();
      } else {
        neutralOpts.selected = mark.selected;
        neutralOpts.named = mark.named;
        neutralOpts.playerTeam = playerTeam;
        neutralOpts.state = state;
        neutralOpts.hostileOf = hostileOf;
        drawNeutralContact(g, entity, x, y, mark.heading, colour, neutralOpts);
      }
      if (mark.poiKind) drawPoiClassMark(g, x, y, mark.poiProgress);
      if (mark.selected) drawTargetRing(g, x, y, center);
    }

    hostileMarks.sort((a, b) => (
      a.entity.id === targetId ? -1
        : b.entity.id === targetId ? 1
          : a.distanceSq - b.distanceSq
    ));
    infrastructureMarks.sort((a, b) => a.distanceSq - b.distanceSq);

    occupiedCells.clear();
    renderedHostiles.length = 0;
    const hostileMarkLimit = expanded ? MAX_SEMANTIC_HOSTILES : metrics === MOBILE_RADAR_METRICS ? 7 : 14;
    for (let i = 0; i < hostileMarks.length && renderedHostiles.length < hostileMarkLimit; i += 1) {
      const mark = hostileMarks[i];
      const selected = mark.entity.id === targetId;
      const cell = Math.floor(mark.x / 12) + 32 * Math.floor(mark.y / 12);
      if (!selected && occupiedCells.has(cell)) continue;
      occupiedCells.add(cell);
      renderedHostiles.push(mark);
      hostileOpts.selected = selected;
      hostileOpts.capital = isCapitalContact(mark.entity);
      const hostileGlyphKey = contactGlyphKey(mark.entity);
      if (!(hostileGlyphKey
        && drawHostileSilhouette(g, hostileGlyphKey, mark.x, mark.y, entityHeading(mark.entity), hostileOpts)
      )) {
        // Unmapped class keeps the semantic hostile chevron.
        drawHostileGlyph(g, mark.x, mark.y, entityHeading(mark.entity), hostileOpts);
      }
      if (selected) drawTargetRing(g, mark.x, mark.y, center);
    }

    let offRangeHostileMarker = null;
    if (nearestOffRangeHostile) {
      const projected = projectRadarPoint(player.pos, nearestOffRangeHostile.pos, range, metrics, projectScratch);
      if (projected) {
        drawHostileEdgeMarker(g, projected.x, projected.y, projected.angle, nearestOffRangeHostile.id === targetId);
        offRangeHostileMarker = { x: projected.x, y: projected.y };
      }
    }

    const infrastructureLimit = expanded ? MAX_SEMANTIC_INFRASTRUCTURE : 6;
    let infrastructureCount = 0;
    let offRangeGates = 0;
    occupiedCells.clear();
    for (let i = 0; i < infrastructureMarks.length; i += 1) {
      const mark = infrastructureMarks[i];
      const selected = mark.entity.id === targetId;
      const rimGate = mark.offRange && mark.gate;
      const cell = Math.floor(mark.x / 16) + 32 * Math.floor(mark.y / 16);
      if (!selected && (infrastructureCount >= infrastructureLimit || occupiedCells.has(cell)
        || (!expanded && rimGate && offRangeGates >= 3))) continue;
      occupiedCells.add(cell);
      if (!selected) infrastructureCount += 1;
      if (rimGate && !selected) offRangeGates += 1;
      glyphOpts.offRange = mark.offRange;
      glyphOpts.angle = mark.angle;
      if (mark.gate) {
        drawGateGlyph(g, mark.x, mark.y, glyphOpts);
      } else {
        drawStationGlyph(g, mark.x, mark.y, glyphOpts);
      }
      if (mark.poiKind) drawPoiClassMark(g, mark.x, mark.y, mark.poiProgress);
      if (selected && !mark.offRange) {
        drawTargetRing(g, mark.x, mark.y, center);
      }
    }

    const sectorId = state.world && state.world.currentSectorId;
    const pings = sectorId && state.world.scanPings && state.world.scanPings[sectorId];
    if (!boardBlind && !(state.run?.kind === 'survival' && state.run.phase !== 'inactive')
      && (Array.isArray(pings) || contactsHaveLivePing(contacts, state.simTime))) {
      g.save();
      g.font = dialFont();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeStyle = TACTICAL_MAP_PALETTE.objective;
      g.lineWidth = 1;
      const pulse = reducedMotion ? 0.7 : 0.5 + 0.5 * Math.sin(now * 0.015);
      g.globalAlpha = 0.5 + 0.5 * pulse;

      if (Array.isArray(pings) || radarPingCourses(state).length) {
        for (const course of radarPingCourses(state)) {
          const projected = projectRadarPoint(player.pos, course.pos, range, metrics, projectScratch);
          if (!projected || projected.offRange) continue;
          g.strokeText('?', projected.x, projected.y);
        }
      }
      for (const entity of contacts) {
        if (!entity || !entity.pos || !entity.alive || entity === player) continue;
        if (!(entity.data && entity.data.pingedUntil > (state.simTime || 0))) continue;
        const projected = projectRadarPoint(player.pos, entity.pos, range, metrics, projectScratch);
        if (!projected || projected.offRange) continue;
        g.strokeText('?', projected.x, projected.y);
      }
      g.restore();
    }

    if (targetId && !boardBlind) {
      const target = state.entities.get(targetId);
      if (target && target.alive && target.pos) {
        const leadAim = simLeadAim(state, target);
        if (leadAim) {
          const leadPoint = projectRadarPoint(player.pos, leadAim, range, metrics, projectScratch);
          if (leadPoint) {
            g.save();
            g.strokeStyle = TACTICAL_MAP_PALETTE.objective;
            g.globalAlpha = 0.92;
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(leadPoint.x - 3.5, leadPoint.y);
            g.lineTo(leadPoint.x + 3.5, leadPoint.y);
            g.moveTo(leadPoint.x, leadPoint.y - 3.5);
            g.lineTo(leadPoint.x, leadPoint.y + 3.5);
            g.stroke();
            if (!leadPoint.offRange) {
              const targetPoint = projectRadarPoint(player.pos, target.pos, range, metrics, projectScratchB);
              if (targetPoint) {
                g.setLineDash([2, 2]);
                g.beginPath();
                g.moveTo(targetPoint.x, targetPoint.y);
                g.lineTo(leadPoint.x, leadPoint.y);
                g.stroke();
                g.setLineDash([]);
              }
            }
            g.restore();
          }
        }
      }
    }

    const objective = resolveRadarObjective(state);
    const waypointPos = objective && objective.waypointPos;
    const cueOwner = objective && objective.cueOwner;
    const label = objective && objective.label;
    const cue = cueOwner
      ? (
        waypointPos
          ? planObjectiveCue({
            playerPos: player.pos,
            waypointPos,
            range,
            hostileCount,
            contactCount: salientContactCount,
            expanded,
            label,
          })
          : planUnresolvedObjectiveCue({ expanded, label })
      )
      : null;

    drawObjectiveCorridor(g, cue);
    if (cue) {
      // The self mark owns the centre: its hull plus non-rotating brackets reach 22 px, and the
      // objective bracket's own corners + backing plate reach 12 px around its point. Inside
      // 34 px the two marks fuse into one unreadable knot (and the plate disc bites the hull),
      // so the dial hands the job to the amber Hand on the rim and the objective key plate —
      // both of which already name the bearing and the distance. Off-range cues pin to the rim
      // and always draw.
      const bracketClear = cue.offRange || cue.markerDistancePx >= OBJECTIVE_SELF_CLEARANCE_PX;
      if (bracketClear) {
        drawGlow(g, cue.x, cue.y, cue.offRange ? 13 : 18, GLOW_RGB.objective, 0.22);
        if (cue.offRange) drawWaypointEdgeArrow(g, cue, now, reducedMotion);
        else drawWaypointDiamond(g, cue, now, reducedMotion);
      }
      // The old expanded-dial objective label was a canvas chip (fill + amber stroke box) — a
      // bordered rectangle, which the instrument law bans. The rim Hand plus the key plate
      // ("◆ BEACON · 457 WU") carry the name and distance in every mode now.
    }
    updateObjectiveKey(label, cue);
    if (frame) {
      // same frame as projectRadarPoint: screen = centre - (dx, dz) * scale, so 0 deg (up) is +z
      frame.setObjective(waypointPos
        ? Math.round(Math.atan2(-(waypointPos.x - player.pos.x), waypointPos.z - player.pos.z) * 180 / Math.PI)
        : null);
    }

    const beacons = state.beacons;
    if (Array.isArray(beacons) && beacons.length) {
      const beaconPulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.006);
      const beaconGlyph = glyphPathFor('beacon');
      g.save();
      g.strokeStyle = TACTICAL_MAP_PALETTE.objective;
      g.fillStyle = TACTICAL_MAP_PALETTE.objective;
      g.lineWidth = 1.2;
      for (const beacon of beacons) {
        if (!beacon || beacon.alive === false) continue;
        const projected = projectRadarPoint(
          player.pos,
          { x: beacon.x, z: beacon.z },
          range,
          metrics,
          projectScratch,
        );
        if (!projected || projected.offRange) continue;
        g.globalAlpha = 0.5 + beaconPulse * 0.4;
        g.beginPath();
        g.arc(projected.x, projected.y, 5.5 + beaconPulse * 2, 0, Math.PI * 2);
        g.stroke();
        if (beaconGlyph) {
          g.save();
          g.translate(projected.x, projected.y);
          g.scale(GLYPH_SCALE_NEUTRAL, GLYPH_SCALE_NEUTRAL);
          g.translate(-12, -12);
          g.fill(beaconGlyph);
          g.restore();
        } else {
          g.beginPath();
          g.moveTo(projected.x, projected.y - 2.5);
          g.lineTo(projected.x + 2.5, projected.y);
          g.lineTo(projected.x, projected.y + 2.5);
          g.lineTo(projected.x - 2.5, projected.y);
          g.closePath();
          g.fill();
        }
      }
      g.restore();
    }

    drawThreatRing(g, metrics, hostileCount, now, reducedMotion);
    if (frame) frame.setRange(dialDistance(range));
    else drawRangePlate(g, metrics, range, expanded);

    const ariaLabel = cueOwner
      ? `Local tactical radar. You are the lit centre hull. Objective ${label}, ${dialDistance(cue && cue.distance)}.`
      : 'Local tactical radar. You are the lit centre hull. Hostiles are red class silhouettes, stations are cyan berth hexagons, gates are violet double rings, allied ships are green, and nearby traffic is blue-grey. Distant small traffic stays off the dial.';
    lastAriaLabel = ariaLabel;
    publishRadarHostileCourse(canvas, { baseLabel: ariaLabel, mode: state.mode, simTime: state.simTime,
      courseText: radarHostileCourseText(renderedHostiles, center, offRangeHostileMarker, renderedHostiles.length) });
  }

  function clearHostileCourse() {
    publishRadarHostileCourse(canvas, { baseLabel: lastAriaLabel || 'Local tactical radar.', mode: 'menu' });
    if (minimap) publishRadarHostileCourse(minimap.canvas, { baseLabel: 'Local chart.', mode: 'menu' });
  }

  function invalidate() {
    clearHostileCourse();
    markContactsDirty();
    asteroidStillCache.armed = false;
    asteroidStillCache.rescanDraws = 0;
  }

  function destroy() {
    clearHostileCourse();
    dial.removeEventListener('click', onDialClick);
    dial.removeEventListener('keydown', onDialKeydown);
    dial.removeEventListener('mouseenter', onDialEnter);
    dial.removeEventListener('mouseleave', onDialLeave);
    dial.removeEventListener('focus', onDialFocus);
    dial.removeEventListener('blur', onDialBlur);
    for (const unsubscribe of unsubscribers.splice(0)) {
      try { unsubscribe(); } catch (_) {}
    }
    try { parityTeardown(); } catch (_) {}
    if (frame) { frame.dispose(); frame = null; }
    minimap?.dispose();
    clearAllTrails();
  }

  return { el: wrap, draw, invalidate, destroy, setOrreryFrame };
}



const STYLE_ID = 'sf-map-parity-bridge-style';
const rootStates = new WeakMap();
let observer = null;
let observerDocument = null;
let registrations = 0;

const GLYPH_SVG = Object.freeze({
  player: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12 12 5 4 8.4 7.5 12 4 15.6 12 19Z"/><path class="ink" d="m21 12-5-2v4Z"/></svg>',
  objective: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="open" d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/><path d="m12 7 5 5-5 5-5-5Z"/></svg>',
  hostile: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 15l1 2 4-3 2 4 2-4 4 3 1-2Z"/></svg>',
  station: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="open" cx="12" cy="12" r="7"/><circle class="open" cx="12" cy="12" r="2.8"/><path class="open" d="M1 10h4m-4 4h4m14-4h4m-4 4h4"/></svg>',
  gate: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="open" d="M9 4C4 6 4 18 9 20m6-16c5 2 5 14 0 16M10 12h4"/></svg>',
});

export function mapParityLegendModel() {
  return MAP_LEGEND_ORDER.map((kind) => Object.freeze({
    ...symbolDescriptor(kind),
    svg: GLYPH_SVG[kind],
  }));
}

/** Resolve a chart objective in one pass while retaining the legacy fallback priority. */
export function resolveMapObjectiveTarget(targets) {
  let missionObjective = null;
  let genericObjective = null;
  for (const target of targets) {
    if (!target) continue;
    if (target.id === 'active-waypoint') return target;
    if (!missionObjective && target.markerKind === 'mission-objective') {
      missionObjective = target;
    }
    if (!genericObjective && target.objective === true) genericObjective = target;
  }
  return missionObjective || genericObjective;
}

/** The key's two groups: the five flight identities, then the chart-only marks. */
export function mapKeyGroups() {
  return Object.freeze([
    Object.freeze({ id: 'flight', items: mapParityLegendModel() }),
    Object.freeze({
      id: 'chart',
      items: CHART_KEY_MARKS.map((mark) => Object.freeze({
        id: mark.id, label: mark.label, meaning: mark.meaning, colour: mark.colour, svg: mark.svg,
      })),
    }),
  ]);
}

function liveStateFor(root) {
  const state = rootStates.get(root);
  if (!state) return null;
  if (!state.key || !state.key.isConnected || !state.overlay || !state.overlay.isConnected) {
    state.dispose();
    rootStates.delete(root);
    return null;
  }
  return state;
}

export function enhanceMapParityRoot(root) {
  if (!root || typeof document === 'undefined') return false;
  if (liveStateFor(root)) return true;

  const inspector = root.querySelector && (
    root.querySelector('.gm-right-inspector')
    || root.querySelector('.gm-left-rail')
  );
  const viewport = root.querySelector && root.querySelector('.gm-viewport');
  const canvas = root.querySelector && root.querySelector('.gm-viewport canvas, canvas');
  if (!inspector || !viewport || !canvas) return false;

  const key = root.querySelector('[data-map-parity-key="v2"]') || createLegendKey(document);
  if (!key.isConnected) inspector.appendChild(key);

  const overlay = createObjectiveOverlay(document);
  viewport.appendChild(overlay);

  const state = createRootState(root, key, overlay, viewport, canvas);
  rootStates.set(root, state);
  state.startIfVisible();

  const existingLabel = canvas.getAttribute('aria-label');
  const parityLabel = 'The symbol key identifies your ship, objectives, hostile ships, stations, and jump gates.';
  if (!existingLabel || !existingLabel.includes(parityLabel)) {
    canvas.setAttribute(
      'aria-label',
      existingLabel ? `${existingLabel} ${parityLabel}` : `Navigation chart. ${parityLabel}`,
    );
  }
  root.dataset.semanticMapGrammar = 'v2';
  return true;
}

function createLegendKey(documentRef) {
  const section = documentRef.createElement('section');
  section.className = 'gm-parity-key';
  section.dataset.mapParityKey = 'v2';
  section.setAttribute('aria-label', 'Map symbols');
  const groups = mapKeyGroups();
  section.innerHTML = [
    '<div class="gm-parity-key__title">MAP SYMBOLS</div>',
    ...groups.map((group) => `
      <div class="gm-parity-key__group" data-key-group="${group.id}">
        <div class="gm-parity-key__grid">
          ${group.items.map((item) => (
            `<span class="gm-parity-key__item" data-kind="${item.id}" style="--gm-key:${item.colour}" tabindex="0">`
              + `<span class="gm-parity-key__glyph">${item.svg}</span>`
              + `<span class="gm-parity-key__label">${item.label}</span>`
              + '</span>'
          )).join('')}
        </div>
      </div>`).join(''),
    '<div class="gm-parity-key__detail" role="status"></div>',
    '<div class="gm-parity-key__note">Hover a symbol for its meaning.</div>',
  ].join('');
  // Hover/focus a row -> its meaning speaks in the detail line (plain words, not shape talk).
  const meaningById = new Map();
  for (const group of groups) for (const item of group.items) meaningById.set(item.id, item.meaning || '');
  const detail = section.querySelector('.gm-parity-key__detail');
  const show = (ev) => {
    const item = ev.target && ev.target.closest && ev.target.closest('.gm-parity-key__item');
    if (!item || !detail) return;
    const meaning = meaningById.get(item.dataset.kind) || '';
    if (detail.textContent !== meaning) detail.textContent = meaning;
  };
  section.addEventListener('mouseover', show);
  section.addEventListener('focusin', show);
  section.addEventListener('click', show);
  return section;
}

function createObjectiveOverlay(documentRef) {
  const svg = documentRef.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('gm-parity-overlay');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = `
    <g class="gm-parity-overlay__objective" visibility="hidden">
      <path d="M-13-6V-13H-6 M6-13H13V-6 M13 6V13H6 M-6 13H-13V6"></path>
    </g>`;
  return svg;
}

function createRootState(root, key, overlay, viewport, canvas) {
  const screen = root.closest && root.closest('.screen');
  const visibilityOwner = screen || root;
  const objective = overlay.querySelector('.gm-parity-overlay__objective');
  let frame = 0;
  let disposed = false;
  let screenModule = null;
  let modulePending = false;
  let viewBox = '';

  const isVisible = () => {
    if (!root.isConnected || !overlay.isConnected) return false;
    if (visibilityOwner.hidden || visibilityOwner.inert) return false;
    if (visibilityOwner.getAttribute && visibilityOwner.getAttribute('aria-hidden') === 'true') return false;
    return !(visibilityOwner.style && visibilityOwner.style.display === 'none');
  };

  const ensureModule = () => {
    if (screenModule || modulePending) return;
    modulePending = true;
    import('./galaxyMap.js')
      .then((mod) => { screenModule = mod && mod.galaxyMapScreen; })
      .catch(() => { screenModule = null; })
      .finally(() => { modulePending = false; });
  };

  const hideObjective = () => {
    if (objective) objective.setAttribute('visibility', 'hidden');
  };

  const draw = () => {
    frame = 0;
    if (disposed || !isVisible()) {
      hideObjective();
      return;
    }

    ensureModule();
    const width = Math.max(1, Number(canvas.clientWidth) || Number(viewport.clientWidth) || 1);
    const height = Math.max(1, Number(canvas.clientHeight) || Number(viewport.clientHeight) || 1);
    const nextViewBox = `0 0 ${width} ${height}`;
    if (nextViewBox !== viewBox) {
      overlay.setAttribute('viewBox', nextViewBox);
      viewBox = nextViewBox;
    }

    const targets = screenModule && Array.isArray(screenModule._clickTargets)
      ? screenModule._clickTargets
      : [];
    // `active-waypoint` is canonical; the resolver retains legacy fallback priority in one scan.
    const active = resolveMapObjectiveTarget(targets);
    const x = active && Number(active.sx);
    const y = active && Number(active.sy);
    const onCanvas = Number.isFinite(x) && Number.isFinite(y)
      && x >= 0 && x <= width && y >= 0 && y <= height;
    if (objective && onCanvas) {
      objective.setAttribute('transform', `translate(${x} ${y})`);
      objective.setAttribute('visibility', 'visible');
    } else {
      // Off-canvas destinations already own the chart's edge-tick affordance. Do not draw a second
      // clipped bracket at an invented coordinate.
      hideObjective();
    }
    frame = requestUiFrame(draw);
  };

  const startIfVisible = () => {
    if (disposed || frame || !isVisible()) return;
    frame = requestUiFrame(draw);
  };

  const stop = () => {
    if (frame) cancelUiFrame(frame);
    frame = 0;
    hideObjective();
  };

  const visibilityObserver = typeof MutationObserver === 'undefined'
    ? null
    : new MutationObserver(() => {
      if (isVisible()) startIfVisible();
      else stop();
    });
  if (visibilityObserver) {
    visibilityObserver.observe(visibilityOwner, {
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'inert', 'aria-hidden'],
    });
  }

  return {
    key,
    overlay,
    startIfVisible,
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      if (visibilityObserver) visibilityObserver.disconnect();
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    },
  };
}

function enhanceCurrentRoot(documentRef) {
  const root = documentRef && documentRef.getElementById
    ? documentRef.getElementById('sf-galaxymap')
    : null;
  return enhanceMapParityRoot(root);
}

export function installMapParityBridge() {
  if (typeof document === 'undefined') return () => {};
  const documentRef = document;
  registrations += 1;
  injectStyle(documentRef);
  enhanceCurrentRoot(documentRef);

  if (
    typeof MutationObserver !== 'undefined'
    && (!observer || observerDocument !== documentRef)
  ) {
    if (observer) observer.disconnect();
    observerDocument = documentRef;
    observer = new MutationObserver((records) => {
      // The map root is only re-enhanced when a mutation could have added it or changed its
      // internals — unrelated HUD childList churn must not run a document lookup per batch.
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (record.type !== 'childList') continue;
        const target = record.target;
        if (target && target.nodeType === 1 && target.closest
          && target.closest('#sf-galaxymap')) {
          enhanceCurrentRoot(documentRef);
          return;
        }
        const added = record.addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          if (node.id === 'sf-galaxymap'
            || (node.querySelector && node.querySelector('#sf-galaxymap'))) {
            enhanceCurrentRoot(documentRef);
            return;
          }
        }
      }
    });
    observer.observe(documentRef.body || documentRef.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    registrations = Math.max(0, registrations - 1);
    if (registrations === 0 && observer) {
      observer.disconnect();
      observer = null;
      observerDocument = null;
    }
  };
}

function injectStyle(documentRef) {
  if (documentRef.getElementById(STYLE_ID)) return;
  const style = documentRef.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#sf-galaxymap .gm-parity-key {
  flex:0 0 auto;
  width:100%;
  box-sizing:border-box;
  margin-top:auto;
  padding:10px 0 0;
  background:linear-gradient(180deg, rgb(0 0 0 / .55) 0 1px, rgb(255 236 204 / .06) 1px 2px) left top / 100% 2px no-repeat;
  color:var(--dp-ink-dim,#b7b4a6);
  font-family:var(--dp-face-read,"Instrument Sans",system-ui,sans-serif);
}
#sf-galaxymap .gm-parity-key__title {
  margin-bottom:8px;
  color:var(--dp-ink-mute,#96948e);
  font-family:var(--dp-face-etch,"Archivo",system-ui,sans-serif);
  font-variation-settings:"wght" 720, "wdth" 74;
  font-size:12px;
  letter-spacing:.14em;
  text-transform:uppercase;
}
#sf-galaxymap .gm-parity-key__group + .gm-parity-key__group { margin-top:8px; }
#sf-galaxymap .gm-parity-key__grid {
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:8px 10px;
}
#sf-galaxymap .gm-parity-key__item { cursor:default; }
#sf-galaxymap .gm-parity-key__item:focus-visible { outline:1px solid rgb(255 236 204 / .5); outline-offset:2px; }
#sf-galaxymap .gm-parity-key__detail {
  min-height:16px;
  margin-top:8px;
  color:var(--dp-ink,#e8e2d4);
  font-size:12px;
  line-height:1.35;
}
#sf-galaxymap .gm-parity-key__note {
  margin-top:4px;
  color:var(--dp-ink-mute,#96948e);
  font-size:12px;
  line-height:1.3;
}
#sf-galaxymap .gm-parity-key__item {
  display:flex;
  align-items:center;
  min-width:0;
  gap:7px;
  font-size:12px;
  line-height:1.25;
  letter-spacing:.035em;
  white-space:nowrap;
}
#sf-galaxymap .gm-parity-key__label {
  min-width:0;
  overflow:hidden;
  text-overflow:ellipsis;
}
#sf-galaxymap .gm-parity-key__glyph {
  width:20px;
  height:20px;
  flex:0 0 20px;
}
#sf-galaxymap .gm-parity-key__glyph svg {
  width:100%;
  height:100%;
  overflow:visible;
}
#sf-galaxymap .gm-parity-key__glyph path,
#sf-galaxymap .gm-parity-key__glyph circle,
#sf-galaxymap .gm-parity-key__glyph rect {
  fill:currentColor;
  stroke:currentColor;
  stroke-width:1.7;
  stroke-linejoin:round;
}
#sf-galaxymap .gm-parity-key__glyph .open { fill:none; }
/* The glyph's cut-outs are the chart's ground, as the scope draws them. */
#sf-galaxymap .gm-parity-key__glyph .ink { fill:#0b0d10; stroke:none; }
#sf-galaxymap .gm-parity-key__glyph { color:var(--gm-key, currentColor); }
#sf-galaxymap .gm-parity-key__item[data-kind="hostile"] .gm-parity-key__glyph { color:#da735e; }
#sf-galaxymap .gm-parity-key__item[data-kind="station"] .gm-parity-key__glyph { color:#b9d9cc; }
#sf-galaxymap .gm-parity-key__item[data-kind="gate"] .gm-parity-key__glyph { color:#bcb7d9; }
#sf-galaxymap .gm-parity-key__label { color:var(--dp-ink,#e8e2d4); }
#sf-galaxymap .gm-viewport { position:relative; }
#sf-galaxymap .gm-parity-overlay {
  position:absolute;
  inset:0;
  z-index:4;
  width:100%;
  height:100%;
  overflow:hidden;
  pointer-events:none;
}
#sf-galaxymap .gm-parity-overlay__objective {
  fill:none;
  stroke:#f2b950;
  stroke-width:2;
  stroke-linecap:square;
  stroke-linejoin:miter;
  vector-effect:non-scaling-stroke;
}
#sf-galaxymap[data-layout="narrow"] .gm-parity-key {
  margin-top:0;
  padding-top:8px;
}
#sf-galaxymap[data-layout="narrow"] .gm-parity-key__title { margin-bottom:6px; }
#sf-galaxymap[data-layout="narrow"] .gm-parity-key__grid { gap:6px 12px; }
`;
  documentRef.head.appendChild(style);
}
