// Live owners register in the sim isolate. A page without them decodes the worker frames.
import { RED_KITE as C } from '../data/redKite.js';
import { ILEX_VAULT_IDS } from '../data/ilexArk.js';
import { isIlexArkEntity } from '../data/ilexArkBody.js';
import { physicsBodyNativeReady } from '../core/physicsAuthority.js';
import { resolveFlightProfile } from '../core/flightDynamics.js';

export const redKiteOwners = new WeakMap();
export const ilexArkOwners = new WeakMap();
const mirroredVaultMotion = new WeakMap();

export function redKitePresentation(state, entity) {
  if (!redKiteOwners.has(state)) return readRedKiteMotionFrame(state, entity);
  const owner = redKiteOwners.get(state), physics = owner?.ctx.registry?.get('physics'), native = physics?._sg02;
  const record = native?.records.get(entity?.id), age = state.tick - native?._simTick;
  if (!owner || owner._memory.courierDestroyed || entity !== owner._currentCourier() || state.mode !== 'flight' || state.world?.currentSectorId !== C.sectorId
    || physics?._diag?.backend !== 'rapier-dynamic' || physics._diag.sg02Ready !== true
    || !physicsBodyNativeReady(entity) || record?.entity !== entity || !record.body
    || record._postStepReadTick !== native.tick || !Number.isInteger(native._simTick) || age < 0 || age > 2) return null;
  // Native ticks restart on Continue. Their current record and the last solved simulation
  // tick establish freshness without turning on fleet-wide diagnostic telemetry.
  const profile = resolveFlightProfile(entity, state), force = record.appliedForce;
  const forward = force.x * Math.cos(entity.rot) + force.z * Math.sin(entity.rot);
  const handoff = owner._handoff;
  return { phase: owner._phase, tick: state.tick, ownerLife: entity.occupantGeneration,
    throttle: Math.max(0, Math.min(1, forward / (profile.mass * profile.mainAccel))),
    angularAcceleration: record.appliedTorque.y / (record.effectiveInertiaY || record.spec.inertiaY),
    handoffReceipt: handoff && handoff.life === entity.occupantGeneration && Number.isInteger(handoff.atTick)
      && handoff.atTick <= state.tick && state.tick - handoff.atTick <= 42 ? { ...handoff } : null };
}

function readRedKiteMotionFrame(state, entity) {
  if (state?.mode !== 'flight' || !entity?.alive) return null;
  const raw = entity.redKiteMotionFrame;
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const { v, actorId, ...frame } = JSON.parse(raw);
    const age = state.tick - frame.tick;
    if (v !== 1 || actorId !== entity.id || frame.ownerLife !== entity.occupantGeneration
      || !Number.isSafeInteger(frame.tick) || !(age >= 0 && age <= 3)
      || !Number.isFinite(frame.throttle) || !Number.isFinite(frame.angularAcceleration)) return null;
    frame.tick = state.tick;
    return frame;
  } catch { return null; }
}

export function ilexArkPresentation(state,entity){const owner=ilexArkOwners.get(state);
  if (!owner) return readIlexVaultMotion(state, entity);
  if(entity!==owner._find('carrier'))return null;
  const native=owner._native(entity);
  return {attachedVaultIds:owner._attached(),phase:owner._row.phase,revision:owner._row.revision,
    nativeBodyReady:!!native&&native.proxyId===entity.physicsBody.collisionProxyManifest.id&&native.revision===entity.physicsBody.revision};}

function readIlexVaultMotion(state, entity) {
  if (!isIlexArkEntity(entity) || entity.alive === false || state?.entities?.get(entity.id) !== entity) return null;
  const restore = state.render?.continueAdmission;
  const raw = entity.ilexArkMotionFrame ?? (restore?.admission === state.render?.admissionRunGeneration
    ? restore?.picture?.ilexArkMotionFrame : undefined);
  if (typeof raw !== 'string') return null;
  let motion = mirroredVaultMotion.get(entity);
  if (motion?.raw !== raw) {
    const match = /^(\d+):(\d+):(\d+)$/.exec(raw);
    if (!match || Number(match[3]) >= (1 << ILEX_VAULT_IDS.length)) return null;
    const mask = Number(match[3]);
    motion = { raw, id: Number(match[1]), life: Number(match[2]), frame: { nativeBodyReady: true,
      attachedVaultIds: ILEX_VAULT_IDS.filter((_id, index) => (mask & (1 << index)) !== 0) } };
    mirroredVaultMotion.set(entity, motion);
  }
  return motion.id === entity.id && motion.life === entity.occupantGeneration ? motion.frame : null;
}
