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
  pendingYawImpulse,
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
  measureHitLeverArm,
  readRecentImpulseProvenance,
  recordImpulseProvenance,
  resolveHitstunLaw,
  signedHitSide,
  tumbleYawKick,
  boundedYawKick,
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
// TUMBLE-ANIM-1: three-phase deterministic tumble parameters owned by the sim.
// Phase 1 (in): spin-up ramp ~110-200 ms scaling with hull mass.
// Phase 2 (over): angular momentum carried by the body with natural mass-scaled decay.
// Phase 3 (out): pilot fights back in 2-3 opposing RCS bursts, then snaps nose back with
// a small overshoot and settle. Recovery scales with residual spin and braking authority,
// so heavies recover noticeably slower.
const TUMBLE_TWO_PI = Math.PI * 2;
export const TUMBLE_IN_MIN_S = 0.11;
export const TUMBLE_IN_MAX_S = 0.20;
export const TUMBLE_RECOVERY_MIN_S = 0.55;
export const TUMBLE_RECOVERY_MAX_S = 2.40;
export const TUMBLE_RECOVERY_ARREST_FRAC = 0.68;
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
        clearTumbleMirrorEntry(state, e.id);
        tumbleActive = false;
      }
      if (!e.alive) {
        clearRecovery(e);
        clearTumbleMirrorEntry(state, e.id);
        continue;
      }

      if (tumbleActive) {
        const elapsed = now - finite(tumble.data && tumble.data.startedAt, now);
        if (now >= finite(tumble.data && tumble.data.until, now)) {
          const expiredData = tumble.data || null;
          this._clearTumbleStatus(e, 'duration_elapsed');
          this._beginRecovery(e, now, elapsed, expiredData);
          tumbleActive = false;
        }
      }
      // C10: the frozen point-defence solution lives exactly as long as the tumble does.
      if (!tumbleActive && e.data && (e.data.tumbleRake || e.data.tumbleRakeSeed)) clearTumbleRake(e);
      if (!tumbleActive && !drifting && !rcs && !isRecovering(state, e) && !recoveryMarker) continue;

      if (tumbleActive) {
        if (tumble.data) {
          stepActiveTumbleKinematics(tumble.data, dt, now);
          e.pitch = tumble.data.pitchAngle;
          e.bank = tumble.data.rollAngle;
          publishTumbleMirrorActive(state, e.id, tumble.data, tumble.attackerId);
        }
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
        // TUMBLE-ANIM-1 / INF-027 stabilization: advance sim-owned pulsed RCS arrest and
        // nose snap-back, damp spin through real thruster authority, and hold guns silent.
        stepRecoveryKinematics(e, state, dt, now);
        const rec = e.data && e.data.tumbleRecover;
        if (rec) {
          e.pitch = rec.pitchAngle;
          e.bank = rec.rollAngle;
          publishTumbleMirrorRecover(state, e.id, rec);
        }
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
        normalizeSettledAngles(e);
        clearTumbleMirrorEntry(state, e.id);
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

    if (state.combat && state.combat.tumble) {
      pruneTumbleMirror(state);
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
    const vel = payload && payload.vel;
    const pos = payload && payload.pos;
    const leverArm = victim && vel && pos
      && Number.isFinite(vel.x) && Number.isFinite(vel.z)
      && Number.isFinite(pos.x) && Number.isFinite(pos.z)
      ? measureHitLeverArm(victim, { x: vel.x, z: vel.z }, { pos: { x: pos.x, z: pos.z } })
      : null;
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
      leverArm,
      dirX: vel && Number.isFinite(vel.x) ? vel.x : undefined,
      dirZ: vel && Number.isFinite(vel.z) ? vel.z : undefined,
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
      leverArm: Number.isFinite(payload.leverArm) ? clamp(payload.leverArm, -1, 1) : null,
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
      rec = { at: now, x: 0, z: 0, hits: 0, leverWeighted: 0, leverWeight: 0 };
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
    if (Number.isFinite(input.leverArm)) {
      rec.leverWeighted += clamp(input.leverArm, -1, 1) * dv;
      rec.leverWeight += dv;
    }
    const total = Math.hypot(rec.x, rec.z);
    if (!(total > dv) || rec.hits < 2) return false;
    input.lastHitDeltaV = dv;
    input.deltaV = total;
    input.dirX = rec.x / total;
    input.dirZ = rec.z / total;
    input.burstHits = rec.hits;
    if (rec.leverWeight > 1e-6) {
      input.leverArm = clamp(rec.leverWeighted / rec.leverWeight, -1, 1);
      if (Math.abs(input.leverArm) > 1e-4) input.hitSide = input.leverArm < 0 ? -1 : 1;
    }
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
    const contactArm = input.leverArm;
    if (!existing && !recovering && isShoveClassHitstunSource(input.source)) {
      this._accumulateShoveBurst(victim, input, now);
    }
    // Shove-class hits (the delivered-impulse weapon family) extend the helm loss to the coast
    // that carries a light victim about one screen off its line (SHOVE_BEAT_LAW); every other
    // source keeps the base law alone.
    const measuredLeverArm = Number.isFinite(input.leverArm) ? clamp(input.leverArm, -1, 1) : null;
    const resolvedHitSide = measuredLeverArm != null && Math.abs(measuredLeverArm) > 1e-4
      ? (measuredLeverArm < 0 ? -1 : 1)
      : (input.hitSide === -1 ? -1 : 1);
    const law = resolveHitstunLaw({
      deltaV: input.deltaV,
      victimCruise: cruise,
      attackerMass: input.attackerMass,
      victimMass: massOf(victim),
      worldBody: input.worldBody === true,
      shove: isShoveClassHitstunSource(input.source),
      // fh2-strike-drift: a rope throw/whip is a launch — it earns the ballistic beat
      // (one screen of uncontrolled coast) exactly like a shove-class hit does.
      launch: input.source === 'rope_throw' || input.source === 'rope_whip',
      chainCount,
      recovering,
      leverArm: measuredLeverArm,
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
    const startRot = existing && existing.data && Number.isFinite(existing.data.startRot)
      ? existing.data.startRot
      : finite(victim.rot, 0);
    const kin = resolveTumbleKinematicsConfig(victim, state);
    const body = ensurePhysicsBodySpec(victim);
    const inertia = Math.max(0.1, Number.isFinite(body?.inertiaY)
      ? body.inertiaY : finite(resolveFlightProfile(victim, state).inertia, 1));
    // The gun port applies its point impulse directly to the body. Shunts
    // enqueue their own torque. Neither should receive a second kick here.
    const ownsYaw = input.provenance?.tag === 'inertial_shunt'
      || (input.source === 'gun' && contactArm != null);
    const currentSpin = finite(victim.angVel, 0)
      + pendingYawImpulse(victim) / inertia;
    // Burst damage affects the stun clock. Only the current contact adds momentum.
    const yawKick = ownsYaw ? 0 : contactArm == null
      ? (existing || recovering
        ? boundedYawKick(resolvedHitSide * law.entrySpin, currentSpin)
        : resolvedHitSide * law.entrySpin - currentSpin)
      : tumbleYawKick(contactArm, victim.radius, massOf(victim) * input.lastHitDeltaV,
        inertia, currentSpin, law.entrySpin);
    const spin = Math.abs(currentSpin + yawKick);
    const flipSpin = Number.isFinite(law.flipSpin) ? law.flipSpin : law.entrySpin;
    const axes = resolveImpulseFlipVelocities({
      dirX: dirLen > 1e-6 ? finite(input.dirX, 0) / dirLen : finite(velX + impulseX, 0),
      dirZ: dirLen > 1e-6 ? finite(input.dirZ, 0) / dirLen : finite(velZ + impulseZ, 0),
      rot: finite(victim.rot, startRot),
      hitSide: resolvedHitSide,
      leverArm: measuredLeverArm,
      flipSpin,
    });
    const prevRecover = victim.data && victim.data.tumbleRecover ? victim.data.tumbleRecover : null;
    const prevData = existing && existing.data ? existing.data : prevRecover;
    const hasCarry = !!(prevData && Number.isFinite(prevData.pitchAngle) && Number.isFinite(prevData.rollAngle));
    const initPitchAngle = hasCarry ? prevData.pitchAngle : 0;
    const initRollAngle = hasCarry ? prevData.rollAngle : 0;
    const startPitchVel = hasCarry ? finite(prevData.pitchVel, 0) : 0;
    const startRollVel = hasCarry ? finite(prevData.rollVel, 0) : 0;
    const targetPitchVel = hasCarry
      ? clamp(startPitchVel * 0.45 + axes.pitchVel, -7.8, 7.8)
      : axes.pitchVel;
    const targetRollVel = hasCarry
      ? clamp(startRollVel * 0.45 + axes.rollVel, -6.2, 6.2)
      : axes.rollVel;
    const inDurationS = hasCarry
      ? Math.max(1 / 60, Math.round(kin.inDurationS * 0.65 * 60) / 60)
      : kin.inDurationS;
    const tumbleStatusData = {
      kind: input.kind,
      startedAt,
      until,
      cause: input.cause,
      source: input.source,
      spin,
      flipSpin,
      leverArm: measuredLeverArm,
      u: law.u,
      k: law.k,
      mF: law.mF,
      shoveBeatS: law.shoveBeatS,
      chainCount,
      dirX: Number.isFinite(input.dirX) ? input.dirX : null,
      dirZ: Number.isFinite(input.dirZ) ? input.dirZ : null,
      hitSide: resolvedHitSide,
      startRot,
      startSpeed: existing && existing.data && Number.isFinite(existing.data.startSpeed)
        ? existing.data.startSpeed
        : measuredStartSpeed,
      // Integrated 3-phase tumble state owned by sim (deterministic, no RNG).
      phase: 'in',
      inStartedAt: now,
      inDurationS,
      startPitchVel,
      startRollVel,
      targetPitchVel,
      targetRollVel,
      tumbleDrag: kin.tumbleDrag,
      pitchAngle: initPitchAngle,
      rollAngle: initRollAngle,
      pitchVel: startPitchVel,
      rollVel: startRollVel,
      updatedAt: now,
    };
    const scheduled = this._scheduleTumbleStatus(victim, until - now, tumbleStatusData);
    if (!scheduled) return;
    victim.pitch = initPitchAngle;
    victim.bank = initRollAngle;
    publishTumbleMirrorActive(state, victim.id, tumbleStatusData, state.playerId);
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
      // Hold through the active tumble now; _beginRecovery extends the hold to the exact
      // spin-and-mass-scaled recovery window once the residual spin at tumble end is known.
      const holdTicks = Math.ceil((until - now) * 60) + 1;
      const cause = input.provenance && Number.isFinite(input.provenance.appliedTick)
        ? input.provenance.appliedTick : null;
      holdImpulseProvenance(victim, (state.tick | 0) + holdTicks, state.tick | 0, cause);
    }

    if (yawKick !== 0) queuePhysicsTorqueImpulse(victim, { x: 0, y: inertia * yawKick, z: 0 },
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
        hitSide: resolvedHitSide,
        leverArm: measuredLeverArm,
        dirX: finite(input.dirX, NaN),
        dirZ: finite(input.dirZ, NaN),
        worldBody: input.worldBody === true,
        k: law.k,
        mF: law.mF,
        u: law.u,
        spin,
        flipSpin,
        inDurationS,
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
        targetId: victim.id,
        dirX: Number.isFinite(input.dirX) ? input.dirX : 0,
        dirZ: Number.isFinite(input.dirZ) ? input.dirZ : 0,
        u: law.u,
        particles: 12,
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

  // TUMBLE-ANIM-1 / INF-027: the opening ends in stabilization, not in full tactics.
  // Recovery duration scales with the residual spin it has to kill and the hull's braking
  // authority (so heavies recover slower). The sim steps 2-3 opposing RCS braking pulses,
  // then snaps the nose back toward its heading with a small overshoot and settle.
  _beginRecovery(entity, now, durationS, tumbleData = null) {
    this._clearQuietLatch();
    const state = this.state;
    const hasAngles = !!(tumbleData && Number.isFinite(tumbleData.pitchAngle) && Number.isFinite(tumbleData.rollAngle));
    const pitchAngle = hasAngles ? tumbleData.pitchAngle : finite(entity.pitch, 0);
    const rollAngle = hasAngles ? tumbleData.rollAngle : finite(entity.bank, 0);
    const pitchVel = hasAngles
      ? finite(tumbleData.pitchVel, 0)
      : finite(tumbleData && tumbleData.spin, finite(entity.angVel, 0)) * 0.65;
    const rollVel = hasAngles ? finite(tumbleData.rollVel, 0) : 0;
    const residualSpin = Math.max(Math.hypot(pitchVel, rollVel), Math.abs(finite(entity.angVel, 0)));
    const recoveryS = resolveTumbleRecoveryDurationS(entity, residualSpin, state);
    const recoverUntil = now + recoveryS;
    if (combatFlag('tumbleFling') && state) {
      const holdTicks = Math.ceil(recoveryS * 60) + 1;
      holdImpulseProvenance(entity, (state.tick | 0) + holdTicks, state.tick | 0, null);
    }
    const pulseCount = residualSpin >= 2.2 ? 3 : 2;
    const flipSign = Math.abs(pitchVel) > 1e-4
      ? Math.sign(pitchVel)
      : (tumbleData && tumbleData.hitSide === -1 ? -1 : 1);
    const yawVal = finite(entity.angVel, 0);
    const yawSign = Math.abs(yawVal) > 1e-4
      ? Math.sign(yawVal)
      : (tumbleData && tumbleData.hitSide === -1 ? -1 : 1);
    const startRot = tumbleData && Number.isFinite(tumbleData.startRot)
      ? tumbleData.startRot
      : finite(entity.rot, 0);
    const desiredHeading = resolveRecoveryHeading(entity, state, startRot);
    if (entity.data) {
      entity.data.recoveringUntil = recoverUntil;
      entity.data.lastTumbleStartedAt = finite(tumbleData?.startedAt, now - durationS);
      entity.data.tumbleRecover = {
        startedAt: now,
        until: recoverUntil,
        durationS: recoveryS,
        pulseCount,
        arrestFrac: TUMBLE_RECOVERY_ARREST_FRAC,
        pulseIndex: 0,
        pulseIntensity: 0,
        initialSpin: residualSpin,
        pitchAngle,
        rollAngle,
        pitchVel,
        rollVel,
        arrestLocked: false,
        arrestPitch: pitchAngle,
        arrestRoll: rollAngle,
        targetPitch: Math.round(pitchAngle / TUMBLE_TWO_PI) * TUMBLE_TWO_PI,
        targetRoll: Math.round(rollAngle / TUMBLE_TWO_PI) * TUMBLE_TWO_PI,
        flipSign,
        yawSign,
        startRot,
        desiredHeading,
        noseOvershoot: 0,
        settlePhase: 0,
        updatedAt: now,
      };
      entity.pitch = pitchAngle;
      entity.bank = rollAngle;
      publishTumbleMirrorRecover(state, entity.id, entity.data.tumbleRecover);
    }
    if (this.bus) {
      this.bus.emit('massline:tumbleEnd', { victimId: entity.id, durationS, recoverUntil, recoveryS, pulseCount });
      this.bus.emit('massline:recovering', {
        victimId: entity.id,
        startedAt: now,
        recoverUntil,
        recoveryS,
        pulseCount,
        arrestFrac: TUMBLE_RECOVERY_ARREST_FRAC,
        flipSign,
        yawSign,
        initialSpin: residualSpin,
      });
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
    this._beginRecovery(victim, now, now - finite(data && data.startedAt, now), data);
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
    leverArm: Number.isFinite(payload.leverArm) ? clamp(payload.leverArm, -1, 1) : null,
    dirX: finite(payload.dirX, NaN),
    dirZ: finite(payload.dirZ, NaN),
    worldBody: payload.worldBody === true,
    k: finite(payload.k),
    mF: finite(payload.mF),
    u: finite(payload.u),
    spin: finite(payload.spin),
    flipSpin: finite(payload.flipSpin, finite(payload.spin)),
    inDurationS: finite(payload.inDurationS, 0.133),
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
  if (!entity || !entity.data) return;
  if (entity.data.recoveringUntil != null) delete entity.data.recoveringUntil;
  if (entity.data.tumbleRecover != null) delete entity.data.tumbleRecover;
}

function normalizeSettledAngles(entity) {
  if (!entity) return;
  entity.pitch = 0;
  entity.bank = 0;
}

// Hot worker->main presentation mirror leaf under `state.combat.tumble`.
// `state.combat.entities` exceeds DOMAIN_COLD_BYTES in Swarm (60-tick / 1.0 s cadence) and
// `entity.data` does not replicate after spawn. Keeping ONLY live tumbling/recovering ships
// in `state.combat.tumble` keeps the leaf under DOMAIN_WARM_BYTES so presentation and VFX
// receive every active tumble phase and recovery RCS pulse at 60 Hz across the worker lane.
function publishTumbleMirrorActive(state, entityId, data, attackerId) {
  if (!state || !state.combat || entityId == null || !data) return;
  const bag = state.combat.tumble || (state.combat.tumble = {});
  const key = String(entityId);
  const prev = bag[key];
  const entry = prev && prev.mode === 'tumbling' ? prev : (bag[key] = { mode: 'tumbling' });
  entry.cause = typeof data.cause === 'string' ? data.cause : null;
  entry.attackerId = attackerId == null ? null : attackerId;
  entry.startedAt = finite(data.startedAt, 0);
  entry.until = finite(data.until, 0);
  entry.spin = finite(data.spin, 0);
  entry.flipSpin = finite(data.flipSpin, entry.spin);
  entry.leverArm = Number.isFinite(data.leverArm) ? data.leverArm : null;
  entry.dirX = Number.isFinite(data.dirX) ? data.dirX : null;
  entry.dirZ = Number.isFinite(data.dirZ) ? data.dirZ : null;
  entry.hitSide = data.hitSide === -1 ? -1 : 1;
  entry.startRot = Number.isFinite(data.startRot) ? data.startRot : null;
  entry.startSpeed = Number.isFinite(data.startSpeed) ? data.startSpeed : null;
  entry.phase = typeof data.phase === 'string' ? data.phase : 'in';
  entry.inDurationS = finite(data.inDurationS, 0.133);
  entry.tumbleDrag = finite(data.tumbleDrag, 0.25);
  entry.pitchAngle = finite(data.pitchAngle, 0);
  entry.rollAngle = finite(data.rollAngle, 0);
  entry.pitchVel = finite(data.pitchVel, 0);
  entry.rollVel = finite(data.rollVel, 0);
  entry.updatedAt = finite(data.updatedAt, 0);
}

function publishTumbleMirrorRecover(state, entityId, rec) {
  if (!state || !state.combat || entityId == null || !rec) return;
  const bag = state.combat.tumble || (state.combat.tumble = {});
  const key = String(entityId);
  const prev = bag[key];
  const entry = prev && prev.mode === 'recover' ? prev : (bag[key] = { mode: 'recover' });
  entry.startedAt = finite(rec.startedAt, 0);
  entry.until = finite(rec.until, 0);
  entry.durationS = finite(rec.durationS, 0.9);
  entry.pulseCount = rec.pulseCount | 0;
  entry.arrestFrac = finite(rec.arrestFrac, TUMBLE_RECOVERY_ARREST_FRAC);
  entry.pulseIndex = rec.pulseIndex | 0;
  entry.pulseIntensity = finite(rec.pulseIntensity, 0);
  entry.initialSpin = finite(rec.initialSpin, 0);
  entry.pitchAngle = finite(rec.pitchAngle, 0);
  entry.rollAngle = finite(rec.rollAngle, 0);
  entry.pitchVel = finite(rec.pitchVel, 0);
  entry.rollVel = finite(rec.rollVel, 0);
  entry.arrestLocked = rec.arrestLocked === true;
  entry.arrestPitch = finite(rec.arrestPitch, 0);
  entry.arrestRoll = finite(rec.arrestRoll, 0);
  entry.targetPitch = finite(rec.targetPitch, 0);
  entry.targetRoll = finite(rec.targetRoll, 0);
  entry.flipSign = rec.flipSign === -1 ? -1 : 1;
  entry.yawSign = rec.yawSign === -1 ? -1 : 1;
  entry.noseOvershoot = finite(rec.noseOvershoot, 0);
  entry.settlePhase = finite(rec.settlePhase, 0);
  entry.updatedAt = finite(rec.updatedAt, 0);
}

function clearTumbleMirrorEntry(state, entityId) {
  const bag = state && state.combat && state.combat.tumble;
  if (!bag || entityId == null) return;
  const key = String(entityId);
  if (Object.prototype.hasOwnProperty.call(bag, key)) delete bag[key];
}

function pruneTumbleMirror(state) {
  const bag = state && state.combat && state.combat.tumble;
  if (!bag) return;
  for (const key in bag) {
    if (!Object.prototype.hasOwnProperty.call(bag, key)) continue;
    const numId = Number(key);
    const e = entityById(state, Number.isFinite(numId) ? numId : key) || entityById(state, key);
    if (!e || e.alive === false || (!readTumbleStatus(state, e) && !isRecovering(state, e))) {
      delete bag[key];
    }
  }
}

/**
 * Pure deterministic mass-class kinematics parameters for the tumble's spin-up ramp
 * (`inDurationS`, ~110-200 ms) and natural angular-momentum decay (`tumbleDrag`).
 */
export function resolveTumbleKinematicsConfig(entity, state = null) {
  const mass = massOf(entity);
  const massNorm = clamp((Math.sqrt(mass / 16) - 1) / 1.5, 0, 1);
  const inDurationS = Math.round((TUMBLE_IN_MIN_S + massNorm * (TUMBLE_IN_MAX_S - TUMBLE_IN_MIN_S)) * 60) / 60;
  const tumbleDrag = clamp(0.29 - massNorm * 0.12, 0.16, 0.29);
  const profile = resolveFlightProfile(entity, state);
  const propulsion = resolvePropulsionProfile(entity);
  const yawBrake = positive(propulsion && propulsion.yawBrake, finite(profile.angularBrake, 8));
  return { mass, massNorm, inDurationS, tumbleDrag, yawBrake };
}

/**
 * Recovery duration scales with the residual spin the pilot has to kill and inversely with
 * the hull's real braking authority & mass, so heavies and violent spins recover slower.
 */
export function resolveTumbleRecoveryDurationS(entity, residualSpin, state = null) {
  const profile = resolveFlightProfile(entity, state);
  const propulsion = resolvePropulsionProfile(entity);
  const authority = measureThrusterAuthority(entity);
  const yaw = clamp(finite(authority && authority.yaw, 1), 0, 1);
  const maxAlpha = positive(propulsion && propulsion.yawBrake, finite(profile.angularBrake, 8)) * Math.max(0.15, yaw);
  const mass = massOf(entity);
  const massSlowdown = clamp(Math.pow(mass / 16, 0.32), 0.85, 2.4);
  const effectiveBrake = Math.max(1.8, maxAlpha / massSlowdown);
  const spinMag = Math.max(0, finite(residualSpin, 0));
  const arrestS = (spinMag / effectiveBrake) * 1.85;
  const settleS = clamp(0.28 + 0.14 * (massSlowdown - 1), 0.26, 0.48);
  const raw = clamp(0.32 + arrestS + settleS, TUMBLE_RECOVERY_MIN_S, TUMBLE_RECOVERY_MAX_S);
  return Math.ceil(raw * 10 - 1e-12) / 10;
}

/**
 * Pure two-sub-beat recovery schedule:
 *  - [0, arrestFrac): 2 or 3 crisp opposing RCS burn-coast pulses that arrest residual spin;
 *  - [arrestFrac, 1]: nose snap-back with a small damped overshoot and one final trim puff.
 */
export function resolveRecoveryPulseState(progress, pulseCount = 2, arrestFrac = TUMBLE_RECOVERY_ARREST_FRAC) {
  const u = clamp(finite(progress, 0), 0, 1);
  const count = Math.max(2, Math.min(3, Math.trunc(finite(pulseCount, 2))));
  const split = clamp(finite(arrestFrac, TUMBLE_RECOVERY_ARREST_FRAC), 0.45, 0.85);
  if (u < split) {
    const slot = (u / split) * count;
    const pulseIndex = Math.min(count - 1, Math.floor(slot));
    const local = slot - pulseIndex;
    let pulseIntensity = 0;
    if (local >= 0.08 && local <= 0.66) {
      const phase = (local - 0.08) / 0.58;
      pulseIntensity = Math.pow(Math.sin(Math.PI * phase), 0.7);
    }
    return { subPhase: 'arrest', pulseIndex, pulseIntensity, settleU: 0 };
  }
  const settleU = clamp((u - split) / Math.max(1e-4, 1 - split), 0, 1);
  let pulseIntensity = 0;
  if (settleU >= 0.46 && settleU <= 0.72) {
    pulseIntensity = 0.58 * Math.sin(Math.PI * (settleU - 0.46) / 0.26);
  }
  return {
    subPhase: 'settle',
    pulseIndex: pulseIntensity > 0 ? count : -1,
    pulseIntensity,
    settleU,
  };
}

/**
 * C1-smooth underdamped settle curve: 0 at s=0, crosses 1.0 at s=0.40, overshoots to ~1.113
 * at s=0.60, and settles to exact 1.0 with zero velocity at s=1.0.
 */
export function overshootSettleCurve(s) {
  const t = clamp(finite(s, 0), 0, 1);
  const rem = 1 - t;
  return 1 - rem * rem * Math.cos(1.25 * Math.PI * t);
}

function resolveImpulseFlipVelocities({ dirX, dirZ, rot, hitSide, leverArm, flipSpin }) {
  let dx = finite(dirX, 0);
  let dz = finite(dirZ, 0);
  const len = Math.hypot(dx, dz);
  if (len > 1e-6) {
    dx /= len;
    dz /= len;
  } else {
    dx = Math.cos(finite(rot, 0));
    dz = Math.sin(finite(rot, 0));
  }
  const r = finite(rot, 0);
  const cosR = Math.cos(r);
  const sinR = Math.sin(r);
  // Impulse vector projected into ship-local axes (+X nose, +Z starboard).
  const localFwd = dx * cosR + dz * sinR;
  const localLat = -dx * sinR + dz * cosR;
  const side = hitSide === -1 ? -1 : 1;
  const armAbs = Number.isFinite(leverArm) ? clamp(Math.abs(leverArm), 0, 1) : 0.45;
  // Primary motion is end-over-end around the ship's lateral axis (hull.rotation.z pitch):
  // struck in the nose (localFwd < 0) -> nose kicks up and over backward (+pitch);
  // struck in the stern (localFwd > 0) -> nose pitches down and over forward (-pitch);
  // pure broadside -> deterministic sign from hitSide/lever arm.
  const pitchDir = Math.abs(localFwd) > 0.15 ? (localFwd < 0 ? 1 : -1) : side;
  const pitchWeight = 0.72 + 0.28 * Math.abs(localFwd);
  // Secondary roll coupling from lateral blow (broadside/diagonal shove), amplified by
  // off-centre lever arm; pure fore/aft strikes pitch cleanly end-over-end with zero barrel roll.
  const rollDir = Math.abs(localLat) > 0.15 ? (localLat > 0 ? 1 : -1) : side;
  const rollWeight = clamp(Math.abs(localLat) * (0.45 + 0.25 * armAbs), 0, 0.65);
  const rate = Math.max(0, finite(flipSpin, 0));
  return {
    pitchVel: pitchDir * rate * pitchWeight,
    rollVel: rollDir * rate * rollWeight,
  };
}

function stepActiveTumbleKinematics(data, dt, now) {
  if (!data || !Number.isFinite(data.pitchAngle) || !Number.isFinite(data.rollAngle)) return;
  const stepDt = Math.max(0, Math.min(0.1, finite(dt, 1 / 60)));
  const inDur = Math.max(1 / 60, finite(data.inDurationS, 0.133));
  const inAge = Math.max(0, now - finite(data.inStartedAt, finite(data.startedAt, now)));
  if (inAge < inDur) {
    data.phase = 'in';
    const frac = clamp(inAge / inDur, 0, 1);
    const ease = 1 - (1 - frac) * (1 - frac);
    data.pitchVel = finite(data.startPitchVel, 0) + (finite(data.targetPitchVel, 0) - finite(data.startPitchVel, 0)) * ease;
    data.rollVel = finite(data.startRollVel, 0) + (finite(data.targetRollVel, 0) - finite(data.startRollVel, 0)) * ease;
  } else {
    if (data.phase === 'in') {
      data.phase = 'over';
      data.pitchVel = finite(data.targetPitchVel, data.pitchVel);
      data.rollVel = finite(data.targetRollVel, data.rollVel);
    }
    const drag = clamp(finite(data.tumbleDrag, 0.25), 0.08, 0.6);
    const decay = Math.exp(-drag * stepDt);
    data.pitchVel *= decay;
    data.rollVel *= decay;
  }
  data.pitchAngle += data.pitchVel * stepDt;
  data.rollAngle += data.rollVel * stepDt;
  data.updatedAt = now;
}

function resolveRecoveryHeading(entity, state, fallbackRot = 0) {
  const data = entity && entity.data;
  const targetId = data && (data.targetId ?? (data.ai && data.ai.targetId));
  if (targetId != null && state && entity && entity.pos) {
    const tgt = entityById(state, targetId);
    if (tgt && tgt.alive !== false && tgt.pos) {
      const dx = finite(tgt.pos.x) - finite(entity.pos.x);
      const dz = finite(tgt.pos.z) - finite(entity.pos.z);
      if (Math.hypot(dx, dz) > 1e-3) return Math.atan2(dz, dx);
    }
  }
  const intent = data && data.intent;
  if (intent && Math.hypot(finite(intent.moveX), finite(intent.moveZ)) > 0.05) {
    return Math.atan2(finite(intent.moveZ), finite(intent.moveX));
  }
  if (entity && entity.vel && Math.hypot(finite(entity.vel.x), finite(entity.vel.z)) > 10) {
    return Math.atan2(finite(entity.vel.z), finite(entity.vel.x));
  }
  return finite(fallbackRot, finite(entity && entity.rot, 0));
}

function stepRecoveryKinematics(entity, state, dt, now) {
  const rec = entity && entity.data && entity.data.tumbleRecover;
  if (!rec) return;
  const stepDt = Math.max(0, Math.min(0.1, finite(dt, 1 / 60)));
  const span = Math.max(1 / 60, finite(rec.durationS, finite(rec.until, now) - finite(rec.startedAt, now)));
  const u = clamp((now - finite(rec.startedAt, now)) / span, 0, 1);
  const pulse = resolveRecoveryPulseState(u, rec.pulseCount, rec.arrestFrac);
  rec.pulseIndex = pulse.pulseIndex;
  rec.pulseIntensity = pulse.pulseIntensity;
  rec.settlePhase = pulse.settleU;
  if (pulse.subPhase === 'arrest') {
    const arrestDur = Math.max(0.15, span * clamp(finite(rec.arrestFrac, TUMBLE_RECOVERY_ARREST_FRAC), 0.45, 0.85));
    // Concentrate spin arrest into the 2-3 opposing RCS burns (~0.417 duty factor) so the hull
    // visibly decelerates in distinct bursts with brief coast beats between them.
    const dampRate = (2.6 / (arrestDur * 0.417)) * (0.04 + 0.96 * pulse.pulseIntensity);
    const factor = Math.exp(-dampRate * stepDt);
    rec.pitchVel = finite(rec.pitchVel, 0) * factor;
    rec.rollVel = finite(rec.rollVel, 0) * factor;
    rec.pitchAngle = finite(rec.pitchAngle, 0) + rec.pitchVel * stepDt;
    rec.rollAngle = finite(rec.rollAngle, 0) + rec.rollVel * stepDt;
    rec.noseOvershoot = 0;
  } else {
    if (!rec.arrestLocked) {
      rec.arrestLocked = true;
      rec.arrestPitch = finite(rec.pitchAngle, 0);
      rec.arrestRoll = finite(rec.rollAngle, 0);
      rec.targetPitch = Math.round((rec.arrestPitch + finite(rec.pitchVel, 0) * 0.12) / TUMBLE_TWO_PI) * TUMBLE_TWO_PI;
      rec.targetRoll = Math.round((rec.arrestRoll + finite(rec.rollVel, 0) * 0.10) / TUMBLE_TWO_PI) * TUMBLE_TWO_PI;
      rec.desiredHeading = resolveRecoveryHeading(entity, state, rec.startRot);
    }
    const curve = overshootSettleCurve(pulse.settleU);
    const rem = 1 - pulse.settleU;
    const deltaPitch = rec.targetPitch - rec.arrestPitch;
    const nod = Math.abs(deltaPitch) < 0.28
      ? (rec.flipSign < 0 ? -1 : 1) * 0.13 * Math.sin(1.25 * Math.PI * pulse.settleU) * rem * rem
      : 0;
    const prevPitch = finite(rec.pitchAngle, 0);
    const prevRoll = finite(rec.rollAngle, 0);
    rec.pitchAngle = rec.arrestPitch + deltaPitch * curve + nod;
    rec.rollAngle = rec.arrestRoll + (rec.targetRoll - rec.arrestRoll) * curve;
    const invDt = stepDt > 1e-4 ? 1 / stepDt : 60;
    rec.pitchVel = (rec.pitchAngle - prevPitch) * invDt;
    rec.rollVel = (rec.rollAngle - prevRoll) * invDt;
    rec.noseOvershoot = (rec.yawSign < 0 ? -1 : 1) * 0.10 * Math.sin(1.5 * Math.PI * pulse.settleU) * rem * Math.sqrt(rem);
  }
  rec.updatedAt = now;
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
  const rec = entity && entity.data && entity.data.tumbleRecover;
  const angVel = finite(entity.angVel, 0);
  let alpha;
  if (rec && rec.settlePhase > 0 && Math.abs(angVel) <= 1.2 && Number.isFinite(rec.desiredHeading)) {
    // Sub-beat 3b (spin arrested): underdamped PD yaw snap back toward recovery heading with
    // a small physical overshoot and settle, bounded by real thruster authority.
    const err = wrapAngle(rec.desiredHeading - finite(entity.rot, 0));
    const wn = clamp(Math.sqrt(maxAlpha * 2.4), 3.6, 8.8);
    const zeta = 0.48;
    alpha = clamp(wn * wn * err - 2 * zeta * wn * angVel, -maxAlpha, maxAlpha);
  } else {
    // Sub-beat 3a (or high residual spin): damp spin in 2-3 real opposing RCS pulses while
    // keeping a light opposing trim in the coast gaps so torque always opposes spin.
    const pulseGain = rec ? (0.22 + 0.78 * clamp(finite(rec.pulseIntensity, 0), 0, 1)) : 1;
    const capAlpha = maxAlpha * pulseGain;
    alpha = clamp(-angVel / Math.max(dt, 1 / 120), -capAlpha, capAlpha);
  }
  // `+ 0` folds -0 (from -angVel at exact rest) into +0 without masking NaN.
  RECOVERY_CONTROL_SCRATCH.torque.y = alpha * inertia + 0;
  RECOVERY_CONTROL_SCRATCH.source = kind === MASSLINE_TUMBLE_KIND ? 'massline_tumble' : 'hitstun';
  return RECOVERY_CONTROL_SCRATCH;
}

function wrapAngle(a) {
  let r = (finite(a, 0) + Math.PI) % TUMBLE_TWO_PI;
  if (r < 0) r += TUMBLE_TWO_PI;
  return r - Math.PI;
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
