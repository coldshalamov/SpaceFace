// Emergent ARPG combat primitives. Fixed-step forces cross the Rapier membrane.
// Idle when nothing is armed, so an untouched flight pays one null check.

import { bombCommand } from '../data/impulseChargeReadModel.js';
import { isAirborne, solveMountLead } from '../combat/aimAssist.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  dipoleImpulse,
  physicalProfile,
  reducedMass,
  reflectVelocity,
  shockImpulse,
  shrapnelDirections,
  slugMomentum,
  springImpulse,
  viscousImpulse,
  compileEmergentAttack,
} from '../combat/emergentPrimitives.js';
import {
  PROC_COSTS,
  createLineage,
  createProcWorld,
  syncProcWorldTick,
  trySpawnDescendant,
} from '../combat/attackLineage.js';
import { queuePhysicsTorqueImpulse } from '../core/physicsAuthority.js';
import { queryPhysicalBodies, deliverPhysicalImpulseDetailed, schedulePhysicalBlast } from '../combat/physicalEffects.js';
import { isEnvironmentalBody } from '../core/physicalResponse.js';
import { addEnvironmentHeat } from './environmentMaterials.js';
import {
  EMERGENT_LIMITS,
  EMERGENT_POOL,
  EMERGENT_TUNING,
  emergentWeaponByKind,
  emergentWeaponDef,
} from '../data/emergentPrimitives.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { numberOr } from '../core/math.js';

const T = EMERGENT_TUNING;

const DT_MIN = 1 / 240;

// Weapons fires this frame before tickEmergent runs, so the muzzle cue cannot
// wait for that tick to learn the bus. A null bus dropped the event entirely.
let boundBus = null;
let boundHelpers = null;

function adoptBus(bus) {
  boundBus = bus && typeof bus.emit === 'function' ? bus : null;
  return boundBus;
}

function stampBus(world) {
  if (!world || (world.bus && typeof world.bus.emit === 'function')) return world ? world.bus : null;
  if (boundBus) world.bus = boundBus;
  return world.bus || null;
}

/** Reused by every hot spatial probe so armed frames allocate no query arrays. */
const _nearbyScratch = [];
const _nearbyPos = { x: 0, z: 0 };

/**
 * Radius probe over the live spatial hash when it is warm; otherwise the full
 * entityList. Same contract as combat/attackHit — closed-form no-physics movers
 * are only present on the fallback path.
 */
function nearbyEntities(state, x, z, radius) {
  _nearbyPos.x = x;
  _nearbyPos.z = z;
  return queryPhysicalBodies(state, _nearbyPos, radius, boundHelpers, _nearbyScratch);
}

function blankProjectile() {
  return {
    alive: false, kind: '', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    age: 0, life: 1, ownerId: 0, mass: 1, ignoreId: 0, weaponId: '',
    bounces: 0, skipPrism: -1,
  };
}

export function ensureEmergent(state) {
  if (state.emergent && state.emergent.projectiles) {
    stampBus(state.emergent);
    return state.emergent;
  }
  const projectiles = new Array(EMERGENT_POOL.projectiles);
  for (let i = 0; i < projectiles.length; i++) projectiles[i] = blankProjectile();
  const presentation = new Array(EMERGENT_POOL.presentation);
  for (let i = 0; i < presentation.length; i++) presentation[i] = { kind: '', x: 0, z: 0, x2: 0, z2: 0, scale: 1, yaw: 0 };
  const audio = new Array(EMERGENT_POOL.audio);
  state.emergent = {
    hot: false,
    projectiles,
    projectileLive: 0,
    stickies: [],
    coatings: [],
    springs: [],
    polarities: [],
    fields: [],
    prisms: [],
    hijacks: [],
    gongs: [],
    links: [],
    flashes: [],
    owners: Object.create(null),
    ray: null,
    presentation,
    presentationCount: 0,
    audio,
    audioWrite: 0,
    audioCount: 0,
    procWorld: createProcWorld({ descendantsPerTickMax: 24 }),
    arcLock: false,
    bus: null,
  };
  stampBus(state.emergent);
  return state.emergent;
}

function ownerRow(world, id) {
  const key = String(id);
  let row = world.owners[key];
  if (!row) {
    row = { grav: 0, quantum: 0, polarity: 1 };
    world.owners[key] = row;
  }
  return row;
}

function ent(state, id) {
  if (id == null || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function allocProjectile(world) {
  const list = world.projectiles;
  for (let i = 0; i < list.length; i++) {
    if (!list[i].alive) {
      list[i].alive = true;
      world.projectileLive += 1;
      return list[i];
    }
  }
  let oldest = list[0];
  for (let i = 1; i < list.length; i++) {
    if (list[i].age > oldest.age) oldest = list[i];
  }
  return oldest;
}

function freeProjectile(world, slot) {
  if (!slot.alive) return;
  slot.alive = false;
  world.projectileLive = Math.max(0, world.projectileLive - 1);
}

function pushCap(list, item, cap) {
  if (list.length >= cap) list.shift();
  list.push(item);
  return item;
}

function cue(state, id, x, z, impulse = 0, contact = null) {
  const world = state.emergent;
  if (!world) return;
  const slot = world.audio[world.audioWrite % world.audio.length];
  const row = slot || { id: '', x: 0, z: 0, impulse: 0, tick: 0 };
  row.id = id;
  row.x = x;
  row.z = z;
  row.impulse = impulse;
  row.tick = state.tick | 0;
  world.audio[world.audioWrite % world.audio.length] = row;
  world.audioWrite += 1;
  world.audioCount = Math.min(world.audio.length, world.audioWrite);
  const player = ent(state, state.playerId);
  let pan = 0;
  if (player && player.pos) pan = Math.max(-1, Math.min(1, ((x || 0) - player.pos.x) / 400));
  const bus = stampBus(world);
  if (bus && typeof bus.emit === 'function') {
    bus.emit('emergent:audio', { id, x, z, pan, gain: 0.8, impulse });
    const knocked = contact && contact.b;
    const other = contact && contact.a;
    if (impulse > 40 && knocked && other) {
      const mass = contact.mass > 0 ? contact.mass : physicalProfile(knocked).mass;
      const playerId = state.playerId;
      bus.emit('emergent:contact', {
        impulse,
        deltaV: impulse / Math.max(1, mass),
        mass,
        pos: { x, z },
        aId: other.id,
        bId: knocked.id,
        knockId: knocked.id,
        otherId: other.id,
        playerInvolved: playerId != null && (other.id === playerId || knocked.id === playerId),
        tick: state.tick | 0,
      });
    }
  }
}

function flash(world, kind, x, z, x2 = x, z2 = z, scale = 1, yaw = 0, y = 0, y2 = y) {
  if (world.flashes.length >= EMERGENT_POOL.presentation) world.flashes.shift();
  world.flashes.push({ kind, x, y, z, x2, y2, z2, scale, yaw, ttl: 0.22 });
}

function give(state, entity, jx, jz, provenance, tick) {
  if (!entity || (!(jx * jx + jz * jz > 0))) return 0;
  if (entity.type === 'brood') {
    const j = Math.hypot(jx, jz);
    boundHelpers.brood.strikeTarget(entity.id, { dir: { x: jx / j, z: jz / j }, dv: Math.min(90, j / 10), ownerId: state.playerId });
    return j;
  }
  const continuous = provenance === 'grav_anchor' || provenance === 'polarity_dipole' || provenance === 'viscosity_drag' || provenance === 'thermal_cooker';
  const scaledByMass = ['thermal_fracture', 'viscosity_drag', 'seismic_deflect', 'seismic_gong', 'thermal_cooker', 'mass_driver_recoil'].includes(provenance);
  const result = deliverPhysicalImpulseDetailed(state, entity, { x: jx, z: jz },
    { tag: provenance, provenance: { tag: provenance, appliedTick: tick }, tick,
      ...(provenance === 'mass_driver_recoil' ? { motionIntent: 'player_maneuver' } : null) },
    { scaleEnvironment: !scaledByMass, continuous, dt: 1 / 60 });
  return result.accepted ? Math.hypot(result.impulse.x, result.impulse.z) : 0;
}

function giveTorque(entity, torque, provenance, tick) {
  if (!entity || !torque || entity.isPlayer) return;
  queuePhysicsTorqueImpulse(entity, { x: 0, y: torque, z: 0 }, { provenance, tick, kind: provenance, externalEffect: true });
}

function hurt(sys, state, target, amount, damageType, attackerId) {
  if (!(amount > 0) || !target) return;
  if (target.type === 'brood') {
    boundHelpers.brood.strikeTarget(target.id, { damage: amount, ownerId: attackerId });
    return;
  }
  const pos = target.pos || { x: 0, z: 0 };
  const packet = scalarHitToDamagePacket({
    damage: amount,
    damageType,
    pos: { x: pos.x, z: pos.z },
    source: { kind: 'emergent', damageType },
  });
  packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
  const route = sys && sys.helpers && sys.helpers.routeCombatDamage;
  if (typeof route === 'function') {
    route({ attackerId, targetId: target.id, packet, origin: { kind: 'emergent', x: pos.x, z: pos.z } });
    return;
  }
  target.hull = numberOr(target.hull, 0) - amount;
}

function dataOf(entity) {
  if (!entity.data || typeof entity.data !== 'object') entity.data = {};
  return entity.data;
}

function addHeat(state, entity, amount, sys) {
  if (!entity || !(amount > 0) || entity.type === 'brood') return;
  if (addEnvironmentHeat(state, entity, amount)) {
    // Volatile cookoffs still scatter their shrapnel; the material system owns the kill and blast.
    const profile = physicalProfile(entity);
    const data = dataOf(entity);
    if (profile.fuelVolatile >= T.stickyFuelMin && entity.heat >= T.cookHeat && data.cooked !== true) {
      data.cooked = true;
      spawnShrapnel(state, entity.pos.x, entity.pos.z, entity.id, null);
    }
    return;
  }
  entity.heat = numberOr(entity.heat) + amount;
  const profile = physicalProfile(entity);
  const data = dataOf(entity);
  if (profile.fractures && entity.heat >= T.fractureHeat && data.fractured !== true) {
    data.fractured = true;
    hurt(sys, state, entity, Math.max(numberOr(entity.hull, 1), 1), 'thermal', null);
    if (!(sys && sys.helpers && typeof sys.helpers.routeCombatDamage === 'function')) entity.hull = 0;
    cue(state, 'sfx_emergent_crumple', entity.pos.x, entity.pos.z, profile.mass * 4);
    flash(state.emergent, 'ring', entity.pos.x, entity.pos.z, entity.pos.x, entity.pos.z, profile.radius * 1.4, 0, entity.pos.y);
    const dir = shrapnelDirections(state.rng || (() => 0.37), 1)[0];
    give(state, entity, dir.x * profile.mass * 6, dir.z * profile.mass * 6, 'thermal_fracture', state.tick);
  }
  if (profile.reactor && entity.alive !== false && entity.type !== 'asteroid' && entity.type !== 'wreck'
    && entity.heat >= T.reactorHeat && !(numberOr(data.reactorLockoutUntil) > numberOr(state.simTime))) {
    data.reactorLockoutUntil = numberOr(state.simTime) + T.reactorLockS;
    const lockUntil = data.reactorLockoutUntil;
    const weapons = data.weapons || [];
    for (let i = 0; i < weapons.length; i++) {
      if (weapons[i]) weapons[i]._lockUntil = lockUntil;
    }
    cue(state, 'sfx_emergent_cook', entity.pos.x, entity.pos.z, 80);
  }
  if (profile.magazine > 0 && entity.heat >= T.magazineHeat && data.magazineCooked !== true) {
    data.magazineCooked = true;
    const weapons = data.weapons || [];
    for (let i = 0; i < weapons.length; i++) {
      if (weapons[i]) {
        weapons[i]._heat = 0;
        weapons[i].ammo = 0;
      }
    }
    const blast = profile.magazine * 1.5;
    const yaw = numberOr(entity.rot);
    give(state, entity, Math.cos(yaw) * blast, Math.sin(yaw) * blast, 'magazine_cookoff', state.tick);
    hurt(sys, state, entity, profile.magazine * 0.15, 'explosive', null);
    cue(state, 'sfx_emergent_cook', entity.pos.x, entity.pos.z, blast);
  }
  if (profile.fuelVolatile >= T.stickyFuelMin && entity.heat >= T.cookHeat && data.cooked !== true) {
    data.cooked = true;
    entity.fuelVolatile = 0;
    data.fuelVolatile = 0;
    const blast = 900 + profile.fuelVolatile * 1400 + profile.mass * 4;
    give(state, entity, blast, blast * 0.15, 'reactor_cookoff', state.tick);
    hurt(sys, state, entity, 18 + profile.mass * 0.05, 'explosive', null);
    spawnShrapnel(state, entity.pos.x, entity.pos.z, entity.id, null, entity.pos.y);
    cue(state, 'sfx_emergent_cook', entity.pos.x, entity.pos.z, blast);
    flash(state.emergent, 'ring', entity.pos.x, entity.pos.z, entity.pos.x, entity.pos.z, 14, 0, entity.pos.y);
  }
}

function spawnShrapnel(state, x, z, ignoreId, ownerId, y = 0) {
  const world = ensureEmergent(state);
  const dirs = shrapnelDirections(state.rng || (() => 0.5), T.shrapnelCount);
  for (let i = 0; i < dirs.length; i++) {
    const slot = allocProjectile(world);
    slot.kind = 'shrapnel';
    slot.x = x;
    slot.y = numberOr(y);
    slot.z = z;
    slot.vy = 0;
    slot.vx = dirs[i].x * T.shrapnelSpeed;
    slot.vz = dirs[i].z * T.shrapnelSpeed;
    slot.age = 0;
    slot.life = T.shrapnelLife;
    slot.ownerId = ownerId == null ? 0 : ownerId;
    slot.mass = T.shrapnelMass;
    slot.ignoreId = ignoreId == null ? 0 : ignoreId;
    slot.weaponId = 'wpn_sticky_detonator';
  }
  world.hot = true;
}

// Weapons has already chosen the bearing and validated the gun target this tick.
// These bolts fly at world speed and do not inherit the ship's velocity.
function boltPitch(state, owner, speed) {
  const input = owner.id === state.playerId ? state.input : null;
  const id = state.player?.gunTargetId;
  const forced = id != null && (input?.autoAim?.targetId === id || state.player.tether?.targetId === id);
  const pointer = input?.aimIntentActive && !input.aimFromStick && !input.autoFire
    && !forced && Number.isFinite(input.aimWorld?.x) && Number.isFinite(input.aimWorld.z) && input.aimWorld;
  const target = input && !pointer && ent(state, id);
  if (!isAirborne(owner) && !isAirborne(target)) return 0;
  let point = pointer;
  if (target?.pos && target.alive !== false) {
    const lead = Number.isFinite(speed) && solveMountLead(owner.pos, null, target, speed, true, true);
    point = lead.valid ? lead.aimPoint : target.pos;
  } else if (!Number.isFinite(pointer?.y)) return numberOr(owner.pitch);
  return Math.atan2(numberOr(point.y) - numberOr(owner.pos.y),
    Math.hypot(point.x - owner.pos.x, point.z - owner.pos.z));
}

function launchBolt(state, owner, angle, kind, speed, life, mass, weaponId) {
  const world = ensureEmergent(state);
  const pitch = boltPitch(state, owner, speed);
  const horizontal = Math.cos(pitch);
  const dx = Math.cos(angle) * horizontal, dy = Math.sin(pitch), dz = Math.sin(angle) * horizontal;
  const reach = (owner.radius || 1) + 1.5;
  const slot = allocProjectile(world);
  slot.kind = kind;
  slot.x = owner.pos.x + dx * reach;
  slot.y = numberOr(owner.pos.y) + dy * reach;
  slot.z = owner.pos.z + dz * reach;
  slot.vx = dx * speed;
  slot.vy = dy * speed;
  slot.vz = dz * speed;
  slot.age = 0;
  slot.life = life;
  slot.ownerId = owner.id;
  slot.mass = mass;
  slot.ignoreId = owner.id;
  slot.weaponId = weaponId;
  slot.bounces = 0;
  slot.skipPrism = -1;
  world.hot = true;
  return slot;
}

export function launchEmergent(state, owner, def, angle) {
  if (!state || !owner || !owner.pos || !def) return false;
  const kind = def.emergentPrimitive;
  const aim = Number.isFinite(angle) ? angle : numberOr(owner.rot);
  const world = ensureEmergent(state);
  world.hot = true;
  if (kind === 'sticky') {
    launchBolt(state, owner, aim, 'sticky', T.stickySpeed, T.stickyLife, 2, def.id);
    cue(state, 'sfx_emergent_slug', owner.pos.x, owner.pos.z, 30);
    return true;
  }
  if (kind === 'primer') {
    launchBolt(state, owner, aim, 'primer', T.primerSpeed, T.primerLife, 1, def.id);
    cue(state, 'sfx_emergent_crackle', owner.pos.x, owner.pos.z, 20);
    return true;
  }
  if (kind === 'arc_caster') {
    const speed = def.projSpeed || 360;
    launchBolt(state, owner, aim, 'arc_caster', speed, (def.range || 220) / speed, 1, def.id);
    cue(state, 'sfx_emergent_crackle', owner.pos.x, owner.pos.z, 10);
    return true;
  }
  if (kind === 'grav') {
    launchBolt(state, owner, aim, 'grav', 300, 2.4, 1, def.id);
    cue(state, 'sfx_emergent_spring', owner.pos.x, owner.pos.z, 16);
    return true;
  }
  if (kind === 'mass') {
    const slot = launchBolt(state, owner, aim, 'mass', T.slugSpeed, 2.2, T.slugMass, def.id);
    const recoil = slugMomentum(slot.mass, slot.vx, slot.vz);
    const j = give(state, owner, -recoil.jx, -recoil.jz, 'mass_driver_recoil', state.tick);
    cue(state, 'sfx_emergent_slug', owner.pos.x, owner.pos.z, j);
    return true;
  }
  if (kind === 'polarity') {
    launchBolt(state, owner, aim, 'polarity', T.polaritySpeed, 2.2, 1, def.id);
    return true;
  }
  if (kind === 'hijack') {
    launchBolt(state, owner, aim, 'hijack', T.hijackSpeed, 2.4, 1.2, def.id);
    cue(state, 'sfx_emergent_spin', owner.pos.x, owner.pos.z, 24);
    return true;
  }
  if (kind === 'gong') {
    launchBolt(state, owner, aim, 'gong', 220, 2.6, 4, def.id);
    return true;
  }
  if (kind === 'quantum') {
    launchBolt(state, owner, aim, 'quantum', 320, 2.2, 1, def.id);
    return true;
  }
  if (kind === 'viscosity' || kind === 'prism') {
    const drop = kind === 'prism' ? T.prismDrop : T.fieldDrop;
    const pitch = boltPitch(state, owner, Infinity);
    const dx = Math.cos(aim) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.sin(aim) * Math.cos(pitch);
    const x = owner.pos.x + dx * drop, y = numberOr(owner.pos.y) + dy * drop, z = owner.pos.z + dz * drop;
    if (kind === 'viscosity') {
      pushCap(world.fields, {
        x, y, z,
        axisX: Math.cos(aim),
        axisZ: Math.sin(aim),
        life: T.viscosityLife,
        radius: T.viscosityRadius,
        ownerId: owner.id,
      }, EMERGENT_POOL.fields);
      cue(state, 'sfx_emergent_gel', x, z, 12);
    } else {
      const nAng = aim - Math.PI / 4;
      const nx = Math.cos(nAng);
      const nz = Math.sin(nAng);
      pushCap(world.prisms, {
        x, y, z, nx, nz, yaw: nAng,
        life: T.prismLife,
        radius: T.prismRadius,
        ownerId: owner.id,
      }, EMERGENT_POOL.prisms);
      const coatedBody = firstAlong(state, owner.pos.x, numberOr(owner.pos.y), owner.pos.z, dx, dy, dz, drop + 8, owner.id);
      if (coatedBody) {
        coatedBody.entity.reflectivity = 1;
        const coatData = dataOf(coatedBody.entity);
        coatData.reflectNormal = { x: nx, z: nz };
        pushCap(world.coatings, {
          hostId: coatedBody.entity.id,
          until: numberOr(state.simTime) + T.prismLife,
          kind: 'reflect',
        }, EMERGENT_POOL.coatings);
      }
      cue(state, 'sfx_emergent_prism', x, z, 10);
    }
    return true;
  }
  if (kind === 'thermal') {
    setEmergentRay(state, owner, def, aim);
    return true;
  }
  return false;
}

export function setEmergentRay(state, owner, def, angle) {
  if (!state || !owner) return;
  const world = ensureEmergent(state);
  const aim = Number.isFinite(angle) ? angle : numberOr(owner.rot);
  world.ray = {
    ownerId: owner.id,
    angle: aim, pitch: boltPitch(state, owner, Infinity),
    weaponId: def && def.id,
    range: def && Number.isFinite(def.range) ? def.range : T.thermalRange,
  };
  world.hot = true;
}

export function clearEmergentRay(state, ownerId) {
  const world = state && state.emergent;
  if (!world || !world.ray) return;
  if (ownerId == null || world.ray.ownerId === ownerId) world.ray = null;
}

function dist2(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function firstAlong(state, x, y, z, dx, dy, dz, range, ignoreId) {
  let best = null;
  let bestT = range;
  // Hittable centers sit within ~range of the muzzle; pad for large radii.
  const list = nearbyEntities(state, x, z, range + 48);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || !e.pos || e.id === ignoreId || e.type === 'fx') continue;
    const px = e.pos.x - x, py = numberOr(e.pos.y) - y, pz = e.pos.z - z;
    const t = px * dx + py * dy + pz * dz;
    if (t < 0 || t > bestT) continue;
    const ox = px - dx * t;
    const oz = pz - dz * t;
    const rad = e.radius || 1;
    if (ox * ox + (py - dy * t) ** 2 + oz * oz <= rad * rad) {
      bestT = t;
      best = e;
    }
  }
  return best ? { entity: best, t: bestT, x: x + dx * bestT, y: y + dy * bestT, z: z + dz * bestT } : null;
}

function firstPrism(world, x, y, z, dx, dy, dz, range, ignoreIndex) {
  let best = null;
  let bestT = range;
  for (let i = 0; i < world.prisms.length; i++) {
    if (i === ignoreIndex) continue;
    const p = world.prisms[i];
    const px = p.x - x, py = numberOr(p.y) - y, pz = p.z - z;
    const t = px * dx + py * dy + pz * dz;
    if (t < 0 || t > bestT) continue;
    const ox = px - dx * t;
    const oz = pz - dz * t;
    if (ox * ox + (py - dy * t) ** 2 + oz * oz <= p.radius * p.radius) {
      bestT = t;
      best = { index: i, prism: p, t, x: x + dx * t, y: y + dy * t, z: z + dz * t };
    }
  }
  return best;
}

// Publish the actual segments. A reflected burn must bend at the prism, and
// a mite or hull before that facet stops both the light and the damage.
function traceRay(state, owner, ray, dt) {
  const world = state.emergent;
  const pitch = numberOr(ray.pitch), horizontal = Math.cos(pitch), dy = Math.sin(pitch);
  let dx = Math.cos(ray.angle) * horizontal, dz = Math.sin(ray.angle) * horizontal;
  const nose = (owner.radius || 1) + 1.5;
  let x = owner.pos.x + dx * nose, y = numberOr(owner.pos.y) + dy * nose, z = owner.pos.z + dz * nose;
  let left = ray.range, ignoreId = owner.id, speed = 1, skipPrism = -1;
  for (let bounce = 0; bounce < EMERGENT_LIMITS.prismBounces && left > 0; bounce++) {
    const prism = firstPrism(world, x, y, z, dx, dy, dz, left, skipPrism);
    const body = firstAlong(state, x, y, z, dx, dy, dz, left, ignoreId);
    const facet = prism && (!body || prism.t <= body.t);
    const end = facet ? prism : body;
    if (owner.id === state.playerId && boundHelpers?.brood) {
      const mite = boundHelpers.brood.targetOnLine({ from: { x, y, z },
        to: end || { x: x + dx * left, y: y + dy * left, z: z + dz * left }, radius: 1 });
      if (mite) {
        flash(world, 'arc', x, z, mite.pos.x, mite.pos.z, 1, 0, y, numberOr(mite.pos.y));
        boundHelpers.brood.strikeTarget(mite.id, { damage: T.thermalHeatPerSec * dt, ownerId: owner.id });
        return null;
      }
    }
    const length = end ? end.t : Math.min(left, 24);
    flash(world, 'arc', x, z, x + dx * length, z + dz * length, 1, 0, y, y + dy * length);
    if (!facet) return body && { entity: body.entity, x: body.x, y: body.y, z: body.z, speed };
    const reflected = reflectVelocity(dx * speed, dz * speed, prism.prism.nx, prism.prism.nz, T.prismGain);
    speed = Math.hypot(reflected.x, reflected.z) / Math.max(horizontal, 1e-7) || 1;
    flash(world, 'prism', prism.x, prism.z, prism.x, prism.z, prism.prism.radius, prism.prism.yaw, prism.y);
    cue(state, 'sfx_emergent_prism', prism.x, prism.z, speed);
    dx = reflected.x / speed;
    dz = reflected.z / speed;
    left -= prism.t;
    x = prism.x + dx * 0.8;
    y = prism.y + dy * 0.8;
    z = prism.z + dz * 0.8;
    skipPrism = prism.index;
    ignoreId = 0;
  }
  return null;
}

function hitEntities(state, slot) {
  // Reach is entity radius + 1.1; pad covers capital hulls without a full list walk.
  const list = nearbyEntities(state, slot.x, slot.z, 96);
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || !e.pos || e.id === slot.ignoreId || e.id === slot.ownerId || e.type === 'fx') continue;
    const reach = (e.radius || 1) + 1.1;
    const dy = slot.y - numberOr(e.pos.y);
    const d2 = dist2(slot.x, slot.z, e.pos.x, e.pos.z) + dy * dy;
    if (d2 <= reach * reach && d2 < bestD) {
      best = e;
      bestD = d2;
    }
  }
  return best;
}

const HITS_MITES = new Set(['arc_caster', 'primer', 'shrapnel']);
const SLUG_MITE_DAMAGE = 60; // nine tons at 340: it goes through the pack, shells and all
const STICKY_MITE_DAMAGE = 24;

/** The mite this shot of the pilot's touched on its last step. Shots that need a host fly past them. */
function hitMite(state, slot, dt) {
  const pack = boundHelpers?.brood;
  if (!pack || slot.ownerId !== state.playerId) return null;
  if (slot.kind === 'mass') {
    pack.line({ from: { x: slot.x - slot.vx * dt, y: slot.y - slot.vy * dt, z: slot.z - slot.vz * dt }, to: slot, radius: 3,
      damage: SLUG_MITE_DAMAGE, cause: 'collision', ownerId: slot.ownerId, sourceId: slot.weaponId });
    return null; // it does not stop for them
  }
  if (!HITS_MITES.has(slot.kind)) return null;
  const half = Math.hypot(slot.vx, slot.vy, slot.vz) * dt * 0.5;
  const mid = { x: slot.x - slot.vx * dt * 0.5, y: slot.y - slot.vy * dt * 0.5, z: slot.z - slot.vz * dt * 0.5 };
  let best = null;
  let bestD = Infinity;
  for (const mite of pack.targetsNear(mid, 40)) {
    const d = Math.hypot(mite.pos.x - mid.x, numberOr(mite.pos.y) - mid.y, mite.pos.z - mid.z) - mite.radius;
    if (d <= half + 1.1 && d < bestD) { best = mite; bestD = d; }
  }
  return best;
}

function onHit(state, slot, target, sys) {
  const kind = slot.kind;
  if (kind === 'sticky') {
    pushCap(state.emergent.stickies, {
      hostId: target.id,
      ox: slot.x - target.pos.x,
      oy: slot.y - numberOr(target.pos.y),
      oz: slot.z - target.pos.z,
      ownerId: slot.ownerId,
      armed: true,
    }, EMERGENT_POOL.stickies);
    cue(state, 'sfx_emergent_crumple', target.pos.x, target.pos.z, 24);
    return;
  }
  if (kind === 'primer' && target.type === 'brood') {
    // A mite cannot hold the coat, so the charge goes to ground through its neighbours at once.
    arcFrom(state, target, sys, null, new Set(), primerArcSpec(slot.ownerId));
    hurt(sys, state, target, PRIMER_ARC_DAMAGE, 'emp', slot.ownerId);
    return;
  }
  if (kind === 'primer') {
    pushCap(state.emergent.coatings, {
      hostId: target.id,
      until: numberOr(state.simTime) + T.coatSeconds,
    }, EMERGENT_POOL.coatings);
    target.conductivity = Math.max(numberOr(target.conductivity, physicalProfile(target).conductivity), 1);
    cue(state, 'sfx_emergent_crackle', target.pos.x, target.pos.z, 18);
    return;
  }
  if (kind === 'arc_caster') {
    const def = emergentWeaponDef(slot.weaponId) || emergentWeaponByKind('arc_caster');
    const world = state.emergent;
    if (!def || world.arcLock) return;
    const shooter = ent(state, slot.ownerId);
    world.arcLock = true;
    try {
      hurt(sys, state, target, numberOr(def.dmg), 'emp', slot.ownerId);
      const sp = Math.hypot(slot.vx, slot.vz) || 1;
      const imp = numberOr(def.impulsePerHit);
      give(state, target, (slot.vx / sp) * imp, (slot.vz / sp) * imp, 'arc_caster', state.tick);
      flash(world, 'arc', slot.x, slot.z, target.pos.x, target.pos.z, 1, 0, slot.y, numberOr(target.pos.y));
      cue(state, 'sfx_emergent_crackle', target.pos.x, target.pos.z, imp);
      let lineage = null;
      const compiled = compileEmergentAttack(def);
      if (compiled.ok) {
        syncProcWorldTick(world.procWorld, state.tick | 0);
        lineage = createLineage({
          state,
          spec: compiled.spec,
          world: world.procWorld,
          createdTick: state.tick | 0,
          sourceEntityId: slot.ownerId == null ? null : slot.ownerId,
        });
        lineage.spec = compiled.spec;
      }
      arcFrom(state, target, sys, lineage, new Set(), casterArcSpec(def, shooter));
    } finally {
      world.arcLock = false;
    }
    return;
  }
  if (kind === 'grav') {
    const row = ownerRow(state.emergent, slot.ownerId);
    if (!row.grav || row.grav === target.id) {
      row.grav = target.id;
      return;
    }
    const other = ent(state, row.grav);
    row.grav = 0;
    if (!other || !other.pos) return;
    const dist = Math.hypot(target.pos.x - other.pos.x, target.pos.z - other.pos.z);
    pushCap(state.emergent.springs, {
      aId: other.id,
      bId: target.id,
      rest: Math.max(4, dist * T.springRestFraction),
      k: T.springK,
    }, EMERGENT_POOL.springs);
    cue(state, 'sfx_emergent_spring', target.pos.x, target.pos.z, 40);
    return;
  }
  if (kind === 'shrapnel' && target.type === 'brood') {
    hurt(sys, state, target, T.shrapnelDamage, 'kinetic', slot.ownerId);
    return;
  }
  if (kind === 'mass' || kind === 'shrapnel') {
    const mom = slugMomentum(slot.mass, slot.vx, slot.vz);
    const ox = slot.x - target.pos.x;
    const oz = slot.z - target.pos.z;
    const torque = (ox * mom.jz - oz * mom.jx) * 0.015;
    const j = deliverShock(state, target, mom.jx, mom.jz, torque, 0, sys, 'mass_driver_impact');
    const owner = ent(state, slot.ownerId);
    cue(state, 'sfx_emergent_slug', target.pos.x, target.pos.z, j, {
      a: owner || target,
      b: target,
      mass: physicalProfile(target).mass,
    });
    if (kind === 'shrapnel') hurt(sys, state, target, T.shrapnelDamage, 'kinetic', slot.ownerId);
    return;
  }
  if (kind === 'polarity') {
    const row = ownerRow(state.emergent, slot.ownerId);
    const sign = row.polarity >= 0 ? 1 : -1;
    row.polarity = -sign;
    target.magneticCharge = sign;
    dataOf(target).magneticCharge = sign;
    let found = false;
    const tags = state.emergent.polarities;
    for (let i = 0; i < tags.length; i++) {
      if (tags[i].hostId === target.id) {
        tags[i].charge = sign;
        found = true;
        break;
      }
    }
    if (!found) pushCap(tags, { hostId: target.id, charge: sign }, EMERGENT_POOL.polarities);
    cue(state, 'sfx_emergent_crackle', target.pos.x, target.pos.z, 14);
    return;
  }
  if (kind === 'hijack') {
    pushCap(state.emergent.hijacks, {
      hostId: target.id,
      ownerId: slot.ownerId,
      until: numberOr(state.simTime) + T.hijackLife,
    }, EMERGENT_POOL.hijacks);
    cue(state, 'sfx_emergent_spin', target.pos.x, target.pos.z, 30);
    return;
  }
  if (kind === 'gong') {
    const profile = physicalProfile(target);
    pushCap(state.emergent.gongs, {
      hostId: target.id,
      mass: profile.mass,
      next: numberOr(state.simTime),
      left: T.gongWaves,
      ownerId: slot.ownerId,
    }, EMERGENT_POOL.gongs);
    cue(state, 'sfx_emergent_seismic', target.pos.x, target.pos.z, profile.mass);
    return;
  }
  if (kind === 'quantum') {
    const row = ownerRow(state.emergent, slot.ownerId);
    if (!row.quantum || row.quantum === target.id) {
      row.quantum = target.id;
      return;
    }
    const otherId = row.quantum;
    row.quantum = 0;
    if (!ent(state, otherId)) return;
    pushCap(state.emergent.links, { aId: otherId, bId: target.id }, EMERGENT_POOL.links);
    cue(state, 'sfx_emergent_prism', target.pos.x, target.pos.z, 22);
  }
}

function partnerId(world, id) {
  const links = world.links;
  for (let i = 0; i < links.length; i++) {
    if (links[i].aId === id) return links[i].bId;
    if (links[i].bId === id) return links[i].aId;
  }
  return 0;
}

function deliverShock(state, entity, jx, jz, torque, generation, sys, provenance, visited) {
  if (!entity || generation > EMERGENT_LIMITS.generationMax) return 0;
  const seen = visited || new Set();
  if (seen.has(entity.id)) return 0;
  seen.add(entity.id);
  const j = give(state, entity, jx, jz, provenance, state.tick);
  if (torque) giveTorque(entity, torque, provenance, state.tick);
  const otherId = partnerId(state.emergent, entity.id);
  if (!otherId || generation >= EMERGENT_LIMITS.generationMax) return j;
  const other = ent(state, otherId);
  if (!other || seen.has(other.id)) return j;
  deliverShock(state, other, jx, jz, torque, generation + 1, sys, 'quantum_sympathy', seen);
  return j;
}

function detonateStickies(state, sys, selected) {
  const world = state.emergent;
  const armed = world.stickies;
  for (let i = armed.length - 1; i >= 0; i--) {
    const charge = armed[i];
    if (!selected.has(charge) || !charge.armed || charge.ownerId !== state.playerId) continue;
    const host = ent(state, charge.hostId);
    armed.splice(i, 1);
    const x = host && host.pos ? host.pos.x + charge.ox : 0;
    const z = host && host.pos ? host.pos.z + charge.oz : 0;
    const y = numberOr(host?.pos?.y) + numberOr(charge.oy);
    const radius = T.stickyBlastRadius;
    schedulePhysicalBlast(state, { center: { x, y, z }, radius, helpers: sys?.helpers,
      payload: { kind: 'sticky_detonator', sourceId: charge.ownerId, weaponId: 'wpn_sticky_detonator', baseImpulse: T.stickyYield },
      onBody: body => {
        const dx = body.pos.x - x, dz = body.pos.z - z;
        const dist = Math.hypot(dx, numberOr(body.pos.y) - y, dz);
        // The charge is planted on this surface. The offset to its centre
        // sets the kick direction, not a second penalty for the host's size.
        const fall = body === host ? 1 : 1 / (1 + (dist / radius) ** 2);
        const j = T.stickyYield * fall;
        const nx = dist > 1e-4 ? dx / dist : 1, nz = dist > 1e-4 ? dz / dist : 0;
        if (body === host) deliverShock(state, body, nx * j, nz * j, 0, 0, sys, 'sticky_detonator');
        else give(state, body, nx * j * 0.65, nz * j * 0.65, 'sticky_detonator', state.tick);
      },
    });
    boundHelpers?.brood?.strike({ pos: { x, y, z }, radius, edge: 0, damage: STICKY_MITE_DAMAGE, cause: 'explosive', ownerId: charge.ownerId });
    if (host) addHeat(state, host, T.stickyCookHeat, sys);
    spawnShrapnel(state, x, z, host ? host.id : 0, charge.ownerId, y);
    cue(state, 'sfx_emergent_cook', x, z, T.stickyYield);
    flash(world, 'ring', x, z, x, z, 18, 0, y);
  }
}

function coated(world, id, simTime) {
  for (let i = 0; i < world.coatings.length; i++) {
    const coat = world.coatings[i];
    if (coat.kind === 'reflect') continue;
    if (coat.hostId === id && coat.until > simTime) return true;
  }
  return false;
}

/**
 * The one chain walker. A spec says how far and how many jumps it makes and what each jump does:
 * { depth, range, damage (number or fn(jump)), impulse, heat, provenance, accept(candidate), attackerId }.
 * Nearest accepted candidate wins; equal distances go to the lower entity id so the walk is deterministic.
 */
function arcFrom(state, source, sys, parent, visited, spec) {
  if (!source || visited.has(source.id)) return;
  visited.add(source.id);
  const world = state.emergent;
  let cursor = source;
  let lineage = parent;
  for (let depth = 0; depth < spec.depth; depth++) {
    let best = null;
    let bestD = spec.range;
    const list = nearbyEntities(state, cursor.pos.x, cursor.pos.z, spec.range);
    if (spec.attackerId != null && spec.attackerId === state.playerId) boundHelpers?.brood?.targetsNear(cursor.pos, spec.range, list);
    for (let i = 0; i < list.length; i++) {
      const candidate = list[i];
      if (!candidate || !candidate.pos || visited.has(candidate.id) || candidate.type === 'fx') continue;
      if (!spec.accept(candidate)) continue;
      const d = Math.hypot(candidate.pos.x - cursor.pos.x, numberOr(candidate.pos.y) - numberOr(cursor.pos.y), candidate.pos.z - cursor.pos.z);
      if (d < bestD || (best && d === bestD && candidate.id < best.id)) {
        best = candidate;
        bestD = d;
      }
    }
    if (!best) return;
    if (lineage) {
      const spawned = trySpawnDescendant(lineage, {
        inheritKind: 'chainChildren',
        cost: PROC_COSTS.chain,
        tick: state.tick | 0,
        spec: lineage.spec || parent.spec,
      });
      if (!spawned.ok) return;
      lineage = spawned.runtime;
    }
    visited.add(best.id);
    const dx = best.pos.x - cursor.pos.x;
    const dz = best.pos.z - cursor.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    give(state, best, (dx / len) * spec.impulse, (dz / len) * spec.impulse, spec.provenance, state.tick);
    hurt(sys, state, best, typeof spec.damage === 'function' ? spec.damage(depth + 1) : spec.damage, 'emp', spec.attackerId == null ? null : spec.attackerId);
    addHeat(state, best, spec.heat, sys);
    flash(world, 'arc', cursor.pos.x, cursor.pos.z, best.pos.x, best.pos.z, 1, 0, cursor.pos.y, numberOr(best.pos.y));
    cue(state, 'sfx_emergent_crackle', best.pos.x, best.pos.z, spec.impulse);
    cursor = best;
  }
}

const PRIMER_ARC_DAMAGE = 6;

function primerArcSpec(attackerId = null) {
  return {
    depth: EMERGENT_LIMITS.arcDepth,
    range: T.arcRange,
    damage: PRIMER_ARC_DAMAGE,
    impulse: T.arcImpulse,
    heat: T.arcHeat,
    provenance: 'conductive_arc',
    attackerId,
    accept(candidate) {
      if (candidate.type === 'brood') return true;
      const profile = physicalProfile(candidate);
      return !!profile && profile.conductivity >= 0.35;
    },
  };
}

/** The Arc Caster's jumps: two more enemy ships in the pack, each weaker than the last. */
function casterArcSpec(def, shooter) {
  const chain = def.emergentChain || { count: 2, range: 80 };
  const shooterTeam = shooter ? shooter.team : undefined;
  return {
    depth: chain.count,
    range: chain.range,
    damage: (jump) => numberOr(def.dmg) * Math.pow(0.75, jump),
    impulse: numberOr(def.impulsePerHit),
    heat: 0,
    provenance: 'arc_caster',
    attackerId: shooter ? shooter.id : null,
    accept(candidate) {
      return candidate.type === 'brood' || candidate.type === 'ship' && candidate.alive !== false
        && (!shooter || (candidate.id !== shooter.id && candidate.team !== shooterTeam));
    },
  };
}

export function noteEmergentEnergyHit(state, target, amount, attackerId, sys) {
  if (!state || !target || !(amount > 0)) return false;
  const world = state.emergent;
  if (!world || world.arcLock) return false;
  if (!coated(world, target.id, numberOr(state.simTime))) return false;
  const compiled = compileEmergentAttack(emergentWeaponByKind('primer') || 'wpn_conductive_primer');
  if (!compiled.ok) return false;
  world.arcLock = true;
  try {
    syncProcWorldTick(world.procWorld, state.tick | 0);
    const lineage = createLineage({
      state,
      spec: compiled.spec,
      world: world.procWorld,
      createdTick: state.tick | 0,
      sourceEntityId: attackerId == null ? null : attackerId,
    });
    lineage.spec = compiled.spec;
    arcFrom(state, target, sys, lineage, new Set(), primerArcSpec(attackerId));
  } finally {
    world.arcLock = false;
  }
  world.hot = true;
  return true;
}

function tickProjectiles(state, dt, sys) {
  const world = state.emergent;
  const list = world.projectiles;
  for (let i = 0; i < list.length; i++) {
    const slot = list[i];
    if (!slot.alive) continue;
    slot.age += dt;
    if (slot.age > slot.life) {
      freeProjectile(world, slot);
      continue;
    }
    dragProjectile(world, slot, dt);
    slot.x += slot.vx * dt;
    slot.vy = numberOr(slot.vy);
    slot.y = numberOr(slot.y) + slot.vy * dt;
    slot.z += slot.vz * dt;
    reflectProjectile(state, slot);
    const hit = hitEntities(state, slot) || hitMite(state, slot, dt);
    if (!hit) continue;
    onHit(state, slot, hit, sys);
    freeProjectile(world, slot);
  }
}

function reflectProjectile(state, slot) {
  if ((slot.bounces | 0) >= EMERGENT_LIMITS.prismBounces) return;
  const world = state.emergent;
  const prisms = world.prisms;
  for (let i = 0; i < prisms.length; i++) {
    if (slot.skipPrism === i) continue;
    const prism = prisms[i];
    if (Math.hypot(slot.x - prism.x, numberOr(slot.y) - numberOr(prism.y), slot.z - prism.z) > prism.radius) continue;
    const reflected = reflectVelocity(slot.vx, slot.vz, prism.nx, prism.nz, T.prismGain);
    slot.vx = reflected.x;
    slot.vz = reflected.z;
    slot.bounces = (slot.bounces | 0) + 1;
    slot.skipPrism = i;
    const sp = Math.hypot(slot.vx, slot.vz) || 1;
    slot.x = prism.x + (slot.vx / sp) * (prism.radius + 0.6);
    slot.z = prism.z + (slot.vz / sp) * (prism.radius + 0.6);
    cue(state, 'sfx_emergent_prism', prism.x, prism.z, sp);
    return;
  }
  const list = nearbyEntities(state, slot.x, slot.z, 96);
  for (let i = 0; i < list.length; i++) {
    const body = list[i];
    if (!body || !body.pos || body.id === slot.ownerId || body.id === slot.ignoreId) continue;
    // Craft hulls are not mirrors: authored reflectivity only on craft; environmental
    // bodies also count their material (a bare metal rock still bounces the ray).
    const reflectivity = numberOr(body.reflectivity, numberOr(body.data && body.data.reflectivity,
      isEnvironmentalBody(body) ? (physicalProfile(body) || {}).reflectivity : 0));
    if (reflectivity < 0.5) continue;
    const reach = (body.radius || 1) + 1.2;
    if (Math.hypot(slot.x - body.pos.x, slot.y - numberOr(body.pos.y), slot.z - body.pos.z) > reach) continue;
    const normal = body.data && body.data.reflectNormal;
    const nx = normal && Number.isFinite(normal.x) ? normal.x : slot.x - body.pos.x;
    const nz = normal && Number.isFinite(normal.z) ? normal.z : slot.z - body.pos.z;
    const svx = numberOr(body.vel?.x), svz = numberOr(body.vel?.z);
    const incomingX = slot.vx, incomingZ = slot.vz;
    const reflected = reflectVelocity(slot.vx - svx, slot.vz - svz, nx, nz, T.prismGain);
    reflected.x += svx; reflected.z += svz;
    give(state, body, slot.mass * (incomingX - reflected.x), slot.mass * (incomingZ - reflected.z), 'material_reflection', state.tick);
    slot.vx = reflected.x;
    slot.vz = reflected.z;
    slot.bounces = (slot.bounces | 0) + 1;
    slot.ignoreId = body.id;
    cue(state, 'sfx_emergent_prism', body.pos.x, body.pos.z, Math.hypot(slot.vx, slot.vz));
    return;
  }
}

function dragProjectile(world, slot, dt) {
  const fields = world.fields;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (dist2(slot.x, slot.z, field.x, field.z) + (numberOr(slot.y) - numberOr(field.y)) ** 2 > field.radius * field.radius) continue;
    const drag = viscousImpulse(slot.vx, slot.vz, field.axisX, field.axisZ, slot.mass, T.viscosityParallel, T.viscosityPerp, dt);
    slot.vx += drag.jx / slot.mass;
    slot.vz += drag.jz / slot.mass;
  }
}

function tickSprings(state, dt, sys) {
  const springs = state.emergent.springs;
  for (let i = springs.length - 1; i >= 0; i--) {
    const spring = springs[i];
    const a = ent(state, spring.aId);
    const b = ent(state, spring.bId);
    if (!a || !b || !a.pos || !b.pos) {
      springs.splice(i, 1);
      continue;
    }
    const impulse = springImpulse(a.pos.x, a.pos.z, b.pos.x, b.pos.z, spring.rest, spring.k, dt);
    if (!impulse) continue;
    const ja = give(state, a, impulse.jax, impulse.jaz, 'grav_anchor', state.tick);
    give(state, b, impulse.jbx, impulse.jbz, 'grav_anchor', state.tick);
    flash(state.emergent, 'arc', a.pos.x, a.pos.z, b.pos.x, b.pos.z, 1, 0, a.pos.y, numberOr(b.pos.y));
    if (impulse.dist <= (a.radius || 1) + (b.radius || 1)) {
      const rvx = numberOr(b.vel && b.vel.x) - numberOr(a.vel && a.vel.x);
      const rvz = numberOr(b.vel && b.vel.z) - numberOr(a.vel && a.vel.z);
      const nx = (b.pos.x - a.pos.x) / (impulse.dist || 1);
      const nz = (b.pos.z - a.pos.z) / (impulse.dist || 1);
      const closing = -((rvx * nx) + (rvz * nz));
      if (closing > 2) {
        const damage = reducedMass(physicalProfile(a).mass, physicalProfile(b).mass) * closing * T.springCollide;
        hurt(sys, state, a, damage, 'kinetic', null);
        hurt(sys, state, b, damage, 'kinetic', null);
        cue(state, 'sfx_emergent_crumple', (a.pos.x + b.pos.x) * 0.5, (a.pos.z + b.pos.z) * 0.5, ja);
      }
    }
  }
}

function tickDipoles(state, dt, sys) {
  const tags = state.emergent.polarities;
  for (let i = tags.length - 1; i >= 0; i--) {
    if (!ent(state, tags[i].hostId)) tags.splice(i, 1);
  }
  for (let i = 0; i < tags.length; i++) {
    const a = ent(state, tags[i].hostId);
    if (!a) continue;
    const qa = numberOr(a.magneticCharge, tags[i].charge);
    for (let j = i + 1; j < tags.length; j++) {
      const b = ent(state, tags[j].hostId);
      if (!b) continue;
      const qb = numberOr(b.magneticCharge, tags[j].charge);
      const impulse = dipoleImpulse(a.pos.x, a.pos.z, b.pos.x, b.pos.z, qa, qb, T.dipoleK, dt, T.dipoleEps);
      if (!impulse) continue;
      const scale = Math.min(1, T.dipoleMaxForce * dt / Math.max(1e-9, impulse.magnitude));
      impulse.jax *= scale; impulse.jaz *= scale;
      impulse.jbx *= scale; impulse.jbz *= scale; impulse.magnitude *= scale;
      give(state, a, impulse.jax, impulse.jaz, 'polarity_dipole', state.tick);
      give(state, b, impulse.jbx, impulse.jbz, 'polarity_dipole', state.tick);
      if (impulse.attract && impulse.dist <= (a.radius || 1) + (b.radius || 1)) {
        const damage = reducedMass(physicalProfile(a).mass, physicalProfile(b).mass) * impulse.magnitude * T.dipoleContact;
        hurt(sys, state, a, damage, 'kinetic', null);
        hurt(sys, state, b, damage, 'kinetic', null);
        cue(state, 'sfx_emergent_crumple', (a.pos.x + b.pos.x) * 0.5, (a.pos.z + b.pos.z) * 0.5, impulse.magnitude);
      }
    }
  }
}

function tickFields(state, dt, sys) {
  const fields = state.emergent.fields;
  for (let i = fields.length - 1; i >= 0; i--) {
    const field = fields[i];
    field.life -= dt;
    if (field.life <= 0) {
      fields.splice(i, 1);
      continue;
    }
    const list = nearbyEntities(state, field.x, field.z, field.radius);
    for (let n = 0; n < list.length; n++) {
      const body = list[n];
      if (!body || !body.pos || !body.vel || body.type === 'fx' || body.type === 'projectile') continue;
      if (dist2(body.pos.x, body.pos.z, field.x, field.z) + (numberOr(body.pos.y) - numberOr(field.y)) ** 2 > field.radius * field.radius) continue;
      const profile = physicalProfile(body);
      const drag = viscousImpulse(numberOr(body.vel.x), numberOr(body.vel.z), field.axisX, field.axisZ, profile.mass, T.viscosityParallel, T.viscosityPerp, dt);
      give(state, body, drag.jx, drag.jz, 'viscosity_drag', state.tick);
      if (drag.power > T.viscosityIgnitePower) {
        addHeat(state, body, dt * 18 * Math.min(4, drag.power / T.viscosityIgnitePower), sys);
      }
    }
  }
}

function tickHijacks(state, dt) {
  const hijacks = state.emergent.hijacks;
  for (let i = hijacks.length - 1; i >= 0; i--) {
    const dart = hijacks[i];
    const body = ent(state, dart.hostId);
    if (!body || !body.pos || numberOr(state.simTime) > numberOr(dart.until, Infinity)) {
      hijacks.splice(i, 1);
      continue;
    }
    const profile = physicalProfile(body);
    const target = T.hijackSpinScale * profile.turnRate;
    const inertia = profile.mass * profile.radius * profile.radius * 0.45;
    const torque = inertia * (target - numberOr(body.angVel));
    let jx = 0;
    let jz = 0;
    if (profile.dead && (profile.thrust > 0 || profile.fuelVolatile > 0)) {
      const thrust = profile.thrust > 0 ? profile.thrust : T.hijackBurner;
      const yaw = numberOr(body.rot);
      jx = Math.cos(yaw) * thrust * dt * 60;
      jz = Math.sin(yaw) * thrust * dt * 60;
    }
    deliverShock(state, body, jx, jz, torque, 0, null, 'thruster_hijack');
  }
}

function tickGongs(state, sys) {
  const gongs = state.emergent.gongs;
  const now = numberOr(state.simTime);
  for (let i = gongs.length - 1; i >= 0; i--) {
    const gong = gongs[i];
    const host = ent(state, gong.hostId);
    if (!host || !host.pos || gong.left <= 0) {
      gongs.splice(i, 1);
      continue;
    }
    if (now + 1e-6 < gong.next) continue;
    gong.next = now + T.gongPeriod;
    gong.left -= 1;
    const amplitude = gong.mass * T.gongImpulsePerMass;
    const list = nearbyEntities(state, host.pos.x, host.pos.z, T.gongRadius);
    for (let n = 0; n < list.length; n++) {
      const body = list[n];
      if (!body || !body.pos || body.id === host.id) continue;
      const wave = shockImpulse(host.pos.x, host.pos.z, body.pos.x, body.pos.z, amplitude, T.gongRadius);
      if (Math.hypot(wave.dist, numberOr(body.pos.y) - numberOr(host.pos.y)) > T.gongRadius) continue;
      if (body.type === 'projectile' || (body.data && body.data.tracking === 'homing')) {
        give(state, body, -wave.jz, wave.jx, 'seismic_deflect', state.tick);
      } else if (body.type !== 'fx') {
        give(state, body, wave.jx, wave.jz, 'seismic_gong', state.tick);
        if (numberOr(body.shield) > 0) body.shield = Math.max(0, body.shield * (1 - T.gongShieldFraction));
      }
    }
    const bolts = state.emergent.projectiles;
    for (let n = 0; n < bolts.length; n++) {
      const bolt = bolts[n];
      if (!bolt.alive) continue;
      const wave = shockImpulse(host.pos.x, host.pos.z, bolt.x, bolt.z, amplitude * 0.02, T.gongRadius);
      if (Math.hypot(wave.dist, numberOr(bolt.y) - numberOr(host.pos.y)) > T.gongRadius) continue;
      bolt.vx += -wave.jz * 0.02;
      bolt.vz += wave.jx * 0.02;
    }
    cue(state, 'sfx_emergent_seismic', host.pos.x, host.pos.z, amplitude);
    flash(state.emergent, 'ring', host.pos.x, host.pos.z, host.pos.x, host.pos.z, 8 + (T.gongWaves - gong.left) * 6, 0, host.pos.y);
    if (gong.left <= 0) gongs.splice(i, 1);
  }
}

function tickRay(state, dt, sys) {
  const ray = state.emergent.ray;
  if (!ray) return;
  const owner = ent(state, ray.ownerId);
  state.emergent.ray = null;
  if (!owner || !owner.pos) return;
  const hit = traceRay(state, owner, ray, dt);
  if (!hit) return;
  addHeat(state, hit.entity, T.thermalHeatPerSec * dt, sys);
  const j = 6 * dt * 60;
  give(state, hit.entity, Math.cos(ray.angle) * j, Math.sin(ray.angle) * j, 'thermal_cooker', state.tick);
  if ((hit.entity.conductivity || 0) > 0 && coated(state.emergent, hit.entity.id, numberOr(state.simTime))) {
    noteEmergentEnergyHit(state, hit.entity, T.thermalHeatPerSec * dt, owner.id, sys);
  }
}

function tickContactArcs(state, sys) {
  const world = state.emergent;
  const now = numberOr(state.simTime);
  for (let i = world.coatings.length - 1; i >= 0; i--) {
    const coat = world.coatings[i];
    if (coat.until <= now) {
      world.coatings.splice(i, 1);
      continue;
    }
    if ((state.tick | 0) - (coat.arcTick || 0) < 18) continue;
    const host = ent(state, coat.hostId);
    if (!host || !host.pos) continue;
    const contactR = (host.radius || 1) + 48 + T.arcContactPad;
    const list = nearbyEntities(state, host.pos.x, host.pos.z, contactR);
    for (let n = 0; n < list.length; n++) {
      const other = list[n];
      if (!other || other.id === host.id || !other.pos) continue;
      const profile = physicalProfile(other);
      if (!profile || profile.conductivity < 0.35) continue;
      const d = Math.hypot(other.pos.x - host.pos.x, other.pos.z - host.pos.z);
      if (d > (host.radius || 1) + (other.radius || 1) + T.arcContactPad) continue;
      coat.arcTick = state.tick | 0;
      noteEmergentEnergyHit(state, host, 1, coat.hostId, sys);
      break;
    }
  }
}

function rebuildPresentation(state, dt) {
  const world = state.emergent;
  const flashes = world.flashes;
  for (let i = flashes.length - 1; i >= 0; i--) {
    flashes[i].ttl -= dt;
    if (flashes[i].ttl <= 0) flashes.splice(i, 1);
  }
  let count = 0;
  const out = world.presentation;
  const write = (item, kind = item.kind) => {
    if (count >= out.length) return;
    const slot = out[count];
    slot.kind = kind;
    slot.x = item.x;
    slot.y = numberOr(item.y);
    slot.z = item.z;
    slot.x2 = item.x2 ?? item.x;
    slot.y2 = item.y2 ?? slot.y;
    slot.z2 = item.z2 ?? item.z;
    slot.scale = item.scale ?? item.radius;
    slot.yaw = item.yaw || 0;
    slot.ttl = item.ttl;
    slot.life = item.life;
    count += 1;
  };
  for (let i = 0; i < flashes.length; i++) write(flashes[i]);
  for (let i = 0; i < world.fields.length; i++) write(world.fields[i], 'gel');
  for (let i = 0; i < world.prisms.length; i++) write(world.prisms[i], 'prism');
  world.presentationCount = count;
}

function stillHot(world) {
  if (world.projectileLive > 0 || world.ray) return true;
  return world.stickies.length + world.coatings.length + world.springs.length
    + world.polarities.length + world.fields.length + world.prisms.length
    + world.hijacks.length + world.gongs.length + world.links.length
    + world.flashes.length > 0;
}

export function tickEmergent(state, dt, sys) {
  const world = state.emergent;
  if (!world) return;
  world.bus = sys && sys.bus;
  const step = dt > DT_MIN ? dt : DT_MIN;
  syncProcWorldTick(world.procWorld, state.tick | 0);
  if (world.stickies.length) {
    const command = bombCommand(state);
    if (command?.plants.size) detonateStickies(state, sys, command.plants);
  }
  tickProjectiles(state, step, sys);
  tickSprings(state, step, sys);
  tickDipoles(state, step, sys);
  tickFields(state, step, sys);
  tickHijacks(state, step);
  tickGongs(state, sys);
  tickRay(state, step, sys);
  tickContactArcs(state, sys);
  for (let i = world.prisms.length - 1; i >= 0; i--) {
    world.prisms[i].life -= step;
    if (world.prisms[i].life <= 0) world.prisms.splice(i, 1);
  }
  rebuildPresentation(state, step);
  world.hot = stillHot(world);
}

export const emergentPrimitives = {
  name: 'emergentPrimitives',
  init(ctx) {
    this.destroy();
    this.bus = ctx && ctx.bus;
    adoptBus(this.bus);
    this.helpers = (ctx && ctx.helpers) || {};
    boundHelpers = this.helpers;
    this.state = ctx && ctx.state;
    if (this.state && this.state.emergent) this.state.emergent.bus = boundBus;
    this._onDamage = (payload) => {
      if (!payload || !this.state || (this.state.emergent && this.state.emergent.arcLock)) return;
      const channels = payload.channels || {};
      const thermal = numberOr(channels.thermal) + numberOr(channels.energy);
      const type = payload.type || payload.damageType;
      if (!(thermal > 0) && type !== 'thermal' && type !== 'energy') return;
      const target = ent(this.state, payload.targetId);
      noteEmergentEnergyHit(this.state, target, payload.amount || thermal || 1, payload.attackerId, this);
    };
    const unsubs = [];
    const listen = (event, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      const off = this.bus.on(event, fn);
      unsubs.push(typeof off === 'function' ? off : () => this.bus.off && this.bus.off(event, fn));
    };
    listen('combat:damage', this._onDamage);
    this._unbind = () => {
      while (unsubs.length) unsubs.pop()();
    };
  },
  hasWork(state) { return !!state.emergent?.hot || this.state !== state; },

  update(dt, state) {
    this.state = state;
    if (!state || state.mode !== 'flight') return;
    if (!state.emergent || !state.emergent.hot) return;
    tickEmergent(state, dt, this);
  },
  destroy() {
    if (typeof this._unbind === 'function') this._unbind();
    this._unbind = null;
    adoptBus(null);
    boundHelpers = null;
  },
};
