import { hash32 } from '../core/rng.js';
import { WRECK_BOUND_SET_PIECE_OBJECTIVES } from '../data/missionsData.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { SECTORS } from '../data/sectors.js';
import { uniqueWreckById } from '../data/uniqueWrecks.js';

/** How close to a place a pulse has to be fired, on top of the place's own size. */
const READ_RANGE_WU = 400;
const FAR_FROM_DESK_WU = 2500;
const APART_WU = 500;

/** A survey job that no other system already aims at one body. */
export function ownsSurveySites(offer) {
  const p = offer?.params;
  return offer?.type === 'recon_scan' && !!p && !p.mercyIncidentId && !p.wreckCourtCaseId
    && !WRECK_BOUND_SET_PIECE_OBJECTIVES.has(p.setPieceObjective)
    && !p.landmarkProbe && !p.poiSignalFollowup && !p.originSurveySample;
}

/**
 * The real places a survey job reads, chosen once when it is accepted and kept on the job, so a
 * save holds them and a map edit cannot move a job under way. Positions are galactic-global.
 */
export function surveySitesFor(seed, offer) {
  const sector = SECTORS.find((row) => row.id === offer.destSectorId);
  if (!sector || !ownsSurveySites(offer)) return null;
  const reads = Math.max(1, offer.params.scanTargets || 1);
  const own = jobSite(offer);
  const picked = own ? [own] : offer.params.surveyFields ? fieldSites(sector, reads)
    : namedSites(sector, offer, reads, seed);
  if (!picked.length) return null;
  const sites = picked.map(({ name, pos, size = 0 }) => ({
    name, pos: sectorLocalToGlobalForSector(pos, sector.id), range: READ_RANGE_WU + size, reads: 1, read: 0,
  }));
  // Fewer places than readings: the last place is read again for the rest.
  sites[sites.length - 1].reads += Math.max(0, reads - sites.length);
  return sites;
}

/** Jobs already about one place: an ecology site, or a wreck known only by its bearing. */
function jobSite(offer) {
  if (offer.source === 'ecology' && offer.params.wreckPos) {
    const poi = SECTORS.find((row) => row.id === offer.destSectorId)
      ?.pois?.find((row) => row.id === offer.params.ecologyPoiId);
    return { name: poi?.name || offer.title, pos: offer.params.wreckPos };
  }
  const wreck = offer.source === 'uniqueWreck' ? uniqueWreckById(offer.wreckId) : null;
  return wreck?.sectorId === offer.destSectorId
    ? { name: `${wreck.name} bearing`, pos: wreck.placement.anchorLocal } : null;
}

function namedSites(sector, offer, count, seed) {
  const desk = sector.stations?.find((row) => row.id === offer.destStationId)
    || sector.stations?.find((row) => row.id === offer.stationId) || sector.stations?.[0];
  const start = desk?.pos || { x: 0, z: 0 };
  const authored = offer.params.surveyPoiIds;
  const pool = (sector.pois || []).filter((poi) => poi.pos && poi.landmarkGlb && (authored ? authored.includes(poi.id) : isPublicPlace(poi)))
    .map((poi) => ({ name: poi.name, pos: poi.pos, size: poi.placeTargetRadius,
      last: gap(poi.pos, start) > FAR_FROM_DESK_WU ? 1 : 0,
      draw: hash32(seed, offer.id, poi.id) >>> 0 }))
    .sort((a, b) => a.last - b.last || a.draw - b.draw);
  const chosen = [];
  for (const apart of [APART_WU, 0]) {
    for (const row of pool) {
      if (chosen.length < count && !chosen.includes(row)
        && chosen.every((other) => gap(other.pos, row.pos) >= apart)) chosen.push(row);
    }
  }
  // Fly them as a round trip from the desk, nearest next.
  const route = [];
  for (let from = start; chosen.length; from = route[route.length - 1].pos) {
    chosen.sort((a, b) => gap(a.pos, from) - gap(b.pos, from));
    route.push(chosen.shift());
  }
  return route;
}

/** A place anyone can see on arrival: not hidden, gated, a boss's, or another system's body. */
function isPublicPlace(poi) {
  return !poi.hidden && !poi.runtimeOwner && !poi.requiresActiveScan && !poi.gatedBy
    && !poi.unlockAfterBossId && !poi.triangulation && !poi.defeatNews && !poi.recoveryEncounter;
}

/** Spread the readings over the sector's own rock and gas fields. */
function fieldSites(sector, count) {
  const fields = sector.fields || [];
  return Array.from({ length: fields.length ? count : 0 }, (_, i) => {
    const field = fields[i % fields.length];
    const inField = Math.ceil((count - i % fields.length) / fields.length);
    const angle = Math.floor(i / fields.length) / inField * Math.PI * 2;
    const out = inField > 1 ? field.clusterRadius * 0.6 : 0;
    return { name: `${field.type === 'ast_gas_cloud' ? 'Gas pocket' : 'Rock field'} ${i + 1}`,
      pos: { x: field.center.x + Math.cos(angle) * out, z: field.center.z + Math.sin(angle) * out } };
  });
}

function gap(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function nextSurveySite(m) {
  return m?.params?.surveySites?.find((site) => site.read < site.reads) || null;
}

/** The one wreck a set-piece survey is about. Only a scan of that hull finishes the job. */
function surveyWreck(m) {
  return WRECK_BOUND_SET_PIECE_OBJECTIVES.has(m?.params?.setPieceObjective)
    ? uniqueWreckById(m.params.wreckId || m.wreckId || m.cause?.wreckId) : null;
}

/** The survey's next target in a few words, for the tracker. */
export function surveyTracker(m) {
  const site = nextSurveySite(m), wreck = surveyWreck(m);
  if (wreck) return `Scan ${wreck.name}`;
  return site ? `Scan ${site.name} · ${m.objectiveProgress || 0}/${m.objectiveTarget || 1}` : null;
}

/** What the player does next, or null for a survey that owns no place. */
export function surveySiteObjective(m) {
  const site = nextSurveySite(m), wreck = surveyWreck(m);
  if (wreck) return `Find ${wreck.name} near its bearing and scan it`;
  if (!site) return null;
  const total = m.objectiveTarget || 1;
  const count = total > 1 ? ` (${Math.min(total, (m.objectiveProgress || 0) + 1)} of ${total})` : '';
  return `Scan ${site.name} from within ${site.range} m${count}`;
}

/** One pulse reads the nearest unread site in range. Returns the job's new total of readings. */
export function readSurveySite(state, m) {
  const sites = m.params?.surveySites;
  if (!sites) return Math.min(m.objectiveTarget, m.objectiveProgress + 1); // accepted before sites existed
  const here = state.entities.get(state.playerId)?.pos;
  let near = null;
  for (const site of here ? sites : []) {
    const distance = gap(site.pos, here);
    if (site.read < site.reads && distance <= site.range
      && !(near && near.distance <= distance)) near = { site, distance };
  }
  if (near) near.site.read += 1;
  return sites.reduce((sum, site) => sum + site.read, 0);
}

/** The body or bearing a survey job is waiting on, for the player's marker. */
export function surveyFocus(state, m) {
  if (m.type !== 'recon_scan') return null;
  const p = m.params || {};
  const focus = (label, pos) => ({ label, stationId: null, sectorId: m.destSectorId,
    pos: state.world?.currentSectorId === m.destSectorId ? { x: pos.x, z: pos.z } : null });
  const site = nextSurveySite(m);
  if (site) return focus(site.name, site.pos);
  if (p.poiSignalFollowup?.targetPos) return focus(p.poiSignalFollowup.targetLabel, p.poiSignalFollowup.targetPos);
  const wreck = surveyWreck(m);
  const bearing = state.player?.uniqueWrecks?.bearings?.[wreck?.id];
  return bearing?.sectorId === m.destSectorId ? focus(`${wreck.name} bearing`, bearing.bearingCenter) : null;
}
