// Projectile flight. Bullets are not Rapier bodies: they fly here, once per native fixed step, with
// exactly the f32 arithmetic Rapier used for a free ghost body, and do their damage through the
// swept segment in physics.sweepProjectiles.
//
// The Rapier facts this reproduces (measured against a standalone Rapier world and the lock replays):
//  - a free body advances in N = numSolverIterations substeps of h = f32(f32(dt) / N), each
//    p = f32(p + f32(v * h)); velocity reads back as f32;
//  - a body's facing is published through its f32 unit quaternion (y = -sin(r/2), w = cos(r/2),
//    normalised in f32), so the published rot is the yaw of THAT quaternion, not the entity's own;
//  - the body is rebuilt from the entity when the entity moved more than POSE_RESYNC (a gameplay move
//    such as a bounce), and a queued bounce continuation overrides velocity and yaw.
// Known residual: on a rare tick Rapier splits the whole world step at a CCD impact time (internal to
// Rapier) and bodies land a few f32 ulps off the uniform-substep result. Bullets do not reproduce
// that, by design.
//
// `flyBatch` is the part the wasm crowd core also implements (engine/crowd-core, cc_fly_batch); this
// file is the reference the cargo and node parity tests hold it to.

import { laneCore } from './crowdCore/loader.js';
import { ProjectileStore } from './projectileStore.js';
import { DEFAULT_MASK, SimVector3 } from './entity.js';

export const GHOST_RESYNC_EPS2 = 1e-4;
const fr = Math.fround;

/** The kernel: advance `count` bullets `steps` native steps in place. x,z,vx,vz hold f32 values. */
export function flyBatch(x, z, vx, vz, count, steps, substeps, h) {
  for (let i = 0; i < count; i++) {
    let px = x[i], pz = z[i];
    const ax = vx[i], az = vz[i];
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < substeps; k++) {
        px = fr(px + fr(ax * h));
        pz = fr(pz + fr(az * h));
      }
    }
    x[i] = px; z[i] = pz;
  }
}

/** The yaw Rapier reads back for a body whose yaw was set to `yaw` (f32 unit quaternion). */
export function quantizedYaw(yaw) {
  let qy = fr(-Math.sin(yaw / 2)), qw = fr(Math.cos(yaw / 2));
  const qn = fr(Math.sqrt(fr(fr(qy * qy) + fr(qw * qw))));
  qy = fr(qy / qn); qw = fr(qw / qn);
  return wrapAngle(-Math.atan2(2 * (qw * qy), 1 - 2 * (qy * qy)));
}

export function wrapAngle(value) {
  let out = Number.isFinite(value) ? value : 0;
  if (Math.abs(out) > Math.PI * 3) out %= Math.PI * 2;
  while (out <= -Math.PI) out += Math.PI * 2;
  while (out > Math.PI) out -= Math.PI * 2;
  return out;
}

// The lane's wasm crowd core runs the same kernel (engine/crowd-core cc_fly_batch) over its flight
// columns. The lane core is loaded once (src/core/crowdCore/loader.js preloadLaneCore, awaited by
// physics.prepareBackend and the new-game boot); until it loads (or if it cannot) the JS reference
// above runs. Both are bit-equal (test/projectile-flight-parity.test.mjs), so which one ran never
// changes a replay.
export function projectileFlightBackend() { return laneCore() ? 'wasm' : 'js'; }

export const projectileStore = new ProjectileStore();
const store = projectileStore;

// Special ordnance and authored contacts without a flight row still use
// their entity. A stale slot reference can never fall back to a recycled id.
export function projectileAtContact(state, hit) {
  const ref = hit?.bolt;
  if (ref && ref.slot >= 0) return store.resolve(ref.slot, ref.generation, hit.projectileId);
  const bolt = state?.entities?.get(hit?.projectileId);
  return !ref || ref.life == null || bolt?.occupantGeneration === ref.life ? bolt : null;
}

// Reuse accessors across volleys. Save rows and event consumers still see
// enumerable own fields, but we don't allocate 14 closures per shot. Check the
// actual occupant on each access so a held view can't write to a recycled row.
const dataSlots = new WeakMap();
function boltField(column, data = false) {
  return {
    enumerable: true, configurable: true,
    get() {
      const slot = data ? dataSlots.get(this) : this._slot;
      const owner = store.entities[slot];
      return (data ? owner?.data : owner) === this ? store[column][slot] : 0;
    },
    set(value) {
      const slot = data ? dataSlots.get(this) : this._slot;
      const owner = store.entities[slot];
      if ((data ? owner?.data : owner) === this) store[column][slot] = value;
    },
  };
}
const dataFields = { damage: boltField('damage', true), ownerId: boltField('owner', true) };
const boltFields = {
  team: boltField('team'), ownerId: boltField('owner'), flags: boltField('flags'),
  ttl: boltField('life'), radius: boltField('radius'),
};

// Ordinary gunfire has no rigid body, ship systems, attachments or transform
// table slot. Keep only a view for the ordered world index, fields, attack
// listeners and saves. Its world-space vectors also retain the final pose
// after a row is freed. Local f32 flight still has one owner below.
export function makeGunBoltView(spec, id) {
  const pos = new SimVector3().copy(spec.pos);
  return {
    id, type: 'projectile', alive: true,
    pos, prevPos: pos.clone(), vel: new SimVector3().copy(spec.vel),
    rot: spec.rot, prevRot: spec.rot, angVel: 0,
    bank: 0, prevBank: 0, pitch: 0, prevPitch: 0,
    mass: spec.mass, hull: 1, hullMax: 1, collides: true, collisionMask: DEFAULT_MASK.projectile,
    team: spec.team, ownerId: spec.ownerId, factionId: spec.factionId,
    flags: { boosting: false, docked: false, invuln: false, noInterp: false },
    ttl: spec.ttl, radius: spec.radius, data: spec.data,
  };
}

export function bindBoltColumns(entity, tick = 0) {
  if (entity.type !== 'projectile' || entity.data?.kind !== 'bullet') return;
  const life = entity.ttl, radius = entity.radius;
  const slot = store.alloc(entity);
  store.columnBound[slot] = true; store.boundCount++;
  store.life[slot] = life; store.radius[slot] = radius; store.spawnTick[slot] = tick;
  store.damage[slot] = entity.data.damage || 0;
  store.team[slot] = entity.team; store.owner[slot] = entity.ownerId; store.flags[slot] = entity.flags;
  dataSlots.set(entity.data, slot);
  Object.defineProperties(entity.data, dataFields);
  if (Object.hasOwn(entity, 'team') && Object.hasOwn(entity, 'ownerId') && Object.hasOwn(entity, 'flags')) {
    Object.defineProperties(entity, boltFields);
  } else {
    for (const key in boltFields) {
      if (key === 'ttl' || key === 'radius' || Object.hasOwn(entity, key)) Object.defineProperty(entity, key, boltFields[key]);
    }
  }
}

// Volley siblings share a lineage budget. Keep each sibling's slot in sync so retiring
// any one bolt does not retire the budget still used by the others.
const attackGroups = new WeakMap();
const boltAttackGroups = new WeakMap();
export function bindBoltAttackRuntime(entity, runtime) {
  const slot = entity?._slot;
  if (!runtime?.remaining || !store.columnBound[slot] || store.entities[slot] !== entity) return;
  let group = attackGroups.get(runtime);
  if (!group) {
    const remaining = runtime.remaining;
    group = { members: new Set(), values: { pierceLeft: remaining.pierces, bounceLeft: remaining.bounces } };
    attackGroups.set(runtime, group);
    for (const [property, column] of [['pierces', 'pierceLeft'], ['bounces', 'bounceLeft']]) {
      Object.defineProperty(remaining, property, {
        enumerable: true, configurable: true,
        get() {
          return group.values[column];
        },
        set(value) {
          group.values[column] = value;
          for (const bolt of group.members) store[column][bolt._slot] = value;
        },
      });
    }
  }
  group.members.add(entity); boltAttackGroups.set(entity, group);
  store.pierceLeft[slot] = group.values.pierceLeft; store.bounceLeft[slot] = group.values.bounceLeft;
}

export function projectileDamage(entity) {
  const slot = store.boundSlot(entity);
  return slot >= 0 ? store.damage[slot] : entity?.data?.damage;
}

export function freeProjectileSlot(entity) {
  const group = boltAttackGroups.get(entity);
  if (group) { group.members.delete(entity); boltAttackGroups.delete(entity); }
  const slot = entity._slot;
  if (store.entities[slot] === entity) store.free(slot);
}

export function projectileRadius(entity) {
  const slot = store.boundSlot(entity);
  return slot >= 0 ? store.radius[slot] : entity.radius;
}

/** Fly the live projectile list in persistent slots, publishing the result to each entity. */
export function flyProjectiles(list, ctx) {
  const { steps, substeps, h, ox, oz } = ctx;
  // Bound bullets are freed at despawn. Only legacy bodies can disappear from the index
  // without releasing their slots. Do not run two extra passes over an all-bullet fight.
  const seen = ++store.epoch;
  store.ox = ox; store.oz = oz;
  if (store.high > store.boundCount + store.freeCount) {
    for (const e of list) {
      const slot = e._slot;
      if (e.alive && e.type === 'projectile' && e.physicsBody !== false && e.vel && store.entities[slot] === e) store.seen[slot] = seen;
    }
    for (let i = store.high - 1; i >= 0; i--) {
      if (store.entities[i] && store.seen[i] !== seen && !store.columnBound[i]) store.free(i);
    }
  }
  store.ensureColumns(store.high);
  for (const e of list) {
    if (!e.alive || e.type !== 'projectile' || e.physicsBody === false || !e.vel) continue;
    const pos = e.pos, vel = e.vel;
    const lx = (+pos.x || 0) - ox, lz = (+pos.z || 0) - oz;
    let slot = e._slot;
    let rebuild = slot === undefined || store.entities[slot] !== e;
    if (rebuild) slot = store.alloc(e);
    else if (!store.flightReady[slot]) rebuild = true;
    else {
      const dx = lx - store.x[slot], dz = lz - store.z[slot];
      rebuild = dx * dx + dz * dz > GHOST_RESYNC_EPS2;
    }
    if (store.columnBound[slot]) {
      // Store the beginning of the world-space segment before the local f32 kernel runs.
      // An authored displacement since the previous fixed tick belongs to the same sweep.
      const previous = e.prevPos;
      store.startX[slot] = Number.isFinite(previous?.x) ? previous.x : pos.x;
      store.startZ[slot] = Number.isFinite(previous?.z) ? previous.z : pos.z;
      store.segmentFraction[slot] = 1;
      store.seen[slot] = seen;
    }
    if (rebuild) {
      store.flightReady[slot] = true;
      store.x[slot] = fr(lx); store.z[slot] = fr(lz);
      store.vx[slot] = fr(+vel.x || 0); store.vz[slot] = fr(+vel.z || 0);
      store.rot[slot] = quantizedYaw(Number.isFinite(e.rot) ? e.rot : 0);
    } else if (e.data && e.data.kind === 'missile') {
      const gx = +vel.x || 0, gz = +vel.z || 0;
      if ((store.vx[slot] - gx) ** 2 + (store.vz[slot] - gz) ** 2 > 1e-6) {
        store.vx[slot] = fr(gx); store.vz[slot] = fr(gz);
      }
    }
    const command = ctx.consumeCommand(e);
    if (command && command.impulses && command.impulses.length) {
      const invMass = fr(1 / fr(ctx.massOf(e)));
      for (const impulse of command.impulses) {
        store.vx[slot] = fr(store.vx[slot] + fr(fr(+impulse.x || 0) * invMass));
        store.vz[slot] = fr(store.vz[slot] + fr(fr(+impulse.z || 0) * invMass));
      }
    }
    const cont = ctx.consumeContinuation(e);
    if (cont) {
      store.x[slot] = fr(lx); store.z[slot] = fr(lz);
      store.vx[slot] = fr(+cont.velocity.x || 0); store.vz[slot] = fr(+cont.velocity.z || 0);
      store.rot[slot] = quantizedYaw(wrapAngle(cont.yaw));
    }
  }
  if (!store.high) return;
  if (store.lane) store.lane.run(store.high, steps, substeps, h);
  else (ctx.fly || flyBatch)(store.x, store.z, store.vx, store.vz, store.high, steps, substeps, h);
  for (const e of list) {
    if (!e.alive || e.type !== 'projectile' || e.physicsBody === false || !e.vel) continue;
    const slot = e._slot;
    e.pos.x = store.x[slot] + ox; e.pos.z = store.z[slot] + oz;
    e.vel.x = store.vx[slot]; e.vel.z = store.vz[slot]; e.rot = store.rot[slot];
  }
}
