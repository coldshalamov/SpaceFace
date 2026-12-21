// Resolves authored flight profiles (mode + class tuning) for a ship entity.
//
// Not the live flight owner: player and NPC flight are owned by src/systems/flightV3.js with
// helpers in src/core/flight/. This module only resolves the profile numbers those systems
// (and the AI ports) read; it does not step flight.
import { FLIGHT_TUNING } from '../data/flightTuning.js';

export const FLIGHT_MODES = Object.freeze(['assisted', 'drift', 'newtonian']);

export const DEFAULT_FLIGHT_TUNING = Object.freeze({
  turnRateMult: 0.78,
  turnRateCap: 3.8,
  turnDeadband: 0.004,

  reverseThrustScale: FLIGHT_TUNING.reverseThrustScale,
  strafeThrustScale: FLIGHT_TUNING.strafeThrustScale,
  boostThrustMult: FLIGHT_TUNING.boostThrustMult,
  normalMaxSpeedMult: FLIGHT_TUNING.normalMaxSpeedMult,
  boostMaxSpeedMult: FLIGHT_TUNING.boostMaxSpeedMult,

  bankMax: 0.68,
  bankResponse: 9.5,
  bankReturnResponse: 12.0,
});

const MODE_TUNING = Object.freeze({
  assisted: {
    linearDragScale: 1.0,
    lateralAssistScale: 1.0,
    yawAssistScale: 1.0,
    reverseBrakeScale: 1.0,
  },
  drift: {
    linearDragScale: 0.34,
    lateralAssistScale: 0.32,
    yawAssistScale: 0.82,
    reverseBrakeScale: 0.72,
  },
  newtonian: {
    linearDragScale: 0.04,
    lateralAssistScale: 0.025,
    yawAssistScale: 0.55,
    reverseBrakeScale: 0.35,
  },
});

const CLASS_TUNING = Object.freeze({
  scout: { accel: 1.05, strafe: 1.0, turn: 1.08, brake: 1.08, assist: 1.0 },
  fighter: { accel: 1.16, strafe: 1.12, turn: 1.22, brake: 1.18, assist: 1.08 },
  miner: { accel: 0.9, strafe: 0.72, turn: 0.82, brake: 0.95, assist: 1.03 },
  hauler: { accel: 0.74, strafe: 0.58, turn: 0.62, brake: 0.88, assist: 1.0 },
  capital: { accel: 0.42, strafe: 0.34, turn: 0.34, brake: 0.62, assist: 0.88 },
});

const AUTHORED_MODEL_TUNING = Object.freeze({
  accel: 1,
  strafe: 1,
  turn: 1,
  brake: 1,
  assist: 1,
});

export function resolveFlightProfile(e, stateOrMode = null) {
  const mode = normalizeMode(
    typeof stateOrMode === 'string'
      ? stateOrMode
      : stateOrMode && stateOrMode.settings && stateOrMode.settings.controls && stateOrMode.settings.controls.flightMode
  );
  const model = buildRuntimeModel(e);
  const classTuning = model.authoredFlightModel
    ? AUTHORED_MODEL_TUNING
    : (CLASS_TUNING[model.flightClass] || CLASS_TUNING.scout);
  const modeTuning = MODE_TUNING[mode] || MODE_TUNING.assisted;
  const baseTurnRate = finiteNonNegative(e && e.turnRate, 3);
  const baseThrust = finiteNonNegative(e && e.thrust, 40);
  const baseDrag = finiteNonNegative(e && e.drag, 1.2);
  const baseMaxSpeed = finiteNonNegative(e && e.maxSpeed, 120);
  const maxYawRate = Math.min(
    finiteNonNegative(model.maxYawRate, baseTurnRate * DEFAULT_FLIGHT_TUNING.turnRateMult),
    DEFAULT_FLIGHT_TUNING.turnRateCap
  );

  const profile = {
    mode,
    model,
    flightClass: model.flightClass,
    mass: finiteNonNegative(model.mass, 18),
    inertia: finiteNonNegative(model.inertia, 1),
    maxYawRate,
    angularAccel: finiteNonNegative(model.angularAccel, maxYawRate * 8) * classTuning.turn * modeTuning.yawAssistScale,
    angularBrake: finiteNonNegative(model.angularBrake, maxYawRate * 14) * classTuning.brake * modeTuning.yawAssistScale,
    mainAccel: finiteNonNegative(model.mainAccel, baseThrust) * classTuning.accel,
    reverseAccel: finiteNonNegative(model.reverseAccel, baseThrust * DEFAULT_FLIGHT_TUNING.reverseThrustScale) * classTuning.accel,
    strafeAccel: finiteNonNegative(model.strafeAccel, baseThrust * DEFAULT_FLIGHT_TUNING.strafeThrustScale) * classTuning.strafe,
    linearDrag: finiteNonNegative(model.linearDrag, baseDrag) * modeTuning.linearDragScale,
    lateralDrag: finiteNonNegative(model.lateralDrag, baseDrag * 0.45) * modeTuning.lateralAssistScale,
    assistStrength: finiteNonNegative(model.assistStrength, 1.1) * classTuning.assist * modeTuning.lateralAssistScale,
    reverseBrake: finiteNonNegative(model.reverseBrake, 2.4) * modeTuning.reverseBrakeScale,
    maxSpeed: finiteNonNegative(model.maxSpeed, baseMaxSpeed),
    boostMult: finiteNonNegative(model.boostMult, DEFAULT_FLIGHT_TUNING.boostThrustMult),
    boostMaxSpeedMult: finiteNonNegative(model.boostMaxSpeedMult, DEFAULT_FLIGHT_TUNING.boostMaxSpeedMult),
    normalMaxSpeedMult: finiteNonNegative(model.normalMaxSpeedMult, DEFAULT_FLIGHT_TUNING.normalMaxSpeedMult),
    bankMax: finiteNonNegative(model.bankMax, DEFAULT_FLIGHT_TUNING.bankMax),
    bankFactor: finiteNonNegative(model.bankFactor, finiteNonNegative(e && e.bankFactor, 0.6)),
  };

  // Cruise engagement multipliers (spec2/02 §1): only for the player entity while cruising.
  if (stateOrMode && typeof stateOrMode === 'object' && e && e.id === stateOrMode.playerId) {
    const playerState = safeStatePlayer(stateOrMode);
    const c = playerState && playerState.cruise;
    if (c && c.phase === 'cruising') {
      return {
        ...profile,
        maxSpeed: profile.maxSpeed * 4.0,
        mainAccel: profile.mainAccel * 2.5,
        maxYawRate: profile.maxYawRate * 0.25,
        angularAccel: profile.angularAccel * 0.25,
        angularBrake: profile.angularBrake * 0.25,
      };
    }
  }
  return profile;
}

function safeStatePlayer(state) {
  if (!state || typeof state !== 'object') return null;
  const descriptor = Object.getOwnPropertyDescriptor(state, 'player');
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
  return descriptor.value && typeof descriptor.value === 'object' ? descriptor.value : null;
}

function buildRuntimeModel(e) {
  const derived = e && e.data && e.data.derived;
  const saved = (e && e.flightModel) || (derived && derived.flightModel) || {};
  const authoredFlightModel = !!((e && e.flightModel) || (derived && derived.flightModel));
  const flightClass = saved.flightClass || (derived && derived.flightClass) || (e && e.flightClass) || inferFlightClass(e);
  const thrust = finiteNonNegative(e && e.thrust, finiteNonNegative(saved.mainAccel, 40));
  const turnRate = finiteNonNegative(e && e.turnRate, 3);
  const mass = finiteNonNegative(e && e.mass, finiteNonNegative(saved.mass, 18));
  const drag = finiteNonNegative(e && e.drag, 1.2);
  const maxSpeed = finiteNonNegative(e && e.maxSpeed, 120);
  return Object.assign({
    flightClass,
    mass,
    inertia: finiteNonNegative(saved.inertia, Math.max(1, mass / Math.max(0.35, turnRate))),
    mainAccel: thrust,
    reverseAccel: thrust * DEFAULT_FLIGHT_TUNING.reverseThrustScale,
    strafeAccel: thrust * DEFAULT_FLIGHT_TUNING.strafeThrustScale,
    angularAccel: Math.max(8, turnRate * 8),
    angularBrake: Math.max(16, turnRate * 14),
    maxYawRate: Math.min(turnRate * DEFAULT_FLIGHT_TUNING.turnRateMult, DEFAULT_FLIGHT_TUNING.turnRateCap),
    linearDrag: drag,
    lateralDrag: drag * 0.45,
    assistStrength: 1.15,
    reverseBrake: 2.4,
    maxSpeed,
    boostMult: DEFAULT_FLIGHT_TUNING.boostThrustMult,
    boostMaxSpeedMult: DEFAULT_FLIGHT_TUNING.boostMaxSpeedMult,
    normalMaxSpeedMult: DEFAULT_FLIGHT_TUNING.normalMaxSpeedMult,
    bankMax: DEFAULT_FLIGHT_TUNING.bankMax,
    bankFactor: e && e.bankFactor != null ? e.bankFactor : 0.6,
  }, saved, { flightClass, authoredFlightModel });
}

function inferFlightClass(e) {
  const role = String((e && e.data && e.data.role) || (e && e.role) || '').toLowerCase();
  if (role.includes('fighter') || role.includes('interceptor')) return 'fighter';
  if (role.includes('hauler') || role.includes('freighter')) return 'hauler';
  if (role.includes('barge') || role.includes('mining')) return 'miner';
  if (role.includes('capital') || role.includes('cruiser') || role.includes('flagship') || role.includes('gunship')) return 'capital';
  return 'scout';
}

function normalizeMode(mode) {
  return FLIGHT_MODES.includes(mode) ? mode : 'assisted';
}

function finiteNonNegative(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, value) : fallback;
}
