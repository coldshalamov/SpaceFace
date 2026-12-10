// Live open-world Adventure arena sites (PQ-133.11 / CRU-059 runtime).
//
// src/data/adventureArenaSites.js authors five Crucible arena laws as real places in the
// persistent world; this module is the runtime that makes them live. Walk within
// ADVENTURE_ARENA_SITE_RADIUS of a site's centre in Adventure and the room's law is on:
// the saddle pulls, the slag freezes and burns, the relay arcs down a Massline.
//
// Pure simulation: no Three.js, no DOM, no Math.random, no wall clock — every phase is a
// function of state.simTime. Forces go through the one physics-authority seam
// (queuePhysicsImpulse); discovery and deeds live on state.world.adventureArenaSites, a
// bounded plain object. Swarm runs never see this module act, and the 47-A replay route
// stays outside every activation radius.

import { ADVENTURE_ARENA_SITES } from '../data/adventureArenaSites.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { cinderSluicePhase, CINDER_SLUICE_SITE_ID } from '../data/environmentalMachinery.js';
import { updateAdventureEpisodes } from './adventureEpisodes.js';

export const ADVENTURE_ARENA_SITE_RADIUS = 520;

const CRYO_QUADRANT_PERIOD_S = 16;
const CRYO_LOCK_DRAG = 0.35;
const CRYO_SHOCK_WINDOW_S = 4;
const STORM_PULSE_PERIOD_S = 8;
const PULL_ACCEL = 9;
const SITE_LAW_TEXT = Object.freeze({
  helios_core: 'The Forge — plates here throw a shot back',
  lagrange_crucible: 'Coalition gravitic range — saddle pull active',
  cinder_sluice: 'Cinder Sluice — downstream is cheap, upstream is paid',
  cryo_drift: 'Slag Radiation Field — hot and cold quadrants burning through each other',
  storm_lattice: 'Helios Recovery Relay — the lattice is live',
});

function siteWorldBag(state) {
  const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
  const bag = world.adventureArenaSites;
  if (bag && typeof bag === 'object' && bag.discovered && bag.deeds) return bag;
  const fresh = { discovered: {}, activeSiteId: null, deeds: {} };
  world.adventureArenaSites = fresh;
  return fresh;
}

function dist2(a, b) {
  const dx = (a.x || 0) - (b.x || 0);
  const dz = (a.z || 0) - (b.z || 0);
  return dx * dx + dz * dz;
}

/** The site whose activation radius contains `pos` in the player's current sector, or null. */
export function activeAdventureArenaSiteAt(state, pos) {
  if (!state || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId) return null;
  const r2 = ADVENTURE_ARENA_SITE_RADIUS * ADVENTURE_ARENA_SITE_RADIUS;
  for (const site of ADVENTURE_ARENA_SITES) {
    if (site.sectorId !== sectorId) continue;
    if (dist2(pos, site.center) <= r2) return site;
  }
  return null;
}

function dynamicBodiesNear(state, center, radius) {
  const out = [];
  const entities = state.entities;
  if (!entities || typeof entities.forEach !== 'function') return out;
  const r2 = radius * radius;
  entities.forEach((entity) => {
    if (!entity || entity.alive === false || !entity.pos) return;
    if (entity.physicsBody && entity.physicsBody.dynamic === false) return;
    if (entity.docked === true || (entity.data && entity.data.docked === true)) return;
    if (dist2(entity.pos, center) > r2) return;
    out.push(entity);
  });
  return out;
}

function shove(entity, ix, iz, source) {
  if (typeof queuePhysicsImpulse === 'function') {
    queuePhysicsImpulse(entity, { x: ix, z: iz }, { source });
  } else if (entity.vel && Number.isFinite(entity.vel.x)) {
    entity.vel.x += ix / Math.max(1, entity.mass || 1);
    entity.vel.z += iz / Math.max(1, entity.mass || 1);
  }
}

// —— lagrange_crucible: two-pylon saddle. Bodies drift toward the midpoint gently, but the
// axis through the pylons throws anything crossing it — energy the room hands you for free.
function tickPullSite(state, site, bodies, dt) {
  const cx = site.center.x;
  const cz = site.center.z;
  for (const body of bodies) {
    if (!body.vel || !Number.isFinite(body.vel.x)) continue;
    const dx = cx - body.pos.x;
    const dz = cz - body.pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 40) {
      // Inside the saddle core the axis throws along the local x of the site.
      const dir = body.pos.x >= cx ? 1 : -1;
      shove(body, dir * PULL_ACCEL * 2.2 * dt * Math.max(1, body.mass || 1), 0, 'arenaSite:pullAxis');
      const data = (body.data = body.data || {});
      data.energisedUntil = (Number(state.simTime) || 0) + 2;
      data.energisedBy = 'lagrange_crucible';
      continue;
    }
    const nx = dx / len;
    const nz = dz / len;
    shove(body, nx * PULL_ACCEL * dt * Math.max(1, body.mass || 1), nz * PULL_ACCEL * dt * Math.max(1, body.mass || 1), 'arenaSite:pull');
  }
}

// —— helios_core: The Forge apron. Loose rocks and debris inside the radius carry amplified
// restitution metadata the bounce resolver already reads; the zone flag lets presentation
// and the cue layer know the ricochet room is live.
function tickRicochetSite(state, site, bodies) {
  const bag = siteWorldBag(state);
  bag.activeRicochetSite = site.arenaId;
  for (const body of bodies) {
    const type = body.type;
    if (type !== 'asteroid' && type !== 'rock' && type !== 'boulder' && type !== 'chunk' && type !== 'debris' && type !== 'wreck') continue;
    const data = (body.data = body.data || {});
    if (data.forgeRicochetAmp !== true) {
      data.forgeRicochetAmp = true;
      data.restitutionBonus = Math.min(0.45, (Number(data.restitutionBonus) || 0) + 0.45);
    }
  }
}

// —— cryo_drift: alternating hot/cold quadrants. The cold quadrant drags bodies toward a
// cryo lock; the hot one heat-stresses them. Crossing cold→hot inside the shock window
// cracks the hull temperature differential into one bounded burst impulse outward.
function cryoQuadrantHot(simTime, pos, center) {
  const phase = Math.floor((Number(simTime) || 0) / CRYO_QUADRANT_PERIOD_S) % 2;
  const east = pos.x >= center.x;
  // Quadrants alternate: even phase hot in the east, odd phase hot in the west.
  return phase === 0 ? east : !east;
}

function tickFreezeControlSite(state, site, bodies, dt, bus) {
  const now = Number(state.simTime) || 0;
  for (const body of bodies) {
    if (!body.vel || !Number.isFinite(body.vel.x)) continue;
    const data = (body.data = body.data || {});
    const hot = cryoQuadrantHot(now, body.pos, site.center);
    if (!hot) {
      data.cryoLockUntil = now + 1.2;
      data.cryoColdStampS = now;
      body.vel.x *= (1 - CRYO_LOCK_DRAG * dt * 4);
      body.vel.z *= (1 - CRYO_LOCK_DRAG * dt * 4);
      if (data.cryoHotStampS != null && now - data.cryoHotStampS <= CRYO_SHOCK_WINDOW_S) {
        data.thermalShockUntil = now + 1;
      }
      data.cryoHotStampS = null;
    } else {
      data.heatStressUntil = now + 1.2;
      data.cryoHotStampS = now;
      if (data.cryoColdStampS != null && now - data.cryoColdStampS <= CRYO_SHOCK_WINDOW_S
        && !(Number(data.thermalShockUntil) > now)) {
        // Thermal shock: one deterministic outward burst, then the window closes.
        const dx = body.pos.x - site.center.x;
        const dz = body.pos.z - site.center.z;
        const len = Math.hypot(dx, dz) || 1;
        shove(body, (dx / len) * 30 * Math.max(1, body.mass || 1), (dz / len) * 30 * Math.max(1, body.mass || 1), 'arenaSite:thermalShock');
        data.thermalShockUntil = now + 1;
        data.cryoColdStampS = null;
        if (bus && typeof bus.emit === 'function') {
          bus.emit('adventureArenaSite:thermalShock', { entityId: body.id, siteId: site.siteId });
        }
      }
    }
  }
}

// —— storm_lattice: 8 s pulse cadence. On the pulse beat, bodies carrying a live Massline
// cable (or tightly packed metallic bodies) inside the relay radius take a bounded EMP
// stagger impulse and the arc is emitted for audio/vfx.
function tickConductSite(state, site, bodies, bus) {
  const now = Number(state.simTime) || 0;
  const beat = Math.floor(now / STORM_PULSE_PERIOD_S);
  const bag = siteWorldBag(state);
  if (bag._stormLastBeat === beat) return;
  bag._stormLastBeat = beat;
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId;
  const cabled = new Set();
  if (attachments && typeof attachments === 'object') {
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (!att) continue;
      if (att.ownerId != null) cabled.add(att.ownerId);
      if (att.targetId != null) cabled.add(att.targetId);
    }
  }
  for (const body of bodies) {
    const metallic = body.type === 'ship' || body.type === 'wreck' || body.type === 'debris'
      || (body.data && (body.data.metallic === true || body.data.tetherable === true));
    if (!metallic) continue;
    const onCable = cabled.has(body.id);
    // Off-cable bodies only arc when packed close to a cabled neighbour — approximation:
    // skip unless on the cable graph. Keeps the pulse honest and bounded.
    if (!onCable) continue;
    shove(body, 0, -14 * Math.max(1, body.mass || 1), 'arenaSite:latticeArc');
    const data = (body.data = body.data || {});
    data.empStaggerUntil = now + 0.8;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('adventureArenaSite:arc', { entityId: body.id, siteId: site.siteId, beat });
    }
  }
}

// —— cinder_sluice: the cone current itself stays with environmentalMachinery, the single
// force writer for that machine. This layer harmonizes: it reads the shared phase and
// records downstream/upstream passage deeds instead of pushing anything.
function tickCurrentSiteDeeds(state, site, bag) {
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos || !player.vel) return;
  if (dist2(player.pos, site.center) > ADVENTURE_ARENA_SITE_RADIUS * ADVENTURE_ARENA_SITE_RADIUS) return;
  const record = state.sites && state.sites.worldById && state.sites.worldById[CINDER_SLUICE_SITE_ID];
  const phase = cinderSluicePhase(record || null, Number(state.simTime) || 0);
  const dir = phase && phase.dir ? phase.dir : { x: 1, z: 0 };
  const along = player.vel.x * dir.x + player.vel.z * dir.z;
  if (along > 12) {
    bag.deeds.cinderDownstreamRuns = (bag.deeds.cinderDownstreamRuns || 0) + 1;
  } else if (along < -12) {
    bag.deeds.cinderUpstreamRuns = (bag.deeds.cinderUpstreamRuns || 0) + 1;
  }
}

/**
 * Fixed-step entry, wired from environmentalMachinery.update. Adventure only; silent in
 * Swarm, silent in sectors with no authored site, silent beyond the activation radius.
 */
export function updateAdventureArenaSites(state, bus, dt, helpers) {
  if (!state || state.mode !== 'flight') return;
  const run = state.run;
  if (run && run.kind === 'survival') return;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return;
  // Episode rings (fh2-content-first-hour-episode-frame) ride this same tick slot, ahead of
  // the site-radius gate below: an episode ring is wider than a site's activation radius and
  // a spawned cast must keep tracking after the player flies out of the ring.
  updateAdventureEpisodes(state, bus, dt, helpers);
  const docked = !!(state.ui && (state.ui.docked === true || state.ui.dockedStationId != null));

  const bag = siteWorldBag(state);
  const site = activeAdventureArenaSiteAt(state, player.pos);
  if (!site) {
    if (bag.activeSiteId != null) bag.activeSiteId = null;
    return;
  }

  const step = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
  if (bag.activeSiteId !== site.arenaId) {
    bag.activeSiteId = site.arenaId;
    const firstVisit = bag.discovered[site.arenaId] !== true;
    bag.discovered[site.arenaId] = true;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('adventureArenaSite:entered', {
        arenaId: site.arenaId,
        siteId: site.siteId,
        law: site.law,
        firstVisit,
      });
      if (firstVisit) {
        bus.emit('toast', { text: SITE_LAW_TEXT[site.arenaId] || site.name, kind: 'info', ttl: 3.0 });
      }
    }
  }
  if (docked) return;

  const bodies = dynamicBodiesNear(state, site.center, ADVENTURE_ARENA_SITE_RADIUS);
  switch (site.law) {
    case 'pull':
      tickPullSite(state, site, bodies, step);
      break;
    case 'ricochet':
      tickRicochetSite(state, site, bodies);
      break;
    case 'freeze_control':
      tickFreezeControlSite(state, site, bodies, step, bus);
      break;
    case 'conduct':
      tickConductSite(state, site, bodies, bus);
      break;
    case 'current':
      tickCurrentSiteDeeds(state, site, bag);
      break;
    default:
      break;
  }
}
