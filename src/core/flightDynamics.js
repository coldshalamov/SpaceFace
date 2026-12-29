// Resolves authored flight profiles (mode + class tuning) for a ship entity.
//
// Player flight steps in flightV3.js from the propulsion catalog; tactical NPC flight
// sizes forces from profiles resolved here (aiPorts, capital/transit servos, convoy read).
// Tuned separately on purpose: these numbers move tactical NPCs, not the player ship.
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
  const profile = { mode: null, model: {} };
  return resolveProfile(e, stateOrMode, profile, profile.model, true);
}

// Steering consumes only the numbers before processing the next hull. Keep
// both scratch records private to that reader. No model identity or revision
// check can miss an in-place equipment, mode, damage or cruise change.
export function createFlightProfileReader() {
  const profile = {}, model = {};
  return (entity, state) => resolveProfile(entity, state, profile, model, false);
}

function resolveProfile(e, stateOrMode, profile, model, retainExtras) {
  const mode = normalizeMode(
    typeof stateOrMode === 'string'
      ? stateOrMode
      : stateOrMode && stateOrMode.settings && stateOrMode.settings.controls && stateOrMode.settings.controls.flightMode
  );
  buildRuntimeModel(e, model, retainExtras);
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

  profile.mode = mode;
  profile.flightClass = model.flightClass;
  profile.mass = finiteNonNegative(model.mass, 18);
  profile.inertia = finiteNonNegative(model.inertia, 1);
  profile.maxYawRate = maxYawRate;
  profile.angularAccel = finiteNonNegative(model.angularAccel, maxYawRate * 8) * classTuning.turn * modeTuning.yawAssistScale;
  profile.angularBrake = finiteNonNegative(model.angularBrake, maxYawRate * 14) * classTuning.brake * modeTuning.yawAssistScale;
  profile.mainAccel = finiteNonNegative(model.mainAccel, baseThrust) * classTuning.accel;
  profile.reverseAccel = finiteNonNegative(model.reverseAccel, baseThrust * DEFAULT_FLIGHT_TUNING.reverseThrustScale) * classTuning.accel;
  profile.strafeAccel = finiteNonNegative(model.strafeAccel, baseThrust * DEFAULT_FLIGHT_TUNING.strafeThrustScale) * classTuning.strafe;
  profile.linearDrag = finiteNonNegative(model.linearDrag, baseDrag) * modeTuning.linearDragScale;
  profile.lateralDrag = finiteNonNegative(model.lateralDrag, baseDrag * 0.45) * modeTuning.lateralAssistScale;
  profile.assistStrength = finiteNonNegative(model.assistStrength, 1.1) * classTuning.assist * modeTuning.lateralAssistScale;
  profile.reverseBrake = finiteNonNegative(model.reverseBrake, 2.4) * modeTuning.reverseBrakeScale;
  profile.maxSpeed = finiteNonNegative(model.maxSpeed, baseMaxSpeed);
  profile.boostMult = finiteNonNegative(model.boostMult, DEFAULT_FLIGHT_TUNING.boostThrustMult);
  profile.boostMaxSpeedMult = finiteNonNegative(model.boostMaxSpeedMult, DEFAULT_FLIGHT_TUNING.boostMaxSpeedMult);
  profile.normalMaxSpeedMult = finiteNonNegative(model.normalMaxSpeedMult, DEFAULT_FLIGHT_TUNING.normalMaxSpeedMult);
  profile.bankMax = finiteNonNegative(model.bankMax, DEFAULT_FLIGHT_TUNING.bankMax);
  profile.bankFactor = finiteNonNegative(model.bankFactor, finiteNonNegative(e && e.bankFactor, 0.6));

  // Cruise engagement multipliers (spec2/02 §1): only for the player entity while cruising.
  if (stateOrMode && typeof stateOrMode === 'object' && e && e.id === stateOrMode.playerId) {
    const playerState = safeStatePlayer(stateOrMode);
    const c = playerState && playerState.cruise;
    if (c && c.phase === 'cruising') {
      profile.maxSpeed *= 4;
      profile.mainAccel *= 2.5;
      profile.maxYawRate *= 0.25;
      profile.angularAccel *= 0.25;
      profile.angularBrake *= 0.25;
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

const NO_MODEL = Object.freeze({});

function buildRuntimeModel(e, model, retainExtras) {
  const derived = e && e.data && e.data.derived;
  const saved = e?.flightModel || derived?.flightModel || NO_MODEL;
  const flightClass = saved.flightClass || (derived && derived.flightClass) || (e && e.flightClass) || inferFlightClass(e);
  const thrust = finiteNonNegative(e && e.thrust, finiteNonNegative(saved.mainAccel, 40));
  const turnRate = finiteNonNegative(e && e.turnRate, 3);
  const mass = finiteNonNegative(e && e.mass, finiteNonNegative(saved.mass, 18));
  const drag = finiteNonNegative(e && e.drag, 1.2);
  const maxSpeed = finiteNonNegative(e && e.maxSpeed, 120);
  model.flightClass = flightClass;
  model.mass = mass;
  model.inertia = finiteNonNegative(saved.inertia, Math.max(1, mass / Math.max(0.35, turnRate)));
  model.mainAccel = thrust;
  model.reverseAccel = thrust * DEFAULT_FLIGHT_TUNING.reverseThrustScale;
  model.strafeAccel = thrust * DEFAULT_FLIGHT_TUNING.strafeThrustScale;
  model.angularAccel = Math.max(8, turnRate * 8);
  model.angularBrake = Math.max(16, turnRate * 14);
  model.maxYawRate = Math.min(turnRate * DEFAULT_FLIGHT_TUNING.turnRateMult, DEFAULT_FLIGHT_TUNING.turnRateCap);
  model.linearDrag = drag;
  model.lateralDrag = drag * 0.45;
  model.assistStrength = 1.15;
  model.reverseBrake = 2.4;
  model.maxSpeed = maxSpeed;
  model.boostMult = DEFAULT_FLIGHT_TUNING.boostThrustMult;
  model.boostMaxSpeedMult = DEFAULT_FLIGHT_TUNING.boostMaxSpeedMult;
  model.normalMaxSpeedMult = DEFAULT_FLIGHT_TUNING.normalMaxSpeedMult;
  model.bankMax = DEFAULT_FLIGHT_TUNING.bankMax;
  model.bankFactor = e && e.bankFactor != null ? e.bankFactor : 0.6;
  if (saved !== NO_MODEL) {
    // Durable public profiles preserve authored extension fields. The
    // numeric reader must never pin a previous hull's extension graph.
    if (retainExtras) Object.assign(model, saved);
    else overlayNumbers(model, saved);
  }
  model.flightClass = flightClass;
  model.authoredFlightModel = saved !== NO_MODEL;
}

// The reader's copy of a saved model: every number buildRuntimeModel sets, one named read
// each (walking the saved keys cost several times the rest of the profile). An absent key
// keeps the hull's number and a stored undefined replaces it, as Object.assign does for the
// public profile. A new model number needs a line here.
const own = Object.prototype.propertyIsEnumerable;
function overlayNumbers(model, saved) {
  let v;
  if ((v = saved.mass) !== undefined || own.call(saved, 'mass')) model.mass = v;
  if ((v = saved.inertia) !== undefined || own.call(saved, 'inertia')) model.inertia = v;
  if ((v = saved.mainAccel) !== undefined || own.call(saved, 'mainAccel')) model.mainAccel = v;
  if ((v = saved.reverseAccel) !== undefined || own.call(saved, 'reverseAccel')) model.reverseAccel = v;
  if ((v = saved.strafeAccel) !== undefined || own.call(saved, 'strafeAccel')) model.strafeAccel = v;
  if ((v = saved.angularAccel) !== undefined || own.call(saved, 'angularAccel')) model.angularAccel = v;
  if ((v = saved.angularBrake) !== undefined || own.call(saved, 'angularBrake')) model.angularBrake = v;
  if ((v = saved.maxYawRate) !== undefined || own.call(saved, 'maxYawRate')) model.maxYawRate = v;
  if ((v = saved.linearDrag) !== undefined || own.call(saved, 'linearDrag')) model.linearDrag = v;
  if ((v = saved.lateralDrag) !== undefined || own.call(saved, 'lateralDrag')) model.lateralDrag = v;
  if ((v = saved.assistStrength) !== undefined || own.call(saved, 'assistStrength')) model.assistStrength = v;
  if ((v = saved.reverseBrake) !== undefined || own.call(saved, 'reverseBrake')) model.reverseBrake = v;
  if ((v = saved.maxSpeed) !== undefined || own.call(saved, 'maxSpeed')) model.maxSpeed = v;
  if ((v = saved.boostMult) !== undefined || own.call(saved, 'boostMult')) model.boostMult = v;
  if ((v = saved.boostMaxSpeedMult) !== undefined || own.call(saved, 'boostMaxSpeedMult')) model.boostMaxSpeedMult = v;
  if ((v = saved.normalMaxSpeedMult) !== undefined || own.call(saved, 'normalMaxSpeedMult')) model.normalMaxSpeedMult = v;
  if ((v = saved.bankMax) !== undefined || own.call(saved, 'bankMax')) model.bankMax = v;
  if ((v = saved.bankFactor) !== undefined || own.call(saved, 'bankFactor')) model.bankFactor = v;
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
