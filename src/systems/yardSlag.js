// YARD SLAG — the Smelter's apron. Every few units the refinery makes, a hot slag puck
// rolls onto the apron beside the rock; at ten pucks the Smelter stops until the pilot
// clears the apron by throwing pucks (or leaves a stack as raid ammunition).
//
// Ownership: the machine record (m.slag / m.slagCarry on the site) is the durable count;
// this module owns the poured-puck bodies, the stall line latch, and the hot-hit burn.
// Pucks are ordinary tetherable props (the hazard-totem body shape) — the pilot ropes and
// throws them with the existing verbs; there is no second throw system. Sim side only:
// no Three.js, no DOM, no wall clock; bearings use the same id hash as the Winch hook.

import { Masks } from '../core/entity.js';
import { hash32 } from '../core/rng.js';
import { SITE_MACHINE_BY_ID } from '../data/sites.js';
import { getCombatKernel } from '../combat/kernel.js';
import { ensureCombatant } from '../combat/runtime.js';

const slag = SITE_MACHINE_BY_ID.get('sm_refinery').slag;

// Machine numbers restart per claim (asteroidSites mints `m${site.nextMachineNum++}` per
// site), so two refineries both answer to "m1". Both caches key by site+machine, and both
// drop wholesale when the sites record is replaced (new game / load assigns a fresh object).
function slagKey(siteId, machineId) {
  return `${siteId}:${machineId}`;
}

function syncSlagCaches(host) {
  const sites = host.state?.sites;
  if (host._slagSitesRef !== sites) {
    host._slagSitesRef = sites;
    host._slagFresh = new Map();
    host._slagStallSaid = new Set();
  }
}

function freshMap(host) {
  syncSlagCaches(host);
  if (!host._slagFresh) host._slagFresh = new Map();
  return host._slagFresh;
}

function stallSet(host) {
  syncSlagCaches(host);
  if (!host._slagStallSaid) host._slagStallSaid = new Set();
  return host._slagStallSaid;
}

function clearStall(host, siteId, machineId) {
  stallSet(host).delete(slagKey(siteId, machineId));
}

/**
 * Count freshly produced units into pucks: one puck per `slag.perUnits` units while the
 * apron has room. The sub-batch remainder rides m.slagCarry; a live-sector pour is marked
 * fresh so its body spawns hot. Keys are only written when positive (an added 0 key would
 * move the sim hash for every replay carrying a site).
 */
export function addSlag(host, site, m, producedUnits) {
  if (!site || !m || !(producedUnits > 0)) return;
  const state = host.state;
  const live = state?.world?.currentSectorId === site.sectorId;
  const rock = live ? state.entities?.get(site.asteroidId) : null;
  let carry = Math.max(0, Number(m.slagCarry) || 0);
  let onApron = Math.min(slag.apronMax, Math.max(0, Math.floor(Number(m.slag)) || 0));
  carry += producedUnits;
  while (carry >= slag.perUnits && onApron < slag.apronMax) {
    onApron += 1;
    carry -= slag.perUnits;
    host.bus.emit('yard:slagPoured', {
      siteId: site.id, machineId: m.id,
      position: rock?.pos ? { x: rock.pos.x, z: rock.pos.z } : null,
    });
    if (live) {
      const fresh = freshMap(host);
      const key = slagKey(site.id, m.id);
      fresh.set(key, (fresh.get(key) || 0) + 1);
    }
  }
  if (onApron > 0) m.slag = onApron; else delete m.slag;
  if (carry > 0) m.slagCarry = carry; else delete m.slagCarry;
  if (onApron < slag.apronMax) clearStall(host, site.id, m.id);
}

/** The stall ledger line, once per stall; the latch clears when the apron drops below full. */
export function sayStall(host, site, m) {
  const said = stallSet(host);
  const key = slagKey(site.id, m.id);
  if ((Number(m.slag) || 0) < slag.apronMax) { said.delete(key); return; }
  if (said.has(key)) return;
  said.add(key);
  host._ledger(site, 'warn', "Slag to the lip. Smelter's waiting.");
}

/**
 * Keep exactly m.slag puck bodies on the apron in the live sector, and release any puck
 * the pilot has carried off (past rock.radius + leaveWu) back to plain-body status while
 * decrementing the count. Fresh pours spawn hot; re-spawns on sector entry are cold.
 */
export function stepYardSlag(host, state, dt) {
  if (!(dt > 0) || state.timeScale === 0 || host._worldRestoreActive) return;
  const sectorId = state.world?.currentSectorId;
  const sites = state.sites;
  if (!sectorId || !Array.isArray(sites?.order) || !sites.byId) return;
  const spawn = host.ctx?.helpers?.spawnEntity;
  for (const siteId of sites.order) {
    const site = sites.byId[siteId];
    if (!site || site.sectorId !== sectorId) continue;
    const rock = state.entities?.get(site.asteroidId);
    if (!rock?.pos || rock.alive === false) continue;
    for (const m of site.machines || []) {
      if (m.defId !== 'sm_refinery') continue;
      let onApron = Math.floor(Number(m.slag)) || 0;
      if (!(onApron > 0)) continue;
      if (onApron > slag.apronMax) onApron = slag.apronMax;
      const pucks = [];
      for (const e of state.entityList) {
        const tag = e.data?.yardSlag;
        if (e.alive === false || !tag || tag.loose || tag.machineId !== m.id || tag.siteId !== site.id) continue;
        if (Math.hypot(e.pos.x - rock.pos.x, e.pos.z - rock.pos.z) > rock.radius + slag.leaveWu) {
          e.data.yardSlag = { loose: true, hotUntil: tag.hotUntil };
          onApron -= 1;
        } else {
          pucks.push(e);
        }
      }
      if (onApron > 0) m.slag = onApron; else delete m.slag;
      if (onApron < slag.apronMax) clearStall(host, site.id, m.id);
      if (typeof spawn !== 'function') continue;
      const bearing = Number.isFinite(m.exteriorBearingRad)
        ? m.exteriorBearingRad : (hash32(site.id, m.id) % 628) / 100;
      const baseDist = rock.radius + slag.apronWu;
      const bx = rock.pos.x + Math.cos(bearing) * baseDist;
      const bz = rock.pos.z + Math.sin(bearing) * baseDist;
      const tx = -Math.sin(bearing), tz = Math.cos(bearing);
      while (pucks.length < onApron) {
        const index = pucks.length;
        const spread = (index - (onApron - 1) / 2) * 14;
        let hotUntil = 0;
        const fresh = freshMap(host);
        const key = slagKey(site.id, m.id);
        const freshCount = fresh.get(key) || 0;
        if (freshCount > 0) {
          hotUntil = state.simTime + slag.hotS;
          if (freshCount === 1) fresh.delete(key); else fresh.set(key, freshCount - 1);
        }
        const puck = spawn({
          type: 'prop',
          pos: { x: bx + tx * spread, z: bz + tz * spread },
          vel: { x: 0, z: 0 },
          rot: 0,
          angVel: 0,
          radius: slag.radius,
          mass: slag.mass,
          hull: 40,
          hullMax: 40,
          collides: true,
          collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE
            | Masks.DRONE | Masks.PAYLOAD | Masks.WRECK,
          physicsBody: {
            schemaVersion: 1,
            radius: slag.radius,
            mass: slag.mass,
            inertiaY: Math.round(slag.mass * slag.radius * slag.radius * 0.5),
            dynamic: true,
            ccd: true,
            revision: 0,
          },
          data: {
            // The loose-mass tether socket rocks and hazard totems wear: the pilot
            // latches, swings and lets go with the existing Line verbs.
            combatProfileId: 'combat_profile_tether_anchor',
            masslineTetherable: true,
            nonHostile: true,
            dockable: false,
            scanLabel: 'SLAG',
            displayName: 'Slag',
            surfaceMaterial: 'rock',
            yardSlag: { siteId: site.id, machineId: m.id, hotUntil },
          },
        });
        if (!puck) break;
        pucks.push(puck);
      }
    }
  }
}

/** A hot puck sets burning whatever ship or drone it hits — once per puck per target. */
export function initYardSlag(host) {
  if (host._slagWiredBus === host.bus) return;
  host._slagWiredBus = host.bus;
  if (!host._slagBurned) host._slagBurned = new WeakMap();
  host.bus.on('physics:impact', (payload = {}) => {
    const state = host.state;
    if (!state || !host.ctx?.state) return;
    for (const [puckId, otherId] of [[payload.aId, payload.bId], [payload.bId, payload.aId]]) {
      const puck = state.entities?.get(puckId);
      const tag = puck?.data?.yardSlag;
      if (!puck || puck.alive === false || !tag || !(state.simTime < tag.hotUntil)) continue;
      const other = state.entities?.get(otherId);
      if (!other || other.alive === false || (other.type !== 'ship' && other.type !== 'drone')) continue;
      let burned = host._slagBurned.get(puck);
      if (!burned) { burned = new Set(); host._slagBurned.set(puck, burned); }
      if (burned.has(other.id)) continue;
      burned.add(other.id);
      const kernel = getCombatKernel(host.ctx);
      const runtime = ensureCombatant(state, other, kernel.catalog);
      kernel.statuses.schedule(other, runtime, { id: 'status_burning', stacks: 1 }, { attackerId: state.playerId });
    }
  });
}
