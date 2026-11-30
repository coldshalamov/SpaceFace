// Tumble states — one helm-override writer for delivered impulses (PQ-137.04).
//
// Duration and entry spin are the hitstun law in impulseKernel. Recovery uses the victim's
// actual yaw/thruster authority through the physics command membrane, never a hidden gyro.
// The player ship never tumbles. RCS disruption is a named non-impulse exception with its
// authored ~1.6 s drift semantics, still written here so there is one control owner.
import { massline2Flag, combatFlag } from '../data/featureFlags.js';
import { WEAPONS } from '../data/weapons.js';
import {
  ensurePhysicsBodySpec,
  measureThrusterAuthority,
  queuePhysicsImpulse,
  queuePhysicsTorqueImpulse,
  writePhysicsControl,
} from '../core/physicsAuthority.js';
import { resolveFlightProfile } from '../core/flightDynamics.js';
import { resolveGovernedCombatSpeed, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { ensureCombatant } from '../combat/runtime.js';
import {
  COLLISION_TUMBLE_KIND,
  MASSLINE_TUMBLE_KIND,
  WEAPON_TUMBLE_KIND,
  WELL_TUMBLE_KIND,
  isRecovering,
  readTumbleStatus,
  TUMBLE_STATUS_ID,
} from '../combat/tumbleStatus.js';
import {
  HITSTUN_CHAIN_LAW,
  HITSTUN_IMPULSE_EVENT,
  holdImpulseProvenance,
  impulseProvenanceGeneration,
  isShoveClassHitstunSource,
  readRecentImpulseProvenance,
  recordImpulseProvenance,
  resolveHitstunLaw,
  signedHitSide,
} from '../combat/impulseKernel.js';
import { entityIndexVersion, entityIndexLaneVersion, indexedShipLikeOrEntitiesScan, indexedShipLikeScan } from '../world/livingWorldViews.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  captureTumbleRakeSeed,
  clearTumbleRake,
  readTumbleRake,
  stepTumbleRake,
} from '../ai/tumbleRake.js';

const RCS_TRIGGER_MAXAGE_TICKS = 8;
const RCS_DEFAULT_S = 1.6;
const RCS_PROVENANCE = 'rcs_disruptor_spike';
const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));
// The impulse record a rope throw leaves on the thrown hull. `massline` is the rope family's weapon
// id (collisionConsequences RAM_SHADOW_ROPE_WEAPON) and `massline_throw` its tag, so the ram/flail
// identity check still treats it as the rope's doing and not as a fresh contact cause.
const THROW_PROVENANCE_WEAPON = 'massline';
const THROW_PROVENANCE_TAG = 'massline_throw';
// X-08 — the "4 s flight" the impulse hold was designed for: a thrown body's kill credit
// outlives the raw 180-tick record only inside its own latch envelope.
export const THROW_CREDIT_HOLD_TICKS = 240;
// X-08 — the repo's standing "that was a throw" floor (RAID_THROW_MIN_SPEED_WU, onboarding.js).
// A set-down below it carries no credit.
export const THROW_CREDIT_MIN_SPEED_WU = 25;
// X-08 review — a massline:throw's own tether:released echo arrives on the reconcile pass (same
// tick, the next, or the deferred-echo flush after it); inside this window it is the same release.
const THROW_RELEASE_ECHO_TICKS = 2;
// INF-027: post-tumble stabilization window. Long enough to read as its own beat (the ship
// damps spin and thrusts weakly with no guns), short enough to never be helpless. Sim-time
// stamped on entity data so save/load cannot strand or skip it.
const TUMBLE_RECOVERY_S = 0.9;
const TUMBLE_RECOVERY_THRUST_SCALE = 0.35;
// A burst is one coherent weapon drill, not a single projectile. The window spans a four-to-five-shot
// heavy-autocannon burst at its authored rate and closes before ordinary re-aim noise
// can merge separate engagements. The individual impulses still move the hull; this
// accumulator only decides when repeated sub-stun pushes together crossed the helm-loss law.
const SHOVE_BURST_WINDOW_S = 1.05;
/** Rescan while quiet-latched (0.5 s @ 60 Hz) — catches drive-disabled drift without impulse. */
const TUMBLE_QUIET_RESCAN_TICKS = 30;

/** Membership lanes for the quiet latch — the tumble/rcs census reads shipLike only. */
const TUMBLE_QUIET_LANES = ['shipLike'];

/** Bench A/B: production default ON. Skip tumbleStates.update when no tumble/rcs/recovery/drift. */
let TUMBLE_STATES_QUIET_LATCH = true;
export function setTumbleStatesQuietLatchForBench(enabled) {
  TUMBLE_STATES_QUIET_LATCH = enabled !== false;
}
export function getTumbleStatesQuietLatchForBench() {
  return TUMBLE_STATES_QUIET_LATCH !== false;
}

function publishTumbleStatesQuiet(state, latched) {
  const rt = state.tumbleStatesRuntime || (state.tumbleStatesRuntime = {});
  rt.quietLatched = !!latched;
}

const DRIFT_CONTROL = Object.freeze({
  mode: 'drifting',
  force: Object.freeze({ x: 0, y: 0, z: 0 }),
  torque: Object.freeze({ x: 0, y: 0, z: 0 }),
  source: 'drive_disabled',
});
const RCS_CONTROL = Object.freeze({
  mode: 'rcs_disrupted',
  force: Object.freeze({ x: 0, y: 0, z: 0 }),
  torque: Object.freeze({ x: 0, y: 0, z: 0 }),
  source: 'rcs_disruptor',
});

// The impulse reason each shove-class source applies its own hit under (damage.js / bombs.js /
// impulseCharges.js / hullBurst.js). The outbound floor uses the same string so the stunt journal
// reads hit + floor as one delivery.
const FLOOR_REASON_BY_SOURCE = Object.freeze({
  gun: 'weapon_hit',
  weapon: 'weapon_hit',
  bomb: 'bomb_blast',
  impulse_charge: 'impulse_charge',
  hull_burst: 'hull_burst',
});

export const tumbleStates = {
  id: 'tumbleStates',
  name: 'tumbleStates',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._rcsDisrupt = new WeakMap();
    this._burstImpulses = new WeakMap();
    this._quietLatch = null;
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      this._unsubs.push(this.bus.on('tether:whipImpact', (p) => this._onWhipImpact(p || {})));
      this._unsubs.push(this.bus.on('massline:throw', (p) => this._onThrow(p || {})));
      // X-08: a deliberate cut of a swung body releases it with no massline:throw at all — the
      // sling still earns its kill. An involuntary break speaks a different event and stamps
      // nothing here.
      this._unsubs.push(this.bus.on('tether:released', (p) => this._onSlingRelease(p || {})));
      this._unsubs.push(this.bus.on(HITSTUN_IMPULSE_EVENT, (p) => this._onHitstunImpulse(p || {})));
      // Boundary wakes: not in FRESH_RUN_SYSTEMS — save/run transitions reach this
      // system only through the bus. subsystemDisabled can flip capabilities.drive
      // with no membership change, producing drift the latch would otherwise miss
      // until rescan.
      // The kernel's expiresTick sweep lands on the same tick as a tumble's `data.until` and
      // ticks first (actions precedes this system in update order), so in production the
      // natural end of a tumble arrives here — the status is already gone — rather than
      // through the update walk's own `until` check. Kernel-absent boots still take the walk.
      this._unsubs.push(this.bus.on('combat:statusExpired', (p) => this._onStatusExpired(p || {})));
      this._unsubs.push(this.bus.on('save:loaded', () => this._clearQuietLatch()));
      this._unsubs.push(this.bus.on('game:new', () => this._clearQuietLatch()));
      this._unsubs.push(this.bus.on('game:newGame', () => this._clearQuietLatch()));
      this._unsubs.push(this.bus.on('combat:subsystemDisabled', () => this._clearQuietLatch()));
    }
  },

  destroy() {
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
    this._rcsDisrupt = new WeakMap();
    this._burstImpulses = new WeakMap();
    this._quietLatch = null;
  },

  update(dt, state) {
    if (state.mode !== 'flight') {
      this._quietLatch = null;
      publishTumbleStatesQuiet(state, false);
      return;
    }
    const tick = state.tick | 0;
    const laneVersion = entityIndexLaneVersion(state, TUMBLE_QUIET_LANES);
    const membership = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
    const impulseGen = impulseProvenanceGeneration();
    // Quiet latch: no tumble / rcs / recovery / drift on the last full walk → skip shipLike
    // walk + RCS provenance scan. Wake on membership, new impulse provenance (RCS discovery),
    // tumble begin (event paths clear latch), or 0.5 s rescan (drive-disabled drift).
    // Different angle from held preStep-all-sleeping / render tumble-body-language (#107).
    if (TUMBLE_STATES_QUIET_LATCH !== false) {
      const quiet = this._quietLatch;
      if (quiet
        && quiet.armed === true
        && membership != null
        && quiet.membership === membership
        && quiet.impulseGen === impulseGen
        && ((tick - (quiet.armedTick | 0)) >= 0)
        && ((tick - (quiet.armedTick | 0)) < TUMBLE_QUIET_RESCAN_TICKS)) {
        publishTumbleStatesQuiet(state, true);
        return;
      }
    } else if (this._quietLatch) {
      this._quietLatch = null;
      publishTumbleStatesQuiet(state, false);
    }

    const now = finite(state.simTime, state.tick / 60);
    this._tickRcsLatches(state);

    // Tumble/drift/RCS-disrupt state can only exist on ships and drones (the begin paths gate on
    // those types), so the compact shipLike bucket is the whole reachable set. Dead hulls remain
    // bucketed until the lifetime sweep, so the entity_dead cleanup below still runs for them.
    const actors = indexedShipLikeOrEntitiesScan(state);
    let anyActive = false;
    for (const e of actors) {
      const tumble = e ? readTumbleStatus(state, e) : null;
      const drifting = isNpcDrifting(state, e);
      const rcs = e ? this._rcsDisrupt.get(e) : null;
      const recovering = e ? isRecovering(state, e) : false;
      const recoveryMarker = !!(e && e.data && Number.isFinite(Number(e.data.recoveringUntil)));
      if (!tumble && !drifting && !rcs && !recovering && !recoveryMarker) continue;
      anyActive = true;

      let tumbleActive = !!tumble;
      if (tumbleActive && (!e.alive || e.id === state.playerId)) {
        this._clearTumbleStatus(e, e.alive ? 'player_immune' : 'entity_dead');
        clearRecovery(e);
        tumbleActive = false;
      }
      if (!e.alive) { clearRecovery(e); continue; }

      if (tumbleActive) {
        const elapsed = now - finite(tumble.data && tumble.data.startedAt, now);
        if (now >= finite(tumble.data && tumble.data.until, now)) {
          this._clearTumbleStatus(e, 'duration_elapsed');
          this._beginRecovery(e, now, elapsed);
          tumbleActive = false;
        }
      }
      // C10: the frozen point-defence solution lives exactly as long as the tumble does.
      if (!tumbleActive && e.data && (e.data.tumbleRake || e.data.tumbleRakeSeed)) clearTumbleRake(e);
      if (!tumbleActive && !drifting && !rcs && !isRecovering(state, e) && !recoveryMarker) continue;

      if (tumbleActive) {
        writePhysicsControl(e, tumbleControl(e, dt, tumble.data && tumble.data.kind));
        if (e.data && e.data.intent) {
          e.data.intent.fire = false;
          e.data.intent.moveX = 0;
          e.data.intent.moveZ = 0;
        }
        if (e.data && (e.data.tumbleRake || e.data.tumbleRakeSeed)) this._tickRake(e, state);
        continue;
      }
      if (rcs) {
        writePhysicsControl(e, RCS_CONTROL);
        if (e.data && e.data.intent) {
          e.data.intent.fire = false;
          e.data.intent.moveX = 0;
          e.data.intent.moveZ = 0;
        }
        continue;
      }
      if (isRecovering(state, e)) {
        // INF-027 stabilization response: residual spin keeps damping through the ordinary
        // recovery control while disrupted (not dead) thrust answers the helm and guns hold.
        writePhysicsControl(e, recoveryControl(e, dt, tumble && tumble.data && tumble.data.kind));
        if (e.data && e.data.intent) {
          e.data.intent.fire = false;
          e.data.intent.moveX = finite(e.data.intent.moveX) * TUMBLE_RECOVERY_THRUST_SCALE;
          e.data.intent.moveZ = finite(e.data.intent.moveZ) * TUMBLE_RECOVERY_THRUST_SCALE;
          e.data.intent.boost = false;
          e.data.intent.brake = false;
        }
        continue;
      }
      if (recoveryMarker) {
        // The stabilization window just elapsed: tactics resume at full authority downstream.
        clearRecovery(e);
        // SFQ-B036 — the chain resets once the ship has recovered: the next hit is a
        // full first hit again, not a continuation of the old chain.
        if (e.data) {
          delete e.data.lastTumbleChainCount;
          delete e.data.lastTumbleStartedAt;
        }
        if (this.bus) this.bus.emit('massline:recovered', { victimId: e.id });
        continue;
      }
      writePhysicsControl(e, DRIFT_CONTROL);
      if (e.data && e.data.intent) {
        e.data.intent.moveX = 0;
        e.data.intent.moveZ = 0;
        e.data.intent.boost = false;
        e.data.intent.brake = false;
      }
    }

    if (TUMBLE_STATES_QUIET_LATCH !== false && !anyActive && membership != null) {
      this._quietLatch = {
        armed: true,
        armedTick: tick,
        membership,
        impulseGen,
      };
      publishTumbleStatesQuiet(state, true);
    } else {
      this._quietLatch = null;
      publishTumbleStatesQuiet(state, false);
    }
  },

  _clearQuietLatch() {
    this._quietLatch = null;
    if (this.state) publishTumbleStatesQuiet(this.state, false);
  },

  // X-08 — the plain sling release: a deliberate cut puts a swung body on its own vector with
  // no massline:throw behind it. A cut rock flying ≥25 wu/s is a thrown mass for kill credit;
  // a gentle set-down and anything slower bills nobody. Only released-from-the-player's-line
  // bodies arrive here — ships and drones keep their existing tumble provenance untouched.
  _onSlingRelease(payload) {
    const state = this.state;
    if (!combatFlag('tumbleFling') || !state) return;
    const victim = entityById(state, payload.targetId);
    if (!canCarryThrowCredit(state, victim)) return;
    if (victim.type === 'ship' || victim.type === 'drone') return;
    const vel = victim.vel || {};
    if (Math.hypot(vel.x || 0, vel.z || 0) < THROW_CREDIT_MIN_SPEED_WU) return;
    const tick = state.tick | 0;
    // A massline:throw cut echoes tether:released from the tether reconcile a tick or two later;
    // that echo is the same release and keeps the throw's own record. An OLDER held throw (the
    // rock was thrown, caught again and cut anew) is a fresh release and earns a fresh hold.
    const existing = readRecentImpulseProvenance(victim, tick, 0);
    if (existing && existing.tag === THROW_PROVENANCE_TAG && existing.actorId === state.playerId
      && tick - existing.appliedTick <= THROW_RELEASE_ECHO_TICKS) return;
    recordImpulseProvenance(victim, {
      actorId: state.playerId,
      weaponId: THROW_PROVENANCE_WEAPON,
      tag: THROW_PROVENANCE_TAG,
      appliedTick: tick,
      magnitude: Math.hypot(vel.x || 0, vel.z || 0) * massOf(victim),
    });
    holdImpulseProvenance(victim, tick + THROW_CREDIT_HOLD_TICKS, tick, tick);
  },

  _onThrow(payload) {
    const state = this.state;
    if (!massline2Flag('tumble') || !state) return;
    const victim = entityById(state, payload.payloadId);
    const deltaV = finite(payload.payloadSpeed);
    // Hull-burst overhaul slice A (`combat.tumbleFling`): the hull the player throws leaves the line
    // as a projectile, and whatever it meets is the player's doing. A weapon hit writes an impulse
    // record with the shooter's id (damage.js applyImpulse); a rope throw wrote none, so the kill a
    // thrown hull made on a rock was blamed on the hull itself (killerId === the hull, no loot burst;
    // measured on the real runtime by feel.fling_scene throwShort / throwLong, flights of 1.2 s and
    // 3.9 s alike). The record is the same kind a gun hit leaves, so the flight hold below carries it
    // for the whole tumble plus recovery beat. Flag off (the frozen 47-A profile) writes nothing.
    const throwTick = combatFlag('tumbleFling') && canCarryThrowCredit(state, victim) ? (state.tick | 0) : null;
    if (throwTick != null) {
      recordImpulseProvenance(victim, {
        actorId: state.playerId,
        weaponId: THROW_PROVENANCE_WEAPON,
        tag: THROW_PROVENANCE_TAG,
        appliedTick: throwTick,
        magnitude: deltaV * massOf(victim),
      });
      // X-08: ships and drones carry their credit inside the tumble itself
      // (_beginFromImpulse's own hold); rocks, wrecks and pods never tumble, so their
      // record gets the flight hold here or dies at the raw 180-tick age-out.
      if (victim.type !== 'ship' && victim.type !== 'drone') {
        holdImpulseProvenance(victim, throwTick + THROW_CREDIT_HOLD_TICKS, throwTick, throwTick);
      }
    }
    this._beginFromImpulse(victim, {
      source: 'rope_throw',
      kind: MASSLINE_TUMBLE_KIND,
      cause: 'thrown',
      deltaV,
      attackerId: state.playerId,
      attackerMass: massOf(entityById(state, state.playerId)),
      hitSide: numericParity(payload.payloadId) ? 1 : -1,
      dirX: Number.isFinite(payload.exitAngle) ? Math.cos(payload.exitAngle) : undefined,
      dirZ: Number.isFinite(payload.exitAngle) ? Math.sin(payload.exitAngle) : undefined,
      requireMassline: true,
      provenance: Object.freeze({
        schemaVersion: 1,
        kind: 'massline',
        source: 'throw',
        tag: THROW_PROVENANCE_TAG,
        payloadId: payload.payloadId == null ? null : payload.payloadId,
        // The hold in _beginFromImpulse extends only the record that caused THIS tumble.
        ...(throwTick != null ? { appliedTick: throwTick } : {}),
      }),
    });
  },

  _onWhipImpact(payload) {
    const state = this.state;
    if (!massline2Flag('tumble') || !state) return;
    if (payload.rating !== 'solid' && payload.rating !== 'crushing') return;
    const victim = entityById(state, payload.victimId);
    this._beginFromImpulse(victim, {
      source: 'rope_whip',
      kind: MASSLINE_TUMBLE_KIND,
      cause: 'struck',
      deltaV: finite(payload.relSpeed, finite(payload.massSpeed)),
      attackerId: payload.targetId,
      attackerMass: positive(payload.mass, massOf(entityById(state, payload.targetId))),
      // INF-044 — the spin side comes from the receipt's contact read (kick direction x
      // contact offset), not the victim id. A mass striking port spins the victim opposite
      // to one striking starboard; head-on reads fall back to id parity via signedHitSide.
      hitSide: whipReceiptHitSide(victim, payload),
      requireMassline: true,
      provenance: Object.freeze({
        schemaVersion: 1,
        kind: 'massline',
        source: 'whip',
        tag: 'massline_whip',
        rating: payload.rating || null,
        targetId: payload.targetId == null ? null : payload.targetId,
        victimId: payload.victimId == null ? null : payload.victimId,
      }),
    });
  },

  _onHitstunImpulse(payload) {
    const state = this.state;
    if (!state || !combatFlag('weaponImpulseConsequences')) return;
    const source = payload && payload.source;
    if (source === 'rope_throw' || source === 'rope_whip') return;
    const victim = entityById(state, payload.victimId);
    const kind = source === 'well'
      ? WELL_TUMBLE_KIND
      : source === 'collision' ? COLLISION_TUMBLE_KIND
        : source === 'tether_share' ? MASSLINE_TUMBLE_KIND : WEAPON_TUMBLE_KIND;
    this._beginFromImpulse(victim, {
      source: source || 'weapon',
      kind,
      cause: source || 'weapon',
      deltaV: finite(payload.deltaV),
      attackerId: payload.attackerId,
      attackerMass: payload.attackerMass,
      hitSide: payload.hitSide === -1 ? -1 : 1,
      dirX: finite(payload.dirX),
      dirZ: finite(payload.dirZ),
      worldBody: payload.worldBody === true,
      requireMassline: false,
      provenance: payload.provenance && typeof payload.provenance === 'object' ? payload.provenance : null,
    });
  },

  _accumulateShoveBurst(victim, input, now) {
    if (!victim || !input || !input.provenance) return false;
    const weaponId = typeof input.provenance.weaponId === 'string' ? input.provenance.weaponId : null;
    const tag = typeof input.provenance.tag === 'string' ? input.provenance.tag : null;
    if (!weaponId && !tag) return false;
    let byKey = this._burstImpulses.get(victim);
    if (!byKey) {
      byKey = new Map();
      this._burstImpulses.set(victim, byKey);
    }
    const key = `${input.attackerId == null ? '-' : input.attackerId}|${input.source}|${weaponId || '-'}|${tag || '-'}`;
    let rec = byKey.get(key);
    if (!rec || !(now - rec.at <= SHOVE_BURST_WINDOW_S)) {
      rec = { at: now, x: 0, z: 0, hits: 0 };
      byKey.set(key, rec);
    }
    rec.at = now;
    rec.hits++;
    const dv = Math.max(0, finite(input.deltaV, 0));
    let dx = finite(input.dirX, NaN);
    let dz = finite(input.dirZ, NaN);
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-6)) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    rec.x += dx * dv;
    rec.z += dz * dv;
    const total = Math.hypot(rec.x, rec.z);
    if (!(total > dv) || rec.hits < 2) return false;
    input.lastHitDeltaV = dv;
    input.deltaV = total;
    input.dirX = rec.x / total;
    input.dirZ = rec.z / total;
    input.burstHits = rec.hits;
    return true;
  },

  _clearShoveBurst(victim) {
    if (victim && this._burstImpulses) this._burstImpulses.delete(victim);
  },

  _beginFromImpulse(victim, input) {
    const state = this.state;
    if (!victim || victim.alive === false || !victim.data) return;
    // Event-path tumble begin must wake a quiet latch before the next update tick.
    this._clearQuietLatch();
    if (victim.id === state.playerId) return;
    if (victim.type !== 'ship' && victim.type !== 'drone') return;
    if (input.requireMassline && !massline2Flag('tumble')) return;
    if (!input.requireMassline && !combatFlag('weaponImpulseConsequences')) return;

    const cruise = resolveGovernedCombatSpeed(victim, state, 0);
    // SFQ-B036 — bound control denial: a ship already tumbling or stabilizing chains the
    // hit (each chained hit keeps 0.65 of its duration, continuous helm loss caps at
    // 5.0 s), and a stabilizing ship shrugs sub-shove grazes. First hits are untouched.
    const now = finite(state.simTime, state.tick / 60);
    const existing = readTumbleStatus(state, victim);
    const recovering = isRecovering(state, victim);
    const prevChain = existing && existing.data && Number.isFinite(existing.data.chainCount)
      ? existing.data.chainCount
      : (recovering ? (Number.isFinite(victim.data && victim.data.lastTumbleChainCount)
        ? victim.data.lastTumbleChainCount : 1) : 0);
    const chainCount = (existing || recovering) ? prevChain + 1 : 0;
    // A committed burst is a different threshold case from a lone sub-stun slug. Accumulate
    // its close, same-weapon pushes as one control-loss dose only while the hull is not already
    // tumbling or stabilizing; chained hits still use the chain law below.
    input.lastHitDeltaV = finite(input.deltaV, 0);
    if (!existing && !recovering && isShoveClassHitstunSource(input.source)) {
      this._accumulateShoveBurst(victim, input, now);
    }
    // Shove-class hits (the delivered-impulse weapon family) extend the helm loss to the coast
    // that carries a light victim about one screen off its line (SHOVE_BEAT_LAW); every other
    // source keeps the base law alone.
    const law = resolveHitstunLaw({
      deltaV: input.deltaV,
      victimCruise: cruise,
      attackerMass: input.attackerMass,
      victimMass: massOf(victim),
      worldBody: input.worldBody === true,
      shove: isShoveClassHitstunSource(input.source),
      chainCount,
      recovering,
    });
    if (!(law.durationS > 0)) return;
    this._clearShoveBurst(victim);

    const existingUntil = existing && existing.data ? finite(existing.data.until, 0) : 0;
    const startedAt = existing && existing.data && Number.isFinite(existing.data.startedAt)
      ? existing.data.startedAt
      : (recovering && Number.isFinite(victim.data.lastTumbleStartedAt) ? victim.data.lastTumbleStartedAt : now);
    const until = Math.min(
      startedAt + HITSTUN_CHAIN_LAW.maxChainDurationS,
      Math.max(existingUntil, now + law.durationS),
    );
    // The kernel may have expired the capped status earlier this tick. Keep stabilization
    // intact rather than scheduling a fresh minimum-tick tumble from an exhausted chain.
    if (!(until > now)) return;
    const velX = finite(victim.vel && victim.vel.x, 0);
    const velZ = finite(victim.vel && victim.vel.z, 0);
    let impulseX = 0;
    let impulseZ = 0;
    const dirLen = Math.hypot(finite(input.dirX, 0), finite(input.dirZ, 0));
    if (dirLen > 1e-6) {
      impulseX = (finite(input.dirX, 0) / dirLen) * finite(input.lastHitDeltaV, input.deltaV);
      impulseZ = (finite(input.dirZ, 0) / dirLen) * finite(input.lastHitDeltaV, input.deltaV);
    }
    const measuredStartSpeed = Math.hypot(velX + impulseX, velZ + impulseZ);
    const scheduled = this._scheduleTumbleStatus(victim, until - now, {
      kind: input.kind,
      startedAt,
      until,
      cause: input.cause,
      source: input.source,
      spin: law.entrySpin,
      u: law.u,
      k: law.k,
      mF: law.mF,
      shoveBeatS: law.shoveBeatS,
      chainCount,
      dirX: Number.isFinite(input.dirX) ? input.dirX : null,
      dirZ: Number.isFinite(input.dirZ) ? input.dirZ : null,
      hitSide: input.hitSide === -1 ? -1 : 1,
      startRot: existing && existing.data && Number.isFinite(existing.data.startRot)
        ? existing.data.startRot
        : finite(victim.rot, 0),
      startSpeed: existing && existing.data && Number.isFinite(existing.data.startSpeed)
        ? existing.data.startSpeed
        : measuredStartSpeed,
    });
    if (!scheduled) return;
    if (victim.data) victim.data.lastTumbleChainCount = chainCount;
    // A fresh forced tumble cancels any stabilization already in progress: the helm is
    // decontrolled again, not recovering. Stacking and cap rules above are untouched.
    clearRecovery(victim);
    // Hull-burst overhaul slice A, "the fly buzzing against the wind" (owner, 2026-09-29): a shove
    // that takes a hull's helm sends it OUT along the push, whatever it was doing. Momentum
    // arithmetic alone leaves a hostile that was closing on you at 0.6 of its cruise moving at
    // (deltaV - closing) after a 0.55-of-cruise concussion hit: still coming, or hovering
    // (feel.fling_scene head-on: -9.5, +24, +5.8 WU/s outbound when the helm returned). So a
    // shove-class hit that tumbles the hull first cancels the hull's INBOUND velocity along the
    // push direction, and the hit's own delta-V then lands on a hull that starts from rest along it.
    // A hull already moving with the push, or across it, is untouched (B4/B5 clauses unchanged).
    if (combatFlag('tumbleFling') && isShoveClassHitstunSource(input.source)) {
      this._cancelInboundVelocity(victim, input);
    }
    // Hull-burst overhaul slice A: whoever knocked this hull loose keeps the credit for as long as
    // it is flying loose — the tumble plus its recovery beat — so a rock or a second hull met after
    // a long flight is still the knocker's kill. This runs for every source: a rock bounce mid-flight
    // extends the tumble, so it extends the credit of the hit that started it (the hold itself only
    // ever extends a live record that is this tumble's cause or is already held; it cannot invent,
    // revive, or transfer credit).
    if (combatFlag('tumbleFling')) {
      const holdTicks = Math.ceil((until - now + TUMBLE_RECOVERY_S) * 60) + 1;
      const cause = input.provenance && Number.isFinite(input.provenance.appliedTick)
        ? input.provenance.appliedTick : null;
      holdImpulseProvenance(victim, (state.tick | 0) + holdTicks, state.tick | 0, cause);
    }

    const profile = resolveFlightProfile(victim, state);
    const body = ensurePhysicsBodySpec(victim);
    const inertia = Math.max(0.1, finite(body && body.inertiaY, finite(profile.inertia, 1)));
    const currentSpin = finite(victim.angVel, 0);
    const sign = input.hitSide === -1 ? -1 : 1;
    queuePhysicsTorqueImpulse(victim, { x: 0, y: inertia * (sign * law.entrySpin - currentSpin), z: 0 },
      input.source === 'collision' || input.source === 'rope_whip'
        ? { kind: 'contact_tumble_entry' } : null);
    writePhysicsControl(victim, tumbleControl(victim, 1 / 60, input.kind));
    // C10: a heavy that was mid-salvo keeps that bearing in its own frame — read before the fire
    // intent is silenced below.
    captureTumbleRakeSeed(state, victim);
    if (victim.data.intent) {
      victim.data.intent.fire = false;
      victim.data.intent.moveX = 0;
      victim.data.intent.moveZ = 0;
    }
    victim.data.tumbledAt = now;

    if (this.bus) {
      const announcement = freezeTumbleAnnouncement({
        victimId: victim.id,
        attackerId: input.attackerId == null ? null : input.attackerId,
        source: input.source,
        cause: input.cause,
        deltaV: finite(input.deltaV),
        hitSide: input.hitSide === -1 ? -1 : 1,
        dirX: finite(input.dirX, NaN),
        dirZ: finite(input.dirZ, NaN),
        worldBody: input.worldBody === true,
        k: law.k,
        mF: law.mF,
        u: law.u,
        spin: law.entrySpin,
        shoveBeatS: law.shoveBeatS,
        durationS: until - startedAt,
        startedAt,
        until,
        provenance: input.provenance,
        tick: state.tick,
        time: now,
      });
      this.bus.emit('combat:tumbled', announcement);
      if (input.kind === MASSLINE_TUMBLE_KIND) this.bus.emit('massline:tumbled', announcement);
      this.bus.emit('audio:cue', { id: 'massline.tumble', position: { x: victim.pos.x, z: victim.pos.z } });
      this.bus.emit('presentation:vfxCue', {
        id: 'ship.tumble',
        lane: input.kind === MASSLINE_TUMBLE_KIND ? 'massline_tumble' : 'hitstun_tumble',
        pos: { x: victim.pos.x, z: victim.pos.z },
        particles: 16,
        lights: 1,
      });
    }
  },

  // C10 — tumble × faction battle line. The sweep geometry is src/ai/tumbleRake.js; this method
  // is the writer half: damage rides the combat kernel with the tumbling hull as the source, the
  // receipt fires the first time the beam crosses a friendly; barkDirector voices it (one bark).
  _tickRake(hull, state) {
    const hits = stepTumbleRake(state, hull, indexedShipLikeScan(state));
    if (!hits.length) return;
    for (const hit of hits) {
      const victim = hit.victim;
      const packet = scalarHitToDamagePacket({
        damage: hit.damage,
        damageType: 'kinetic',
        pos: { x: victim.pos.x, z: victim.pos.z },
        approach: { x: Math.cos(hit.bearing), z: Math.sin(hit.bearing) },
        source: { kind: 'tumble_rake', hullId: hull.id, dwellScale: hit.dwellScale },
      });
      packet.flags = { ignoreFriendlyFire: true };
      this._routeRakeDamage({
        attackerId: hull.id,
        targetId: victim.id,
        packet,
        origin: { kind: 'tumble_rake', id: hull.id },
      });
    }
    const rec = readTumbleRake(hull);
    if (!rec || rec.announced) return;
    rec.announced = true;
    const factionId = hull.factionId || (hull.data && hull.data.factionId) || null;
    const tick = state.tick | 0;
    if (this.bus) {
      this.bus.emit('combat:tumbleRake', Object.freeze({
        hullId: hull.id,
        factionId,
        victims: Object.freeze(hits.map((h) => h.victim.id)),
        tick,
      }));
    }
  },

  _routeRakeDamage(request) {
    const helpers = this.helpers;
    if (helpers && typeof helpers.routeCombatDamage === 'function') return helpers.routeCombatDamage(request);
    if (this.bus) this.bus.emit('combat:routeDamage', request);
    return null;
  },

  _cancelInboundVelocity(victim, input) {
    const dx = finite(input.dirX);
    const dz = finite(input.dirZ);
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-9)) return;
    const nx = dx / len;
    const nz = dz / len;
    // entity.vel is the previous step's mirror: the hit's own impulse has not been folded into it.
    const along = finite(victim.vel && victim.vel.x) * nx + finite(victim.vel && victim.vel.z) * nz;
    if (!(along < -1e-6)) return;
    const mass = massOf(victim);
    const impulse = { x: nx * -along * mass, y: 0, z: nz * -along * mass };
    const state = this.state;
    const tick = state.tick | 0;
    // ONE cancel per hull per tick. Every same-tick hit is applied and then published synchronously,
    // and the body's velocity is not folded back into entity.vel until the next step, so a second
    // hit would re-read the same stale inbound speed and cancel it again (measured by review: three
    // same-tick hits cancelled it three times). The first cancel already brings the hull to rest along
    // the push; later hits in the tick simply add their own delta-V on top.
    const seen = this._floorCancelTick || (this._floorCancelTick = new WeakMap());
    if (seen.get(victim) === tick) return;
    seen.set(victim, tick);
    const port = this.helpers && this.helpers.combatPhysics;
    const provenance = input.provenance && typeof input.provenance === 'object' ? input.provenance : null;
    // The floor rides the HIT's own impulse reason, so the stunt journal groups it with the hit that
    // caused it (same kind, same direction) instead of opening a second root that replaces the
    // hull's recorded velocity with the post-hit reading.
    const reason = FLOOR_REASON_BY_SOURCE[input.source] || 'hitstun_outbound_floor';
    if (port && typeof port.applyImpulse === 'function') {
      port.applyImpulse({ entityId: victim.id, impulse, point: null, reason, tick, provenance });
    } else {
      queuePhysicsImpulse(victim, impulse, { provenance, tick, kind: reason });
    }
  },

  _tickRcsLatches(state) {
    if (!combatFlag('weaponImpulseConsequences')) {
      this._rcsDisrupt = new WeakMap();
      return;
    }
    const ships = (state.entityIndex && state.entityIndex.ships) || state.entityList;
    if (!ships) return;
    const tick = state.tick || 0;
    for (const s of ships) {
      if (!s || s.type !== 'ship' || !s.alive || s.id === state.playerId) continue;
      const prov = readRecentImpulseProvenance(s, tick);
      if (prov && prov.tag === RCS_PROVENANCE && (tick - prov.appliedTick) <= RCS_TRIGGER_MAXAGE_TICKS) {
        const def = WEAPON_BY_ID.get(prov.weaponId);
        const windowTicks = Math.max(1, Math.round((def && def.rcsDisruptS != null ? def.rcsDisruptS : RCS_DEFAULT_S) * 60));
        const until = prov.appliedTick + windowTicks;
        const cur = this._rcsDisrupt.get(s);
        if (!cur || until > cur.until) {
          this._rcsDisrupt.set(s, { until });
          this._clearQuietLatch();
          if (!cur && this.bus) {
            this.bus.emit('presentation:vfxCue', {
              id: 'ship.rcsDisrupt', lane: 'combat', position: { x: s.pos.x, z: s.pos.z },
              particles: 14, lights: 1, magnitude: 1, material: 'ion', targetId: s.id, flashReduced: false,
            });
            this.bus.emit('audio:cue', { id: 'sfx_rcs_disrupt', position: { x: s.pos.x, z: s.pos.z }, gain: 0.5 });
          }
        }
      }
      const latch = this._rcsDisrupt.get(s);
      if (latch && tick > latch.until) this._rcsDisrupt.delete(s);
    }
  },

  // INF-027: the opening ends in stabilization, not in full tactics. The helm keeps damping
  // spin while a fraction of the AI's thrust comes back and guns stay silent;
  // massline:recovered closes the beat so the end of the opening is recognizable.
  _beginRecovery(entity, now, durationS) {
    const recoverUntil = now + TUMBLE_RECOVERY_S;
    if (entity.data) {
      entity.data.recoveringUntil = recoverUntil;
      entity.data.lastTumbleStartedAt = now - durationS;
    }
    if (this.bus) {
      this.bus.emit('massline:tumbleEnd', { victimId: entity.id, durationS, recoverUntil });
      this.bus.emit('massline:recovering', { victimId: entity.id, recoverUntil });
    }
  },

  _onStatusExpired(payload) {
    if (payload.statusId !== TUMBLE_STATUS_ID) return;
    const state = this.state;
    if (!state || state.mode !== 'flight') return;
    const victim = entityById(state, payload.targetId);
    if (!victim || victim.alive === false || victim.id === state.playerId) return;
    const now = finite(state.simTime, state.tick / 60);
    const data = payload.data && typeof payload.data === 'object' ? payload.data : null;
    this._beginRecovery(victim, now, now - finite(data && data.startedAt, now));
  },

  _scheduleTumbleStatus(victim, durationS, data) {
    const kernel = combatKernel(this);
    if (!kernel || !kernel.statuses || !kernel.catalog) return false;
    const runtime = ensureCombatant(this.state, victim, kernel.catalog);
    const durationTicks = Math.max(1, Math.ceil(Math.max(0, durationS) * 60));
    const result = kernel.statuses.schedule(victim, runtime, {
      id: TUMBLE_STATUS_ID,
      stacks: 1,
      durationTicks,
      applyTick: this.state.tick,
      data,
    }, { attackerId: this.state.playerId, actionId: null });
    return !!(result && result.ok);
  },

  _clearTumbleStatus(victim, reason) {
    const kernel = combatKernel(this);
    if (!kernel || !kernel.catalog || !kernel.statuses || typeof kernel.statuses.clear !== 'function') return false;
    const runtime = ensureCombatant(this.state, victim, kernel.catalog);
    return kernel.statuses.clear(victim, runtime, TUMBLE_STATUS_ID, reason);
  },
};

// A thrown body carries the thrower's credit when it is live, non-player and of a type the
// sling can actually launch: ships and drones tumble; asteroids, wrecks and payload pods
// (lootShards spawn pods as `payload` bodies) do not, and need the separate flight hold.
function canCarryThrowCredit(state, victim) {
  return !!(victim && victim.alive !== false && victim.data
    && state.playerId != null && victim.id !== state.playerId
    && (victim.type === 'ship' || victim.type === 'drone'
      || victim.type === 'asteroid' || victim.type === 'wreck' || victim.type === 'payload'));
}

function freezeTumbleAnnouncement(payload) {
  const provenance = payload.provenance && typeof payload.provenance === 'object'
    ? Object.freeze({ ...payload.provenance })
    : null;
  return Object.freeze({
    schemaVersion: 1,
    victimId: payload.victimId,
    attackerId: payload.attackerId == null ? null : payload.attackerId,
    source: payload.source,
    cause: payload.cause,
    deltaV: finite(payload.deltaV),
    hitSide: payload.hitSide === -1 ? -1 : 1,
    dirX: finite(payload.dirX, NaN),
    dirZ: finite(payload.dirZ, NaN),
    worldBody: payload.worldBody === true,
    k: finite(payload.k),
    mF: finite(payload.mF),
    u: finite(payload.u),
    spin: finite(payload.spin),
    shoveBeatS: finite(payload.shoveBeatS),
    durationS: finite(payload.durationS),
    startedAt: finite(payload.startedAt),
    until: finite(payload.until),
    provenance,
    tick: finite(payload.tick),
    time: finite(payload.time),
  });
}

function clearRecovery(entity) {
  if (entity && entity.data && entity.data.recoveringUntil != null) delete entity.data.recoveringUntil;
}

// Retained control literal: writePhysicsControl copies every field into its own retained command
// record before returning, so callers never observe this object.
const RECOVERY_CONTROL_SCRATCH = {
  mode: 'tumbling',
  force: { x: 0, y: 0, z: 0 },
  torque: { x: 0, y: 0, z: 0 },
  source: 'hitstun',
};

// Hull-burst overhaul slice A (owner, 2026-09-29): "the ship tumbling out of control ... not being
// acted on by its own propulsion". While the helm is lost the hull commands no thrust AND no torque:
// the entry spin the hit gave it carries it round, slowed only by a token angular drag (the physics
// owner drops the ship material's RCS-model damping to 0.05/s while the control mode is 'tumbling'),
// and the real thrusters that damp the spin are the recovery beat's.
// Before this the active tumble wrote a full yaw-brake counter-torque from its first tick, so a hull
// that took a 6 rad/s entry spin was back to ~0 within 0.2 s and a blasted ship never visibly
// tumbled (feel.fling_scene: 0.59 turns over a 2.8 s stun). Same retained-literal law as
// RECOVERY_CONTROL_SCRATCH: writePhysicsControl copies every field before returning.
const FREE_TUMBLE_CONTROL = {
  mode: 'tumbling',
  force: { x: 0, y: 0, z: 0 },
  torque: { x: 0, y: 0, z: 0 },
  source: 'hitstun_free',
};

function tumbleControl(entity, dt, kind) {
  if (!combatFlag('tumbleFling')) return recoveryControl(entity, dt, kind);
  FREE_TUMBLE_CONTROL.source = kind === MASSLINE_TUMBLE_KIND ? 'massline_tumble_free' : 'hitstun_free';
  return FREE_TUMBLE_CONTROL;
}

function recoveryControl(entity, dt, kind) {
  const profile = resolveFlightProfile(entity);
  const propulsion = resolvePropulsionProfile(entity);
  const body = ensurePhysicsBodySpec(entity);
  const inertia = Math.max(0.1, finite(body && body.inertiaY, finite(profile.inertia, 1)));
  const authority = measureThrusterAuthority(entity);
  const yaw = clamp(finite(authority && authority.yaw, 1), 0, 1);
  const maxAlpha = positive(propulsion && propulsion.yawBrake, finite(profile.angularBrake, 8)) * Math.max(0.05, yaw);
  const error = -finite(entity.angVel, 0);
  const alpha = clamp(error / Math.max(dt, 1 / 120), -maxAlpha, maxAlpha);
  // `+ 0` folds -0 (from -angVel at exact rest) into +0 without masking NaN.
  RECOVERY_CONTROL_SCRATCH.torque.y = alpha * inertia + 0;
  RECOVERY_CONTROL_SCRATCH.source = kind === MASSLINE_TUMBLE_KIND ? 'massline_tumble' : 'hitstun';
  return RECOVERY_CONTROL_SCRATCH;
}

function combatKernel(host) {
  const combat = host.registry && host.registry.get && host.registry.get('combat');
  if (combat && combat.kernel) return combat.kernel;
  const actions = host.registry && host.registry.get && host.registry.get('actions');
  return actions && actions.kernel ? actions.kernel : null;
}

function isNpcDrifting(state, entity) {
  if (!entity || entity.alive === false || entity.id === state.playerId) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  const runtime = state.combat && state.combat.entities && state.combat.entities[String(entity.id)];
  return !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
}

function entityById(state, id) {
  return state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) || null : null;
}

function massOf(entity) {
  return positive(entity && (entity.physicsBody && entity.physicsBody.mass || entity.mass), 1);
}

// INF-044 — resolve the whip tumble's spin side from the receipt's contact read. The kick
// direction is the incoming relative velocity (the way the victim gets knocked); the contact
// offset is the receipt's hull point. Legacy receipts without geometry fall back to id parity
// inside signedHitSide, preserving the old behavior exactly where there is nothing to read.
function whipReceiptHitSide(victim, payload) {
  const vel = payload && payload.vel;
  const pos = payload && payload.pos;
  if (victim && vel && pos
    && Number.isFinite(vel.x) && Number.isFinite(vel.z)
    && Number.isFinite(pos.x) && Number.isFinite(pos.z)
    && Math.hypot(vel.x, vel.z) > 1e-9) {
    return signedHitSide(victim, { x: vel.x, z: vel.z }, { pos: { x: pos.x, z: pos.z } }, victim.id);
  }
  return numericParity(payload && payload.victimId) ? 1 : -1;
}

function numericParity(value) {
  if (Number.isFinite(value)) return Math.abs(Math.trunc(value)) % 2;
  const text = String(value == null ? '' : value);
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
  return sum % 2;
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function finite(v, fb = 0) { return Number.isFinite(v) ? v : fb; }
function positive(value, fallback = 1) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
