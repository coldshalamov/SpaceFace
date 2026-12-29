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

import { distSqXZ } from '../core/math.js';
import { ADVENTURE_ARENA_SITE_RADIUS, ADVENTURE_ARENA_WORLD_SITES } from '../data/adventureArenaSites.js';
import { dynamicBodiesNear, shove } from './environmentBodies.js';
import { CINDER_SLUICE_FIELD } from '../data/environmentalMachinery.js';
import { updateAdventureEpisodes } from './adventureEpisodes.js';

export { ADVENTURE_ARENA_SITE_RADIUS };

const CRYO_QUADRANT_PERIOD_S = 16;
const CRYO_LOCK_DRAG = 0.35;
const CRYO_SHOCK_WINDOW_S = 4;
const STORM_PULSE_PERIOD_S = 8;
const PULL_ACCEL = 9;
const SITE_LAW_TEXT = Object.freeze({
  helios_core: 'The Forge — bank rocks and wrecks off the foundry walls',
  lagrange_crucible: 'Coalition gravitic range — saddle pull active',
  cinder_sluice: 'Cinder Sluice — downstream is cheap, upstream is paid',
  cryo_drift: 'Slag Field — cold slows you. Cross into heat for a kick.',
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

/** The site whose activation radius contains the global `pos` in the player's sector, or null. */
export function activeAdventureArenaSiteAt(state, pos) {
  if (!state || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId) return null;
  const r2 = ADVENTURE_ARENA_SITE_RADIUS * ADVENTURE_ARENA_SITE_RADIUS;
  for (const site of ADVENTURE_ARENA_WORLD_SITES) {
    if (site.sectorId !== sectorId) continue;
    if (distSqXZ(pos, site.center) <= r2) return site;
  }
  return null;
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

// —— cryo_drift: alternating hot/cold quadrants. The cold quadrant drags bodies toward a
// cryo lock; the hot one heat-stresses them. Crossing cold→hot inside the shock window
// cracks the hull temperature differential into one bounded burst impulse outward.
function cryoQuadrantHot(simTime, pos, center) {
  const phase = Math.floor((Number(simTime) || 0) / CRYO_QUADRANT_PERIOD_S) % 2;
  const east = pos.x >= center.x;
  // Quadrants alternate: even phase hot in the east, odd phase hot in the west.
  return phase === 0 ? east : !east;
}

// A single short mark on entry to either half. A field full of unclaimed rocks
// should never compete with the pilot and their load for attention.
function markSlagCrossing(state, body, bus, hot) {
  const line = state.player?.tether;
  if (body.id !== state.playerId && !(line?.active && line.targetId === body.id)) return;
  bus?.emit?.('presentation:vfxCue', {
    id: 'thermal.mark', kind: 'thermalMark', targetId: body.id, thermalKind: hot ? 'heat' : 'coolant',
    pos: { x: body.pos.x, z: body.pos.z }, radius: Math.min(52, (body.radius || 10) * 2.2 + 8), life: 0.55,
  });
}

function tickFreezeControlSite(state, site, bodies, dt, bus) {
  const now = Number(state.simTime) || 0;
  for (const body of bodies) {
    if (body.physicsBody === false || !Number.isFinite(body.vel?.x) || !Number.isFinite(body.vel.z)) continue;
    const data = (body.data = body.data || {});
    const hot = cryoQuadrantHot(now, body.pos, site.center);
    const mass = Math.max(0.1, body.physicsBody?.mass || body.mass || 1);
    if (!hot) {
      if (!(data.cryoLockUntil > now)) markSlagCrossing(state, body, bus, false);
      data.cryoLockUntil = now + 1.2;
      data.cryoColdStampS = now;
      if (body.vel.x || body.vel.z) {
        const drag = Math.min(1, CRYO_LOCK_DRAG * dt * 4) * mass;
        shove(body, -body.vel.x * drag, -body.vel.z * drag, 'arenaSite:cryoDrag');
      }
      if (data.cryoHotStampS != null && now - data.cryoHotStampS <= CRYO_SHOCK_WINDOW_S) {
        data.thermalShockUntil = now + 1;
      }
      data.cryoHotStampS = null;
    } else {
      if (!(data.heatStressUntil > now)) markSlagCrossing(state, body, bus, true);
      data.heatStressUntil = now + 1.2;
      data.cryoHotStampS = now;
      if (data.cryoColdStampS != null && now - data.cryoColdStampS <= CRYO_SHOCK_WINDOW_S
        && !(Number(data.thermalShockUntil) > now)) {
        // Thermal shock: one deterministic outward burst, then the window closes.
        const dx = body.pos.x - site.center.x;
        const dz = body.pos.z - site.center.z;
        const len = Math.hypot(dx, dz);
        // The exact midpoint belongs to the hot east half when it can trigger a shock.
        shove(body, (len ? dx / len : 1) * 30 * mass, (len ? dz / len : 0) * 30 * mass, 'arenaSite:thermalShock');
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
// force writer for that machine. Count motion along the authored axis, including
// its tilt towards Helios. The phase clock only supplies timing and strength.
function tickCurrentSiteDeeds(player, bag) {
  if (!player.vel) return;
  const dir = CINDER_SLUICE_FIELD.dir;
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
  if (bag.activeRicochetSite && (docked || site?.law !== 'ricochet')) bag.activeRicochetSite = null;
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
  if (site.law === 'ricochet') {
    // collisionConsequences applies the bank at real contacts. No permanent body
    // stamps, and no need to scan every nearby load on every step.
    bag.activeRicochetSite = site.arenaId;
    return;
  }
  if (site.law === 'current') {
    tickCurrentSiteDeeds(player, bag);
    return;
  }

  const bodies = dynamicBodiesNear(state, site.center, ADVENTURE_ARENA_SITE_RADIUS);
  switch (site.law) {
    case 'pull':
      tickPullSite(state, site, bodies, step);
      break;
    case 'freeze_control':
      tickFreezeControlSite(state, site, bodies, step, bus);
      break;
    case 'conduct':
      tickConductSite(state, site, bodies, bus);
      break;
    default:
      break;
  }
}
