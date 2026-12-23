// SG-02 physics command membrane.
//
// Flight, combat, and gameplay systems may describe forces, torques, and impulses here. Only the
// physics system should consume those commands and mutate body/entity motion. WeakMaps keep transient
// commands and measured telemetry out of saves, replays, and renderer-facing entity graphs.

import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { rockSubstanceFor } from '../data/rockSubstances.js';
import { PLAYER_EXTERNAL_RESPONSE, isAnchoredPhysicalBody } from './physicalResponse.js';

const EXTERNAL_BUDGETS = new WeakMap();
const EXTERNAL_FEEDBACK = new WeakMap();
// Presentation reads the admitted world-plane delta-V, after protection, without
// inventing motion from a key press or serializing transient hit feedback.
export function readExternalPhysicsFeedback(entity) { return EXTERNAL_FEEDBACK.get(entity) || null; }
const ANCHORED_IMPULSES = new WeakMap();
let anchoredImpulseRevision = 0;
export function consumeAnchoredPhysicsImpulse(entity) {
  const impulse = ANCHORED_IMPULSES.get(entity);
  if (impulse !== undefined) {
    ANCHORED_IMPULSES.delete(entity);
    return impulse;
  }
  return null;
}
export function hasPendingAnchoredPhysicsImpulse(entity) {
  return ANCHORED_IMPULSES.has(entity);
}
export function anchoredPhysicsImpulseRevision() {
  return anchoredImpulseRevision;
}

// Reused result records for callers that read the prepared impulse and drop it before the next
// call: the unbudgeted path (every non-player target, every protected resubmission) is a plain
// finite copy, so it needs no fresh object. The budgeted player path still returns a fresh record.
const _preparedScratchQueue = { x: 0, y: 0, z: 0 };
const _preparedScratchDeliver = { x: 0, y: 0, z: 0 };
function externalBudgetApplies(entity, evidence) {
  return !(!evidence?.externalEffect || evidence.externalProtected || evidence.motionIntent === 'player_maneuver'
    || !(entity?.isPlayer === true || evidence.isPlayerTarget));
}
/** Same value as prepareExternalPhysicsImpulse; the returned record is only valid until the next
 * call of this function and must not be retained (the continuous-delivery lane reads it at once). */
export function prepareExternalPhysicsImpulseTransient(entity, impulse, evidence = null) {
  if (externalBudgetApplies(entity, evidence)) return prepareExternalPhysicsImpulse(entity, impulse, evidence);
  const out = _preparedScratchDeliver;
  out.x = finite(impulse && impulse.x); out.y = finite(impulse && impulse.y); out.z = finite(impulse && impulse.z);
  return out;
}

export function prepareExternalPhysicsImpulse(entity, impulse, evidence = null, tickOverride = null) {
  const out = { x: finite(impulse && impulse.x), y: finite(impulse && impulse.y), z: finite(impulse && impulse.z) };
  if (!evidence?.externalEffect || evidence.externalProtected || evidence.motionIntent === 'player_maneuver'
    || !(entity?.isPlayer === true || evidence.isPlayerTarget)) return out;
  const body = resolvePhysicsBodySpec(entity);
  if (!body) return null;
  const tick = Number.isFinite(tickOverride) ? tickOverride : finite(evidence.tick);
  let budget = EXTERNAL_BUDGETS.get(entity);
  if (!budget || tick < budget.lastTick) { budget = { samples: [], lastTick: tick, used: 0, tickContinuous: 0 }; EXTERNAL_BUDGETS.set(entity, budget); }
  if (tick > budget.lastTick) {
    budget.tickContinuous = 0;
    const windowStart = tick - PLAYER_EXTERNAL_RESPONSE.windowTicks;
    if (budget.samples.length && !(budget.samples[0].tick > windowStart)) {
      let write = 0;
      let rebuiltUsed = 0;
      for (let read = 0; read < budget.samples.length; read++) {
        const sample = budget.samples[read];
        if (sample.tick > windowStart) { budget.samples[write++] = sample; rebuiltUsed += sample.dv; }
      }
      budget.samples.length = write;
      budget.used = rebuiltUsed;
    }
  }
  budget.lastTick = tick;
  const used = budget.used;
  const rawDv = Math.hypot(out.x, out.z) / body.mass;
  const dt = positive(evidence.dt, 1 / 60);
  const tickContinuous = budget.tickContinuous;
  const continuousCap = evidence.continuous ? Math.max(0, PLAYER_EXTERNAL_RESPONSE.maxAcceleration * dt - tickContinuous) : Infinity;
  const accepted = Math.min(rawDv * PLAYER_EXTERNAL_RESPONSE.scale, continuousCap,
    Math.max(0, PLAYER_EXTERNAL_RESPONSE.impulseBudget - used));
  const scale = rawDv > 0 ? accepted / rawDv : 0;
  out.x *= scale; out.z *= scale;
  if (accepted > 0) {
    budget.samples.push({ tick, dv: accepted, continuous: evidence.continuous === true });
    budget.used += accepted;
    if (evidence.continuous === true) budget.tickContinuous += accepted;
    let feedback = EXTERNAL_FEEDBACK.get(entity);
    if (!feedback || feedback.tick !== tick) {
      feedback = { tick, deltaV: 0, deltaX: 0, deltaZ: 0 };
      EXTERNAL_FEEDBACK.set(entity, feedback);
    }
    feedback.deltaV += accepted;
    feedback.deltaX += out.x / body.mass;
    feedback.deltaZ += out.z / body.mass;
  }
  return out;
}
import { isPlayerSaucer, SAUCER_DRIVE } from '../data/saucer.js';

export const PHYSICS_COMMAND_SCHEMA_VERSION = 1;
export const PHYSICS_BODY_SCHEMA_VERSION = 1;
export const PHYSICS_TELEMETRY_SCHEMA_VERSION = 1;
export const PHYSICS_NATIVE_BODY_FAILED_REASON = 'physics-native-body-failed';
export const PHYSICS_BODY_RESPONSE_LIMITS = Object.freeze({ minScale: 0.25, maxScale: 8 });

const COMMANDS = new WeakMap();
const TELEMETRY = new WeakMap();
// Exceptional native construction failures are process-local, never save authority. Most
// callers need no native-ready protocol; only a failed live replacement closes this gate.
const NATIVE_BODY_FAILURES = new WeakMap();
export function markPhysicsBodyNativeFailure(entity, owner) {
  if (!entity) return null;
  // The failure lane exists precisely because body/proxy authoring may be malformed. Read the
  // receipt fields defensively: rethrowing the same accessor fault here would escape quarantine.
  let body = null;
  try {
    const authored = entity.physicsBody;
    body = authored && typeof authored === 'object' ? authored : null;
  } catch { body = null; }
  let proxy;
  try { proxy = body?.collisionProxyManifest; }
  catch { proxy = undefined; }
  let revision;
  try { revision = body?.revision; }
  catch { revision = undefined; }
  const receipt={owner,life:entity.occupantGeneration,body,proxy,revision};
  NATIVE_BODY_FAILURES.set(entity,receipt);
  return receipt;
}
export function clearPhysicsBodyNativeFailure(entity, owner, receipt) {
  if (entity && receipt?.owner===owner && NATIVE_BODY_FAILURES.get(entity)===receipt) NATIVE_BODY_FAILURES.delete(entity);
}
export function physicsBodyNativeReady(entity) {
  const failure=entity && NATIVE_BODY_FAILURES.get(entity);
  return !failure || failure.life!==entity.occupantGeneration;
}

// One synchronization entry per entity carries the normalized body, the resolved spec, and
// the measured thruster authority as sections of a single body identity, so ensure/resolve/
// measure validate the same body+life key in one probe instead of three parallel caches
// with three invalidation rules. Life is part of the key: a pooled entity keeps its JS
// identity across occupant generations (see queuedForLife), and every sibling owner in
// this file — and sg02's roster binding — already refuses to serve a prior life's state.
const BODY_SYNC_CACHE = new WeakMap();
// Retained-command bookkeeping lives in side-channel maps so the consumed command object keeps
// exactly its published shape ({schemaVersion, control, impulses, torqueImpulses, bodyResponse})
// for consumers and for key-enumerating diagnostics.
const CONSUMED_COMMANDS = new WeakSet();
// Optional opaque ownership for opt-in controllers. Public command shape stays unchanged.
const PENDING_OWNED_CONTROLS = new WeakMap();
const OWNED_CONTROL_RECEIPTS = new WeakMap();
const CONTROL_RECORDS = new WeakMap();       // entity -> reusable control record
const BODY_RESPONSE_RECORDS = new WeakMap(); // entity -> reusable {massScale,inertiaScale}
// Retained projectile-continuation bookkeeping lives in side-channel maps so the queued
// physics command keeps exactly its published 5-key shape and transient bounce rewrites stay
// out of saves, replays, and renderer-facing entity graphs.
const PROJECTILE_CONTINUATIONS = new WeakMap(); // entity -> reusable continuation record
const CONSUMED_CONTINUATIONS = new WeakSet();

// A pooled entity can keep its JS identity across occupant generations.
// Keep the stamp outside the public command and continuation payloads.
function queuedForLife(entries, entity) {
  const entry = entries.get(entity);
  return entry && entry.life === entity.occupantGeneration ? entry.value : null;
}

// A resting native row is absent from the command pass. Arm just that entity
// for its next write, including writes between fixed substeps. The inbox holds
// no owner or native handles and never becomes part of the entity/save.
const SLEEPING_COMMANDS = new WeakMap();
export function watchSleepingCommands(entity, inbox) {
  SLEEPING_COMMANDS.set(entity, inbox);
  // A command can precede registration, notably during a paced native rebuild.
  const command = queuedForLife(COMMANDS, entity);
  const continuation = queuedForLife(PROJECTILE_CONTINUATIONS, entity);
  if ((command && !CONSUMED_COMMANDS.has(command))
    || (continuation && !CONSUMED_CONTINUATIONS.has(continuation))) signalCommand(entity);
}

export function unwatchSleepingCommands(entity, inbox) {
  if (SLEEPING_COMMANDS.get(entity) === inbox) SLEEPING_COMMANDS.delete(entity);
  inbox.delete(entity);
}

function signalCommand(entity) {
  const inbox = SLEEPING_COMMANDS.get(entity);
  if (!inbox) return;
  SLEEPING_COMMANDS.delete(entity);
  inbox.add(entity);
}

const VECTOR_POOL = [];
const SAUCER_COMMANDS = new WeakMap();

/** One-tick side channel, like the projectile continuation port. Not serialized. */
export function queueSaucerVelocity(entity, velocity, { tick = null, haltYaw = true } = {}) {
  if (!isPlayerSaucer(entity) || entity.alive === false || (entity.flags?.docked || entity.flags?.defeated || !physicsBodyNativeReady(entity))
    || !Number.isFinite(velocity?.x) || !Number.isFinite(velocity?.z)) return false;
  const speed = Math.hypot(velocity.x, velocity.z);
  const scale = speed > SAUCER_DRIVE.boostSpeed ? SAUCER_DRIVE.boostSpeed / speed : 1;
  signalCommand(entity);
  SAUCER_COMMANDS.set(entity, {
    x: velocity.x * scale, z: velocity.z * scale, haltYaw: haltYaw === true,
    tick: Number.isInteger(tick) ? tick : null, generation: entity.occupantGeneration,
  });
  return true;
}

/** Native-owner use only. Consume once, reject recycled lives, swaps and stale sim ticks. */
export function consumeSaucerVelocity(entity, tick = null) {
  const command = SAUCER_COMMANDS.get(entity);
  SAUCER_COMMANDS.delete(entity);
  if (!command || !isPlayerSaucer(entity) || entity.alive === false || (entity.flags?.docked || entity.flags?.defeated || !physicsBodyNativeReady(entity))
    || command.generation !== entity.occupantGeneration
    || (Number.isInteger(tick) && command.tick !== null && command.tick !== tick)) return null;
  return command;
}


const DEFAULT_THRUSTERS = Object.freeze([
  Object.freeze({ id: 'drive-port', forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8 }),
  Object.freeze({ id: 'drive-starboard', forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8 }),
  Object.freeze({ id: 'rcs-port', forward: 0.35, reverse: 0.55, strafe: 1, yaw: 1 }),
  Object.freeze({ id: 'rcs-starboard', forward: 0.35, reverse: 0.55, strafe: 1, yaw: 1 }),
]);

/** Replace the continuous force/torque command for this tick. */
export function writePhysicsControl(entity, control = {}) {
  if (!entity || typeof entity !== 'object') return null;
  PENDING_OWNED_CONTROLS.delete(entity);
  const command = commandFor(entity);
  let value = CONTROL_RECORDS.get(entity);
  if (!value) {
    value = {
      schemaVersion: PHYSICS_COMMAND_SCHEMA_VERSION,
      mode: 'uncontrolled',
      force: { x: 0, y: 0, z: 0 },
      torque: { x: 0, y: 0, z: 0 },
      authority: { forward: 1, reverse: 1, strafe: 1, yaw: 1 },
      source: 'unknown',
      maxSpeed: Infinity,
    };
    CONTROL_RECORDS.set(entity, value);
  }
  value.mode = String(control.mode || 'uncontrolled');
  vector3Into(value.force, control.force);
  vector3Into(value.torque, control.torque);
  normalizeAuthorityInto(value.authority, control.authority);
  value.source = String(control.source || 'unknown');
  value.maxSpeed = positive(control.maxSpeed, Infinity);
  command.control = value;
  return value;
}

/** Issue a one-use opaque receipt for exactly this continuous-control submission.
 * A later control write always revokes pending ownership, even with identical numbers/source.
 * This token is process-local, never serialized or accepted from a copied data record.
 */
export function writeOwnedPhysicsControl(entity, control = {}) {
  const value = writePhysicsControl(entity, control);
  if (!value) return null;
  const receipt = Object.freeze({});
  OWNED_CONTROL_RECEIPTS.set(receipt, {
    entity, life: entity.occupantGeneration, bodySpec: entity.physicsBody,
    command: queuedForLife(COMMANDS, entity), control: value,
  });
  PENDING_OWNED_CONTROLS.set(entity, receipt);
  return receipt;
}

function ownedControlRecord(entity, receipt, command) {
  const issued = receipt && OWNED_CONTROL_RECEIPTS.get(receipt);
  return issued && issued.entity === entity && issued.life === entity.occupantGeneration
    && issued.bodySpec === entity.physicsBody && issued.command === command
    && issued.control === command?.control && PENDING_OWNED_CONTROLS.get(entity) === receipt
    ? issued : null;
}

/** Cancel only this still-pending exact submission. Other controls and impulses survive. */
export function cancelOwnedPhysicsControl(entity, receipt) {
  const command = queuedForLife(COMMANDS, entity);
  if (!command || CONSUMED_COMMANDS.has(command) || !ownedControlRecord(entity, receipt, command)) return false;
  command.control = null;
  PENDING_OWNED_CONTROLS.delete(entity);
  return true;
}

/** Native owner only: capture exact ownership while consuming this command, once.
 * The native owner publishes it only after successfully applying and stepping the control.
 * A generic consume, a source label, or matching force numbers is not a native witness.
 */
export function takeConsumedPhysicsControlReceipt(entity, command) {
  const receipt = entity && PENDING_OWNED_CONTROLS.get(entity);
  if (!command || !CONSUMED_COMMANDS.has(command) || !ownedControlRecord(entity, receipt, command)) return null;
  PENDING_OWNED_CONTROLS.delete(entity);
  return receipt;
}

/** Queue a world-space linear impulse. The physics owner applies it on its next tick.
 * With `evidence.launch` the vector is the velocity (WU/s) to leave at: the owner sizes the push from
 * the mass it really solves with, so a status that lightens the body never multiplies the speed.
 * `launch.shove` caps the speed the charging body can hand the pilot it runs into. */
export function queuePhysicsImpulse(entity, impulse, evidence = null) {
  if (!entity || typeof entity !== 'object') return false;
  let prepared;
  if (externalBudgetApplies(entity, evidence)) prepared = prepareExternalPhysicsImpulse(entity, impulse, evidence);
  else {
    prepared = _preparedScratchQueue;
    prepared.x = finite(impulse && impulse.x); prepared.y = finite(impulse && impulse.y); prepared.z = finite(impulse && impulse.z);
  }
  if (!prepared || (evidence?.externalEffect && Math.hypot(prepared.x, prepared.z) === 0)) return false;
  if (isAnchoredPhysicalBody(entity)) {
    // Authored fixed roots retain landmark semantics but cannot acquire recoil state.
    if (entity.physicsBody?.anchorRecoil === false) return false;
    const body = ensurePhysicsBodySpec(entity);
    if (!body.anchorRecoil) body.anchorRecoil = { rest: { x: finite(entity.pos?.x), z: finite(entity.pos?.z) }, x: 0, z: 0, vx: 0, vz: 0 };
    let previous = ANCHORED_IMPULSES.get(entity);
    if (!previous) {
      previous = { x: 0, z: 0 };
      ANCHORED_IMPULSES.set(entity, previous);
      anchoredImpulseRevision++;
    }
    previous.x += prepared.x / body.mass; previous.z += prepared.z / body.mass;
    return true;
  }
  const command = commandFor(entity);
  command.impulses.push(pooledVector3(prepared, evidence, true));
  return true;
}

/** Queue a world-space angular impulse. SpaceFace only uses the Y component physically. */
export function queuePhysicsTorqueImpulse(entity, impulse, evidence = null) {
  if (!entity || typeof entity !== 'object') return false;
  if (evidence?.externalEffect && (entity.isPlayer === true || evidence.isPlayerTarget)) return false;
  const command = commandFor(entity);
  command.torqueImpulses.push(pooledVector3(impulse, evidence));
  return true;
}

// Multiple contacts can reach the same hull before the physics step. Read their
// queued moment without consuming the command, including impulses from a shunt.
export function pendingYawImpulse(entity) {
  const command = queuedForLife(COMMANDS, entity);
  if (!command || CONSUMED_COMMANDS.has(command)) return 0;
  let total = 0;
  for (const impulse of command.torqueImpulses) total += impulse.y;
  return total;
}

/**
 * Queue a projectile bounce continuation (PQ-133.04): the outgoing velocity, yaw, and a
 * de-penetration offset bounded to one body-radius pad along the outgoing unit velocity
 * (the exact legacy nudgeAlongVelocity math). The immediate authoritative kinematic-mirror
 * write keeps the legacy backend and synchronous consumers on the reflected motion; the
 * SG-02 owner re-applies the record to the real Rapier body at the start of its next step.
 * The record is retained (consume-once, re-armed by the next queue) in a side-channel map,
 * so the published 5-key physics command shape stays untouched.
 */
export function queueProjectileContinuation(entity, continuation = {}) {
  if (!entity || typeof entity !== 'object') return false;
  const velocity = continuation.velocity;
  const vx = velocity ? Number(velocity.x) : NaN;
  const vz = velocity ? Number(velocity.z) : NaN;
  const yaw = Number(continuation.yaw);
  if (!Number.isFinite(vx) || !Number.isFinite(vz) || !Number.isFinite(yaw)) return false;
  signalCommand(entity);
  let record = queuedForLife(PROJECTILE_CONTINUATIONS, entity);
  if (!record) {
    record = {
      schemaVersion: PHYSICS_COMMAND_SCHEMA_VERSION,
      velocity: { x: 0, z: 0 },
      yaw: 0,
      tick: 0,
      offset: { x: 0, z: 0 },
    };
    PROJECTILE_CONTINUATIONS.set(entity, { life: entity.occupantGeneration, value: record });
  } else {
    CONSUMED_CONTINUATIONS.delete(record);
  }
  const speed = Math.hypot(vx, vz);
  record.velocity.x = vx;
  record.velocity.z = vz;
  record.yaw = yaw;
  record.tick = Number.isInteger(continuation.tick) && continuation.tick >= 0
    ? continuation.tick
    : 0;
  const pad = (entity.radius || 0.7) + 0.05;
  if (speed > 0) {
    record.offset.x = (vx / speed) * pad;
    record.offset.z = (vz / speed) * pad;
  } else {
    record.offset.x = 0;
    record.offset.z = 0;
  }
  if (entity.vel && typeof entity.vel === 'object') {
    entity.vel.x = vx;
    entity.vel.z = vz;
  } else {
    entity.vel = { x: vx, z: vz };
  }
  entity.rot = yaw;
  if (entity.pos && typeof entity.pos === 'object' && speed > 0) {
    entity.pos.x += record.offset.x;
    entity.pos.z += record.offset.z;
  }
  return true;
}

/**
 * Physics-only: consume this entity's queued projectile continuation once. Returns null when
 * nothing is queued or the record was already read; the next queueProjectileContinuation
 * re-arms the retained record in place.
 */
export function consumeProjectileContinuation(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const record = queuedForLife(PROJECTILE_CONTINUATIONS, entity);
  if (!record || CONSUMED_CONTINUATIONS.has(record)) return null;
  CONSUMED_CONTINUATIONS.add(record);
  return record;
}

/**
 * Physics-only: atomically consume all commands written before this system's turn. The record
 * is retained (marked consumed, not deleted) so next tick's writes reuse the same command
 * object and arrays; consumers must read the returned contents before the next write cycle.
 */
export function consumePhysicsCommand(entity) {
  const command = queuedForLife(COMMANDS, entity);
  if (!command || CONSUMED_COMMANDS.has(command)) return null;
  CONSUMED_COMMANDS.add(command);
  return command;
}

export function clearPhysicsAuthority(entity) {
  if (!entity || typeof entity !== 'object') return;
  COMMANDS.delete(entity);
  CONTROL_RECORDS.delete(entity);
  PENDING_OWNED_CONTROLS.delete(entity);
  BODY_RESPONSE_RECORDS.delete(entity);
  PROJECTILE_CONTINUATIONS.delete(entity);
  TELEMETRY.delete(entity);
  BODY_SYNC_CACHE.delete(entity);
}

function sharedFrozenVector3Scalars(previous, rx, ry, rz) {
  const x = finite(rx);
  const y = finite(ry);
  const z = finite(rz);
  if (previous && previous.x === x && previous.y === y && previous.z === z) return previous;
  return Object.freeze({ x, y, z });
}

function materializeLazyTelemetry(entity, entry) {
  if (!entry || entry.lazy !== true) return;
  const sample = entry.sample;
  const mass = positive(entry.rawMass, 1);
  const inertiaY = positive(entry.rawInertiaY, 1);
  sample.tick = Math.max(0, Math.trunc(finite(entry.rawTick)));
  sample.bodyHandle = finite(entry.rawBodyHandle, -1);
  sample.dynamic = entry.rawDynamic;
  sample.ccd = entry.rawCcd;
  sample.mass = mass;
  sample.inertiaY = inertiaY;
  sample.force = sharedFrozenVector3Scalars(sample.force, entry.rawFx, entry.rawFy, entry.rawFz);
  sample.torque = sharedFrozenVector3Scalars(sample.torque, entry.rawTx, entry.rawTy, entry.rawTz);
  sample.linearAcceleration = sharedFrozenVector3Scalars(sample.linearAcceleration, entry.rawFx / mass, 0, entry.rawFz / mass);
  sample.angularAccelerationY = finite(entry.rawTy / inertiaY);
  sample.lateralAcceleration = 0;
  sample.authority = sharedFrozenAuthority(sample.authority, measureThrusterAuthority(entity));
  sample.mode = String(entry.rawMode || 'uncontrolled');
  entry.lazy = false;
}

/** Physics-only: capture raw post-solve scalars without allocating or measuring thruster authority until read. */
export function capturePhysicsTelemetryLazy(
  entity, tick, bodyHandle, dynamic, ccd, mass, inertiaY, fx, fy, fz, tx, ty, tz, mode,
) {
  if (!entity || typeof entity !== 'object') return;
  let entry = TELEMETRY.get(entity);
  if (!entry) {
    entry = {
      snapshot: null,
      sample: { schemaVersion: PHYSICS_TELEMETRY_SCHEMA_VERSION },
      lazy: true,
      rawTick: 0, rawBodyHandle: -1, rawDynamic: false, rawCcd: false,
      rawMass: 1, rawInertiaY: 1,
      rawFx: 0, rawFy: 0, rawFz: 0,
      rawTx: 0, rawTy: 0, rawTz: 0,
      rawMode: 'uncontrolled',
    };
    TELEMETRY.set(entity, entry);
  }
  entry.lazy = true;
  entry.snapshot = null;
  entry.rawTick = tick;
  entry.rawBodyHandle = bodyHandle;
  entry.rawDynamic = !!dynamic;
  entry.rawCcd = !!ccd;
  entry.rawMass = mass;
  entry.rawInertiaY = inertiaY;
  entry.rawFx = fx;
  entry.rawFy = fy;
  entry.rawFz = fz;
  entry.rawTx = tx;
  entry.rawTy = ty;
  entry.rawTz = tz;
  entry.rawMode = mode;
}

/** Physics-only: capture completed solver values before its scratch is reused. */
export function capturePhysicsTelemetry(entity, telemetry = {}) {
  if (!entity || typeof entity !== 'object') return;
  let entry = TELEMETRY.get(entity);
  if (!entry) {
    entry = { snapshot: null, sample: { schemaVersion: PHYSICS_TELEMETRY_SCHEMA_VERSION }, lazy: false };
    TELEMETRY.set(entity, entry);
  }
  const sample = entry.sample;
  sample.tick = Math.max(0, Math.trunc(finite(telemetry.tick)));
  sample.bodyHandle = finite(telemetry.bodyHandle, -1);
  sample.dynamic = !!telemetry.dynamic;
  sample.ccd = !!telemetry.ccd;
  sample.mass = positive(telemetry.mass, 1);
  sample.inertiaY = positive(telemetry.inertiaY, 1);
  sample.force = sharedFrozenVector3(sample.force, telemetry.force);
  sample.torque = sharedFrozenVector3(sample.torque, telemetry.torque);
  sample.linearAcceleration = sharedFrozenVector3(sample.linearAcceleration, telemetry.linearAcceleration);
  sample.angularAccelerationY = finite(telemetry.angularAccelerationY);
  sample.lateralAcceleration = finite(telemetry.lateralAcceleration);
  sample.authority = sharedFrozenAuthority(sample.authority, telemetry.authority);
  sample.mode = String(telemetry.mode || 'uncontrolled');
  entry.lazy = false;
  entry.snapshot = null;
}

/** Capture and return a snapshot for callers that consume the receipt immediately. */
export function writePhysicsTelemetry(entity, telemetry = {}) {
  capturePhysicsTelemetry(entity, telemetry);
  return readPhysicsTelemetry(entity);
}

export function readPhysicsTelemetry(entity) {
  const entry = entity && TELEMETRY.get(entity);
  if (!entry) return null;
  if (entry.lazy === true) materializeLazyTelemetry(entity, entry);
  // Most bodies go unread. Freeze the outer receipt once when requested, while
  // older returned receipts keep their original scalars and immutable parts.
  return (entry.snapshot ||= Object.freeze({ ...entry.sample }));
}

/**
 * Physics-only: declare that gameplay inspects this body's measured post-solve state.
 *
 * The per-body telemetry publication is a frozen object plus a thruster-authority read on every
 * dynamic body every tick. Only two gameplay owners read it (the Crucible room's jammed-shutter
 * logic and the Kilnback capital's closing-speed completion), so a body that nobody inspects must
 * not pay for it. Callers opt in once, where they bind the body they inspect; `readPhysicsTelemetry`
 * keeps its exact contract for opted-in bodies and returns null (as it always has for unmeasured
 * bodies) for everything else.
 */
export function requestPhysicsTelemetry(entity) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.physicsTelemetryRequested === true) return false;
  entity.physicsTelemetryRequested = true;
  return true;
}

export function shouldSyncPhysicsBodyEntity(entity) {
  if (!entity || typeof entity !== 'object' || entity.alive === false) return false;
  // Explicit opt-out for scripted presentation entities whose pose is not owned by physics.
  // `collides:false` alone remains insufficient because several gameplay compatibility bodies
  // intentionally use it while still participating in the SG-02 body index.
  if (entity.physicsBody === false) return false;
  const authored = authoredPhysicsBody(entity);
  if (entity.collides === false && !authored && entity.type === 'fx') return false;
  const radius = positive(authored && authored.radius, positive(entity.radius, 1));
  return radius > 0;
}

export function isDynamicPhysicsBodyEntity(entity) {
  if (!entity || typeof entity !== 'object') return false;
  return bodyIsDynamic(entity, authoredPhysicsBody(entity));
}

export function physicsBodyMaterial(entity) {
  if (!entity || typeof entity !== 'object') return 'default';
  return bodyMaterial(entity, authoredPhysicsBody(entity));
}

/**
 * Ensure the additive, save-safe body authoring schema exists on a dynamic craft.
 * Existing authored values win; missing values are derived from canonical entity fields.
 */
export function ensurePhysicsBodySpec(entity) {
  if (!entity || typeof entity !== 'object') return null;
  return normalizedBodyEntry(entity).body;
}

// The single synchronization stage for a body: return the entry only when the entity's
// current authored body is the very object the entry was built from and the occupant life
// is unchanged; otherwise normalize from the current entity fields and seed a fresh entry
// (spec/authority sections rebuild lazily on next resolve/measure). Rebuilding on a new
// life re-derives defaults from the new occupant's fields instead of inheriting the prior
// life's body — for a retained already-normalized body the authored values win again, so
// the rebuilt values are identical and only the stale identity is dropped.
function normalizedBodyEntry(entity) {
  const authored = authoredPhysicsBody(entity);
  const entry = BODY_SYNC_CACHE.get(entity);
  if (entry && authored && entry.body === authored && entry.life === entity.occupantGeneration) return entry;
  const body = buildNormalizedPhysicsBody(entity);
  entity.physicsBody = body;
  return freshBodySyncEntry(entity, body);
}

function freshBodySyncEntry(entity, body) {
  const entry = {
    body, life: entity.occupantGeneration,
    spec: null, specRevision: null,
    authority: null, authorityRevision: null, authorityThrusters: null,
  };
  BODY_SYNC_CACHE.set(entity, entry);
  return entry;
}

function buildNormalizedPhysicsBody(entity) {
  const authored = authoredPhysicsBody(entity) || {};
  const radius = positive(authored.radius, positive(entity.radius, 1));
  const dynamic = authored.dynamic == null ? defaultDynamic(entity) : !!authored.dynamic;
  let mass;
  if (authored.mass != null) {
    mass = positive(authored.mass, 1);
  } else if (!dynamic) {
    mass = positive(entity.mass, 1e6);
  } else if (Number.isFinite(authored.density) && authored.density > 0) {
    mass = defaultMass(entity, radius);
  } else if (entity.mass != null && entity.mass > 0 && entity.mass < 1e5 && (entity.type === 'ship' || entity.type === 'drone')) {
    mass = entity.mass;
  } else if (entity.mass != null && entity.mass > 0 && entity.mass < 1e5 && !['asteroid', 'wreck', 'pod', 'payload', 'prop'].includes(entity.type)) {
    mass = entity.mass;
  } else {
    mass = defaultMass(entity, radius);
  }
  const derivedModel = entity.data && entity.data.derived && entity.data.derived.flightModel;
  const modelInertia = finite(entity.flightModel && entity.flightModel.inertia, finite(derivedModel && derivedModel.inertia, 0));
  const inertiaY = positive(authored.inertiaY, positive(modelInertia, 0.5 * mass * radius * radius));
  const isCraft = entity.type === 'ship' || entity.type === 'drone';
  const shape = authored.shape ? String(authored.shape) : (isCraft ? 'capsule' : 'ball');
  const thrusters = Array.isArray(authored.thrusters)
    ? authored.thrusters.map(normalizeThruster)
    : (isCraft ? DEFAULT_THRUSTERS.map((thruster) => ({ ...thruster, health: 1 })) : []);

  const body = {
    ...authored,
    schemaVersion: PHYSICS_BODY_SCHEMA_VERSION,
    mass,
    inertiaY,
    centerOfMass: vector3(authored.centerOfMass),
    radius,
    shape,
    dynamic,
    ccd: authored.ccd == null ? defaultCcd(entity) : !!authored.ccd,
    material: String(authored.material || defaultMaterial(entity)),
    attachmentPoints: normalizeAttachmentPoints(authored.attachmentPoints),
    thrusters,
    revision: Math.max(0, Math.trunc(finite(authored.revision))),
  };
  if (Number.isFinite(authored.density) && authored.density > 0) body.density = authored.density;
  else delete body.density;
  const contact = normalizeContactOverride(authored.contact);
  if (contact) body.contact = contact;
  else delete body.contact;
  if (Number.isFinite(authored.impactDamageScale)) body.impactDamageScale = clamp(authored.impactDamageScale, 0, 8);
  else delete body.impactDamageScale;
  if (Number.isFinite(authored.fieldResponseMult)) body.fieldResponseMult = clamp(authored.fieldResponseMult, 0, 8);
  else delete body.fieldResponseMult;
  return body;
}

// Cold native construction may normalize a private entity before publishing it. Transfer that
// exact ordinary normalization only inside the caller's mirror transaction, never through bind.
export function preparePhysicsBodyNormalizationAdoption(entity, normalizedBody) {
  const source = entity?.physicsBody, life = entity?.occupantGeneration;
  if (!source || !normalizedStorageEqual(normalizedBody, buildNormalizedPhysicsBody(entity))) return null;
  const sourceContract = JSON.stringify(source);
  let committed = false;
  const current = (published = false) => !committed
    && entity.occupantGeneration === life
    && entity.physicsBody === (published ? normalizedBody : source)
    && (published || JSON.stringify(source) === sourceContract)
    && normalizedStorageEqual(normalizedBody, buildNormalizedPhysicsBody(entity));
  return {
    body: normalizedBody,
    source,
    current,
    commit() {
      if (committed) return false;
      committed = true;
      freshBodySyncEntry(entity, normalizedBody);
      return true;
    },
  };
}


/** Same-life prepared body replacement. The caller supplies a private normalized projection
 * and publishes that exact body in its own atomic native/entity transaction. Preparation and
 * current() never change the original entity/cache; commit only seeds the retained cache. */
export function preparePhysicsBodyNormalizationReplacement(entity,projection){
  const cell=(object,key)=>{const d=object && Object.getOwnPropertyDescriptor(object,key);return d && 'value' in d?d:null;};
  const id=cell(entity,'id'),life=cell(entity,'occupantGeneration'),source=cell(entity,'physicsBody');
  const projectedId=cell(projection,'id'),projectedLife=cell(projection,'occupantGeneration'),target=cell(projection,'physicsBody');
  if(!id || !life || !source || !source.writable || !target || entity===projection || projectedId?.value!==id.value || projectedLife?.value!==life.value
    || source.value===target.value)return null;
  const sameCell=(a,b)=>!!a && !!b && a.value===b.value && a.writable===b.writable && a.configurable===b.configurable && a.enumerable===b.enumerable;
  const references=()=>sameCell(id,cell(entity,'id')) && sameCell(life,cell(entity,'occupantGeneration')) && sameCell(source,cell(entity,'physicsBody'))
    && sameCell(projectedId,cell(projection,'id')) && sameCell(projectedLife,cell(projection,'occupantGeneration')) && sameCell(target,cell(projection,'physicsBody'));
  if(!normalizedStorageEqual(source.value,buildNormalizedPhysicsBody(entity)) || !normalizedStorageEqual(target.value,buildNormalizedPhysicsBody(projection)) || !references())return null;
  // Only validated plain writable normalization storage is copied, so serialization cannot
  // invoke a callable hook or accessor. Retain values independently of both mutable inputs.
  const sourceContract=JSON.parse(JSON.stringify(source.value)),targetContract=JSON.parse(JSON.stringify(target.value));
  let committed=false;
  const current=()=>!committed && references() && normalizedStorageEqual(source.value,sourceContract) && normalizedStorageEqual(target.value,targetContract);
  if(!current())return null;
  return Object.freeze({body:target.value,source:source.value,current,commit(){if(committed)return false;committed=true;freshBodySyncEntry(entity,target.value);return true;}});
}

function normalizedStorageEqual(actual, expected) {
  if (typeof actual === 'function' || typeof actual === 'symbol') return false;
  if (actual === expected && (actual === null || typeof actual !== 'object')) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object'
    || Array.isArray(actual) !== Array.isArray(expected)) return false;
  const prototype = Array.isArray(actual) ? Array.prototype : Object.prototype;
  if (Object.getPrototypeOf(actual) !== prototype || !Object.isExtensible(actual)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(actual), keys = Reflect.ownKeys(descriptors);
  const expectedKeys = Reflect.ownKeys(expected);
  if (keys.length !== expectedKeys.length || keys.some(k => typeof k !== 'string' || !Object.hasOwn(expected, k))) return false;
  return keys.every(key => {
    const d = descriptors[key];
    if (!('value' in d) || !d.writable) return false;
    if (Array.isArray(actual) && key === 'length') return !d.enumerable && !d.configurable && d.value === expected.length;
    return d.enumerable && d.configurable && normalizedStorageEqual(d.value, expected[key]);
  });
}

/** Keep the save-safe physics authoring record aligned with ships-owned derived stats. */
export function syncDerivedPhysicsMass(entity, mass, inertiaY, radius) {
  // A derived-stat refresh changes authored mass/inertia, and a hull swap changes radius too.
  // Re-normalizing the entire body would replace the save-safe record and invalidate WeakMap
  // caches even when those values did not change, so preserve an existing body object and
  // initialize only when one is absent.
  const body = authoredPhysicsBody(entity) || ensurePhysicsBodySpec(entity);
  if (!body) return null;
  const nextMass = positive(mass, body.mass);
  const nextInertiaY = positive(inertiaY, body.inertiaY);
  const nextRadius = positive(radius, body.radius);
  if (body.mass === nextMass && body.inertiaY === nextInertiaY && body.radius === nextRadius) {
    return body;
  }
  body.mass = nextMass;
  body.inertiaY = nextInertiaY;
  body.radius = nextRadius;
  body.revision = Math.max(0, Math.trunc(finite(body.revision))) + 1;
  return body;
}

export function measureThrusterAuthority(entity) {
  if (!entity || typeof entity !== 'object') return normalizeAuthority({});
  const entry = normalizedBodyEntry(entity);
  const body = entry.body;
  if (!body.thrusters.length) return normalizeAuthority({});
  if (entry.authority && entry.authorityRevision === body.revision
    && entry.authorityThrusters === body.thrusters) return entry.authority;
  let forward = 0, reverse = 0, strafe = 0, yaw = 0;
  let forwardMax = 0, reverseMax = 0, strafeMax = 0, yawMax = 0;
  for (const thruster of body.thrusters) {
    const health = clamp(finite(thruster.health, 1), 0, 1);
    forward += health * thruster.forward; forwardMax += thruster.forward;
    reverse += health * thruster.reverse; reverseMax += thruster.reverse;
    strafe += health * thruster.strafe; strafeMax += thruster.strafe;
    yaw += health * thruster.yaw; yawMax += thruster.yaw;
  }
  const authority = normalizeAuthority({
    forward: forwardMax > 0 ? forward / forwardMax : 0,
    reverse: reverseMax > 0 ? reverse / reverseMax : 0,
    strafe: strafeMax > 0 ? strafe / strafeMax : 0,
    yaw: yawMax > 0 ? yaw / yawMax : 0,
  });
  entry.authority = authority;
  entry.authorityRevision = body.revision;
  entry.authorityThrusters = body.thrusters;
  return authority;
}

export function setThrusterHealth(entity, thrusterId, health) {
  const body = ensurePhysicsBodySpec(entity);
  if (!body) return null;
  const thruster = body.thrusters.find((item) => item.id === thrusterId);
  if (!thruster) return null;
  const entry = TELEMETRY.get(entity);
  if (entry && entry.lazy === true) materializeLazyTelemetry(entity, entry);
  thruster.health = clamp(finite(health, thruster.health), 0, 1);
  body.revision++;
  return { id: thruster.id, health: thruster.health, authority: measureThrusterAuthority(entity) };
}

export function damageThruster(entity, thrusterId, damage) {
  const body = ensurePhysicsBodySpec(entity);
  if (!body) return null;
  const thruster = body.thrusters.find((item) => item.id === thrusterId);
  if (!thruster) return null;
  return setThrusterHealth(entity, thrusterId, thruster.health - Math.max(0, finite(damage)));
}

export function resolvePhysicsBodySpec(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const entry = normalizedBodyEntry(entity);
  const body = entry.body;
  const revision = Math.max(0, Math.trunc(finite(body.revision)));
  if (entry.spec && entry.specRevision === revision) return entry.spec;
  const spec = {
    schemaVersion: body.schemaVersion,
    mass: positive(body.mass, 1),
    inertiaY: positive(body.inertiaY, 1),
    centerOfMass: vector3(body.centerOfMass),
    radius: positive(body.radius, 1),
    shape: String(body.shape || (entity.type === 'ship' || entity.type === 'drone' ? 'capsule' : 'ball')),
    dynamic: !!body.dynamic,
    ccd: !!body.ccd,
    material: String(body.material || 'default'),
    attachmentPoints: normalizeAttachmentPoints(body.attachmentPoints),
    revision,
  };
  if (body.density != null) spec.density = body.density;
  const resolvedContact = normalizedContactFor(body.contact, revision);
  if (resolvedContact) spec.contact = resolvedContact;
  // Row 509: a stamped rock substance carries its own restitution — an explicit contact override
  // still wins; otherwise the substance answers how the body comes off a throw.
  if (!(spec.contact && spec.contact.restitution != null)) {
    const sub = rockSubstanceFor(entity.data && entity.data.substance);
    if (sub) spec.contact = { ...(spec.contact || {}), restitution: sub.restitution };
  }
  if (body.impactDamageScale != null) spec.impactDamageScale = body.impactDamageScale;
  if (body.fieldResponseMult != null) spec.fieldResponseMult = body.fieldResponseMult;
  entry.spec = spec;
  entry.specRevision = revision;
  return spec;
}

const NORMALIZED_CONTACT_CACHE = new WeakMap();

function normalizedContactFor(contact, revision) {
  if (!contact || typeof contact !== 'object') return null;
  const cached = NORMALIZED_CONTACT_CACHE.get(contact);
  if (cached && cached.revision === revision) return cached.normalized;
  const normalized = normalizeContactOverride(contact);
  NORMALIZED_CONTACT_CACHE.set(contact, { revision, normalized });
  return normalized;
}

function normalizeContactOverride(contact) {
  if (!contact || typeof contact !== 'object') return null;
  const out = {};
  if (contact.friction != null) out.friction = clamp(finite(contact.friction), 0, 1);
  if (contact.restitution != null) out.restitution = clamp(finite(contact.restitution), 0, 1);
  if (contact.angularDamping != null) out.angularDamping = clamp(finite(contact.angularDamping), 0, 8);
  if (contact.restitutionCombine === 'min' || contact.restitutionCombine === 'average'
    || contact.restitutionCombine === 'max') {
    out.restitutionCombine = contact.restitutionCombine;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Replace this tick's transient mass/inertia response. This is a body-property command, not a
 * movement command: it never writes velocity, control force, facing, or a speed ceiling. The
 * physics owner restores authored properties automatically on the first tick without a response.
 */
export function writePhysicsBodyResponse(entity, response = {}) {
  if (!entity || typeof entity !== 'object') return null;
  const command = commandFor(entity);
  let value = BODY_RESPONSE_RECORDS.get(entity);
  if (!value) {
    value = { massScale: 1, inertiaScale: 1 };
    BODY_RESPONSE_RECORDS.set(entity, value);
  }
  command.bodyResponse = normalizePhysicsBodyResponseInto(value, response);
  return value;
}

export function normalizePhysicsBodyResponse(response = {}) {
  return normalizePhysicsBodyResponseInto({ massScale: 1, inertiaScale: 1 }, response);
}

function normalizePhysicsBodyResponseInto(out, response = {}) {
  const min = PHYSICS_BODY_RESPONSE_LIMITS.minScale;
  const max = PHYSICS_BODY_RESPONSE_LIMITS.maxScale;
  const massScale = clamp(positive(response.massScale, 1), min, max);
  const inertiaScale = clamp(positive(response.inertiaScale, massScale), min, max);
  out.massScale = massScale;
  out.inertiaScale = inertiaScale;
  return out;
}

function commandFor(entity) {
  signalCommand(entity);
  let command = queuedForLife(COMMANDS, entity);
  if (!command) {
    command = {
      schemaVersion: PHYSICS_COMMAND_SCHEMA_VERSION,
      control: null,
      impulses: [],
      torqueImpulses: [],
      bodyResponse: null,
    };
    COMMANDS.set(entity, { life: entity.occupantGeneration, value: command });
    return command;
  }
  if (CONSUMED_COMMANDS.has(command)) {
    // The physics owner finished reading the previous cycle's contents. Re-arm the retained
    // record in place: arrays are emptied by length truncation and the queued vector objects
    // return to the pool, so a held stale reference cannot shadow fresh writes.
    CONSUMED_COMMANDS.delete(command);
    for (let i = 0; i < command.impulses.length; i++) VECTOR_POOL.push(command.impulses[i]);
    command.impulses.length = 0;
    for (let i = 0; i < command.torqueImpulses.length; i++) VECTOR_POOL.push(command.torqueImpulses[i]);
    command.torqueImpulses.length = 0;
    command.control = null;
    command.bodyResponse = null;
  }
  return command;
}

function pooledVector3(source, evidence, forceProtected = false) {
  const value = VECTOR_POOL.pop() || { x: 0, y: 0, z: 0 };
  value.x = finite(source && source.x);
  value.y = finite(source && source.y);
  value.z = finite(source && source.z);
  if (evidence) {
    value.provenance = evidence.provenance;
    value.tick = evidence.tick;
    value.kind = evidence.kind;
    if (evidence.launch) value.launch = evidence.launch; else delete value.launch;
    if (evidence.externalEffect) {
      value.externalEffect = true;
      value.externalProtected = forceProtected || evidence.externalProtected === true;
    } else { delete value.externalEffect; delete value.externalProtected; }
  } else if ('provenance' in value || 'tick' in value || 'kind' in value) {
    // A pooled object keeps the exact fresh-object shape: evidence fields exist only when
    // evidence was supplied, never as stale leftovers from a previous queueing.
    delete value.provenance;
    delete value.tick;
    delete value.kind;
    delete value.launch;
    delete value.externalEffect;
    delete value.externalProtected;
  }
  return value;
}

function vector3Into(out, source) {
  out.x = finite(source && source.x);
  out.y = finite(source && source.y);
  out.z = finite(source && source.z);
  return out;
}

function authoredPhysicsBody(entity) {
  // One read of entity.physicsBody: entities span many hidden classes, so each read is a
  // megamorphic lookup, and this runs several times per body per fixed step.
  const body = entity && entity.physicsBody;
  return body && typeof body === 'object' ? body : null;
}

function vector3(source) {
  return {
    x: finite(source && source.x),
    y: finite(source && source.y),
    z: finite(source && source.z),
  };
}

function sharedFrozenVector3(previous, source) {
  const x = finite(source && source.x);
  const y = finite(source && source.y);
  const z = finite(source && source.z);
  if (previous && previous.x === x && previous.y === y && previous.z === z) return previous;
  return Object.freeze({ x, y, z });
}

function sharedFrozenAuthority(previous, authority = {}) {
  const forward = clamp(finite(authority && authority.forward, 1), 0, 1);
  const reverse = clamp(finite(authority && authority.reverse, 1), 0, 1);
  const strafe = clamp(finite(authority && authority.strafe, 1), 0, 1);
  const yaw = clamp(finite(authority && authority.yaw, 1), 0, 1);
  if (previous && previous.forward === forward && previous.reverse === reverse
    && previous.strafe === strafe && previous.yaw === yaw) return previous;
  return Object.freeze({ forward, reverse, strafe, yaw });
}

function normalizeAuthority(authority = {}) {
  return normalizeAuthorityInto({
    forward: 1, reverse: 1, strafe: 1, yaw: 1,
  }, authority);
}

function normalizeAuthorityInto(out, authority = {}) {
  out.forward = clamp(finite(authority.forward, 1), 0, 1);
  out.reverse = clamp(finite(authority.reverse, 1), 0, 1);
  out.strafe = clamp(finite(authority.strafe, 1), 0, 1);
  out.yaw = clamp(finite(authority.yaw, 1), 0, 1);
  return out;
}

function normalizeThruster(source, index = 0) {
  return {
    id: String(source && source.id || `thruster-${index}`),
    health: clamp(finite(source && source.health, 1), 0, 1),
    forward: Math.max(0, finite(source && source.forward, 1)),
    reverse: Math.max(0, finite(source && source.reverse, 1)),
    strafe: Math.max(0, finite(source && source.strafe, 1)),
    yaw: Math.max(0, finite(source && source.yaw, 1)),
  };
}

function normalizeAttachmentPoints(points) {
  const out = {};
  if (points && typeof points === 'object') {
    for (const [name, point] of Object.entries(points)) out[name] = vector3(point);
  }
  if (!out.massline) out.massline = { x: 0, y: 0, z: 0 };
  return out;
}

export const FIXED_BODY_RADIUS_THRESHOLD = 90;

export const SOLID_WORLD_DENSITY = Object.freeze({
  rock: PHYSICS_MATERIALS.rock.density,        // asteroids, mining chunks: mass ~ 0.25 * R^3
  wreck: PHYSICS_MATERIALS.wreck.density,      // spaceframe / armor debris: mass ~ 0.10 * R^3
  pod: PHYSICS_MATERIALS.pod.density,          // containers, hab pods: mass ~ 0.08 * R^3
  payload: PHYSICS_MATERIALS.payload.density,  // mission payloads: mass ~ 0.08 * R^3
  buoy: PHYSICS_MATERIALS.buoy.density,        // beacons, nav pins, worklights: mass ~ 0.06 * R^3
  prop: PHYSICS_MATERIALS.prop.density,        // dressing props: mass ~ 0.06 * R^3
  pickup: 0.1,       // cargo / ore pickups: fixed 0.1
});

export function isFixedPhysicsEntity(entity, radius = null) {
  if (!entity || typeof entity !== 'object') return false;
  const data = entity.data || {};
  // 1. Stations are always fixed
  if (entity.type === 'station') return true;
  // 2. Gates and wormholes are always fixed
  if (entity.type === 'gate' || data.isGate || data.isWormhole || data.placeId === 'place_gate_jump_ring') return true;
  // 3. Landmark rocks and authored landmark sites are fixed
  if (data.isLandmark || data.isLandmarkRock || data.landmark || data.archetype === 'landmark' || (typeof data.archetypeGlb === 'string' && data.archetypeGlb.includes('landmark'))) {
    return true;
  }
  // 4. Anything over ~90 WU radius is fixed
  const r = positive(radius, positive(entity.physicsBody && entity.physicsBody.radius, positive(entity.radius, 0)));
  if (r > FIXED_BODY_RADIUS_THRESHOLD) return true;

  return false;
}

function defaultDynamic(entity, radius = null) {
  if (!entity || typeof entity !== 'object') return false;
  if (isFixedPhysicsEntity(entity, radius)) return false;
  return true;
}

function bodyIsDynamic(entity, authored) {
  return authored && authored.dynamic != null ? !!authored.dynamic : defaultDynamic(entity);
}

function defaultCcd(entity) {
  return entity.type === 'ship' || entity.type === 'drone' || entity.type === 'payload' || entity.type === 'projectile' ||
    entity.type === 'wreck' || entity.type === 'asteroid' || entity.type === 'pod' || entity.type === 'pickup';
}

function defaultMaterial(entity) {
  if (entity.type === 'projectile') return 'projectile';
  if (entity.type === 'station') return 'station';
  if (entity.type === 'asteroid') return 'rock';
  if (entity.type === 'wreck') return 'debris';
  if (entity.type === 'pickup') return 'sensor';
  if (entity.type === 'payload') return 'payload';
  if (entity.type === 'pod') return 'debris';
  return entity.type === 'ship' || entity.type === 'drone' ? 'ship' : 'default';
}

function bodyMaterial(entity, authored) {
  return String((authored && authored.material) || defaultMaterial(entity));
}

export function defaultMass(entity, radius = null) {
  if (!entity || typeof entity !== 'object') return 1;
  const R = positive(radius, positive(entity.physicsBody && entity.physicsBody.radius, positive(entity.radius, 1)));
  const vol = R * R * R;
  const authoredDensity = entity.physicsBody && entity.physicsBody.density;
  if (Number.isFinite(authoredDensity) && authoredDensity > 0) {
    return Math.max(1, Math.round(authoredDensity * vol));
  }
  if (entity.type === 'pickup') return SOLID_WORLD_DENSITY.pickup;
  if (entity.type === 'ship' || entity.type === 'drone') {
    return positive(entity.mass, 24);
  }
  const data = entity.data || {};

  if (entity.type === 'asteroid') {
    return Math.max(1, Math.round(SOLID_WORLD_DENSITY.rock * vol));
  }
  if (entity.type === 'wreck' || data.isWreck || (typeof data.placeId === 'string' && data.placeId.startsWith('place_aftermath_'))) {
    return Math.max(1, Math.round(SOLID_WORLD_DENSITY.wreck * vol));
  }
  if (entity.type === 'pod' || data.isPod || (typeof data.placeId === 'string' && (data.placeId.startsWith('place_cargo_pod_') || data.placeId.startsWith('place_habitat_pod_') || data.placeId.startsWith('pod_')))) {
    return Math.max(1, Math.round(SOLID_WORLD_DENSITY.pod * vol));
  }
  if (entity.type === 'payload') {
    return Math.max(1, Math.round(SOLID_WORLD_DENSITY.payload * vol));
  }
  if (entity.type === 'prop' || data.isProp || data.isBuoy || (typeof data.placeId === 'string' && (data.placeId.startsWith('place_lane_') || data.placeId.startsWith('place_nav_') || data.placeId.startsWith('place_whistle')))) {
    return Math.max(1, Math.round(SOLID_WORLD_DENSITY.buoy * vol));
  }
  return Math.max(1, Math.round(0.10 * vol));
}

/**
 * Pure reader for an entity's live collider substance (Rapier SG-02 truth):
 * { shape, material, dynamic, sensor }. Authored (non-null) physicsBody values always win;
 * otherwise the answer is exactly ensurePhysicsBodySpec's defaults — defaultDynamic for
 * dynamic, defaultMaterial for material, the isCraft capsule/ball rule for shape, and
 * material === 'sensor' for sensor. No rng, no mutation, no side effects. The canonical
 * per-model statement of this truth is MODEL_SUBSTANCE_TABLE in src/data/modelTruth.js;
 * live ghost bits (debris/rock false, pickup true) live in sg02 CONTACT_MATERIALS +
 * contactMaterialFor, not here — material 'sensor' is the pickup marker this reader maps
 * to sensor:true/ghost-reading:true in substance terms.
 */
export function substanceFor(entity) {
  if (!entity || typeof entity !== 'object') {
    return { shape: 'ball', material: 'default', dynamic: false, sensor: false };
  }
  const authored = authoredPhysicsBody(entity);
  const isCraft = entity.type === 'ship' || entity.type === 'drone';
  // Coalescing mirrors ensurePhysicsBodySpec exactly (falsy authored values fall through
  // to the same defaults); dynamic keeps isDynamicPhysicsBodyEntity's != null override rule.
  const material = bodyMaterial(entity, authored);
  const shape = (authored && authored.shape) ? String(authored.shape) : (isCraft ? 'capsule' : 'ball');
  const dynamic = bodyIsDynamic(entity, authored);
  return { shape, material, dynamic, sensor: material === 'sensor' };
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export {
  SURFACE_CONTACT_SCHEMA_VERSION,
  SURFACE_RESPONSE,
  applyReflectedVelocity,
  createSurfaceContactReceipt,
  isSurfaceContactReceipt,
  reflectVelocity,
  surfaceContactFromBodies,
  surfaceResponseFor,
} from './surfaceContact.js';
