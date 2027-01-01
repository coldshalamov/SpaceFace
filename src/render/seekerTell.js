// Seeker tell (inf-seeker-tell) — the pure decision layer.
//
// The player story: in a furball, the one urgent read is WHICH rounds are hunting you. The sim
// stamps every guided round — data.kind 'missile' ⟺ tracking 'homing', turnRate names how hard
// it turns, targetId names WHO it hunts — and no renderer read any of it: a missile rack's round
// and a fixed cannon's bolt presented as the same family of tracer, so a pilot learned a round
// was guided by watching it bend after the fact. Now a guided round carries a hot pursuit lamp:
// a hard blinker riding the round itself, red-orange when it hunts the PILOT, amber when it
// hunts anyone else. Dumb tracers stay cold.
//
// Truth read: projectile entity data only — no sim state created or written. Deterministic off
// simTime and a per-round id hash; reduced motion stretches the blink period and keeps a lit
// duty floor (the beacon-lamp floor law: a dark beacon reads as a dead one). The adapter owns
// the per-round emit cadence and the sprite pool; sprites age on the presentation clock, so a
// frozen sim freezes the lamp with everything else.
import { finite } from '../core/math.js';

/** Blink period: a hard, urgent pulse — this is a threat read, not ambient life. */
export const SEEKER_TELL_PERIOD_S = 0.36;
export const SEEKER_TELL_REDUCED_PERIOD_MUL = 3;
/** Duty fraction: the lamp's hot window as a share of its period. */
export const SEEKER_TELL_DUTY = 0.55;
/** Sprite life covers most of the period so the lamp blinks, not strobes. */
export const SEEKER_TELL_LIFE_S = 0.26;
/** Hunting the pilot is the hottest read; hunting anyone else is a step down, not silence. */
export const SEEKER_TELL_GAIN_YOU = 1.0;
export const SEEKER_TELL_GAIN_OTHER = 0.55;
/** Hunting YOU: hot pursuit red-orange. Hunting someone else: the family amber. */
export const SEEKER_TELL_COLOR_YOU = '#ff6a3d';
export const SEEKER_TELL_COLOR_OTHER = '#ffb35c';
// A missile sent home by the pilot keeps a steady lamp throughout the turn.
export const SEEKER_TELL_COLOR_RETURNED = '#5ad7ff';
export const SEEKER_TELL_GAIN_RETURNED = 1;
export function seekerTellReturned(data) { return data?.returned === true; }
/** Readability cull: past this range a round's lamp is a sub-pixel glint. */
export const SEEKER_TELL_MAX_RANGE_WU = 1400;
/** Shared sprite-pool residents, prioritizing rounds hunting the pilot. */
export const SEEKER_TELL_MAX_ACTIVE = 96;

/** Lamp size rides the round body: halo fractions of the round radius. */
export const SEEKER_TELL_SIZE0_FRAC = 1.5;
export const SEEKER_TELL_SIZE1_FRAC = 2.8;

/**
 * BREAK-ROLL timing read (FND-PLAY-BREAK-ROLL): inside this many seconds of impact the lamp
 * pulses faster and the chase-view clamp jaws close, so the break window can be timed by eye
 * (and by the climbing danger tone the audio layer derives from the same urgency). Urgency is
 * 0 outside the window and 1 at impact; the pulse period divides by (1 + 3·urgency), so the
 * lamp runs up to 4× its cruise rate as the round arrives.
 */
export const SEEKER_TELL_URGENT_S = 1.2;
export const SEEKER_TELL_URGENT_FLOOR_DIV = 4;

// Use radial closing speed, not a straight-line intersection test. A live
// seeker can still turn onto the pilot during the break window.
function closingTime(rx, ry, rz, vx, vy, vz, radiusSum) {
  const dist = ry ? Math.hypot(rx, ry, rz) : Math.hypot(rx, rz);
  if (!(dist > 0) || !Number.isFinite(dist)) return Infinity;
  const closing = (vx * rx + vz * rz + vy * ry) / dist;
  if (!(closing > 0)) return Infinity;
  const gap = dist - (Number.isFinite(radiusSum) && radiusSum > 0 ? radiusSum : 0);
  return gap <= 0 ? 0 : gap / closing;
}

/** Seconds until the round reaches the ship's hull disc, or Infinity when not closing. */
export function seekerTellTimeToImpact(px, pz, pvx, pvz, sx, sz, svx, svz, radiusSum) {
  return closingTime(sx - px, 0, sz - pz, pvx - svx, 0, pvz - svz, radiusSum);
}

function urgencyAt(t) {
  if (!Number.isFinite(t) || t >= SEEKER_TELL_URGENT_S) return 0;
  return Math.min(1, Math.max(0, 1 - t / SEEKER_TELL_URGENT_S));
}

export function seekerTellUrgency(px, pz, pvx, pvz, sx, sz, svx, svz, radiusSum) {
  return urgencyAt(seekerTellTimeToImpact(px, pz, pvx, pvz, sx, sz, svx, svz, radiusSum));
}

/** Use the velocity of the displayed segment. The guidance mirror can already
 * be turning away on the far side of a catch-up packet. */
export function seekerSampleTimeToImpact(sample, player, playerPos = player.pos) {
  const drawn = sample.entity?.vel, guide = sample.guidance, velocity = guide?.vel;
  const pilot = player.vel;
  return closingTime(
    playerPos.x - sample.x, finite(playerPos.y) - finite(sample.y), playerPos.z - sample.z,
    finite(drawn?.x, finite(velocity?.x)) - finite(pilot?.x),
    finite(drawn?.y, finite(velocity?.y)) - finite(pilot?.y),
    finite(drawn?.z, finite(velocity?.z)) - finite(pilot?.z),
    finite(guide?.radius, finite(sample.entity?.radius)) + finite(player.radius),
  );
}

export function seekerSampleUrgency(sample, player, playerPos = player.pos) {
  return urgencyAt(seekerSampleTimeToImpact(sample, player, playerPos));
}

export { urgencyAt as seekerUrgencyAt };

/**
 * When the clamp jaws meet: this many seconds BEFORE impact, not at it. A break only shakes the
 * round if it starts while the round is still far enough out for the roll's middle window
 * (0.10–0.35 s in) to drop the lock and the sideways travel to clear the hull: measured
 * head-on, abeam and from behind, a break started ~0.15–0.45 s before impact misses in all
 * three, and one started in the last ~0.15 s is always hit. Jaws that met at impact would
 * teach the pilot to press too late, so they meet in the middle of the working window.
 */
export const SEEKER_TELL_JAWS_MEET_S = 0.35;
const SEEKER_TELL_JAWS_MEET_URGENCY = 1 - SEEKER_TELL_JAWS_MEET_S / SEEKER_TELL_URGENT_S;

/**
 * Chase-view clamp jaws: a pair of tells either side of the ship on the horizon that close
 * like a clamp as impact nears — the break window is when the jaws meet. `offsetFrac` is the
 * jaw offset as a share of its rest half-width (1 = fully open, 0.15 = shut, reached
 * SEEKER_TELL_JAWS_MEET_S before impact and held shut until the round lands or passes).
 */
export function seekerTellClampJaws(urgency, out = null) {
  const rec = out || { offsetFrac: 1, urgency: 0 };
  const u = Number.isFinite(urgency) ? Math.min(1, Math.max(0, urgency)) : 0;
  rec.urgency = u;
  rec.offsetFrac = 1 - Math.min(1, u / SEEKER_TELL_JAWS_MEET_URGENCY) * 0.85;
  return rec;
}

/**
 * The read a round earns, or null: null means "not guided — stay cold".
 * `data` is the projectile's data bag (kind 'missile' is stamped iff tracking === 'homing',
 * turnRate > 0 means the round actually steers, targetId names the prey).
 */
export function seekerTellOfProjectile(data) {
  if (!data || data.kind !== 'missile') return null;
  const turnRate = Number(data.turnRate);
  if (!Number.isFinite(turnRate) || !(turnRate > 0)) return null;
  return data.targetId != null ? 'guided' : 'guided-untargeted';
}

/** Who the round hunts: the pilot's own id earns the hottest read. */
export function seekerTellHuntsPlayer(data, playerId, playerGeneration = null) {
  return !!data && data.targetId != null && playerId != null && data.targetId === playerId
    && data.targetGeneration != null && playerGeneration != null
    && data.targetGeneration === playerGeneration;
}

/** Deterministic per-round phase in [0,1) — the beacon-lamp hash habit. */
export function seekerTellPhase(id) {
  let hash = 2166136261;
  const text = String(id);
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return ((hash >>> 0) / 4294967296 + 0.38196601125) % 1;
}

/**
 * Is this round's lamp inside its hot duty window at `simTime`? Phased per round so a salvo
 * of seekers does not blink in lockstep. Reduced motion stretches the period, never zeroes
 * the duty.
 */
export function seekerTellLit(id, simTime, reduced = false, flashReduced = false, phase = null, urgency = 0) {
  // A reduced-flash warning is a steady, accessibility-filtered pursuit lamp, never silence.
  if (flashReduced) return true;
  const t = Number.isFinite(simTime) ? simTime : 0;
  // Inside the break window the lamp runs faster (up to SEEKER_TELL_URGENT_FLOOR_DIV× cruise),
  // so the timing reads as a rising pulse before it reads as a number. Reduced motion keeps
  // its stretched base period and the same divisor — faster, never strobing duty changes.
  // The phase must stay continuous as urgency rises: dividing the ABSOLUTE simTime by a
  // shrinking period aliases once simTime is non-trivial (at t=60s the phase would jump by
  // hundreds of cycles per second). Instead the urgency term is the integral of the extra
  // rate under a linear urgency rise over the window — (DIV-1)·T/(2·base)·u² cycles — whose
  // derivative is exactly the authored rate-up while u climbs: cruise at u=0, 4× at u=1,
  // and a continuous phase everywhere between.
  const u = Number.isFinite(urgency) ? Math.min(1, Math.max(0, urgency)) : 0;
  const basePeriod = SEEKER_TELL_PERIOD_S * (reduced ? SEEKER_TELL_REDUCED_PERIOD_MUL : 1);
  const urgentCycles = u > 0
    ? ((SEEKER_TELL_URGENT_FLOOR_DIV - 1) * SEEKER_TELL_URGENT_S / (2 * basePeriod)) * u * u
    : 0;
  const u01 = (((t / basePeriod + urgentCycles + (phase == null ? seekerTellPhase(id) : phase)) % 1) + 1) % 1;
  return u01 < SEEKER_TELL_DUTY;
}

/**
 * The climbing danger tone's cadence for a round hunting the pilot: {intervalS, rate, gain}
 * at the given urgency (0 outside the break window — no tone). The interval shortens and
 * the playback rate climbs with urgency, so the break window can be timed by ear exactly as
 * the lamp's pulse climb times it by eye. Pure read; the caller (vfx) owns the beep cadence
 * and emits each tick on the audio:cue seam.
 */
export function seekerTellDangerTone(urgency) {
  const raw = Number.isFinite(urgency) ? Math.min(1, Math.max(0, urgency)) : 0;
  if (!(raw > 0)) return { intervalS: 0, rate: 1, gain: 0, urgency: 0 };
  // The tone tops out when the clamp jaws meet (SEEKER_TELL_JAWS_MEET_S before impact), not at
  // impact, so a pilot timing the break by ear presses inside the working window too.
  const u = Math.min(1, raw / SEEKER_TELL_JAWS_MEET_URGENCY);
  return {
    intervalS: SEEKER_TELL_PERIOD_S / (1 + u * (SEEKER_TELL_URGENT_FLOOR_DIV - 1)),
    rate: 1 + u * 0.8,
    gain: 0.28 + u * 0.3,
    urgency: u,
  };
}

/** The blinker's world-space size for a round body of `radius` (NaN-safe). As urgency rises
 * the lamp swells toward the clamp reading — the jaws closing made visible on the round. */
export function seekerTellSizes(radius, out = null, urgency = 0) {
  const rec = out || { size0: 0, size1: 0 };
  const r = Number.isFinite(radius) && radius > 0 ? radius : 2;
  const u = Number.isFinite(urgency) ? Math.min(1, Math.max(0, urgency)) : 0;
  rec.size0 = r * SEEKER_TELL_SIZE0_FRAC;
  rec.size1 = r * SEEKER_TELL_SIZE1_FRAC * (1 + u * 0.8);
  return rec;
}
