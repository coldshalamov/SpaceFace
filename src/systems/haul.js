// The haul: dead ships stick to the body on the pilot's Rope, and letting go throws the lot. Swarm and
// Adventure share all of it. Adventure says none of the words, and there docking sells the dead ships.
//
// It is ONE physical body, with no springs and no joints between its parts. The core (whatever the
// Rope holds) keeps its native body and gains one round collider for each wreck aboard. A wreck
// aboard keeps its entity and its picture and has no body of its own: this system writes its pose
// from the core's after every step.
//
// Two ways in, one function (`_stick`): a ship the haul broke, and a loose wreck it touches. Three ways
// out. The pilot lets go: the lump flies on as one body (`_launch`) until it bursts (`_burst`), or until
// the Rope catches it again (`_catch`). The Rope ends in any other way: every wreck is put down where it
// is. And meeting a wall, a machine, a boss or a ship too big to break knocks the outermost off a haul on
// the Rope (`_shed`). From round HAUL.lostFromRound a wall or a machine takes those for good. The next round
// is not a way out: the Rope holds on through it (`_onSwarmRoundBoundary` in tetherGameplay.js).
//
// This is the only writer of `state.haul` (on the Rope) and `state.haulFlying` (in the air, else null),
// which are never saved, hashed or sent to the page, and of the body, collider and clock of everything
// aboard. Contacts and kills are only noted when they are heard. Bodies change in `update`, after the
// solver and after the Rope. The one exception is a ship broken this step: its wreck gives up its body
// inside `wreck:settled`, or the haul would smash it on the next step.
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { worldPointToEntityLocal } from '../combat/geometry.js';
import {
  canBeHauled, clearHaulStamp, haulCarriedBy, haulClimbRange, haulForSale, haulMaySeat, haulObstacle, haulStrengthNow, haulVelocityAsked,
  haulVelocityBefore, noteHaulLeft, ownBody, readHaulHit, readHaulStamp, shareHaulScrap, stampHaulWreck, weighHaul,
} from '../combat/haulState.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { getCombatKernel } from '../combat/kernel.js';
import { spendPloughCarry } from '../combat/ploughFlight.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import { sweepCollisionProxyInto } from '../core/collisionProxySweep.js';
import { refreshEntityPhysicsIndex } from '../core/entityIndex.js';
import { consumePhysicsCommand, ensurePhysicsBodySpec, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { isSwarmRun } from '../core/runState.js';
import { COLLISION_PROXY_SCHEMA_VERSION, resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { GRAVITY_CORE, HAZARD_TOTEM_TAG, gravityLoad } from '../data/hazardTotems.js';
import {
  HAUL, haulBurstAim, haulCap, haulFeltMass, haulKnockTakes, haulLeavesGlass, haulMeets, haulOffGlass, haulSale,
  haulSaleLine, haulSeat, haulTouches, haulWordAt, haulWordFor,
} from '../data/haul.js';
import { MODULE_BY_ID } from '../data/modules.js';
import { refreshPhysicsPartition, requestActivityReclassify } from '../world/activityAdmission.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { isPlayerWanted } from './heat.js';
import { isLagrangeRide } from './lagrangeCrucible.js';
import { closingSpeedFromImpact } from './hullFracture.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { stationShopOffer } from './ships.js';

const PUBLISHED = Object.freeze({ physicsPublication: true });
// What comes off a haul gets a body of its own on the next step. It starts at the ships' height and flies
// level while it is fast enough (flyLevelOnRelease), for as long as making that body can take.
const FREED_TICKS = 2;

// Asked for every loose wreck against every hull aboard, each step.
const REACH = { gap: 0, closing: 0, dt: 0, climbRange: 0 };
const FOES = [];
// A piece of the way of one circle of a throw past one enemy, and where it meets his hull.
const FROM = { x: 0, z: 0 }, TO = { x: 0, z: 0 }, MET = { hit: false, t: 0, x: 0, z: 0, nx: 0, nz: 0 };
const LOOK_S = HAUL.fuseTicks / 60;
// A ship with no measured hull is as round as its radius.
const ROUND = Object.freeze({ id: 'haul:round', primitives: Object.freeze([Object.freeze({ kind: 'circle', id: 'hull', x: 0, z: 0, r: 1 })]) });

const lifeOf = entity => entity.occupantGeneration ?? null;
const gravityCore = core => core?.data?.[HAZARD_TOTEM_TAG] === GRAVITY_CORE.id;

/** Bend loose hulls toward the moving core. The solver still owns the trip, including any walls in the way. */
function gatherWreck(dt, state, core, wreck, load) {
  const pull = GRAVITY_CORE.gather;
  const x = core.pos.x - wreck.pos.x, z = core.pos.z - wreck.pos.z;
  const distance = Math.hypot(x, z);
  if (distance > pull.reachWu || distance === 0) return;
  const vx = core.vel.x - wreck.vel.x + pull.speed * x / distance;
  const vz = core.vel.z - wreck.vel.z + pull.speed * z / distance;
  const step = dt * pull.acceleration * (1 + load * pull.pullBonus);
  const push = wreck.physicsBody.mass * Math.min(1, step / Math.max(1, Math.hypot(vx, vz)));
  queuePhysicsImpulse(wreck, { x: vx * push, y: 0, z: vz * push },
    { tick: state.tick, kind: 'hazard_pull', actorId: core.id, tag: 'hazard_pull' });
}

// The first thing worth buying with what a haul pays, and where it is on the rack.
const FIRST_BUY = MODULE_BY_ID.get('mod_veil_step');

/**
 * Nothing carries anything. `coreMass`, `coreBody` and `coreDespawnLeft` are what the carrier had before.
 * `shape` is the collider of the whole and how far out it goes, `built` the body and mass last given to it,
 * and `hit` the first hard thing it met in a step.
 */
const noHaul = () => ({
  coreId: null, coreGen: null, coreMass: 0, coreBody: null, coreDespawnLeft: null, ships: [], shape: null, built: null, hit: null,
});

function living(state, id, generation) {
  const entity = id == null ? null : state.entities.get(id);
  return entity && entity.alive !== false && lifeOf(entity) === generation ? entity : null;
}

/** Every living enemy ship, in the order the world keeps them. Read it before it is asked for again. */
function enemies(state) {
  const team = state.entities.get(state.playerId)?.team ?? 0;
  FOES.length = 0;
  for (const kind of ['ships', 'drones']) {
    const list = indexedTypeScan(state, kind);
    for (let i = 0; i < list.length; i++) {
      const ship = list[i];
      if (ship && ship.alive !== false && ship.id !== state.playerId && ship._haul == null && isHostileToPlayer(ship, team, state)) FOES.push(ship);
    }
  }
  return FOES;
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
  if (entity.quat) entity.quat = undefined;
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
    on('entity:killed', p => this._onKilled(p));
    on('telekinesis:haulThrown', p => {
      const flying = this.state.haulFlying;
      if (p && flying && flying.coreId === p.coreId && flying.coreGen === p.coreGeneration) {
        flying.launchTick = this.state.tick;
      }
    });
    // The pilot's own release. A new round cutting the Rope is not one, and neither is a snapped one.
    on('tether:releaseRated', p => {
      this._release = p.deliberate === true && p.roundCut !== true ? { id: p.targetId, gen: p.targetGeneration ?? null } : null;
    });
    on('haul:swallowed', p => this._onSwallowed(p));
    // A save is loaded over the living game: let go of the old bodies before the new ones take their ids.
    for (const name of ['run:ended', 'sector:enter', 'dock:docked', 'save:restoring']) {
      on(name, p => {
        if (name === 'dock:docked') this._sellAtDock(p);
        this._endBoth();
        this._lost.length = 0;
      });
    }
    for (const name of ['run:started', 'game:new']) on(name, () => this.newGame());
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._endBoth();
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
    this._spray = null;
    // Every dead ship that has paid for a throw in this run, as id:generation.
    this._paid = new Set();
    this._knock = null;
    this._knockedAt = this._pressedAt = -Infinity;
    this._rebound = null;
    // The body the pilot let go of since the last update.
    this._release = null;
    this._proxies = this._proxies || 0;
    const hidden = { configurable: true, writable: true, enumerable: false };
    Object.defineProperty(this.state, 'haul', { value: { ...noHaul(), waiting: this._waiting, best: 0 }, ...hidden });
    Object.defineProperty(this.state, 'haulFlying', { value: null, ...hidden });
  },

  /** Where a dead ship's wreck stands. The heaviest piece may stick; a haul's own kill climbs on. */
  _onSettled(p) {
    const state = this.state;
    if (!p || p.sticks !== true) return;
    let wreck = null;
    for (const id of p.pieceIds) {
      const piece = state.entities.get(id);
      if (piece && piece.alive !== false && !(wreck && wreck.mass >= piece.mass)) wreck = piece;
    }
    if (!wreck) return;
    stampHaulWreck(state, wreck, p);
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
    const { haul: now, playerId } = this.state;
    if (!p || p.ownerId !== playerId || now.coreId == null || p.previousTargetId !== now.coreId) return;
    this._rebound = { from: now.coreId, to: p.targetId };
  },

  /** The haul with something aboard that this body carries, on the Rope or in the air, or null. */
  _carriedBy(id, generation) {
    const haul = haulCarriedBy(this.state, id, generation);
    return haul && haul.ships.length > 0 ? haul : null;
  },

  /**
   * What a haul has just met, told while the solver's step is still going out: only remember it. This
   * contact may already have killed a ship that carries one. On the Rope its wreck carries on by the
   * time of `_shed`; in the air the haul bursts on what killed it.
   */
  _onImpact(p) {
    const closing = closingSpeedFromImpact(p);
    if (!(closing >= HAUL.burstMinClosing)) return;
    const { state } = this;
    const first = this._carriedBy(p.aId, p.aGeneration ?? null);
    const haul = first || this._carriedBy(p.bId, p.bGeneration ?? null);
    const met = haul && state.entities.get(first ? p.bId : p.aId);
    if (!met) return;
    const held = haul === state.haul;
    const cause = haulObstacle(state, met, haulStrengthNow(state, weighHaul(state, haul.coreId, haul.coreGen, haul.coreMass, held)));
    // A dead ship is in nobody's way, unless it was this throw that killed it, and by weight alone.
    if (!cause || (cause === 'ship' && met.alive === false && !(haul.broke?.get(met.id) === lifeOf(met)
      && !readHaulHit(state, met.id, met.occupantGeneration)))) return;
    this._noteHit(haul, cause, p.pos.x, p.pos.z, met);
    if (held && closing >= HAUL.knockSpeed) this._remember(cause, p.pos.x, p.pos.z, met);
  },

  /** A machine's stroke is on the haul. It presses for up to a second, and all of it is one knock. */
  _onMachine(p) {
    const { state } = this;
    const haul = this._carriedBy(p.coreId, p.coreGeneration);
    if (!haul) return;
    this._noteHit(haul, 'machine', p.x, p.z);
    if (haul !== state.haul) return;
    if (this._pressedAt === state.tick - 1) this._knockedAt = this._pressedAt = state.tick;
    else if (this._remember('machine', p.x, p.z)) this._pressedAt = state.tick;
  },

  /** Lagrange's star takes all of it, so there is nothing to burst or put down: only the core, for it to eat. */
  _onSwallowed(p) {
    const haul = this._carriedBy(p.coreId, p.coreGeneration);
    if (!haul) return;
    haul.ships.length = 0;
    if (haul === this.state.haulFlying) this._endFlight(this.state);
    else this._letGo();
  },

  /** The first hard thing met in a step is what a haul in the air bursts on, at the speed it came in with. */
  _noteHit(haul, cause, x, z, met = null) {
    const { state } = this;
    if (haul.hit && haul.hit.tick === state.tick) return;
    const into = haulVelocityBefore(state, state.entities.get(haul.coreId), state.tick);
    haul.hit = {
      tick: state.tick, cause, x, z, byId: met && met.id, byGen: met && lifeOf(met), vx: into ? into.x : 0, vz: into ? into.z : 0,
    };
  },

  /** A hostile ship that the haul in the air has broken, by its own rule or by weight alone, while it still stands. */
  _onKilled(p) {
    const { state } = this;
    this._onSprayKill(p);
    const flying = state.haulFlying;
    const victim = flying && p.targetHostileToPlayer === true && state.entities.get(p.id);
    if (!victim || (victim.type !== 'ship' && victim.type !== 'drone')) return;
    const note = readHaulHit(state, victim.id, victim.occupantGeneration);
    if (!(note && note.coreId === flying.coreId && note.coreGen === flying.coreGen)
      && !(p.impactorId === flying.coreId && (p.impactorGeneration ?? null) === flying.coreGen)) return;
    flying.broke.set(victim.id, lifeOf(victim));
  },

  /** The first enemy that a ship of the last burst breaks: that throw hit after all, and is told so once. */
  _onSprayKill(p) {
    const spray = this._spray;
    if (!spray || p.targetHostileToPlayer !== true || spray.ships.get(p.impactorId) !== (p.impactorGeneration ?? null)) return;
    this._spray = null;
    const { state } = this, victim = state.entities.get(p.id);
    if (state.tick > spray.until || !victim) return;
    this.bus.emit('haul:landed', { ...spray.told, x: victim.pos.x, z: victim.pos.z, struck: 1 });
    this._pay(spray.keys, victim.pos.x, victim.pos.z);
  },

  /** A throw hit somebody. Says how many of its dead ships had not paid before; survivalRewards sets the price. */
  _pay(keys, x, z) {
    if (!isSwarmRun(this.state.run)) return;
    const fresh = keys.filter(key => !this._paid.has(key));
    if (fresh.length < HAUL.payFrom) return; // too few stay unpaid, and can be part of a bigger throw
    for (const key of fresh) this._paid.add(key);
    this.bus.emit('haul:paid', { count: fresh.length, x, z });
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
    const release = this._release, now = state.haul;
    this._release = null;
    this._followRope(state);
    if (state.haulFlying) this._fly(state);
    if (now.coreId != null && !this._keepBodies(state, now)) this._letGo();
    this._seatWaiting(state);
    if (now.coreId != null && !this._onRope(state, now)) {
      if (release && release.id === now.coreId && release.gen === now.coreGen && now.ships.length > 0) this._launch(state);
      else this._letGo();
    }
    this._writePoses(state, now);
    if (this._knock) this._shed(state);
    if (this._touch(dt, state)) this._writePoses(state, now);
  },

  /** Does the Rope hold the body that carries this haul? */
  _onRope(state, haul) {
    const line = state.player && state.player.tether;
    return !!(line && line.active && line.targetId === haul.coreId);
  },

  /** True when wrecks can stick to this body, which the Rope holds. Asked every step. */
  _mayCarry(body) {
    const flying = this.state.haulFlying;
    return !(flying && flying.coreId === body.id) && body.radius > 0 && body.data?.craneHeld !== true && !body.data?.burnsThrough
      && canBeHauled(this.state, body);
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
  _rebuildCore(state, haul, core) {
    const scale = 1 / core.radius;
    const primitives = [{ kind: 'circle', id: 'core', x: 0, z: 0, r: HAUL.coreCollider }];
    let reach = core.radius;
    for (const ship of haul.ships) {
      primitives.push({
        kind: 'circle', id: 'ship:' + ship.id, x: ship.x * scale, z: ship.z * scale, r: HAUL.shipCollider * ship.radius * scale,
      });
      reach = Math.max(reach, Math.hypot(ship.x, ship.z) + ship.radius);
    }
    haul.shape = {
      reach,
      manifest: { schemaVersion: COLLISION_PROXY_SCHEMA_VERSION, id: 'haul:' + core.id + ':' + (++this._proxies), primitives },
    };
    this._weigh(state, haul, core);
  },

  /** What that body weighs: on the Rope what the pilot can still swing, in the air all of it. */
  _weigh(state, haul, core) {
    const { coreBody, coreMass, ships, shape: { manifest, reach } } = haul;
    // The field carries its own cargo until F. Neither the tow weight nor the turn changes with a pickup.
    const suspended = haul !== state.haulFlying && gravityCore(core);
    let mass = coreBody.mass, own = coreMass;
    if (haul === state.haulFlying) {
      for (const ship of ships) { mass += ship.body.mass; own += ship.body.mass; }
    } else if (!suspended) {
      const pilotMass = state.entities.get(state.playerId)?.mass || 0;
      mass = haulFeltMass(mass, pilotMass, ships.length);
      own = haulFeltMass(own, pilotMass, ships.length);
    }
    this._keepAskedSpeed(state, core, mass);
    core.mass = own;
    core.physicsBody = {
      ...coreBody, revision: (core.physicsBody.revision || 0) + 1, mass,
      inertiaY: suspended ? coreBody.inertiaY : 0.5 * mass * reach * reach, collisionProxyManifest: manifest,
    };
    publish(state, core);
    haul.built = { body: core.physicsBody, mass: own };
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
  _freeCore(state, haul, core, knock = null) {
    core.physicsBody = ownBody(core, haul.coreBody, 1);
    core.mass = haul.coreMass;
    startClock(state, core, haul.coreDespawnLeft);
    this._offHaul(state, core, knock);
    publish(state, core);
  },

  _settleFreed(state) {
    for (let i = this._freed.length - 1; i >= 0; i--) {
      if (state.tick < this._freed[i].until) continue;
      this._freed[i].body._haulFreed = false;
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
    if (old) this._writePoses(state, now, old);
    if (old && old.alive !== false && lifeOf(old) === now.coreGen) {
      this._keepAskedSpeed(state, old, now.coreBody.mass);
      this._freeCore(state, now, old);
    }
    const ships = now.ships;
    now.ships = [];
    this._begin(state, next);
    for (const row of ships) {
      const wreck = living(state, row.id, row.gen);
      if (wreck && wreck !== next) this._seat(state, next, wreck, row);
    }
    this._rebuildCore(state, now, next);
  },

  /**
   * Drop what died, and take back any body or clock another system has given something aboard. False
   * when the body that carries this haul is gone.
   */
  _keepBodies(state, now) {
    const core = living(state, now.coreId, now.coreGen);
    if (!core) return false;
    let changed = core.physicsBody !== now.built.body;
    if (core.mass !== now.built.mass) {
      // Salvage or a shed plate took mass off the core itself.
      const left = Math.max(0.1, now.coreMass + core.mass - now.built.mass);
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
    if (changed) this._rebuildCore(state, now, core);
    return true;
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
    const core = this._ropeCore(state);
    const gravity = gravityCore(core);
    const load = gravity && loose.length ? gravityLoad(state.haul) : 0;
    let stuck = false;
    for (let i = loose.length - 1; i >= 0; i--) {
      const wreck = loose[i];
      const stamp = wreck.alive !== false && state.entities.get(wreck.id) === wreck ? readHaulStamp(wreck) : null;
      if (!stamp || wreck._haul) { loose.splice(i, 1); continue; }
      if (!core || wreck === core || !haulMaySeat(state, wreck, HAUL.looseAgeTicks)) continue;
      if (!this._reaches(dt, state, core, wreck)) {
        if (gravity && state.haul.ships.length < haulCap(state)) gatherWreck(dt, state, core, wreck, load);
        continue;
      }
      if (!this._stick(state, core, wreck, { mass: stamp.mass, body: wreck.physicsBody }, false)) break;
      loose.splice(i, 1);
      stuck = true;
    }
    // Ship wrecks get first pick. A light fragment contributes only its own surviving mass.
    if (!gravity || !isSwarmRun(state.run) || state.haul.ships.length >= haulCap(state)) return stuck;
    const rows = lightGrabOf(state);
    const piece = rows?.takePieceNear(core.pos, core.radius + HAUL.touchSkin, HAUL.looseMinMass, HAUL.looseAgeTicks);
    if (!piece) return stuck;
    stampHaulWreck(state, piece, { mass: piece.mass, victimId: null });
    if (haulMaySeat(state, piece, 0)
      && this._stick(state, core, piece, { mass: piece.mass, body: piece.physicsBody }, false)) return true;
    clearHaulStamp(piece);
    rows.giveBack(piece.id);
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
    REACH.climbRange = Math.max(this.law.climbRange, haulClimbRange(this.state));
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
    const climb = haulClimbRange(state);
    let gap = apart - core.radius - wreck.radius;
    if (!broken && climb > 0) {
      const c = Math.cos(core.rot), s = Math.sin(core.rot);
      for (const ship of now.ships) {
        const sx = core.pos.x + ship.x * c - ship.z * s;
        const sz = core.pos.z + ship.x * s + ship.z * c;
        gap = Math.min(gap, Math.hypot(wreck.pos.x - sx, wreck.pos.z - sz) - ship.radius - wreck.radius);
      }
    }
    const far = !broken && climb > 0 && gap >= HAUL.magnet.farGap;
    const row = {
      id: wreck.id, gen: lifeOf(wreck), mass, body, ownMass: wreck.mass, collides: wreck.collides,
      despawnLeft: stopClock(state, wreck), radius: wreck.radius,
      x: 0, z: 0, turn: 0, fromX: 0, fromZ: 0, fromTurn: 0, seatedTick: 0,
      easeTicks: far ? HAUL.magnet.easeTicks : HAUL.seatEaseTicks,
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
    this._rebuildCore(state, now, core);
    const count = now.ships.length;
    now.best = Math.max(now.best, count);
    const bearing = core.rot + seat.angle;
    this.bus.emit('haul:grew', {
      count, coreId: core.id, memberId: wreck.id, x, z, dirX: Math.cos(bearing), dirZ: Math.sin(bearing),
      radius: wreck.radius, lumpRadius: now.shape.reach, word: isSwarmRun(state.run) ? haulWordAt(count) : '',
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
  _writePoses(state, haul, core = state.entities.get(haul.coreId)) {
    if (!core) return;
    const c = Math.cos(core.rot), s = Math.sin(core.rot);
    for (const ship of haul.ships) {
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      const t = Math.min(1, (state.tick - ship.seatedTick) / (ship.easeTicks || HAUL.seatEaseTicks));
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

  // ---- the throw ------------------------------------------------------------

  /** The pilot let go: all he gathered flies on as one body, at the speed it has and with its true weight. */
  _launch(state) {
    if (state.haulFlying) this._burst(state, 'again');
    this._knock = null;
    const { waiting, best, ...carried } = state.haul;
    // `broke` is the ships it has broken since, id to generation, and `last` where it was and how fast.
    const flying = state.haulFlying = { ...carried, launchTick: state.tick, broke: new Map(), last: { x: 0, z: 0, rot: 0, vx: 0, vz: 0 } };
    Object.assign(state.haul, noHaul());
    if (flying.hit && flying.hit.tick !== state.tick) flying.hit = null;
    const core = state.entities.get(flying.coreId);
    this._weigh(state, flying, core);
    this._follow(state, flying, core);
    const speed = Math.hypot(flying.last.vx, flying.last.vz);
    flying.launchSpeed = speed;
    this._throw(state, core, speed);
    this.bus.emit('haul:launched', {
      count: flying.ships.length, coreId: flying.coreId, coreGeneration: flying.coreGen, speed,
      x: core.pos.x, z: core.pos.z, radius: flying.shape.reach,
    });
    // F on the very step it met something hard throws it at that.
    if (flying.hit) this._burst(state);
  },

  /** What this body does next is the pilot's doing, for the room, the damage it deals and the pay. */
  _throw(state, body, speed) {
    stampPlayerThrow(state, body);
    recordImpulseProvenance(body, {
      actorId: state.playerId, weaponId: 'massline', tag: 'massline_whip', appliedTick: state.tick,
      magnitude: body.mass * speed, by: state.playerId, at: state.simTime,
    });
  },

  /** Everyone in place on the haul in the air, and where that is, for when the body itself is gone. */
  _follow(state, flying, core) {
    const { last } = flying;
    this._writePoses(state, flying, core);
    // A push for a break in this step has not landed yet, and counts.
    const { x, z } = haulVelocityAsked(state, core) || core.vel;
    last.x = core.pos.x; last.z = core.pos.z; last.rot = core.rot; last.vx = x; last.vz = z;
  },

  /** The haul in the air: hold it together, and burst it at the first thing that ends the flight. */
  _fly(state) {
    const flying = state.haulFlying;
    const whole = this._keepBodies(state, flying);
    const core = state.entities.get(flying.coreId);
    if (flying.hit || !whole) this._burst(state, 'core');
    // Let go of another in this same step, and it is that one which the Rope still answers for.
    else if (state.haul.coreId == null && this._onRope(state, flying)) this._catch(state, core);
    else if (flying.ships.length === 0) this._endFlight(state);
    else {
      this._follow(state, flying, core);
      const pilot = state.entities.get(state.playerId) || core, { last } = flying;
      // The speed it went into this step with: a break stops it for the rest of the step it happens in.
      const into = haulVelocityBefore(state, core, state.tick);
      // Going round Lagrange's core is not leaving, and its clock starts again when it comes off the curve.
      if (isLagrangeRide(core, state.tick)) flying.launchTick = state.tick;
      else if (haulLeavesGlass(core.pos.x - pilot.pos.x, core.pos.z - pilot.pos.z, last.vx - pilot.vel.x, last.vz - pilot.vel.z)) this._burst(state, 'glass');
      else if (state.tick - flying.launchTick >= HAUL.flightTicks) this._burst(state, 'time');
      if (state.haulFlying === flying && flying.broke.size > 0 && into && Math.hypot(into.x, into.z) < this.law.breakSpeed) this._burst(state, 'slow');
      // The pilot aims a gravity ball all the way through. Passing close to a ship cannot set it off.
      if (state.haulFlying === flying && !gravityCore(core) && this._bestHere(state, flying, core, pilot)) this._burst(state, 'near');
    }
  },

  /** True where its ships reach the most enemies, with nobody left ahead for the whole of it to run into. */
  _bestHere(state, flying, core, pilot) {
    const { ships, last, launchTick } = flying, flown = state.tick - launchTick;
    if (ships.length < this.law.fuseFrom || flown < HAUL.fuseTicks) return false;
    const foes = enemies(state);
    // Still flying, and still in the picture, in `t` seconds.
    const lasts = t => flown + t * 60 < HAUL.flightTicks && !haulOffGlass(
      last.x + last.vx * t - pilot.pos.x - pilot.vel.x * t, last.z + last.vz * t - pilot.pos.z - pilot.vel.z * t);
    if (foes.some(foe => this._runsInto(flying, core, foe, lasts))) return false;
    const here = this._aimBurst(state, flying, foes, 0).worth;
    if (!(here > 0)) return false;
    for (let i = 1; i <= HAUL.fuseLooks; i++) {
      const t = i * HAUL.fuseTicks / 60;
      if (!lasts(t)) break;
      if (this._aimBurst(state, flying, foes, t).worth > here) return false;
    }
    return true;
  },

  /**
   * Whether it will run into this ship: what the haul is made of, against the hull the solver has for him. Hulls are
   * long and narrow. One it would hit must not make it go off early beside him, and one it would only fly past must
   * not hold back the burst that would reach him.
   */
  _runsInto({ last, shape }, core, foe, lasts) {
    const vx = last.vx - foe.vel.x, vz = last.vz - foe.vel.z, near = shape.reach + foe.radius;
    const from = haulMeets(foe.pos.x - last.x, foe.pos.z - last.z, -vx, -vz, near), past = from + 2 * near / Math.hypot(vx, vz);
    const hull = resolveCollisionProxyManifest(foe) || ROUND;
    const place = (out, { x, z }, t) => {
      const rot = last.rot + core.angVel * t, c = Math.cos(rot) * core.radius, s = Math.sin(rot) * core.radius;
      out.x = last.x + vx * t + x * c - z * s;
      out.z = last.z + vz * t + x * s + z * c;
      return out;
    };
    // It turns as it goes, so follow it by a fifth of a second at a time until it is past him.
    for (let t = from; t < past && lasts(t); t += LOOK_S) {
      for (const part of shape.manifest.primitives) {
        if (sweepCollisionProxyInto(MET, foe, hull, place(FROM, part, t), place(TO, part, t + LOOK_S), part.r * core.radius)) return true;
      }
    }
    return false;
  },

  /** The Rope has caught the haul in the air: it is on the Rope again, all of it. */
  _catch(state, core) {
    const { launchTick, launchSpeed, broke, last, ...carried } = state.haulFlying;
    state.haulFlying = null;
    Object.assign(state.haul, carried);
    this._weigh(state, state.haul, core);
    this.bus.emit('haul:caught', { count: carried.ships.length, coreId: core.id, x: core.pos.x, z: core.pos.z });
  },

  /**
   * The one way a throw ends: every ship leaves along its seat, on top of the speed the haul came in
   * with, so that the pile carries on into what it hit. Something hard met in this step outranks `reason`.
   */
  _burst(state, reason = null) {
    const flying = state.haulFlying, { hit, ships, broke, last } = flying;
    const entity = state.entities.get(flying.coreId);
    const core = entity && lifeOf(entity) === flying.coreGen ? entity : null;
    if (hit) reason = hit.cause;
    if (core) this._follow(state, flying, core);
    const { x, z, vx, vz } = hit || last;
    const c = Math.cos(last.rot), s = Math.sin(last.rot);
    // Steel throws the ships back instead of breaking them, as when it knocks them off a haul on the Rope.
    // A boss or a ship is there to be hit, and gets every one of them.
    const steel = reason === 'wall' || reason === 'machine' ? hit : null;
    state.haulFlying = null;
    const gravity = gravityCore(core);
    const aims = steel || gravity ? null : this._aimBurst(state, flying, enemies(state), 0).aims;
    let count = 0;
    const keys = [];
    for (const ship of ships) {
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      keys.push(`${ship.id}:${ship.gen}`);
      const aim = aims?.get(ship);
      if (aim) {
        wreck.vel.x = vx + aim.x * HAUL.burstAimPush;
        wreck.vel.z = vz + aim.z * HAUL.burstAimPush;
      } else if (gravity && !hit) {
        // On a miss the field lets go quietly. Only a real impact can scatter the load sideways.
        wreck.vel.x = vx;
        wreck.vel.z = vz;
      } else {
        const push = HAUL.burstPush / Math.hypot(ship.x, ship.z);
        wreck.vel.x = vx + (ship.x * c - ship.z * s) * push;
        wreck.vel.z = vz + (ship.x * s + ship.z * c) * push;
      }
      this._letShipGo(state, flying, wreck, ship, steel);
      this._throw(state, wreck, Math.hypot(wreck.vel.x, wreck.vel.z));
      count++;
    }
    if (core && core.alive !== false) {
      // Whatever this step's contacts asked of it was meant for the weight of the whole.
      consumePhysicsCommand(core);
      this._freeCore(state, flying, core, steel);
      spendPloughCarry(state, core);
    }
    state.haul.best = Math.max(state.haul.best, count);
    const stopped = (reason === 'boss' || reason === 'ship') && broke.get(hit.byId) !== hit.byGen;
    const told = {
      count, coreId: flying.coreId, x, z, radius: flying.shape.reach, speed: Math.hypot(vx, vz),
      word: isSwarmRun(state.run) ? haulWordFor(count) : '', onBoss: reason === 'boss', reason, struck: broke.size + (stopped ? 1 : 0),
    };
    this._spray = told.struck > 0 || count === 0 ? null
      : { told, keys, until: state.tick + HAUL.landTicks, ships: new Map(ships.map(ship => [ship.id, ship.gen])) };
    this.bus.emit('haul:burst', told);
    if (told.struck > 0) this._pay(keys, x, z);
  },

  /**
   * Which enemy each ship goes for, and which way, if it bursts `later` seconds from now with everybody
   * going straight on: the soonest meetings first, one each. `worth` is one for each of them, and up to one more
   * the sooner it meets.
   */
  _aimBurst(state, flying, foes, later) {
    const { ships, last } = flying, { vx, vz } = last, c = Math.cos(last.rot), s = Math.sin(last.rot);
    const far = HAUL.burstAimS, ways = [];
    for (const foe of foes) {
      const rvx = foe.vel.x - vx, rvz = foe.vel.z - vz;
      const x = foe.pos.x + rvx * later - last.x, z = foe.pos.z + rvz * later - last.z;
      if (Math.hypot(x, z) > flying.shape.reach + (HAUL.burstAimPush + Math.hypot(rvx, rvz)) * far) continue;
      for (const ship of ships) {
        if (!living(state, ship.id, ship.gen)) continue;
        const sx = ship.x * c - ship.z * s, sz = ship.x * s + ship.z * c, out = Math.hypot(sx, sz);
        const aim = haulBurstAim(x - sx, z - sz, rvx, rvz, sx / out, sz / out);
        if (aim) ways.push({ ship, foe, aim });
      }
    }
    ways.sort((a, b) => a.aim.t - b.aim.t); // a stable sort: equal times keep the world's own order
    const aims = new Map(), taken = new Set();
    let worth = 0;
    for (const { ship, foe, aim } of ways) {
      if (aims.has(ship) || taken.has(foe)) continue;
      aims.set(ship, aim);
      taken.add(foe);
      worth += 2 - aim.t / far;
    }
    return { aims, worth };
  },

  // ---- the sale -------------------------------------------------------------

  /** The dead ships on the Rope that a dock would buy now, or null. */
  _forSale() {
    if (isSwarmRun(this.state.run)) return null;
    const wrecks = this.ctx.registry?.get('aftermathWrecks');
    const sale = haulForSale(this.state, body => wrecks?._markerById?.(body.data?.markerId || body.data?.provenance?.markerId) || null);
    return sale && sale.ships.length > 0 ? sale : null;
  },

  /** Has the pilot brought something to sell? This hears dock:docked last, so whoever hears it before asks. */
  willSell() {
    return this._forSale() !== null;
  },

  /** The dock buys every dead ship on the Rope. The world does not step while he is docked, so it all happens here. */
  _sellAtDock(p) {
    const { state, ctx } = this;
    const stationId = p && p.stationId, sale = stationId ? this._forSale() : null;
    if (!sale) return;
    const { line, sellsCore, ships } = sale, wanted = isPlayerWanted(state);
    const hourLoad = state.onboarding?.hour && ships.some(s => s.entity.data?.hourRole === 'load');
    const { count, mass, credits } = haulSale(ships.map(ship => ship.mass), wanted);
    // Out of the haul first, or whoever hears that the Rope let go would put them down again.
    const sold = new Set(ships.map(ship => ship.entity.id));
    state.haul.ships = state.haul.ships.filter(ship => !sold.has(ship.id));
    this._letGo();
    if (sellsCore) getCombatKernel(ctx).attachments.cut(line.id, state.playerId, 'haul_sold');
    for (const { entity, markerId } of ships) {
      // Its marker goes with it, or the same wreck is back on the next visit.
      if (markerId) {
        this.bus.emit('salvage:completed', {
          wreckId: entity.id, markerId, loot: {}, pos: { x: entity.pos.x, z: entity.pos.z }, radius: entity.radius, source: 'haul:sold',
        });
      }
      ctx.helpers.removeEntity(entity.id, { immediate: true });
    }
    this.bus.emit('economy:grantCredits', { amount: credits, reason: 'haul:sold' });
    const told = { count, mass, credits, stationId, wanted };
    if (hourLoad) told.hourLoad = true;
    let text = haulSaleLine(told);
    const offer = this._firstBuy(stationId, wanted);
    if (offer) {
      told.pointsAt = FIRST_BUY.id;
      text += ` ${FIRST_BUY.name}'s on the rack. ${offer.price.toLocaleString('en-US')} cr.`;
    }
    this.bus.emit('haul:sold', told);
    this.bus.emit('comms:popup', {
      id: 'haul_sale', sender: stationId === 'station_helios' ? 'HELIOS DOCKMASTER' : 'SCRAP DESK', text, category: 'personal', ttl: 8,
    });
  },

  /** The offer to point a pilot at who can now afford it, once. */
  _firstBuy(stationId, wanted) {
    const { player } = this.state;
    if (stationId !== 'station_helios' || wanted || player.hints?.fitOffer) return null;
    const idOf = item => (item && typeof item === 'object' ? item.defId : item);
    const owns = (player.moduleInventory || []).some(item => idOf(item) === FIRST_BUY.id)
      || (player.ownedShips || []).some(ship => (ship?.fittings || []).some(item => idOf(item) === FIRST_BUY.id));
    const offer = owns ? null : stationShopOffer(FIRST_BUY, stationId, this.state);
    return offer && player.credits >= offer.price ? offer : null;
  },

  // ---- letting go -----------------------------------------------------------

  /** The run, the room or the mode is over: nothing is left aboard, on the Rope or in the air. */
  _endBoth() {
    this._letGo();
    if (this.state.haulFlying) this._endFlight(this.state);
  },

  _endFlight(state) {
    const flying = state.haulFlying;
    state.haulFlying = null;
    this._putDown(state, flying);
  },

  /** A claim's hook has caught the haul in the air, so nothing bursts. Everyone it carried, the furthest out first. */
  landHaul() {
    const { state } = this, { ships, coreId } = state.haulFlying, core = state.entities.get(coreId);
    const out = [...ships].sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))
      .map(ship => living(state, ship.id, ship.gen)).filter(Boolean);
    this._endFlight(state);
    for (const wreck of out) { wreck.vel.x = core.vel.x; wreck.vel.z = core.vel.z; wreck.angVel = 0; }
    return [...out, core];
  },

  /** Take the haul off the Rope and put it down. */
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
    const ended = { ...now };
    Object.assign(now, noHaul());
    this._putDown(state, ended);
  },

  /** Put everyone down where they are, each with the speed its place on the haul gave it. */
  _putDown(state, haul) {
    const core = living(state, haul.coreId, haul.coreGen);
    if (core) this._writePoses(state, haul, core);
    let count = 0;
    for (const ship of haul.ships) {
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      this._letShipGo(state, haul, wreck, ship);
      count++;
    }
    if (core) {
      this._keepAskedSpeed(state, core, haul.coreBody.mass);
      this._freeCore(state, haul, core);
    }
    this.bus.emit('haul:dropped', { count, coreId: haul.coreId });
  },

  /** A knock takes the ships hanging furthest out. The core stays on the Rope with what is left. */
  _shed(state) {
    const knock = this._knock;
    const { cause, x, z } = knock;
    this._knock = null;
    const now = state.haul;
    const core = living(state, now.coreId, now.coreGen);
    if (!core) return;
    const takes = haulKnockTakes(cause, now.ships.length);
    if (!takes) return;
    const lost = (cause === 'wall' || cause === 'machine') && isSwarmRun(state.run) && state.run.wave >= HAUL.lostFromRound;
    let count = 0;
    while (count < takes && now.ships.length > 0) {
      let far = 0, reach = 0;
      for (let i = 0; i < now.ships.length; i++) {
        const out = Math.hypot(now.ships[i].x, now.ships[i].z);
        // Of two as far out as each other, the one that came aboard last.
        if (out >= reach - 1e-6) { far = i; reach = Math.max(reach, out); }
      }
      const [ship] = now.ships.splice(far, 1);
      const wreck = living(state, ship.id, ship.gen);
      if (!wreck) continue;
      this._letShipGo(state, now, wreck, ship, knock);
      stampPlayerThrow(state, wreck);
      if (lost) {
        clearHaulStamp(wreck);
        this._lost.push({ id: wreck.id, gen: ship.gen, x: wreck.pos.x, z: wreck.pos.z, radius: wreck.radius, due: state.tick + HAUL.lostTicks });
      }
      count++;
    }
    let lumpRadius = core.radius;
    if (now.ships.length > 0) {
      this._rebuildCore(state, now, core);
      lumpRadius = now.shape.reach;
    } else {
      this._keepAskedSpeed(state, core, now.coreBody.mass);
      this._freeCore(state, now, core, knock);
      Object.assign(now, noHaul());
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

  _letShipGo(state, haul, wreck, ship, knock = null) {
    consumePhysicsCommand(wreck);
    shareHaulScrap(wreck, haul);
    wreck.physicsBody = ownBody(wreck, ship.body, ship.ownMass > 0 ? wreck.mass / ship.ownMass : 1);
    wreck.collides = ship.collides;
    startClock(state, wreck, ship.despawnLeft);
    this._offHaul(state, wreck, knock);
    publish(state, wreck);
  },

  /** Out of the haul, carrier or carried. A dead ship's wreck may stick again when its wait is over. */
  _offHaul(state, body, knock) {
    body._haul = null;
    body._haulFreed = true;
    this._freed.push({ body, until: state.tick + FREED_TICKS });
    noteHaulLeft(state, body, knock);
    if (!readHaulStamp(body)) return;
    // A core let go on the step it began has not left the list yet.
    if (!this._loose.includes(body)) this._loose.push(body);
  },
};
