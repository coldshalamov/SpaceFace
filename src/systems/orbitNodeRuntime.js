// Live orbit-node runtime (PQ-133.06b).
// Consumes the fields system's kernel. Does not fork a second field. Identity is
// type + index + counter on the node records and on state.fields.orbit.

import { attackModifiersFromFit, compileFittedAttackSpec } from '../combat/adventureAttackReaders.js';
import { ATTACK_TRAITS } from '../data/attackTraits.js';
import { WEAPONS } from '../data/weapons.js';
import { createLineage } from '../combat/attackLineage.js';
import { ensureCombatant } from '../combat/runtime.js';
import {
  CRYO_LOCK_DURATION_TICKS,
  CRYO_LOCK_STATUS_ID,
} from '../combat/cryoLock.js';
import {
  ORBIT_NODE_TYPE,
  countOrbitNodes,
  createOrbitWorld,
  listOrbitNodeIdentities,
  removeOrbitNodesForHost,
  stepOrbitWorld,
  trySpawnOrbitNodes,
} from '../combat/orbitNodes.js';
import { appendProximityHullSupplements, queryTagMembers, registerEntityTag } from '../core/entityQuery.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { hullPhysicsPartitionEpoch } from '../world/activityRuntime.js';
import { collidesFlipEpoch, indexedShipLikeScan } from '../world/livingWorldViews.js';

const HOST_TYPES = new Set(['ship', 'drone']);

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function nowOf(state) {
  return Number.isFinite(state && state.simTime) ? state.simTime : (state && state.tick ? state.tick / 60 : 0);
}

function hostPose(entity) {
  const pos = entity && entity.pos ? entity.pos : {};
  const vel = entity && entity.vel ? entity.vel : {};
  return {
    id: entity && entity.id,
    x: finite(pos.x),
    z: finite(pos.z),
    vx: finite(vel.x),
    vz: finite(vel.z),
  };
}

function firstWeaponId(entity) {
  const weapons = entity && entity.data && entity.data.weapons;
  if (Array.isArray(weapons) && weapons.length) {
    const row = weapons[0];
    if (typeof row === 'string') return row;
    if (row && (row.defId || row.id)) return row.defId || row.id;
  }
  return 'wpn_pulse_laser_s';
}

/**
 * Which traits can grant orbit at all. Read from the DECLARED stack targets rather than hardcoded,
 * so a second orbit trait added later is picked up without editing this file. Today exactly one
 * trait qualifies (`mod_cryo_gyros`).
 */
const ORBIT_TRAIT_IDS = new Set(
  ATTACK_TRAITS
    .filter((trait) => Array.isArray(trait && trait.stack)
      && trait.stack.some((entry) => entry && String(entry.target || '').startsWith('propagation.orbit')))
    .map((trait) => trait.id),
);

// adventureMigration keeps its own private weapon map; mirror it rather than pass a bare id string,
// because attackModifiersFromFit resolves the weapon's OWN traits by def and would skip them.
const ORBIT_WEAPON_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));

function idOfModifier(entry) {
  if (typeof entry === 'string') return entry;
  if (Array.isArray(entry)) return typeof entry[0] === 'string' ? entry[0] : null;
  if (entry && typeof entry === 'object' && typeof entry.id === 'string') return entry.id;
  return null;
}

/**
 * A CHEAP GATE IN FRONT OF AN EXPENSIVE COMPILE.
 *
 * This used to compile a full AttackSpec — trait application, stack normalisation, and an FNV digest
 * over a canonical string — for EVERY ship and drone on EVERY tick, purely to discover that nobody
 * has orbit nodes. Measured at 27.7 microseconds per compile, that is 1.1 ms per frame at 40 ships
 * and it scales linearly: about 6.6% of a 60Hz frame budget spent proving a negative, for a feature
 * that is inactive almost always and is granted by exactly one trait.
 *
 * Reading the fit is cheap and involves no compiler, so ask that question first and only pay for the
 * compile when an orbit-granting trait is actually fitted.
 */
function couldHaveOrbit(entity) {
  if (!ORBIT_TRAIT_IDS.size) return false;
  const weaponId = firstWeaponId(entity);
  const weapon = typeof weaponId === 'string' ? ORBIT_WEAPON_BY_ID.get(weaponId) : weaponId;
  let mods = null;
  try { mods = attackModifiersFromFit(entity, weapon); } catch (_) { return true; }
  if (!Array.isArray(mods)) return true;
  for (let i = 0; i < mods.length; i++) {
    const id = idOfModifier(mods[i]);
    if (id && ORBIT_TRAIT_IDS.has(id)) return true;
  }
  return false;
}

// Spawn and restore register the fit, and ships re-evaluates tags after a refit.
const ORBIT_HOST_TAG = registerEntityTag('orbitHost',
  (entity) => HOST_TYPES.has(entity.type) && couldHaveOrbit(entity));

function orbitSpecForHost(state, entity) {
  const compiled = compileFittedAttackSpec(state, entity, firstWeaponId(entity));
  if (!compiled || !compiled.ok || !compiled.spec) return null;
  const orbit = compiled.spec.propagation && compiled.spec.propagation.orbit;
  if (!orbit || !(orbit.count > 0)) return null;
  return compiled.spec;
}

function entityById(state, id) {
  if (id == null) return null;
  if (state.entities && typeof state.entities.get === 'function') {
    return state.entities.get(id) || null;
  }
  return null;
}

function statusIdsOf(state, entity) {
  const table = state && state.combat && state.combat.entities;
  if (!table || entity == null || entity.id == null) return [];
  const runtime = table[String(entity.id)];
  const bag = runtime && runtime.statuses;
  if (!bag || typeof bag !== 'object') return [];
  return Object.keys(bag);
}

function orbitTargets(fieldsSys, state, world, host, pose) {
  let reach = 0;
  for (const node of world.nodes) {
    if (node.hostId == null || node.hostId === host.id) {
      reach = Math.max(reach, Math.abs(node.radius) + node.effectRadius);
    }
  }
  const scratch = fieldsSys._orbitTargetScratch || (fieldsSys._orbitTargetScratch = []);
  const list = queryNearbyEntities(state, pose, reach, scratch, indexedShipLikeScan(state));
  if (list === scratch) {
    appendProximityHullSupplements(state, scratch, hullPhysicsPartitionEpoch(), collidesFlipEpoch());
  }
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    if (host && entity.id === host.id) continue;
    if (!HOST_TYPES.has(entity.type)) continue;
    if (host && host.team != null && entity.team === host.team) continue;
    const pos = entity.pos || {};
    const vel = entity.vel || {};
    if (Math.abs(finite(pos.x) - pose.x) > reach || Math.abs(finite(pos.z) - pose.z) > reach) continue;
    out.push({
      id: entity.id,
      pos: { x: finite(pos.x), z: finite(pos.z) },
      x: finite(pos.x),
      z: finite(pos.z),
      vx: finite(vel.x),
      vz: finite(vel.z),
      score: 0,
      statuses: statusIdsOf(state, entity),
    });
  }
  scratch.length = 0;
  return out;
}

function collectLiveHosts(fieldsSys, state) {
  const scratch = fieldsSys._orbitHostScratch || (fieldsSys._orbitHostScratch = []);
  const members = queryTagMembers(state, ORBIT_HOST_TAG, scratch);
  const hosts = [];
  for (const entity of members) {
    if (entity.alive === false) continue;
    const spec = orbitSpecForHost(state, entity);
    if (spec) hosts.push({ entity, spec });
  }
  scratch.length = 0;
  if (hosts.length > 1) {
    // A refit can join the tag later than the ship joined the original lane.
    const lane = indexedShipLikeScan(state);
    hosts.sort((a, b) => lane.indexOf(a.entity) - lane.indexOf(b.entity));
  }
  return hosts;
}

function hostHasNodes(world, hostId) {
  for (let i = 0; i < world.nodes.length; i++) {
    if (world.nodes[i] && world.nodes[i].hostId === hostId) return true;
  }
  return false;
}

function assignOrbitFieldTeam(world, nodes, host) {
  const kernel = world && world.kernel;
  if (!kernel || typeof kernel.get !== 'function' || typeof kernel.register !== 'function') return;
  for (let i = 0; i < nodes.length; i++) {
    const field = kernel.get(nodes[i].id);
    if (!field) continue;
    kernel.register({
      ...field,
      team: host && host.team != null ? host.team : null,
      filters: {
        ...(field.filters || {}),
        excludeSourceTeam: !!(host && host.team != null),
      },
    });
  }
}

function scheduleCryoFromEvents(state, combatKernel, events, host) {
  if (!combatKernel || !combatKernel.statuses || !events || !events.length) return;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const target = entityById(state, event && event.targetId);
    if (!target) continue;
    const runtime = ensureCombatant(state, target, combatKernel.catalog);
    if (!runtime) continue;
    combatKernel.statuses.schedule(target, runtime, {
      id: CRYO_LOCK_STATUS_ID,
      stacks: 1,
      durationTicks: CRYO_LOCK_DURATION_TICKS,
    }, {
      attackerId: host && host.id != null ? host.id : null,
      actionId: event.nodeId || null,
    });
  }
}

export function attachOrbitWorld(kernel) {
  return createOrbitWorld({ kernel });
}

export function resetOrbitWorld(world) {
  if (!world) return world;
  if (Array.isArray(world.nodes)) {
    if (world.kernel && typeof world.kernel.unregister === 'function') {
      for (let i = 0; i < world.nodes.length; i++) {
        const node = world.nodes[i];
        if (node && node.id != null) world.kernel.unregister(node.id);
      }
    }
    world.nodes.length = 0;
  }
  world.contacts = [];
  return world;
}

export function publishOrbitRuntime(state, world) {
  const rt = state && state.fields;
  if (!rt) return { count: 0, nodes: [] };
  const nodes = listOrbitNodeIdentities(world);
  const count = countOrbitNodes(world);
  rt.orbit = { count, nodes };
  if (!rt.telemetry || typeof rt.telemetry !== 'object') rt.telemetry = {};
  rt.telemetry.orbitNodes = count;
  return rt.orbit;
}

export function countLiveOrbitNodes(state) {
  const rt = state && state.fields && state.fields.orbit;
  if (rt && Number.isInteger(rt.count)) return rt.count;
  return 0;
}

/**
 * Keep orbit nodes on the live field kernel for every host whose fitted spec has an orbit ring.
 * Spawn once per host (lineage budget), step poses from sim time + index, schedule Cryo Lock
 * through the combat catalog. Never writes translational velocity.
 */
export function syncOrbitRuntime(fieldsSys, state) {
  const world = fieldsSys && fieldsSys._orbitWorld;
  if (!world || !state) return { count: 0, nodes: [], events: [] };
  const hosts = collectLiveHosts(fieldsSys, state);
  const liveIds = new Set();
  for (let i = 0; i < hosts.length; i++) liveIds.add(hosts[i].entity.id);

  const stale = [];
  const seenHost = {};
  for (let i = 0; i < world.nodes.length; i++) {
    const hostId = world.nodes[i] && world.nodes[i].hostId;
    if (hostId == null || liveIds.has(hostId) || seenHost[hostId]) continue;
    seenHost[hostId] = true;
    stale.push(hostId);
  }
  for (let i = 0; i < stale.length; i++) removeOrbitNodesForHost(world, stale[i]);

  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const simTime = nowOf(state);
  const combatKernel = fieldsSys._combatKernel || null;
  const allEvents = [];

  for (let i = 0; i < hosts.length; i++) {
    const hostEntity = hosts[i].entity;
    const spec = hosts[i].spec;
    const pose = hostPose(hostEntity);
    if (!hostHasNodes(world, hostEntity.id)) {
      const parent = createLineage({
        state,
        spec,
        createdTick: tick,
        sourceEntityId: hostEntity.id,
      });
      const spawned = trySpawnOrbitNodes(world, parent, spec, pose, { tick, simTime });
      assignOrbitFieldTeam(world, spawned.spawned, hostEntity);
    }
    const targets = orbitTargets(fieldsSys, state, world, hostEntity, pose);
    const stepped = stepOrbitWorld(world, pose, simTime, targets);
    const events = stepped && Array.isArray(stepped.events) ? stepped.events : [];
    for (let e = 0; e < events.length; e++) allEvents.push(events[e]);
    scheduleCryoFromEvents(state, combatKernel, events, hostEntity);
  }

  world.contacts = allEvents;
  const published = publishOrbitRuntime(state, world);
  return { count: published.count, nodes: published.nodes, events: allEvents };
}

export { ORBIT_NODE_TYPE };
