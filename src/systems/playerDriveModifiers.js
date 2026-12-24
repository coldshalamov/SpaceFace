// Install the same player drive and firing multipliers in the cockpit and the worker.
import { swarmPlayerMods } from './runModifierReads.js';
import { registerPropulsionScaler } from '../core/flight/propulsionCatalog.js';
import { pilotHas } from '../data/pilotTree.js';

/** rigger_hummingbird — orbiting an anchor, ship and guns run a third faster. */
export const PILOT_HUMMINGBIRD_MULT = 1.3;
function hummingbirdActive(state) {
  const tether = state && state.player && state.player.tether;
  return !!(tether && tether.active && pilotHas(state, 'rigger_hummingbird'));
}

// ---- pure read-site scales (player only; 1 outside a live swarm run) ---------

export function swarmModFireRateScale(state) {
  return swarmPlayerMods(state).rofMult * (hummingbirdActive(state) ? PILOT_HUMMINGBIRD_MULT : 1);
}

// ---- propulsion scaler -------------------------------------------------------

// The resolver caches merged profiles per entity and is a core lib — it cannot
// reach the swarm ledger itself. playerModifiers registers one scaler; the
// catalog applies it for the player craft alongside its own translation feel.
const PROP_ACCEL_KEYS = [
  'mainAccel', 'reverseAccel', 'strafeAccel', 'brakeAccel', 'brakeStrafeAccel',
  'maxAccel', 'maxBrakeAccel', 'rcsForwardAccel', 'rcsReverseAccel',
  'rcsStrafeAccel', 'fieldAccel', 'trimAccel',
];
const PROP_TURN_KEYS = ['maxYawRate', 'yawAccel', 'yawBrake'];
// The governed top speed lives in combat/precision/travel ceilings; the derived
// boost ceiling and solver bound scale too — absent keys (catalog profiles) skip.
const PROP_SPEED_KEYS = [
  'combatSpeed', 'precisionSpeed', 'travelCeiling',
  'boostMaxSpeed', 'solverSpeedLimit',
];
const SCALED_PROFILE_CACHE = new WeakMap();

registerPropulsionScaler((profile, _entity, state) => {
  const mods = swarmPlayerMods(state);
  // rigger_hummingbird — on the Line, the hull itself runs a third faster.
  const hum = hummingbirdActive(state) ? PILOT_HUMMINGBIRD_MULT : 1;
  const a = mods.accelMult * hum, t = mods.turnMult, s = mods.topSpeedMult * hum;
  if (a === 1 && t === 1 && s === 1) return profile;
  const hit = SCALED_PROFILE_CACHE.get(profile);
  if (hit && hit.accel === a && hit.turn === t && hit.speed === s) return hit.scaled;
  const scaled = { ...profile };
  for (const key of PROP_ACCEL_KEYS) if (Number.isFinite(scaled[key])) scaled[key] *= a;
  for (const key of PROP_TURN_KEYS) if (Number.isFinite(scaled[key])) scaled[key] *= t;
  for (const key of PROP_SPEED_KEYS) if (Number.isFinite(scaled[key])) scaled[key] *= s;
  Object.freeze(scaled);
  SCALED_PROFILE_CACHE.set(profile, { accel: a, turn: t, speed: s, scaled });
  return scaled;
}, { playerOnly: true });
