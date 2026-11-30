// HIT-FEEL-1 — weapon force at the contact, as pure presentation math.
//
// The weapon family already owns the shape of the hit; this module owns how HARD that hit is
// allowed to read. A pulse bolt is a tick, an autocannon strike is a knock, a concussion or
// torpedo is a thump. The same numbers scale the material failure (severity) and the size of
// the surface wound (radius), so picture and sound cannot drift into different ideas of force.
//
// Pure: no THREE, no clock, no RNG, no allocation.

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

// Multipliers are about the contact's mass/energy, not about damage balancing. Pulse stays below
// one even when its DPS is tuned upward; concussion, torpedoes and heavy slugs always carry mass.
const VARIANT_FORCE = Object.freeze({
  'pulse-bolt': 0.48,
  'continuous-beam': 0.42,
  'incinerator-beam': 0.62,
  autocannon: 1.0,
  flak: 0.82,
  railgun: 1.12,
  'siege-lance': 1.48,
  'thermal-bolt': 0.92,
  missile: 1.32,
  torpedo: 1.55,
  'concussion-slug': 1.42,
  'vector-mine': 1.35,
  disruptor: 0.68,
});

const FAMILY_FORCE = Object.freeze({
  beam: 0.48,
  kinetic: 1.0,
  rail: 1.12,
  plasma: 0.9,
  missile: 1.32,
  emp: 0.66,
  concussion: 1.42,
  mine: 1.28,
});

function variantForce(profile) {
  if (!profile) return 1;
  const variant = typeof profile.variant === 'string' ? profile.variant : '';
  if (VARIANT_FORCE[variant] != null) return VARIANT_FORCE[variant];
  const family = typeof profile.family === 'string' ? profile.family : '';
  return FAMILY_FORCE[family] || 1;
}

/**
 * Force multiplier for one contact. `amount` is the damage that actually landed (or the
 * projectile's authored hit damage before the damage receipt exists). Bounded so an over-tuned
 * weapon cannot become a screen-filling explosion; family identity stays visible at every value.
 */
export function impactForceScale(amount, profile) {
  const dmg = Math.max(0, finite(amount, 18));
  const amount01 = clamp01(dmg / 80);
  const scale = finite(profile && profile.scale, 1) || 1;
  return clamp(variantForce(profile) * scale * (0.62 + amount01 * 0.76), 0.24, 1.65);
}

/**
 * Structural severity 0..1 for the composed impact record. Ordinary pulse/autocannon hits stay
 * pinpricks or small breaches; only genuinely heavy ordnance crosses into detonation territory.
 */
export function impactSeverityForAmount(amount, profile) {
  return clamp01(0.045 + impactForceScale(amount, profile) * 0.23);
}

/**
 * Characteristic radius of the affected surface, not of the target. Scaled by force so a pulse
 * tick cannot blow a Bastion-sized wound and a heavy hit on a small Wasp still reads as heavy.
 */
export function impactRadiusWU(targetRadius, amount, profile) {
  const body = Math.max(1.5, finite(targetRadius, 6));
  const force = impactForceScale(amount, profile);
  return clamp(body * 0.16 * (0.62 + force * 0.72), 0.65, 5.8);
}

/**
 * The gain/rate pair an impact voice should use for the same force. This is deliberately small
 * arithmetic shared by tests and the audio owner; it never decides WHICH material recipe speaks.
 */
export function impactAudioForce(amount, profile, out = null) {
  const target = out || {};
  const force = impactForceScale(amount, profile);
  target.force = force;
  target.gainScale = clamp(0.68 + force * 0.34, 0.72, 1.28);
  target.rateScale = clamp(1.16 - force * 0.22, 0.78, 1.12);
  return target;
}
