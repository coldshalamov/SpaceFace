// The haul: dead ships stick to the body on the pilot's Rope (Swarm only).
//
// It is ONE physical body, with no springs and no joints between its parts. The core (whatever the
// Rope holds) keeps its native body and gains one round collider for each wreck aboard. A wreck
// aboard keeps its entity and its picture and has no body of its own: this system writes its pose
// from the core's after every step.
//
// Two ways in, one function (`_stick`): a ship the haul broke, and a loose wreck it touches. Two ways
// out: the end of the Rope puts every wreck down where it is, and meeting a wall, a machine, a boss or
// a ship too big to break knocks the outermost off (`_shed`). From round HAUL.lostFromRound a wall or
// a machine takes those for good.
//
// This is the only writer of `state.haul`, which is never saved, hashed or sent to the page, and of
// the body, collider and clock of everything aboard. Bodies change in `update`, after the solver.
// The one exception is a ship broken this step: its wreck gives up its body inside `wreck:settled`,
// or the haul would smash it on the next step.
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { worldPointToEntityLocal } from '../combat/geometry.js';
import {
  canBeHauled, clearHaulStamp, haulMaySeat, haulObstacle, haulVelocityAsked, noteHaulLeft, readHaulStamp,
  stampHaulWreck, weighHaul,
} from '../combat/haulState.js';
import { getCombatKernel } from '../combat/kernel.js';
import { refreshEntityPhysicsIndex } from '../core/coreSystem.js';
import { consumePhysicsCommand, ensurePhysicsBodySpec, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { isSwarmRun } from '../core/runState.js';
import { COLLISION_PROXY_SCHEMA_VERSION } from '../data/collisionProxyManifests.js';
import { HAUL, haulCap, haulFeltMass, haulSeat, haulStrength, haulTouches, haulWordAt } from '../data/haul.js';
import { refreshPhysicsPartition, requestActivityReclassify } from '../world/activityRuntime.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { closingSpeedFromImpact } from './hullFracture.js';

const PUBLISHED = Object.freeze({ physicsPublication: true });
// The core's record is re-made on the step after it is let go. It starts at the ships' height, not
// on the deck, for as long as that can take.
const FREED_TICKS = 2;

// Asked for every loose wreck against every hull aboard, each step.
const REACH = { gap: 0, closing: 0, dt: 0, climbRange: 0 };

const lifeOf = entity => entity.occupantGeneration ?? null;

function living(state, id, generation) {
  const entity = id == null ? null : state.entities.get(id);
  return entity && entity.alive !== false && lifeOf(entity) === generation ? entity : null;
}

/** Tell the solver, the indexes and the activity tiers that this body is not what it was. */
function publish(state, entity) {
  if (entity.physicsBody !== false) ensurePhysicsBodySpec(entity);
  if (!refreshEntityPhysicsIndex(state, entity, entity.occupantGeneration)) return;
  refreshPhysicsPartition(entity);
  requestActivityReclassify(state, entity, PUBLISHED);
}

/** Into the flight plane: no height and no tilt left for the picture to draw. */
function level(entity) {
  if (entity.quat) delete entity.quat;
  entity.pos.y = 0;
  entity.vel.y = 0;
}

/**
 * Stop the clock that would remove this entity and return the seconds it had left, or null. A wreck
 * the arena had marked as surplus goes back to the clock it had before: it is in use now.
 */
function stopClock(state, entity) {
  const data = entity.data;
  if (!data || data.despawnAt == null) return null;
  const surplus = data.despawnAtReason && data.despawnAtReason.at === data.despawnAt ? data.despawnAtReason : null;
  const at = surplus ? surplus.previousAt : data.despawnAt;
  data.despawnAt = null;
  if (surplus) data.despawnAtReason = null;
  return at == null ? null : at - state.simTime;
}

function startClock(state, entity, left) {
  if (left != null && entity.data) entity.data.despawnAt = state.simTime + left;
}

/** The body an entity had before the haul took it, scaled when salvage has made it lighter since. */
function ownBody(entity, saved, share) {
  const revision = Math.max(saved.revision || 0, (entity.physicsBody && entity.physicsBody.revision) || 0) + 1;
  const body = { ...saved, revision };
  if (share !== 1) {
    body.mass = saved.mass * share;
    if (Number.isFinite(saved.inertiaY)) body.inertiaY = saved.inertiaY * share;
  }
  return body;
}

export const haul = {
  id: 'haul',
  name: 'haul',
  // Read live, so a card can widen the reach for one run.
  law: HAUL,

  init(ctx) {
    this.destroy();
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this._clear();
    const on = (name, fn) => { this._unsubs.push(this.bus.on(name, fn)); };
    on('wreck:settled', p => this._onSettled(p));
    on('tether:rebound', p => this._onRebound(p));
    on('physics:impact', p => this._onImpact(p));
    on('haul:machine', p => this._onMachine(p));
    for (const name of ['run:ended', 'sector:enter']) on(name, () => { this._letGo(); this._lost.length = 0; });
    for (const name of ['run:started', 'game:new']) on(name, () => this.newGame());
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._letGo();
    this._clear();
  },

  _clear() {
    // Ships broken this step, whose bodies are already off, waiting for a seat.
    this._waiting = [];
    // Stamped wrecks lying about: the short list a touch looks through.
    this._loose = [];
    this._freed = [];
    // Ships a wall or a machine took, breaking up a moment later.
    this._lost = [];
    this._knock = null;
    this._knockedAt = this._pressedAt = -Infinity;
    this._rebound = null;
    this._proxies = this._proxies || 0;
    this._built = null;
    Object.defineProperty(this.state, 'haul', {
      value: {
        coreId: null, coreGen: null, coreMass: 0, coreBody: null, coreDespawnLeft: null, ships: [], waiting: this._waiting, best: 0,
      },
      configurable: true, writable: true, enumerable: false,
    });
  },

  /** Where a dead ship's wreck stands. The heaviest piece may stick; a haul's own kill climbs on. */
  _onSettled(p) {
    const state = this.state;
    if (!p || p.sticks !== true || !isSwarmRun(state.run)) return;
    let wreck = null;
    for (const id of p.pieceIds) {
      const piece = state.entities.get(id);
      if (piece && piece.alive !== false && !(wreck && wreck.mass >= piece.mass)) wreck = piece;
    }
    if (!wreck) return;
    // A core that died was weighing in as the whole haul. Its wreck counts as the ship it was.
    const was = this._rebound && this._rebound.from === p.victimId ? this._rebound.coreMass : null;
    stampHaulWreck(state, wreck, { mass: was ?? p.mass, victimId: p.victimId });
    if (!this._takeBroken(p, wreck)) this._loose.push(wreck);
  },

  _takeBroken(p, wreck) {
    const state = this.state;
    const line = state.player && state.player.tether;
    if (p.coreId == null || !line || !line.active || line.targetId !== p.coreId) return false;
    const core = living(state, p.coreId, p.coreGen);
    if (!core || !this._mayCarry(core) || wreck === core || (this._rebound && this._rebound.to === wreck.id)) return false;
    if (state.haul.ships.length + this._waiting.length >= haulCap(state) || !haulMaySeat(state, wreck, 0)) return false;
    ensurePhysicsBodySpec(wreck);
    this._waiting.push({ id: wreck.id, gen: lifeOf(wreck), coreId: core.id, mass: readHaulStamp(wreck).mass, body: wreck.physicsBody });
    wreck.physicsBody = false;
    wreck._haul = 'aboard';
    return true;
  },

  /** The Rope moved to another body, usually the wreck of the ship it held. */
  _onRebound(p) {
    const { haul: now, entities, playerId } = this.state;
    if (!p || p.ownerId !== playerId || now.coreId == null || p.previousTargetId !== now.coreId) return;
    const old = entities.get(now.coreId);
    // The remainder was weighed from a core that carried the whole haul's weight.
    this._rebound = {
      from: now.coreId, to: p.targetId, coreMass: now.coreMass,
      share: old && old.mass > 0 ? now.coreMass / old.mass : 1,
    };
  },

  /** Do `id` and `generation` name the body that carries the haul, with something aboard? */
  _carries(id, generation) {
    const now = this.state.haul;
    return id != null && now.coreId === id && now.coreGen === generation && now.ships.length > 0;
  },

  /**
   * What the haul has just met, told while the solver's step is still going out: only remember it. This
   * contact may already have killed a ship on the Rope. Its wreck carries the haul by the time of `_shed`.
   */
  _onImpact(p) {
    const state = this.state;
    const first = p.aId === state.haul.coreId;
    const id = first ? p.aId : p.bId, generation = (first ? p.aGeneration : p.bGeneration) ?? null;
    if (!this._carries(id, generation) || !(closingSpeedFromImpact(p) >= HAUL.knockSpeed)) return;
    const met = state.entities.get(first ? p.bId : p.aId);
    const cause = haulObstacle(state, met, haulStrength(weighHaul(state, id, generation, state.haul.coreMass)));
    if (cause) this._remember(cause, p.pos.x, p.pos.z, met);
  },

  /** A machine's stroke is on the haul. It presses for up to a second, and all of it is one knock. */
  _onMachine(p) {
    const { tick } = this.state;
    if (!this._carries(p.coreId, p.coreGeneration)) return;
    if (this._pressedAt === tick - 1) this._knockedAt = this._pressedAt = tick;
    else if (this._remember('machine', p.x, p.z)) this._pressedAt = tick;
  },

  _remember(cause, x, z, met = null) {
    const { tick } = this.state;
    if (tick - this._knockedAt < HAUL.knockWaitTicks) return false;
    this._knockedAt = tick;
    this._knock = { cause, x, z, byId: met && met.id, byGen: met && lifeOf(met) };
    return true;
  },

  update(dt, state) {
    this._settleFreed(state);
    this._breakLost(state);
    if (!isSwarmRun(state.run)) {
      if (state.haul.coreId != null || this._waiting.length) this._letGo();
      return;
    }
    this._followRope(state);
    this._keepBodies(state);
    this._seatWaiting(state);
    const line = state.player && state.player.tether;
    if (state.haul.coreId != null && !(line && line.active && line.targetId === state.haul.coreId)) this._letGo();
    this._writePoses(state);
    if (this._knock) this._shed(state);
    if (this._touch(dt, state)) this._writePoses(state);
  },

  /** True when wrecks can stick to this body, which the Rope holds. Asked every step. */
  _mayCarry(body) {
    return body.radius > 0 && body.data?.craneHeld !== true && canBeHauled(this.state, body);
  },

  _ropeCore(state) {
    const line = state.player && state.player.tether;
    if (!line || !line.active || line.targetId == null) return null;
    const core = state.entities.get(line.targetId);
    return core && core.alive !== false && this._mayCarry(core) ? core : null;
  },

  // ---- the core -------------------------------------------------------------

  _begin(state, core) {
    const now = state.haul;
    ensurePhysicsBodySpec(core);
    now.coreId = core.id;
    now.coreGen = lifeOf(core);
    now.coreMass = core.mass;
    now.coreBody = core.physicsBody;
    now.coreDespawnLeft = stopClock(state, core);
    core._haul = 'core';
    level(core);
  },

  /** One body for the whole haul: the core's own, with a circle for it and one for each wreck. */
  _rebuildCore(state, core) {
    const now = state.haul;
    const pilotMass = state.entities.get(state.playerId)?.mass || 0;
    const count = now.ships.length;
    const scale = 1 / core.radius;
    const primitives = [{ kind: 'circle', id: 'core', x: 0, z: 0, r: HAUL.coreCollider }];
    let reach = core.radius;
    for (const ship of now.ships) {
      primitives.push({
        kind: 'circle', id: 'ship:' + ship.id, x: ship.x * scale, z: ship.z * scale, r: HAUL.shipCollider * ship.radius * scale,
      });
      reach = Math.max(reach, Math.hypot(ship.x, ship.z) + ship.radius);
    }
    const mass = haulFeltMass(now.coreBody.mass, pilotMass, count);
    this._keepAskedSpeed(state, core, mass);
    core.mass = haulFeltMass(now.coreMass, pilotMass, count);
    core.physicsBody = {
      ...now.coreBody,
      revision: (core.physicsBody.revision || 0) + 1,
      mass,
      inertiaY: 0.5 * mass * reach * reach,
      collisionProxyManifest: {
        schemaVersion: COLLISION_PROXY_SCHEMA_VERSION, id: 'haul:' + core.id + ':' + (++this._proxies), primitives,
      },
    };
    publish(state, core);
    this._built = { body: core.physicsBody, mass: core.mass, reach };
  },

  /**
   * A break this step has already queued the push that gives the haul its speed back, sized for the
   * weight it had then. Top it up for the new weight, or each ship aboard would cost it 3% more.
   */
  _keepAskedSpeed(state, core, mass) {
    const asked = haulVelocityAsked(state, core);
    const grew = mass - core.physicsBody.mass;
    if (!asked || grew === 0) return;
    queuePhysicsImpulse(core, { x: (asked.x - core.vel.x) * grew, y: 0, z: (asked.z - core.vel.z) * grew },
      { tick: state.tick, kind: 'haul_carry', actorId: String(state.playerId) });
  },

  /** Give the core back the body it had before anything stuck to it. */
  _freeCore(state, core, knock = null) {
    const now = state.haul;
    this._keepAskedSpeed(state, core, now.coreBody.mass);
    core.physicsBody = ownBody(core, now.coreBody, 1);
    core.mass = now.coreMass;
    startClock(state, core, now.coreDespawnLeft);
    this._offHaul(state, core, knock);
    core._haulFreed = true;
    this._freed.push({ core, until: state.tick + FREED_TICKS });
    publish(state, core);
  },

  _settleFreed(state) {
    for (let i = this._freed.length - 1; i >= 0; i--) {
      if (state.tick < this._freed[i].until) continue;
      this._freed[i].core._haulFreed = false;
      this._freed.splice(i, 1);
    }
  },

  /** The body on the Rope broke and the Rope kept hold of its wreck: everything aboard moves over. */
  _followRope(state) {
    const hop = this._rebound;
    if (!hop) return;
    this._rebound = null;
    const now = state.haul;
    const old = now.coreId === hop.from ? state.entities.get(hop.from) : null;
    for (const row of this._waiting) if (row.coreId === hop.from) row.coreId = hop.to;
    if (now.coreId !== hop.from) return;
    const next = state.entities.get(hop.to);
    if (!next || next.alive === false || !next.physicsBody) { this._letGo(); return; }
    if (old) this._writePoses(state, old);
    if (old && old.alive !== false && lifeOf(old) === now.coreGen) this._freeCore(state, old);
    else if (hop.share !== 1) {
      next.mass *= hop.share;
      next.physicsBody = ownBody(next, next.physicsBody, hop.share);
    }
    const ships = now.ships;
    now.ships = [];
    this._begin(state, next);
    for (const row of ships) {
      const wreck = living(state, row.id, row.gen);
      if (wreck && wreck !== next) this._seat(state, next, wreck, row);
    }
    this._rebuildCore(state, next);
  },

  /** Drop what died, and take back any body or clock another system has given something aboard. */
  _keepBodies(state) {
    const now = state.haul;
    if (now.coreId == null) return;
    const core = living(state, now.coreId, now.coreGen);
    if (!core) { this._letGo(); return; }
    let changed = core.physicsBody !== this._built.body;
    if (core.mass !== this._built.mass) {
      // Salvage or a shed plate took mass off the core itself.
      const left = Math.max(0.1, now.coreMass + core.mass - this._built.mass);
      now.coreBody = ownBody(core, now.coreBody, left / now.coreMass);
      now.coreMass = left;
      changed = true;
    }
    if (core.data && core.data.despawnAt != null) now.coreDespawnLeft = stopClock(state, core);
    for (let i = now.ships.length - 1; i >= 0; i--) {
      const ship = now.ships[i];
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) { now.ships.splice(i, 1); changed = true; continue; }
      if (wreck.data && wreck.data.despawnAt != null) ship.despawnLeft = stopClock(state, wreck);
      if (wreck.physicsBody !== false || wreck.collides !== false) {
        wreck.physicsBody = false;
        wreck.collides = false;
        consumePhysicsCommand(wreck);
        publish(state, wreck);
      }
    }
    if (changed) this._rebuildCore(state, core);
  },

  // ---- the wrecks -----------------------------------------------------------

  /** Everything a haul broke this step climbs on, or gets its body back. */
  _seatWaiting(state) {
    if (!this._waiting.length) return;
    for (const row of this._waiting) {
      const wreck = living(state, row.id, row.gen);
      if (!wreck) continue;
      const core = state.entities.get(row.coreId);
      const line = state.player && state.player.tether;
      const open = core && core.alive !== false && core.physicsBody && core !== wreck
        && !(line && line.active && line.targetId === wreck.id)
        && (state.haul.coreId == null || state.haul.coreId === core.id);
      if (!open || !this._stick(state, core, wreck, row, true)) {
        wreck.physicsBody = ownBody(wreck, row.body, 1);
        wreck._haul = null;
        publish(state, wreck);
        this._loose.push(wreck);
      }
    }
    this._waiting.length = 0;
  },

  /** A loose wreck the haul, or anything aboard it, touches this step. True when one stuck. */
  _touch(dt, state) {
    const loose = this._loose;
    const core = loose.length ? this._ropeCore(state) : null;
    let stuck = false;
    for (let i = loose.length - 1; i >= 0; i--) {
      const wreck = loose[i];
      const stamp = wreck.alive !== false && state.entities.get(wreck.id) === wreck ? readHaulStamp(wreck) : null;
      if (!stamp || wreck._haul) { loose.splice(i, 1); continue; }
      if (!core || wreck === core || !haulMaySeat(state, wreck, HAUL.looseAgeTicks) || !this._reaches(dt, state, core, wreck)) continue;
      if (!this._stick(state, core, wreck, { mass: stamp.mass, body: wreck.physicsBody }, false)) break;
      loose.splice(i, 1);
      stuck = true;
    }
    return stuck;
  },

  _reaches(dt, state, core, wreck) {
    if (this._touches(dt, core, wreck)) return true;
    if (state.haul.coreId !== core.id) return false;
    for (const ship of state.haul.ships) {
      const hull = state.entities.get(ship.id);
      if (hull && this._touches(dt, hull, wreck)) return true;
    }
    return false;
  },

  _touches(dt, hull, wreck) {
    const x = hull.pos.x - wreck.pos.x, z = hull.pos.z - wreck.pos.z;
    const apart = Math.hypot(x, z);
    REACH.gap = apart - hull.radius - wreck.radius;
    REACH.closing = apart > 0
      ? Math.max(0, ((wreck.vel.x - hull.vel.x) * x + (wreck.vel.z - hull.vel.z) * z) / apart) : 0;
    REACH.dt = dt;
    REACH.climbRange = this.law.climbRange;
    return haulTouches(REACH);
  },

  /** The one way aboard. False when the haul is full. */
  _stick(state, core, wreck, { mass, body }, broken) {
    const now = state.haul;
    if (now.ships.length >= haulCap(state)) return false;
    if (now.coreId == null) this._begin(state, core);
    const hitX = wreck.pos.x - core.pos.x, hitZ = wreck.pos.z - core.pos.z;
    const apart = Math.hypot(hitX, hitZ) || 1;
    const x = wreck.pos.x - hitX / apart * wreck.radius, z = wreck.pos.z - hitZ / apart * wreck.radius;
    const row = {
      id: wreck.id, gen: lifeOf(wreck), mass, body, ownMass: wreck.mass, collides: wreck.collides,
      despawnLeft: stopClock(state, wreck), radius: wreck.radius,
      x: 0, z: 0, turn: 0, fromX: 0, fromZ: 0, fromTurn: 0, seatedTick: 0,
    };
    wreck.physicsBody = false;
    wreck.collides = false;
    wreck._haul = 'aboard';
    wreck.physicsSleeping = false;
    level(wreck);
    // A kick queued for the body it no longer has would fire when it gets one again.
    consumePhysicsCommand(wreck);
    publish(state, wreck);
    const seat = this._seat(state, core, wreck, row);
    this._rebuildCore(state, core);
    const count = now.ships.length;
    now.best = Math.max(now.best, count);
    const bearing = core.rot + seat.angle;
    this.bus.emit('haul:grew', {
      count, coreId: core.id, memberId: wreck.id, x, z, dirX: Math.cos(bearing), dirZ: Math.sin(bearing),
      radius: wreck.radius, lumpRadius: this._built.reach, word: haulWordAt(count),
      victimId: broken ? readHaulStamp(wreck).victimId : null,
    });
    return true;
  },

  /** Give `row` the nearest free place on the side the wreck is on, starting from where it is. */
  _seat(state, core, wreck, row) {
    const from = worldPointToEntityLocal(core, wreck.pos);
    const seat = haulSeat({
      angle: Math.atan2(from.z, from.x), radius: row.radius, coreRadius: core.radius, seats: state.haul.ships,
    });
    row.x = seat.x;
    row.z = seat.z;
    row.fromX = from.x;
    row.fromZ = from.z;
    row.turn = row.fromTurn = wreck.rot - core.rot;
    row.seatedTick = state.tick;
    state.haul.ships.push(row);
    return seat;
  },

  /** Carry every wreck aboard along with the core: the solved pose, and the speed of its own seat. */
  _writePoses(state, core = state.entities.get(state.haul.coreId)) {
    if (!core) return;
    const c = Math.cos(core.rot), s = Math.sin(core.rot);
    for (const ship of state.haul.ships) {
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      const t = Math.min(1, (state.tick - ship.seatedTick) / HAUL.seatEaseTicks);
      const x = ship.fromX + (ship.x - ship.fromX) * t, z = ship.fromZ + (ship.z - ship.fromZ) * t;
      const dx = x * c - z * s, dz = x * s + z * c;
      wreck.pos.x = core.pos.x + dx;
      wreck.pos.y = 0;
      wreck.pos.z = core.pos.z + dz;
      wreck.rot = core.rot + ship.fromTurn + (ship.turn - ship.fromTurn) * t;
      wreck.vel.x = core.vel.x - core.angVel * dz;
      wreck.vel.y = 0;
      wreck.vel.z = core.vel.z + core.angVel * dx;
      wreck.angVel = core.angVel;
    }
  },

  // ---- letting go -----------------------------------------------------------

  /** Put everyone down where they are, each with the speed its place on the haul gave it. */
  _letGo() {
    const state = this.state;
    const now = state.haul;
    for (const row of this._waiting) {
      const wreck = living(state, row.id, row.gen);
      if (!wreck) continue;
      wreck.physicsBody = ownBody(wreck, row.body, 1);
      wreck._haul = null;
      publish(state, wreck);
      this._loose.push(wreck);
    }
    this._waiting.length = 0;
    // F in the step of the knock: the pilot let go, so nothing was knocked off.
    this._knock = null;
    if (now.coreId == null) return;
    const core = living(state, now.coreId, now.coreGen);
    if (core) this._writePoses(state, core);
    let count = 0;
    for (const ship of now.ships) {
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      this._letShipGo(state, wreck, ship);
      count++;
    }
    now.ships = [];
    if (core) this._freeCore(state, core);
    this._forgetCore(state);
    this.bus.emit('haul:dropped', { count });
  },

  _forgetCore(state) {
    const now = state.haul;
    now.coreId = now.coreGen = now.coreBody = now.coreDespawnLeft = null;
    now.coreMass = 0;
    this._built = null;
  },

  /** A knock takes the ships hanging furthest out. The core stays on the Rope with what is left. */
  _shed(state) {
    const knock = this._knock;
    const { cause, x, z } = knock;
    this._knock = null;
    const now = state.haul;
    const core = living(state, now.coreId, now.coreGen);
    if (!core) return;
    const lost = (cause === 'wall' || cause === 'machine') && state.run.wave >= HAUL.lostFromRound;
    let count = 0;
    while (count < HAUL.knockCount && now.ships.length > 0) {
      let far = 0, reach = 0;
      for (let i = 0; i < now.ships.length; i++) {
        const out = Math.hypot(now.ships[i].x, now.ships[i].z);
        // Of two as far out as each other, the one that came aboard last.
        if (out >= reach - 1e-6) { far = i; reach = Math.max(reach, out); }
      }
      const [ship] = now.ships.splice(far, 1);
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      this._letShipGo(state, wreck, ship, knock);
      stampPlayerThrow(state, wreck);
      if (lost) {
        clearHaulStamp(wreck);
        this._lost.push({ id: wreck.id, gen: ship.gen, x: wreck.pos.x, z: wreck.pos.z, radius: wreck.radius, due: state.tick + HAUL.lostTicks });
      }
      count++;
    }
    let lumpRadius = core.radius;
    if (now.ships.length > 0) {
      this._rebuildCore(state, core);
      lumpRadius = this._built.reach;
    } else {
      this._freeCore(state, core, knock);
      this._forgetCore(state);
    }
    this.bus.emit('haul:shed', { count, cause, x, z, lumpRadius });
  },

  /** What a wall or a machine took breaks up. It pays nobody: nothing names the pilot as its cause. */
  _breakLost(state) {
    for (let i = this._lost.length - 1; i >= 0; i--) {
      const row = this._lost[i];
      const wreck = living(state, row.id, row.gen);
      if (wreck) {
        row.x = wreck.pos.x;
        row.z = wreck.pos.z;
        if (state.tick < row.due) continue;
      }
      this._lost.splice(i, 1);
      if (wreck) {
        const packet = scalarHitToDamagePacket({
          damage: Math.max(0, wreck.hull || 0) + Math.max(0, wreck.shield || 0) + Math.max(0, wreck.armorHp || 0) + 1,
          damageType: 'kinetic', pos: { x: row.x, z: row.z }, shieldBypass: 1, subsystemShare: 0, source: { kind: 'haul_lost' },
        });
        packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true, structuralHull: true };
        getCombatKernel(this.ctx).routeDamage({ attackerId: null, targetId: wreck.id, packet, origin: { kind: 'haul_lost', id: 'haul_lost' } });
      }
      this.bus.emit('haul:lost', { x: row.x, z: row.z, radius: row.radius });
    }
  },

  _letShipGo(state, wreck, ship, knock = null) {
    consumePhysicsCommand(wreck);
    wreck.physicsBody = ownBody(wreck, ship.body, ship.ownMass > 0 ? wreck.mass / ship.ownMass : 1);
    wreck.collides = ship.collides;
    startClock(state, wreck, ship.despawnLeft);
    this._offHaul(state, wreck, knock);
    publish(state, wreck);
  },

  /** Out of the haul, carrier or carried. A dead ship's wreck may stick again when its wait is over. */
  _offHaul(state, body, knock) {
    body._haul = null;
    noteHaulLeft(state, body, knock);
    if (!readHaulStamp(body)) return;
    // A core let go on the step it began has not left the list yet.
    if (!this._loose.includes(body)) this._loose.push(body);
  },
};
