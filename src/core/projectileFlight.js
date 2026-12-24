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

// Each live simulation world owns one ProjectileStore. Resolve it from the
// state at every seam instead of sharing one module-level set of columns.
const worldStores = new WeakMap();
export function projectileStoreFor(state) {
  if (!state || (typeof state !== 'object' && typeof state !== 'function')) return null;
  let store = worldStores.get(state);
  if (!store) {
    store = new ProjectileStore();
    worldStores.set(state, store);
  }
  return store;
}

// Standalone readers can run without a core to publish admissions. Only
// those worlds import the available live order at a read boundary.
export function orderedProjectileStoreFor(state) {
  const store = projectileStoreFor(state);
  if (!store.adopted) {
    const index = state.entityIndex;
    const projectiles = index?.ready === true ? index.projectiles : null;
    store.restore(projectiles ?? state.entities?.values?.() ?? state.entityList);
  }
  return store;
}

// Bound runtimes destroy core before disposing the simulation. Standalone
// hosts dispose directly. Both paths must give up the same native lane once.
export function releaseProjectileStore(state) {
  const store = worldStores.get(state);
  if (!store) return;
  for (let i = store.high - 1; i >= 0; --i) {
    const entity = store.entities[i];
    if (entity) freeProjectileSlot(entity, store);
  }
  store.unbound.clear();
  store.restore([], true);
  store.release();
  worldStores.delete(state);
}

// Rebuild the store's ordered span from the world's live order at hydrate,
// index reconcile or save restore. Core worlds adopt the span here.
export function restoreProjectileStore(state, ordered) {
  const store = projectileStoreFor(state);
  store.restore(ordered, true);
  return store;
}

// Bound bolts and their data objects remember the owning store in WeakMaps, so
// the reference is never an enumerable property a save or JSON clone can carry.
const boltStores = new WeakMap();
const dataStores = new WeakMap();
const dataSlots = new WeakMap();
export function projectileStoreOf(entity) {
  return (entity && boltStores.get(entity)) || null;
}

// True only for a live store row owned by this module: the plain-bullet lane
// core's index and the activity owner specialise on. A caller that hands a
// shot a body, a new kind or a recycled row stops matching, so the generic
// paths take it from there.
export function isPlainBoundBullet(entity) {
  const store = entity && boltStores.get(entity);
  return !!store && store.isBoundPlainBullet(entity);
}

// A contact authorizes synchronous continuation only in its issuing world.
// A delayed receipt must not retain the store or carry authority through a clone.
const HIT_BOLT_STORE = Symbol('projectileStore');
export function stampHitBolt(bolt, store) {
  if (store) Object.defineProperty(bolt, HIT_BOLT_STORE, { value: store.contactKey });
  return bolt;
}

// Special ordnance and authored contacts without a flight row still use
// their entity. A stale world or slot reference can never fall back to a
// recycled id. Check the world identity before dereferencing the row.
export function projectileAtContact(state, hit) {
  const ref = hit?.bolt;
  if (ref?.slot >= 0 || ref?.[HIT_BOLT_STORE]) {
    const store = worldStores.get(state);
    if (!store || ref[HIT_BOLT_STORE] !== store.contactKey) return null;
    if (ref.slot >= 0) return store.resolve(ref.slot, ref.generation, hit.projectileId);
  }
  const bolt = state?.entities?.get(hit?.projectileId);
  return !ref || ref.life == null || bolt?.occupantGeneration === ref.life ? bolt : null;
}

// Reuse accessors across volleys. Save rows and event consumers still see
// enumerable own fields, but we don't allocate 14 closures per shot. Check the
// actual occupant on each access so a held view can't write to a recycled row.
function boltField(column, data = false) {
  return {
    enumerable: true, configurable: true,
    get() {
      const store = data ? dataStores.get(this) : boltStores.get(this);
      if (!store) return 0;
      const slot = data ? dataSlots.get(this) : this._slot;
      if (slot == null) return 0;
      const owner = store.entities[slot];
      return (data ? owner?.data : owner) === this ? store[column][slot] : 0;
    },
    set(value) {
      const store = data ? dataStores.get(this) : boltStores.get(this);
      if (!store) return;
      const slot = data ? dataSlots.get(this) : this._slot;
      if (slot == null) return;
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
export function makeGunBoltView(spec, id, bindOnPublish = false) {
  const pos = new SimVector3().copy(spec.pos);
  // Core stamps the life before admitting the row. Install column accessors
  // directly there to avoid converting own data fields to getters.
  const bolt = {
    id, type: 'projectile', alive: true,
    pos, prevPos: pos.clone(), vel: new SimVector3().copy(spec.vel),
    rot: spec.rot, prevRot: spec.rot, angVel: 0,
    bank: 0, prevBank: 0, pitch: 0, prevPitch: 0,
    mass: spec.mass, hull: 1, hullMax: 1, collides: true, collisionMask: DEFAULT_MASK.projectile,
    factionId: spec.factionId, data: spec.data,
  };
  if (!bindOnPublish || spec.data?.kind !== 'bullet') {
    bolt.team = spec.team;
    bolt.ownerId = spec.ownerId;
    bolt.flags = gunFlags();
    bolt.ttl = spec.ttl;
    bolt.radius = spec.radius;
  }
  return bolt;
}

function gunFlags() {
  return { boosting: false, docked: false, invuln: false, noInterp: false };
}

export function bindBoltColumns(entity, tick = 0, store = null, gun = null) {
  if (entity.type !== 'projectile') return;
  const bullet = entity.data?.kind === 'bullet';
  store ||= boltStores.get(entity) || null;
  if (!store) {
    if (!bullet) return;
    throw new Error('bindBoltColumns requires an owning ProjectileStore');
  }
  if (!bullet) { store.admit(entity); return; }
  const source = gun || entity;
  const life = source.ttl, radius = source.radius;
  const slot = store.alloc(entity);
  store.columnBound[slot] = true; store.boundCount++;
  store.life[slot] = life; store.radius[slot] = radius; store.spawnTick[slot] = tick;
  store.damage[slot] = entity.data.damage || 0;
  store.team[slot] = source.team; store.owner[slot] = source.ownerId;
  store.flags[slot] = gun ? gunFlags() : entity.flags;
  boltStores.set(entity, store);
  dataStores.set(entity.data, store);
  dataSlots.set(entity.data, slot);
  Object.defineProperties(entity.data, dataFields);
  if (gun || (Object.hasOwn(entity, 'team') && Object.hasOwn(entity, 'ownerId') && Object.hasOwn(entity, 'flags'))) {
    Object.defineProperties(entity, boltFields);
  } else {
    for (const key in boltFields) {
      if (key === 'ttl' || key === 'radius' || Object.hasOwn(entity, key)) Object.defineProperty(entity, key, boltFields[key]);
    }
  }
  store.admit(entity);
}

// Volley siblings share a lineage budget. Keep each sibling's slot in sync so retiring
// any one bolt does not retire the budget still used by the others. Groups and
// their column writes are scoped to the store that owns the bolt.
export function bindBoltAttackRuntime(entity, runtime, store = null) {
  const slot = entity?._slot;
  const owner = store || boltStores.get(entity);
  if (!owner || !runtime?.remaining || !owner.columnBound[slot] || owner.entities[slot] !== entity) return;
  let group = owner.attackGroups.get(runtime);
  if (!group) {
    const remaining = runtime.remaining;
    group = { members: new Set(), values: { pierceLeft: remaining.pierces, bounceLeft: remaining.bounces } };
    owner.attackGroups.set(runtime, group);
    for (const [property, column] of [['pierces', 'pierceLeft'], ['bounces', 'bounceLeft']]) {
      Object.defineProperty(remaining, property, {
        enumerable: true, configurable: true,
        get() {
          return group.values[column];
        },
        set(value) {
          group.values[column] = value;
          for (const bolt of group.members) {
            const memberSlot = bolt?._slot;
            if (memberSlot != null && owner.entities[memberSlot] === bolt) owner[column][memberSlot] = value;
          }
        },
      });
    }
  }
  group.members.add(entity); owner.boltAttackGroups.set(entity, group);
  owner.pierceLeft[slot] = group.values.pierceLeft; owner.bounceLeft[slot] = group.values.bounceLeft;
}

export function projectileDamage(entity) {
  const store = boltStores.get(entity);
  const slot = store ? store.boundSlot(entity) : -1;
  return slot >= 0 ? store.damage[slot] : entity?.data?.damage;
}

export function freeProjectileSlot(entity, store = null) {
  const owner = boltStores.get(entity);
  if (owner && store && owner !== store) return;
  if (!owner) {
    // Interactive missiles have no column-bound slot but still leave the
    // ordered active span when the world retires them.
    if (store && entity?.type === 'projectile') store.retire(entity);
    return;
  }
  owner.retire(entity);
  const group = owner.boltAttackGroups.get(entity);
  if (group) { group.members.delete(entity); owner.boltAttackGroups.delete(entity); }
  const slot = entity?._slot;
  if (slot != null && owner.entities[slot] === entity) owner.free(slot);
  boltStores.delete(entity);
  const data = entity?.data;
  if (data && dataStores.get(data) === owner) { dataStores.delete(data); dataSlots.delete(data); }
}

export function projectileRadius(entity) {
  const store = boltStores.get(entity);
  const slot = store ? store.boundSlot(entity) : -1;
  return slot >= 0 ? store.radius[slot] : entity.radius;
}

function resolveFlightStore(list, ctx) {
  if (ctx.store) return ctx.store;
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e && e.type === 'projectile') {
        const owner = boltStores.get(e);
        if (owner) return (ctx.store = owner);
      }
    }
  }
  return (ctx.store = new ProjectileStore());
}

// Standalone harnesses can hold rows without ever admitting to the active span.
// Core worlds are adopted and always walk the sparse active sequence instead.
function cleanupUnboundFlightRows(store, ctx) {
  if (!store.unbound.size) return;
  const state = ctx.state || null;
  for (const gone of store.unbound) {
    const slot = gone && gone._slot;
    if (!gone || slot == null || store.entities[slot] !== gone || store.columnBound[slot]) {
      store.unbound.delete(gone);
      continue;
    }
    const live = gone.alive !== false && gone.type === 'projectile'
      && gone.physicsBody !== false && gone.vel != null
      && (!state || !state.entities || typeof state.entities.get !== 'function'
        || state.entities.get(gone.id) === gone);
    if (live) continue;
    store.free(slot);
    // A live body with physics disabled still owns a visible streak.
    if (gone.alive === false || (gone.physicsBody !== false && gone.vel)) store.retire(gone);
    if (boltStores.get(gone) === store) boltStores.delete(gone);
  }
}

/** Fly the live ordered projectile span and publish the result to each entity. */
export function flyProjectiles(list, ctx) {
  const store = resolveFlightStore(list, ctx);
  const { steps, substeps, h, ox, oz, inputs } = ctx;
  // Bound bullets are freed at despawn. Only legacy special ordnance can vanish
  // without releasing its row, so clean only the tracked unbound set.
  const seen = ++store.epoch;
  store.ox = ox; store.oz = oz;
  cleanupUnboundFlightRows(store, ctx);
  const lane = Array.isArray(list) ? list : null;
  const useOrdered = store.adopted && !(store.active.length === 0 && lane && lane.length > 0);
  // The owned inbox and the numeric kernel never replace a projectile.
  // A callback, custom kernel or excluded ordnance keeps the validating walk.
  let preparedSpan = useOrdered && inputs && !ctx.fly;
  const prepare = (e, boundSlot) => {
    if (!e || !e.alive || e.type !== 'projectile' || e.physicsBody === false || !e.vel) {
      preparedSpan = false;
      return;
    }
    const pos = e.pos, vel = e.vel;
    const lx = (+pos.x || 0) - ox, lz = (+pos.z || 0) - oz;
    let slot = boundSlot >= 0 ? boundSlot : e._slot;
    let rebuild = slot == null || store.entities[slot] !== e;
    if (rebuild) {
      slot = store.alloc(e);
      boltStores.set(e, store);
      if (!store.columnBound[slot]) store.unbound.add(e);
    }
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
    const command = inputs ? ctx.consumeCommand(e, inputs) : ctx.consumeCommand(e);
    const cont = inputs ? inputs.continuation : ctx.consumeContinuation(e);
    if (cont) {
      store.x[slot] = fr(lx); store.z[slot] = fr(lz);
      store.vx[slot] = fr(+cont.velocity.x || 0); store.vz[slot] = fr(+cont.velocity.z || 0);
      store.rot[slot] = quantizedYaw(wrapAngle(cont.yaw));
    } else if (command?.impulses?.length) {
      // A continuation supersedes queued pushes. Only credit a redirect that
      // reached the actual f32 flight columns before collision resolution.
      const invMass = fr(1 / fr(ctx.massOf(e)));
      for (const impulse of command.impulses) {
        const x = store.vx[slot], z = store.vz[slot];
        store.vx[slot] = fr(x + fr(fr(+impulse.x || 0) * invMass));
        store.vz[slot] = fr(z + fr(fr(+impulse.z || 0) * invMass));
        if (e.data?.stuntProjectile && ctx.observeImpulse) {
          preparedSpan = false;
          ctx.observeImpulse(e, { x, z }, { x: store.vx[slot], z: store.vz[slot] },
            impulse.provenance, impulse.tick ?? ctx.state.tick, impulse.kind, ctx.state);
        }
      }
    }
  };
  if (useOrdered) store.visitOrdered(prepare);
  else if (lane) for (const e of lane) prepare(e, -1);
  if (!store.high) return;
  store.ensureColumns(store.high);
  if (store.lane) store.lane.run(store.high, steps, substeps, h);
  else (ctx.fly || flyBatch)(store.x, store.z, store.vx, store.vz, store.high, steps, substeps, h);
  if (preparedSpan) {
    // The first visit already checked life and slot ownership in spawn order.
    // Its final compaction can remove tombstones but never reorder survivors.
    for (const e of store.active) if (e) publishFlight(store, e, e._slot, ox, oz);
    return;
  }
  const writeBack = (e, boundSlot) => {
    if (!e || !e.alive || e.type !== 'projectile' || e.physicsBody === false || !e.vel) return;
    const slot = boundSlot >= 0 ? boundSlot : e._slot;
    if (slot == null || store.entities[slot] !== e) return;
    publishFlight(store, e, slot, ox, oz);
  };
  if (useOrdered) store.visitOrdered(writeBack);
  else if (lane) for (const e of lane) writeBack(e, -1);
}

function publishFlight(store, e, slot, ox, oz) {
  e.pos.x = store.x[slot] + ox; e.pos.z = store.z[slot] + oz;
  e.vel.x = store.vx[slot]; e.vel.z = store.vz[slot]; e.rot = store.rot[slot];
}
